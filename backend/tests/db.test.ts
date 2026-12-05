import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createPrismaClient } from "../src/db/prisma.js";
import { assertTestDatabaseUrl, resetDb, setup } from "./helpers/db.js";

const prisma = createPrismaClient();

describe("database test harness", () => {
  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("connects to gymnasyum_test database", async () => {
    const rows = await prisma.$queryRaw<Array<{ current_database: string }>>`
      SELECT current_database()
    `;
    expect(rows[0]?.current_database).toBe("gymnasyum_test");
  });

  it("cascades delete from customer to bookings, reminders, drafts, events, and predictions", async () => {
    const admin = await prisma.admin.create({
      data: {
        email: "admin-test@gymnasyum.local",
        passwordHash: "dummy-hash",
        name: "Admin Test",
      },
    });

    const customer = await prisma.customer.create({
      data: {
        name: "Siti Test",
        phone: "6280000999001",
        segment: "LANSIA",
        remainingSessions: 5,
        joinedAt: new Date("2026-10-01"),
      },
    });

    const schedule = await prisma.schedule.create({
      data: {
        className: "Senam Pagi",
        sessionType: "GROUP_CLASS",
        startsAt: new Date("2026-12-10T00:00:00.000Z"),
        durationMinutes: 60,
      },
    });

    await prisma.booking.create({
      data: {
        scheduleId: schedule.id,
        customerId: customer.id,
        attendance: "BOOKED",
      },
    });

    const reminder = await prisma.reminder.create({
      data: {
        customerId: customer.id,
        scheduleId: schedule.id,
        type: "REMINDER",
        status: "SCHEDULED",
      },
    });

    await prisma.draft.create({
      data: {
        reminderId: reminder.id,
        content: "Halo Bapak/Ibu Siti Test, pengingat kelas Senam Pagi.",
        source: "MANUAL",
      },
    });

    await prisma.reminderStatusEvent.create({
      data: {
        reminderId: reminder.id,
        fromStatus: null,
        toStatus: "SCHEDULED",
        changedByAdminId: admin.id,
      },
    });

    await prisma.priorityPrediction.create({
      data: {
        customerId: customer.id,
        label: "HIGH",
        labelRank: 3,
        probLow: 0.05,
        probMedium: 0.15,
        probHigh: 0.8,
        modelVersion: "test-v1",
        features: { days_since_last_visit: 10 },
        predictedAt: new Date("2026-12-06T00:00:00.000Z"),
      },
    });

    await prisma.customer.delete({ where: { id: customer.id } });

    expect(await prisma.booking.count()).toBe(0);
    expect(await prisma.reminder.count()).toBe(0);
    expect(await prisma.draft.count()).toBe(0);
    expect(await prisma.reminderStatusEvent.count()).toBe(0);
    expect(await prisma.priorityPrediction.count()).toBe(0);
  });

  it("refuses destructive setup and reset when database name does not end with _test", async () => {
    const nonTestUrl = "postgresql://postgres:postgres@localhost:5433/gymnasyum";

    expect(() => assertTestDatabaseUrl(nonTestUrl)).toThrow(/_test/);
    await expect(setup(nonTestUrl)).rejects.toThrow(/_test/);
    await expect(resetDb(nonTestUrl)).rejects.toThrow(/_test/);
  });
});
