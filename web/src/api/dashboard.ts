import { apiFetch } from "../lib/api.ts";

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
  weeklyResponseRate: WeeklyResponseRateItem[];
}

export function getDashboardSummary(weeks = 8): Promise<DashboardSummaryResponse> {
  return apiFetch<DashboardSummaryResponse>(`/api/dashboard/summary?weeks=${weeks}`);
}
