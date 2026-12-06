import { apiFetch } from "../lib/api.ts";
import type { PaginationMeta, PrioritySummary, Segment } from "./customers.ts";

export type SessionType = "GROUP_CLASS" | "PRIVATE";
export type AttendanceStatus = "BOOKED" | "ATTENDED" | "NO_SHOW" | "CANCELLED";

export interface ScheduleParticipant {
  bookingId: string;
  attendance: AttendanceStatus;
  customer: {
    id: string;
    name: string;
    phone: string;
    segment: Segment;
  };
  priority: PrioritySummary | null;
  reminders: Array<{
    id: string;
    type: string;
    status: string;
  }>;
}

export interface ScheduleDetailResponse {
  schedule: ScheduleRecord;
  participants: ScheduleParticipant[];
}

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

export function listSchedules(
  params: { from?: string; to?: string; page?: number; pageSize?: number } = {},
): Promise<ScheduleListResponse> {
  const search = new URLSearchParams();
  if (params.from) search.set("from", params.from);
  if (params.to) search.set("to", params.to);
  if (params.page) search.set("page", String(params.page));
  if (params.pageSize) search.set("pageSize", String(params.pageSize));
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

export function getScheduleDetail(id: string): Promise<ScheduleDetailResponse> {
  return apiFetch<ScheduleDetailResponse>(`/api/schedules/${id}`);
}

export function addScheduleParticipant(
  scheduleId: string,
  customerId: string,
): Promise<{ booking: { id: string } }> {
  return apiFetch<{ booking: { id: string } }>(`/api/schedules/${scheduleId}/participants`, {
    method: "POST",
    body: JSON.stringify({ customerId }),
  });
}

export function removeScheduleParticipant(scheduleId: string, customerId: string): Promise<void> {
  return apiFetch<void>(`/api/schedules/${scheduleId}/participants/${customerId}`, {
    method: "DELETE",
  });
}

export function updateBookingAttendance(
  bookingId: string,
  attendance: AttendanceStatus,
): Promise<{ booking: { id: string; attendance: AttendanceStatus } }> {
  return apiFetch<{ booking: { id: string; attendance: AttendanceStatus } }>(
    `/api/bookings/${bookingId}`,
    {
      method: "PATCH",
      body: JSON.stringify({ attendance }),
    },
  );
}
