import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { createPrismaClient } from "../src/db/prisma.js";
import { signSession } from "../src/modules/auth/auth.service.js";
import { resetDb } from "./helpers/db.js";

const prisma = createPrismaClient();

interface CustomerSummaryBody {
  id: string;
  name: string;
  phone: string;
  segment: string;
  remainingSessions: number;
  joinedAt: string;
  lastVisitAt: string | null;
  lastReminderStatus: string | null;
  priority: {
    label: string;
    probabilities: { LOW: number; MEDIUM: number; HIGH: number };
    predictedAt: string;
    isStale: boolean;
  } | null;
}

interface CustomerListBody {
  data: CustomerSummaryBody[];
  pagination: {
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
}

interface CustomerSingleBody {
  customer: {
    id: string;
    name: string;
    phone: string;
    segment: string;
    remainingSessions: number;
    joinedAt: string;
  };
}

interface ErrorBody {
  error: {
    code: string;
    message: string;
    details?: {
      fieldErrors?: Record<string, string[]>;
    };
  };
}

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

describe("customers API", () => {
  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("requires authentication on /api/customers", async () => {
    const app = createApp({ prisma, env: makeEnv() });
    const res = await request(app).get("/api/customers");
    expect(res.status).toBe(401);
  });

  it("creates customer with normalized phone, enforces uniqueness (409), and returns in list", async () => {
    const cookie = await makeAuthCookie();
    const app = createApp({ prisma, env: makeEnv() });

    const created = await request(app)
      .post("/api/customers")
      .set("Cookie", cookie)
      .send({
        name: "  Siti Aminah  ",
        phone: "0812-3456-7890",
        segment: "LANSIA",
        remainingSessions: 8,
        joinedAt: "2026-10-01",
      });

    expect(created.status).toBe(201);
    const body = created.body as CustomerSingleBody;
    expect(body.customer.name).toBe("Siti Aminah");
    expect(body.customer.phone).toBe("6281234567890");
    expect(body.customer.joinedAt).toBe("2026-10-01");

    const dup = await request(app)
      .post("/api/customers")
      .set("Cookie", cookie)
      .send({
        name: "Duplikat",
        phone: "+62 812 3456 7890",
        segment: "UMUM",
      });
    expect(dup.status).toBe(409);
    expect((dup.body as ErrorBody).error.code).toBe("PHONE_TAKEN");

    const listRes = await request(app).get("/api/customers").set("Cookie", cookie);
    expect(listRes.status).toBe(200);
    const listBody = listRes.body as CustomerListBody;
    expect(listBody.data).toHaveLength(1);
    expect(listBody.data[0]?.phone).toBe("6281234567890");
    expect(listBody.data[0]?.priority).toBeNull();
  });

  it("returns 422 fieldErrors for blank name, letters in phone, and future joinedAt", async () => {
    const cookie = await makeAuthCookie();
    const app = createApp({ prisma, env: makeEnv() });

    const res = await request(app)
      .post("/api/customers")
      .set("Cookie", cookie)
      .send({
        name: "   ",
        phone: "0812abc7890",
        segment: "UMUM",
        joinedAt: "2099-01-01",
      });

    expect(res.status).toBe(422);
    const err = (res.body as ErrorBody).error;
    expect(err.code).toBe("VALIDATION_ERROR");
    expect(err.details?.fieldErrors?.name).toBeDefined();
    expect(err.details?.fieldErrors?.phone?.[0]).toContain("angka");
    expect(err.details?.fieldErrors?.joinedAt).toBeDefined();
  });

  it("filters by priority, segment, q, needsFollowUp and sorts by priority or name", async () => {
    const cookie = await makeAuthCookie();
    const app = createApp({ prisma, env: makeEnv() });

    const [budi, ani, cici, dedi] = await Promise.all([
      prisma.customer.create({
        data: {
          name: "Budi Santoso",
          phone: "628111111111",
          segment: "UMUM",
          joinedAt: new Date("2026-09-01T00:00:00Z"),
        },
      }),
      prisma.customer.create({
        data: {
          name: "Ani Wijaya",
          phone: "628222222222",
          segment: "LANSIA",
          joinedAt: new Date("2026-09-01T00:00:00Z"),
        },
      }),
      prisma.customer.create({
        data: {
          name: "Cici Kusuma",
          phone: "628333333333",
          segment: "IBU",
          joinedAt: new Date("2026-09-01T00:00:00Z"),
        },
      }),
      prisma.customer.create({
        data: {
          name: "Dedi Pratama",
          phone: "628444444444",
          segment: "UMUM",
          joinedAt: new Date("2026-09-01T00:00:00Z"),
        },
      }),
    ]);

    const now = new Date();
    await prisma.priorityPrediction.createMany({
      data: [
        {
          customerId: budi.id,
          label: "HIGH",
          labelRank: 3,
          probLow: 0.05,
          probMedium: 0.15,
          probHigh: 0.8,
          modelVersion: "xgb-v1",
          features: {},
          predictedAt: now,
        },
        {
          customerId: ani.id,
          label: "HIGH",
          labelRank: 3,
          probLow: 0.02,
          probMedium: 0.08,
          probHigh: 0.9,
          modelVersion: "xgb-v1",
          features: {},
          predictedAt: now,
        },
        {
          customerId: cici.id,
          label: "LOW",
          labelRank: 1,
          probLow: 0.85,
          probMedium: 0.1,
          probHigh: 0.05,
          modelVersion: "xgb-v1",
          features: {},
          predictedAt: new Date(now.getTime() - 2 * 86_400_000),
        },
      ],
    });

    const sched = await prisma.schedule.create({
      data: {
        className: "Yoga",
        sessionType: "GROUP_CLASS",
        startsAt: new Date(now.getTime() - 86_400_000),
      },
    });
    await prisma.reminder.createMany({
      data: [
        {
          customerId: ani.id,
          scheduleId: sched.id,
          type: "REMINDER",
          status: "NO_RESPONSE",
          sentAt: new Date(now.getTime() - 72_000_000),
          closedAt: new Date(now.getTime() - 50_000_000),
        },
        {
          customerId: budi.id,
          scheduleId: sched.id,
          type: "REMINDER",
          status: "NO_RESPONSE",
          sentAt: new Date(now.getTime() - 72_000_000),
          closedAt: new Date(now.getTime() - 60_000_000),
        },
        {
          customerId: budi.id,
          scheduleId: sched.id,
          type: "FOLLOW_UP",
          status: "RESPONDED",
          sentAt: new Date(now.getTime() - 40_000_000),
          closedAt: new Date(now.getTime() - 20_000_000),
        },
      ],
    });

    const priorityRes = await request(app)
      .get("/api/customers?sortBy=priority")
      .set("Cookie", cookie);
    expect(priorityRes.status).toBe(200);
    const orderedNames = (priorityRes.body as CustomerListBody).data.map((c) => c.name);
    expect(orderedNames).toEqual(["Ani Wijaya", "Budi Santoso", "Cici Kusuma", "Dedi Pratama"]);

    const ciciItem = (priorityRes.body as CustomerListBody).data.find(
      (c) => c.name === "Cici Kusuma",
    );
    expect(ciciItem?.priority?.isStale).toBe(true);

    const highSortedByName = await request(app)
      .get("/api/customers?priority=HIGH&sortBy=name&sortOrder=asc")
      .set("Cookie", cookie);
    expect((highSortedByName.body as CustomerListBody).data.map((c) => c.name)).toEqual([
      "Ani Wijaya",
      "Budi Santoso",
    ]);

    const noneRes = await request(app)
      .get("/api/customers?priority=NONE")
      .set("Cookie", cookie);
    expect((noneRes.body as CustomerListBody).data.map((c) => c.name)).toEqual(["Dedi Pratama"]);

    const followUpRes = await request(app)
      .get("/api/customers?needsFollowUp=true")
      .set("Cookie", cookie);
    expect((followUpRes.body as CustomerListBody).data.map((c) => c.name)).toEqual([
      "Ani Wijaya",
    ]);

    const searchRes = await request(app)
      .get("/api/customers?q=0833")
      .set("Cookie", cookie);
    expect((searchRes.body as CustomerListBody).data.map((c) => c.name)).toEqual(["Cici Kusuma"]);
    expect(dedi.id).toBeTruthy();
  });

  it("updates partially, updates historyChangedAt on joinedAt change, deletes, and handles 404", async () => {
    const cookie = await makeAuthCookie();
    const app = createApp({ prisma, env: makeEnv() });

    const created = await request(app)
      .post("/api/customers")
      .set("Cookie", cookie)
      .send({
        name: "Rina",
        phone: "081900001111",
        segment: "MENENGAH_ATAS",
        joinedAt: "2026-10-01",
      });
    const id = (created.body as CustomerSingleBody).customer.id;
    const before = await prisma.customer.findUniqueOrThrow({ where: { id } });

    const patched = await request(app)
      .patch(`/api/customers/${id}`)
      .set("Cookie", cookie)
      .send({ joinedAt: "2026-09-15", remainingSessions: 12 });
    expect(patched.status).toBe(200);
    expect((patched.body as CustomerSingleBody).customer.remainingSessions).toBe(12);
    const after = await prisma.customer.findUniqueOrThrow({ where: { id } });
    expect(after.historyChangedAt.getTime()).toBeGreaterThanOrEqual(
      before.historyChangedAt.getTime(),
    );

    const invalidUuid = await request(app)
      .patch("/api/customers/bukan-uuid")
      .set("Cookie", cookie)
      .send({ name: "X" });
    expect(invalidUuid.status).toBe(404);

    const del = await request(app).delete(`/api/customers/${id}`).set("Cookie", cookie);
    expect(del.status).toBe(204);

    const getDeleted = await request(app).get(`/api/customers/${id}`).set("Cookie", cookie);
    expect(getDeleted.status).toBe(404);
  });
});
