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
  };
}

interface ReminderListBody {
  data: Array<{
    id: string;
    type: string;
    status: string;
    customer: { id: string; name: string };
    schedule: { id: string; className: string; date: string; time: string };
    hasDraft: boolean;
    draftIsStale: boolean;
    sentAt: string | null;
    closedAt: string | null;
  }>;
  pagination: { page: number; pageSize: number; totalItems: number; totalPages: number };
}

interface ReminderDetailBody {
  reminder: { id: string; type: string; status: string };
  customer: { id: string; name: string };
  schedule: { id: string; className: string; date: string; time: string };
  draft: { id: string; content: string; isStale: boolean } | null;
  events: Array<{ id: string; fromStatus: string | null; toStatus: string; changedAt: string }>;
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

describe("reminders CRUD API", () => {
  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("creates SCHEDULED reminder with initial event, filters list, and returns detail with ordered events & draft", async () => {
    const cookie = await makeAuthCookie();
    const app = createApp({ prisma, env: makeEnv() });

    const [customer, sched1, sched2, pastSched] = await Promise.all([
      prisma.customer.create({
        data: {
          name: "Siti Aminah",
          phone: "628111111111",
          segment: "LANSIA",
          joinedAt: new Date("2026-09-01T00:00:00Z"),
        },
      }),
      prisma.schedule.create({
        data: {
          className: "Senam Pagi",
          sessionType: "GROUP_CLASS",
          startsAt: new Date(Date.now() + 86_400_000),
        },
      }),
      prisma.schedule.create({
        data: {
          className: "Yoga Sore",
          sessionType: "GROUP_CLASS",
          startsAt: new Date(Date.now() + 2 * 86_400_000),
        },
      }),
      prisma.schedule.create({
        data: {
          className: "Sesi Lampau",
          sessionType: "GROUP_CLASS",
          startsAt: new Date(Date.now() - 86_400_000),
        },
      }),
    ]);

    const pastCreate = await request(app)
      .post("/api/reminders")
      .set("Cookie", cookie)
      .send({ customerId: customer.id, scheduleId: pastSched.id, type: "REMINDER" });
    expect(pastCreate.status).toBe(422);
    expect((pastCreate.body as ErrorBody).error.code).toBe("SCHEDULE_IN_PAST");

    const created = await request(app)
      .post("/api/reminders")
      .set("Cookie", cookie)
      .send({ customerId: customer.id, scheduleId: sched1.id, type: "FOLLOW_UP" });
    expect(created.status).toBe(201);
    const reminderId = (created.body as { reminder: { id: string } }).reminder.id;

    await prisma.draft.create({
      data: { reminderId, content: "Halo Ibu Siti", source: "MANUAL", isStale: false },
    });

    const listRes = await request(app)
      .get(`/api/reminders?status=SCHEDULED&scheduleId=${sched1.id}`)
      .set("Cookie", cookie);
    expect(listRes.status).toBe(200);
    const listBody = listRes.body as ReminderListBody;
    expect(listBody.data).toHaveLength(1);
    expect(listBody.data[0]?.hasDraft).toBe(true);
    expect(listBody.data[0]?.draftIsStale).toBe(false);

    const patched = await request(app)
      .patch(`/api/reminders/${reminderId}`)
      .set("Cookie", cookie)
      .send({ scheduleId: sched2.id, type: "REMINDER" });
    expect(patched.status).toBe(200);

    const detailRes = await request(app).get(`/api/reminders/${reminderId}`).set("Cookie", cookie);
    expect(detailRes.status).toBe(200);
    const detail = detailRes.body as ReminderDetailBody;
    expect(detail.reminder.type).toBe("REMINDER");
    expect(detail.schedule.id).toBe(sched2.id);
    expect(detail.draft?.isStale).toBe(true);
    expect(detail.events).toHaveLength(1);
    expect(detail.events[0]?.toStatus).toBe("SCHEDULED");
  });

  it("allows deleting SCHEDULED reminder but locks PATCH and DELETE with 409 REMINDER_LOCKED when SENT", async () => {
    const cookie = await makeAuthCookie();
    const app = createApp({ prisma, env: makeEnv() });

    const [customer, sched] = await Promise.all([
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
          className: "Pilates",
          sessionType: "PRIVATE",
          startsAt: new Date(Date.now() + 86_400_000),
        },
      }),
    ]);

    const rScheduled = await prisma.reminder.create({
      data: { customerId: customer.id, scheduleId: sched.id, type: "REMINDER", status: "SCHEDULED" },
    });
    const rSent = await prisma.reminder.create({
      data: {
        customerId: customer.id,
        scheduleId: sched.id,
        type: "REMINDER",
        status: "SENT",
        sentAt: new Date(),
      },
    });

    const patchSent = await request(app)
      .patch(`/api/reminders/${rSent.id}`)
      .set("Cookie", cookie)
      .send({ type: "FOLLOW_UP" });
    expect(patchSent.status).toBe(409);
    expect((patchSent.body as ErrorBody).error.code).toBe("REMINDER_LOCKED");

    const delSent = await request(app).delete(`/api/reminders/${rSent.id}`).set("Cookie", cookie);
    expect(delSent.status).toBe(409);
    expect((delSent.body as ErrorBody).error.code).toBe("REMINDER_LOCKED");

    const delScheduled = await request(app)
      .delete(`/api/reminders/${rScheduled.id}`)
      .set("Cookie", cookie);
    expect(delScheduled.status).toBe(204);

    const getDeleted = await request(app)
      .get(`/api/reminders/${rScheduled.id}`)
      .set("Cookie", cookie);
    expect(getDeleted.status).toBe(404);
  });
});
