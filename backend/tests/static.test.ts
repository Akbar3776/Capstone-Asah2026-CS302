import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadEnv, type Env } from "../src/config/env.js";

function makeEnv(overrides: Record<string, string | undefined> = {}): Env {
  return loadEnv({
    NODE_ENV: "production",
    PORT: "3000",
    DATABASE_URL: "postgresql://postgres:postgres@localhost:5433/gymnasyum",
    JWT_SECRET: "a".repeat(32),
    JWT_EXPIRES_IN: "8h",
    TRUST_PROXY_HOPS: "1",
    AI_SERVICE_URL: "http://localhost:7860",
    AI_SERVICE_API_KEY: "test-key",
    AI_PREDICT_TIMEOUT_MS: "5000",
    AI_DRAFT_TIMEOUT_MS: "25000",
    ...overrides,
  });
}

describe("static web dist serving (T54)", () => {
  let fixtureDir = "";
  let emptyDir = "";

  beforeAll(() => {
    fixtureDir = mkdtempSync(path.join(os.tmpdir(), "gymnasyum-web-dist-"));
    mkdirSync(path.join(fixtureDir, "assets"), { recursive: true });
    writeFileSync(
      path.join(fixtureDir, "index.html"),
      "<!doctype html><html><head><title>Gymnasyum</title></head><body><div id=\"root\">Gymnasyum</div></body></html>",
      "utf-8",
    );
    writeFileSync(
      path.join(fixtureDir, "assets", "app.js"),
      "console.log('gymnasyum-static-asset');",
      "utf-8",
    );

    emptyDir = mkdtempSync(path.join(os.tmpdir(), "gymnasyum-empty-dist-"));
  });

  afterAll(() => {
    if (fixtureDir) {
      rmSync(fixtureDir, { recursive: true, force: true });
    }
    if (emptyDir) {
      rmSync(emptyDir, { recursive: true, force: true });
    }
  });

  it("serves index.html, static assets, SPA fallback, and keeps /api 404 JSON with helmet headers", async () => {
    const app = createApp({
      env: makeEnv({ WEB_DIST_DIR: fixtureDir }),
    });

    const rootRes = await request(app).get("/");
    expect(rootRes.status).toBe(200);
    expect(rootRes.headers["content-type"]).toMatch(/text\/html/);
    expect(rootRes.text).toContain("<div id=\"root\">Gymnasyum</div>");
    expect(rootRes.headers["x-content-type-options"]).toBe("nosniff");
    expect(rootRes.headers["content-security-policy"]).toBeDefined();
    expect(rootRes.headers["x-powered-by"]).toBeUndefined();

    const spaRes = await request(app).get("/customers/abc");
    expect(spaRes.status).toBe(200);
    expect(spaRes.headers["content-type"]).toMatch(/text\/html/);
    expect(spaRes.text).toContain("<div id=\"root\">Gymnasyum</div>");
    expect(spaRes.headers["x-content-type-options"]).toBe("nosniff");
    expect(spaRes.headers["content-security-policy"]).toBeDefined();

    const assetRes = await request(app).get("/assets/app.js");
    expect(assetRes.status).toBe(200);
    expect(assetRes.text).toContain("gymnasyum-static-asset");

    const healthRes = await request(app).get("/api/health");
    expect(healthRes.status).toBe(200);
    expect(healthRes.body).toEqual({ status: "ok" });

    const missingApiRes = await request(app).get("/api/tidak-ada");
    expect(missingApiRes.status).toBe(404);
    expect(missingApiRes.headers["content-type"]).toMatch(/application\/json/);
    expect(missingApiRes.body).toMatchObject({ error: { code: "NOT_FOUND" } });

    const postFallbackRes = await request(app).post("/customers/abc");
    expect(postFallbackRes.status).toBe(404);
    expect(postFallbackRes.headers["content-type"]).toMatch(/application\/json/);
    expect(postFallbackRes.body).toMatchObject({ error: { code: "NOT_FOUND" } });
  });

  it("returns 404 JSON on GET / when WEB_DIST_DIR is not configured", async () => {
    const app = createApp({
      env: makeEnv(),
    });

    const res = await request(app).get("/");
    expect(res.status).toBe(404);
    expect(res.headers["content-type"]).toMatch(/application\/json/);
    expect(res.body).toMatchObject({ error: { code: "NOT_FOUND" } });
  });

  it("validates WEB_DIST_DIR presence of index.html, absolute path, and empty string handling", () => {
    expect(() => makeEnv({ WEB_DIST_DIR: emptyDir })).toThrow(/WEB_DIST_DIR.*index\.html/i);
    expect(() => makeEnv({ WEB_DIST_DIR: "relative/web/dist" })).toThrow(/WEB_DIST_DIR.*absolut/i);

    const envWithEmpty = loadEnv({
      NODE_ENV: "development",
      DATABASE_URL: "postgresql://postgres:postgres@localhost:5433/gymnasyum",
      JWT_SECRET: "a".repeat(32),
      AI_SERVICE_URL: "http://localhost:8001",
      AI_SERVICE_API_KEY: "test-key",
      WEB_DIST_DIR: "",
    });
    expect(envWithEmpty.WEB_DIST_DIR).toBeUndefined();
  });
});
