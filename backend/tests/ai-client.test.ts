import { readFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { startMockAiServer } from "../scripts/mock-ai-server.js";
import { createAiClient } from "../src/lib/ai-client.js";
import { HttpError } from "../src/lib/validate.js";

const FIXTURES_DIR = path.resolve(import.meta.dirname, "../../contracts/fixtures");

function loadJson(filename: string): unknown {
  return JSON.parse(readFileSync(path.join(FIXTURES_DIR, filename), "utf-8"));
}

async function startCustomServer(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => void,
): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer(handler);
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

describe("ai-client & mock-ai-server (T48)", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) {
        await fn();
      }
    }
  });

  it("parses predict_response.json fixture cleanly and maps camelCase fields", async () => {
    const fixtureReq = loadJson("predict_request.json") as {
      customers: Array<{
        customer_id: string;
        features: {
          days_since_last_visit: number;
          visits_30d: number;
          visits_90d: number;
          no_show_rate_90d: number;
          cancel_rate_90d: number;
          reminders_sent_90d: number;
          response_rate_90d: number;
          consecutive_no_response: number;
          tenure_days: number;
        };
      }>;
    };
    const fixtureRes = loadJson("predict_response.json");

    const srv = await startCustomServer((req, res) => {
      expect(req.headers["x-api-key"]).toBe("secret-test-key");
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(fixtureRes));
    });
    cleanups.push(srv.close);

    const client = createAiClient({
      baseUrl: srv.url,
      apiKey: "secret-test-key",
      predictTimeoutMs: 2000,
      draftTimeoutMs: 2000,
    });

    const result = await client.predict(
      fixtureReq.customers.map((c) => ({
        customerId: c.customer_id,
        features: c.features,
      })),
    );

    expect(result.modelVersion).toBe("rf-v1.0.0");
    expect(result.predictions).toHaveLength(3);
    expect(result.predictions[0]).toEqual({
      customerId: "10000000-0000-4000-8000-000000000001",
      label: "HIGH",
      probabilities: { LOW: 0.05, MEDIUM: 0.15, HIGH: 0.8 },
    });
  });

  it("throws 502 AI_BAD_RESPONSE on malformed AI payload (URGENT label / string prob)", async () => {
    const srv = await startCustomServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          model_version: "rf-v1.0.0",
          predictions: [
            {
              customer_id: "10000000-0000-4000-8000-000000000001",
              label: "URGENT",
              probabilities: { LOW: "0.1", MEDIUM: 0.1, HIGH: 0.8 },
            },
          ],
        }),
      );
    });
    cleanups.push(srv.close);

    const client = createAiClient({
      baseUrl: srv.url,
      apiKey: "k",
      predictTimeoutMs: 2000,
      draftTimeoutMs: 2000,
    });

    await expect(
      client.predict([
        {
          customerId: "10000000-0000-4000-8000-000000000001",
          features: {
            days_since_last_visit: 10,
            visits_30d: 1,
            visits_90d: 3,
            no_show_rate_90d: 0.1,
            cancel_rate_90d: 0,
            reminders_sent_90d: 1,
            response_rate_90d: 1,
            consecutive_no_response: 0,
            tenure_days: 30,
          },
        },
      ]),
    ).rejects.toMatchObject({ status: 502, code: "AI_BAD_RESPONSE" });
  });

  it("throws 503 AI_SERVICE_UNAVAILABLE within timeout + 100ms when AI server hangs", async () => {
    const srv = await startCustomServer((_req, _res) => {
      // sengaja tidak membalas untuk menguji timeout klien
    });
    cleanups.push(srv.close);

    const timeoutMs = 150;
    const client = createAiClient({
      baseUrl: srv.url,
      apiKey: "k",
      predictTimeoutMs: timeoutMs,
      draftTimeoutMs: timeoutMs,
    });

    const start = Date.now();
    let caught: unknown;
    try {
      await client.predict([
        {
          customerId: "10000000-0000-4000-8000-000000000001",
          features: {
            days_since_last_visit: 10,
            visits_30d: 1,
            visits_90d: 3,
            no_show_rate_90d: 0.1,
            cancel_rate_90d: 0,
            reminders_sent_90d: 1,
            response_rate_90d: 1,
            consecutive_no_response: 0,
            tenure_days: 30,
          },
        },
      ]);
    } catch (err) {
      caught = err;
    }
    const elapsed = Date.now() - start;

    expect(caught).toBeInstanceOf(HttpError);
    expect(caught).toMatchObject({ status: 503, code: "AI_SERVICE_UNAVAILABLE" });
    expect(elapsed).toBeLessThanOrEqual(timeoutMs + 100);
  });

  it("maps HTTP 401 from AI to 503 without logging API key, and maps 422 to 502", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let statusCode = 401;

    const srv = await startCustomServer((_req, res) => {
      res.writeHead(statusCode, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ detail: "invalid" }));
    });
    cleanups.push(srv.close);

    const secretKey = "super-secret-do-not-log-123";
    const client = createAiClient({
      baseUrl: srv.url,
      apiKey: secretKey,
      predictTimeoutMs: 2000,
      draftTimeoutMs: 2000,
    });

    await expect(
      client.generateDraft({
        customer: { name: "Siti", segment: "LANSIA" },
        schedule: {
          className: "Senam Pagi",
          date: "2026-12-08",
          time: "07:00",
          location: "Studio A",
          coachName: "Coach Sari",
        },
        priority: "HIGH",
        messageType: "REMINDER",
      }),
    ).rejects.toMatchObject({ status: 503, code: "AI_SERVICE_UNAVAILABLE" });

    expect(errSpy).toHaveBeenCalledWith("AI key salah");
    for (const call of errSpy.mock.calls) {
      expect(call.join(" ")).not.toContain(secretKey);
    }

    statusCode = 422;
    await expect(
      client.generateDraft({
        customer: { name: "Siti", segment: "LANSIA" },
        schedule: {
          className: "Senam Pagi",
          date: "2026-12-08",
          time: "07:00",
          location: null,
          coachName: null,
        },
        priority: "HIGH",
        messageType: "REMINDER",
      }),
    ).rejects.toMatchObject({ status: 502, code: "AI_BAD_RESPONSE" });
  });

  it("integrates with mock-ai-server for /health, /predict, and /generate-draft fixtures", async () => {
    const mock = await startMockAiServer(0, { apiKey: "mock-key" });
    cleanups.push(mock.close);

    const healthRes = await fetch(`${mock.url}/health`);
    expect(healthRes.status).toBe(200);
    expect(await healthRes.json()).toMatchObject({ status: "ok", model_loaded: true });

    const fixturePredictReq = loadJson("predict_request.json") as {
      customers: Array<{
        customer_id: string;
        features: {
          days_since_last_visit: number;
          visits_30d: number;
          visits_90d: number;
          no_show_rate_90d: number;
          cancel_rate_90d: number;
          reminders_sent_90d: number;
          response_rate_90d: number;
          consecutive_no_response: number;
          tenure_days: number;
        };
      }>;
    };
    const fixtureDraftReq = loadJson("generate_draft_request.json") as {
      customer: { name: string; segment: "LANSIA" | "IBU" | "MENENGAH_ATAS" | "UMUM" };
      schedule: {
        class_name: string;
        date: string;
        time: string;
        location: string | null;
        coach_name: string | null;
      };
      priority: "LOW" | "MEDIUM" | "HIGH";
      message_type: "REMINDER" | "FOLLOW_UP";
    };

    const client = createAiClient({
      baseUrl: mock.url,
      apiKey: "mock-key",
      predictTimeoutMs: 2000,
      draftTimeoutMs: 2000,
    });

    const pred = await client.predict(
      fixturePredictReq.customers.map((c) => ({
        customerId: c.customer_id,
        features: c.features,
      })),
    );
    expect(pred.modelVersion).toBe("mock-v1");
    expect(pred.predictions[0]?.label).toBe("HIGH");
    expect(pred.predictions[2]?.label).toBe("LOW");

    const draft = await client.generateDraft({
      customer: fixtureDraftReq.customer,
      schedule: {
        className: fixtureDraftReq.schedule.class_name,
        date: fixtureDraftReq.schedule.date,
        time: fixtureDraftReq.schedule.time,
        location: fixtureDraftReq.schedule.location,
        coachName: fixtureDraftReq.schedule.coach_name,
      },
      priority: fixtureDraftReq.priority,
      messageType: fixtureDraftReq.message_type,
    });

    expect(draft.source).toBe("TEMPLATE");
    expect(draft.fallbackReason).toBeNull();
    expect(draft.content).toContain("Siti Aminah");
    expect(draft.content).toContain("Senam Sehat Pagi");
  });

  it("returns 404 for POST /__mode when control mode is disabled", async () => {
    const mock = await startMockAiServer(0, { apiKey: "mock-key" });
    cleanups.push(mock.close);

    const res = await fetch(`${mock.url}/__mode`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": "mock-key",
      },
      body: JSON.stringify({ mode: "down" }),
    });
    expect(res.status).toBe(404);
  });

  it("toggles 503 down mode via POST /__mode when control mode is enabled and requires valid key", async () => {
    const mock = await startMockAiServer(0, { apiKey: "mock-key", enableControl: true });
    cleanups.push(mock.close);

    const unauthRes = await fetch(`${mock.url}/__mode`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "down" }),
    });
    expect(unauthRes.status).toBe(401);

    const downRes = await fetch(`${mock.url}/__mode`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": "mock-key",
      },
      body: JSON.stringify({ mode: "down" }),
    });
    expect(downRes.status).toBe(200);

    const client = createAiClient({
      baseUrl: mock.url,
      apiKey: "mock-key",
      predictTimeoutMs: 2000,
      draftTimeoutMs: 2000,
    });

    await expect(
      client.predict([
        {
          customerId: "10000000-0000-4000-8000-000000000001",
          features: {
            days_since_last_visit: 10,
            visits_30d: 1,
            visits_90d: 3,
            no_show_rate_90d: 0.1,
            cancel_rate_90d: 0,
            reminders_sent_90d: 1,
            response_rate_90d: 1,
            consecutive_no_response: 0,
            tenure_days: 30,
          },
        },
      ]),
    ).rejects.toMatchObject({ status: 503, code: "AI_SERVICE_UNAVAILABLE" });

    await expect(
      client.generateDraft({
        customer: { name: "Siti", segment: "LANSIA" },
        schedule: {
          className: "Senam Pagi",
          date: "2026-12-08",
          time: "07:00",
          location: null,
          coachName: null,
        },
        priority: "HIGH",
        messageType: "REMINDER",
      }),
    ).rejects.toMatchObject({ status: 503, code: "AI_SERVICE_UNAVAILABLE" });

    const okRes = await fetch(`${mock.url}/__mode`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": "mock-key",
      },
      body: JSON.stringify({ mode: "ok" }),
    });
    expect(okRes.status).toBe(200);

    const predAfterOk = await client.predict([
      {
        customerId: "10000000-0000-4000-8000-000000000001",
        features: {
          days_since_last_visit: 10,
          visits_30d: 1,
          visits_90d: 3,
          no_show_rate_90d: 0.1,
          cancel_rate_90d: 0,
          reminders_sent_90d: 1,
          response_rate_90d: 1,
          consecutive_no_response: 0,
          tenure_days: 30,
        },
      },
    ]);
    expect(predAfterOk.predictions).toHaveLength(1);
  });
});
