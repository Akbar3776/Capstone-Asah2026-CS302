import type {
  PrismaClient,
  ReminderStatus,
  ReminderType,
} from "../../../generated/prisma/client.js";
import type { PaginatedResult } from "../../lib/pagination.js";
import { paginatedResponse } from "../../lib/pagination.js";
import { isPast, toWibParts } from "../../lib/time.js";
import { HttpError } from "../../lib/validate.js";
import { assertTransition } from "./status-machine.js";

export interface ListRemindersInput {
  status?: ReminderStatus;
  type?: ReminderType;
  scheduleId?: string;
  customerId?: string;
  from?: Date;
  to?: Date;
  page: number;
  pageSize: number;
}

export interface ReminderListItemDto {
  id: string;
  type: ReminderType;
  status: ReminderStatus;
  customer: { id: string; name: string };
  schedule: { id: string; className: string; date: string; time: string };
  hasDraft: boolean;
  draftIsStale: boolean;
  sentAt: string | null;
  closedAt: string | null;
}

function toReminderDto(row: {
  id: string;
  customerId: string;
  scheduleId: string;
  type: ReminderType;
  status: ReminderStatus;
  sentAt: Date | null;
  closedAt: Date | null;
  createdAt: Date;
}) {
  return {
    id: row.id,
    customerId: row.customerId,
    scheduleId: row.scheduleId,
    type: row.type,
    status: row.status,
    sentAt: row.sentAt ? row.sentAt.toISOString() : null,
    closedAt: row.closedAt ? row.closedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listReminders(
  prisma: PrismaClient,
  input: ListRemindersInput,
): Promise<PaginatedResult<ReminderListItemDto>> {
  const scheduleFilter =
    input.from || input.to
      ? {
          startsAt: {
            ...(input.from ? { gte: input.from } : {}),
            ...(input.to ? { lte: input.to } : {}),
          },
        }
      : undefined;

  const where = {
    ...(input.status ? { status: input.status } : {}),
    ...(input.type ? { type: input.type } : {}),
    ...(input.scheduleId ? { scheduleId: input.scheduleId } : {}),
    ...(input.customerId ? { customerId: input.customerId } : {}),
    ...(scheduleFilter ? { schedule: scheduleFilter } : {}),
  };

  const [totalItems, rows] = await Promise.all([
    prisma.reminder.count({ where }),
    prisma.reminder.findMany({
      where,
      orderBy: [{ schedule: { startsAt: "asc" } }, { createdAt: "desc" }],
      skip: (input.page - 1) * input.pageSize,
      take: input.pageSize,
      include: {
        customer: { select: { id: true, name: true } },
        schedule: { select: { id: true, className: true, startsAt: true } },
        draft: { select: { content: true, isStale: true } },
      },
    }),
  ]);

  const items: ReminderListItemDto[] = rows.map((row) => {
    const wib = toWibParts(row.schedule.startsAt);
    return {
      id: row.id,
      type: row.type,
      status: row.status,
      customer: row.customer,
      schedule: {
        id: row.schedule.id,
        className: row.schedule.className,
        date: wib.date,
        time: wib.time,
      },
      hasDraft: Boolean(row.draft && row.draft.content.trim().length > 0),
      draftIsStale: row.draft?.isStale ?? false,
      sentAt: row.sentAt ? row.sentAt.toISOString() : null,
      closedAt: row.closedAt ? row.closedAt.toISOString() : null,
    };
  });

  return paginatedResponse(items, input.page, input.pageSize, totalItems);
}

export async function createReminder(
  prisma: PrismaClient,
  input: { customerId: string; scheduleId: string; type: ReminderType },
  adminId: string,
) {
  return prisma.$transaction(async (tx) => {
    const [customer, schedule] = await Promise.all([
      tx.customer.findUnique({ where: { id: input.customerId }, select: { id: true } }),
      tx.schedule.findUnique({
        where: { id: input.scheduleId },
        select: { id: true, startsAt: true },
      }),
    ]);

    if (!customer || !schedule) {
      throw new HttpError(404, "NOT_FOUND", "Customer atau jadwal tidak ditemukan.");
    }
    if (isPast(schedule.startsAt)) {
      throw new HttpError(
        422,
        "SCHEDULE_IN_PAST",
        "Tidak dapat membuat reminder untuk jadwal yang sudah lewat.",
      );
    }

    const reminder = await tx.reminder.create({
      data: {
        customerId: input.customerId,
        scheduleId: input.scheduleId,
        type: input.type,
        status: "SCHEDULED",
      },
    });

    await tx.reminderStatusEvent.create({
      data: {
        reminderId: reminder.id,
        fromStatus: null,
        toStatus: "SCHEDULED",
        changedByAdminId: adminId,
      },
    });

    return toReminderDto(reminder);
  });
}

export async function getReminderDetail(prisma: PrismaClient, reminderId: string) {
  const found = await prisma.reminder.findUnique({
    where: { id: reminderId },
    include: {
      customer: true,
      schedule: true,
      draft: true,
      events: {
        orderBy: { changedAt: "asc" },
        include: { changedByAdmin: { select: { id: true, name: true } } },
      },
    },
  });
  if (!found) {
    throw new HttpError(404, "NOT_FOUND", "Reminder tidak ditemukan.");
  }

  const wib = toWibParts(found.schedule.startsAt);
  return {
    reminder: toReminderDto(found),
    customer: {
      id: found.customer.id,
      name: found.customer.name,
      phone: found.customer.phone,
      segment: found.customer.segment,
      remainingSessions: found.customer.remainingSessions,
      joinedAt: found.customer.joinedAt.toISOString().slice(0, 10),
    },
    schedule: {
      id: found.schedule.id,
      className: found.schedule.className,
      sessionType: found.schedule.sessionType,
      date: wib.date,
      time: wib.time,
      startsAt: found.schedule.startsAt.toISOString(),
      durationMinutes: found.schedule.durationMinutes,
      coachName: found.schedule.coachName,
      location: found.schedule.location,
      capacity: found.schedule.capacity,
    },
    draft: found.draft
      ? {
          id: found.draft.id,
          reminderId: found.draft.reminderId,
          content: found.draft.content,
          source: found.draft.source,
          isStale: found.draft.isStale,
          updatedAt: found.draft.updatedAt.toISOString(),
        }
      : null,
    events: found.events.map((event) => ({
      id: event.id,
      fromStatus: event.fromStatus,
      toStatus: event.toStatus,
      changedAt: event.changedAt.toISOString(),
      changedByAdmin: event.changedByAdmin,
    })),
  };
}

export async function updateReminder(
  prisma: PrismaClient,
  reminderId: string,
  input: { type?: ReminderType; scheduleId?: string },
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.reminder.findUnique({ where: { id: reminderId } });
    if (!existing) {
      throw new HttpError(404, "NOT_FOUND", "Reminder tidak ditemukan.");
    }
    if (existing.status !== "SCHEDULED") {
      throw new HttpError(
        409,
        "REMINDER_LOCKED",
        "Reminder yang sudah dikirim atau selesai tidak dapat diubah.",
      );
    }

    const scheduleChanged =
      input.scheduleId !== undefined && input.scheduleId !== existing.scheduleId;
    if (scheduleChanged && input.scheduleId) {
      const targetSchedule = await tx.schedule.findUnique({
        where: { id: input.scheduleId },
        select: { id: true, startsAt: true },
      });
      if (!targetSchedule) {
        throw new HttpError(404, "NOT_FOUND", "Jadwal tujuan tidak ditemukan.");
      }
      if (isPast(targetSchedule.startsAt)) {
        throw new HttpError(
          422,
          "SCHEDULE_IN_PAST",
          "Jadwal tujuan harus lebih besar dari waktu sekarang.",
        );
      }
      await tx.draft.updateMany({
        where: { reminderId },
        data: { isStale: true },
      });
    }

    const updated = await tx.reminder.update({
      where: { id: reminderId },
      data: {
        ...(input.type !== undefined ? { type: input.type } : {}),
        ...(input.scheduleId !== undefined ? { scheduleId: input.scheduleId } : {}),
      },
    });
    return toReminderDto(updated);
  });
}

