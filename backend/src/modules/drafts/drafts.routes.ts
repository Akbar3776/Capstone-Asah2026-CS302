import { Router } from "express";
import { z } from "zod";
import type { PrismaClient } from "../../../generated/prisma/client.js";
import type { AiClient } from "../../lib/ai-client.js";
import { parse, parseId } from "../../lib/validate.js";
import { generateDraftForReminder, saveDraft } from "./drafts.service.js";

const saveDraftSchema = z.object({
  content: z.string({ error: "Konten draft wajib diisi" }),
  source: z.enum(["GEMINI", "TEMPLATE", "MANUAL"], { error: "Sumber draft tidak valid" }).default("MANUAL"),
});

export function createDraftsRouter(prisma: PrismaClient, aiClient: AiClient): Router {
  const router = Router();

  router.post("/:id/draft/generate", async (req, res, next) => {
    try {
      const reminderId = parseId(req.params.id);
      const generated = await generateDraftForReminder(prisma, aiClient, reminderId);
      res.status(200).json(generated);
    } catch (err) {
      next(err);
    }
  });

  router.put("/:id/draft", async (req, res, next) => {
    try {
      const reminderId = parseId(req.params.id);
      const body = parse(saveDraftSchema, req.body);
      const draft = await saveDraft(prisma, reminderId, body.content, body.source);
      res.status(200).json({ draft });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
