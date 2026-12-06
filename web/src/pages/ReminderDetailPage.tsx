import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { SEGMENT_LABELS } from "../api/customers.ts";
import {
  REMINDER_STATUS_LABELS,
  REMINDER_TYPE_LABELS,
  getReminder,
} from "../api/reminders.ts";
import { AppShell } from "../components/AppShell.tsx";
import { DraftEditor } from "../components/DraftEditor.tsx";
import { ReminderEditForm } from "../components/ReminderEditForm.tsx";
import { ShareDraft } from "../components/ShareDraft.tsx";
import { StatusActions } from "../components/StatusActions.tsx";
import { StatusTimeline } from "../components/StatusTimeline.tsx";
import { ErrorState, Skeleton } from "../components/ui.tsx";
import { formatTanggalJam } from "../lib/format.ts";

export function ReminderDetailPage() {
  const { id = "" } = useParams();
  const query = useQuery({
    queryKey: ["reminder", id],
    queryFn: () => getReminder(id),
    enabled: Boolean(id),
  });

  if (query.isLoading) {
    return (
      <AppShell>
        <div className="space-y-4 rounded-xl border border-border bg-white p-6">
          <Skeleton className="h-7 w-1/3" />
          <Skeleton className="h-24 w-full" />
        </div>
      </AppShell>
    );
  }

  if (query.isError || !query.data) {
    return (
      <AppShell>
        <ErrorState
          message={query.error instanceof Error ? query.error.message : "Reminder tidak ditemukan."}
          onRetry={() => {
            void query.refetch();
          }}
        />
      </AppShell>
    );
  }

  const { reminder, customer, schedule, draft, events } = query.data;
  const locked = reminder.status !== "SCHEDULED";

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="rounded-xl border border-border bg-white p-6">
          <Link to="/reminders" className="text-xs font-medium text-primary hover:underline">
            ← Kembali ke Daftar Reminder
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold text-text">Detail Reminder</h1>
            <span className="rounded-full border border-border bg-surface px-3 py-0.5 text-xs font-semibold text-text">
              {REMINDER_STATUS_LABELS[reminder.status]}
            </span>
            <span className="rounded-full border border-border px-3 py-0.5 text-xs text-muted">
              {REMINDER_TYPE_LABELS[reminder.type]}
            </span>
          </div>

          <div className="mt-4 grid gap-4 border-t border-border pt-4 sm:grid-cols-2">
            <div>
              <h2 className="text-xs font-semibold uppercase text-muted">Customer</h2>
              <p className="mt-1 font-semibold text-text">
                <Link to={`/customers/${customer.id}`} className="text-primary hover:underline">
                  {customer.name}
                </Link>
              </p>
              <p className="text-xs text-muted">
                {SEGMENT_LABELS[customer.segment]} · {customer.phone}
              </p>
            </div>

            <div>
              <h2 className="text-xs font-semibold uppercase text-muted">Jadwal Terkait</h2>
              <p className="mt-1 font-semibold text-text">
                <Link to={`/schedules/${schedule.id}`} className="text-primary hover:underline">
                  {schedule.className}
                </Link>
              </p>
              <p className="text-xs text-muted">{formatTanggalJam(schedule.startsAt)}</p>
            </div>
          </div>
        </div>

        <DraftEditor reminderId={reminder.id} draft={draft} locked={locked} />
        <ShareDraft phone={customer.phone} draft={draft} />
        <StatusActions reminderId={reminder.id} status={reminder.status} />
        {!locked ? (
          <ReminderEditForm
            key={reminder.id}
            reminderId={reminder.id}
            currentType={reminder.type}
            currentScheduleId={reminder.scheduleId}
          />
        ) : null}
        <StatusTimeline events={events} />
      </div>
    </AppShell>
  );
}
