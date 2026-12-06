import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { createPrismaClient } from "../src/db/prisma.js";
import type { AiClient, GenerateDraftInput, PredictCustomerInput } from "../src/lib/ai-client.js";
import { HttpError } from "../src/lib/validate.js";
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
      name: "Admin Sari",
    },
  });
  const token = signSession(admin, env);
  return { cookie: `session=${token}` };
}

function makeFakeAiClient(overrides?: Partial<AiClient>): {
  aiClient: AiClient;
  predictMock: ReturnType<typeof vi.fn<AiClient["predict"]>>;
  draftMock: ReturnType<typeof vi.fn<AiClient["generateDraft"]>>;
} {
  const predictMock = vi.fn<AiClient["predict"]>((items: PredictCustomerInput[]) =>
    Promise.resolve({
      modelVersion: "test-model-v1",
      predictions: items.map((item) => ({
        customerId: item.customerId,
        label: "HIGH" as const,
        probabilities: { LOW: 0.05, MEDIUM: 0.15, HIGH: 0.8 },
      })),
    }),
  );
  const draftMock = vi.fn<AiClient["generateDraft"]>((req: GenerateDraftInput) =>
    Promise.resolve({
      content: `Halo ${req.customer.name}, pengingat kelas ${req.schedule.className} pukul ${req.schedule.time} WIB.`,
      source: "GEMINI" as const,
      fallbackReason: null,
    }),
  );
  return {
    aiClient: {
      predict: overrides?.predict ?? predictMock,
      generateDraft: overrides?.generateDraft ?? draftMock,
    },
    predictMock,
    draftMock,
  };
}

describe("POST /api/reminders/:id/draft/generate (T52)", () => {
  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("refreshes stale priority, sends exact WIB date & time (07:00) to AI, and does NOT persist a draft row", async () => {
    const { cookie } = await makeAuthCookie();
    const { aiClient, predictMock, draftMock } = makeFakeAiClient();
    const app = createApp({ prisma, env: makeEnv(), aiClient });

    const customer = await prisma.customer.create({
      data: {
        name: "Siti Aminah",
        phone: "628000200001",
        segment: "LANSIA",
        joinedAt: new Date("2026-06-01T00:00:00.000Z"),
      },
    });
    const schedule = await prisma.schedule.create({
      data: {
        className: "Senam Pagi",
        sessionType: "GROUP_CLASS",
        startsAt: new Date("2099-12-08T00:00:00.000Z"), // 07:00 WIB on 2099-12-08
        coachName: "Coach Sari",
        location: "Studio A",
      },
    });
    const reminder = await prisma.reminder.create({
      data: {
        customerId: customer.id,
        scheduleId: schedule.id,
        type: "REMINDER",
        status: "SCHEDULED",
      },
    });

    const res = await request(app)
      .post(`/api/reminders/${reminder.id}/draft/generate`)
      .set("Cookie", cookie)
      .send();

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      content: "Halo Siti Aminah, pengingat kelas Senam Pagi pukul 07:00 WIB.",
      source: "GEMINI",
      fallbackReason: null,
    });

    expect(predictMock).toHaveBeenCalledTimes(1);
    expect(draftMock).toHaveBeenCalledTimes(1);
    expect(draftMock.mock.calls[0]?.[0]).toEqual({
      customer: { name: "Siti Aminah", segment: "LANSIA" },
      schedule: {
        className: "Senam Pagi",
        date: "2099-12-08",
        time: "07:00",
        location: "Studio A",
        coachName: "Coach Sari",
      },
      priority: "HIGH",
      messageType: "REMINDER",
    });

    expect(await prisma.draft.count()).toBe(0);
  });

  it("rejects SENT reminder with 409 REMINDER_LOCKED and past schedule with 422 SCHEDULE_IN_PAST", async () => {
    const { cookie } = await makeAuthCookie();
    const { aiClient, draftMock } = makeFakeAiClient();
    const app = createApp({ prisma, env: makeEnv(), aiClient });

    const customer = await prisma.customer.create({
      data: {
        name: "Budi",
        phone: "628000200002",
        segment: "UMUM",
        joinedAt: new Date("2026-06-01T00:00:00.000Z"),
      },
    });
    const futureSched = await prisma.schedule.create({
      data: {
        className: "Yoga",
        sessionType: "GROUP_CLASS",
        startsAt: new Date("2099-12-08T00:00:00.000Z"),
      },
    });
    const pastSched = await prisma.schedule.create({
      data: {
        className: "Yoga Lampau",
        sessionType: "GROUP_CLASS",
        startsAt: new Date("2020-01-01T00:00:00.000Z"),
      },
    });
    const sentReminder = await prisma.reminder.create({
      data: {
        customerId: customer.id,
        scheduleId: futureSched.id,
        type: "REMINDER",
        status: "SENT",
        sentAt: new Date(),
      },
    });
    const pastReminder = await prisma.reminder.create({
      data: {
        customerId: customer.id,
        scheduleId: pastSched.id,
        type: "REMINDER",
        status: "SCHEDULED",
      },
    });

    const sentRes = await request(app)
      .post(`/api/reminders/${sentReminder.id}/draft/generate`)
      .set("Cookie", cookie)
      .send();
    expect(sentRes.status).toBe(409);
    expect((sentRes.body as { error: { code: string } }).error.code).toBe("REMINDER_LOCKED");

    const pastRes = await request(app)
      .post(`/api/reminders/${pastReminder.id}/draft/generate`)
      .set("Cookie", cookie)
      .send();
    expect(pastRes.status).toBe(422);
    expect((pastRes.body as { error: { code: string } }).error.code).toBe("SCHEDULE_IN_PAST");

    expect(draftMock).not.toHaveBeenCalled();
  });

  it("returns 503 with exact manual fallback message when AI service is down", async () => {
    const { cookie } = await makeAuthCookie();
    const { aiClient } = makeFakeAiClient({
      generateDraft: vi.fn(() =>
        Promise.reject(new HttpError(503, "AI_SERVICE_UNAVAILABLE", "Layanan AI tidak tersedia.")),
      ),
    });
    const app = createApp({ prisma, env: makeEnv(), aiClient });

    const customer = await prisma.customer.create({
      data: {
        name: "Siti Aminah",
        phone: "628000200003",
        segment: "LANSIA",
        joinedAt: new Date("2026-06-01T00:00:00.000Z"),
        historyChangedAt: new Date("2026-11-01T00:00:00.000Z"),
      },
    });
    await prisma.priorityPrediction.create({
      data: {
        customerId: customer.id,
        label: "LOW",
        labelRank: 1,
        probLow: 0.85,
        probMedium: 0.1,
        probHigh: 0.05,
        modelVersion: "test-v1",
        features: {},
        predictedAt: new Date(),
      },
    });
    const schedule = await prisma.schedule.create({
      data: {
        className: "Senam Pagi",
        sessionType: "GROUP_CLASS",
        startsAt: new Date("2099-12-08T00:00:00.000Z"),
      },
    });
    const reminder = await prisma.reminder.create({
      data: {
        customerId: customer.id,
        scheduleId: schedule.id,
        type: "REMINDER",
        status: "SCHEDULED",
      },
    });

    const res = await request(app)
      .post(`/api/reminders/${reminder.id}/draft/generate`)
      .set("Cookie", cookie)
      .send();

    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      error: {
        code: "AI_SERVICE_UNAVAILABLE",
        message: "Layanan AI tidak tersedia. Tulis draft secara manual.",
      },
    });
  });
});
