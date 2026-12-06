import type { DraftSource, PrismaClient } from "../../../generated/prisma/client.js";
import type { AiClient } from "../../lib/ai-client.js";
import { isPast, toWibParts } from "../../lib/time.js";
import { HttpError } from "../../lib/validate.js";
import { isPredictionStale } from "../customers/customers.service.js";
import { refreshPriorities } from "../priorities/priorities.service.js";

export async function generateDraftForReminder(
  prisma: PrismaClient,
  aiClient: AiClient,
  reminderId: string,
) {
  const reminder = await prisma.reminder.findUnique({
    where: { id: reminderId },
    include: {
      customer: { include: { priorityPrediction: true } },
      schedule: true,
    },
  });

  if (!reminder) {
    throw new HttpError(404, "NOT_FOUND", "Reminder tidak ditemukan.");
  }

  if (reminder.status !== "SCHEDULED") {
    throw new HttpError(
      409,
      "REMINDER_LOCKED",
      "Draft hanya dapat dibuat untuk reminder yang berstatus SCHEDULED.",
    );
  }

  if (isPast(reminder.schedule.startsAt)) {
    throw new HttpError(
      422,
      "SCHEDULE_IN_PAST",
      "Jadwal sudah lewat; draft otomatis tidak dapat dibuat.",
    );
  }

  let priorityLabel = reminder.customer.priorityPrediction?.label;
  const stale = isPredictionStale(
    reminder.customer.priorityPrediction,
    reminder.customer.historyChangedAt,
  );

  try {
    if (!priorityLabel || stale) {
      await refreshPriorities(prisma, aiClient, { customerIds: [reminder.customerId] });
      const refreshed = await prisma.priorityPrediction.findUnique({
        where: { customerId: reminder.customerId },
        select: { label: true },
      });
      priorityLabel = refreshed?.label ?? priorityLabel;
    }

    const { date, time } = toWibParts(reminder.schedule.startsAt);
    return await aiClient.generateDraft({
      customer: {
        name: reminder.customer.name,
        segment: reminder.customer.segment,
      },
      schedule: {
        className: reminder.schedule.className,
        date,
        time,
        location: reminder.schedule.location,
        coachName: reminder.schedule.coachName,
      },
      priority: priorityLabel ?? "MEDIUM",
      messageType: reminder.type,
    });
  } catch (err) {
    if (err instanceof HttpError && err.status === 503) {
      throw new HttpError(
        503,
        "AI_SERVICE_UNAVAILABLE",
        "Layanan AI tidak tersedia. Tulis draft secara manual.",
      );
    }
    throw err;
  }
}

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
