import { apiFetch } from "../lib/api.ts";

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
