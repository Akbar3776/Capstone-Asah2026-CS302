import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import "dotenv/config";
import { createPrismaClient } from "../src/db/prisma.js";
import { createAiClient } from "../src/lib/ai-client.js";
import { todayWibDateString } from "../src/modules/customers/customers.service.js";
import { computeFeatures } from "../src/modules/priorities/features.js";
import { refreshPriorities } from "../src/modules/priorities/priorities.service.js";

interface CliOptions {
  outPath: string;
  asOf?: Date;
  anchorDate?: string;
  refresh: boolean;
}

function parseCliArgs(argv: readonly string[]): CliOptions {
  let outPath = "../data/processed/app_features.json";
  let asOf: Date | undefined;
  let anchorDate: string | undefined;
  let refresh = process.env.EXPORT_REFRESH === "true";

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--out" && argv[i + 1]) {
      outPath = argv[i + 1] ?? outPath;
      i += 1;
    } else if (arg === "--as-of" && argv[i + 1]) {
      asOf = new Date(argv[i + 1] ?? "");
      if (Number.isNaN(asOf.getTime())) {
        throw new Error(`Invalid --as-of timestamp: ${argv[i + 1]}`);
      }
      i += 1;
    } else if (arg === "--anchor-date" && argv[i + 1]) {
      anchorDate = argv[i + 1];
      i += 1;
    } else if (arg === "--refresh") {
      refresh = true;
    } else if (arg && !arg.startsWith("-")) {
      outPath = arg;
    }
  }

  return { outPath, asOf, anchorDate, refresh };
}

async function main(): Promise<void> {
  const opts = parseCliArgs(process.argv.slice(2));
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL wajib diset untuk export:features.");
  }

  const prisma = createPrismaClient(databaseUrl);
  try {
    if (opts.refresh) {
      const aiClient = createAiClient({
        baseUrl: process.env.AI_SERVICE_URL ?? "http://127.0.0.1:7860",
        apiKey: process.env.AI_SERVICE_API_KEY ?? "",
        predictTimeoutMs: Number(process.env.AI_PREDICT_TIMEOUT_MS ?? "15000"),
        draftTimeoutMs: Number(process.env.AI_DRAFT_TIMEOUT_MS ?? "25000"),
      });
      const refreshSummary = await refreshPriorities(prisma, aiClient, { force: true });
      console.log(
        `Refreshed priority_predictions: updated=${refreshSummary.updated}, model=${refreshSummary.modelVersion}`,
      );
    }

    let resolvedAsOf = opts.asOf;
    if (!resolvedAsOf) {
      const agg = await prisma.priorityPrediction.aggregate({
        _max: { predictedAt: true },
      });
      resolvedAsOf = agg._max.predictedAt ?? new Date();
    }

    const anchorDate =
      opts.anchorDate ?? process.env.SEED_ANCHOR_DATE ?? todayWibDateString(resolvedAsOf);

    const [featuresMap, predictions] = await Promise.all([
      computeFeatures(prisma, "all", resolvedAsOf),
      prisma.priorityPrediction.findMany({
        select: { customerId: true, label: true, modelVersion: true },
      }),
    ]);

    const featuresObj: Record<string, unknown> = {};
    for (const [customerId, feats] of featuresMap.entries()) {
      featuresObj[customerId] = feats;
    }

    const labelsObj: Record<string, string> = {};
    for (const row of predictions) {
      labelsObj[row.customerId] = row.label;
    }

    const resolvedOut = path.resolve(process.cwd(), opts.outPath);
    mkdirSync(path.dirname(resolvedOut), { recursive: true });
    writeFileSync(
      resolvedOut,
      JSON.stringify(
        {
          as_of: resolvedAsOf.toISOString(),
          anchor_date: anchorDate,
          model_version: predictions[0]?.modelVersion ?? null,
          features: featuresObj,
          labels: labelsObj,
        },
        null,
        2,
      ),
      "utf-8",
    );

    console.log(
      `Exported ${featuresMap.size} customer features and ${predictions.length} labels at ${resolvedOut} (as_of=${resolvedAsOf.toISOString()}, anchor_date=${anchorDate})`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});
