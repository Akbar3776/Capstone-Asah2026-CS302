import { apiFetch } from "../lib/api.ts";
import type { PaginationMeta, Segment } from "./customers.ts";
import type { DraftRecord } from "./drafts.ts";
import type { ScheduleRecord } from "./schedules.ts";

export type ReminderType = "REMINDER" | "FOLLOW_UP";
export type ReminderStatus = "SCHEDULED" | "SENT" | "RESPONDED" | "NO_RESPONSE";

export interface ReminderStatusEvent {
  id: string;
  fromStatus: ReminderStatus | null;
  toStatus: ReminderStatus;
  changedAt: string;
  changedByAdmin: { id: string; name: string } | null;
}

export interface ReminderDetailResponse {
  reminder: {
    id: string;
    customerId: string;
    scheduleId: string;
    type: ReminderType;
    status: ReminderStatus;
    sentAt: string | null;
    closedAt: string | null;
    createdAt: string;
  };
  customer: {
    id: string;
    name: string;
    phone: string;
    segment: Segment;
    remainingSessions: number;
    joinedAt: string;
  };
  schedule: ScheduleRecord;
  draft: DraftRecord | null;
  events: ReminderStatusEvent[];
}

export interface ReminderListItem {
  id: string;
  type: ReminderType;
  status: ReminderStatus;
  customer: { id: string; name: string };
  schedule: { id: string; className: string; date: string; time: string };
  hasDraft: boolean;
  draftIsStale: boolean;
  sentAt: string | null;
  closedAt: string | null;
}

export interface ReminderListResponse {
  data: ReminderListItem[];
  pagination: PaginationMeta;
}

export interface ReminderListQuery {
  status?: ReminderStatus | "";
  type?: ReminderType | "";
  from?: string;
  to?: string;
  page?: number;
}

export const REMINDER_TYPE_LABELS: Record<ReminderType, string> = {
  REMINDER: "Pengingat Kelas",
  FOLLOW_UP: "Follow-up",
};

export const REMINDER_STATUS_LABELS: Record<ReminderStatus, string> = {
  SCHEDULED: "Terjadwal",
  SENT: "Terkirim",
  RESPONDED: "Direspons",
  NO_RESPONSE: "Tidak Merespons",
};

export function listReminders(params: ReminderListQuery = {}): Promise<ReminderListResponse> {
  const search = new URLSearchParams();
  if (params.status) search.set("status", params.status);
  if (params.type) search.set("type", params.type);
  if (params.from) search.set("from", params.from);
  if (params.to) search.set("to", params.to);
  if (params.page) search.set("page", String(params.page));
  const qs = search.toString();
  return apiFetch<ReminderListResponse>(qs ? `/api/reminders?${qs}` : "/api/reminders");
}

export function createReminder(payload: {
  customerId: string;
  scheduleId: string;
  type: ReminderType;
}): Promise<{ reminder: { id: string } }> {
  return apiFetch<{ reminder: { id: string } }>("/api/reminders", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function deleteReminder(id: string): Promise<void> {
  return apiFetch<void>(`/api/reminders/${id}`, {
    method: "DELETE",
  });
}

export function getReminder(id: string): Promise<ReminderDetailResponse> {
  return apiFetch<ReminderDetailResponse>(`/api/reminders/${id}`);
}

export function changeReminderStatus(
  id: string,
  to: ReminderStatus,
): Promise<{ reminder: ReminderDetailResponse["reminder"]; events: ReminderStatusEvent[] }> {
  return apiFetch<{ reminder: ReminderDetailResponse["reminder"]; events: ReminderStatusEvent[] }>(
    `/api/reminders/${id}/status`,
    {
      method: "POST",
      body: JSON.stringify({ to }),
    },
  );
}

export function updateReminder(
  id: string,
  payload: { type?: ReminderType; scheduleId?: string },
): Promise<{ reminder: ReminderDetailResponse["reminder"] }> {
  return apiFetch<{ reminder: ReminderDetailResponse["reminder"] }>(`/api/reminders/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}
