import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { createPrismaClient } from "../src/db/prisma.js";
import type { AiClient, PredictCustomerInput } from "../src/lib/ai-client.js";
import { HttpError } from "../src/lib/validate.js";
import { signSession } from "../src/modules/auth/auth.service.js";
import { isPredictionStale } from "../src/modules/customers/customers.service.js";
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
      name: "Admin Sari",
    },
  });
  const token = signSession(admin, env);
  return { cookie: `session=${token}`, adminId: admin.id };
}

function makeFakeAiClient(overrides?: Partial<AiClient>): {
  aiClient: AiClient;
  predictMock: ReturnType<typeof vi.fn<AiClient["predict"]>>;
} {
  const predictMock = vi.fn<AiClient["predict"]>((items: PredictCustomerInput[]) =>
    Promise.resolve({
      modelVersion: "test-model-v1",
      predictions: items.map((item) => ({
        customerId: item.customerId,
        label:
          item.features.consecutive_no_response >= 1 || item.features.days_since_last_visit > 21
            ? "HIGH"
            : "LOW",
        probabilities:
          item.features.consecutive_no_response >= 1 || item.features.days_since_last_visit > 21
            ? { LOW: 0.05, MEDIUM: 0.15, HIGH: 0.8 }
            : { LOW: 0.8, MEDIUM: 0.15, HIGH: 0.05 },
      })),
    }),
  );
  const generateDraftMock = vi.fn<AiClient["generateDraft"]>(() =>
    Promise.resolve({
      content: "Halo",
      source: "TEMPLATE" as const,
      fallbackReason: null,
    }),
  );
  return {
    aiClient: {
      predict: overrides?.predict ?? predictMock,
      generateDraft: overrides?.generateDraft ?? generateDraftMock,
    },
    predictMock,
  };
}

