import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import type { PrismaClient } from "../../generated/prisma/client.js";
import type { Env } from "../config/env.js";
import { HttpError } from "../lib/validate.js";
import { getAdminProfile, type PublicAdmin } from "../modules/auth/auth.service.js";

export type AuthAdmin = PublicAdmin;

interface SessionPayload {
  sub?: unknown;
  email?: unknown;
}

export function getAdmin(res: Response): AuthAdmin {
  const admin = res.locals.admin as AuthAdmin | undefined;
  if (!admin) {
    throw new HttpError(401, "UNAUTHENTICATED", "Autentikasi diperlukan.");
  }
  return admin;
}

export function createRequireAuth(prisma: PrismaClient, env: Pick<Env, "JWT_SECRET">) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const token = typeof cookies?.session === "string" ? cookies.session : undefined;
    if (!token) {
      next(new HttpError(401, "UNAUTHENTICATED", "Autentikasi diperlukan."));
      return;
    }

    let payload: SessionPayload;
    try {
      const verified = jwt.verify(token, env.JWT_SECRET, { algorithms: ["HS256"] });
      if (typeof verified !== "object" || verified === null) {
        next(new HttpError(401, "UNAUTHENTICATED", "Sesi tidak valid."));
        return;
      }
      payload = verified;
    } catch {
      next(new HttpError(401, "UNAUTHENTICATED", "Sesi tidak valid atau telah kedaluwarsa."));
      return;
    }

    if (typeof payload.sub !== "string" || !payload.sub) {
      next(new HttpError(401, "UNAUTHENTICATED", "Sesi tidak valid."));
      return;
    }

    const admin = await getAdminProfile(prisma, payload.sub);
    if (!admin) {
      next(new HttpError(401, "UNAUTHENTICATED", "Sesi tidak valid."));
      return;
    }

    res.locals.admin = admin;
    next();
  };
}
