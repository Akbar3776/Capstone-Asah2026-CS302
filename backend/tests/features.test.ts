import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createPrismaClient } from "../src/db/prisma.js";
import { customerFeaturesSchema, type CustomerFeatures } from "../src/lib/ai-client.js";
import { computeFeatures } from "../src/modules/priorities/features.js";
import { resetDb } from "./helpers/db.js";

const prisma = createPrismaClient();
const GOLDEN_PATH = path.resolve(import.meta.dirname, "../../contracts/fixtures/features_golden.json");

interface GoldenFixture {
  as_of: string;
  customers: Array<{
    customer_id: string;
    name: string;
    phone: string;
    segment: "LANSIA" | "IBU" | "MENENGAH_ATAS" | "UMUM";
    joined_at: string;
  }>;
  schedules: Array<{
    schedule_id: string;
    class_name: string;
    session_type: "GROUP_CLASS" | "PRIVATE";
    starts_at: string;
    duration_minutes: number;
    coach_name: string | null;
    location: string | null;
    capacity: number | null;
  }>;
  bookings: Array<{
    booking_id: string;
    schedule_id: string;
    customer_id: string;
    attendance: "BOOKED" | "ATTENDED" | "NO_SHOW" | "CANCELLED";
  }>;
  reminders: Array<{
    reminder_id: string;
    customer_id: string;
    schedule_id: string;
    type: "REMINDER" | "FOLLOW_UP";
    status: "SCHEDULED" | "SENT" | "RESPONDED" | "NO_RESPONSE";
    created_at: string;
    sent_at: string | null;
    closed_at: string | null;
  }>;
  expected: Record<string, CustomerFeatures>;
}

const FEATURE_KEYS = [
  "days_since_last_visit",
  "visits_30d",
  "visits_90d",
  "no_show_rate_90d",
  "cancel_rate_90d",
  "reminders_sent_90d",
  "response_rate_90d",
  "consecutive_no_response",
  "tenure_days",
] as const;

