import type { DraftSource, PrismaClient } from "../../../generated/prisma/client.js";
import { HttpError } from "../../lib/validate.js";

export async function saveDraft(
  prisma: PrismaClient,
  reminderId: string,
  content: string,
  source: DraftSource,
) {
  const trimmed = content.trim();
  if (trimmed.length === 0) {
    throw new HttpError(422, "DRAFT_EMPTY", "Draft tidak boleh kosong", {
      fieldErrors: { content: ["Draft tidak boleh kosong"] },
    });
  }
  if (trimmed.length > 1000) {
    throw new HttpError(422, "VALIDATION_ERROR", "Input tidak valid.", {
      fieldErrors: { content: ["Draft maksimal 1000 karakter"] },
    });
  }

  return prisma.$transaction(async (tx) => {
    const reminder = await tx.reminder.findUnique({
      where: { id: reminderId },
      select: { id: true, status: true },
    });
    if (!reminder) {
      throw new HttpError(404, "NOT_FOUND", "Reminder tidak ditemukan.");
    }
    if (reminder.status !== "SCHEDULED") {
      throw new HttpError(
        409,
        "REMINDER_LOCKED",
        "Draft tidak dapat diubah karena reminder sudah dikirim atau selesai.",
      );
    }

    const draft = await tx.draft.upsert({
      where: { reminderId },
      create: {
        reminderId,
        content: trimmed,
        source,
        isStale: false,
      },
      update: {
        content: trimmed,
        source,
        isStale: false,
      },
    });

    return {
      id: draft.id,
      reminderId: draft.reminderId,
      content: draft.content,
      source: draft.source,
      isStale: draft.isStale,
      updatedAt: draft.updatedAt.toISOString(),
    };
  });
}
