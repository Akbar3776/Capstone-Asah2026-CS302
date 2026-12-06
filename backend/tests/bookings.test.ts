import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { createPrismaClient } from "../src/db/prisma.js";
import { signSession } from "../src/modules/auth/auth.service.js";
import { resetDb } from "./helpers/db.js";

const prisma = createPrismaClient();

interface ErrorBody {
  error: {
    code: string;
    message: string;
    details?: { fieldErrors?: Record<string, string[]> };
  };
}

interface ParticipantBody {
  bookingId: string;
  attendance: string;
  customer: {
    id: string;
    name: string;
    phone: string;
    segment: string;
  };
  priority: { label: string } | null;
  reminders: Array<{ id: string; type: string; status: string }>;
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

async function makeAuthCookie() {
  const env = makeEnv();
  const admin = await prisma.admin.create({
    data: {
      email: "admin@gymnasyum.local",
      passwordHash: "$2b$04$dummyhashvaluefortests000000000000000000000000000000",
      name: "Admin",
    },
  });
  return `session=${signSession(admin, env)}`;
}

describe("bookings & participants API", () => {
  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("adds participant in single transaction with SCHEDULED reminder + initial event and prevents duplicates/capacity overflow", async () => {
    const cookie = await makeAuthCookie();
    const app = createApp({ prisma, env: makeEnv() });

    const [c1, c2, sched] = await Promise.all([
      prisma.customer.create({
        data: {
          name: "Ani",
          phone: "628111111111",
          segment: "LANSIA",
          joinedAt: new Date("2026-09-01T00:00:00Z"),
        },
      }),
      prisma.customer.create({
        data: {
          name: "Budi",
          phone: "628222222222",
          segment: "UMUM",
          joinedAt: new Date("2026-09-01T00:00:00Z"),
        },
      }),
      prisma.schedule.create({
        data: {
          className: "Senam Pagi",
          sessionType: "GROUP_CLASS",
          startsAt: new Date(Date.now() + 86_400_000),
          capacity: 1,
        },
      }),
    ]);

    const add1 = await request(app)
      .post(`/api/schedules/${sched.id}/participants`)
      .set("Cookie", cookie)
      .send({ customerId: c1.id });
    expect(add1.status).toBe(201);

    const reminders = await prisma.reminder.findMany({
      where: { scheduleId: sched.id, customerId: c1.id },
      include: { events: true },
    });
    expect(reminders).toHaveLength(1);
    expect(reminders[0]?.status).toBe("SCHEDULED");
    expect(reminders[0]?.events).toHaveLength(1);
    expect(reminders[0]?.events[0]?.fromStatus).toBeNull();
    expect(reminders[0]?.events[0]?.toStatus).toBe("SCHEDULED");

    const dup = await request(app)
      .post(`/api/schedules/${sched.id}/participants`)
      .set("Cookie", cookie)
      .send({ customerId: c1.id });
    expect(dup.status).toBe(409);
    expect((dup.body as ErrorBody).error.code).toBe("ALREADY_PARTICIPANT");

    const full = await request(app)
      .post(`/api/schedules/${sched.id}/participants`)
      .set("Cookie", cookie)
      .send({ customerId: c2.id });
    expect(full.status).toBe(409);
    expect((full.body as ErrorBody).error.code).toBe("CAPACITY_FULL");

    const detail = await request(app).get(`/api/schedules/${sched.id}`).set("Cookie", cookie);
    expect(detail.status).toBe(200);
    const participants = (detail.body as { participants: ParticipantBody[] }).participants;
    expect(participants).toHaveLength(1);
    expect(participants[0]?.customer.name).toBe("Ani");
    expect(participants[0]?.reminders[0]?.status).toBe("SCHEDULED");

    const del = await request(app)
      .delete(`/api/schedules/${sched.id}/participants/${c1.id}`)
      .set("Cookie", cookie);
    expect(del.status).toBe(204);
    expect(await prisma.booking.count({ where: { scheduleId: sched.id } })).toBe(0);
    expect(await prisma.reminder.count({ where: { scheduleId: sched.id } })).toBe(0);
  });

  it("blocks adding participant to past schedule and validates attendance updates with historyChangedAt", async () => {
    const cookie = await makeAuthCookie();
    const app = createApp({ prisma, env: makeEnv() });

    const customer = await prisma.customer.create({
      data: {
        name: "Sari",
        phone: "628333333333",
        segment: "IBU",
        joinedAt: new Date("2026-09-01T00:00:00Z"),
        historyChangedAt: new Date("2026-01-01T00:00:00Z"),
      },
    });
    const futureSched = await prisma.schedule.create({
      data: {
        className: "Yoga",
        sessionType: "GROUP_CLASS",
        startsAt: new Date(Date.now() + 86_400_000),
      },
    });
    const pastSched = await prisma.schedule.create({
      data: {
        className: "Yoga Lampau",
        sessionType: "GROUP_CLASS",
        startsAt: new Date(Date.now() - 86_400_000),
      },
    });

    const addPast = await request(app)
      .post(`/api/schedules/${pastSched.id}/participants`)
      .set("Cookie", cookie)
      .send({ customerId: customer.id });
    expect(addPast.status).toBe(422);
    expect((addPast.body as ErrorBody).error.code).toBe("SCHEDULE_IN_PAST");

    const futureBooking = await prisma.booking.create({
      data: { scheduleId: futureSched.id, customerId: customer.id, attendance: "BOOKED" },
    });
    const badAttendFuture = await request(app)
      .patch(`/api/bookings/${futureBooking.id}`)
      .set("Cookie", cookie)
      .send({ attendance: "ATTENDED" });
    expect(badAttendFuture.status).toBe(422);

    const cancelFuture = await request(app)
      .patch(`/api/bookings/${futureBooking.id}`)
      .set("Cookie", cookie)
      .send({ attendance: "CANCELLED" });
    expect(cancelFuture.status).toBe(200);

    const pastBooking = await prisma.booking.create({
      data: { scheduleId: pastSched.id, customerId: customer.id, attendance: "BOOKED" },
    });
    const attendPast = await request(app)
      .patch(`/api/bookings/${pastBooking.id}`)
      .set("Cookie", cookie)
      .send({ attendance: "ATTENDED" });
    expect(attendPast.status).toBe(200);

    const refreshedCustomer = await prisma.customer.findUniqueOrThrow({
      where: { id: customer.id },
    });
    expect(refreshedCustomer.historyChangedAt.getTime()).toBeGreaterThan(
      new Date("2026-01-02T00:00:00Z").getTime(),
    );
  });
});