describe("computeFeatures (T49)", () => {
  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("matches all golden customers within ±1e-6 and validates against ai-client schema", async () => {
    const golden = JSON.parse(readFileSync(GOLDEN_PATH, "utf-8")) as GoldenFixture;
    const asOf = new Date(golden.as_of);

    await prisma.customer.createMany({
      data: golden.customers.map((c) => ({
        id: c.customer_id,
        name: c.name,
        phone: c.phone,
        segment: c.segment,
        joinedAt: new Date(`${c.joined_at}T00:00:00.000Z`),
      })),
    });

    await prisma.schedule.createMany({
      data: golden.schedules.map((s) => ({
        id: s.schedule_id,
        className: s.class_name,
        sessionType: s.session_type,
        startsAt: new Date(s.starts_at),
        durationMinutes: s.duration_minutes,
        coachName: s.coach_name,
        location: s.location,
        capacity: s.capacity,
      })),
    });

    await prisma.booking.createMany({
      data: golden.bookings.map((b) => ({
        id: b.booking_id,
        scheduleId: b.schedule_id,
        customerId: b.customer_id,
        attendance: b.attendance,
      })),
    });

    await prisma.reminder.createMany({
      data: golden.reminders.map((r) => ({
        id: r.reminder_id,
        customerId: r.customer_id,
        scheduleId: r.schedule_id,
        type: r.type,
        status: r.status,
        createdAt: new Date(r.created_at),
        sentAt: r.sent_at ? new Date(r.sent_at) : null,
        closedAt: r.closed_at ? new Date(r.closed_at) : null,
      })),
    });

    const computed = await computeFeatures(prisma, "all", asOf);
    expect(computed.size).toBe(golden.customers.length);

    for (const [customerId, expected] of Object.entries(golden.expected)) {
      const actual = computed.get(customerId);
      expect(actual).toBeDefined();
      if (!actual) {
        continue;
      }

      for (const key of FEATURE_KEYS) {
        expect(typeof actual[key]).toBe("number");
        expect(Math.abs(actual[key] - expected[key])).toBeLessThanOrEqual(1e-6);
      }

      expect(customerFeaturesSchema.safeParse(actual).success).toBe(true);
    }
  });

  it("ignores future/BOOKED/after-asOf events and supports stale vs target ids", async () => {
    const asOf = new Date("2026-11-30T12:00:00+07:00");
    const c1 = await prisma.customer.create({
      data: {
        name: "Siti Uji",
        phone: "6280000100001",
        segment: "UMUM",
        joinedAt: new Date("2026-11-01T00:00:00.000Z"),
        historyChangedAt: new Date("2026-11-29T10:00:00+07:00"),
      },
    });
    const c2 = await prisma.customer.create({
      data: {
        name: "Budi Segar",
        phone: "6280000100002",
        segment: "UMUM",
        joinedAt: new Date("2026-11-01T00:00:00.000Z"),
        historyChangedAt: new Date("2026-11-29T10:00:00+07:00"),
      },
    });
    await prisma.priorityPrediction.create({
      data: {
        customerId: c2.id,
        label: "LOW",
        labelRank: 1,
        probLow: 0.8,
        probMedium: 0.15,
        probHigh: 0.05,
        modelVersion: "test-v1",
        features: {},
        predictedAt: new Date("2026-11-30T08:00:00+07:00"),
      },
    });

    const pastSched = await prisma.schedule.create({
      data: {
        className: "Yoga",
        sessionType: "GROUP_CLASS",
        startsAt: new Date("2026-11-28T07:00:00+07:00"),
      },
    });
    const futureSched = await prisma.schedule.create({
      data: {
        className: "Pilates Besok",
        sessionType: "GROUP_CLASS",
        startsAt: new Date("2026-12-01T07:00:00+07:00"),
      },
    });

    // Past BOOKED (should be ignored) and future ATTENDED (should be ignored)
    await prisma.booking.createMany({
      data: [
        { customerId: c1.id, scheduleId: pastSched.id, attendance: "BOOKED" },
        { customerId: c1.id, scheduleId: futureSched.id, attendance: "ATTENDED" },
      ],
    });
    // SCHEDULED reminder and post-asOf closed reminder
    await prisma.reminder.createMany({
      data: [
        {
          customerId: c1.id,
          scheduleId: futureSched.id,
          type: "REMINDER",
          status: "SCHEDULED",
        },
        {
          customerId: c1.id,
          scheduleId: pastSched.id,
          type: "REMINDER",
          status: "NO_RESPONSE",
          sentAt: new Date("2026-11-27T08:00:00+07:00"),
          closedAt: new Date("2026-12-01T09:00:00+07:00"),
        },
      ],
    });

    const staleMap = await computeFeatures(prisma, "stale", asOf);
    expect(Array.from(staleMap.keys())).toEqual([c1.id]);

    const c1Features = staleMap.get(c1.id);
    expect(c1Features).toEqual({
      days_since_last_visit: 29,
      visits_30d: 0,
      visits_90d: 0,
      no_show_rate_90d: 0,
      cancel_rate_90d: 0,
      reminders_sent_90d: 1,
      response_rate_90d: 0,
      consecutive_no_response: 0,
      tenure_days: 29,
    });
  });

  it("computes features for 600 customers in under 1 second", async () => {
    const customersData = Array.from({ length: 600 }, (_, i) => ({
      name: `Cust ${i}`,
      phone: `6280009${String(i).padStart(6, "0")}`,
      segment: "UMUM" as const,
      joinedAt: new Date("2026-06-01T00:00:00.000Z"),
    }));
    await prisma.customer.createMany({ data: customersData });
    const allCustomers = await prisma.customer.findMany({ select: { id: true } });

    const sched = await prisma.schedule.create({
      data: {
        className: "Mass Class",
        sessionType: "GROUP_CLASS",
        startsAt: new Date("2026-11-25T07:00:00+07:00"),
      },
    });
    await prisma.booking.createMany({
      data: allCustomers.map((c) => ({
        customerId: c.id,
        scheduleId: sched.id,
        attendance: "ATTENDED" as const,
      })),
    });

    const t0 = performance.now();
    const res = await computeFeatures(prisma, "all", new Date("2026-11-30T12:00:00+07:00"));
    const elapsedMs = performance.now() - t0;

    expect(res.size).toBe(600);
    expect(elapsedMs).toBeLessThan(1000);
  });
});
