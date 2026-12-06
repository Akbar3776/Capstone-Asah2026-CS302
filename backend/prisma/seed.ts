import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaPg } from "@prisma/adapter-pg";
import bcrypt from "bcryptjs";
import { parse as parseCsv } from "csv-parse/sync";
import "dotenv/config";
import { z } from "zod";
import {
  AttendanceStatus,
  PrismaClient,
  ReminderStatus,
  ReminderType,
  Segment,
  SessionType,
} from "../generated/prisma/client.js";

const BACKEND_DIR = path.resolve(import.meta.dirname, "..");
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "db"]);
const MS_PER_DAY = 86_400_000;
const CHUNK_SIZE = 1000;

function todayWibDate(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
}

const seedEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z
    .string()
    .min(1)
    .refine((v) => v.startsWith("postgres://") || v.startsWith("postgresql://")),
  ADMIN_EMAIL: z.email().transform((v) => v.trim().toLowerCase()),
  ADMIN_PASSWORD: z.string().min(10),
  SEED_DATA_DIR: z.string().min(1).default("../data/synthetic"),
  SEED_ANCHOR_DATE: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .default(todayWibDate),
  SEED_ALLOW_RESET: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
});

interface MetaJson {
  dataset_end_date: string;
}

interface CustomerRow {
  customer_id: string;
  name: string;
  phone: string;
  segment: Segment;
  remaining_sessions: string;
  joined_at: string;
}

interface ScheduleRow {
  schedule_id: string;
  class_name: string;
  session_type: SessionType;
  starts_at: string;
  duration_minutes: string;
  coach_name: string;
  location: string;
  capacity: string;
}

interface BookingRow {
  booking_id: string;
  schedule_id: string;
  customer_id: string;
  attendance: AttendanceStatus;
}

interface ReminderRow {
  reminder_id: string;
  customer_id: string;
  schedule_id: string;
  type: ReminderType;
  status: ReminderStatus;
  created_at: string;
  sent_at: string;
  closed_at: string;
}

function readCsvFile<T>(filePath: string): T[] {
  const raw = readFileSync(filePath, "utf-8");
  return parseCsv<T>(raw, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
  });
}

function shiftDateOnly(yyyyMmDd: string, shiftDays: number): Date {
  const baseMs = Date.parse(`${yyyyMmDd}T00:00:00.000Z`);
  return new Date(baseMs + shiftDays * MS_PER_DAY);
}

function shiftInstant(isoString: string, shiftDays: number): Date {
  const baseMs = Date.parse(isoString);
  return new Date(baseMs + shiftDays * MS_PER_DAY);
}

async function insertInChunks<T>(
  rows: readonly T[],
  insertFn: (chunk: T[]) => Promise<unknown>,
): Promise<void> {
  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    await insertFn(rows.slice(i, i + CHUNK_SIZE));
  }
}

export function assertSeedResetAllowed(
  databaseUrl: string,
  nodeEnv: string,
  allowReset: boolean,
): void {
  const parsed = new URL(databaseUrl);
  const isLocalHost = LOCAL_HOSTS.has(parsed.hostname);
  if ((!isLocalHost || nodeEnv === "production") && !allowReset) {
    throw new Error(
      `Menolak TRUNCATE pada host "${parsed.hostname}" (NODE_ENV=${nodeEnv}) tanpa SEED_ALLOW_RESET=true.`,
    );
  }
}

