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

interface StatusResponseBody {
  reminder: {
    id: string;
    status: string;
    sentAt: string | null;
    closedAt: string | null;
  };
  events: Array<{
    fromStatus: string | null;
    toStatus: string;
    changedAt: string;
    changedByAdmin: { id: string; name: string } | null;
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

async function seedContext() {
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
        historyChangedAt: new Date("2026-01-01T00:00:00Z"),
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
  const cookie = `session=${signSession(admin, env)}`;
  return { admin, customer, schedule, cookie, app: createApp({ prisma, env }) };
}

describe("POST /api/reminders/:id/status", () => {
  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("transitions SCHEDULED -> SENT -> RESPONDED and SENT -> NO_RESPONSE, updating timestamps, events, and historyChangedAt", async () => {
    const { app, cookie, customer, schedule } = await seedContext();

    const r1 = await request(app)
      .post("/api/reminders")
      .set("Cookie", cookie)
      .send({ customerId: customer.id, scheduleId: schedule.id, type: "REMINDER" });
    const id1 = (r1.body as { reminder: { id: string } }).reminder.id;

    await prisma.draft.create({
      data: { reminderId: id1, content: "Halo Ibu Siti, jangan lupa kelas besok.", source: "MANUAL", isStale: false },
    });

    const sentRes = await request(app)
      .post(`/api/reminders/${id1}/status`)
      .set("Cookie", cookie)
      .send({ to: "SENT" });
    expect(sentRes.status).toBe(200);
    const sentBody = sentRes.body as StatusResponseBody;
    expect(sentBody.reminder.status).toBe("SENT");
    expect(sentBody.reminder.sentAt).not.toBeNull();
    expect(sentBody.events).toHaveLength(2);

    const respondedRes = await request(app)
      .post(`/api/reminders/${id1}/status`)
      .set("Cookie", cookie)
      .send({ to: "RESPONDED" });
    expect(respondedRes.status).toBe(200);
    const respBody = respondedRes.body as StatusResponseBody;
    expect(respBody.reminder.status).toBe("RESPONDED");
    expect(respBody.reminder.closedAt).not.toBeNull();
    expect(respBody.events).toHaveLength(3);

    const updatedCustomer = await prisma.customer.findUniqueOrThrow({ where: { id: customer.id } });
    expect(updatedCustomer.historyChangedAt.getTime()).toBeGreaterThan(
      new Date("2026-01-02T00:00:00Z").getTime(),
    );

    const r2 = await request(app)
      .post("/api/reminders")
      .set("Cookie", cookie)
      .send({ customerId: customer.id, scheduleId: schedule.id, type: "FOLLOW_UP" });
    const id2 = (r2.body as { reminder: { id: string } }).reminder.id;
    await prisma.draft.create({
      data: { reminderId: id2, content: "Halo Ibu Siti, apakah berkenan ikut?", source: "MANUAL", isStale: false },
    });
    await request(app).post(`/api/reminders/${id2}/status`).set("Cookie", cookie).send({ to: "SENT" });

    const noResp = await request(app)
      .post(`/api/reminders/${id2}/status`)
      .set("Cookie", cookie)
      .send({ to: "NO_RESPONSE" });
    expect(noResp.status).toBe(200);
    expect((noResp.body as StatusResponseBody).reminder.status).toBe("NO_RESPONSE");
    expect((noResp.body as StatusResponseBody).reminder.closedAt).not.toBeNull();
  });

  it("rejects SENT without valid non-stale draft (422 DRAFT_REQUIRED) and invalid transitions (422 INVALID_TRANSITION)", async () => {
    const { app, cookie, customer, schedule } = await seedContext();

    const r = await request(app)
      .post("/api/reminders")
      .set("Cookie", cookie)
      .send({ customerId: customer.id, scheduleId: schedule.id, type: "REMINDER" });
    const id = (r.body as { reminder: { id: string } }).reminder.id;

    const noDraft = await request(app)
      .post(`/api/reminders/${id}/status`)
      .set("Cookie", cookie)
      .send({ to: "SENT" });
    expect(noDraft.status).toBe(422);
    expect((noDraft.body as ErrorBody).error.code).toBe("DRAFT_REQUIRED");

    await prisma.draft.create({
      data: { reminderId: id, content: "Halo", source: "MANUAL", isStale: true },
    });
    const staleDraft = await request(app)
      .post(`/api/reminders/${id}/status`)
      .set("Cookie", cookie)
      .send({ to: "SENT" });
    expect(staleDraft.status).toBe(422);
    expect((staleDraft.body as ErrorBody).error.code).toBe("DRAFT_REQUIRED");

    const invalidJump = await request(app)
      .post(`/api/reminders/${id}/status`)
      .set("Cookie", cookie)
      .send({ to: "RESPONDED" });
    expect(invalidJump.status).toBe(422);
    expect((invalidJump.body as ErrorBody).error.code).toBe("INVALID_TRANSITION");
  });

  it("handles parallel SENT transitions atomically with one 200 and one 409 STATUS_CONFLICT", async () => {
    const { app, cookie, customer, schedule } = await seedContext();

    const r = await request(app)
      .post("/api/reminders")
      .set("Cookie", cookie)
      .send({ customerId: customer.id, scheduleId: schedule.id, type: "REMINDER" });
    const id = (r.body as { reminder: { id: string } }).reminder.id;
    await prisma.draft.create({
      data: { reminderId: id, content: "Halo Ibu Siti, siap hadir?", source: "MANUAL", isStale: false },
    });

    const [resA, resB] = await Promise.all([
      request(app).post(`/api/reminders/${id}/status`).set("Cookie", cookie).send({ to: "SENT" }),
      request(app).post(`/api/reminders/${id}/status`).set("Cookie", cookie).send({ to: "SENT" }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);
    const conflictRes = resA.status === 409 ? resA : resB;
    expect((conflictRes.body as ErrorBody).error.code).toBe("STATUS_CONFLICT");
  });
});
