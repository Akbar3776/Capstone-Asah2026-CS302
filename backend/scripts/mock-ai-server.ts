import http, { type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { customerFeaturesSchema, type PriorityLabel } from "../src/lib/ai-client.js";

const predictRequestSchema = z.object({
  customers: z
    .array(
      z.object({
        customer_id: z.string().min(1),
        features: customerFeaturesSchema,
      }),
    )
    .min(1)
    .max(500),
  explain: z.boolean().optional(),
});

const generateDraftRequestSchema = z.object({
  customer: z.object({
    name: z.string().trim().min(1).max(100),
    segment: z.enum(["LANSIA", "IBU", "MENENGAH_ATAS", "UMUM"]),
  }),
  schedule: z.object({
    class_name: z.string().trim().min(1).max(100),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    time: z.string().regex(/^\d{2}:\d{2}$/),
    location: z.string().max(100).nullable().optional(),
    coach_name: z.string().max(100).nullable().optional(),
  }),
  priority: z.enum(["LOW", "MEDIUM", "HIGH"]),
  message_type: z.enum(["REMINDER", "FOLLOW_UP"]),
});

const modeControlSchema = z.object({
  mode: z.enum(["ok", "down"]),
});

function classifyMockPriority(features: z.infer<typeof customerFeaturesSchema>): {
  label: PriorityLabel;
  probabilities: { LOW: number; MEDIUM: number; HIGH: number };
} {
  if (features.consecutive_no_response >= 2 || features.days_since_last_visit > 21) {
    return {
      label: "HIGH",
      probabilities: { LOW: 0.05, MEDIUM: 0.15, HIGH: 0.8 },
    };
  }
  if (features.days_since_last_visit > 7 || features.no_show_rate_90d >= 0.2) {
    return {
      label: "MEDIUM",
      probabilities: { LOW: 0.2, MEDIUM: 0.65, HIGH: 0.15 },
    };
  }
  return {
    label: "LOW",
    probabilities: { LOW: 0.85, MEDIUM: 0.12, HIGH: 0.03 },
  };
}

interface MockTopFactor {
  feature: string;
  value: number;
  direction: "up" | "down";
  text: string;
}

function buildMockTopFactors(
  features: z.infer<typeof customerFeaturesSchema>,
  label: PriorityLabel,
): MockTopFactor[] {
  const recencyDir: "up" | "down" = label === "LOW" ? "down" : "up";
  return [
    {
      feature: "days_since_last_visit",
      value: features.days_since_last_visit,
      direction: recencyDir,
      text: `Sudah ${features.days_since_last_visit} hari tidak datang`,
    },
    {
      feature: "visits_30d",
      value: features.visits_30d,
      direction: features.visits_30d === 0 ? "up" : "down",
      text: `${features.visits_30d} kunjungan dalam 30 hari terakhir`,
    },
    {
      feature: "consecutive_no_response",
      value: features.consecutive_no_response,
      direction: features.consecutive_no_response > 0 ? "up" : "down",
      text: `${features.consecutive_no_response} reminder berturut-turut tidak direspons`,
    },
  ];
}

function formatIndonesianDate(ymd: string): string {
  const [y = 2026, m = 1, d = 1] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  }).format(dt);
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of req) {
    chunks.push(chunk instanceof Uint8Array ? chunk : Buffer.from(String(chunk)));
  }
  const text = Buffer.concat(chunks).toString("utf-8");
  return JSON.parse(text);
}

