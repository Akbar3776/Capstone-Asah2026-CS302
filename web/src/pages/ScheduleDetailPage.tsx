import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { SEGMENT_LABELS } from "../api/customers.ts";
import { usePriorityRefresh } from "../api/priorities.ts";
import {
  SESSION_TYPE_LABELS,
  getScheduleDetail,
  removeScheduleParticipant,
  updateBookingAttendance,
  type AttendanceStatus,
  type ScheduleParticipant,
} from "../api/schedules.ts";
import { AddParticipant } from "../components/AddParticipant.tsx";
import { AppShell } from "../components/AppShell.tsx";
import { PriorityBadge } from "../components/PriorityBadge.tsx";
import { Button, ConfirmDialog, EmptyState, ErrorState, Skeleton } from "../components/ui.tsx";
import { ApiError } from "../lib/api.ts";
import { formatTanggalJam } from "../lib/format.ts";

const PRIORITY_RANK = {
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
} as const;

const REMINDER_STATUS_LABELS: Record<string, string> = {
  SCHEDULED: "Terjadwal",
  SENT: "Terkirim",
  RESPONDED: "Direspons",
  NO_RESPONSE: "Tidak Merespons",
};

function sortParticipants(participants: ScheduleParticipant[]): ScheduleParticipant[] {
  return [...participants].sort((a, b) => {
    const rankA = a.priority ? PRIORITY_RANK[a.priority.label] : 0;
    const rankB = b.priority ? PRIORITY_RANK[b.priority.label] : 0;
    if (rankA !== rankB) {
      return rankB - rankA;
    }
    const probA = a.priority?.probabilities.HIGH ?? -1;
    const probB = b.priority?.probabilities.HIGH ?? -1;
    if (probA !== probB) {
      return probB - probA;
    }
    return a.customer.name.localeCompare(b.customer.name, "id");
  });
}

