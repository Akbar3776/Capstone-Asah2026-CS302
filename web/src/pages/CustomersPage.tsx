import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  SEGMENT_LABELS,
  deleteCustomer,
  listCustomers,
  type CustomerListItem,
  type CustomerSortBy,
  type PriorityFilter,
  type Segment,
} from "../api/customers.ts";
import { AppShell } from "../components/AppShell.tsx";
import { usePriorityRefresh } from "../api/priorities.ts";
import { CustomerForm } from "../components/CustomerForm.tsx";
import { PriorityBadge } from "../components/PriorityBadge.tsx";
import { Button, ConfirmDialog, EmptyState, ErrorState, Skeleton } from "../components/ui.tsx";
import { formatTanggal } from "../lib/format.ts";

const REMINDER_STATUS_LABELS: Record<string, string> = {
  SCHEDULED: "Terjadwal",
  SENT: "Terkirim",
  RESPONDED: "Direspons",
  NO_RESPONSE: "Tidak Merespons",
};

export function CustomersPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const qParam = searchParams.get("q") ?? "";
  const priority = (searchParams.get("priority") ?? "") as PriorityFilter | "";
  const segment = (searchParams.get("segment") ?? "") as Segment | "";
  const needsFollowUp = searchParams.get("needsFollowUp") === "true";
  const sortBy = (searchParams.get("sortBy") ?? "priority") as CustomerSortBy;
  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);

  const [searchInput, setSearchInput] = useState(qParam);
  const [needsFollowUpInput, setNeedsFollowUpInput] = useState(needsFollowUp);
  const [prevNeedsFollowUp, setPrevNeedsFollowUp] = useState(needsFollowUp);
  if (needsFollowUp !== prevNeedsFollowUp) {
    setPrevNeedsFollowUp(needsFollowUp);
    setNeedsFollowUpInput(needsFollowUp);
  }
  const [formOpen, setFormOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<CustomerListItem | null>(null);
  const [deletingCustomer, setDeletingCustomer] = useState<CustomerListItem | null>(null);
  const debounceRef = useRef<number | null>(null);
  const searchParamsRef = useRef(searchParams);
  const setSearchParamsRef = useRef(setSearchParams);
  const queryClient = useQueryClient();
  const priorityRefresh = usePriorityRefresh([["customers"]]);

  useEffect(() => {
    searchParamsRef.current = searchParams;
    setSearchParamsRef.current = setSearchParams;
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    return () => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
      }
    };
  }, []);

  function handleSearchChange(value: string) {
    setSearchInput(value);
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
    }
    debounceRef.current = window.setTimeout(() => {
      const next = new URLSearchParams(searchParamsRef.current);
      if (value.trim()) {
        next.set("q", value.trim());
      } else {
        next.delete("q");
      }
      next.delete("page");
      setSearchParamsRef.current(next, { replace: true });
    }, 300);
  }

  function updateFilter(key: string, value: string | boolean) {
    const next = new URLSearchParams(searchParamsRef.current);
    if (value === "" || value === false) {
      next.delete(key);
    } else {
      next.set(key, String(value));
    }
    if (key !== "page") {
      next.delete("page");
    }
    setSearchParamsRef.current(next);
  }

  const query = useQuery({
    queryKey: ["customers", { q: qParam, priority, segment, needsFollowUp, sortBy, page }],
    queryFn: () =>
      listCustomers({
        q: qParam || undefined,
        priority: priority || undefined,
        segment: segment || undefined,
        needsFollowUp,
        sortBy,
        page,
      }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteCustomer(id),
    onSuccess: async () => {
      setDeletingCustomer(null);
      await queryClient.invalidateQueries({ queryKey: ["customers"] });
    },
  });

  function openCreateForm() {
    setEditingCustomer(null);
    setFormOpen(true);
  }

  function openEditForm(customer: CustomerListItem) {
    setEditingCustomer(customer);
    setFormOpen(true);
  }

  return (
    <AppShell>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-text">Daftar Customer</h1>
            <p className="mt-1 text-sm text-muted">
              Prioritas adalah rekomendasi model, bukan keputusan final.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={priorityRefresh.isRefreshing}
              onClick={() => priorityRefresh.triggerRefresh()}
            >
              {priorityRefresh.isRefreshing ? "Memuat ulang…" : "Muat ulang prioritas"}
            </Button>
            <Button type="button" onClick={openCreateForm}>
              Tambah customer
            </Button>
          </div>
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

        <div className="grid gap-3 rounded-xl border border-border bg-white p-4 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label htmlFor="customer-search" className="block text-xs font-medium text-muted">
              Cari nama atau telepon
            </label>
            <input
              id="customer-search"
              type="search"
              value={searchInput}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder="Cari customer..."
              className="mt-1 block w-full rounded-lg border border-border px-3 py-2 text-sm text-text"
            />
          </div>

          <div>
            <label htmlFor="filter-priority" className="block text-xs font-medium text-muted">
              Filter prioritas
            </label>
            <select
              id="filter-priority"
              value={priority}
              onChange={(e) => updateFilter("priority", e.target.value)}
              className="mt-1 block w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text"
            >
              <option value="">Semua prioritas</option>
              <option value="HIGH">Prioritas Tinggi</option>
              <option value="MEDIUM">Prioritas Sedang</option>
              <option value="LOW">Prioritas Rendah</option>
              <option value="NONE">Belum ada prediksi</option>
            </select>
          </div>

          <div>
            <label htmlFor="filter-segment" className="block text-xs font-medium text-muted">
              Filter segmen
            </label>
            <select
              id="filter-segment"
              value={segment}
              onChange={(e) => updateFilter("segment", e.target.value)}
              className="mt-1 block w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text"
            >
              <option value="">Semua segmen</option>
              <option value="LANSIA">Lansia</option>
              <option value="IBU">Ibu</option>
              <option value="MENENGAH_ATAS">Menengah Atas</option>
              <option value="UMUM">Umum</option>
            </select>
          </div>

          <div>
            <label htmlFor="sort-customers" className="block text-xs font-medium text-muted">
              Urutkan berdasarkan
            </label>
            <select
              id="sort-customers"
              value={sortBy}
              onChange={(e) => updateFilter("sortBy", e.target.value)}
              className="mt-1 block w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text"
            >
              <option value="priority">Prioritas</option>
              <option value="name">Nama</option>
              <option value="createdAt">Terbaru</option>
            </select>
          </div>

          <div className="flex items-end">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium text-text">
              <input
                type="checkbox"
                checked={needsFollowUpInput}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setNeedsFollowUpInput(checked);
                  updateFilter("needsFollowUp", checked);
                }}
                className="h-4 w-4 rounded border-border"
              />
              <span>Perlu follow-up</span>
            </label>
          </div>
        </div>

        {query.isLoading ? (
          <div className="space-y-2 rounded-xl border border-border bg-white p-4">
            <Skeleton className="h-6 w-1/3" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : query.isError ? (
          <ErrorState
            message={
              query.error instanceof Error ? query.error.message : "Gagal memuat daftar customer."
            }
            onRetry={() => {
              void query.refetch();
            }}
          />
        ) : !query.data || query.data.data.length === 0 ? (
          <EmptyState
            title="Belum ada customer"
            description="Tambahkan customer baru atau ubah filter pencarian Anda."
            action={
              <Button type="button" onClick={openCreateForm}>
                Tambah customer
              </Button>
            }
          />
        ) : (
          <>
            <div className="overflow-hidden rounded-xl border border-border bg-white">
              <table className="w-full border-collapse text-left text-sm">
                <thead className="hidden border-b border-border bg-surface text-xs uppercase text-muted md:table-header-group">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Nama</th>
                    <th className="px-4 py-3 font-semibold">Segmen</th>
                    <th className="px-4 py-3 font-semibold">Prioritas</th>
                    <th className="px-4 py-3 font-semibold">Kunjungan Terakhir</th>
                    <th className="px-4 py-3 font-semibold">Status Reminder</th>
                    <th className="px-4 py-3 font-semibold">Sisa Sesi</th>
                    <th className="px-4 py-3 font-semibold">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {query.data.data.map((customer) => (
                    <tr key={customer.id} className="block p-4 md:table-row md:p-0">
                      <td className="block py-1 md:table-cell md:px-4 md:py-3">
                        <Link
                          to={`/customers/${customer.id}`}
                          className="font-semibold text-primary hover:underline"
                        >
                          {customer.name}
                        </Link>
                        <div className="text-xs text-muted">{customer.phone}</div>
                      </td>
                      <td className="block py-1 md:table-cell md:px-4 md:py-3">
                        <span className="mr-2 text-xs text-muted md:hidden">Segmen:</span>
                        {SEGMENT_LABELS[customer.segment]}
                      </td>
                      <td className="block py-1 md:table-cell md:px-4 md:py-3">
                        <PriorityBadge priority={customer.priority} />
                      </td>
                      <td className="block py-1 text-muted md:table-cell md:px-4 md:py-3">
                        <span className="mr-2 text-xs md:hidden">Kunjungan:</span>
                        {formatTanggal(customer.lastVisitAt)}
                      </td>
                      <td className="block py-1 text-muted md:table-cell md:px-4 md:py-3">
                        <span className="mr-2 text-xs md:hidden">Reminder:</span>
                        {customer.lastReminderStatus
                          ? (REMINDER_STATUS_LABELS[customer.lastReminderStatus] ??
                            customer.lastReminderStatus)
                          : "—"}
                      </td>
                      <td className="block py-1 font-medium md:table-cell md:px-4 md:py-3">
                        <span className="mr-2 text-xs font-normal text-muted md:hidden">
                          Sisa sesi:
                        </span>
                        {customer.remainingSessions}
                      </td>
                      <td className="block py-2 md:table-cell md:px-4 md:py-3">
                        <div className="flex flex-wrap gap-2">
                          <Button
                            variant="secondary"
                            aria-label={`Ubah ${customer.name}`}
                            className="px-2.5 py-1 text-xs"
                            onClick={() => openEditForm(customer)}
                          >
                            Ubah
                          </Button>
                          <Button
                            variant="danger"
                            aria-label={`Hapus ${customer.name}`}
                            className="px-2.5 py-1 text-xs"
                            onClick={() => setDeletingCustomer(customer)}
                          >
                            Hapus
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
              <p>
                Halaman {query.data.pagination.page} dari{" "}
                {Math.max(1, query.data.pagination.totalPages)} (
                {query.data.pagination.totalItems} customer)
              </p>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  disabled={page <= 1}
                  onClick={() => updateFilter("page", String(page - 1))}
                >
                  Sebelumnya
                </Button>
                <Button
                  variant="secondary"
                  disabled={page >= query.data.pagination.totalPages}
                  onClick={() => updateFilter("page", String(page + 1))}
                >
                  Berikutnya
                </Button>
              </div>
            </div>
          </>
        )}
      </div>

      <CustomerForm
        key={editingCustomer?.id ?? (formOpen ? "new-open" : "new-closed")}
        open={formOpen}
        customer={editingCustomer}
        onClose={() => {
          setFormOpen(false);
          setEditingCustomer(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(deletingCustomer)}
        title="Hapus customer?"
        message="Hapus customer akan menghapus histori jadwal & reminder-nya."
        confirmLabel="Hapus"
        danger
        loading={deleteMutation.isPending}
        onConfirm={() => {
          if (deletingCustomer) {
            deleteMutation.mutate(deletingCustomer.id);
          }
        }}
        onCancel={() => setDeletingCustomer(null)}
      />
    </AppShell>
  );
}
