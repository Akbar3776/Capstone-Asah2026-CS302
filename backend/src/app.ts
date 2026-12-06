import path from "node:path";
import cookieParser from "cookie-parser";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import type { PrismaClient } from "../generated/prisma/client.js";
import { loadEnv, type Env } from "./config/env.js";
import { getPrisma } from "./db/prisma.js";
import { createAiClientFromEnv, type AiClient } from "./lib/ai-client.js";
import { HttpError } from "./lib/validate.js";
import { createRequireAuth } from "./middleware/require-auth.js";
import { createProtectedAuthRouter, createPublicAuthRouter } from "./modules/auth/auth.routes.js";
import { createBookingsRouter } from "./modules/bookings/bookings.routes.js";
import { createCustomersRouter } from "./modules/customers/customers.routes.js";
import { createDashboardRouter } from "./modules/dashboard/dashboard.routes.js";
import { createDraftsRouter } from "./modules/drafts/drafts.routes.js";
import { createPrioritiesRouter } from "./modules/priorities/priorities.routes.js";
import { createRemindersRouter } from "./modules/reminders/reminders.routes.js";
import { createSchedulesRouter } from "./modules/schedules/schedules.routes.js";

export interface AppOptions {
  prisma?: PrismaClient;
  env?: Env;
  aiClient?: AiClient;
  configureRoutes?: (app: Express, deps?: { prisma: PrismaClient; env: Env }) => void;
}

interface HttpLikeError {
  status: number;
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

function isHttpLikeError(err: unknown): err is HttpLikeError {
  if (typeof err !== "object" || err === null) {
    return false;
  }
  const candidate = err as Record<string, unknown>;
  return (
    typeof candidate.status === "number" &&
    typeof candidate.code === "string" &&
    typeof candidate.message === "string"
  );
}

function isJsonSyntaxError(err: unknown): boolean {
  if (!(err instanceof SyntaxError)) {
    return false;
  }
  const candidate = err as unknown as Record<string, unknown>;
  return candidate.status === 400 && "body" in candidate;
}

function isPayloadTooLargeError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) {
    return false;
  }
  const candidate = err as Record<string, unknown>;
  return candidate.type === "entity.too.large" || candidate.status === 413;
}

export function createApp(options?: AppOptions): Express {
  const app = express();

  const shouldWireRuntime =
    options?.prisma !== undefined || (options === undefined && process.env.NODE_ENV !== "test");
  const resolvedEnv = shouldWireRuntime ? (options?.env ?? loadEnv()) : options?.env;
  const resolvedPrisma = shouldWireRuntime ? (options?.prisma ?? getPrisma()) : undefined;

  if (resolvedEnv !== undefined) {
    app.set("trust proxy", resolvedEnv.TRUST_PROXY_HOPS);
  }

  app.use(helmet());
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());

  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ status: "ok" });
  });

  if (resolvedPrisma !== undefined && resolvedEnv !== undefined) {
    const resolvedAiClient = options?.aiClient ?? createAiClientFromEnv(resolvedEnv);
    const apiLimiter = rateLimit({
      windowMs: 60 * 1000,
      max: 300,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      handler: (_req, _res, next) => {
        next(new HttpError(429, "RATE_LIMITED", "Terlalu banyak permintaan. Coba lagi nanti."));
      },
    });

    app.use("/api", apiLimiter);
    app.use("/api/auth", createPublicAuthRouter(resolvedPrisma, resolvedEnv));
    app.use("/api", createRequireAuth(resolvedPrisma, resolvedEnv));
    app.use("/api/auth", createProtectedAuthRouter(resolvedEnv));
    app.use("/api/customers", createCustomersRouter(resolvedPrisma));
    app.use("/api/schedules", createSchedulesRouter(resolvedPrisma));
    app.use("/api/reminders", createRemindersRouter(resolvedPrisma));
    app.use("/api/reminders", createDraftsRouter(resolvedPrisma, resolvedAiClient));
    app.use("/api/priorities", createPrioritiesRouter(resolvedPrisma, resolvedAiClient));
    app.use("/api/dashboard", createDashboardRouter(resolvedPrisma));
    app.use("/api", createBookingsRouter(resolvedPrisma));

    options?.configureRoutes?.(app, { prisma: resolvedPrisma, env: resolvedEnv });
  } else {
    options?.configureRoutes?.(app);
  }

  const webDistDir = resolvedEnv?.WEB_DIST_DIR;
  if (webDistDir !== undefined) {
    const indexHtmlPath = path.join(webDistDir, "index.html");
    app.use(express.static(webDistDir));
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== "GET" || req.path === "/api" || req.path.startsWith("/api/")) {
        next();
        return;
      }
      res.sendFile(indexHtmlPath, (err) => {
        if (err) {
          next(err);
        }
      });
    });
  }

  app.use((_req: Request, res: Response) => {
    res.status(404).json({
      error: {
        code: "NOT_FOUND",
        message: "Endpoint tidak ditemukan.",
      },
    });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (isPayloadTooLargeError(err)) {
      res.status(413).json({
        error: {
          code: "PAYLOAD_TOO_LARGE",
          message: "Ukuran payload melebihi batas 100 KB.",
        },
      });
      return;
    }

    if (isJsonSyntaxError(err)) {
      res.status(400).json({
        error: {
          code: "BAD_JSON",
          message: "Format JSON tidak valid.",
        },
      });
      return;
    }

    if (isHttpLikeError(err)) {
      res.status(err.status).json({
        error: {
          code: err.code,
          message: err.message,
          ...(err.details !== undefined ? { details: err.details } : {}),
        },
      });
      return;
    }

    console.error("Unhandled backend error:", err);
    res.status(500).json({
      error: {
        code: "INTERNAL",
        message: "Terjadi kesalahan internal server.",
      },
    });
  });

  return app;
}
