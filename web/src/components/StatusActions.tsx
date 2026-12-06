import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { changeReminderStatus, type ReminderStatus } from "../api/reminders.ts";
import { ApiError } from "../lib/api.ts";
import { Button, ConfirmDialog } from "./ui.tsx";

interface StatusActionsProps {
  reminderId: string;
  status: ReminderStatus;
}

interface TransitionAction {
  to: ReminderStatus;
  label: string;
  variant: "primary" | "secondary";
  confirmTitle: string;
  confirmMessage: string;
}

const ACTIONS_BY_STATUS: Record<ReminderStatus, TransitionAction[]> = {
  SCHEDULED: [
    {
      to: "SENT",
      label: "Tandai Terkirim",
      variant: "primary",
      confirmTitle: "Tandai reminder terkirim?",
      confirmMessage:
        "Pastikan pesan WhatsApp sudah dikirim ke customer. Setelah dikirim, draft tidak dapat diubah lagi.",
    },
  ],
  SENT: [
    {
      to: "RESPONDED",
      label: "Tandai Direspons",
      variant: "primary",
      confirmTitle: "Tandai reminder direspons?",
      confirmMessage: "Customer sudah merespons pesan reminder ini.",
    },
    {
      to: "NO_RESPONSE",
      label: "Tandai Tidak Merespons",
      variant: "secondary",
      confirmTitle: "Tandai tidak merespons?",
      confirmMessage: "Tandai customer belum memberikan respons pada reminder ini.",
    },
  ],
  RESPONDED: [],
  NO_RESPONSE: [],
};

export function StatusActions({ reminderId, status }: StatusActionsProps) {
  const queryClient = useQueryClient();
  const [pendingAction, setPendingAction] = useState<TransitionAction | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (to: ReminderStatus) => changeReminderStatus(reminderId, to),
    onSuccess: async () => {
      setPendingAction(null);
      setErrorMsg(null);
      await queryClient.invalidateQueries({ queryKey: ["reminder", reminderId] });
      await queryClient.invalidateQueries({ queryKey: ["reminders"] });
    },
    onError: (err: unknown) => {
      setPendingAction(null);
      if (err instanceof ApiError) {
        if (err.code === "DRAFT_REQUIRED") {
          setErrorMsg("Simpan draft terlebih dahulu sebelum menandai reminder terkirim.");
          return;
        }
        setErrorMsg(err.message);
        return;
      }
      setErrorMsg("Gagal memperbarui status reminder.");
    },
  });

  const actions = ACTIONS_BY_STATUS[status];
  if (actions.length === 0) {
    return null;
  }

  return (
    <section className="rounded-xl border border-border bg-white p-5">
      <h2 className="text-lg font-bold text-text">Aksi Status</h2>
      <p className="mt-1 text-xs text-muted">
        Perbarui status reminder sesuai progres pengiriman dan respons customer.
      </p>

      {errorMsg ? (
        <div
          role="alert"
          className="mt-3 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger"
        >
          {errorMsg}
        </div>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-2">
        {actions.map((action) => (
          <Button
            key={action.to}
            variant={action.variant}
            onClick={() => {
              setErrorMsg(null);
              setPendingAction(action);
            }}
          >
            {action.label}
          </Button>
        ))}
      </div>

      <ConfirmDialog
        open={Boolean(pendingAction)}
        title={pendingAction?.confirmTitle ?? ""}
        message={pendingAction?.confirmMessage ?? ""}
        confirmLabel="Ya, lanjutkan"
        loading={mutation.isPending}
        onConfirm={() => {
          if (pendingAction) {
            mutation.mutate(pendingAction.to);
          }
        }}
        onCancel={() => setPendingAction(null)}
      />
    </section>
  );
}
