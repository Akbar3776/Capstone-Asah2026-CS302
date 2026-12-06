import { randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "../../../generated/prisma/client.js";
import type {
  AiClient,
  CustomerFeatures,
  PredictResult,
  PriorityLabel,
  TopFactor,
} from "../../lib/ai-client.js";
import { computeFeatures, type FeatureTarget } from "./features.js";

const PREDICT_CHUNK_SIZE = 100;
const UPSERT_CHUNK_SIZE = 200;
const EXPLAIN_MAX_CUSTOMERS = 50;

export const PRIORITY_LABEL_RANK: Record<PriorityLabel, number> = {
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
};

export interface RefreshPrioritiesInput {
  customerIds?: string[];
  force?: boolean;
}

export interface RefreshPrioritiesResult {
  updated: number;
  skipped: number;
  modelVersion: string | null;
}

interface PredictionWriteItem {
  customerId: string;
  label: PriorityLabel;
  labelRank: number;
  probLow: number;
  probMedium: number;
  probHigh: number;
  modelVersion: string;
  features: CustomerFeatures;
  topFactors: TopFactor[] | null;
}

export async function refreshPriorities(
  prisma: PrismaClient,
  aiClient: AiClient,
  input: RefreshPrioritiesInput = {},
): Promise<RefreshPrioritiesResult> {
  const asOf = new Date();
  const uniqueIds = input.customerIds ? Array.from(new Set(input.customerIds)) : undefined;

  if (uniqueIds !== undefined && uniqueIds.length === 0) {
    return { updated: 0, skipped: 0, modelVersion: null };
  }

  const target: FeatureTarget =
    uniqueIds !== undefined ? uniqueIds : input.force ? "all" : "stale";

  const [featuresMap, totalScopeCount] = await Promise.all([
    computeFeatures(prisma, target, asOf),
    uniqueIds !== undefined ? Promise.resolve(uniqueIds.length) : prisma.customer.count(),
  ]);

  const items = Array.from(featuresMap.entries()).map(([customerId, features]) => ({
    customerId,
    features,
  }));

  if (items.length === 0) {
    return {
      updated: 0,
      skipped: totalScopeCount,
      modelVersion: null,
    };
  }

  const shouldExplain = items.length <= EXPLAIN_MAX_CUSTOMERS;
  const toWrite: PredictionWriteItem[] = [];
  let modelVersion: string | null = null;

  for (let i = 0; i < items.length; i += PREDICT_CHUNK_SIZE) {
    const chunk = items.slice(i, i + PREDICT_CHUNK_SIZE);
    const predResult: PredictResult = await aiClient.predict(
      chunk,
      shouldExplain ? { explain: true } : undefined,
    );
    modelVersion = predResult.modelVersion;

    for (const pred of predResult.predictions) {
      const features = featuresMap.get(pred.customerId);
      if (!features) {
        continue;
      }
      toWrite.push({
        customerId: pred.customerId,
        label: pred.label,
        labelRank: PRIORITY_LABEL_RANK[pred.label],
        probLow: pred.probabilities.LOW,
        probMedium: pred.probabilities.MEDIUM,
        probHigh: pred.probabilities.HIGH,
        modelVersion: predResult.modelVersion,
        features,
        topFactors: shouldExplain ? (pred.topFactors ?? null) : null,
      });
    }
  }

  await prisma.$transaction(async (tx) => {
    for (let i = 0; i < toWrite.length; i += UPSERT_CHUNK_SIZE) {
      const chunk = toWrite.slice(i, i + UPSERT_CHUNK_SIZE);
      const valuesSql = chunk.map(
        (item) => Prisma.sql`(
          ${randomUUID()}::uuid,
          ${item.customerId}::uuid,
          ${item.label}::"PriorityLabel",
          ${item.labelRank}::int,
          ${item.probLow}::double precision,
          ${item.probMedium}::double precision,
          ${item.probHigh}::double precision,
          ${item.modelVersion}::text,
          ${JSON.stringify(item.features)}::jsonb,
          ${item.topFactors ? JSON.stringify(item.topFactors) : null}::jsonb,
          ${asOf}::timestamptz
        )`,
      );

      await tx.$executeRaw`
        INSERT INTO priority_predictions (
          id,
          customer_id,
          label,
          label_rank,
          prob_low,
          prob_medium,
          prob_high,
          model_version,
          features,
          top_factors,
          predicted_at
        )
        VALUES ${Prisma.join(valuesSql)}
        ON CONFLICT (customer_id) DO UPDATE SET
          label = EXCLUDED.label,
          label_rank = EXCLUDED.label_rank,
          prob_low = EXCLUDED.prob_low,
          prob_medium = EXCLUDED.prob_medium,
          prob_high = EXCLUDED.prob_high,
          model_version = EXCLUDED.model_version,
          features = EXCLUDED.features,
          top_factors = EXCLUDED.top_factors,
          predicted_at = EXCLUDED.predicted_at
      `;
    }
  });

  return {
    updated: toWrite.length,
    skipped: Math.max(0, totalScopeCount - toWrite.length),
    modelVersion,
  };
}
