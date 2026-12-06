import { Router } from "express";
import { z } from "zod";
import type { PrismaClient } from "../../../generated/prisma/client.js";
import type { AiClient } from "../../lib/ai-client.js";
import { parse } from "../../lib/validate.js";
import { refreshPriorities } from "./priorities.service.js";

const refreshBodySchema = z.object({
  customerIds: z
    .array(z.uuid("ID customer harus berupa UUID valid"))
    .max(500, "Maksimal 500 customer per permintaan refresh")
    .optional(),
  force: z.boolean().optional(),
});

export function createPrioritiesRouter(prisma: PrismaClient, aiClient: AiClient): Router {
  const router = Router();

  router.post("/refresh", async (req, res, next) => {
    try {
      const body = parse(refreshBodySchema, req.body ?? {});
      const result = await refreshPriorities(prisma, aiClient, body);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
