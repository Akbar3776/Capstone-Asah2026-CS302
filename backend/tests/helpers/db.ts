import { execFileSync } from "node:child_process";
import path from "node:path";
import { Client } from "pg";
import { createPrismaClient } from "../../src/db/prisma.js";

const backendDir = path.resolve(import.meta.dirname, "../..");

export function assertTestDatabaseUrl(url: string | undefined): string {
  if (!url) {
    throw new Error("DATABASE_URL wajib diatur dan harus mengarah ke database *_test.");
  }
  const parsed = new URL(url);
  const dbName = parsed.pathname.replace(/^\/+/, "");
  if (!dbName.endsWith("_test")) {
    throw new Error(
      `Menolak operasi destruktif: database "${dbName}" harus berakhiran "_test".`,
    );
  }
  return dbName;
}

export async function ensureTestDatabaseExists(url: string): Promise<void> {
  const dbName = assertTestDatabaseUrl(url);
  const adminUrl = new URL(url);
  adminUrl.pathname = "/postgres";

  const client = new Client({ connectionString: adminUrl.toString() });
  await client.connect();
  try {
    const existing = await client.query<{ exists: boolean }>(
      "SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = $1) AS exists",
      [dbName],
    );
    if (!existing.rows[0]?.exists) {
      const safeName = dbName.replace(/"/g, '""');
      await client.query(`CREATE DATABASE "${safeName}"`);
    }
  } finally {
    await client.end();
  }
}

export async function setup(urlOrProject?: unknown): Promise<void> {
  const url =
    typeof urlOrProject === "string"
      ? urlOrProject
      : (process.env.DATABASE_URL_TEST ??
        "postgresql://postgres:postgres@localhost:5433/gymnasyum_test");
  assertTestDatabaseUrl(url);
  await ensureTestDatabaseExists(url);

  const npxCmd = process.platform === "win32" ? "npx.cmd" : "npx";
  execFileSync(npxCmd, ["prisma", "migrate", "deploy"], {
    cwd: backendDir,
    env: {
      ...process.env,
      DATABASE_URL: url,
    },
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  await resetDb(url);
}

export async function resetDb(url = process.env.DATABASE_URL): Promise<void> {
  assertTestDatabaseUrl(url);
  const prisma = createPrismaClient(url);
  try {
    await prisma.$executeRaw`TRUNCATE TABLE reminder_status_events, drafts, reminders, bookings, priority_predictions, schedules, customers, admins CASCADE`;
  } finally {
    await prisma.$disconnect();
  }
}
