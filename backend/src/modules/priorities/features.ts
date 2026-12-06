import { Prisma, type PrismaClient } from "../../../generated/prisma/client.js";
import type { CustomerFeatures } from "../../lib/ai-client.js";
import { startOfTodayWib, todayWibDateString } from "../customers/customers.service.js";

export type FeatureTarget = string[] | "stale" | "all";

interface RawFeatureRow {
  customer_id: string;
  days_since_last_visit: number | bigint;
  visits_30d: number | bigint;
  visits_90d: number | bigint;
  no_show_rate_90d: number;
  cancel_rate_90d: number;
  reminders_sent_90d: number | bigint;
  response_rate_90d: number;
  consecutive_no_response: number | bigint;
  tenure_days: number | bigint;
}

export async function computeFeatures(
  prisma: PrismaClient,
  target: FeatureTarget,
  asOf: Date = new Date(),
): Promise<Map<string, CustomerFeatures>> {
  if (Array.isArray(target) && target.length === 0) {
    return new Map();
  }

  const w30Start = new Date(asOf.getTime() - 30 * 86_400_000);
  const w90Start = new Date(asOf.getTime() - 90 * 86_400_000);
  const todayStartWib = startOfTodayWib(asOf);
  const asOfWibDate = todayWibDateString(asOf);

  const targetSql =
    target === "all"
      ? Prisma.sql`SELECT c.id, c.joined_at FROM customers c`
      : target === "stale"
        ? Prisma.sql`
            SELECT c.id, c.joined_at
            FROM customers c
            LEFT JOIN priority_predictions pp ON pp.customer_id = c.id
            WHERE pp.customer_id IS NULL
               OR pp.predicted_at < c.history_changed_at
               OR pp.predicted_at < ${todayStartWib}::timestamptz
          `
        : Prisma.sql`
            SELECT c.id, c.joined_at
            FROM customers c
            WHERE c.id = ANY(${target}::uuid[])
          `;

  const rows = await prisma.$queryRaw<RawFeatureRow[]>`
    WITH target_customers AS (
      ${targetSql}
    ),
    booking_agg AS (
      SELECT
        b.customer_id,
        MAX(s.starts_at) FILTER (WHERE b.attendance = 'ATTENDED') AS last_attended_at,
        COUNT(*) FILTER (
          WHERE b.attendance = 'ATTENDED' AND s.starts_at > ${w30Start}::timestamptz
        ) AS visits_30d,
        COUNT(*) FILTER (
          WHERE b.attendance = 'ATTENDED' AND s.starts_at > ${w90Start}::timestamptz
        ) AS att_90,
        COUNT(*) FILTER (
          WHERE b.attendance = 'NO_SHOW' AND s.starts_at > ${w90Start}::timestamptz
        ) AS ns_90,
        COUNT(*) FILTER (
          WHERE b.attendance = 'CANCELLED' AND s.starts_at > ${w90Start}::timestamptz
        ) AS can_90
      FROM bookings b
      JOIN target_customers tc ON tc.id = b.customer_id
      JOIN schedules s ON s.id = b.schedule_id
      WHERE s.starts_at <= ${asOf}::timestamptz
        AND b.attendance IN ('ATTENDED', 'NO_SHOW', 'CANCELLED')
      GROUP BY b.customer_id
    ),
    reminder_90_agg AS (
      SELECT
        r.customer_id,
        COUNT(*) AS reminders_sent_90d,
        COUNT(*) FILTER (
          WHERE r.closed_at IS NOT NULL
            AND r.closed_at <= ${asOf}::timestamptz
            AND r.status = 'RESPONDED'
        ) AS resp_90,
        COUNT(*) FILTER (
          WHERE r.closed_at IS NOT NULL
            AND r.closed_at <= ${asOf}::timestamptz
            AND r.status = 'NO_RESPONSE'
        ) AS nr_90
      FROM reminders r
      JOIN target_customers tc ON tc.id = r.customer_id
      WHERE r.sent_at IS NOT NULL
        AND r.sent_at > ${w90Start}::timestamptz
        AND r.sent_at <= ${asOf}::timestamptz
        AND r.status IN ('SENT', 'RESPONDED', 'NO_RESPONSE')
      GROUP BY r.customer_id
    ),
    closed_ranked AS (
      SELECT
        r.customer_id,
        r.status,
        ROW_NUMBER() OVER (
          PARTITION BY r.customer_id
          ORDER BY r.closed_at DESC, r.id DESC
        ) AS rn
      FROM reminders r
      JOIN target_customers tc ON tc.id = r.customer_id
      WHERE r.closed_at IS NOT NULL
        AND r.closed_at <= ${asOf}::timestamptz
        AND r.status IN ('RESPONDED', 'NO_RESPONSE')
    ),
    consec_agg AS (
      SELECT
        customer_id,
        COALESCE(MIN(rn) FILTER (WHERE status = 'RESPONDED') - 1, COUNT(*)) AS consecutive_no_response
      FROM closed_ranked
      GROUP BY customer_id
    )
    SELECT
      tc.id AS customer_id,
      LEAST(
        365,
        GREATEST(
          0,
          CASE
            WHEN ba.last_attended_at IS NOT NULL THEN
              FLOOR(EXTRACT(EPOCH FROM (${asOf}::timestamptz - ba.last_attended_at)) / 86400.0)::int
            ELSE
              GREATEST(0, (${asOfWibDate}::date - tc.joined_at))::int
          END
        )
      )::int AS days_since_last_visit,
      COALESCE(ba.visits_30d, 0)::int AS visits_30d,
      COALESCE(ba.att_90, 0)::int AS visits_90d,
      CASE
        WHEN COALESCE(ba.att_90, 0) + COALESCE(ba.ns_90, 0) > 0 THEN
          COALESCE(ba.ns_90, 0)::double precision / (COALESCE(ba.att_90, 0) + COALESCE(ba.ns_90, 0))
        ELSE 0.0
      END AS no_show_rate_90d,
      CASE
        WHEN COALESCE(ba.att_90, 0) + COALESCE(ba.ns_90, 0) + COALESCE(ba.can_90, 0) > 0 THEN
          COALESCE(ba.can_90, 0)::double precision / (COALESCE(ba.att_90, 0) + COALESCE(ba.ns_90, 0) + COALESCE(ba.can_90, 0))
        ELSE 0.0
      END AS cancel_rate_90d,
      COALESCE(ra.reminders_sent_90d, 0)::int AS reminders_sent_90d,
      CASE
        WHEN COALESCE(ra.resp_90, 0) + COALESCE(ra.nr_90, 0) > 0 THEN
          COALESCE(ra.resp_90, 0)::double precision / (COALESCE(ra.resp_90, 0) + COALESCE(ra.nr_90, 0))
        ELSE 0.0
      END AS response_rate_90d,
      COALESCE(ca.consecutive_no_response, 0)::int AS consecutive_no_response,
      GREATEST(0, (${asOfWibDate}::date - tc.joined_at))::int AS tenure_days
    FROM target_customers tc
    LEFT JOIN booking_agg ba ON ba.customer_id = tc.id
    LEFT JOIN reminder_90_agg ra ON ra.customer_id = tc.id
    LEFT JOIN consec_agg ca ON ca.customer_id = tc.id
  `;

  const result = new Map<string, CustomerFeatures>();
  for (const row of rows) {
    result.set(row.customer_id, {
      days_since_last_visit: Number(row.days_since_last_visit),
      visits_30d: Number(row.visits_30d),
      visits_90d: Number(row.visits_90d),
      no_show_rate_90d: Number(row.no_show_rate_90d),
      cancel_rate_90d: Number(row.cancel_rate_90d),
      reminders_sent_90d: Number(row.reminders_sent_90d),
      response_rate_90d: Number(row.response_rate_90d),
      consecutive_no_response: Number(row.consecutive_no_response),
      tenure_days: Number(row.tenure_days),
    });
  }
  return result;
}
