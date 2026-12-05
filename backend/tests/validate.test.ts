import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { envSchema, loadEnv } from "../src/config/env.js";
import { HttpError, parse, parseId } from "../src/lib/validate.js";

describe("env & validation helpers", () => {
  it("throws invalid variable names without leaking secret values", () => {
    const leakedSecret = "short-secret-value-do-not-leak";
    const leakedApiKey = "secret-key-should-not-appear";

    let caught: Error | undefined;
    try {
      loadEnv({
        NODE_ENV: "development",
        DATABASE_URL: "invalid-url",
        JWT_SECRET: leakedSecret,
        AI_SERVICE_URL: "not-a-url",
        AI_SERVICE_API_KEY: "",
      });
    } catch (err) {
      caught = err as Error;
    }

    expect(caught).toBeInstanceOf(Error);
    expect(caught?.message).toContain("DATABASE_URL");
    expect(caught?.message).toContain("JWT_SECRET");
    expect(caught?.message).toContain("AI_SERVICE_URL");
    expect(caught?.message).toContain("AI_SERVICE_API_KEY");
    expect(caught?.message).not.toContain(leakedSecret);
    expect(caught?.message).not.toContain(leakedApiKey);
  });

  it("loads valid runtime env with defaults", () => {
    const env = loadEnv({
      DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/gymnasyum",
      JWT_SECRET: "a".repeat(32),
      AI_SERVICE_URL: "http://localhost:8001",
      AI_SERVICE_API_KEY: "dev-key",
    });

    expect(env.NODE_ENV).toBe("development");
    expect(env.PORT).toBe(3000);
    expect(env.JWT_EXPIRES_IN).toBe("8h");
    expect(env.TRUST_PROXY_HOPS).toBe(0);
    expect(env.AI_PREDICT_TIMEOUT_MS).toBe(5000);
    expect(env.AI_DRAFT_TIMEOUT_MS).toBe(25000);
  });

  it("parse throws 422 VALIDATION_ERROR with fieldErrors", () => {
    const schema = z.object({
      name: z.string().min(1, "Nama wajib diisi"),
      age: z.number().int().min(1),
    });

    let caught: unknown;
    try {
      parse(schema, { name: "", age: 0 });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(HttpError);
    const httpErr = caught as HttpError;
    expect(httpErr.status).toBe(422);
    expect(httpErr.code).toBe("VALIDATION_ERROR");
    expect(httpErr.details).toEqual({
      fieldErrors: {
        name: ["Nama wajib diisi"],
        age: [expect.any(String)],
      },
    });
  });

  it("parseId validates UUID and throws 404 on invalid input", () => {
    const validId = "10000000-0000-4000-8000-000000000001";
    expect(parseId(validId)).toBe(validId);

    expect(() => parseId("abc")).toThrowError(HttpError);
    try {
      parseId("abc");
    } catch (err) {
      const httpErr = err as HttpError;
      expect(httpErr.status).toBe(404);
      expect(httpErr.code).toBe("NOT_FOUND");
    }
  });

  it("keeps backend/.env.example synced with all runtime env keys", () => {
    const examplePath = path.resolve(import.meta.dirname, "../.env.example");
    const content = readFileSync(examplePath, "utf-8");
    const exampleKeys = new Set(
      content
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && !line.startsWith("#") && line.includes("="))
        .map((line) => line.split("=", 1)[0]?.trim() ?? ""),
    );

    for (const key of Object.keys(envSchema.shape)) {
      expect(exampleKeys.has(key), `Missing ${key} in backend/.env.example`).toBe(true);
    }
  });
});
