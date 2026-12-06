import { z } from "zod";
import type { Env } from "../config/env.js";
import { HttpError } from "./validate.js";

export type PriorityLabel = "LOW" | "MEDIUM" | "HIGH";
export type CustomerSegment = "LANSIA" | "IBU" | "MENENGAH_ATAS" | "UMUM";
export type MessageType = "REMINDER" | "FOLLOW_UP";
export type AiDraftSource = "GEMINI" | "TEMPLATE";

export const customerFeaturesSchema = z.object({
  days_since_last_visit: z.number().int().min(0).max(365),
  visits_30d: z.number().int().min(0),
  visits_90d: z.number().int().min(0),
  no_show_rate_90d: z.number().finite().min(0).max(1),
  cancel_rate_90d: z.number().finite().min(0).max(1),
  reminders_sent_90d: z.number().int().min(0),
  response_rate_90d: z.number().finite().min(0).max(1),
  consecutive_no_response: z.number().int().min(0),
  tenure_days: z.number().int().min(0),
});

export type CustomerFeatures = z.infer<typeof customerFeaturesSchema>;

export const predictCustomerItemSchema = z.object({
  customer_id: z.string().min(1),
  features: customerFeaturesSchema,
});

export interface PredictCustomerInput {
  customerId: string;
  features: CustomerFeatures;
}

const probabilitiesSchema = z
  .object({
    LOW: z.number().finite().min(0).max(1),
    MEDIUM: z.number().finite().min(0).max(1),
    HIGH: z.number().finite().min(0).max(1),
  })
  .refine((probs) => Math.abs(probs.LOW + probs.MEDIUM + probs.HIGH - 1) <= 1e-4, {
    message: "Probabilities must sum to 1.0",
  });

export const topFactorSchema = z.object({
  feature: z.string().min(1),
  value: z.number().finite(),
  direction: z.enum(["up", "down"]),
  text: z.string().trim().min(1),
});

export type TopFactor = z.infer<typeof topFactorSchema>;

export const predictResponseSchema = z.object({
  model_version: z.string().min(1),
  predictions: z.array(
    z.object({
      customer_id: z.string().min(1),
      label: z.enum(["LOW", "MEDIUM", "HIGH"]),
      probabilities: probabilitiesSchema,
      top_factors: z.array(topFactorSchema).min(2).max(3).optional(),
    }),
  ),
});

export interface PredictResult {
  modelVersion: string;
  predictions: Array<{
    customerId: string;
    label: PriorityLabel;
    probabilities: {
      LOW: number;
      MEDIUM: number;
      HIGH: number;
    };
    topFactors?: TopFactor[];
  }>;
}

export interface GenerateDraftInput {
  customer: {
    name: string;
    segment: CustomerSegment;
  };
  schedule: {
    className: string;
    date: string;
    time: string;
    location: string | null;
    coachName: string | null;
  };
  priority: PriorityLabel;
  messageType: MessageType;
}

export const generateDraftResponseSchema = z.object({
  draft: z.string().min(1),
  source: z.enum(["gemini", "template"]),
  fallback_reason: z.string().nullable(),
});

export interface GenerateDraftResult {
  content: string;
  source: AiDraftSource;
  fallbackReason: string | null;
}

export interface PredictOptions {
  explain?: boolean;
}

export interface AiClient {
  predict(items: PredictCustomerInput[], options?: PredictOptions): Promise<PredictResult>;
  generateDraft(req: GenerateDraftInput): Promise<GenerateDraftResult>;
}

export interface AiClientConfig {
  baseUrl: string;
  apiKey: string;
  predictTimeoutMs: number;
  draftTimeoutMs: number;
}

function normalizeBaseUrl(url: string): string {
  return url.replace(/\/+$/, "");
}