describe("POST /api/priorities/refresh (T50)", () => {
  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("refreshes only stale customers including previous-WIB-day predictions, and skips AI when none stale", async () => {
    const { cookie } = await makeAuthCookie();
    const { aiClient, predictMock } = makeFakeAiClient();
    const app = createApp({ prisma, env: makeEnv(), aiClient });

    const now = new Date();
    const yesterday = new Date(now.getTime() - 2 * 86_400_000);

    const cFresh = await prisma.customer.create({
      data: {
        name: "Budi Segar",
        phone: "628000100001",
        segment: "UMUM",
        joinedAt: new Date("2026-06-01T00:00:00.000Z"),
        historyChangedAt: yesterday,
      },
    });
    const cOldDay = await prisma.customer.create({
      data: {
        name: "Siti Kemarin",
        phone: "628000100002",
        segment: "LANSIA",
        joinedAt: new Date("2026-06-01T00:00:00.000Z"),
        historyChangedAt: new Date(yesterday.getTime() - 86_400_000),
      },
    });
    const cNoPred = await prisma.customer.create({
      data: {
        name: "Dewi Baru",
        phone: "628000100003",
        segment: "IBU",
        joinedAt: new Date("2026-11-25T00:00:00.000Z"),
      },
    });

    await prisma.priorityPrediction.createMany({
      data: [
        {
          customerId: cFresh.id,
          label: "LOW",
          labelRank: 1,
          probLow: 0.9,
          probMedium: 0.08,
          probHigh: 0.02,
          modelVersion: "old-v1",
          features: {},
          predictedAt: now,
        },
        {
          customerId: cOldDay.id,
          label: "MEDIUM",
          labelRank: 2,
          probLow: 0.2,
          probMedium: 0.6,
          probHigh: 0.2,
          modelVersion: "old-v1",
          features: {},
          predictedAt: yesterday,
        },
      ],
    });

    const firstRes = await request(app)
      .post("/api/priorities/refresh")
      .set("Cookie", cookie)
      .send({});

    expect(firstRes.status).toBe(200);
    expect(firstRes.body).toEqual({
      updated: 2,
      skipped: 1,
      modelVersion: "test-model-v1",
    });

    expect(predictMock).toHaveBeenCalledTimes(1);
    const calledIds = (predictMock.mock.calls[0]?.[0] ?? []).map(
      (x: PredictCustomerInput) => x.customerId,
    );
    expect(calledIds).toContain(cOldDay.id);
    expect(calledIds).toContain(cNoPred.id);
    expect(calledIds).not.toContain(cFresh.id);

    const secondRes = await request(app)
      .post("/api/priorities/refresh")
      .set("Cookie", cookie)
      .send({});

    expect(secondRes.status).toBe(200);
    expect(secondRes.body).toEqual({
      updated: 0,
      skipped: 3,
      modelVersion: null,
    });
    expect(predictMock).toHaveBeenCalledTimes(1);
  });

  it("updates predictedAt and feature snapshot after reminder transitions to NO_RESPONSE (U-10)", async () => {
    const { cookie } = await makeAuthCookie();
    const { aiClient } = makeFakeAiClient();
    const app = createApp({ prisma, env: makeEnv(), aiClient });

    const customer = await prisma.customer.create({
      data: {
        name: "Rina Follow",
        phone: "628000100010",
        segment: "UMUM",
        joinedAt: new Date("2026-10-01T00:00:00.000Z"),
        historyChangedAt: new Date("2026-11-01T00:00:00.000Z"),
      },
    });
    const sched = await prisma.schedule.create({
      data: {
        className: "Yoga",
        sessionType: "GROUP_CLASS",
        startsAt: new Date(Date.now() + 86_400_000),
      },
    });
    const reminder = await prisma.reminder.create({
      data: {
        customerId: customer.id,
        scheduleId: sched.id,
        type: "REMINDER",
        status: "SENT",
        sentAt: new Date(Date.now() - 3_600_000),
      },
    });
    const initialPredAt = new Date();
    await prisma.priorityPrediction.create({
      data: {
        customerId: customer.id,
        label: "LOW",
        labelRank: 1,
        probLow: 0.9,
        probMedium: 0.08,
        probHigh: 0.02,
        modelVersion: "old-v1",
        features: { consecutive_no_response: 0, response_rate_90d: 0 },
        predictedAt: initialPredAt,
      },
    });

    const statusRes = await request(app)
      .post(`/api/reminders/${reminder.id}/status`)
      .set("Cookie", cookie)
      .send({ to: "NO_RESPONSE" });
    expect(statusRes.status).toBe(200);

    const refreshRes = await request(app)
      .post("/api/priorities/refresh")
      .set("Cookie", cookie)
      .send({});
    expect(refreshRes.status).toBe(200);
    expect((refreshRes.body as { updated: number }).updated).toBe(1);

    const updatedPred = await prisma.priorityPrediction.findUnique({
      where: { customerId: customer.id },
    });
    expect(updatedPred).not.toBeNull();
    expect(updatedPred!.predictedAt.getTime()).toBeGreaterThan(initialPredAt.getTime());
    expect(updatedPred!.label).toBe("HIGH");
    expect(updatedPred!.labelRank).toBe(3);
    expect(updatedPred!.features).toMatchObject({
      consecutive_no_response: 1,
      response_rate_90d: 0,
    });
  });

  it("returns 503 and preserves existing predictions when AI service is unavailable", async () => {
    const { cookie } = await makeAuthCookie();
    const { aiClient } = makeFakeAiClient({
      predict: vi.fn(() =>
        Promise.reject(new HttpError(503, "AI_SERVICE_UNAVAILABLE", "Layanan AI tidak tersedia.")),
      ),
    });
    const app = createApp({ prisma, env: makeEnv(), aiClient });

    const customer = await prisma.customer.create({
      data: {
        name: "Tono Lama",
        phone: "628000100020",
        segment: "UMUM",
        joinedAt: new Date("2026-06-01T00:00:00.000Z"),
        historyChangedAt: new Date(),
      },
    });
    const oldPredAt = new Date("2026-11-20T05:00:00.000Z");
    await prisma.priorityPrediction.create({
      data: {
        customerId: customer.id,
        label: "MEDIUM",
        labelRank: 2,
        probLow: 0.2,
        probMedium: 0.65,
        probHigh: 0.15,
        modelVersion: "keep-v1",
        features: { visits_30d: 2 },
        predictedAt: oldPredAt,
      },
    });

    const res = await request(app)
      .post("/api/priorities/refresh")
      .set("Cookie", cookie)
      .send({});

    expect(res.status).toBe(503);
    expect((res.body as { error: { code: string } }).error.code).toBe("AI_SERVICE_UNAVAILABLE");

    const preserved = await prisma.priorityPrediction.findUnique({
      where: { customerId: customer.id },
    });
    expect(preserved?.label).toBe("MEDIUM");
    expect(preserved?.modelVersion).toBe("keep-v1");
    expect(preserved?.predictedAt.getTime()).toBe(oldPredAt.getTime());
  });

  it("chunks 600 stale customers into at most 6 /predict calls", async () => {
    const { cookie } = await makeAuthCookie();
    const { aiClient, predictMock } = makeFakeAiClient();
    const app = createApp({ prisma, env: makeEnv(), aiClient });

    await prisma.customer.createMany({
      data: Array.from({ length: 600 }, (_, idx) => ({
        name: `Batch Cust ${idx}`,
        phone: `6280088${String(idx).padStart(6, "0")}`,
        segment: "UMUM" as const,
        joinedAt: new Date("2026-06-01T00:00:00.000Z"),
      })),
    });

    const res = await request(app)
      .post("/api/priorities/refresh")
      .set("Cookie", cookie)
      .send({});

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      updated: 600,
      skipped: 0,
      modelVersion: "test-model-v1",
    });
    expect(predictMock).toHaveBeenCalledTimes(6);
    expect(await prisma.priorityPrediction.count()).toBe(600);
  });

  it("keeps customer stale if history changes while AI predict call is in flight", async () => {
    const { cookie } = await makeAuthCookie();
    let targetCustomerId = "";

    const predictRaceMock = vi.fn<AiClient["predict"]>(async (items: PredictCustomerInput[]) => {
      await new Promise((r) => setTimeout(r, 25));
      await prisma.customer.update({
        where: { id: targetCustomerId },
        data: { historyChangedAt: new Date() },
      });
      return {
        modelVersion: "test-model-v1",
        predictions: items.map((i) => ({
          customerId: i.customerId,
          label: "LOW" as const,
          probabilities: { LOW: 0.8, MEDIUM: 0.15, HIGH: 0.05 },
        })),
      };
    });

    const { aiClient } = makeFakeAiClient({
      predict: predictRaceMock,
    });
    const app = createApp({ prisma, env: makeEnv(), aiClient });

    const customer = await prisma.customer.create({
      data: {
        name: "Race User",
        phone: "628000100030",
        segment: "UMUM",
        joinedAt: new Date("2026-06-01T00:00:00.000Z"),
      },
    });
    targetCustomerId = customer.id;

    const res = await request(app)
      .post("/api/priorities/refresh")
      .set("Cookie", cookie)
      .send({});
    expect(res.status).toBe(200);

    const updatedCustomer = await prisma.customer.findUniqueOrThrow({
      where: { id: customer.id },
      include: { priorityPrediction: true },
    });

    expect(
      isPredictionStale(updatedCustomer.priorityPrediction, updatedCustomer.historyChangedAt),
    ).toBe(true);
  });
});
