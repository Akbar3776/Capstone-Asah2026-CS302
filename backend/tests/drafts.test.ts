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

interface DraftResponseBody {
  draft: {
    id: string;
    reminderId: string;
    content: string;
    source: string;
    isStale: boolean;
    updatedAt: string;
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

async function seedReminder() {
  const env = makeEnv();
  const [admin, customer, schedule] = await Promise.all([
    prisma.admin.create({
      data: {
        email: "admin@gymnasyum.local",
        passwordHash: "$2b$04$dummyhashvaluefortests000000000000000000000000000000",
        name: "Admin",
      },
    }),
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
  ]);
  const reminder = await prisma.reminder.create({
    data: {
      customerId: customer.id,
      scheduleId: schedule.id,
      type: "REMINDER",
      status: "SCHEDULED",
    },
  });
  return { reminder, cookie: `session=${signSession(admin, env)}`, app: createApp({ prisma, env }) };
}

describe("PUT /api/reminders/:id/draft", () => {
  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("saves draft, preserves existing draft on blank 422 DRAFT_EMPTY, clears stale flag, and locks after SENT", async () => {
    const { reminder, cookie, app } = await seedReminder();

    const saved = await request(app)
      .put(`/api/reminders/${reminder.id}/draft`)
      .set("Cookie", cookie)
      .send({ content: "  Halo Ibu Siti, kelas besok jam 07.00.  " });
    expect(saved.status).toBe(200);
    const savedBody = saved.body as DraftResponseBody;
    expect(savedBody.draft.content).toBe("Halo Ibu Siti, kelas besok jam 07.00.");
    expect(savedBody.draft.source).toBe("MANUAL");
    expect(savedBody.draft.isStale).toBe(false);

    const detail = await request(app).get(`/api/reminders/${reminder.id}`).set("Cookie", cookie);
    expect((detail.body as DraftResponseBody).draft.content).toBe(
      "Halo Ibu Siti, kelas besok jam 07.00.",
    );

    const blank = await request(app)
      .put(`/api/reminders/${reminder.id}/draft`)
      .set("Cookie", cookie)
      .send({ content: "   " });
    expect(blank.status).toBe(422);
    expect((blank.body as ErrorBody).error.code).toBe("DRAFT_EMPTY");

    const tooLong = await request(app)
      .put(`/api/reminders/${reminder.id}/draft`)
      .set("Cookie", cookie)
      .send({ content: "a".repeat(1001) });
    expect(tooLong.status).toBe(422);
    expect((tooLong.body as ErrorBody).error.code).toBe("VALIDATION_ERROR");

    await prisma.draft.update({ where: { reminderId: reminder.id }, data: { isStale: true } });
    const resaved = await request(app)
      .put(`/api/reminders/${reminder.id}/draft`)
      .set("Cookie", cookie)
      .send({ content: "Halo Ibu Siti, jadwal tetap besok.", source: "GEMINI" });
    expect(resaved.status).toBe(200);
    expect((resaved.body as DraftResponseBody).draft.isStale).toBe(false);
    expect((resaved.body as DraftResponseBody).draft.source).toBe("GEMINI");

    await request(app)
      .post(`/api/reminders/${reminder.id}/status`)
      .set("Cookie", cookie)
      .send({ to: "SENT" });

    const locked = await request(app)
      .put(`/api/reminders/${reminder.id}/draft`)
      .set("Cookie", cookie)
      .send({ content: "Ubah setelah terkirim" });
    expect(locked.status).toBe(409);
    expect((locked.body as ErrorBody).error.code).toBe("REMINDER_LOCKED");
  });
});
