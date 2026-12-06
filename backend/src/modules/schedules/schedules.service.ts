import type { AttendanceStatus, PrismaClient, Segment, SessionType } from "../../../generated/prisma/client.js";
import type { PaginatedResult } from "../../lib/pagination.js";
import { paginatedResponse } from "../../lib/pagination.js";
import { isPast, toInstant, toWibParts } from "../../lib/time.js";
import { HttpError } from "../../lib/validate.js";
import { toPrioritySummary, type PrioritySummaryDto } from "../customers/customers.service.js";

export interface ScheduleDto {
  id: string;
  className: string;
  sessionType: SessionType;
  date: string;
  time: string;
  startsAt: string;
  durationMinutes: number;
  coachName: string | null;
  location: string | null;
  capacity: number | null;
  participantCount?: number;
}

export interface ListSchedulesInput {
  from?: Date;
  to?: Date;
  page: number;
  pageSize: number;
}

export interface CreateScheduleInput {
  className: string;
  sessionType: SessionType;
  date: string;
  time: string;
  durationMinutes: number;
  coachName?: string | null;
  location?: string | null;
  capacity?: number | null;
}

export interface UpdateScheduleInput {
  className?: string;
  sessionType?: SessionType;
  date?: string;
  time?: string;
  durationMinutes?: number;
  coachName?: string | null;
  location?: string | null;
  capacity?: number | null;
}

function toScheduleDto(
  row: {
    id: string;
    className: string;
    sessionType: SessionType;
    startsAt: Date;
    durationMinutes: number;
    coachName: string | null;
    location: string | null;
    capacity: number | null;
  },
  participantCount?: number,
): ScheduleDto {
  const wib = toWibParts(row.startsAt);
  return {
    id: row.id,
    className: row.className,
    sessionType: row.sessionType,
    date: wib.date,
    time: wib.time,
    startsAt: row.startsAt.toISOString(),
    durationMinutes: row.durationMinutes,
    coachName: row.coachName,
    location: row.location,
    capacity: row.capacity,
    ...(participantCount !== undefined ? { participantCount } : {}),
  };
}

async function assertNotLocked(
  prisma: PrismaClient,
  scheduleId: string,
  startsAt: Date,
  now: Date,
): Promise<void> {
  if (!isPast(startsAt, now)) {
    return;
  }
  const attendedCount = await prisma.booking.count({
    where: {
      scheduleId,
      attendance: { in: ["ATTENDED", "NO_SHOW"] },
    },
  });
  if (attendedCount > 0) {
    throw new HttpError(
      409,
      "SCHEDULE_LOCKED",
      "Jadwal yang sudah berlangsung dan memiliki catatan kehadiran tidak dapat diubah atau dihapus.",
    );
  }
}

export async function listSchedules(
  prisma: PrismaClient,
  input: ListSchedulesInput,
): Promise<PaginatedResult<ScheduleDto>> {
  const fromDate = input.from ?? new Date();
  const where = {
    startsAt: {
      gte: fromDate,
      ...(input.to ? { lte: input.to } : {}),
    },
  };

  const [totalItems, rows] = await Promise.all([
    prisma.schedule.count({ where }),
    prisma.schedule.findMany({
      where,
      orderBy: { startsAt: "asc" },
      skip: (input.page - 1) * input.pageSize,
      take: input.pageSize,
      include: {
        _count: {
          select: {
            bookings: {
              where: { attendance: { not: "CANCELLED" } },
            },
          },
        },
      },
    }),
  ]);

  const items = rows.map((row) => toScheduleDto(row, row._count.bookings));
  return paginatedResponse(items, input.page, input.pageSize, totalItems);
}

export async function createSchedule(
  prisma: PrismaClient,
  input: CreateScheduleInput,
): Promise<ScheduleDto> {
  const startsAt = toInstant(input.date, input.time);
  if (isPast(startsAt)) {
    throw new HttpError(
      422,
      "SCHEDULE_IN_PAST",
      "Tanggal dan jam jadwal harus lebih besar dari waktu sekarang.",
    );
  }

  const created = await prisma.schedule.create({
    data: {
      className: input.className,
      sessionType: input.sessionType,
      startsAt,
      durationMinutes: input.durationMinutes,
      coachName: input.coachName ?? null,
      location: input.location ?? null,
      capacity: input.capacity ?? null,
    },
  });

  return toScheduleDto(created);
}

export interface ScheduleParticipantDto {
  bookingId: string;
  attendance: AttendanceStatus;
  customer: {
    id: string;
    name: string;
    phone: string;
    segment: Segment;
  };
  priority: PrioritySummaryDto | null;
  reminders: Array<{
    id: string;
    type: string;
    status: string;
  }>;
}

