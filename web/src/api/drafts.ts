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

export function saveDraft(
  reminderId: string,
  payload: { content: string; source: DraftSource },
): Promise<{ draft: DraftRecord }> {
  return apiFetch<{ draft: DraftRecord }>(`/api/reminders/${reminderId}/draft`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}
