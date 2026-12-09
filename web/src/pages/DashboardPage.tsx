import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { SEGMENT_LABELS, type Segment } from "../api/customers.ts";
import { getDashboardSummary } from "../api/dashboard.ts";
import { AppShell } from "../components/AppShell.tsx";
import { ErrorState, Skeleton } from "../components/ui.tsx";

const SEGMENT_KEYS: readonly Segment[] = ["LANSIA", "IBU", "MENENGAH_ATAS", "UMUM"];

function parseSegmentParam(raw: string | null): Segment | "" {
  if (raw && (SEGMENT_KEYS as readonly string[]).includes(raw)) {
    return raw as Segment;
  }
  return "";
}

const STATUS_CARDS = [
  { key: "SCHEDULED", label: "Terjadwal", tone: "border-slate-300 bg-slate-50 text-slate-900" },
  { key: "SENT", label: "Terkirim", tone: "border-blue-300 bg-blue-50 text-blue-900" },
  { key: "RESPONDED", label: "Direspons", tone: "border-emerald-300 bg-emerald-50 text-emerald-900" },
  { key: "NO_RESPONSE", label: "Tidak Merespons", tone: "border-amber-300 bg-amber-50 text-amber-900" },
] as const;

const PRIORITY_ROWS = [
  { key: "HIGH", label: "Tinggi", barClass: "bg-priority-high", textClass: "text-priority-high" },
  { key: "MEDIUM", label: "Sedang", barClass: "bg-priority-medium", textClass: "text-priority-medium" },
  { key: "LOW", label: "Rendah", barClass: "bg-priority-low", textClass: "text-priority-low" },
  { key: "NONE", label: "Belum ada", barClass: "bg-slate-400", textClass: "text-muted" },
] as const;

const weekDateFormatter = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  day: "numeric",
  month: "short",
  year: "numeric",
});

function getDateParts(date: Date): { day: string; month: string; year: string } {
  const map: Record<string, string> = {};
  for (const part of weekDateFormatter.formatToParts(date)) {
    map[part.type] = part.value;
  }
  return {
    day: map.day ?? "",
    month: map.month ?? "",
    year: map.year ?? "",
  };
}

function formatWeekRangeLabel(weekStartYmd: string): string {
  const start = new Date(`${weekStartYmd}T00:00:00.000+07:00`);
  if (Number.isNaN(start.getTime())) {
    return weekStartYmd;
  }
  const end = new Date(start.getTime() + 6 * 24 * 60 * 60 * 1000);
  const startParts = getDateParts(start);
  const endParts = getDateParts(end);

  if (startParts.month === endParts.month && startParts.year === endParts.year) {
    return `Pekan ${startParts.day}–${endParts.day} ${endParts.month} ${endParts.year}`;
  }
  if (startParts.year === endParts.year) {
    return `Pekan ${startParts.day} ${startParts.month}–${endParts.day} ${endParts.month} ${endParts.year}`;
  }
  return `Pekan ${startParts.day} ${startParts.month} ${startParts.year}–${endParts.day} ${endParts.month} ${endParts.year}`;
}

