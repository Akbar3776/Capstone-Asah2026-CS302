import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import {
  SESSION_TYPE_LABELS,
  deleteSchedule,
  listSchedules,
  type ScheduleRecord,
} from "../api/schedules.ts";
import { AppShell } from "../components/AppShell.tsx";
import { ScheduleForm } from "../components/ScheduleForm.tsx";
import { Button, ConfirmDialog, EmptyState, ErrorState, Skeleton } from "../components/ui.tsx";
import { ApiError } from "../lib/api.ts";
import { formatJam, formatTanggal, toDateKeyWib } from "../lib/format.ts";

interface ScheduleGroup {
  dateKey: string;
  heading: string;
  items: ScheduleRecord[];
}

function groupSchedulesByDate(items: ScheduleRecord[]): ScheduleGroup[] {
  const groups: ScheduleGroup[] = [];
  const byKey = new Map<string, ScheduleGroup>();

  for (const item of items) {
    const dateKey = toDateKeyWib(item.startsAt);
    let group = byKey.get(dateKey);
    if (!group) {
      group = {
        dateKey,
        heading: formatTanggal(item.startsAt),
        items: [],
      };
      byKey.set(dateKey, group);
      groups.push(group);
    }
    group.items.push(item);
  }

  return groups;
}

export function SchedulesPage() {
  const queryClient = useQueryClient();
  const [showPast, setShowPast] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<ScheduleRecord | null>(null);
  const [deletingSchedule, setDeletingSchedule] = useState<ScheduleRecord | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ["schedules", { showPast }],
    queryFn: () =>
      listSchedules(showPast ? { from: "1970-01-01T00:00:00.000Z" } : {}),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteSchedule(id),
    onSuccess: async () => {
      setDeletingSchedule(null);
      setActionError(null);
      await queryClient.invalidateQueries({ queryKey: ["schedules"] });
    },
    onError: (err: unknown) => {
      setDeletingSchedule(null);
      setActionError(err instanceof ApiError ? err.message : "Gagal menghapus jadwal.");
    },
  });

  function openCreate() {
    setActionError(null);
    setEditingSchedule(null);
    setFormOpen(true);
  }

  function openEdit(item: ScheduleRecord) {
    setActionError(null);
    setEditingSchedule(item);
    setFormOpen(true);
  }

  const groups = groupSchedulesByDate(query.data?.data ?? []);

  return (
    <AppShell>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-text">Jadwal Mendatang</h1>
            <p className="mt-1 text-sm text-muted">
              Kelola jadwal kelas dan pantau daftar peserta beserta status reminder.
            </p>
          </div>
          <Button type="button" onClick={openCreate}>
            Tambah jadwal
          </Button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-white px-4 py-3">
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-text">
            <input
              type="checkbox"
              checked={showPast}
              onChange={(e) => setShowPast(e.target.checked)}
              className="h-4 w-4 rounded border-border"
            />
            <span>Tampilkan yang sudah lewat</span>
          </label>
        </div>

        {actionError ? (
          <div
            role="alert"
            className="rounded-lg border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger"
          >
            {actionError}
          </div>
        ) : null}

        {query.isLoading ? (
          <div className="space-y-3 rounded-xl border border-border bg-white p-4">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : query.isError ? (
          <ErrorState
            message={query.error instanceof Error ? query.error.message : "Gagal memuat jadwal."}
            onRetry={() => {
              void query.refetch();
            }}
          />
        ) : groups.length === 0 ? (
          <EmptyState
            title="Belum ada jadwal"
            description="Tambahkan jadwal sesi atau group class untuk mulai mengelola peserta dan reminder."
            action={
              <Button type="button" onClick={openCreate}>
                Tambah jadwal
              </Button>
            }
          />
        ) : (
          <div className="space-y-6">
            {groups.map((group) => (
              <section key={group.dateKey} className="space-y-2">
                <h2 className="text-base font-bold text-text">{group.heading}</h2>
                <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-white">
                  {group.items.map((item) => {
                    const countText =
                      item.capacity !== null
                        ? `${item.participantCount ?? 0} / ${item.capacity} peserta`
                        : `${item.participantCount ?? 0} peserta`;
                    return (
                      <div
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-4 p-4"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded bg-surface px-2 py-0.5 text-xs font-semibold text-text">
                              {formatJam(item.startsAt)} WIB
                            </span>
                            <Link
                              to={`/schedules/${item.id}`}
                              className="font-semibold text-primary hover:underline"
                            >
                              {item.className}
                            </Link>
                            <span className="rounded-full border border-border px-2 py-0.5 text-xs text-muted">
                              {SESSION_TYPE_LABELS[item.sessionType]}
                            </span>
                          </div>
                          <p className="text-xs text-muted">
                            {[item.coachName, item.location, `${item.durationMinutes} menit`, countText]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          <Button
                            variant="secondary"
                            aria-label={`Ubah ${item.className}`}
                            className="px-3 py-1.5 text-xs"
                            onClick={() => openEdit(item)}
                          >
                            Ubah
                          </Button>
                          <Button
                            variant="danger"
                            aria-label={`Hapus ${item.className}`}
                            className="px-3 py-1.5 text-xs"
                            onClick={() => setDeletingSchedule(item)}
                          >
                            Hapus
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>

      <ScheduleForm
        key={editingSchedule?.id ?? (formOpen ? "new-open" : "new-closed")}
        open={formOpen}
        schedule={editingSchedule}
        onClose={() => {
          setFormOpen(false);
          setEditingSchedule(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(deletingSchedule)}
        title="Hapus jadwal?"
        message="Menghapus jadwal juga akan menghapus daftar peserta dan reminder terjadwal di dalamnya."
        confirmLabel="Hapus"
        danger
        loading={deleteMutation.isPending}
        onConfirm={() => {
          if (deletingSchedule) {
            deleteMutation.mutate(deletingSchedule.id);
          }
        }}
        onCancel={() => setDeletingSchedule(null)}
      />
    </AppShell>
  );
}
