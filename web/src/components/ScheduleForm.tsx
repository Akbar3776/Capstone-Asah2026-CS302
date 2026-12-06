import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  createSchedule,
  updateSchedule,
  type ScheduleRecord,
  type SessionType,
} from "../api/schedules.ts";
import { ApiError } from "../lib/api.ts";
import { toDateKeyWib } from "../lib/format.ts";
import { Button, Field } from "./ui.tsx";

interface ScheduleFormProps {
  open: boolean;
  schedule?: ScheduleRecord | null;
  onClose: () => void;
}

export function ScheduleForm({ open, schedule, onClose }: ScheduleFormProps) {
  const queryClient = useQueryClient();
  const isEdit = Boolean(schedule);
  const todayWib = toDateKeyWib(new Date());

  const [className, setClassName] = useState(schedule?.className ?? "");
  const [sessionType, setSessionType] = useState<SessionType>(
    schedule?.sessionType ?? "GROUP_CLASS",
  );
  const [date, setDate] = useState(schedule?.date ?? "");
  const [time, setTime] = useState(schedule?.time ?? "");
  const [durationMinutes, setDurationMinutes] = useState(String(schedule?.durationMinutes ?? 60));
  const [coachName, setCoachName] = useState(schedule?.coachName ?? "");
  const [location, setLocation] = useState(schedule?.location ?? "");
  const [capacity, setCapacity] = useState(
    schedule?.capacity !== null && schedule?.capacity !== undefined
      ? String(schedule.capacity)
      : "",
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    if (open) {
      if (typeof dialog.showModal === "function") {
        if (!dialog.open) {
          dialog.showModal();
        }
      } else {
        dialog.setAttribute("open", "");
      }
    } else if (typeof dialog.close === "function" && dialog.open) {
      dialog.close();
    } else {
      dialog.removeAttribute("open");
    }
  }, [open]);

  const mutation = useMutation({
    mutationFn: async () => {
      const payload = {
        className: className.trim(),
        sessionType,
        date,
        time: time.trim(),
        durationMinutes: Number(durationMinutes),
        coachName: coachName.trim() || null,
        location: location.trim() || null,
        capacity: capacity.trim() ? Number(capacity) : null,
      };
      if (schedule) {
        return updateSchedule(schedule.id, payload);
      }
      return createSchedule(payload);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["schedules"] });
      onClose();
    },
    onError: (err: unknown) => {
      if (err instanceof ApiError) {
        if (err.code === "SCHEDULE_IN_PAST") {
          setFieldErrors({ date: [err.message] });
          setFormError(null);
          return;
        }
        if (Object.keys(err.fieldErrors).length > 0) {
          setFieldErrors(err.fieldErrors);
          setFormError(null);
          return;
        }
        setFormError(err.message);
        return;
      }
      setFormError("Gagal menyimpan jadwal.");
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const localErrors: Record<string, string[]> = {};
    if (!className.trim()) {
      localErrors.className = ["Nama kelas wajib diisi"];
    }
    if (!date.trim()) {
      localErrors.date = ["Tanggal wajib diisi"];
    }
    if (!time.trim()) {
      localErrors.time = ["Jam wajib diisi"];
    }
    if (Object.keys(localErrors).length > 0) {
      setFieldErrors(localErrors);
      setFormError(null);
      return;
    }
    setFieldErrors({});
    setFormError(null);
    mutation.mutate();
  }

  if (!open) {
    return null;
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="schedule-form-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-auto w-full max-w-lg rounded-xl border border-border bg-white p-6 text-text shadow-lg backdrop:bg-slate-900/40"
    >
      <h2 id="schedule-form-title" className="text-lg font-bold text-text">
        {isEdit ? "Ubah Jadwal" : "Tambah Jadwal"}
      </h2>

      {isEdit ? (
        <div
          role="note"
          className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
        >
          Mengubah tanggal atau jam (reschedule): Draft reminder yang belum dikirim akan ditandai
          perlu diperbarui.
        </div>
      ) : null}

      {formError ? (
        <div
          role="alert"
          className="mt-3 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger"
        >
          {formError}
        </div>
      ) : null}

      <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-4">
        <Field id="schedule-class-name" label="Nama kelas" error={fieldErrors.className?.[0]}>
          {(controlProps) => (
            <input
              type="text"
              maxLength={100}
              value={className}
              onChange={(e) => setClassName(e.target.value)}
              className="w-full rounded-lg border border-border px-3 py-2 text-sm text-text"
              {...controlProps}
            />
          )}
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="schedule-type" label="Tipe sesi" error={fieldErrors.sessionType?.[0]}>
            {(controlProps) => (
              <select
                value={sessionType}
                onChange={(e) => setSessionType(e.target.value as SessionType)}
                className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text"
                {...controlProps}
              >
                <option value="GROUP_CLASS">Group Class</option>
                <option value="PRIVATE">Private</option>
              </select>
            )}
          </Field>

          <Field id="schedule-duration" label="Durasi (menit)" error={fieldErrors.durationMinutes?.[0]}>
            {(controlProps) => (
              <input
                type="number"
                min={15}
                max={240}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(e.target.value)}
                className="w-full rounded-lg border border-border px-3 py-2 text-sm text-text"
                {...controlProps}
              />
            )}
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="schedule-date" label="Tanggal" error={fieldErrors.date?.[0]}>
            {(controlProps) => (
              <input
                type="date"
                min={todayWib !== "—" ? todayWib : undefined}
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-lg border border-border px-3 py-2 text-sm text-text"
                {...controlProps}
              />
            )}
          </Field>

          <Field id="schedule-time" label="Jam (WIB)" error={fieldErrors.time?.[0]}>
            {(controlProps) => (
              <input
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className="w-full rounded-lg border border-border px-3 py-2 text-sm text-text"
                {...controlProps}
              />
            )}
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="schedule-coach" label="Pelatih" error={fieldErrors.coachName?.[0]}>
            {(controlProps) => (
              <input
                type="text"
                maxLength={100}
                value={coachName}
                onChange={(e) => setCoachName(e.target.value)}
                className="w-full rounded-lg border border-border px-3 py-2 text-sm text-text"
                {...controlProps}
              />
            )}
          </Field>

          <Field id="schedule-location" label="Lokasi" error={fieldErrors.location?.[0]}>
            {(controlProps) => (
              <input
                type="text"
                maxLength={100}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full rounded-lg border border-border px-3 py-2 text-sm text-text"
                {...controlProps}
              />
            )}
          </Field>

          <Field id="schedule-capacity" label="Kapasitas" error={fieldErrors.capacity?.[0]}>
            {(controlProps) => (
              <input
                type="number"
                min={1}
                max={100}
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
                className="w-full rounded-lg border border-border px-3 py-2 text-sm text-text"
                {...controlProps}
              />
            )}
          </Field>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose} disabled={mutation.isPending}>
            Batal
          </Button>
          <Button type="submit" loading={mutation.isPending}>
            Simpan
          </Button>
        </div>
      </form>
    </dialog>
  );
}
