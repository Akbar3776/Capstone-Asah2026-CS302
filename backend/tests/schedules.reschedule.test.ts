import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { createPrismaClient } from "../src/db/prisma.js";
import { signSession } from "../src/modules/auth/auth.service.js";
import { resetDb } from "./helpers/db.js";

const prisma = createPrismaClient();

interface ErrorBody {
  error: { code: string; message: string };
}

interface ReminderListBody {
  data: Array<{
    id: string;
    status: string;
    schedule: { date: string; time: string };
    draftIsStale: boolean;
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

function futureWibDate(daysAhead: number): string {
  return new Date(Date.now() + daysAhead * 86_400_000 + 7 * 3_600_000).toISOString().slice(0, 10);
}

describe("schedule reschedule & stale drafts", () => {
  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("marks SCHEDULED drafts stale on startsAt change, leaves SENT drafts untouched, ignores location-only edits, and blocks SENT until re-saved", async () => {
    const env = makeEnv();
    const [admin, c1, c2] = await Promise.all([
      prisma.admin.create({
        data: {
          email: "admin@gymnasyum.local",
          passwordHash: "$2b$04$dummyhashvaluefortests000000000000000000000000000000",
          name: "Admin",
        },
      }),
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
    ]);

    const cookie = `session=${signSession(admin, env)}`;
    const app = createApp({ prisma, env });

    const d1 = futureWibDate(2);
    const d2 = futureWibDate(3);

    const created = await request(app)
      .post("/api/schedules")
      .set("Cookie", cookie)
      .send({
        className: "Senam Pagi",
        sessionType: "GROUP_CLASS",
        date: d1,
        time: "07:00",
        location: "Studio A",
      });
    const scheduleId = (created.body as { schedule: { id: string } }).schedule.id;

    const rScheduled = await prisma.reminder.create({
      data: {
        customerId: c1.id,
        scheduleId,
        type: "REMINDER",
        status: "SCHEDULED",
        draft: {
          create: { content: "Halo Ani, sesi jam 07.00.", source: "MANUAL", isStale: false },
        },
      },
    });
    const rSent = await prisma.reminder.create({
      data: {
        customerId: c2.id,
        scheduleId,
        type: "REMINDER",
        status: "SENT",
        sentAt: new Date(),
        draft: {
          create: { content: "Halo Budi, sesi jam 07.00.", source: "MANUAL", isStale: false },
        },
      },
    });

    const metaPatch = await request(app)
      .patch(`/api/schedules/${scheduleId}`)
      .set("Cookie", cookie)
      .send({ location: "Studio B" });
    expect(metaPatch.status).toBe(200);
    const afterMetaDraft = await prisma.draft.findUniqueOrThrow({
      where: { reminderId: rScheduled.id },
    });
    expect(afterMetaDraft.isStale).toBe(false);

    const timePatch = await request(app)
      .patch(`/api/schedules/${scheduleId}`)
      .set("Cookie", cookie)
      .send({ date: d2, time: "09:30" });
    expect(timePatch.status).toBe(200);

    const remindersRes = await request(app)
      .get(`/api/reminders?scheduleId=${scheduleId}`)
      .set("Cookie", cookie);
    const items = (remindersRes.body as ReminderListBody).data;
    const schedItem = items.find((r) => r.id === rScheduled.id);
    const sentItem = items.find((r) => r.id === rSent.id);
    expect(schedItem?.schedule).toMatchObject({ date: d2, time: "09:30" });
    expect(schedItem?.draftIsStale).toBe(true);
    expect(sentItem?.draftIsStale).toBe(false);

    const blockedSend = await request(app)
      .post(`/api/reminders/${rScheduled.id}/status`)
      .set("Cookie", cookie)
      .send({ to: "SENT" });
    expect(blockedSend.status).toBe(422);
    expect((blockedSend.body as ErrorBody).error.code).toBe("DRAFT_REQUIRED");

    const resave = await request(app)
      .put(`/api/reminders/${rScheduled.id}/draft`)
      .set("Cookie", cookie)
      .send({ content: "Halo Ani, sesi digeser ke jam 09.30." });
    expect(resave.status).toBe(200);

    const allowedSend = await request(app)
      .post(`/api/reminders/${rScheduled.id}/status`)
      .set("Cookie", cookie)
      .send({ to: "SENT" });
    expect(allowedSend.status).toBe(200);
  });
});