async function postAiJson<T>(
  config: AiClientConfig,
  path: string,
  payload: unknown,
  timeoutMs: number,
  schema: z.ZodType<T>,
): Promise<T> {
  const url = `${normalizeBaseUrl(config.baseUrl)}${path}`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": config.apiKey,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new HttpError(503, "AI_SERVICE_UNAVAILABLE", "Layanan AI tidak tersedia.");
  }

  if (response.status === 401) {
    console.error("AI key salah");
    throw new HttpError(503, "AI_SERVICE_UNAVAILABLE", "Layanan AI tidak tersedia.");
  }

  if (response.status >= 500) {
    throw new HttpError(503, "AI_SERVICE_UNAVAILABLE", "Layanan AI tidak tersedia.");
  }

  if (!response.ok) {
    let detail = "";
    try {
      detail = (await response.text()).slice(0, 300);
    } catch {
      detail = "";
    }
    console.error(`AI service ${path} returned HTTP ${response.status}: ${detail}`);
    throw new HttpError(502, "AI_BAD_RESPONSE", "Respons layanan AI tidak valid.");
  }

  let jsonBody: unknown;
  try {
    jsonBody = await response.json();
  } catch {
    throw new HttpError(502, "AI_BAD_RESPONSE", "Respons layanan AI bukan JSON yang valid.");
  }

  const parsed = schema.safeParse(jsonBody);
  if (!parsed.success) {
    throw new HttpError(502, "AI_BAD_RESPONSE", "Format respons layanan AI tidak sesuai kontrak.");
  }
  return parsed.data;
}

export function createAiClient(config: AiClientConfig): AiClient {
  return {
    async predict(
      items: PredictCustomerInput[],
      options?: PredictOptions,
    ): Promise<PredictResult> {
      const explain = options?.explain === true;
      const requestBody = {
        customers: items.map((item) => ({
          customer_id: item.customerId,
          features: item.features,
        })),
        ...(explain ? { explain: true } : {}),
      };

      const raw = await postAiJson(
        config,
        "/predict",
        requestBody,
        config.predictTimeoutMs,
        predictResponseSchema,
      );

      if (raw.predictions.length !== items.length) {
        throw new HttpError(502, "AI_BAD_RESPONSE", "Jumlah prediksi AI tidak sesuai permintaan.");
      }

      if (explain && raw.predictions.some((pred) => !pred.top_factors || pred.top_factors.length < 2)) {
        throw new HttpError(502, "AI_BAD_RESPONSE", "Faktor penjelasan prioritas AI tidak valid.");
      }

      return {
        modelVersion: raw.model_version,
        predictions: raw.predictions.map((pred) => ({
          customerId: pred.customer_id,
          label: pred.label,
          probabilities: pred.probabilities,
          ...(pred.top_factors !== undefined ? { topFactors: pred.top_factors } : {}),
        })),
      };
    },

    async generateDraft(req: GenerateDraftInput): Promise<GenerateDraftResult> {
      const requestBody = {
        customer: {
          name: req.customer.name,
          segment: req.customer.segment,
        },
        schedule: {
          class_name: req.schedule.className,
          date: req.schedule.date,
          time: req.schedule.time,
          location: req.schedule.location,
          coach_name: req.schedule.coachName,
        },
        priority: req.priority,
        message_type: req.messageType,
      };

      const raw = await postAiJson(
        config,
        "/generate-draft",
        requestBody,
        config.draftTimeoutMs,
        generateDraftResponseSchema,
      );

      return {
        content: raw.draft,
        source: raw.source === "gemini" ? "GEMINI" : "TEMPLATE",
        fallbackReason: raw.fallback_reason,
      };
    },
  };
}

export function createAiClientFromEnv(env: Env): AiClient {
  return createAiClient({
    baseUrl: env.AI_SERVICE_URL,
    apiKey: env.AI_SERVICE_API_KEY,
    predictTimeoutMs: env.AI_PREDICT_TIMEOUT_MS,
    draftTimeoutMs: env.AI_DRAFT_TIMEOUT_MS,
  });
}
