import bcrypt from "bcryptjs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createPrismaClient } from "../src/db/prisma.js";
import { loadEnv } from "../src/config/env.js";
import { resetDb } from "./helpers/db.js";
import { runSeed } from "../prisma/seed.js";

const prisma = createPrismaClient();

function testSeedEnv(overrides: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return {
    DATABASE_URL: process.env.DATABASE_URL,
    NODE_ENV: "test",
    ADMIN_EMAIL: "admin@gymnasyum.local",
    ADMIN_PASSWORD: "admin-password-123",
    SEED_DATA_DIR: "tests/fixtures/mini-dataset",
    SEED_ANCHOR_DATE: "2026-12-06",
    SEED_ALLOW_RESET: "false",
    ...overrides,
  };
}

describe("prisma seed", () => {
  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("seeds admin + mini-dataset with exact CSV IDs, shifted dates, events, and idempotency", async () => {
    const env = testSeedEnv();
    await runSeed(env);
    await runSeed(env);

    expect(await prisma.admin.count()).toBe(1);
    expect(await prisma.customer.count()).toBe(5);
    expect(await prisma.schedule.count()).toBe(5);
    expect(await prisma.booking.count()).toBe(7);
    expect(await prisma.reminder.count()).toBe(4);
    expect(await prisma.reminderStatusEvent.count()).toBe(9);

    const admin = await prisma.admin.findUniqueOrThrow({
      where: { email: "admin@gymnasyum.local" },
    });
    expect(await bcrypt.compare("admin-password-123", admin.passwordHash)).toBe(true);

    const customer = await prisma.customer.findUniqueOrThrow({
      where: { id: "10000000-0000-4000-8000-000000000001" },
    });
    // dataset_end_date = 2026-11-30, anchor = 2026-12-06 => shift = +6 days
    // 2026-06-01 + 6 days = 2026-06-07
    expect(customer.joinedAt.toISOString().slice(0, 10)).toBe("2026-06-07");

    const schedule = await prisma.schedule.findUniqueOrThrow({
      where: { id: "20000000-0000-4000-8000-000000000001" },
    });
    // 2026-11-10T07:00:00+07:00 -> 2026-11-10T00:00:00.000Z + 6 days -> 2026-11-16T00:00:00.000Z
    expect(schedule.startsAt.toISOString()).toBe("2026-11-16T00:00:00.000Z");

    const respondedEvents = await prisma.reminderStatusEvent.findMany({
      where: { reminderId: "40000000-0000-4000-8000-000000000001" },
      orderBy: { changedAt: "asc" },
    });
    expect(respondedEvents.map((e) => [e.fromStatus, e.toStatus])).toEqual([
      [null, "SCHEDULED"],
      ["SCHEDULED", "SENT"],
      ["SENT", "RESPONDED"],
    ]);
  });

  it("refuses TRUNCATE on non-local host or production unless SEED_ALLOW_RESET=true", async () => {
    await expect(
      runSeed(
        testSeedEnv({
          DATABASE_URL: "postgresql://postgres:postgres@remote.db.example.com:5432/gymnasyum",
          SEED_ALLOW_RESET: "false",
        }),
      ),
    ).rejects.toThrow(/SEED_ALLOW_RESET/);

    await expect(
      runSeed(
        testSeedEnv({
          NODE_ENV: "production",
          SEED_ALLOW_RESET: "false",
        }),
      ),
    ).rejects.toThrow(/SEED_ALLOW_RESET/);
  });

  it("keeps runtime server loadEnv working without ADMIN_* variables", () => {
    const runtimeEnv = loadEnv({
      DATABASE_URL: "postgresql://postgres:postgres@localhost:5433/gymnasyum",
      JWT_SECRET: "a".repeat(32),
      AI_SERVICE_URL: "http://localhost:8001",
      AI_SERVICE_API_KEY: "dev-key",
    });
    expect(runtimeEnv.PORT).toBe(3000);
  });
});
