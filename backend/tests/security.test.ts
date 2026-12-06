import bcrypt from "bcryptjs";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { createPrismaClient } from "../src/db/prisma.js";
import { signSession } from "../src/modules/auth/auth.service.js";
import { resetDb } from "./helpers/db.js";

const prisma = createPrismaClient();

function makeEnv(trustProxyHops = "1") {
  return loadEnv({
    NODE_ENV: "test",
    DATABASE_URL: process.env.DATABASE_URL,
    JWT_SECRET: process.env.JWT_SECRET,
    AI_SERVICE_URL: process.env.AI_SERVICE_URL,
    AI_SERVICE_API_KEY: process.env.AI_SERVICE_API_KEY,
    TRUST_PROXY_HOPS: trustProxyHops,
  });
}

const SAMPLE_UUID = "10000000-0000-4000-8000-000000000001";

const PROTECTED_ENDPOINTS: Array<{
  method: "get" | "post" | "put" | "patch" | "delete";
  path: string;
}> = [
  { method: "post", path: "/api/auth/logout" },
  { method: "get", path: "/api/auth/me" },
  { method: "get", path: "/api/customers" },
  { method: "post", path: "/api/customers" },
  { method: "get", path: `/api/customers/${SAMPLE_UUID}` },
  { method: "patch", path: `/api/customers/${SAMPLE_UUID}` },
  { method: "delete", path: `/api/customers/${SAMPLE_UUID}` },
  { method: "get", path: "/api/schedules" },
  { method: "post", path: "/api/schedules" },
  { method: "get", path: `/api/schedules/${SAMPLE_UUID}` },
  { method: "patch", path: `/api/schedules/${SAMPLE_UUID}` },
  { method: "delete", path: `/api/schedules/${SAMPLE_UUID}` },
  { method: "post", path: `/api/schedules/${SAMPLE_UUID}/participants` },
  { method: "delete", path: `/api/schedules/${SAMPLE_UUID}/participants/${SAMPLE_UUID}` },
  { method: "patch", path: `/api/bookings/${SAMPLE_UUID}` },
  { method: "get", path: "/api/reminders" },
  { method: "post", path: "/api/reminders" },
  { method: "get", path: `/api/reminders/${SAMPLE_UUID}` },
  { method: "patch", path: `/api/reminders/${SAMPLE_UUID}` },
  { method: "delete", path: `/api/reminders/${SAMPLE_UUID}` },
  { method: "post", path: `/api/reminders/${SAMPLE_UUID}/status` },
  { method: "post", path: `/api/reminders/${SAMPLE_UUID}/draft/generate` },
  { method: "put", path: `/api/reminders/${SAMPLE_UUID}/draft` },
  { method: "post", path: "/api/priorities/refresh" },
  { method: "get", path: "/api/dashboard/summary" },
];

describe("security baseline & hardening (T63)", () => {
  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("rejects all 25 protected endpoints with 401 UNAUTHENTICATED when session cookie is missing", async () => {
    const app = createApp({ prisma, env: makeEnv("1") });

    for (const endpoint of PROTECTED_ENDPOINTS) {
      const res = await request(app)[endpoint.method](endpoint.path).send({});
      expect(res.status, `${endpoint.method.toUpperCase()} ${endpoint.path}`).toBe(401);
      expect(res.body).toMatchObject({
        error: {
          code: "UNAUTHENTICATED",
        },
      });
    }
  });

  it("sets trust proxy, helmet headers, rate limit headers, hides stack on 500, and enforces 100kb payload limit", async () => {
    const env = makeEnv("1");
    const app = createApp({
      prisma,
      env,
      configureRoutes: (expressApp) => {
        expressApp.get("/api/test-boom", () => {
          throw new Error("secret db crash detail");
        });
      },
    });

    expect(app.get("trust proxy")).toBe(1);

    const healthRes = await request(app).get("/api/health");
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers["x-content-type-options"]).toBe("nosniff");
    expect(healthRes.headers["x-powered-by"]).toBeUndefined();

    const admin = await prisma.admin.create({
      data: {
        email: "sec-admin@gymnasyum.local",
        passwordHash: await bcrypt.hash("secret-password-123", 4),
        name: "Security Admin",
      },
    });
    const token = signSession(admin, env);

    const meRes = await request(app)
      .get("/api/auth/me")
      .set("Cookie", [`session=${token}`]);
    expect(meRes.status).toBe(200);
    expect(meRes.headers["ratelimit"]).toBeDefined();

    const boomRes = await request(app)
      .get("/api/test-boom")
      .set("Cookie", [`session=${token}`]);
    expect(boomRes.status).toBe(500);
    expect(boomRes.body).toEqual({
      error: {
        code: "INTERNAL",
        message: "Terjadi kesalahan internal server.",
      },
    });
    expect(JSON.stringify(boomRes.body)).not.toContain("secret db crash detail");
    expect(JSON.stringify(boomRes.body)).not.toContain("stack");

    const hugeRes = await request(app)
      .post("/api/customers")
      .set("Cookie", [`session=${token}`])
      .send({ name: "a".repeat(110 * 1024) });
    expect(hugeRes.status).toBe(413);
    expect(hugeRes.body).toMatchObject({
      error: {
        code: "PAYLOAD_TOO_LARGE",
      },
    });
  });

  it("never exposes passwordHash or password_hash in authenticated or login responses", async () => {
    const env = makeEnv("0");
    const app = createApp({ prisma, env });

    const admin = await prisma.admin.create({
      data: {
        email: "hashcheck@gymnasyum.local",
        passwordHash: await bcrypt.hash("secret-password-123", 4),
        name: "Hash Check Admin",
      },
    });
    const token = signSession(admin, env);

    const loginRes = await request(app)
      .post("/api/auth/login")
      .send({ email: "hashcheck@gymnasyum.local", password: "secret-password-123" });
    expect(loginRes.status).toBe(200);

    const cookieHeader = [`session=${token}`];
    const [meRes, custRes, schedRes, remRes, dashRes] = await Promise.all([
      request(app).get("/api/auth/me").set("Cookie", cookieHeader),
      request(app).get("/api/customers").set("Cookie", cookieHeader),
      request(app).get("/api/schedules").set("Cookie", cookieHeader),
      request(app).get("/api/reminders").set("Cookie", cookieHeader),
      request(app).get("/api/dashboard/summary").set("Cookie", cookieHeader),
    ]);

    for (const res of [loginRes, meRes, custRes, schedRes, remRes, dashRes]) {
      expect(res.status).toBe(200);
      const serialized = JSON.stringify(res.body);
      expect(serialized).not.toContain("passwordHash");
      expect(serialized).not.toContain("password_hash");
    }
  });
});
