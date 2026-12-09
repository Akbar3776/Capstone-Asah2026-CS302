import { apiFetch } from "../lib/api.ts";
import type { ReminderStatus, ReminderStatusEvent, ReminderType } from "./reminders.ts";

export type Segment = "LANSIA" | "IBU" | "MENENGAH_ATAS" | "UMUM";
export type PriorityLabel = "HIGH" | "MEDIUM" | "LOW";
export type PriorityFilter = PriorityLabel | "NONE";
export type CustomerSortBy = "priority" | "name" | "createdAt";

export interface PrioritySummary {
  label: PriorityLabel;
  probabilities: {
    LOW: number;
    MEDIUM: number;
    HIGH: number;
  };
  predictedAt: string;
  isStale: boolean;
}

export interface CustomerListItem {
  id: string;
  name: string;
  phone: string;
  segment: Segment;
  remainingSessions: number;
  joinedAt: string;
  lastVisitAt: string | null;
  lastReminderStatus: string | null;
  priority: PrioritySummary | null;
}

export interface PaginationMeta {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}

export interface CustomerListResponse {
  data: CustomerListItem[];
  pagination: PaginationMeta;
}

export interface CustomerQueryParams {
  q?: string;
  segment?: Segment | "";
  priority?: PriorityFilter | "";
  needsFollowUp?: boolean;
  sortBy?: CustomerSortBy;
  sortOrder?: "asc" | "desc";
  page?: number;
  pageSize?: number;
}

export const SEGMENT_LABELS: Record<Segment, string> = {
  LANSIA: "Lansia",
  IBU: "Ibu",
  MENENGAH_ATAS: "Menengah Atas",
  UMUM: "Umum",
};

export interface CustomerRecord {
  id: string;
  name: string;
  phone: string;
  segment: Segment;
  remainingSessions: number;
  joinedAt: string;
}

export interface CustomerPayload {
  name: string;
  phone: string;
  segment: Segment;
  remainingSessions: number;
  joinedAt?: string;
}

export function listCustomers(params: CustomerQueryParams = {}): Promise<CustomerListResponse> {
  const search = new URLSearchParams();
  if (params.q) search.set("q", params.q);
  if (params.segment) search.set("segment", params.segment);
  if (params.priority) search.set("priority", params.priority);
  if (params.needsFollowUp) search.set("needsFollowUp", "true");
  if (params.sortBy) search.set("sortBy", params.sortBy);
  if (params.sortOrder) search.set("sortOrder", params.sortOrder);
  if (params.page) search.set("page", String(params.page));
  if (params.pageSize) search.set("pageSize", String(params.pageSize));
  const qs = search.toString();
  return apiFetch<CustomerListResponse>(qs ? `/api/customers?${qs}` : "/api/customers");
}

export function createCustomer(payload: CustomerPayload): Promise<{ customer: CustomerRecord }> {
  return apiFetch<{ customer: CustomerRecord }>("/api/customers", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateCustomer(
  id: string,
  payload: Partial<CustomerPayload>,
): Promise<{ customer: CustomerRecord }> {
  return apiFetch<{ customer: CustomerRecord }>(`/api/customers/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deleteCustomer(id: string): Promise<void> {
  return apiFetch<void>(`/api/customers/${id}`, {
    method: "DELETE",
  });
}

export interface PriorityFactor {
  feature: string;
  value: number;
  direction: "up" | "down";
  text: string;
}

export interface CustomerDetailResponse {
  customer: CustomerRecord;
  priority: (PrioritySummary & {
    features: Record<string, number> | null;
    topFactors: PriorityFactor[] | null;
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
    type: ReminderType;
    status: ReminderStatus;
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
    events: ReminderStatusEvent[];
  }>;
}

export interface CustomerImportRowError {
  line: number;
  field: string;
  message: string;
}

export class CustomerImportError extends Error {
  readonly status: number;
  readonly code: string;
  readonly rows: CustomerImportRowError[];

  constructor(
    status: number,
    code: string,
    message: string,
    rows: CustomerImportRowError[] = [],
  ) {
    super(message);
    this.name = "CustomerImportError";
    this.status = status;
    this.code = code;
    this.rows = rows;
  }
}

export async function importCustomersCsv(csv: string): Promise<{ created: number }> {
  const res = await fetch("/api/customers/import", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    credentials: "same-origin",
    body: JSON.stringify({ csv }),
  });

  const parsed = (await res.json().catch(() => undefined)) as
    | {
        created?: number;
        error?: {
          code?: string;
          message?: string;
          details?: { rows?: CustomerImportRowError[] };
        };
      }
    | undefined;

  if (!res.ok) {
    throw new CustomerImportError(
      res.status,
      parsed?.error?.code ?? "HTTP_ERROR",
      parsed?.error?.message ?? `Impor CSV gagal (${res.status}).`,
      parsed?.error?.details?.rows ?? [],
    );
  }

  return { created: parsed?.created ?? 0 };
}

export function getCustomerDetail(id: string): Promise<CustomerDetailResponse> {
  return apiFetch<CustomerDetailResponse>(`/api/customers/${id}`);
}
