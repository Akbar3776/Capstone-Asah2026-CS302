import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { defineConfig, devices } from "@playwright/test";

const isRemote = Boolean(process.env.E2E_BASE_URL?.trim());
const rawAiMode = (process.env.E2E_AI?.trim() || "mock").toLowerCase();

if (rawAiMode !== "mock" && rawAiMode !== "real") {
  throw new Error(`Nilai E2E_AI="${rawAiMode}" tidak valid. Gunakan "mock" atau "real".`);
}
const e2eAiMode: "mock" | "real" = rawAiMode;

if (isRemote) {
  if (!process.env.E2E_ADMIN_EMAIL?.trim() || !process.env.E2E_ADMIN_PASSWORD?.trim()) {
    throw new Error(
      "Mode remote E2E (E2E_BASE_URL diisi) mewajibkan E2E_ADMIN_EMAIL dan E2E_ADMIN_PASSWORD.",
    );
  }
} else {
  process.env.E2E_ADMIN_EMAIL ??= "e2e-admin@gymnasyum.local";
  process.env.E2E_ADMIN_PASSWORD ??= crypto.randomBytes(18).toString("base64url");
  process.env.E2E_JWT_SECRET ??= crypto.randomBytes(32).toString("hex");
  process.env.E2E_AI_SERVICE_API_KEY ??= crypto.randomBytes(16).toString("hex");
}

const repoRoot = path.resolve(import.meta.dirname, "..");
const backendTsx = path.resolve(repoRoot, "backend/node_modules/tsx/dist/cli.mjs");
const mockAiScript = path.resolve(repoRoot, "backend/scripts/mock-ai-server.ts");
const aiServiceDir = path.resolve(repoRoot, "ai-service");
const venvPython =
  process.platform === "win32"
    ? path.join(repoRoot, ".venv", "Scripts", "python.exe")
    : path.join(repoRoot, ".venv", "bin", "python");

if (!isRemote && e2eAiMode === "real" && !fs.existsSync(venvPython)) {
  throw new Error(`Interpreter .venv tidak ditemukan di ${venvPython} untuk mode E2E_AI=real.`);
}

const aiWebServer =
  e2eAiMode === "real"
    ? {
        command: `"${venvPython}" -m uvicorn app.main:app --host 127.0.0.1 --port 8001 --app-dir "${aiServiceDir}"`,
        url: "http://127.0.0.1:8001/health",
        reuseExistingServer: false,
        timeout: 120_000,
        env: {
          ...(process.env as Record<string, string>),
          AI_SERVICE_API_KEY: process.env.E2E_AI_SERVICE_API_KEY ?? "",
        },
      }
    : {
        command: `"${process.execPath}" "${backendTsx}" "${mockAiScript}"`,
        url: "http://127.0.0.1:8001/health",
        reuseExistingServer: false,
        timeout: 60_000,
        env: {
          ...(process.env as Record<string, string>),
          MOCK_AI_PORT: "8001",
          MOCK_AI_CONTROL: "1",
          AI_SERVICE_API_KEY: process.env.E2E_AI_SERVICE_API_KEY ?? "",
        },
      };

export default defineConfig({
  testDir: "./e2e",
  testIgnore: isRemote || e2eAiMode === "real" ? ["**/ai-down.spec.ts"] : undefined,
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"], ["html", { open: "never" }]],
  globalSetup: "./e2e/global-setup.ts",
  use: {
    baseURL: isRemote ? process.env.E2E_BASE_URL : "http://127.0.0.1:5174",
    trace: isRemote ? "off" : "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: isRemote
    ? undefined
    : [
        aiWebServer,
        {
          command: `"${process.execPath}" "${backendTsx}" ./e2e/global-setup.ts --serve`,
          url: "http://127.0.0.1:3100/api/health",
          reuseExistingServer: false,
          timeout: 120_000,
          env: {
            ...(process.env as Record<string, string>),
          },
        },
        {
          command: "npx vite --host 127.0.0.1 --port 5174 --strictPort --bypass-lock",
          url: "http://127.0.0.1:5174/login",
          reuseExistingServer: false,
          timeout: 60_000,
          env: {
            ...(process.env as Record<string, string>),
            E2E_API_TARGET: "http://127.0.0.1:3100",
          },
        },
      ],
});
