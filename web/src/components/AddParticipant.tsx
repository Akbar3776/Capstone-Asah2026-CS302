import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { SEGMENT_LABELS, listCustomers } from "../api/customers.ts";
import { addScheduleParticipant } from "../api/schedules.ts";
import { ApiError } from "../lib/api.ts";
import { PriorityBadge } from "./PriorityBadge.tsx";
import { Button } from "./ui.tsx";

interface AddParticipantProps {
  scheduleId: string;
  enrolledCustomerIds: string[];
  disabled?: boolean;
}

export function AddParticipant({
  scheduleId,
  enrolledCustomerIds,
  disabled = false,
}: AddParticipantProps) {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const trimmed = searchTerm.trim();
  const searchQuery = useQuery({
    queryKey: ["customers", "search", trimmed],
    queryFn: () => listCustomers({ q: trimmed, pageSize: 10 }),
    enabled: trimmed.length > 0 && !disabled,
  });

  const addMutation = useMutation({
    mutationFn: (customerId: string) => addScheduleParticipant(scheduleId, customerId),
    onSuccess: async () => {
      setErrorMsg(null);
      setSearchTerm("");
      await queryClient.invalidateQueries({ queryKey: ["schedule", scheduleId] });
      await queryClient.invalidateQueries({ queryKey: ["schedules"] });
    },
    onError: (err: unknown) => {
      setErrorMsg(err instanceof ApiError ? err.message : "Gagal menambahkan peserta.");
    },
  });

  const enrolledSet = new Set(enrolledCustomerIds);
  const candidates = searchQuery.data?.data ?? [];

  return (
    <section className="rounded-xl border border-border bg-white p-4">
      <h2 className="text-base font-semibold text-text">Tambah Peserta</h2>
      <div className="mt-3">
        <label
          htmlFor="add-participant-search"
          className="block text-xs font-medium text-muted"
        >
          Cari customer untuk ditambahkan
        </label>
        <input
          id="add-participant-search"
          type="search"
          disabled={disabled}
          value={searchTerm}
          onChange={(e) => {
            setErrorMsg(null);
            setSearchTerm(e.target.value);
          }}
          placeholder={disabled ? "Jadwal sudah lewat" : "Ketik nama atau nomor telepon..."}
          className="mt-1 block w-full rounded-lg border border-border px-3 py-2 text-sm text-text disabled:bg-surface"
        />
      </div>

      {errorMsg ? (
        <div
          role="alert"
          className="mt-3 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger"
        >
          {errorMsg}
        </div>
      ) : null}

      {trimmed.length > 0 && !disabled ? (
        <div className="mt-3 space-y-2">
          {searchQuery.isLoading ? (
            <p className="text-xs text-muted">Mencari customer...</p>
          ) : candidates.length === 0 ? (
            <p className="text-xs text-muted">Tidak ada customer yang cocok.</p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {candidates.map((customer) => {
                const already = enrolledSet.has(customer.id);
                return (
                  <li
                    key={customer.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-text">{customer.name}</span>
                      <span className="text-xs text-muted">
                        {SEGMENT_LABELS[customer.segment]}
                      </span>
                      <PriorityBadge priority={customer.priority} />
                    </div>
                    <Button
                      variant="secondary"
                      aria-label={`Tambahkan ${customer.name}`}
                      disabled={already || addMutation.isPending}
                      className="px-3 py-1 text-xs"
                      onClick={() => addMutation.mutate(customer.id)}
                    >
                      {already ? "Terdaftar" : "Tambahkan"}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}
    </section>
  );
}