async function handleMockRequest(
  req: IncomingMessage,
  res: ServerResponse,
  expectedKey: string,
  state: { controlEnabled: boolean; mode: "ok" | "down" },
): Promise<void> {
  const method = req.method ?? "GET";
  const url = req.url ?? "/";

  if (method === "GET" && url === "/health") {
    sendJson(res, 200, {
      status: "ok",
      model_loaded: true,
      model_version: "mock-v1",
    });
    return;
  }

  if (method === "POST" && url === "/__mode" && !state.controlEnabled) {
    sendJson(res, 404, { detail: "Not found" });
    return;
  }

  if (expectedKey !== "" && req.headers["x-api-key"] !== expectedKey) {
    sendJson(res, 401, { detail: "Unauthorized" });
    return;
  }

  if (method === "POST" && url === "/__mode") {
    try {
      const rawBody = await readJsonBody(req);
      const parsed = modeControlSchema.safeParse(rawBody);
      if (!parsed.success) {
        sendJson(res, 422, { detail: parsed.error.issues });
        return;
      }
      state.mode = parsed.data.mode;
      sendJson(res, 200, { mode: state.mode });
    } catch {
      sendJson(res, 400, { detail: "Invalid JSON" });
    }
    return;
  }

  if (state.mode === "down" && (url === "/predict" || url === "/generate-draft")) {
    sendJson(res, 503, { detail: "Mock AI service is in down mode" });
    return;
  }

  if (method === "POST" && url === "/predict") {
    try {
      const rawBody = await readJsonBody(req);
      const parsed = predictRequestSchema.safeParse(rawBody);
      if (!parsed.success) {
        sendJson(res, 422, { detail: parsed.error.issues });
        return;
      }
      const shouldExplain = parsed.data.explain === true;
      const predictions = parsed.data.customers.map((item) => {
        const classified = classifyMockPriority(item.features);
        return {
          customer_id: item.customer_id,
          label: classified.label,
          probabilities: classified.probabilities,
          ...(shouldExplain
            ? { top_factors: buildMockTopFactors(item.features, classified.label) }
            : {}),
        };
      });
      sendJson(res, 200, {
        model_version: "mock-v1",
        predictions,
      });
    } catch {
      sendJson(res, 400, { detail: "Invalid JSON" });
    }
    return;
  }

  if (method === "POST" && url === "/generate-draft") {
    try {
      const rawBody = await readJsonBody(req);
      const parsed = generateDraftRequestSchema.safeParse(rawBody);
      if (!parsed.success) {
        sendJson(res, 422, {
          detail: "Data jadwal belum lengkap: lengkapi nama kelas, tanggal, dan jam.",
        });
        return;
      }
      const { customer, schedule, message_type } = parsed.data;
      const formattedDate = formatIndonesianDate(schedule.date);
      const formattedTime = schedule.time.replace(":", ".");
      const locPart = schedule.location ? ` di ${schedule.location}` : "";
      const coachPart = schedule.coach_name ? ` bersama ${schedule.coach_name}` : "";
      const intro =
        message_type === "FOLLOW_UP"
          ? `Halo ${customer.name}, kami ingin menindaklanjuti jadwal kelas ${schedule.class_name}`
          : `Halo ${customer.name}, kami dari Gymnasyum mengingatkan jadwal kelas ${schedule.class_name}`;
      const draft = `${intro} pada ${formattedDate} pukul ${formattedTime} WIB${locPart}${coachPart}. Mohon kabari jika berhalangan hadir. Terima kasih.`;

      sendJson(res, 200, {
        draft,
        source: "template",
        fallback_reason: null,
      });
    } catch {
      sendJson(res, 400, { detail: "Invalid JSON" });
    }
    return;
  }

  sendJson(res, 404, { detail: "Not found" });
}

export interface MockAiServerOptions {
  apiKey?: string;
  enableControl?: boolean;
}

export function createMockAiHttpServer(options?: MockAiServerOptions): http.Server {
  const expectedKey = options?.apiKey?.trim() || "";
  const state: { controlEnabled: boolean; mode: "ok" | "down" } = {
    controlEnabled: options?.enableControl ?? process.env.MOCK_AI_CONTROL === "1",
    mode: "ok",
  };

  return http.createServer((req, res) => {
    void handleMockRequest(req, res, expectedKey, state);
  });
}

export async function startMockAiServer(
  port = 8001,
  options?: MockAiServerOptions,
): Promise<{ server: http.Server; url: string; close: () => Promise<void> }> {
  const server = createMockAiHttpServer(options);
  await new Promise<void>((resolve) => {
    server.listen(port, "127.0.0.1", () => resolve());
  });
  const addr = server.address() as AddressInfo;
  return {
    server,
    url: `http://127.0.0.1:${addr.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

const isDirectRun =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  const port = Number(process.env.MOCK_AI_PORT ?? process.env.PORT ?? "8001");
  const apiKey = process.env.AI_SERVICE_API_KEY;
  const enableControl = process.env.MOCK_AI_CONTROL === "1";
  startMockAiServer(port, { apiKey, enableControl })
    .then(({ url }) => {
      console.log(`Mock AI server listening at ${url}`);
    })
    .catch((err: unknown) => {
      console.error(err);
      process.exitCode = 1;
    });
}
