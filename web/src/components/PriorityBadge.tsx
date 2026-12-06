import type { PrioritySummary } from "../api/customers.ts";

interface PriorityBadgeProps {
  priority: PrioritySummary | null;
}

const BADGE_CONFIG = {
  HIGH: {
    label: "Tinggi",
    shape: "▲",
    classes: "border-priority-high/30 bg-priority-high/10 text-priority-high",
  },
  MEDIUM: {
    label: "Sedang",
    shape: "●",
    classes: "border-priority-medium/30 bg-priority-medium/10 text-priority-medium",
  },
  LOW: {
    label: "Rendah",
    shape: "▼",
    classes: "border-priority-low/30 bg-priority-low/10 text-priority-low",
  },
} as const;

export function PriorityBadge({ priority }: PriorityBadgeProps) {
  if (!priority) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs font-medium text-muted">
        <span aria-hidden="true">○</span>
        <span>Belum ada</span>
      </span>
    );
  }

  const cfg = BADGE_CONFIG[priority.label];
  return (
    <div className="inline-flex flex-wrap items-center gap-1.5">
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${cfg.classes}`}
      >
        <span aria-hidden="true">{cfg.shape}</span>
        <span>{cfg.label}</span>
      </span>
      {priority.isStale ? (
        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-800">
          Perlu diperbarui
        </span>
      ) : null}
    </div>
  );
}
