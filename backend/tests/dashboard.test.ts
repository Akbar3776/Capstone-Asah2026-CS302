import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { createPrismaClient } from "../src/db/prisma.js";
import type { AiClient } from "../src/lib/ai-client.js";
import { signSession } from "../src/modules/auth/auth.service.js";
import { getMondayWibDateKey } from "../src/modules/dashboard/dashboard.service.js";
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

const dummyAiClient: AiClient = {
  predict: () => Promise.reject(new Error("not used")),
  generateDraft: () => Promise.reject(new Error("not used")),
};

async function makeAuthCookie() {
  const env = makeEnv();
  const admin = await prisma.admin.create({
    data: {
      email: "admin@gymnasyum.local",
      passwordHash: "$2b$04$dummyhashvaluefortests000000000000000000000000000000",
      name: "Admin Sari",
    },
  });
  const token = signSession(admin, env);
  return { cookie: `session=${token}`, adminId: admin.id };
}

function addDaysYmd(ymd: string, days: number): string {
  const dt = new Date(`${ymd}T00:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

describe("GET /api/dashboard/summary (T58)", () => {
  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("returns 401 when unauthenticated and 422 on invalid weeks param", async () => {
    const app = createApp({ prisma, env: makeEnv(), aiClient: dummyAiClient });

    const unauth = await request(app).get("/api/dashboard/summary");
    expect(unauth.status).toBe(401);

    const { cookie } = await makeAuthCookie();

    for (const bad of ["0", "27", "abc", "-1"]) {
      const res = await request(app)
        .get(`/api/dashboard/summary?weeks=${bad}`)
        .set("Cookie", cookie);
      expect(res.status).toBe(422);
      expect((res.body as { error: { code: string } }).error.code).toBe("VALIDATION_ERROR");
    }
  });

  it("computes status counts, priority distribution including NONE, null rate for empty weeks, and WIB Monday boundaries", async () => {
    const { cookie } = await makeAuthCookie();
    const app = createApp({ prisma, env: makeEnv(), aiClient: dummyAiClient });

    const thisMonday = getMondayWibDateKey(new Date());
    const prevMonday = addDaysYmd(thisMonday, -7);
    const twoWeeksAgoMonday = addDaysYmd(thisMonday, -14);
    const threeWeeksAgoMonday = addDaysYmd(thisMonday, -21);

    const [cHigh, cMed, cLow, cNone] = await Promise.all([
      prisma.customer.create({
        data: {
          name: "Cust High",
          phone: "628000200001",
          segment: "LANSIA",
          joinedAt: new Date("2026-06-01T00:00:00.000Z"),
        },
      }),
      prisma.customer.create({
        data: {
          name: "Cust Med",
          phone: "628000200002",
          segment: "IBU",
          joinedAt: new Date("2026-06-01T00:00:00.000Z"),
        },
      }),
      prisma.customer.create({
        data: {
          name: "Cust Low",
          phone: "628000200003",
          segment: "UMUM",
          joinedAt: new Date("2026-06-01T00:00:00.000Z"),
        },
      }),
      prisma.customer.create({
        data: {
          name: "Cust None",
          phone: "628000200004",
          segment: "MENENGAH_ATAS",
          joinedAt: new Date("2026-06-01T00:00:00.000Z"),
        },
      }),
    ]);

    await prisma.priorityPrediction.createMany({
      data: [
        {
          customerId: cHigh.id,
          label: "HIGH",
          labelRank: 3,
          probLow: 0.05,
          probMedium: 0.15,
          probHigh: 0.8,
          modelVersion: "test-v1",
          features: {},
          predictedAt: new Date(),
        },
        {
          customerId: cMed.id,
          label: "MEDIUM",
          labelRank: 2,
          probLow: 0.2,
          probMedium: 0.65,
          probHigh: 0.15,
          modelVersion: "test-v1",
          features: {},
          predictedAt: new Date(),
        },
        {
          customerId: cLow.id,
          label: "LOW",
          labelRank: 1,
          probLow: 0.85,
          probMedium: 0.12,
          probHigh: 0.03,
          modelVersion: "test-v1",
          features: {},
          predictedAt: new Date(),
        },
      ],
    });

    const sched = await prisma.schedule.create({
      data: {
        className: "Senam Pagi",
        sessionType: "GROUP_CLASS",
        startsAt: new Date(`${thisMonday}T07:00:00.000+07:00`),
      },
    });

    const monday0030Wib = new Date(`${thisMonday}T00:30:00.000+07:00`);
    const sunday2330Wib = new Date(new Date(`${thisMonday}T00:00:00.000+07:00`).getTime() - 30 * 60_000);
    const prevMidWeek = new Date(`${prevMonday}T12:00:00.000+07:00`);
    const threeWeeksMid = new Date(`${threeWeeksAgoMonday}T10:00:00.000+07:00`);

    await prisma.reminder.createMany({
      data: [
        { customerId: cHigh.id, scheduleId: sched.id, type: "REMINDER", status: "SCHEDULED" },
        {
          customerId: cMed.id,
          scheduleId: sched.id,
          type: "REMINDER",
          status: "SENT",
          sentAt: monday0030Wib,
        },
        {
          customerId: cHigh.id,
          scheduleId: sched.id,
          type: "FOLLOW_UP",
          status: "RESPONDED",
          sentAt: new Date(monday0030Wib.getTime() - 60_000),
          closedAt: monday0030Wib,
        },
        {
          customerId: cLow.id,
          scheduleId: sched.id,
          type: "REMINDER",
          status: "NO_RESPONSE",
          sentAt: new Date(sunday2330Wib.getTime() - 60_000),
          closedAt: sunday2330Wib,
        },
        {
          customerId: cMed.id,
          scheduleId: sched.id,
          type: "REMINDER",
          status: "RESPONDED",
          sentAt: new Date(prevMidWeek.getTime() - 60_000),
          closedAt: prevMidWeek,
        },
        {
          customerId: cNone.id,
          scheduleId: sched.id,
          type: "REMINDER",
          status: "NO_RESPONSE",
          sentAt: new Date(threeWeeksMid.getTime() - 60_000),
          closedAt: threeWeeksMid,
        },
      ],
    });

    const res = await request(app).get("/api/dashboard/summary?weeks=4").set("Cookie", cookie);
    expect(res.status).toBe(200);

    const body = res.body as {
      remindersByStatus: Record<string, number>;
      priorityDistribution: Record<string, number>;
      needsFollowUp: number;
      weeklyResponseRate: Array<{
        weekStart: string;
        responded: number;
        noResponse: number;
        rate: number | null;
      }>;
    };

    expect(body.remindersByStatus).toEqual({
      SCHEDULED: 1,
      SENT: 1,
      RESPONDED: 2,
      NO_RESPONSE: 2,
    });
    expect(body.priorityDistribution).toEqual({
      HIGH: 1,
      MEDIUM: 1,
      LOW: 1,
      NONE: 1,
    });
    expect(body.needsFollowUp).toBe(2);

    expect(body.weeklyResponseRate).toEqual([
      { weekStart: threeWeeksAgoMonday, responded: 0, noResponse: 1, rate: 0 },
      { weekStart: twoWeeksAgoMonday, responded: 0, noResponse: 0, rate: null },
      { weekStart: prevMonday, responded: 1, noResponse: 1, rate: 0.5 },
      { weekStart: thisMonday, responded: 1, noResponse: 0, rate: 1 },
    ]);
  });

  it("returns 422 on invalid segment param", async () => {
    const { cookie } = await makeAuthCookie();
    const app = createApp({ prisma, env: makeEnv(), aiClient: dummyAiClient });

    const res = await request(app)
      .get("/api/dashboard/summary?segment=INVALID")
      .set("Cookie", cookie);
    expect(res.status).toBe(422);
    expect((res.body as { error: { code: string } }).error.code).toBe("VALIDATION_ERROR");
  });

  it("filters all summary aggregates and needsFollowUp by segment matching /api/customers", async () => {
    const { cookie } = await makeAuthCookie();
    const app = createApp({ prisma, env: makeEnv(), aiClient: dummyAiClient });

    const thisMonday = getMondayWibDateKey(new Date());
    const prevMonday = addDaysYmd(thisMonday, -7);

    const [lansiaFollowUp, lansiaRecovered, ibuFollowUp] = await Promise.all([
      prisma.customer.create({
        data: {
          name: "Lansia FollowUp",
          phone: "628000300001",
          segment: "LANSIA",
          joinedAt: new Date("2026-06-01T00:00:00.000Z"),
        },
      }),
      prisma.customer.create({
        data: {
          name: "Lansia Recovered",
          phone: "628000300002",
          segment: "LANSIA",
          joinedAt: new Date("2026-06-01T00:00:00.000Z"),
        },
      }),
      prisma.customer.create({
        data: {
          name: "Ibu FollowUp",
          phone: "628000300003",
          segment: "IBU",
          joinedAt: new Date("2026-06-01T00:00:00.000Z"),
        },
      }),
    ]);

    await prisma.priorityPrediction.createMany({
      data: [
        {
          customerId: lansiaRecovered.id,
          label: "HIGH",
          labelRank: 3,
          probLow: 0.05,
          probMedium: 0.15,
          probHigh: 0.8,
          modelVersion: "test-v1",
          features: {},
          predictedAt: new Date(),
        },
        {
          customerId: ibuFollowUp.id,
          label: "LOW",
          labelRank: 1,
          probLow: 0.85,
          probMedium: 0.1,
          probHigh: 0.05,
          modelVersion: "test-v1",
          features: {},
          predictedAt: new Date(),
        },
      ],
    });

    const sched = await prisma.schedule.create({
      data: {
        className: "Senam Pagi",
        sessionType: "GROUP_CLASS",
        startsAt: new Date(`${thisMonday}T07:00:00.000+07:00`),
      },
    });

    const thisMonTime = new Date(`${thisMonday}T09:00:00.000+07:00`);
    const prevMonTime = new Date(`${prevMonday}T09:00:00.000+07:00`);

    await prisma.reminder.createMany({
      data: [
        { customerId: lansiaFollowUp.id, scheduleId: sched.id, type: "REMINDER", status: "SCHEDULED" },
        {
          customerId: lansiaFollowUp.id,
          scheduleId: sched.id,
          type: "REMINDER",
          status: "NO_RESPONSE",
          sentAt: new Date(thisMonTime.getTime() - 60_000),
          closedAt: thisMonTime,
        },
        {
          customerId: lansiaRecovered.id,
          scheduleId: sched.id,
          type: "REMINDER",
          status: "NO_RESPONSE",
          sentAt: new Date(prevMonTime.getTime() - 60_000),
          closedAt: prevMonTime,
        },
        {
          customerId: lansiaRecovered.id,
          scheduleId: sched.id,
          type: "FOLLOW_UP",
          status: "RESPONDED",
          sentAt: new Date(thisMonTime.getTime() - 60_000),
          closedAt: thisMonTime,
        },
        {
          customerId: ibuFollowUp.id,
          scheduleId: sched.id,
          type: "REMINDER",
          status: "SENT",
          sentAt: thisMonTime,
        },
        {
          customerId: ibuFollowUp.id,
          scheduleId: sched.id,
          type: "REMINDER",
          status: "NO_RESPONSE",
          sentAt: new Date(prevMonTime.getTime() - 60_000),
          closedAt: prevMonTime,
        },
      ],
    });

    const [lansiaSummaryRes, lansiaCustRes, allSummaryRes, allCustRes] = await Promise.all([
      request(app).get("/api/dashboard/summary?weeks=2&segment=LANSIA").set("Cookie", cookie),
      request(app).get("/api/customers?needsFollowUp=true&segment=LANSIA").set("Cookie", cookie),
      request(app).get("/api/dashboard/summary?weeks=2").set("Cookie", cookie),
      request(app).get("/api/customers?needsFollowUp=true").set("Cookie", cookie),
    ]);

    expect(lansiaSummaryRes.status).toBe(200);
    expect(lansiaCustRes.status).toBe(200);
    expect(allSummaryRes.status).toBe(200);
    expect(allCustRes.status).toBe(200);

    const lansiaSummary = lansiaSummaryRes.body as {
      remindersByStatus: Record<string, number>;
      priorityDistribution: Record<string, number>;
      needsFollowUp: number;
      weeklyResponseRate: Array<{ weekStart: string; responded: number; noResponse: number; rate: number | null }>;
    };
    const lansiaCustomers = lansiaCustRes.body as { pagination: { totalItems: number } };
    const allSummary = allSummaryRes.body as { needsFollowUp: number };
    const allCustomers = allCustRes.body as { pagination: { totalItems: number } };

    expect(lansiaSummary.remindersByStatus).toEqual({
      SCHEDULED: 1,
      SENT: 0,
      RESPONDED: 1,
      NO_RESPONSE: 2,
    });
    expect(lansiaSummary.priorityDistribution).toEqual({
      HIGH: 1,
      MEDIUM: 0,
      LOW: 0,
      NONE: 1,
    });
    expect(lansiaSummary.needsFollowUp).toBe(1);
    expect(lansiaSummary.needsFollowUp).toBe(lansiaCustomers.pagination.totalItems);
    expect(lansiaSummary.weeklyResponseRate).toEqual([
      { weekStart: prevMonday, responded: 0, noResponse: 1, rate: 0 },
      { weekStart: thisMonday, responded: 1, noResponse: 1, rate: 0.5 },
    ]);

    expect(allSummary.needsFollowUp).toBe(2);
    expect(allSummary.needsFollowUp).toBe(allCustomers.pagination.totalItems);
  });
});
