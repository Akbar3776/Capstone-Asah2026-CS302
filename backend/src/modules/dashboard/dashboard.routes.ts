import { Router } from "express";
import { z } from "zod";
import type { PrismaClient } from "../../../generated/prisma/client.js";
import { parse } from "../../lib/validate.js";
import { getDashboardSummary } from "./dashboard.service.js";

const SEGMENTS = ["LANSIA", "IBU", "MENENGAH_ATAS", "UMUM"] as const;

const summaryQuerySchema = z.object({
  weeks: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.coerce
      .number()
      .int("Parameter weeks harus berupa bilangan bulat.")
      .min(1, "Minimal 1 minggu.")
      .max(26, "Maksimal 26 minggu.")
      .default(8),
  ),
  segment: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.enum(SEGMENTS, { error: "Segmen tidak valid." }).optional(),
  ),
});

export function createDashboardRouter(prisma: PrismaClient): Router {
  const router = Router();

  router.get("/summary", async (req, res, next) => {
    try {
      const { weeks, segment } = parse(summaryQuerySchema, req.query);
      const summary = await getDashboardSummary(prisma, weeks, segment);
      res.status(200).json(summary);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