export async function runSeed(
  envSource: Record<string, string | undefined> = process.env,
): Promise<void> {
  const parsed = seedEnvSchema.safeParse(envSource);
  if (!parsed.success) {
    const keys = Array.from(
      new Set(parsed.error.issues.map((issue) => String(issue.path[0] ?? "ENV"))),
    );
    throw new Error(`Konfigurasi seed tidak valid: ${keys.join(", ")}`);
  }
  const env = parsed.data;
  assertSeedResetAllowed(env.DATABASE_URL, env.NODE_ENV, env.SEED_ALLOW_RESET);

  const dataDir = path.isAbsolute(env.SEED_DATA_DIR)
    ? env.SEED_DATA_DIR
    : path.resolve(BACKEND_DIR, env.SEED_DATA_DIR);

  const meta = JSON.parse(
    readFileSync(path.join(dataDir, "meta.json"), "utf-8"),
  ) as MetaJson;
  const shiftDays = Math.round(
    (Date.parse(`${env.SEED_ANCHOR_DATE}T00:00:00.000Z`) -
      Date.parse(`${meta.dataset_end_date}T00:00:00.000Z`)) /
      MS_PER_DAY,
  );

  const customerRows = readCsvFile<CustomerRow>(path.join(dataDir, "customers.csv"));
  const scheduleRows = readCsvFile<ScheduleRow>(path.join(dataDir, "schedules.csv"));
  const bookingRows = readCsvFile<BookingRow>(path.join(dataDir, "bookings.csv"));
  const reminderRows = readCsvFile<ReminderRow>(path.join(dataDir, "reminders.csv"));

  const passwordHash = await bcrypt.hash(env.ADMIN_PASSWORD, 12);
  const historyNow = new Date();

  const customersData = customerRows.map((row) => ({
    id: row.customer_id,
    name: row.name,
    phone: row.phone,
    segment: row.segment,
    remainingSessions: Number.parseInt(row.remaining_sessions, 10),
    joinedAt: shiftDateOnly(row.joined_at, shiftDays),
    historyChangedAt: historyNow,
  }));

  const schedulesData = scheduleRows.map((row) => ({
    id: row.schedule_id,
    className: row.class_name,
    sessionType: row.session_type,
    startsAt: shiftInstant(row.starts_at, shiftDays),
    durationMinutes: Number.parseInt(row.duration_minutes, 10),
    coachName: row.coach_name ? row.coach_name : null,
    location: row.location ? row.location : null,
    capacity: row.capacity ? Number.parseInt(row.capacity, 10) : null,
  }));

  const bookingsData = bookingRows.map((row) => ({
    id: row.booking_id,
    scheduleId: row.schedule_id,
    customerId: row.customer_id,
    attendance: row.attendance,
  }));

  const remindersData = reminderRows.map((row) => ({
    id: row.reminder_id,
    customerId: row.customer_id,
    scheduleId: row.schedule_id,
    type: row.type,
    status: row.status,
    sentAt: row.sent_at ? shiftInstant(row.sent_at, shiftDays) : null,
    closedAt: row.closed_at ? shiftInstant(row.closed_at, shiftDays) : null,
    createdAt: shiftInstant(row.created_at, shiftDays),
  }));

  const eventsData: Array<{
    reminderId: string;
    fromStatus: ReminderStatus | null;
    toStatus: ReminderStatus;
    changedAt: Date;
    changedByAdminId: string;
  }> = [];

  const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });
  const prisma = new PrismaClient({ adapter });

  try {
    await prisma.$transaction(
      async (tx) => {
        const admin = await tx.admin.upsert({
          where: { email: env.ADMIN_EMAIL },
          update: { passwordHash, name: "Admin Gymnasyum" },
          create: {
            email: env.ADMIN_EMAIL,
            passwordHash,
            name: "Admin Gymnasyum",
          },
        });

        await tx.$executeRaw`TRUNCATE TABLE reminder_status_events, drafts, reminders, bookings, priority_predictions, schedules, customers CASCADE`;

        await insertInChunks(customersData, (chunk) =>
          tx.customer.createMany({ data: chunk }),
        );
        await insertInChunks(schedulesData, (chunk) =>
          tx.schedule.createMany({ data: chunk }),
        );
        await insertInChunks(bookingsData, (chunk) =>
          tx.booking.createMany({ data: chunk }),
        );
        await insertInChunks(remindersData, (chunk) =>
          tx.reminder.createMany({ data: chunk }),
        );

        for (const rem of remindersData) {
          eventsData.push({
            reminderId: rem.id,
            fromStatus: null,
            toStatus: "SCHEDULED",
            changedAt: rem.createdAt,
            changedByAdminId: admin.id,
          });
          if (rem.sentAt !== null) {
            eventsData.push({
              reminderId: rem.id,
              fromStatus: "SCHEDULED",
              toStatus: "SENT",
              changedAt: rem.sentAt,
              changedByAdminId: admin.id,
            });
          }
          if (rem.closedAt !== null && (rem.status === "RESPONDED" || rem.status === "NO_RESPONSE")) {
            eventsData.push({
              reminderId: rem.id,
              fromStatus: "SENT",
              toStatus: rem.status,
              changedAt: rem.closedAt,
              changedByAdminId: admin.id,
            });
          }
        }

        await insertInChunks(eventsData, (chunk) =>
          tx.reminderStatusEvent.createMany({ data: chunk }),
        );
      },
      { timeout: 120_000 },
    );
  } finally {
    await prisma.$disconnect();
  }
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  runSeed()
    .then(() => {
      console.log("Seed selesai.");
    })
    .catch((err: unknown) => {
      console.error(err);
      process.exitCode = 1;
    });
}
