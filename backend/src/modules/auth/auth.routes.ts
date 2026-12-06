import { Router, type CookieOptions } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { z } from "zod";
import type { PrismaClient } from "../../../generated/prisma/client.js";
import type { Env } from "../../config/env.js";
import { HttpError, parse } from "../../lib/validate.js";
import { getAdmin } from "../../middleware/require-auth.js";
import { authenticateAdmin } from "./auth.service.js";

const SESSION_COOKIE_NAME = "session";
const SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000;

const loginSchema = z.object({
  email: z
    .string({ error: "Email wajib diisi." })
    .trim()
    .min(1, "Email wajib diisi.")
    .pipe(z.email("Format email tidak valid."))
    .transform((v) => v.toLowerCase()),
  password: z
    .string({ error: "Kata sandi wajib diisi." })
    .min(1, "Kata sandi wajib diisi.")
    .max(200, "Kata sandi maksimal 200 karakter."),
});

function sessionCookieOptions(env: Pick<Env, "NODE_ENV">): CookieOptions {
  return {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: env.NODE_ENV === "production",
  };
}

export function createPublicAuthRouter(prisma: PrismaClient, env: Env): Router {
  const router = Router();

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    skipSuccessfulRequests: true,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: (req) => {
      const ip = ipKeyGenerator(req.ip ?? "127.0.0.1");
      const rawBody = req.body as { email?: unknown } | undefined;
      const email = typeof rawBody?.email === "string" ? rawBody.email.trim().toLowerCase() : "";
      return `${ip}:${email}`;
    },
    handler: (_req, _res, next) => {
      next(
        new HttpError(
          429,
          "RATE_LIMITED",
          "Terlalu banyak percobaan login gagal. Coba lagi dalam 15 menit.",
        ),
      );
    },
  });

  router.post("/login", loginLimiter, async (req, res) => {
    const { email, password } = parse(loginSchema, req.body);
    const result = await authenticateAdmin(prisma, email, password, env);
    if (!result) {
      throw new HttpError(401, "INVALID_CREDENTIALS", "Email atau kata sandi salah.");
    }

    res.cookie(SESSION_COOKIE_NAME, result.token, {
      ...sessionCookieOptions(env),
      maxAge: SESSION_MAX_AGE_MS,
    });
    res.status(200).json({ admin: result.admin });
  });

  return router;
}

export function createProtectedAuthRouter(env: Pick<Env, "NODE_ENV">): Router {
  const router = Router();

  router.post("/logout", (_req, res) => {
    res.clearCookie(SESSION_COOKIE_NAME, sessionCookieOptions(env));
    res.status(204).send();
  });

  router.get("/me", (_req, res) => {
    const admin = getAdmin(res);
    res.status(200).json({ admin });
  });

  return router;
}
