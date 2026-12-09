import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { createPrismaClient } from "../src/db/prisma.js";
import { signSession } from "../src/modules/auth/auth.service.js";
import { resetDb } from "./helpers/db.js";

const prisma = createPrismaClient();

function makeEnv() {
  return loadEnv({
    NODE_ENV: "test",
    DATABASE_URL: process.env.DATABASE_URL,
    JWT_SECRET: process.env.JWT_SECRET,
    AI_SERVICE_URL: process.env.AI_SERVICE_URL,
    AI_SERVICE_API_KEY: process.env.AI_SERVICE_API_KEY,
    TRUST_PROXY_HOPS: "0",
  });
}

async function makeAuthCookie() {
  const env = makeEnv();
  const admin = await prisma.admin.create({
    data: {
      email: "admin@gymnasyum.local",
      passwordHash: "$2b$04$dummyhashvaluefortests000000000000000000000000000000",
      name: "Admin",
    },
  });
  return `session=${signSession(admin, env)}`;
}

interface ImportErrorRow {
  line: number;
  field: string;
  message: string;
}

interface ImportErrorBody {
  error: {
    code: string;
    message: string;
    details?: {
      rows?: ImportErrorRow[];
    };
  };
}

describe("POST /api/customers/import (T98)", () => {
  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("returns 401 when unauthenticated", async () => {
    const app = createApp({ prisma, env: makeEnv() });
    const res = await request(app)
      .post("/api/customers/import")
      .send({ csv: "name,phone,segment,remaining_sessions,joined_at\n" });
    expect(res.status).toBe(401);
  });

  it("imports 3 valid rows, normalizes phone numbers, and leaves priority null", async () => {
    const cookie = await makeAuthCookie();
    const app = createApp({ prisma, env: makeEnv() });

    const csv = [
      "name,phone,segment,remaining_sessions,joined_at",
      "Siti Rahayu,081122334455,IBU,8,2026-06-01",
      "Budi Santoso,+6281234567890,MENENGAH_ATAS,0,2026-07-15",
      "Dewi Lestari,6280000999888,LANSIA,12,2026-08-20",
    ].join("\n");

    const res = await request(app)
      .post("/api/customers/import")
      .set("Cookie", cookie)
      .send({ csv });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ created: 3 });

    const rows = await prisma.customer.findMany({
      include: { priorityPrediction: true },
      orderBy: { name: "asc" },
    });
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => [r.name, r.phone, r.segment, r.remainingSessions])).toEqual([
      ["Budi Santoso", "6281234567890", "MENENGAH_ATAS", 0],
      ["Dewi Lestari", "6280000999888", "LANSIA", 12],
      ["Siti Rahayu", "6281122334455", "IBU", 8],
    ]);
    expect(rows.every((r) => r.priorityPrediction === null)).toBe(true);
  });

  it("rejects all-or-nothing with 422 IMPORT_INVALID and line numbers when any row is invalid", async () => {
    const cookie = await makeAuthCookie();
    const app = createApp({ prisma, env: makeEnv() });

    const csv = [
      "name,phone,segment,remaining_sessions,joined_at",
      "Siti Rahayu,081122334455,IBU,8,2026-06-01",
      "Budi Santoso,0812abc67890,INVALID_SEG,-1,2026-99-99",
      "Dewi Lestari,6280000999888,LANSIA,5,2026-08-20",
    ].join("\n");

    const res = await request(app)
      .post("/api/customers/import")
      .set("Cookie", cookie)
      .send({ csv });

    expect(res.status).toBe(422);
    const body = res.body as ImportErrorBody;
    expect(body.error.code).toBe("IMPORT_INVALID");
    const rowErrors = body.error.details?.rows ?? [];
    expect(rowErrors.length).toBeGreaterThanOrEqual(1);
    expect(rowErrors.every((r) => r.line === 3)).toBe(true);
    expect(rowErrors.map((r) => r.field)).toEqual(
      expect.arrayContaining(["phone", "segment", "remaining_sessions", "joined_at"]),
    );

    const count = await prisma.customer.count();
    expect(count).toBe(0);
  });

  it("rejects duplicate phones within the CSV file (after normalization) and saves 0 rows", async () => {
    const cookie = await makeAuthCookie();
    const app = createApp({ prisma, env: makeEnv() });

    const csv = [
      "name,phone,segment,remaining_sessions,joined_at",
      "Customer Satu,081122334455,IBU,4,2026-06-01",
      "Customer Dua,+6281122334455,UMUM,2,2026-06-02",
    ].join("\n");

    const res = await request(app)
      .post("/api/customers/import")
      .set("Cookie", cookie)
      .send({ csv });

    expect(res.status).toBe(422);
    const body = res.body as ImportErrorBody;
    expect(body.error.code).toBe("IMPORT_INVALID");
    expect(body.error.details?.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          line: 3,
          field: "phone",
        }),
      ]),
    );
    expect(await prisma.customer.count()).toBe(0);
  });

  it("rejects phones already registered in DB and keeps existing DB unchanged", async () => {
    const cookie = await makeAuthCookie();
    const app = createApp({ prisma, env: makeEnv() });

    await prisma.customer.create({
      data: {
        name: "Existing Customer",
        phone: "6281122334455",
        segment: "UMUM",
        remainingSessions: 3,
        joinedAt: new Date("2026-05-01T00:00:00.000Z"),
      },
    });

    const csv = [
      "name,phone,segment,remaining_sessions,joined_at",
      "Baru Satu,6281199998888,IBU,4,2026-06-01",
      "Bentrok DB,081122334455,LANSIA,2,2026-06-02",
    ].join("\n");

    const res = await request(app)
      .post("/api/customers/import")
      .set("Cookie", cookie)
      .send({ csv });

    expect(res.status).toBe(422);
    const body = res.body as ImportErrorBody;
    expect(body.error.code).toBe("IMPORT_INVALID");
    expect(body.error.details?.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          line: 3,
          field: "phone",
        }),
      ]),
    );
    expect(await prisma.customer.count()).toBe(1);
  });

  it("rejects wrong CSV header, empty CSV, and >500 data rows", async () => {
    const cookie = await makeAuthCookie();
    const app = createApp({ prisma, env: makeEnv() });

    const wrongHeader = [
      "customer_id,name,phone,segment,remaining_sessions,joined_at",
      "1,Siti,081122334455,IBU,8,2026-06-01",
    ].join("\n");
    const wrongRes = await request(app)
      .post("/api/customers/import")
      .set("Cookie", cookie)
      .send({ csv: wrongHeader });
    expect(wrongRes.status).toBe(422);
    expect((wrongRes.body as ImportErrorBody).error.code).toBe("IMPORT_INVALID");

    const emptyRes = await request(app)
      .post("/api/customers/import")
      .set("Cookie", cookie)
      .send({ csv: "name,phone,segment,remaining_sessions,joined_at\n" });
    expect(emptyRes.status).toBe(422);
    expect((emptyRes.body as ImportErrorBody).error.code).toBe("IMPORT_INVALID");

    const manyRows = ["name,phone,segment,remaining_sessions,joined_at"];
    for (let idx = 0; idx < 501; idx += 1) {
      const suffix = String(idx).padStart(4, "0");
      manyRows.push(`A,6280000${suffix}0,UMUM,1,2026-06-01`);
    }
    const tooManyRes = await request(app)
      .post("/api/customers/import")
      .set("Cookie", cookie)
      .send({ csv: manyRows.join("\n") });
    expect(tooManyRes.status).toBe(422);
    expect((tooManyRes.body as ImportErrorBody).error.code).toBe("IMPORT_INVALID");
    expect(await prisma.customer.count()).toBe(0);
  });
});
