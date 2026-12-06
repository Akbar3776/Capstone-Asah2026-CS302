import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { listSchedules, type ScheduleRecord } from "../api/schedules.ts";
import { formatTanggalJam, toDateKeyWib } from "../lib/format.ts";
import { Field } from "./ui.tsx";

export interface SchedulePickerProps {
  id: string;
  dateInputId: string;
  label: string;
  value: string;
  onChange: (scheduleId: string) => void;
  required?: boolean;
  placeholder?: string;
  currentSchedule?: Pick<ScheduleRecord, "id" | "className" | "startsAt" | "date"> | null;
}

export function SchedulePicker({
  id,
  dateInputId,
  label,
  value,
  onChange,
  required = false,
  placeholder,
  currentSchedule = null,
}: SchedulePickerProps) {
  const todayWib = toDateKeyWib(new Date());
  const defaultDate =
    currentSchedule?.date && currentSchedule.date >= todayWib ? currentSchedule.date : todayWib;
  const [dateOverride, setDateOverride] = useState<string | null>(null);
  const selectedDate = dateOverride ?? defaultDate;

  const schedulesQuery = useQuery({
    queryKey: ["schedules", "picker-by-date", selectedDate],
    queryFn: () => {
      const now = new Date();
      const from =
        selectedDate === toDateKeyWib(now)
          ? now.toISOString()
          : `${selectedDate}T00:00:00.000+07:00`;
      return listSchedules({
        from,
        to: `${selectedDate}T23:59:59.999+07:00`,
        pageSize: 100,
      });
    },
    enabled: Boolean(selectedDate),
  });

  const dayItems = schedulesQuery.data?.data ?? [];
  const options: Array<Pick<ScheduleRecord, "id" | "className" | "startsAt">> =
    currentSchedule && !dayItems.some((item) => item.id === currentSchedule.id)
      ? [currentSchedule, ...dayItems]
      : dayItems;

  let hint: string | undefined;
  if (schedulesQuery.isLoading) {
    hint = "Memuat jadwal...";
  } else if (schedulesQuery.isSuccess && dayItems.length === 0) {
    hint = "Tidak ada jadwal pada tanggal ini. Pilih tanggal lain.";
  }

  return (
    <>
      <Field id={dateInputId} label="Tanggal jadwal">
        {(controlProps) => (
          <input
            type="date"
            min={todayWib}
            value={selectedDate}
            onChange={(e) => {
              setDateOverride(e.target.value);
              onChange(currentSchedule?.id ?? "");
            }}
            className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text"
            {...controlProps}
          />
        )}
      </Field>

      <Field id={id} label={label} hint={hint}>
        {(controlProps) => (
          <select
            required={required}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text"
            {...controlProps}
          >
            {placeholder ? <option value="">{placeholder}</option> : null}
            {options.map((s) => (
              <option key={s.id} value={s.id}>
                {s.className} — {formatTanggalJam(s.startsAt)}
              </option>
            ))}
          </select>
        )}
      </Field>
    </>
  );
}