export async function getScheduleById(
  prisma: PrismaClient,
  scheduleId: string,
): Promise<{ schedule: ScheduleDto; participants: ScheduleParticipantDto[] }> {
  const found = await prisma.schedule.findUnique({ where: { id: scheduleId } });
  if (!found) {
    throw new HttpError(404, "NOT_FOUND", "Jadwal tidak ditemukan.");
  }

  const now = new Date();
  const bookings = await prisma.booking.findMany({
    where: { scheduleId },
    include: {
      customer: {
        include: {
          priorityPrediction: true,
          reminders: {
            where: { scheduleId },
            orderBy: { createdAt: "desc" },
            select: { id: true, type: true, status: true },
          },
        },
      },
    },
  });

  bookings.sort((a, b) => {
    const rankA = a.customer.priorityPrediction?.labelRank ?? 0;
    const rankB = b.customer.priorityPrediction?.labelRank ?? 0;
    if (rankA !== rankB) {
      return rankB - rankA;
    }
    const probA = a.customer.priorityPrediction?.probHigh ?? -1;
    const probB = b.customer.priorityPrediction?.probHigh ?? -1;
    if (probA !== probB) {
      return probB - probA;
    }
    return a.customer.name.localeCompare(b.customer.name, "id");
  });

  const participants: ScheduleParticipantDto[] = bookings.map((booking) => ({
    bookingId: booking.id,
    attendance: booking.attendance,
    customer: {
      id: booking.customer.id,
      name: booking.customer.name,
      phone: booking.customer.phone,
      segment: booking.customer.segment,
    },
    priority: toPrioritySummary(
      booking.customer.priorityPrediction,
      booking.customer.historyChangedAt,
      now,
    ),
    reminders: booking.customer.reminders,
  }));

  return {
    schedule: toScheduleDto(found),
    participants,
  };
}

export async function updateSchedule(
  prisma: PrismaClient,
  scheduleId: string,
  input: UpdateScheduleInput,
): Promise<ScheduleDto> {
  const existing = await prisma.schedule.findUnique({ where: { id: scheduleId } });
  if (!existing) {
    throw new HttpError(404, "NOT_FOUND", "Jadwal tidak ditemukan.");
  }

  const now = new Date();
  await assertNotLocked(prisma, scheduleId, existing.startsAt, now);

  let nextStartsAt: Date | undefined;
  if (input.date !== undefined || input.time !== undefined) {
    const currentParts = toWibParts(existing.startsAt);
    nextStartsAt = toInstant(
      input.date ?? currentParts.date,
      input.time ?? currentParts.time,
    );
    if (nextStartsAt.getTime() !== existing.startsAt.getTime() && isPast(nextStartsAt, now)) {
      throw new HttpError(
        422,
        "SCHEDULE_IN_PAST",
        "Tanggal dan jam jadwal harus lebih besar dari waktu sekarang.",
      );
    }
  }

  const timeChanged =
    nextStartsAt !== undefined && nextStartsAt.getTime() !== existing.startsAt.getTime();

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.schedule.update({
      where: { id: scheduleId },
      data: {
        ...(input.className !== undefined ? { className: input.className } : {}),
        ...(input.sessionType !== undefined ? { sessionType: input.sessionType } : {}),
        ...(nextStartsAt !== undefined ? { startsAt: nextStartsAt } : {}),
        ...(input.durationMinutes !== undefined ? { durationMinutes: input.durationMinutes } : {}),
        ...(input.coachName !== undefined ? { coachName: input.coachName } : {}),
        ...(input.location !== undefined ? { location: input.location } : {}),
        ...(input.capacity !== undefined ? { capacity: input.capacity } : {}),
      },
    });

    if (timeChanged) {
      await tx.draft.updateMany({
        where: {
          reminder: {
            scheduleId,
            status: "SCHEDULED",
          },
        },
        data: { isStale: true },
      });
    }

    return row;
  });

  return toScheduleDto(updated);
}

export async function deleteSchedule(prisma: PrismaClient, scheduleId: string): Promise<void> {
  const existing = await prisma.schedule.findUnique({ where: { id: scheduleId } });
  if (!existing) {
    throw new HttpError(404, "NOT_FOUND", "Jadwal tidak ditemukan.");
  }

  const now = new Date();
  await assertNotLocked(prisma, scheduleId, existing.startsAt, now);

  await prisma.$transaction(async (tx) => {
    const participantRows = await tx.booking.findMany({
      where: { scheduleId },
      select: { customerId: true },
      distinct: ["customerId"],
    });
    const customerIds = participantRows.map((row) => row.customerId);
    if (customerIds.length > 0) {
      await tx.customer.updateMany({
        where: { id: { in: customerIds } },
        data: { historyChangedAt: now },
      });
    }
    await tx.schedule.delete({ where: { id: scheduleId } });
  });
}
