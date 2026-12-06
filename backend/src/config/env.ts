import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { z } from "zod";

export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z
    .string()
    .min(1)
    .refine((v) => v.startsWith("postgres://") || v.startsWith("postgresql://")),
  JWT_SECRET: z.string().min(32),
  JWT_EXPIRES_IN: z.string().min(1).default("8h"),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
  AI_SERVICE_URL: z.url(),
  AI_SERVICE_API_KEY: z.string().min(1),
  AI_PREDICT_TIMEOUT_MS: z.coerce.number().int().min(100).default(5000),
  AI_DRAFT_TIMEOUT_MS: z.coerce.number().int().min(100).default(25000),
  WEB_DIST_DIR: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const keys = Array.from(
      new Set(result.error.issues.map((issue) => String(issue.path[0] ?? "ENV"))),
    );
    throw new Error(`Konfigurasi environment tidak valid: ${keys.join(", ")}`);
  }

  const webDistDir = result.data.WEB_DIST_DIR;
  if (webDistDir !== undefined) {
    if (!path.isAbsolute(webDistDir)) {
      throw new Error("Konfigurasi environment tidak valid: WEB_DIST_DIR harus berupa path absolut.");
    }
    const indexPath = path.join(webDistDir, "index.html");
    if (!existsSync(indexPath) || !statSync(indexPath).isFile()) {
      throw new Error("Konfigurasi environment tidak valid: WEB_DIST_DIR wajib berisi index.html.");
    }
  }

  return result.data;
}
