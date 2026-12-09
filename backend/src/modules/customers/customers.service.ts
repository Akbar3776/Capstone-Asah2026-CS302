import { parse as parseCsv } from "csv-parse/sync";
import { z } from "zod";
import { Prisma, type PrismaClient, type Segment } from "../../../generated/prisma/client.js";
import type { PaginatedResult } from "../../lib/pagination.js";
import { paginatedResponse } from "../../lib/pagination.js";
import { toWibParts } from "../../lib/time.js";
import { HttpError } from "../../lib/validate.js";

export const SEGMENTS = ["LANSIA", "IBU", "MENENGAH_ATAS", "UMUM"] as const;
export const EXPECTED_IMPORT_HEADERS = [
  "name",
  "phone",
  "segment",
  "remaining_sessions",
  "joined_at",
] as const;
export const MAX_IMPORT_ROWS = 500;

export function isValidYmd(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export const phoneSchema = z
  .string({ error: "Nomor telepon wajib diisi" })
  .transform((raw, ctx) => {
    const trimmed = raw.trim();
    if (trimmed === "") {
      ctx.addIssue({ code: "custom", message: "Nomor telepon wajib diisi" });
      return z.NEVER;
    }
    const stripped = trimmed.replace(/[\s-]+/g, "");
    const normalized = stripped.startsWith("+62")
      ? `62${stripped.slice(3)}`
      : stripped.startsWith("0")
        ? `62${stripped.slice(1)}`
        : stripped;

    if (/[^0-9]/.test(normalized)) {
      ctx.addIssue({ code: "custom", message: "Nomor telepon hanya boleh berisi angka" });
      return z.NEVER;
    }
    if (!/^62\d{8,13}$/.test(normalized)) {
      ctx.addIssue({
        code: "custom",
        message: "Nomor telepon harus berawalan 62 atau 0 dengan panjang 10–15 digit",
      });
      return z.NEVER;
    }
    return normalized;
  });

export const joinedAtSchema = z
  .string({ error: "Tanggal bergabung harus berformat YYYY-MM-DD" })
  .refine(isValidYmd, "Tanggal bergabung harus berformat YYYY-MM-DD yang valid")
  .refine(
    (value) => value <= todayWibDateString(),
    "Tanggal bergabung tidak boleh melebihi hari ini",
  );

export const createCustomerSchema = z.object({
  name: z
    .string({ error: "Nama wajib diisi" })
    .trim()
    .min(1, "Nama wajib diisi")
    .max(100, "Nama maksimal 100 karakter"),
  phone: phoneSchema,
  segment: z.enum(SEGMENTS, { error: "Segmen tidak valid" }),
  remainingSessions: z
    .number({ error: "Sisa sesi harus berupa angka bulat" })
    .int("Sisa sesi harus berupa angka bulat")
    .min(0, "Sisa sesi minimal 0")
    .max(500, "Sisa sesi maksimal 500")
    .default(0),
  joinedAt: joinedAtSchema.optional(),
});

export const updateCustomerSchema = z.object({
  name: z
    .string({ error: "Nama wajib diisi" })
    .trim()
    .min(1, "Nama wajib diisi")
    .max(100, "Nama maksimal 100 karakter")
    .optional(),
  phone: phoneSchema.optional(),
  segment: z.enum(SEGMENTS, { error: "Segmen tidak valid" }).optional(),
  remainingSessions: z
    .number({ error: "Sisa sesi harus berupa angka bulat" })
    .int("Sisa sesi harus berupa angka bulat")
    .min(0, "Sisa sesi minimal 0")
    .max(500, "Sisa sesi maksimal 500")
    .optional(),
  joinedAt: joinedAtSchema.optional(),
});

export type PriorityFilter = "HIGH" | "MEDIUM" | "LOW" | "NONE";
export type CustomerSortBy = "priority" | "name" | "createdAt";
export type SortOrder = "asc" | "desc";

export interface ListCustomersInput {
  q?: string;
  segment?: Segment;
  priority?: PriorityFilter;
  needsFollowUp?: boolean;
  sortBy: CustomerSortBy;
  sortOrder?: SortOrder;
  page: number;
  pageSize: number;
}

export interface PrioritySummaryDto {
  label: string;
  probabilities: {
    LOW: number;
    MEDIUM: number;
    HIGH: number;
  };
  predictedAt: string;
  isStale: boolean;
}

export interface CustomerListItemDto {
  id: string;
  name: string;
  phone: string;
  segment: Segment;
  remainingSessions: number;
  joinedAt: string;
  lastVisitAt: string | null;
  lastReminderStatus: string | null;
  priority: PrioritySummaryDto | null;
}

export interface CustomerRecordDto {
  id: string;
  name: string;
  phone: string;
  segment: Segment;
  remainingSessions: number;
  joinedAt: string;
}

export interface CreateCustomerInput {
  name: string;
  phone: string;
  segment: Segment;
  remainingSessions: number;
  joinedAt: string;
}

export interface UpdateCustomerInput {
  name?: string;
  phone?: string;
  segment?: Segment;
  remainingSessions?: number;
  joinedAt?: string;
}

const WIB_OFFSET_MS = 7 * 3_600_000;

export function todayWibDateString(now: Date = new Date()): string {
  return new Date(now.getTime() + WIB_OFFSET_MS).toISOString().slice(0, 10);
}

export function startOfTodayWib(now: Date = new Date()): Date {
  return new Date(`${todayWibDateString(now)}T00:00:00.000+07:00`);
}

export function isPredictionStale(
  prediction: { predictedAt: Date } | null,
  historyChangedAt: Date,
  now: Date = new Date(),
): boolean {
  if (!prediction) {
    return true;
  }
  if (prediction.predictedAt.getTime() < historyChangedAt.getTime()) {
    return true;
  }
  return prediction.predictedAt.getTime() < startOfTodayWib(now).getTime();
}

export function toPrioritySummary(
  prediction: {
    label: string;
    probLow: number;
    probMedium: number;
    probHigh: number;
    predictedAt: Date;
  } | null,
  historyChangedAt: Date,
  now: Date = new Date(),
): PrioritySummaryDto | null {
  if (!prediction) {
    return null;
  }
  return {
    label: prediction.label,
    probabilities: {
      LOW: prediction.probLow,
      MEDIUM: prediction.probMedium,
      HIGH: prediction.probHigh,
    },
    predictedAt: prediction.predictedAt.toISOString(),
    isStale: isPredictionStale(prediction, historyChangedAt, now),
  };
}

function toCustomerRecordDto(customer: {
  id: string;
  name: string;
  phone: string;
  segment: Segment;
  remainingSessions: number;
  joinedAt: Date;
}): CustomerRecordDto {
  return {
    id: customer.id,
    name: customer.name,
    phone: customer.phone,
    segment: customer.segment,
    remainingSessions: customer.remainingSessions,
    joinedAt: customer.joinedAt.toISOString().slice(0, 10),
  };
}

function normalizeSearchPhone(q: string): string {
  const compact = q.replace(/[\s-]+/g, "");
  if (compact.startsWith("+62")) {
    return `62${compact.slice(3)}`;
  }
  if (compact.startsWith("0")) {
    return `62${compact.slice(1)}`;
  }
  return compact;
}

function resolveOrderClause(sortBy: CustomerSortBy, sortOrder?: SortOrder): Prisma.Sql {
  if (sortBy === "name") {
    return sortOrder === "desc"
      ? Prisma.sql`ORDER BY c.name DESC, c.id ASC`
      : Prisma.sql`ORDER BY c.name ASC, c.id ASC`;
  }
  if (sortBy === "createdAt") {
    return sortOrder === "asc"
      ? Prisma.sql`ORDER BY c.created_at ASC, c.id ASC`
      : Prisma.sql`ORDER BY c.created_at DESC, c.id ASC`;
  }
  if (sortOrder === "asc") {
    return Prisma.sql`ORDER BY CASE WHEN pp.id IS NULL THEN 1 ELSE 0 END ASC, pp.label_rank ASC NULLS LAST, pp.prob_high ASC NULLS LAST, c.name ASC, c.id ASC`;
  }
  return Prisma.sql`ORDER BY CASE WHEN pp.id IS NULL THEN 1 ELSE 0 END ASC, pp.label_rank DESC NULLS LAST, pp.prob_high DESC NULLS LAST, c.name ASC, c.id ASC`;
}

function handleUniquePhoneError(err: unknown): never {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
    throw new HttpError(409, "PHONE_TAKEN", "Nomor telepon sudah terdaftar.");
  }
  throw err;
}

