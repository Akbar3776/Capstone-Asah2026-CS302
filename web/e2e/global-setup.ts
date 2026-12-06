import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_DIR = path.resolve(CURRENT_DIR, "../../backend");
const DEFAULT_E2E_DB_URL = "postgresql://postgres:postgres@localhost:5433/gymnasyum_e2e";

function assertSafeE2eDb(dbUrl: string): string {
  const parsed = new URL(dbUrl);
  const dbName = parsed.pathname.replace(/^\//, "");
  if (dbName === "gymnasyum" || dbName === "gymnasyum_test" || !dbName) {
    throw new Error(`Refusing E2E setup on protected or empty database "${dbName}".`);
  }
  return dbName;
}

function todayWibDate(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
}

async function ensureDatabaseExists(e2eDbUrl: string, dbName: string): Promise<void> {
  const adminUrl = new URL(e2eDbUrl);
  adminUrl.pathname = "/postgres";

  const backendRequire = createRequire(path.join(BACKEND_DIR, "package.json"));
  const { Client } = backendRequire("pg") as {
    Client: new (config: { connectionString: string }) => {
      connect: () => Promise<void>;
      query: (sql: string, params?: unknown[]) => Promise<{ rowCount: number | null }>;
      end: () => Promise<void>;
    };
  };

  const client = new Client({ connectionString: adminUrl.toString() });
  await client.connect();
  try {
    const res = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
    if ((res.rowCount ?? 0) === 0) {
      if (!/^[a-zA-Z0-9_]+$/.test(dbName)) {
        throw new Error(`Invalid database name "${dbName}"`);
      }
      await client.query(`CREATE DATABASE "${dbName}"`);
    }
  } finally {
    await client.end();
  }
}

export async function prepareE2eDatabase(): Promise<{
  e2eDbUrl: string;
  adminEmail: string;
  adminPassword: string;
}> {
  const e2eDbUrl = process.env.E2E_DATABASE_URL ?? DEFAULT_E2E_DB_URL;
  const dbName = assertSafeE2eDb(e2eDbUrl);
  const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "e2e-admin@gymnasyum.local";
  const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";
  if (adminPassword.length < 10) {
    throw new Error("E2E_ADMIN_PASSWORD missing or too short during E2E bootstrap.");
  }

  await ensureDatabaseExists(e2eDbUrl, dbName);

  const prismaCli = path.join(BACKEND_DIR, "node_modules/prisma/build/index.js");
  const tsxCli = path.join(BACKEND_DIR, "node_modules/tsx/dist/cli.mjs");

  execFileSync(process.execPath, [prismaCli, "migrate", "deploy"], {
    cwd: BACKEND_DIR,
    stdio: "inherit",
    env: {
      ...process.env,
      NODE_ENV: "development",
      DATABASE_URL: e2eDbUrl,
    },
  });

  execFileSync(process.execPath, [tsxCli, "prisma/seed.ts"], {
    cwd: BACKEND_DIR,
    stdio: "inherit",
    env: {
      ...process.env,
      NODE_ENV: "development",
      DATABASE_URL: e2eDbUrl,
      ADMIN_EMAIL: adminEmail,
      ADMIN_PASSWORD: adminPassword,
      SEED_DATA_DIR: "../data/synthetic",
      SEED_ANCHOR_DATE: todayWibDate(),
      SEED_ALLOW_RESET: "false",
    },
  });

  return { e2eDbUrl, adminEmail, adminPassword };
}

async function serveBackendForE2e(): Promise<void> {
  const { e2eDbUrl } = await prepareE2eDatabase();
  const tsxCli = path.join(BACKEND_DIR, "node_modules/tsx/dist/cli.mjs");
  const jwtSecret = process.env.E2E_JWT_SECRET ?? "";
  const aiApiKey = process.env.E2E_AI_SERVICE_API_KEY ?? "";
  if (jwtSecret.length < 32 || aiApiKey.length === 0) {
    throw new Error("E2E_JWT_SECRET or E2E_AI_SERVICE_API_KEY missing during backend start.");
  }

  const child = spawn(process.execPath, [tsxCli, "src/server.ts"], {
    cwd: BACKEND_DIR,
    stdio: "inherit",
    env: {
      ...process.env,
      NODE_ENV: "development",
      PORT: "3100",
      DATABASE_URL: e2eDbUrl,
      JWT_SECRET: jwtSecret,
      JWT_EXPIRES_IN: "8h",
      TRUST_PROXY_HOPS: "0",
      AI_SERVICE_URL: "http://127.0.0.1:8001",
      AI_SERVICE_API_KEY: aiApiKey,
      AI_PREDICT_TIMEOUT_MS: "5000",
      AI_DRAFT_TIMEOUT_MS: "25000",
    },
  });

  const forwardSignal = (signal: NodeJS.Signals) => {
    child.kill(signal);
  };
  process.on("SIGINT", () => forwardSignal("SIGINT"));
  process.on("SIGTERM", () => forwardSignal("SIGTERM"));

  child.on("exit", (code) => {
    process.exit(code ?? 0);
  });
}

export default async function globalSetup(): Promise<void> {
  if (process.env.E2E_BASE_URL?.trim()) {
    if (!process.env.E2E_ADMIN_EMAIL?.trim() || !process.env.E2E_ADMIN_PASSWORD?.trim()) {
      throw new Error("Remote E2E mode requires E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD.");
    }
    return;
  }
  const health = await fetch("http://127.0.0.1:3100/api/health");
  if (!health.ok) {
    throw new Error(`E2E backend health check failed with status ${health.status}`);
  }
}

if (process.argv.includes("--serve")) {
  serveBackendForE2e().catch((err: unknown) => {
    console.error(err);
    process.exit(1);
  });
}
