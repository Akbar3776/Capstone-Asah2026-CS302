import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { Link, useParams } from "react-router-dom";
import { SEGMENT_LABELS, getCustomerDetail } from "../api/customers.ts";
import { refreshPriorities } from "../api/priorities.ts";
import { REMINDER_STATUS_LABELS, REMINDER_TYPE_LABELS } from "../api/reminders.ts";
import { AppShell } from "../components/AppShell.tsx";
import { PriorityBadge } from "../components/PriorityBadge.tsx";
import { StatusTimeline } from "../components/StatusTimeline.tsx";
import { EmptyState, ErrorState, Skeleton } from "../components/ui.tsx";
import { ApiError } from "../lib/api.ts";
import { formatTanggal, formatTanggalJam } from "../lib/format.ts";

const ATTENDANCE_LABELS: Record<string, string> = {
  BOOKED: "Terdaftar",
  ATTENDED: "Hadir",
  NO_SHOW: "Tidak Hadir",
  CANCELLED: "Dibatalkan",
};

function formatPercent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

export function CustomerDetailPage() {
  const { id = "" } = useParams();
  const queryClient = useQueryClient();
  const autoRefreshedCustomerIdRef = useRef<string | null>(null);
  const query = useQuery({
    queryKey: ["customer", id],
    queryFn: () => getCustomerDetail(id),
    enabled: Boolean(id),
  });

  const detailPriority = query.data?.priority;
  const hasTopFactors = Boolean(detailPriority?.topFactors && detailPriority.topFactors.length > 0);
  const needsExplainRefresh = Boolean(
    id &&
      query.data &&
      (!detailPriority || detailPriority.isStale || !hasTopFactors),
  );

  useEffect(() => {
    if (!needsExplainRefresh || autoRefreshedCustomerIdRef.current === id) {
      return;
    }
    autoRefreshedCustomerIdRef.current = id;
    void refreshPriorities({ customerIds: [id], force: true })
      .then((res) => {
        if (res.updated > 0) {
          return queryClient.invalidateQueries({ queryKey: ["customer", id] });
        }
        return undefined;
      })
      .catch(() => {
        // Kegagalan refresh latar belakang tidak menimpa data detail customer yang sudah tampil
      });
  }, [id, needsExplainRefresh, queryClient]);

  if (query.isLoading) {
    return (
      <AppShell>
        <div className="space-y-4 rounded-xl border border-border bg-white p-6">
          <Skeleton className="h-7 w-1/3" />
          <Skeleton className="h-32 w-full" />
        </div>
      </AppShell>
    );
  }

  if (query.isError || !query.data) {
    const isNotFound = query.error instanceof ApiError && query.error.status === 404;
    return (
      <AppShell>
        <div className="space-y-4">
          <Link to="/customers" className="text-xs font-medium text-primary hover:underline">
            ← Kembali ke Daftar Customer
          </Link>
          {isNotFound ? (
            <EmptyState
              title="Customer tidak ditemukan"
              description="Data customer tidak tersedia atau sudah dihapus."
            />
          ) : (
            <ErrorState
              message={
                query.error instanceof Error ? query.error.message : "Gagal memuat detail customer."
              }
              onRetry={() => {
                void query.refetch();
              }}
            />
          )}
        </div>
      </AppShell>
    );
  }

  const { customer, priority, upcomingSchedules, bookings, reminders } = query.data;
  const features = priority?.features;

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Link to="/customers" className="text-xs font-medium text-primary hover:underline">
              ← Kembali ke Daftar Customer
            </Link>
            <h1 className="mt-1 text-2xl font-bold text-text">{customer.name}</h1>
          </div>
          <Link
            to={`/reminders?new=1&customerId=${customer.id}`}
            className="inline-flex items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:opacity-95"
          >
            Buat reminder follow-up
          </Link>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <section className="rounded-xl border border-border bg-white p-5">
            <h2 className="text-lg font-bold text-text">Profil Customer</h2>
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-xs text-muted">Segmen</dt>
                <dd className="font-medium text-text">{SEGMENT_LABELS[customer.segment]}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Telepon</dt>
                <dd className="font-medium text-text">{customer.phone}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Sisa sesi</dt>
                <dd className="font-medium text-text">{customer.remainingSessions}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Bergabung</dt>
                <dd className="font-medium text-text">{formatTanggal(customer.joinedAt)}</dd>
              </div>
            </dl>
          </section>

          <section className="rounded-xl border border-border bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-text">Prioritas Follow-up</h2>
              <PriorityBadge priority={priority} />
            </div>
            <p className="mt-1 text-xs text-muted">Ini rekomendasi, bukan keputusan otomatis.</p>

            {priority ? (
              <div className="mt-4 space-y-4">
                <div className="grid grid-cols-3 gap-2 rounded-lg bg-surface p-3 text-center text-xs">
                  <div>
                    <div className="text-muted">Tinggi</div>
                    <div className="mt-0.5 text-sm font-bold text-priority-high">
                      {formatPercent(priority.probabilities.HIGH)}
                    </div>
                  </div>
                  <div>
                    <div className="text-muted">Sedang</div>
                    <div className="mt-0.5 text-sm font-bold text-priority-medium">
                      {formatPercent(priority.probabilities.MEDIUM)}
                    </div>
                  </div>
                  <div>
                    <div className="text-muted">Rendah</div>
                    <div className="mt-0.5 text-sm font-bold text-priority-low">
                      {formatPercent(priority.probabilities.LOW)}
                    </div>
                  </div>
                </div>

                {features ? (
                  <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
                    <div>
                      <dt className="text-muted">Hari sejak kunjungan</dt>
                      <dd className="font-semibold text-text">
                        {features.days_since_last_visit ?? 0} hari
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">Kunjungan 30 hari</dt>
                      <dd className="font-semibold text-text">{features.visits_30d ?? 0}</dd>
                    </div>
                    <div>
                      <dt className="text-muted">Kunjungan 90 hari</dt>
                      <dd className="font-semibold text-text">{features.visits_90d ?? 0}</dd>
                    </div>
                    <div>
                      <dt className="text-muted">Tingkat respons 90h</dt>
                      <dd className="font-semibold text-text">
                        {formatPercent(features.response_rate_90d ?? 0)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">Tanpa respons beruntun</dt>
                      <dd className="font-semibold text-text">
                        {features.consecutive_no_response ?? 0}
                      </dd>
                    </div>
                  </dl>
                ) : null}

                {priority.topFactors && priority.topFactors.length > 0 ? (
                  <div className="space-y-1.5">
                    <h3 className="text-xs font-semibold uppercase text-muted">
                      Faktor alasan prioritas
                    </h3>
                    <ul
                      aria-label="Faktor alasan prioritas"
                      className="space-y-1 text-xs text-text"
                    >
                      {priority.topFactors.map((factor) => (
                        <li key={factor.feature} className="flex items-start gap-1.5">
                          <span aria-hidden="true" className="font-semibold text-muted">
                            {factor.direction === "up" ? "↑" : "↓"}
                          </span>
                          <span>{factor.text}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <p className="text-xs text-muted">
                  Diprediksi: {formatTanggalJam(priority.predictedAt)}
                </p>
              </div>
            ) : (
              <p className="mt-4 text-sm text-muted">Belum ada skor prioritas untuk customer ini.</p>
            )}
          </section>

          <section className="rounded-xl border border-border bg-white p-5">
            <h2 className="text-lg font-bold text-text">Jadwal Mendatang</h2>
            {upcomingSchedules.length === 0 ? (
              <p className="mt-3 text-sm text-muted">Belum ada jadwal mendatang</p>
            ) : (
              <ul className="mt-3 divide-y divide-border">
                {upcomingSchedules.map((item) => (
                  <li key={item.bookingId} className="py-2.5 text-sm">
                    <Link
                      to={`/schedules/${item.schedule.id}`}
                      className="font-semibold text-primary hover:underline"
                    >
                      {item.schedule.className}
                    </Link>
                    <div className="text-xs text-muted">
                      {formatTanggalJam(item.schedule.startsAt)} ·{" "}
                      {ATTENDANCE_LABELS[item.attendance] ?? item.attendance}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-xl border border-border bg-white p-5">
            <h2 className="text-lg font-bold text-text">Histori Kehadiran</h2>
            {bookings.length === 0 ? (
              <p className="mt-3 text-sm text-muted">Belum ada histori kehadiran</p>
            ) : (
              <ul className="mt-3 divide-y divide-border">
                {bookings.map((item) => (
                  <li
                    key={item.bookingId}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                  >
                    <div>
                      <div className="font-medium text-text">{item.className}</div>
                      <div className="text-xs text-muted">{formatTanggalJam(item.startsAt)}</div>
                    </div>
                    <span className="rounded-full border border-border px-2.5 py-0.5 text-xs text-muted">
                      {ATTENDANCE_LABELS[item.attendance] ?? item.attendance}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <section className="rounded-xl border border-border bg-white p-5">
          <h2 className="text-lg font-bold text-text">Riwayat Reminder</h2>
          {reminders.length === 0 ? (
            <p className="mt-3 text-sm text-muted">Belum ada reminder</p>
          ) : (
            <div className="mt-4 space-y-4">
              {reminders.map((rem) => (
                <div key={rem.id} className="rounded-lg border border-border p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-semibold text-text">
                        {REMINDER_TYPE_LABELS[rem.type]}
                      </span>
                      <span className="rounded-full border border-border bg-surface px-2 py-0.5 text-xs">
                        {REMINDER_STATUS_LABELS[rem.status]}
                      </span>
                      <span className="text-xs text-muted">
                        {rem.schedule.className} · {rem.schedule.date} {rem.schedule.time} WIB
                      </span>
                    </div>
                    <Link
                      to={`/reminders/${rem.id}`}
                      className="text-xs font-semibold text-primary hover:underline"
                    >
                      Buka reminder
                    </Link>
                  </div>
                  {rem.events.length > 0 ? (
                    <div className="mt-3">
                      <StatusTimeline events={rem.events} />
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
