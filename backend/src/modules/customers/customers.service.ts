import { Prisma, type PrismaClient, type Segment } from "../../../generated/prisma/client.js";
import type { PaginatedResult } from "../../lib/pagination.js";
import { paginatedResponse } from "../../lib/pagination.js";
import { toWibParts } from "../../lib/time.js";
import { HttpError } from "../../lib/validate.js";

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
