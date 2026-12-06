import { Prisma, type PrismaClient, type Segment } from "../../../generated/prisma/client.js";
import type { PaginatedResult } from "../../lib/pagination.js";
import { paginatedResponse } from "../../lib/pagination.js";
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
    conditions.push(Prisma.sql`
      (
        SELECT r.status::text
        FROM reminders r
        WHERE r.customer_id = c.id
          AND r.status::text IN ('RESPONDED', 'NO_RESPONSE')
        ORDER BY r.closed_at DESC NULLS LAST, r.updated_at DESC, r.created_at DESC
        LIMIT 1
      ) = 'NO_RESPONSE'
    `);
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

export async function getCustomerById(
  prisma: PrismaClient,
  customerId: string,
): Promise<{ customer: CustomerRecordDto; priority: PrioritySummaryDto | null }> {
  const found = await prisma.customer.findUnique({
    where: { id: customerId },
    include: { priorityPrediction: true },
  });
  if (!found) {
    throw new HttpError(404, "NOT_FOUND", "Customer tidak ditemukan.");
  }
  return {
    customer: toCustomerRecordDto(found),
    priority: toPrioritySummary(found.priorityPrediction, found.historyChangedAt),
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
