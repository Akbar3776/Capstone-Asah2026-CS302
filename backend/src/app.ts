import express, { type Express, type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";

export interface AppOptions {
  configureRoutes?: (app: Express) => void;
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

  app.use(helmet());
  app.use(express.json({ limit: "100kb" }));

  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ status: "ok" });
  });

  options?.configureRoutes?.(app);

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
