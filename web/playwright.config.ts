import crypto from "node:crypto";
import path from "node:path";
import process from "node:process";
import { defineConfig, devices } from "@playwright/test";

const isRemote = Boolean(process.env.E2E_BASE_URL?.trim());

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

const backendTsx = path.resolve(
  import.meta.dirname,
  "../backend/node_modules/tsx/dist/cli.mjs",
);

export default defineConfig({
  testDir: "./e2e",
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
