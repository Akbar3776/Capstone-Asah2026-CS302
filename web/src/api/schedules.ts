import { apiFetch } from "../lib/api.ts";
import type { PaginationMeta } from "./customers.ts";

export type SessionType = "GROUP_CLASS" | "PRIVATE";

export interface ScheduleRecord {
  id: string;
  className: string;
  sessionType: SessionType;
  date: string;
  time: string;
  startsAt: string;
  durationMinutes: number;
  coachName: string | null;
  location: string | null;
  capacity: number | null;
  participantCount?: number;
}

export interface SchedulePayload {
  className: string;
  sessionType: SessionType;
  date: string;
  time: string;
  durationMinutes: number;
  coachName?: string | null;
  location?: string | null;
  capacity?: number | null;
}

export interface ScheduleListResponse {
  data: ScheduleRecord[];
  pagination: PaginationMeta;
}

export const SESSION_TYPE_LABELS: Record<SessionType, string> = {
  GROUP_CLASS: "Group Class",
  PRIVATE: "Private",
};

export function listSchedules(params: { from?: string; page?: number } = {}): Promise<ScheduleListResponse> {
  const search = new URLSearchParams();
  if (params.from) search.set("from", params.from);
  if (params.page) search.set("page", String(params.page));
  const qs = search.toString();
  return apiFetch<ScheduleListResponse>(qs ? `/api/schedules?${qs}` : "/api/schedules");
}

export function createSchedule(payload: SchedulePayload): Promise<{ schedule: ScheduleRecord }> {
  return apiFetch<{ schedule: ScheduleRecord }>("/api/schedules", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateSchedule(
  id: string,
  payload: Partial<SchedulePayload>,
): Promise<{ schedule: ScheduleRecord }> {
  return apiFetch<{ schedule: ScheduleRecord }>(`/api/schedules/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deleteSchedule(id: string): Promise<void> {
  return apiFetch<void>(`/api/schedules/${id}`, {
    method: "DELETE",
  });
}
