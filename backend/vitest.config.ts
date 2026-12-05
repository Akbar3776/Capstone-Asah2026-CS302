import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    env: {
      DATABASE_URL:
        process.env.DATABASE_URL_TEST ??
        "postgresql://postgres:postgres@localhost:5433/gymnasyum_test",
      JWT_SECRET: "test-jwt-secret-minimum-32-characters-long",
      AI_SERVICE_URL: "http://127.0.0.1:9",
      AI_SERVICE_API_KEY: "test",
      NODE_ENV: "test",
    },
    fileParallelism: false,
    globalSetup: ["./tests/helpers/db.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/server.ts"],
      thresholds: {
        lines: 70,
      },
    },
  },
});