export function needsFollowUpConditionSql(): Prisma.Sql {
  return Prisma.sql`
    (
      SELECT r.status::text
      FROM reminders r
      WHERE r.customer_id = c.id
        AND r.status::text IN ('RESPONDED', 'NO_RESPONSE')
      ORDER BY r.closed_at DESC NULLS LAST, r.updated_at DESC, r.created_at DESC
      LIMIT 1
    ) = 'NO_RESPONSE'
  `;
}

export async function listCustomers(
  prisma: PrismaClient,
  input: ListCustomersInput,
): Promise<PaginatedResult<CustomerListItemDto>> {
  const conditions: Prisma.Sql[] = [Prisma.sql`TRUE`];

  const trimmedQ = input.q?.trim();
  if (trimmedQ) {
    const likeQ = `%${trimmedQ}%`;
    const normalizedQ = normalizeSearchPhone(trimmedQ);
    const likeNormalized = `%${normalizedQ}%`;
    conditions.push(
      Prisma.sql`(c.name ILIKE ${likeQ} OR c.phone ILIKE ${likeQ} OR c.phone ILIKE ${likeNormalized})`,
    );
  }

  if (input.segment) {
    conditions.push(Prisma.sql`c.segment::text = ${input.segment}`);
  }

  if (input.priority === "NONE") {
    conditions.push(Prisma.sql`pp.id IS NULL`);
  } else if (input.priority) {
    conditions.push(Prisma.sql`pp.label::text = ${input.priority}`);
  }

  if (input.needsFollowUp === true) {
    conditions.push(needsFollowUpConditionSql());
  }

  const whereSql = Prisma.join(conditions, " AND ");
  const orderSql = resolveOrderClause(input.sortBy, input.sortOrder);
  const offset = (input.page - 1) * input.pageSize;

  const [countRows, idRows] = await Promise.all([
    prisma.$queryRaw<Array<{ total: number }>>(Prisma.sql`
      SELECT COUNT(*)::int AS total
      FROM customers c
      LEFT JOIN priority_predictions pp ON pp.customer_id = c.id
      WHERE ${whereSql}
    `),
    prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT c.id
      FROM customers c
      LEFT JOIN priority_predictions pp ON pp.customer_id = c.id
      WHERE ${whereSql}
      ${orderSql}
      LIMIT ${input.pageSize} OFFSET ${offset}
    `),
  ]);

  const totalItems = Number(countRows[0]?.total ?? 0);
  if (idRows.length === 0) {
    return paginatedResponse([], input.page, input.pageSize, totalItems);
  }

  const pageIds = idRows.map((row) => row.id);
  const now = new Date();
  const customers = await prisma.customer.findMany({
    where: { id: { in: pageIds } },
    include: {
      priorityPrediction: true,
      bookings: {
        where: {
          attendance: "ATTENDED",
          schedule: { startsAt: { lte: now } },
        },
        select: { schedule: { select: { startsAt: true } } },
        orderBy: { schedule: { startsAt: "desc" } },
        take: 1,
      },
      reminders: {
        select: { status: true },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });

  const byId = new Map(customers.map((customer) => [customer.id, customer]));
  const items: CustomerListItemDto[] = [];
  for (const id of pageIds) {
    const customer = byId.get(id);
    if (!customer) {
      continue;
    }
    const lastVisit = customer.bookings[0]?.schedule.startsAt ?? null;
    items.push({
      ...toCustomerRecordDto(customer),
      lastVisitAt: lastVisit ? lastVisit.toISOString() : null,
      lastReminderStatus: customer.reminders[0]?.status ?? null,
      priority: toPrioritySummary(customer.priorityPrediction, customer.historyChangedAt, now),
    });
  }

  return paginatedResponse(items, input.page, input.pageSize, totalItems);
}

export async function createCustomer(
  prisma: PrismaClient,
  input: CreateCustomerInput,
): Promise<CustomerRecordDto> {
  try {
    const created = await prisma.customer.create({
      data: {
        name: input.name,
        phone: input.phone,
        segment: input.segment,
        remainingSessions: input.remainingSessions,
        joinedAt: new Date(`${input.joinedAt}T00:00:00.000Z`),
      },
    });
    return toCustomerRecordDto(created);
  } catch (err) {
    return handleUniquePhoneError(err);
  }
}

export interface CustomerDetailDto {
  customer: CustomerRecordDto;
  priority: (PrioritySummaryDto & {
    features: Record<string, unknown> | null;
    topFactors: unknown;
  }) | null;
  upcomingSchedules: Array<{
    bookingId: string;
    attendance: string;
    schedule: {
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
    };
  }>;
  bookings: Array<{
    bookingId: string;
    attendance: string;
    scheduleId: string;
    className: string;
    sessionType: string;
    date: string;
    time: string;
    startsAt: string;
  }>;
  reminders: Array<{
    id: string;
    type: string;
    status: string;
    sentAt: string | null;
    closedAt: string | null;
    hasDraft: boolean;
    draftIsStale: boolean;
    schedule: {
      id: string;
      className: string;
      date: string;
      time: string;
    };
    events: Array<{
      id: string;
      fromStatus: string | null;
      toStatus: string;
      changedAt: string;
      changedByAdmin: { id: string; name: string } | null;
    }>;
  }>;
}

export async function getCustomerById(
  prisma: PrismaClient,
  customerId: string,
): Promise<CustomerDetailDto> {
  const customerRows = await prisma.$queryRaw<
    Array<{
      id: string;
      name: string;
      phone: string;
      segment: Segment;
      remaining_sessions: number;
      joined_at: Date;
      history_changed_at: Date;
      pp_label: string | null;
      prob_low: number | null;
      prob_medium: number | null;
      prob_high: number | null;
      features: unknown;
      top_factors: unknown;
      predicted_at: Date | null;
    }>
  >(Prisma.sql`
    SELECT
      c.id,
      c.name,
      c.phone,
      c.segment::text AS segment,
      c.remaining_sessions,
      c.joined_at,
      c.history_changed_at,
      pp.label::text AS pp_label,
      pp.prob_low,
      pp.prob_medium,
      pp.prob_high,
      pp.features,
      pp.top_factors,
      pp.predicted_at
    FROM customers c
    LEFT JOIN priority_predictions pp ON pp.customer_id = c.id
    WHERE c.id = ${customerId}::uuid
  `);

  const row = customerRows[0];
  if (!row) {
    throw new HttpError(404, "NOT_FOUND", "Customer tidak ditemukan.");
  }

  const now = new Date();
  const [bookingRows, reminderRows] = await Promise.all([
    prisma.$queryRaw<
      Array<{
        booking_id: string;
        attendance: string;
        schedule_id: string;
        class_name: string;
        session_type: string;
        starts_at: Date;
        duration_minutes: number;
        coach_name: string | null;
        location: string | null;
        capacity: number | null;
      }>
    >(Prisma.sql`
      SELECT
        b.id AS booking_id,
        b.attendance::text AS attendance,
        s.id AS schedule_id,
        s.class_name,
        s.session_type::text AS session_type,
        s.starts_at,
        s.duration_minutes,
        s.coach_name,
        s.location,
        s.capacity
      FROM bookings b
      JOIN schedules s ON s.id = b.schedule_id
      WHERE b.customer_id = ${customerId}::uuid
      ORDER BY s.starts_at DESC
      LIMIT 50
    `),
    prisma.$queryRaw<
      Array<{
        id: string;
        type: string;
        status: string;
        sent_at: Date | null;
        closed_at: Date | null;
        schedule_id: string;
        class_name: string;
        starts_at: Date;
        draft_content: string | null;
        draft_is_stale: boolean | null;
      }>
    >(Prisma.sql`
      SELECT
        r.id,
        r.type::text AS type,
        r.status::text AS status,
        r.sent_at,
        r.closed_at,
        s.id AS schedule_id,
        s.class_name,
        s.starts_at,
        d.content AS draft_content,
        d.is_stale AS draft_is_stale
      FROM reminders r
      JOIN schedules s ON s.id = r.schedule_id
      LEFT JOIN drafts d ON d.reminder_id = r.id
      WHERE r.customer_id = ${customerId}::uuid
      ORDER BY r.created_at DESC
      LIMIT 50
    `),
  ]);

  const eventsByReminder = new Map<
    string,
    Array<{
      id: string;
      fromStatus: string | null;
      toStatus: string;
      changedAt: string;
      changedByAdmin: { id: string; name: string } | null;
    }>
  >();

  if (reminderRows.length > 0) {
    const reminderIds = reminderRows.map((r) => r.id);
    const eventRows = await prisma.$queryRaw<
      Array<{
        id: string;
        reminder_id: string;
        from_status: string | null;
        to_status: string;
        changed_at: Date;
        admin_id: string | null;
        admin_name: string | null;
      }>
    >(Prisma.sql`
      SELECT
        e.id,
        e.reminder_id,
        e.from_status::text AS from_status,
        e.to_status::text AS to_status,
        e.changed_at,
        a.id AS admin_id,
        a.name AS admin_name
      FROM reminder_status_events e
      LEFT JOIN admins a ON a.id = e.changed_by_admin_id
      WHERE e.reminder_id = ANY(${reminderIds}::uuid[])
      ORDER BY e.changed_at ASC
    `);

    for (const ev of eventRows) {
      const list = eventsByReminder.get(ev.reminder_id) ?? [];
      list.push({
        id: ev.id,
        fromStatus: ev.from_status,
        toStatus: ev.to_status,
        changedAt: ev.changed_at.toISOString(),
        changedByAdmin:
          ev.admin_id && ev.admin_name ? { id: ev.admin_id, name: ev.admin_name } : null,
      });
      eventsByReminder.set(ev.reminder_id, list);
    }
  }

  const priorityBase =
    row.pp_label && row.predicted_at
      ? toPrioritySummary(
          {
            label: row.pp_label,
            probLow: Number(row.prob_low ?? 0),
            probMedium: Number(row.prob_medium ?? 0),
            probHigh: Number(row.prob_high ?? 0),
            predictedAt: row.predicted_at,
          },
          row.history_changed_at,
          now,
        )
      : null;

  const priority = priorityBase
    ? {
        ...priorityBase,
        features:
          row.features && typeof row.features === "object" && !Array.isArray(row.features)
            ? (row.features as Record<string, unknown>)
            : null,
        topFactors: row.top_factors ?? null,
      }
    : null;

  const upcomingSchedules = bookingRows
    .filter((b) => b.starts_at.getTime() > now.getTime())
    .sort((a, b) => a.starts_at.getTime() - b.starts_at.getTime())
    .map((b) => {
      const wib = toWibParts(b.starts_at);
      return {
        bookingId: b.booking_id,
        attendance: b.attendance,
        schedule: {
          id: b.schedule_id,
          className: b.class_name,
          sessionType: b.session_type,
          date: wib.date,
          time: wib.time,
          startsAt: b.starts_at.toISOString(),
          durationMinutes: b.duration_minutes,
          coachName: b.coach_name,
          location: b.location,
          capacity: b.capacity,
        },
      };
    });

  const bookings = bookingRows.map((b) => {
    const wib = toWibParts(b.starts_at);
    return {
      bookingId: b.booking_id,
      attendance: b.attendance,
      scheduleId: b.schedule_id,
      className: b.class_name,
      sessionType: b.session_type,
      date: wib.date,
      time: wib.time,
      startsAt: b.starts_at.toISOString(),
    };
  });

  const reminders = reminderRows.map((r) => {
    const wib = toWibParts(r.starts_at);
    return {
      id: r.id,
      type: r.type,
      status: r.status,
      sentAt: r.sent_at ? r.sent_at.toISOString() : null,
      closedAt: r.closed_at ? r.closed_at.toISOString() : null,
      hasDraft: Boolean(r.draft_content && r.draft_content.trim().length > 0),
      draftIsStale: r.draft_is_stale ?? false,
      schedule: {
        id: r.schedule_id,
        className: r.class_name,
        date: wib.date,
        time: wib.time,
      },
      events: eventsByReminder.get(r.id) ?? [],
    };
  });

  return {
    customer: {
      id: row.id,
      name: row.name,
      phone: row.phone,
      segment: row.segment,
      remainingSessions: row.remaining_sessions,
      joinedAt: row.joined_at.toISOString().slice(0, 10),
    },
    priority,
    upcomingSchedules,
    bookings,
    reminders,
  };
}

export async function updateCustomer(
  prisma: PrismaClient,
  customerId: string,
  input: UpdateCustomerInput,
): Promise<CustomerRecordDto> {
  const existing = await prisma.customer.findUnique({
    where: { id: customerId },
    select: { id: true, joinedAt: true },
  });
  if (!existing) {
    throw new HttpError(404, "NOT_FOUND", "Customer tidak ditemukan.");
  }

  const existingJoinedAt = existing.joinedAt.toISOString().slice(0, 10);
  const joinedAtChanged = input.joinedAt !== undefined && input.joinedAt !== existingJoinedAt;

  try {
    const updated = await prisma.customer.update({
      where: { id: customerId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.segment !== undefined ? { segment: input.segment } : {}),
        ...(input.remainingSessions !== undefined
          ? { remainingSessions: input.remainingSessions }
          : {}),
        ...(input.joinedAt !== undefined
          ? { joinedAt: new Date(`${input.joinedAt}T00:00:00.000Z`) }
          : {}),
        ...(joinedAtChanged ? { historyChangedAt: new Date() } : {}),
      },
    });
    return toCustomerRecordDto(updated);
  } catch (err) {
    return handleUniquePhoneError(err);
  }
}

export interface ImportRowError {
  line: number;
  field: string;
  message: string;
}

const IMPORT_FIELD_MAP: Record<string, string> = {
  remainingSessions: "remaining_sessions",
  joinedAt: "joined_at",
};

function throwImportInvalid(message: string, rows: ImportRowError[]): never {
  throw new HttpError(422, "IMPORT_INVALID", message, { rows });
}

export async function importCustomersCsv(
  prisma: PrismaClient,
  rawCsv: string,
): Promise<{ created: number }> {
  const normalizedCsv = rawCsv.replace(/(?:\r?\n)+$/, "");
  if (normalizedCsv.trim() === "") {
    throwImportInvalid("File CSV kosong.", [{ line: 1, field: "csv", message: "File CSV kosong." }]);
  }

  let parsedRaw: unknown;
  try {
    parsedRaw = parseCsv(normalizedCsv, {
      bom: true,
      skip_empty_lines: false,
      relax_column_count: true,
    });
  } catch {
    throwImportInvalid("Format CSV tidak dapat dibaca.", [
      { line: 1, field: "csv", message: "Format CSV tidak dapat dibaca." },
    ]);
  }

  if (!Array.isArray(parsedRaw) || parsedRaw.length === 0) {
    throwImportInvalid("File CSV kosong.", [{ line: 1, field: "csv", message: "File CSV kosong." }]);
  }

  const records = parsedRaw.map((row) =>
    Array.isArray(row) ? row.map((cell) => String(cell ?? "")) : [String(row ?? "")],
  );
  const header = records[0]?.map((col) => col.trim()) ?? [];
  const headerMatches =
    header.length === EXPECTED_IMPORT_HEADERS.length &&
    EXPECTED_IMPORT_HEADERS.every((expected, idx) => header[idx] === expected);
  if (!headerMatches) {
    const msg = `Header CSV harus persis: ${EXPECTED_IMPORT_HEADERS.join(",")}`;
    throwImportInvalid(msg, [{ line: 1, field: "header", message: msg }]);
  }

  const dataRows = records.slice(1);
  while (dataRows.length > 0 && dataRows[dataRows.length - 1]?.every((cell) => cell.trim() === "")) {
    dataRows.pop();
  }

  if (dataRows.length === 0) {
    const msg = "File CSV tidak memiliki baris data customer.";
    throwImportInvalid(msg, [{ line: 2, field: "csv", message: msg }]);
  }

  if (dataRows.length > MAX_IMPORT_ROWS) {
    const msg = `Maksimal ${MAX_IMPORT_ROWS} baris data per impor CSV.`;
    throwImportInvalid(msg, [{ line: MAX_IMPORT_ROWS + 2, field: "csv", message: msg }]);
  }

  const rowErrors: ImportRowError[] = [];
  const validRows: Array<{
    line: number;
    name: string;
    phone: string;
    segment: Segment;
    remainingSessions: number;
    joinedAt: string;
  }> = [];
  const seenPhones = new Map<string, number>();

  for (let idx = 0; idx < dataRows.length; idx += 1) {
    const line = idx + 2;
    const cells = dataRows[idx] ?? [];
    if (cells.length !== EXPECTED_IMPORT_HEADERS.length) {
      rowErrors.push({
        line,
        field: "csv",
        message: `Jumlah kolom harus ${EXPECTED_IMPORT_HEADERS.length} sesuai header.`,
      });
      continue;
    }

    const [rawName, rawPhone, rawSegment, rawSessions, rawJoinedAt] = cells.map((c) => c.trim());
    const parsedSessions: unknown = /^-?\d+$/.test(rawSessions ?? "")
      ? Number(rawSessions)
      : (rawSessions ?? "");

    const parsed = createCustomerSchema.safeParse({
      name: rawName ?? "",
      phone: rawPhone ?? "",
      segment: rawSegment ?? "",
      remainingSessions: parsedSessions,
      joinedAt: rawJoinedAt ?? "",
    });

    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const rawField = String(issue.path[0] ?? "csv");
        rowErrors.push({
          line,
          field: IMPORT_FIELD_MAP[rawField] ?? rawField,
          message: issue.message,
        });
      }
      continue;
    }

    const firstLine = seenPhones.get(parsed.data.phone);
    if (firstLine !== undefined) {
      rowErrors.push({
        line,
        field: "phone",
        message: `Nomor telepon duplikat dengan baris ${firstLine}.`,
      });
      continue;
    }

    seenPhones.set(parsed.data.phone, line);
    validRows.push({
      line,
      name: parsed.data.name,
      phone: parsed.data.phone,
      segment: parsed.data.segment,
      remainingSessions: parsed.data.remainingSessions,
      joinedAt: parsed.data.joinedAt ?? todayWibDateString(),
    });
  }

  if (seenPhones.size > 0) {
    const existingCustomers = await prisma.customer.findMany({
      where: { phone: { in: Array.from(seenPhones.keys()) } },
      select: { phone: true },
    });
    const existingSet = new Set(existingCustomers.map((c) => c.phone));
    for (const row of validRows) {
      if (existingSet.has(row.phone)) {
        rowErrors.push({
          line: row.line,
          field: "phone",
          message: "Nomor telepon sudah terdaftar di database.",
        });
      }
    }
  }

  if (rowErrors.length > 0) {
    rowErrors.sort((a, b) => a.line - b.line);
    throwImportInvalid(`Impor gagal: ditemukan ${rowErrors.length} kesalahan.`, rowErrors);
  }

  try {
    const result = await prisma.$transaction((tx) =>
      tx.customer.createMany({
        data: validRows.map((row) => ({
          name: row.name,
          phone: row.phone,
          segment: row.segment,
          remainingSessions: row.remainingSessions,
          joinedAt: new Date(`${row.joinedAt}T00:00:00.000Z`),
        })),
      }),
    );
    return { created: result.count };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throwImportInvalid("Nomor telepon sudah terdaftar di database.", [
        { line: 2, field: "phone", message: "Nomor telepon sudah terdaftar di database." },
      ]);
    }
    throw err;
  }
}

export async function deleteCustomer(prisma: PrismaClient, customerId: string): Promise<void> {
  const existing = await prisma.customer.findUnique({
    where: { id: customerId },
    select: { id: true },
  });
  if (!existing) {
    throw new HttpError(404, "NOT_FOUND", "Customer tidak ditemukan.");
  }
  await prisma.customer.delete({ where: { id: customerId } });
}
