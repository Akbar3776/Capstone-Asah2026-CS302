import {
  Prisma,
  type PrismaClient,
  type ReminderStatus,
  type Segment,
} from "../../../generated/prisma/client.js";
import { needsFollowUpConditionSql } from "../customers/customers.service.js";

const WIB_OFFSET_MS = 7 * 3_600_000;
const DAY_MS = 86_400_000;

export interface WeeklyResponseRateItem {
  weekStart: string;
  responded: number;
  noResponse: number;
  rate: number | null;
}

export interface DashboardSummaryDto {
  remindersByStatus: Record<ReminderStatus, number>;
  priorityDistribution: {
    HIGH: number;
    MEDIUM: number;
    LOW: number;
    NONE: number;
  };
  needsFollowUp: number;
  weeklyResponseRate: WeeklyResponseRateItem[];
}

export function getMondayWibDateKey(instant: Date): string {
  const shifted = new Date(instant.getTime() + WIB_OFFSET_MS);
  const wibMidnightUtc = new Date(
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()),
  );
  const daysSinceMonday = (wibMidnightUtc.getUTCDay() + 6) % 7;
  wibMidnightUtc.setUTCDate(wibMidnightUtc.getUTCDate() - daysSinceMonday);
  return wibMidnightUtc.toISOString().slice(0, 10);
}

function buildWeekStartKeys(weeks: number, asOf: Date): string[] {
  const currentMondayKey = getMondayWibDateKey(asOf);
  const currentMondayUtc = new Date(`${currentMondayKey}T00:00:00.000Z`);
  const keys: string[] = [];
  for (let offset = weeks - 1; offset >= 0; offset -= 1) {
    const dt = new Date(currentMondayUtc.getTime() - offset * 7 * DAY_MS);
    keys.push(dt.toISOString().slice(0, 10));
  }
  return keys;
}

export async function getDashboardSummary(
  prisma: PrismaClient,
  weeks = 8,
  segment?: Segment,
  asOf: Date = new Date(),
): Promise<DashboardSummaryDto> {
  const weekKeys = buildWeekStartKeys(weeks, asOf);
  const firstWeekStart = weekKeys[0] ?? getMondayWibDateKey(asOf);
  const lastWeekStart = weekKeys[weekKeys.length - 1] ?? firstWeekStart;
  const windowStartUtc = new Date(`${firstWeekStart}T00:00:00.000+07:00`);
  const windowEndUtc = new Date(new Date(`${lastWeekStart}T00:00:00.000+07:00`).getTime() + 7 * DAY_MS);

  const segmentJoinSql = segment
    ? Prisma.sql`AND c.segment::text = ${segment}`
    : Prisma.empty;
  const followUpCondition = needsFollowUpConditionSql();

  const [reminderGroups, totalCustomers, predictionGroups, needsFollowUpRows, weeklyRows] =
    await Promise.all([
      prisma.reminder.groupBy({
        by: ["status"],
        ...(segment ? { where: { customer: { segment } } } : {}),
        _count: { _all: true },
      }),
      prisma.customer.count(segment ? { where: { segment } } : undefined),
      prisma.priorityPrediction.groupBy({
        by: ["label"],
        ...(segment ? { where: { customer: { segment } } } : {}),
        _count: { _all: true },
      }),
      prisma.$queryRaw<Array<{ total: number }>>(Prisma.sql`
        SELECT COUNT(*)::int AS total
        FROM customers c
        WHERE ${followUpCondition}
        ${segmentJoinSql}
      `),
      prisma.$queryRaw<Array<{ week_start: string; responded: number; no_response: number }>>(
        Prisma.sql`
          SELECT
            to_char(date_trunc('week', r.closed_at AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') AS week_start,
            COUNT(*) FILTER (WHERE r.status = 'RESPONDED')::int AS responded,
            COUNT(*) FILTER (WHERE r.status = 'NO_RESPONSE')::int AS no_response
          FROM reminders r
          JOIN customers c ON c.id = r.customer_id
          WHERE r.status IN ('RESPONDED', 'NO_RESPONSE')
            AND r.closed_at IS NOT NULL
            AND r.closed_at >= ${windowStartUtc}
            AND r.closed_at < ${windowEndUtc}
            ${segmentJoinSql}
          GROUP BY 1
        `,
      ),
    ]);

  const remindersByStatus: Record<ReminderStatus, number> = {
    SCHEDULED: 0,
    SENT: 0,
    RESPONDED: 0,
    NO_RESPONSE: 0,
  };
  for (const row of reminderGroups) {
    remindersByStatus[row.status] = row._count._all;
  }

  const priorityDistribution = {
    HIGH: 0,
    MEDIUM: 0,
    LOW: 0,
    NONE: 0,
  };
  let predictedCount = 0;
  for (const row of predictionGroups) {
    priorityDistribution[row.label] = row._count._all;
    predictedCount += row._count._all;
  }
  priorityDistribution.NONE = Math.max(0, totalCustomers - predictedCount);

  const weeklyMap = new Map<string, { responded: number; noResponse: number }>();
  for (const row of weeklyRows) {
    weeklyMap.set(row.week_start, {
      responded: Number(row.responded),
      noResponse: Number(row.no_response),
    });
  }

  const weeklyResponseRate: WeeklyResponseRateItem[] = weekKeys.map((weekStart) => {
    const counts = weeklyMap.get(weekStart);
    const responded = counts?.responded ?? 0;
    const noResponse = counts?.noResponse ?? 0;
    const total = responded + noResponse;
    return {
      weekStart,
      responded,
      noResponse,
      rate: total === 0 ? null : Number((responded / total).toFixed(4)),
    };
  });

  const needsFollowUp = Number(needsFollowUpRows[0]?.total ?? 0);

  return {
    remindersByStatus,
    priorityDistribution,
    needsFollowUp,
    weeklyResponseRate,
  };
}
