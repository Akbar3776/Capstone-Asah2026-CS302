import { apiFetch } from "../lib/api.ts";

export type DraftSource = "GEMINI" | "TEMPLATE" | "MANUAL";

export interface DraftRecord {
  id: string;
  reminderId: string;
  content: string;
  source: DraftSource;
  isStale: boolean;
  updatedAt: string;
}

export interface GenerateDraftResponse {
  content: string;
  source: "GEMINI" | "TEMPLATE";
  fallbackReason: string | null;
}

export function saveDraft(
  reminderId: string,
  payload: { content: string; source: DraftSource },
): Promise<{ draft: DraftRecord }> {
  return apiFetch<{ draft: DraftRecord }>(`/api/reminders/${reminderId}/draft`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function generateDraft(reminderId: string): Promise<GenerateDraftResponse> {
  return apiFetch<GenerateDraftResponse>(`/api/reminders/${reminderId}/draft/generate`, {
    method: "POST",
  });
}
