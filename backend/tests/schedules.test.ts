import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { createPrismaClient } from "../src/db/prisma.js";
import { signSession } from "../src/modules/auth/auth.service.js";
import { resetDb } from "./helpers/db.js";

const prisma = createPrismaClient();

interface ScheduleDto {
  id: string;
  className: string;
  sessionType: string;
  date: string;
  time: string;
  startsAt: string;
  durationMinutes: number;
  coachName: string | null;
  location: string | null;
  capacity: number | null;
  participantCount?: number;
}

interface ErrorBody {
  error: {
    code: string;
    message: string;
    details?: {
      fieldErrors?: Record<string, string[]>;
    };
  };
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

function futureWibDate(daysAhead = 2): string {
  const target = new Date(Date.now() + daysAhead * 86_400_000 + 7 * 3_600_000);
  return target.toISOString().slice(0, 10);
}

describe("schedules API & time helpers", () => {
  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("converts WIB date and time accurately and rejects empty time or past schedule", async () => {
    const cookie = await makeAuthCookie();
    const app = createApp({ prisma, env: makeEnv() });

    const { toInstant, toWibParts } = await import("../src/lib/time.js");
    const sampleInstant = toInstant("2026-12-08", "07:00");
    expect(sampleInstant.toISOString()).toBe("2026-12-08T00:00:00.000Z");
    expect(toWibParts(sampleInstant)).toEqual({ date: "2026-12-08", time: "07:00" });

    const dateStr = futureWibDate(2);
    const created = await request(app)
      .post("/api/schedules")
      .set("Cookie", cookie)
      .send({
        className: "Senam Pagi",
        sessionType: "GROUP_CLASS",
        date: dateStr,
        time: "07:00",
        durationMinutes: 60,
        coachName: "Coach Sari",
        location: "Studio A",
        capacity: 15,
      });

    expect(created.status).toBe(201);
    const sched = (created.body as { schedule: ScheduleDto }).schedule;
    expect(sched.date).toBe(dateStr);
    expect(sched.time).toBe("07:00");
    expect(sched.startsAt).toBe(new Date(`${dateStr}T07:00:00.000+07:00`).toISOString());

    const emptyTime = await request(app)
      .post("/api/schedules")
      .set("Cookie", cookie)
      .send({
        className: "Yoga",
        sessionType: "GROUP_CLASS",
        date: dateStr,
        time: "",
      });
    expect(emptyTime.status).toBe(422);
    expect((emptyTime.body as ErrorBody).error.details?.fieldErrors?.time).toBeDefined();

    const pastRes = await request(app)
      .post("/api/schedules")
      .set("Cookie", cookie)
      .send({
        className: "Yoga Kemarin",
        sessionType: "GROUP_CLASS",
        date: "2020-01-01",
        time: "07:00",
      });
    expect(pastRes.status).toBe(422);
    expect((pastRes.body as ErrorBody).error.code).toBe("SCHEDULE_IN_PAST");
  });

  it("lists only upcoming schedules sorted ascending by startsAt unless from is passed", async () => {
    const cookie = await makeAuthCookie();
    const app = createApp({ prisma, env: makeEnv() });

    const now = Date.now();
    await prisma.schedule.createMany({
      data: [
        {
          className: "Lampau",
          sessionType: "GROUP_CLASS",
          startsAt: new Date(now - 3_600_000),
        },
        {
          className: "Nanti Dua Hari",
          sessionType: "GROUP_CLASS",
          startsAt: new Date(now + 2 * 86_400_000),
        },
        {
          className: "Besok",
          sessionType: "PRIVATE",
          startsAt: new Date(now + 86_400_000),
        },
      ],
    });

    const listRes = await request(app).get("/api/schedules").set("Cookie", cookie);
    expect(listRes.status).toBe(200);
    const names = (listRes.body as { data: ScheduleDto[] }).data.map((s) => s.className);
    expect(names).toEqual(["Besok", "Nanti Dua Hari"]);
  });

  it("enforces SCHEDULE_IN_PAST on PATCH, SCHEDULE_LOCKED with attendance, and updates customer historyChangedAt on DELETE", async () => {
    const cookie = await makeAuthCookie();
    const app = createApp({ prisma, env: makeEnv() });

    const futureDate = futureWibDate(3);
    const created = await request(app)
      .post("/api/schedules")
      .set("Cookie", cookie)
      .send({
        className: "Pilates",
        sessionType: "GROUP_CLASS",
        date: futureDate,
        time: "09:00",
      });
    const futureId = (created.body as { schedule: ScheduleDto }).schedule.id;

    const patchPast = await request(app)
      .patch(`/api/schedules/${futureId}`)
      .set("Cookie", cookie)
      .send({ date: "2020-01-01" });
    expect(patchPast.status).toBe(422);
    expect((patchPast.body as ErrorBody).error.code).toBe("SCHEDULE_IN_PAST");

    const customer = await prisma.customer.create({
      data: {
        name: "Peserta",
        phone: "628123450000",
        segment: "UMUM",
        joinedAt: new Date("2026-01-01T00:00:00Z"),
        historyChangedAt: new Date("2026-01-01T00:00:00Z"),
      },
    });
    await prisma.booking.create({
      data: { scheduleId: futureId, customerId: customer.id, attendance: "BOOKED" },
    });

    const delFuture = await request(app).delete(`/api/schedules/${futureId}`).set("Cookie", cookie);
    expect(delFuture.status).toBe(204);
    const updatedCustomer = await prisma.customer.findUniqueOrThrow({ where: { id: customer.id } });
    expect(updatedCustomer.historyChangedAt.getTime()).toBeGreaterThan(
      new Date("2026-01-02T00:00:00Z").getTime(),
    );

    const lockedSchedule = await prisma.schedule.create({
      data: {
        className: "Sudah Mulai",
        sessionType: "GROUP_CLASS",
        startsAt: new Date(Date.now() - 3_600_000),
      },
    });
    await prisma.booking.create({
      data: { scheduleId: lockedSchedule.id, customerId: customer.id, attendance: "ATTENDED" },
    });

    const patchLocked = await request(app)
      .patch(`/api/schedules/${lockedSchedule.id}`)
      .set("Cookie", cookie)
      .send({ date: futureDate, time: "10:00" });
    expect(patchLocked.status).toBe(409);
    expect((patchLocked.body as ErrorBody).error.code).toBe("SCHEDULE_LOCKED");

    const deleteLocked = await request(app)
      .delete(`/api/schedules/${lockedSchedule.id}`)
      .set("Cookie", cookie);
    expect(deleteLocked.status).toBe(409);
    expect((deleteLocked.body as ErrorBody).error.code).toBe("SCHEDULE_LOCKED");
  });
});
