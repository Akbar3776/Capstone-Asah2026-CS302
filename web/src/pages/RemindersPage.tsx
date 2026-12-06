import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { getCustomerDetail, listCustomers, SEGMENT_LABELS } from "../api/customers.ts";
import {
  REMINDER_STATUS_LABELS,
  REMINDER_TYPE_LABELS,
  createReminder,
  deleteReminder,
  listReminders,
  type ReminderListItem,
  type ReminderStatus,
  type ReminderType,
} from "../api/reminders.ts";
import { AppShell } from "../components/AppShell.tsx";
import { SchedulePicker } from "../components/SchedulePicker.tsx";
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Pagination,
  Skeleton,
} from "../components/ui.tsx";
import { ApiError } from "../lib/api.ts";
import { formatTanggalJam, toDateKeyWib } from "../lib/format.ts";

const STATUS_TABS: Array<{ value: ReminderStatus | ""; label: string }> = [
  { value: "", label: "Semua" },
  { value: "SCHEDULED", label: "Terjadwal" },
  { value: "SENT", label: "Terkirim" },
  { value: "RESPONDED", label: "Direspons" },
  { value: "NO_RESPONSE", label: "Tidak Merespons" },
];

const STATUS_STYLE: Record<ReminderStatus, { icon: string; classes: string }> = {
  SCHEDULED: { icon: "◷", classes: "border-slate-300 bg-slate-100 text-slate-800" },
  SENT: { icon: "↗", classes: "border-blue-300 bg-blue-50 text-blue-800" },
  RESPONDED: { icon: "✓", classes: "border-emerald-300 bg-emerald-50 text-emerald-800" },
  NO_RESPONSE: { icon: "!", classes: "border-amber-300 bg-amber-50 text-amber-800" },
};

