import { PrismaPg } from "@prisma/adapter-pg";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "../generated/prisma/client.js";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { signSession } from "../src/modules/auth/auth.service.js";
import { resetDb } from "./helpers/db.js";

const trackedPrisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
  log: [{ emit: "event", level: "query" }],
});

interface CustomerDetailBody {
  customer: {
    id: string;
    name: string;
    phone: string;
    segment: string;
    remainingSessions: number;
    joinedAt: string;
  };
  priority: {
    label: string;
    probabilities: { LOW: number; MEDIUM: number; HIGH: number };
    predictedAt: string;
    isStale: boolean;
    features: Record<string, number> | null;
    topFactors: unknown;
  } | null;
  upcomingSchedules: Array<{
    bookingId: string;
    attendance: string;
    schedule: { id: string; className: string; date: string; time: string; startsAt: string };
  }>;
  bookings: Array<{
    bookingId: string;
    attendance: string;
    className: string;
    date: string;
    time: string;
    startsAt: string;
  }>;
  reminders: Array<{
    id: string;
    type: string;
    status: string;
    hasDraft: boolean;
    draftIsStale: boolean;
    schedule: { id: string; className: string; date: string; time: string };
    events: Array<{
      id: string;
      fromStatus: string | null;
      toStatus: string;
      changedAt: string;
      changedByAdmin: { id: string; name: string } | null;
    }>;
  }>;
}

function makeEnv() {
  return loadEnv({
    NODE_ENV: "test",
    DATABASE_URL: process.env.DATABASE_URL,
    JWT_SECRET: process.env.JWT_SECRET,
    AI_SERVICE_URL: process.env.AI_SERVICE_URL,
    AI_SERVICE_API_KEY: process.env.AI_SERVICE_API_KEY,
    TRUST_PROXY_HOPS: "0",
  });
}

describe("GET /api/customers/:id extended detail", () => {
  let queryCount = 0;

  trackedPrisma.$on("query", () => {
    queryCount += 1;
  });

  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await trackedPrisma.$disconnect();
  });

  it("returns 5 sections capped at 50 items newest-first in at most 5 SQL queries, and 404 when missing", async () => {
    const env = makeEnv();
    const app = createApp({ prisma: trackedPrisma, env });

    const [admin, customer] = await Promise.all([
      trackedPrisma.admin.create({
        data: {
          email: "admin@gymnasyum.local",
          passwordHash: "$2b$04$dummyhashvaluefortests000000000000000000000000000000",
          name: "Admin Sari",
        },
      }),
      trackedPrisma.customer.create({
        data: {
          name: "Siti Aminah",
          phone: "628111111111",
          segment: "LANSIA",
          remainingSessions: 4,
          joinedAt: new Date("2026-06-01T00:00:00Z"),
        },
      }),
    ]);

    const now = Date.now();
    await trackedPrisma.priorityPrediction.create({
      data: {
        customerId: customer.id,
        label: "HIGH",
        labelRank: 3,
        probLow: 0.05,
        probMedium: 0.15,
        probHigh: 0.8,
        modelVersion: "rf-v1",
        features: { days_since_last_visit: 45, visits_30d: 0 },
        predictedAt: new Date(now),
      },
    });

    const schedules = await Promise.all(
      Array.from({ length: 55 }, (_, i) => {
        const offsetHours = i === 0 ? 48 : -((i + 1) * 24);
        return trackedPrisma.schedule.create({
          data: {
            className: `Kelas ${i}`,
            sessionType: "GROUP_CLASS",
            startsAt: new Date(now + offsetHours * 3_600_000),
          },
        });
      }),
    );

    await trackedPrisma.booking.createMany({
      data: schedules.map((s) => ({
        scheduleId: s.id,
        customerId: customer.id,
        attendance: "BOOKED",
      })),
    });

    for (let i = 0; i < 52; i += 1) {
      const rem = await trackedPrisma.reminder.create({
        data: {
          customerId: customer.id,
          scheduleId: schedules[i]!.id,
          type: "REMINDER",
          status: "SCHEDULED",
          createdAt: new Date(now + i * 1000),
        },
      });
      await trackedPrisma.reminderStatusEvent.create({
        data: {
          reminderId: rem.id,
          fromStatus: null,
          toStatus: "SCHEDULED",
          changedByAdminId: admin.id,
        },
      });
    }

    const cookie = `session=${signSession(admin, env)}`;
    queryCount = 0;
    const res = await request(app).get(`/api/customers/${customer.id}`).set("Cookie", cookie);
    const executedQueries = queryCount;

    expect(res.status).toBe(200);
    expect(executedQueries).toBeLessThanOrEqual(5);

    const body = res.body as CustomerDetailBody;
    expect(body.customer.name).toBe("Siti Aminah");
    expect(body.priority?.label).toBe("HIGH");
    expect(body.priority?.features?.days_since_last_visit).toBe(45);
    expect(body.upcomingSchedules).toHaveLength(1);
    expect(body.upcomingSchedules[0]?.schedule.className).toBe("Kelas 0");
    expect(body.bookings).toHaveLength(50);
    expect(body.reminders).toHaveLength(50);
    expect(body.reminders[0]?.events[0]?.changedByAdmin?.name).toBe("Admin Sari");

    const notFound = await request(app)
      .get("/api/customers/00000000-0000-4000-8000-000000000999")
      .set("Cookie", cookie);
    expect(notFound.status).toBe(404);
  });
});
