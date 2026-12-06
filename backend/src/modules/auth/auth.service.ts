import bcrypt from "bcryptjs";
import jwt, { type SignOptions } from "jsonwebtoken";
import type { PrismaClient } from "../../../generated/prisma/client.js";
import type { Env } from "../../config/env.js";

export interface PublicAdmin {
  id: string;
  email: string;
  name: string;
}

const DUMMY_PASSWORD_HASH =
  "$2b$12$LQv3c1yqBWVHxkd0LHAkCOYz6TtxMQJqhN8/X4k3e9s0p1Q2r3S4u";

export function signSession(
  admin: Pick<PublicAdmin, "id" | "email">,
  env: Pick<Env, "JWT_SECRET" | "JWT_EXPIRES_IN">,
): string {
  return jwt.sign({ sub: admin.id, email: admin.email }, env.JWT_SECRET, {
    algorithm: "HS256",
    expiresIn: env.JWT_EXPIRES_IN as SignOptions["expiresIn"],
  });
}

export async function authenticateAdmin(
  prisma: PrismaClient,
  email: string,
  password: string,
  env: Pick<Env, "JWT_SECRET" | "JWT_EXPIRES_IN">,
): Promise<{ admin: PublicAdmin; token: string } | null> {
  const normalizedEmail = email.trim().toLowerCase();
  const record = await prisma.admin.findUnique({
    where: { email: normalizedEmail },
    select: { id: true, email: true, name: true, passwordHash: true },
  });

  const hashToCompare = record?.passwordHash ?? DUMMY_PASSWORD_HASH;
  const passwordOk = await bcrypt.compare(password, hashToCompare);
  if (!record || !passwordOk) {
    return null;
  }

  const admin: PublicAdmin = {
    id: record.id,
    email: record.email,
    name: record.name,
  };
  return { admin, token: signSession(admin, env) };
}

export async function getAdminProfile(
  prisma: PrismaClient,
  adminId: string,
): Promise<PublicAdmin | null> {
  return prisma.admin.findUnique({
    where: { id: adminId },
    select: { id: true, email: true, name: true },
  });
}
