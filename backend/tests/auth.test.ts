import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import request, { type Response } from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { createPrismaClient } from "../src/db/prisma.js";
import { signSession } from "../src/modules/auth/auth.service.js";
import { resetDb } from "./helpers/db.js";

const prisma = createPrismaClient();

interface ErrorBody {
  error: {
    code: string;
    message: string;
    details?: {
      fieldErrors?: Record<string, string[]>;
    };
  };
}

interface AdminBody {
  admin: {
    id: string;
    email: string;
    name: string;
  };
}

function getSetCookies(res: Response): string[] {
  const raw: unknown = res.headers["set-cookie"];
  if (Array.isArray(raw)) {
    return raw.map(String);
  }
  if (typeof raw === "string") {
    return [raw];
  }
  return [];
}

function makeEnv(nodeEnv: "test" | "production" = "test") {
  return loadEnv({
    NODE_ENV: nodeEnv,
    DATABASE_URL: process.env.DATABASE_URL,
    JWT_SECRET: process.env.JWT_SECRET,
    AI_SERVICE_URL: process.env.AI_SERVICE_URL,
    AI_SERVICE_API_KEY: process.env.AI_SERVICE_API_KEY,
    TRUST_PROXY_HOPS: "0",
  });
}

async function createSeededAdmin(email = "admin@gymnasyum.local", password = "secret-password-123") {
  const passwordHash = await bcrypt.hash(password, 4);
  return prisma.admin.create({
    data: {
      email: email.toLowerCase(),
      passwordHash,
      name: "Admin Gymnasyum",
    },
  });
}

describe("auth API", () => {
  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("logs in with valid credentials, sets httpOnly cookie, returns profile without passwordHash, and supports /me and /logout", async () => {
    const admin = await createSeededAdmin();
    const app = createApp({ prisma, env: makeEnv("test") });

    const loginRes = await request(app)
      .post("/api/auth/login")
      .send({ email: "ADMIN@GYMNASYUM.LOCAL", password: "secret-password-123" });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body).toEqual({
      admin: {
        id: admin.id,
        email: admin.email,
        name: admin.name,
      },
    });
    expect(JSON.stringify(loginRes.body)).not.toContain("passwordHash");

    const sessionCookie = getSetCookies(loginRes)[0] ?? "";
    expect(sessionCookie).toContain("session=");
    expect(sessionCookie).toContain("HttpOnly");
    expect(sessionCookie).toContain("SameSite=Lax");
    expect(sessionCookie).not.toContain("Secure");

    const meRes = await request(app).get("/api/auth/me").set("Cookie", sessionCookie);
    expect(meRes.status).toBe(200);
    expect(meRes.body).toEqual({
      admin: {
        id: admin.id,
        email: admin.email,
        name: admin.name,
      },
    });
    expect(JSON.stringify(meRes.body)).not.toContain("passwordHash");

    const logoutRes = await request(app).post("/api/auth/logout").set("Cookie", sessionCookie);
    expect(logoutRes.status).toBe(204);
    const cleared = getSetCookies(logoutRes)[0] ?? "";
    expect(cleared).toContain("session=;");
  });

  it("sets Secure cookie attribute when NODE_ENV=production", async () => {
    await createSeededAdmin();
    const app = createApp({ prisma, env: makeEnv("production") });

    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: "admin@gymnasyum.local", password: "secret-password-123" });

    expect(res.status).toBe(200);
    const sessionCookie = getSetCookies(res)[0] ?? "";
    expect(sessionCookie).toContain("Secure");
    expect(sessionCookie).toContain("HttpOnly");
  });

  it("returns identical 401 message for wrong password and unknown email", async () => {
    await createSeededAdmin();
    const app = createApp({ prisma, env: makeEnv("test") });

    const wrongPw = await request(app)
      .post("/api/auth/login")
      .send({ email: "admin@gymnasyum.local", password: "wrong-password" });
    const unknownEmail = await request(app)
      .post("/api/auth/login")
      .send({ email: "nobody@gymnasyum.local", password: "wrong-password" });

    expect(wrongPw.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPw.body).toEqual(unknownEmail.body);
    expect(wrongPw.body).toEqual({
      error: {
        code: "INVALID_CREDENTIALS",
        message: "Email atau kata sandi salah.",
      },
    });
  });

  it("returns 422 with Indonesian fieldErrors when email or password is empty", async () => {
    const app = createApp({ prisma, env: makeEnv("test") });

    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: "", password: "" });

    expect(res.status).toBe(422);
    const body = res.body as ErrorBody;
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.details?.fieldErrors?.email).toBeDefined();
    expect(body.error.details?.fieldErrors?.password).toBeDefined();
  });

  it("rate limits after 10 failed login attempts per email+IP without counting successful logins", async () => {
    await createSeededAdmin();
    const app = createApp({ prisma, env: makeEnv("test") });

    for (let i = 0; i < 3; i += 1) {
      const ok = await request(app)
        .post("/api/auth/login")
        .send({ email: "admin@gymnasyum.local", password: "secret-password-123" });
      expect(ok.status).toBe(200);
    }

    for (let i = 0; i < 10; i += 1) {
      const fail = await request(app)
        .post("/api/auth/login")
        .send({ email: "admin@gymnasyum.local", password: "wrong-password" });
      expect(fail.status).toBe(401);
    }

    const blocked = await request(app)
      .post("/api/auth/login")
      .send({ email: "admin@gymnasyum.local", password: "wrong-password" });
    expect(blocked.status).toBe(429);
    expect((blocked.body as ErrorBody).error.code).toBe("RATE_LIMITED");

    const otherEmail = await request(app)
      .post("/api/auth/login")
      .send({ email: "other@gymnasyum.local", password: "wrong-password" });
    expect(otherEmail.status).toBe(401);
  }, 15_000);

  it("rejects /api/auth/me without cookie, with expired token, or with invalid signature", async () => {
    const admin = await createSeededAdmin();
    const env = makeEnv("test");
    const app = createApp({ prisma, env });

    expect((await request(app).get("/api/auth/me")).status).toBe(401);

    const expiredToken = jwt.sign(
      { sub: admin.id, email: admin.email },
      env.JWT_SECRET,
      { algorithm: "HS256", expiresIn: -10 },
    );
    expect(
      (await request(app).get("/api/auth/me").set("Cookie", `session=${expiredToken}`)).status,
    ).toBe(401);

    const wrongSig = jwt.sign(
      { sub: admin.id, email: admin.email },
      "different-secret-at-least-32-chars-long",
      { algorithm: "HS256", expiresIn: "1h" },
    );
    expect(
      (await request(app).get("/api/auth/me").set("Cookie", `session=${wrongSig}`)).status,
    ).toBe(401);

    const validCookie = `session=${signSession(admin, env)}`;
    const okRes = await request(app).get("/api/auth/me").set("Cookie", validCookie);
    expect(okRes.status).toBe(200);
    expect((okRes.body as AdminBody).admin.id).toBe(admin.id);
  });
});