export function ScheduleDetailPage() {
  const { id = "" } = useParams();
  const queryClient = useQueryClient();
  const [removingParticipant, setRemovingParticipant] = useState<ScheduleParticipant | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const priorityRefresh = usePriorityRefresh([["schedule", id]]);

  const query = useQuery({
    queryKey: ["schedule", id],
    queryFn: () => getScheduleDetail(id),
    enabled: Boolean(id),
  });

  const attendanceMutation = useMutation({
    mutationFn: ({ bookingId, attendance }: { bookingId: string; attendance: AttendanceStatus }) =>
      updateBookingAttendance(bookingId, attendance),
    onSuccess: async () => {
      setActionError(null);
      await queryClient.invalidateQueries({ queryKey: ["schedule", id] });
    },
    onError: (err: unknown) => {
      setActionError(err instanceof ApiError ? err.message : "Gagal memperbarui kehadiran.");
    },
  });

  const removeMutation = useMutation({
    mutationFn: (customerId: string) => removeScheduleParticipant(id, customerId),
    onSuccess: async () => {
      setRemovingParticipant(null);
      setActionError(null);
      await queryClient.invalidateQueries({ queryKey: ["schedule", id] });
      await queryClient.invalidateQueries({ queryKey: ["schedules"] });
    },
    onError: (err: unknown) => {
      setRemovingParticipant(null);
      setActionError(err instanceof ApiError ? err.message : "Gagal mengeluarkan peserta.");
    },
  });

  if (query.isLoading) {
    return (
      <AppShell>
        <div className="space-y-4 rounded-xl border border-border bg-white p-6">
          <Skeleton className="h-7 w-1/3" />
          <Skeleton className="h-5 w-1/2" />
          <Skeleton className="h-32 w-full" />
        </div>
      </AppShell>
    );
  }

  if (query.isError || !query.data) {
    return (
      <AppShell>
        <ErrorState
          message={query.error instanceof Error ? query.error.message : "Jadwal tidak ditemukan."}
          onRetry={() => {
            void query.refetch();
          }}
        />
      </AppShell>
    );
  }

  const { schedule, participants } = query.data;
  const sortedParticipants = sortParticipants(participants);
  const hasStarted = new Date(schedule.startsAt).getTime() <= new Date().getTime();

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="rounded-xl border border-border bg-white p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <Link to="/" className="text-xs font-medium text-primary hover:underline">
                ← Kembali ke Jadwal
              </Link>
              <h1 className="mt-2 text-2xl font-bold text-text">{schedule.className}</h1>
              <p className="mt-1 text-sm text-muted">
                {formatTanggalJam(schedule.startsAt)} · {SESSION_TYPE_LABELS[schedule.sessionType]}
                {" · "}
                {schedule.durationMinutes} menit
              </p>
              <p className="mt-1 text-sm text-muted">
                {[
                  schedule.coachName ? `Pelatih: ${schedule.coachName}` : null,
                  schedule.location ? `Lokasi: ${schedule.location}` : null,
                  schedule.capacity !== null
                    ? `Kapasitas: ${sortedParticipants.length} / ${schedule.capacity}`
                    : `Peserta: ${sortedParticipants.length}`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
          </div>
        </div>

        <AddParticipant
          scheduleId={schedule.id}
          enrolledCustomerIds={sortedParticipants.map((p) => p.customer.id)}
          disabled={hasStarted}
        />

        {actionError ? (
          <div
            role="alert"
            className="rounded-lg border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger"
          >
            {actionError}
          </div>
        ) : null}

        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-text">Daftar Peserta</h2>
            <Button
              type="button"
              variant="secondary"
              disabled={priorityRefresh.isRefreshing}
              onClick={() => priorityRefresh.triggerRefresh()}
            >
              {priorityRefresh.isRefreshing ? "Memuat ulang…" : "Muat ulang prioritas"}
            </Button>
          </div>
          <div aria-live="polite" className="text-xs text-muted">
            {priorityRefresh.statusMessage}
          </div>
          {priorityRefresh.unavailableMessage ? (
            <div
              role="status"
              className="rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-text"
            >
              {priorityRefresh.unavailableMessage}
            </div>
          ) : null}
          {sortedParticipants.length === 0 ? (
            <EmptyState
              title="Belum ada peserta"
              description="Cari customer di atas untuk menambahkannya ke jadwal ini."
            />
          ) : (
            <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-white">
              {sortedParticipants.map((participant) => {
                const latestReminder = participant.reminders[0];
                return (
                  <div
                    key={participant.bookingId}
                    className="flex flex-wrap items-center justify-between gap-4 p-4"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          to={`/customers/${participant.customer.id}`}
                          className="font-semibold text-primary hover:underline"
                        >
                          {participant.customer.name}
                        </Link>
                        <PriorityBadge priority={participant.priority} />
                      </div>
                      <p className="text-xs text-muted">
                        {SEGMENT_LABELS[participant.customer.segment]} · {participant.customer.phone}
                        {latestReminder
                          ? ` · Reminder: ${
                              REMINDER_STATUS_LABELS[latestReminder.status] ?? latestReminder.status
                            }`
                          : " · Belum ada reminder"}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label={`Kehadiran ${participant.customer.name}`}
                        value={participant.attendance}
                        disabled={attendanceMutation.isPending}
                        onChange={(e) =>
                          attendanceMutation.mutate({
                            bookingId: participant.bookingId,
                            attendance: e.target.value as AttendanceStatus,
                          })
                        }
                        className="rounded-lg border border-border bg-white px-2.5 py-1.5 text-xs text-text"
                      >
                        <option value="BOOKED">Terdaftar</option>
                        {hasStarted ? <option value="ATTENDED">Hadir</option> : null}
                        {hasStarted ? <option value="NO_SHOW">Tidak Hadir</option> : null}
                        <option value="CANCELLED">Dibatalkan</option>
                      </select>

                      {latestReminder ? (
                        <Link
                          to={`/reminders/${latestReminder.id}`}
                          className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-primary hover:bg-surface"
                        >
                          Buka reminder
                        </Link>
                      ) : null}

                      <Button
                        variant="danger"
                        className="px-3 py-1.5 text-xs"
                        onClick={() => setRemovingParticipant(participant)}
                      >
                        Keluarkan
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={Boolean(removingParticipant)}
        title="Keluarkan peserta?"
        message={`Keluarkan ${removingParticipant?.customer.name ?? "peserta"} dari jadwal ini dan hapus reminder terjadwalnya?`}
        confirmLabel="Keluarkan"
        danger
        loading={removeMutation.isPending}
        onConfirm={() => {
          if (removingParticipant) {
            removeMutation.mutate(removingParticipant.customer.id);
          }
        }}
        onCancel={() => setRemovingParticipant(null)}
      />
    </AppShell>
  );
}