function ReminderStatusBadge({ status }: { status: ReminderStatus }) {
  const cfg = STATUS_STYLE[status];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${cfg.classes}`}
    >
      <span aria-hidden="true">{cfg.icon}</span>
      <span>{REMINDER_STATUS_LABELS[status]}</span>
    </span>
  );
}

interface CreateReminderDialogProps {
  open: boolean;
  initialCustomerId: string;
  onClose: () => void;
}

function CreateReminderDialog({ open, initialCustomerId, onClose }: CreateReminderDialogProps) {
  const queryClient = useQueryClient();
  const [customerId, setCustomerId] = useState(initialCustomerId);
  const [selectedCustomer, setSelectedCustomer] = useState<{
    id: string;
    name: string;
    phone: string;
  } | null>(null);
  const [customerSearch, setCustomerSearch] = useState("");
  const [scheduleId, setScheduleId] = useState("");
  const [type, setType] = useState<ReminderType>("REMINDER");
  const [formError, setFormError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    if (open) {
      if (typeof dialog.showModal === "function") {
        if (!dialog.open) dialog.showModal();
      } else {
        dialog.setAttribute("open", "");
      }
    } else if (typeof dialog.close === "function" && dialog.open) {
      dialog.close();
    } else {
      dialog.removeAttribute("open");
    }
  }, [open]);

  const initialCustomerQuery = useQuery({
    queryKey: ["customer", "picker-initial", initialCustomerId],
    queryFn: () => getCustomerDetail(initialCustomerId),
    enabled: open && Boolean(initialCustomerId),
  });

  const activeCustomer =
    selectedCustomer ??
    (initialCustomerQuery.data && customerId === initialCustomerQuery.data.customer.id
      ? {
          id: initialCustomerQuery.data.customer.id,
          name: initialCustomerQuery.data.customer.name,
          phone: initialCustomerQuery.data.customer.phone,
        }
      : null);

  const trimmedCustomerSearch = customerSearch.trim();
  const customerSearchQuery = useQuery({
    queryKey: ["customers", "reminder-picker", trimmedCustomerSearch],
    queryFn: () => listCustomers({ q: trimmedCustomerSearch, pageSize: 10 }),
    enabled: open && trimmedCustomerSearch.length > 0,
  });

  const createMutation = useMutation({
    mutationFn: () => createReminder({ customerId, scheduleId, type }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["reminders"] });
      onClose();
    },
    onError: (err: unknown) => {
      setFormError(err instanceof ApiError ? err.message : "Gagal membuat reminder.");
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!customerId) {
      setFormError("Pilih customer terlebih dahulu.");
      return;
    }
    createMutation.mutate();
  }

  if (!open) {
    return null;
  }

  const candidateCustomers = customerSearchQuery.data?.data ?? [];

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="create-reminder-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-auto w-full max-w-lg rounded-xl border border-border bg-white p-6 text-text shadow-lg backdrop:bg-slate-900/40"
    >
      <h2 id="create-reminder-title" className="text-lg font-bold text-text">
        Tambah Reminder
      </h2>

      {formError ? (
        <div
          role="alert"
          className="mt-3 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger"
        >
          {formError}
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        <div className="space-y-2">
          <span className="block text-sm font-medium text-text">Customer</span>
          {initialCustomerQuery.isLoading && Boolean(initialCustomerId) && !selectedCustomer ? (
            <p className="text-xs text-muted">Memuat data customer...</p>
          ) : activeCustomer ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-sm">
              <div>
                <span className="font-semibold text-text">{activeCustomer.name}</span>{" "}
                <span className="text-xs text-muted">({activeCustomer.phone})</span>
              </div>
              <Button
                variant="secondary"
                className="px-2.5 py-1 text-xs"
                onClick={() => {
                  setSelectedCustomer(null);
                  setCustomerId("");
                }}
              >
                Ganti
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              <Field id="reminder-customer-search" label="Cari customer">
                {(controlProps) => (
                  <input
                    type="search"
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    placeholder="Ketik nama atau nomor telepon..."
                    className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text"
                    {...controlProps}
                  />
                )}
              </Field>
              {trimmedCustomerSearch.length > 0 ? (
                customerSearchQuery.isLoading ? (
                  <p className="text-xs text-muted">Mencari customer...</p>
                ) : candidateCustomers.length === 0 ? (
                  <p className="text-xs text-muted">Tidak ada customer yang cocok.</p>
                ) : (
                  <ul className="max-h-48 divide-y divide-border overflow-y-auto rounded-lg border border-border">
                    {candidateCustomers.map((c) => (
                      <li
                        key={c.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
                      >
                        <div>
                          <div className="font-medium text-text">{c.name}</div>
                          <div className="text-xs text-muted">
                            {SEGMENT_LABELS[c.segment]} · {c.phone}
                          </div>
                        </div>
                        <Button
                          variant="secondary"
                          aria-label={`Pilih ${c.name}`}
                          className="px-3 py-1 text-xs"
                          onClick={() => {
                            setCustomerId(c.id);
                            setSelectedCustomer({ id: c.id, name: c.name, phone: c.phone });
                            setCustomerSearch("");
                            setFormError(null);
                          }}
                        >
                          Pilih
                        </Button>
                      </li>
                    ))}
                  </ul>
                )
              ) : null}
            </div>
          )}
        </div>

        <SchedulePicker
          id="reminder-schedule"
          dateInputId="reminder-schedule-date"
          label="Jadwal"
          value={scheduleId}
          onChange={setScheduleId}
          required
          placeholder="Pilih jadwal mendatang..."
        />

        <Field id="reminder-type" label="Tipe">
          {(controlProps) => (
            <select
              value={type}
              onChange={(e) => setType(e.target.value as ReminderType)}
              className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text"
              {...controlProps}
            >
              <option value="REMINDER">Pengingat Kelas</option>
              <option value="FOLLOW_UP">Follow-up</option>
            </select>
          )}
        </Field>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose} disabled={createMutation.isPending}>
            Batal
          </Button>
          <Button type="submit" loading={createMutation.isPending}>
            Simpan
          </Button>
        </div>
      </form>
    </dialog>
  );
}

export function RemindersPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const status = (searchParams.get("status") ?? "") as ReminderStatus | "";
  const type = (searchParams.get("type") ?? "") as ReminderType | "";
  const fromDate = searchParams.get("fromDate") ?? "";
  const toDate = searchParams.get("toDate") ?? "";
  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);
  const initialCustomerId = searchParams.get("customerId") ?? "";

  const [createOpen, setCreateOpen] = useState(searchParams.get("new") === "1");
  const [showPast, setShowPast] = useState(false);
  const [deletingReminder, setDeletingReminder] = useState<ReminderListItem | null>(null);

  function updateParam(key: string, value: string) {
    const next = new URLSearchParams(searchParams);
    if (value) {
      next.set(key, value);
    } else {
      next.delete(key);
    }
    if (key !== "page") {
      next.delete("page");
    }
    setSearchParams(next);
  }

  const effectiveFrom = fromDate
    ? `${fromDate}T00:00:00.000+07:00`
    : showPast || status === "SENT"
      ? undefined
      : `${toDateKeyWib(new Date())}T00:00:00.000+07:00`;

  const query = useQuery({
    queryKey: ["reminders", { status, type, fromDate, toDate, showPast, page }],
    queryFn: () =>
      listReminders({
        status: status || undefined,
        type: type || undefined,
        from: effectiveFrom,
        to: toDate ? `${toDate}T23:59:59.999+07:00` : undefined,
        page,
      }),
  });

  const totalPages = query.data?.pagination.totalPages ?? 0;
  useEffect(() => {
    if (totalPages > 0 && page > totalPages) {
      const next = new URLSearchParams(searchParams);
      if (totalPages <= 1) {
        next.delete("page");
      } else {
        next.set("page", String(totalPages));
      }
      setSearchParams(next, { replace: true });
    }
  }, [page, totalPages, searchParams, setSearchParams]);

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteReminder(id),
    onSuccess: async () => {
      setDeletingReminder(null);
      await queryClient.invalidateQueries({ queryKey: ["reminders"] });
    },
  });

  return (
    <AppShell>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-text">Daftar Reminder</h1>
            <p className="mt-1 text-sm text-muted">
              Kelola draft pesan, status pengiriman, dan tindak lanjut customer.
            </p>
          </div>
          <Button type="button" onClick={() => setCreateOpen(true)}>
            Tambah reminder
          </Button>
        </div>

        <div
          role="tablist"
          aria-label="Filter status reminder"
          className="flex flex-wrap gap-2 rounded-xl border border-border bg-white p-2"
        >
          {STATUS_TABS.map((tab) => {
            const active = status === tab.value;
            return (
              <button
                key={tab.value || "all"}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => updateParam("status", tab.value)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                  active ? "bg-primary text-white" : "text-muted hover:bg-surface hover:text-text"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="grid gap-3 rounded-xl border border-border bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="filter-reminder-type" className="block text-xs font-medium text-muted">
              Tipe reminder
            </label>
            <select
              id="filter-reminder-type"
              value={type}
              onChange={(e) => updateParam("type", e.target.value)}
              className="mt-1 block w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text"
            >
              <option value="">Semua tipe</option>
              <option value="REMINDER">Pengingat Kelas</option>
              <option value="FOLLOW_UP">Follow-up</option>
            </select>
          </div>

          <div>
            <label htmlFor="filter-reminder-from" className="block text-xs font-medium text-muted">
              Dari tanggal
            </label>
            <input
              id="filter-reminder-from"
              type="date"
              value={fromDate}
              onChange={(e) => updateParam("fromDate", e.target.value)}
              className="mt-1 block w-full rounded-lg border border-border px-3 py-2 text-sm text-text"
            />
          </div>

          <div>
            <label htmlFor="filter-reminder-to" className="block text-xs font-medium text-muted">
              Sampai tanggal
            </label>
            <input
              id="filter-reminder-to"
              type="date"
              value={toDate}
              onChange={(e) => updateParam("toDate", e.target.value)}
              className="mt-1 block w-full rounded-lg border border-border px-3 py-2 text-sm text-text"
            />
          </div>

          <div className="flex items-end">
            <label className="inline-flex w-full cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium text-text">
              <input
                type="checkbox"
                checked={showPast}
                onChange={(e) => {
                  setShowPast(e.target.checked);
                  if (searchParams.has("page")) {
                    const next = new URLSearchParams(searchParams);
                    next.delete("page");
                    setSearchParams(next);
                  }
                }}
                className="h-4 w-4 rounded border-border"
              />
              <span>Tampilkan yang sudah lewat</span>
            </label>
          </div>
        </div>

        {query.isLoading ? (
          <div className="space-y-2 rounded-xl border border-border bg-white p-4">
            <Skeleton className="h-6 w-1/3" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : query.isError ? (
          <ErrorState
            message={query.error instanceof Error ? query.error.message : "Gagal memuat reminder."}
            onRetry={() => {
              void query.refetch();
            }}
          />
        ) : !query.data || query.data.data.length === 0 ? (
          <EmptyState
            title="Belum ada reminder"
            description="Tambahkan reminder baru atau ubah filter status Anda."
            action={
              <Button type="button" onClick={() => setCreateOpen(true)}>
                Tambah reminder
              </Button>
            }
          />
        ) : (
          <>
            <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-white">
              {query.data.data.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-4 p-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/reminders/${item.id}`}
                        className="font-semibold text-primary hover:underline"
                      >
                        {item.customer.name}
                      </Link>
                      <ReminderStatusBadge status={item.status} />
                      <span className="rounded-full border border-border px-2 py-0.5 text-xs text-muted">
                        {REMINDER_TYPE_LABELS[item.type]}
                      </span>
                      {item.draftIsStale ? (
                        <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                          Draft perlu diperbarui
                        </span>
                      ) : null}
                    </div>
                    <p className="text-xs text-muted">
                      {item.schedule.className} ·{" "}
                      {formatTanggalJam(`${item.schedule.date}T${item.schedule.time}:00+07:00`)} ·{" "}
                      {item.hasDraft ? "Draft tersedia" : "Belum ada draft"}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Link
                      to={`/reminders/${item.id}`}
                      className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-primary hover:bg-surface"
                    >
                      Buka detail
                    </Link>
                    {item.status === "SCHEDULED" ? (
                      <Button
                        variant="danger"
                        className="px-3 py-1.5 text-xs"
                        onClick={() => setDeletingReminder(item)}
                      >
                        Hapus
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>

            <Pagination
              page={query.data.pagination.page}
              totalPages={query.data.pagination.totalPages}
              totalItems={query.data.pagination.totalItems}
              itemLabel="reminder"
              onPageChange={(nextPage) =>
                updateParam("page", nextPage <= 1 ? "" : String(nextPage))
              }
            />
          </>
        )}
      </div>

      <CreateReminderDialog
        key={createOpen ? `open-${initialCustomerId}` : "closed"}
        open={createOpen}
        initialCustomerId={initialCustomerId}
        onClose={() => setCreateOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(deletingReminder)}
        title="Hapus reminder?"
        message="Hapus reminder terjadwal ini?"
        confirmLabel="Hapus"
        danger
        loading={deleteMutation.isPending}
        onConfirm={() => {
          if (deletingReminder) {
            deleteMutation.mutate(deletingReminder.id);
          }
        }}
        onCancel={() => setDeletingReminder(null)}
      />
    </AppShell>
  );
}
