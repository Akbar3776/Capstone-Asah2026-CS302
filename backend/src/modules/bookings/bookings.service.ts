import type { AttendanceStatus, PrismaClient } from "../../../generated/prisma/client.js";
import { isPast } from "../../lib/time.js";
import { HttpError } from "../../lib/validate.js";

export async function addParticipant(
  prisma: PrismaClient,
  scheduleId: string,
  customerId: string,
  adminId: string,
) {
  return prisma.$transaction(async (tx) => {
    const schedule = await tx.schedule.findUnique({ where: { id: scheduleId } });
    if (!schedule) {
      throw new HttpError(404, "NOT_FOUND", "Jadwal tidak ditemukan.");
    }

    const now = new Date();
    if (isPast(schedule.startsAt, now)) {
      throw new HttpError(
        422,
        "SCHEDULE_IN_PAST",
        "Tidak dapat menambahkan peserta ke jadwal yang sudah lewat.",
      );
    }

    const customer = await tx.customer.findUnique({ where: { id: customerId } });
    if (!customer) {
      throw new HttpError(404, "NOT_FOUND", "Customer tidak ditemukan.");
    }

    const existing = await tx.booking.findUnique({
      where: { scheduleId_customerId: { scheduleId, customerId } },
    });
    if (existing) {
      throw new HttpError(409, "ALREADY_PARTICIPANT", "Customer sudah terdaftar di jadwal ini.");
    }

    if (schedule.capacity !== null) {
      const activeCount = await tx.booking.count({
        where: { scheduleId, attendance: { not: "CANCELLED" } },
      });
      if (activeCount >= schedule.capacity) {
        throw new HttpError(409, "CAPACITY_FULL", "Kapasitas jadwal sudah penuh.");
      }
    }

    const booking = await tx.booking.create({
      data: {
        scheduleId,
        customerId,
        attendance: "BOOKED",
      },
    });

    const reminder = await tx.reminder.create({
      data: {
        scheduleId,
        customerId,
        type: "REMINDER",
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

    return { booking, reminder };
  });
}

export async function removeParticipant(
  prisma: PrismaClient,
  scheduleId: string,
  customerId: string,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const existing = await tx.booking.findUnique({
      where: { scheduleId_customerId: { scheduleId, customerId } },
    });
    if (!existing) {
      throw new HttpError(404, "NOT_FOUND", "Peserta tidak ditemukan di jadwal ini.");
    }

    await tx.booking.delete({ where: { id: existing.id } });
    await tx.reminder.deleteMany({
      where: {
        scheduleId,
        customerId,
        status: "SCHEDULED",
      },
    });
    await tx.customer.update({
      where: { id: customerId },
      data: { historyChangedAt: new Date() },
    });
  });
}

export async function updateBookingAttendance(
  prisma: PrismaClient,
  bookingId: string,
  attendance: AttendanceStatus,
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.booking.findUnique({
      where: { id: bookingId },
      include: { schedule: { select: { startsAt: true } } },
    });
    if (!existing) {
      throw new HttpError(404, "NOT_FOUND", "Booking tidak ditemukan.");
    }

    const now = new Date();
    if (
      (attendance === "ATTENDED" || attendance === "NO_SHOW") &&
      !isPast(existing.schedule.startsAt, now)
    ) {
      throw new HttpError(
        422,
        "VALIDATION_ERROR",
        "Input tidak valid.",
        {
          fieldErrors: {
            attendance: ["Status hadir atau tidak hadir hanya dapat dicatat setelah sesi dimulai."],
          },
        },
      );
    }

    const booking = await tx.booking.update({
      where: { id: bookingId },
      data: { attendance },
    });

    await tx.customer.update({
      where: { id: existing.customerId },
      data: { historyChangedAt: now },
    });

    return booking;
  });
}