export async function deleteReminder(prisma: PrismaClient, reminderId: string): Promise<void> {
  const existing = await prisma.reminder.findUnique({
    where: { id: reminderId },
    select: { id: true, status: true },
  });
  if (!existing) {
    throw new HttpError(404, "NOT_FOUND", "Reminder tidak ditemukan.");
  }
  if (existing.status !== "SCHEDULED") {
    throw new HttpError(
      409,
      "REMINDER_LOCKED",
      "Reminder yang sudah dikirim atau selesai tidak dapat dihapus.",
    );
  }
  await prisma.reminder.delete({ where: { id: reminderId } });
}

export async function transitionReminderStatus(
  prisma: PrismaClient,
  reminderId: string,
  to: ReminderStatus,
  adminId: string,
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.reminder.findUnique({
      where: { id: reminderId },
      include: { draft: true },
    });
    if (!existing) {
      throw new HttpError(404, "NOT_FOUND", "Reminder tidak ditemukan.");
    }

    assertTransition(existing.status, to);

    if (to === "SENT") {
      const hasValidDraft =
        existing.draft !== null &&
        existing.draft.content.trim().length > 0 &&
        !existing.draft.isStale;
      if (!hasValidDraft) {
        throw new HttpError(
          422,
          "DRAFT_REQUIRED",
          "Simpan draft terlebih dahulu sebelum menandai terkirim.",
        );
      }
    }

    const now = new Date();
    const updated = await tx.reminder.updateMany({
      where: { id: reminderId, status: existing.status },
      data: {
        status: to,
        ...(to === "SENT" ? { sentAt: now } : {}),
        ...(to === "RESPONDED" || to === "NO_RESPONSE" ? { closedAt: now } : {}),
      },
    });

    if (updated.count === 0) {
      throw new HttpError(
        409,
        "STATUS_CONFLICT",
        "Status reminder berubah saat diproses. Muat ulang dan coba lagi.",
      );
    }

    await tx.reminderStatusEvent.create({
      data: {
        reminderId,
        fromStatus: existing.status,
        toStatus: to,
        changedAt: now,
        changedByAdminId: adminId,
      },
    });

    await tx.customer.update({
      where: { id: existing.customerId },
      data: { historyChangedAt: now },
    });

    const [reminder, events] = await Promise.all([
      tx.reminder.findUniqueOrThrow({ where: { id: reminderId } }),
      tx.reminderStatusEvent.findMany({
        where: { reminderId },
        orderBy: { changedAt: "asc" },
        include: { changedByAdmin: { select: { id: true, name: true } } },
      }),
    ]);

    return {
      reminder: toReminderDto(reminder),
      events: events.map((event) => ({
        id: event.id,
        fromStatus: event.fromStatus,
        toStatus: event.toStatus,
        changedAt: event.changedAt.toISOString(),
        changedByAdmin: event.changedByAdmin,
      })),
    };
  });
}