export function DashboardPage() {
  const [weeks, setWeeks] = useState(8);
  const [searchParams, setSearchParams] = useSearchParams();
  const segment = parseSegmentParam(searchParams.get("segment"));

  const query = useQuery({
    queryKey: ["dashboard", "summary", weeks, segment],
    queryFn: () => getDashboardSummary(weeks, segment),
  });

  function handleSegmentChange(nextValue: string) {
    const next = new URLSearchParams(searchParams);
    if (nextValue) {
      next.set("segment", nextValue);
    } else {
      next.delete("segment");
    }
    setSearchParams(next);
  }

  const followUpHref = segment
    ? `/customers?needsFollowUp=true&segment=${segment}`
    : "/customers?needsFollowUp=true";

  const totalCustomers = query.data
    ? query.data.priorityDistribution.HIGH +
      query.data.priorityDistribution.MEDIUM +
      query.data.priorityDistribution.LOW +
      query.data.priorityDistribution.NONE
    : 0;

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-text">Dashboard Ringkasan</h1>
          <p className="mt-1 text-sm text-muted">
            Ringkasan status reminder, distribusi prioritas follow-up, dan tingkat respons mingguan.
          </p>
        </div>

        {query.isLoading ? (
          <div className="space-y-4 rounded-xl border border-border bg-white p-6">
            <Skeleton className="h-6 w-1/3" />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-20 w-full" />
            </div>
            <Skeleton className="h-32 w-full" />
          </div>
        ) : query.isError || !query.data ? (
          <ErrorState
            message={query.error instanceof Error ? query.error.message : "Gagal memuat ringkasan."}
            onRetry={() => {
              void query.refetch();
            }}
          />
        ) : (
          <div className="space-y-6">
            <section className="rounded-xl border border-border bg-white p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-lg font-bold text-text">Ringkasan Status Reminder</h2>
                <span className="text-xs text-muted">Semua waktu</span>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {STATUS_CARDS.map((card) => (
                  <div
                    key={card.key}
                    className={`rounded-xl border p-4 ${card.tone}`}
                  >
                    <div className="text-xs font-medium">{card.label}</div>
                    <div className="mt-1 text-2xl font-bold">
                      {query.data.remindersByStatus[card.key]}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-xl border border-amber-300 bg-amber-50 p-5">
              <Link
                to={followUpHref}
                className="flex flex-wrap items-center justify-between gap-3 text-amber-950 transition-opacity hover:opacity-85"
              >
                <div>
                  <h2 className="text-sm font-bold">Perlu follow-up</h2>
                  <p className="mt-0.5 text-xs text-amber-900">
                    Customer dengan reminder tertutup terakhir Tidak Merespons — lihat daftar
                  </p>
                </div>
                <span className="text-2xl font-bold">{query.data.needsFollowUp ?? 0}</span>
              </Link>
            </section>

            <section className="rounded-xl border border-border bg-white p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-lg font-bold text-text">Distribusi Prioritas Customer</h2>
                <span className="text-xs text-muted">Total customer: {totalCustomers}</span>
              </div>
              <div className="mt-4 space-y-3">
                {PRIORITY_ROWS.map((row) => {
                  const count = query.data.priorityDistribution[row.key];
                  const pct = totalCustomers > 0 ? Math.round((count / totalCustomers) * 100) : 0;
                  return (
                    <div key={row.key} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <span className={`font-semibold ${row.textClass}`}>{row.label}</span>
                        <span className="font-medium text-text">
                          {count} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface">
                        <div
                          className={`h-full rounded-full ${row.barClass}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="rounded-xl border border-border bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-text">Tingkat Respons per Minggu</h2>
                  <p className="mt-1 text-xs text-muted">
                    Dihitung mulai Senin WIB dari reminder yang selesai (Direspons vs Tidak Merespons).
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-2">
                    <label htmlFor="dashboard-segment" className="text-xs font-medium text-muted">
                      Segmen
                    </label>
                    <select
                      id="dashboard-segment"
                      value={segment}
                      onChange={(e) => handleSegmentChange(e.target.value)}
                      className="rounded-lg border border-border bg-white px-3 py-2 text-sm text-text"
                    >
                      <option value="">Semua segmen</option>
                      {SEGMENT_KEYS.map((key) => (
                        <option key={key} value={key}>
                          {SEGMENT_LABELS[key]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-2">
                    <label htmlFor="dashboard-weeks" className="text-xs font-medium text-muted">
                      Rentang waktu
                    </label>
                    <select
                      id="dashboard-weeks"
                      value={weeks}
                      onChange={(e) => setWeeks(Number(e.target.value))}
                      className="rounded-lg border border-border bg-white px-3 py-2 text-sm text-text"
                    >
                      <option value={4}>4 minggu</option>
                      <option value={8}>8 minggu</option>
                      <option value={12}>12 minggu</option>
                      <option value={26}>26 minggu</option>
                    </select>
                  </div>
                </div>
              </div>
              <div className="mt-4 divide-y divide-border">
                {query.data.weeklyResponseRate.map((item) => {
                  const total = item.responded + item.noResponse;
                  const pct = item.rate === null ? null : Math.round(item.rate * 100);
                  return (
                    <div key={item.weekStart} className="space-y-1.5 py-3">
                      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                        <span className="font-medium text-text">
                          {formatWeekRangeLabel(item.weekStart)}
                        </span>
                        <div className="flex items-center gap-3">
                          <span className="text-xs text-muted">
                            {item.responded} / {total} direspons
                          </span>
                          <span className="min-w-[3rem] text-right font-bold text-text">
                            {pct === null ? "—" : `${pct}%`}
                          </span>
                        </div>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-surface">
                        <div
                          className="h-full rounded-full bg-primary"
                          style={{ width: `${pct ?? 0}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}
      </div>
    </AppShell>
  );
}
