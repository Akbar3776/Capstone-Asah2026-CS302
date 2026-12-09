import { apiFetch } from "../lib/api.ts";
import type { Segment } from "./customers.ts";

export interface WeeklyResponseRateItem {
  weekStart: string;
  responded: number;
  noResponse: number;
  rate: number | null;
}

export interface DashboardSummaryResponse {
  remindersByStatus: {
    SCHEDULED: number;
    SENT: number;
    RESPONDED: number;
    NO_RESPONSE: number;
  };
  priorityDistribution: {
    HIGH: number;
    MEDIUM: number;
    LOW: number;
    NONE: number;
  };
  needsFollowUp: number;
  weeklyResponseRate: WeeklyResponseRateItem[];
}

export function getDashboardSummary(
  weeks = 8,
  segment?: Segment | "",
): Promise<DashboardSummaryResponse> {
  const params = new URLSearchParams({ weeks: String(weeks) });
  if (segment) {
    params.set("segment", segment);
  }
  return apiFetch<DashboardSummaryResponse>(`/api/dashboard/summary?${params.toString()}`);
}
