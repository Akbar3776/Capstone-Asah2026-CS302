import http from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { createPrismaClient } from "../src/db/prisma.js";
import { createAiClient, type AiClient, type PredictCustomerInput } from "../src/lib/ai-client.js";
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

async function startPredictTestServer(
  handler: (body: {
    customers: Array<{ customer_id: string }>;
    explain?: boolean;
  }) => { status: number; json: unknown },
): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer((req, res) => {
    void (async () => {
      const chunks: Uint8Array[] = [];
      for await (const chunk of req) {
        chunks.push(chunk instanceof Uint8Array ? chunk : Buffer.from(String(chunk)));
      }
      const parsed = JSON.parse(Buffer.concat(chunks).toString("utf-8")) as {
        customers: Array<{ customer_id: string }>;
        explain?: boolean;
      };
      const result = handler(parsed);
      res.writeHead(result.status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(result.json));
    })();
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${addr.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

describe("topFactors explainability (T61)", () => {
  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("sends explain=true for <=50 customers, persists topFactors, and returns them in GET /api/customers/:id", async () => {
    const { cookie } = await makeAuthCookie();
    const seenExplainFlags: Array<boolean | undefined> = [];
    const srv = await startPredictTestServer((body) => {
      seenExplainFlags.push(body.explain);
      return {
        status: 200,
        json: {
          model_version: "rf-explain-v1",
          predictions: body.customers.map((c) => ({
            customer_id: c.customer_id,
            label: "HIGH",
            probabilities: { LOW: 0.05, MEDIUM: 0.15, HIGH: 0.8 },
            top_factors: [
              {
                feature: "days_since_last_visit",
                value: 30,
                direction: "up",
                text: "Sudah 30 hari tidak datang",
              },
              {
                feature: "visits_30d",
                value: 0,
                direction: "up",
                text: "0 kunjungan dalam 30 hari terakhir",
              },
              {
                feature: "consecutive_no_response",
                value: 2,
                direction: "up",
                text: "2 reminder berturut-turut tidak direspons",
              },
            ],
          })),
        },
      };
    });

    try {
      const aiClient = createAiClient({
        baseUrl: srv.url,
        apiKey: "test-key",
        predictTimeoutMs: 2000,
        draftTimeoutMs: 2000,
      });
      const app = createApp({ prisma, env: makeEnv(), aiClient });

      const customer = await prisma.customer.create({
        data: {
          name: "Siti Explain",
          phone: "628000100040",
          segment: "LANSIA",
          joinedAt: new Date("2026-06-01T00:00:00.000Z"),
        },
      });

      const refreshRes = await request(app)
        .post("/api/priorities/refresh")
        .set("Cookie", cookie)
        .send({ customerIds: [customer.id], force: true });

      expect(refreshRes.status).toBe(200);
      expect(seenExplainFlags).toEqual([true]);

      const detailRes = await request(app)
        .get(`/api/customers/${customer.id}`)
        .set("Cookie", cookie);

      expect(detailRes.status).toBe(200);
      const body = detailRes.body as {
        priority: {
          topFactors: Array<{
            feature: string;
            value: number;
            direction: string;
            text: string;
          }> | null;
        } | null;
      };
      expect(body.priority?.topFactors).toHaveLength(3);
      expect(body.priority?.topFactors?.[0]).toEqual({
        feature: "days_since_last_visit",
        value: 30,
        direction: "up",
        text: "Sudah 30 hari tidak datang",
      });
    } finally {
      await srv.close();
    }
  });

  it("omits explain flag when refreshing >50 customers in bulk and clears topFactors", async () => {
    const { cookie } = await makeAuthCookie();
    const seenExplainFlags: Array<boolean | undefined> = [];
    const srv = await startPredictTestServer((body) => {
      seenExplainFlags.push(body.explain);
      return {
        status: 200,
        json: {
          model_version: "rf-bulk-v1",
          predictions: body.customers.map((c) => ({
            customer_id: c.customer_id,
            label: "LOW",
            probabilities: { LOW: 0.85, MEDIUM: 0.1, HIGH: 0.05 },
          })),
        },
      };
    });

    try {
      const aiClient = createAiClient({
        baseUrl: srv.url,
        apiKey: "test-key",
        predictTimeoutMs: 2000,
        draftTimeoutMs: 2000,
      });
      const app = createApp({ prisma, env: makeEnv(), aiClient });

      await prisma.customer.createMany({
        data: Array.from({ length: 51 }, (_, idx) => ({
          name: `Bulk Explain ${idx}`,
          phone: `6280099${String(idx).padStart(6, "0")}`,
          segment: "UMUM" as const,
          joinedAt: new Date("2026-06-01T00:00:00.000Z"),
        })),
      });

      const refreshRes = await request(app)
        .post("/api/priorities/refresh")
        .set("Cookie", cookie)
        .send({});

      expect(refreshRes.status).toBe(200);
      expect(seenExplainFlags).toEqual([undefined]);
      const samplePred = await prisma.priorityPrediction.findFirst();
      expect(samplePred?.topFactors).toBeNull();
    } finally {
      await srv.close();
    }
  });

  it("returns 502 AI_BAD_RESPONSE on malformed top_factors and preserves existing prediction", async () => {
    const { cookie } = await makeAuthCookie();
    const srv = await startPredictTestServer((body) => ({
      status: 200,
      json: {
        model_version: "rf-bad-v1",
        predictions: body.customers.map((c) => ({
          customer_id: c.customer_id,
          label: "HIGH",
          probabilities: { LOW: 0.05, MEDIUM: 0.15, HIGH: 0.8 },
          top_factors: [
            {
              feature: "days_since_last_visit",
              value: 30,
              direction: "sideways",
              text: "",
            },
          ],
        })),
      },
    }));

    try {
      const aiClient = createAiClient({
        baseUrl: srv.url,
        apiKey: "test-key",
        predictTimeoutMs: 2000,
        draftTimeoutMs: 2000,
      });
      const app = createApp({ prisma, env: makeEnv(), aiClient });

      const customer = await prisma.customer.create({
        data: {
          name: "Preserve Factor",
          phone: "628000100041",
          segment: "UMUM",
          joinedAt: new Date("2026-06-01T00:00:00.000Z"),
          historyChangedAt: new Date(),
        },
      });
      const existingAt = new Date("2026-11-21T05:00:00.000Z");
      const existingFactors = [
        {
          feature: "visits_30d",
          value: 4,
          direction: "down",
          text: "4 kunjungan dalam 30 hari terakhir",
        },
        {
          feature: "tenure_days",
          value: 90,
          direction: "down",
          text: "Sudah bergabung selama 90 hari",
        },
      ];
      await prisma.priorityPrediction.create({
        data: {
          customerId: customer.id,
          label: "MEDIUM",
          labelRank: 2,
          probLow: 0.2,
          probMedium: 0.6,
          probHigh: 0.2,
          modelVersion: "keep-v1",
          features: { visits_30d: 4 },
          topFactors: existingFactors,
          predictedAt: existingAt,
        },
      });

      const res = await request(app)
        .post("/api/priorities/refresh")
        .set("Cookie", cookie)
        .send({ customerIds: [customer.id], force: true });

      expect(res.status).toBe(502);
      expect((res.body as { error: { code: string } }).error.code).toBe("AI_BAD_RESPONSE");

      const preserved = await prisma.priorityPrediction.findUniqueOrThrow({
        where: { customerId: customer.id },
      });
      expect(preserved.label).toBe("MEDIUM");
      expect(preserved.modelVersion).toBe("keep-v1");
      expect(preserved.predictedAt.getTime()).toBe(existingAt.getTime());
      expect(preserved.topFactors).toEqual(existingFactors);
    } finally {
      await srv.close();
    }
  });
});
