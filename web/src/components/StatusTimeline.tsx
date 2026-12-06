import { REMINDER_STATUS_LABELS, type ReminderStatusEvent } from "../api/reminders.ts";
import { formatTanggalJam } from "../lib/format.ts";

interface StatusTimelineProps {
  events: ReminderStatusEvent[];
}

export function StatusTimeline({ events }: StatusTimelineProps) {
  return (
    <section className="rounded-xl border border-border bg-white p-5">
      <h2 className="text-lg font-bold text-text">Timeline Status</h2>
      {events.length === 0 ? (
        <p className="mt-2 text-sm text-muted">Belum ada catatan perubahan status.</p>
      ) : (
        <ol aria-label="Riwayat status reminder" className="mt-4 space-y-3 border-l-2 border-border pl-4">
          {events.map((event) => (
            <li key={event.id} className="space-y-0.5 text-sm">
              <div className="font-semibold text-text">
                {REMINDER_STATUS_LABELS[event.toStatus]}
              </div>
              <div className="text-xs text-muted">
                {formatTanggalJam(event.changedAt)}
                {event.changedByAdmin ? ` · oleh ${event.changedByAdmin.name}` : ""}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
