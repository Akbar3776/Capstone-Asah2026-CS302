import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import {
  updateReminder,
  type ReminderDetailResponse,
  type ReminderType,
} from "../api/reminders.ts";
import { getScheduleDetail } from "../api/schedules.ts";
import { ApiError } from "../lib/api.ts";
import { SchedulePicker } from "./SchedulePicker.tsx";
import { Button, Field } from "./ui.tsx";

interface ReminderEditFormProps {
  reminderId: string;
  currentType: ReminderType;
  currentScheduleId: string;
}

export function ReminderEditForm({
  reminderId,
  currentType,
  currentScheduleId,
}: ReminderEditFormProps) {
  const queryClient = useQueryClient();
  const [type, setType] = useState<ReminderType>(currentType);
  const [scheduleId, setScheduleId] = useState(currentScheduleId);
  const [prevPropsKey, setPrevPropsKey] = useState(`${currentType}|${currentScheduleId}`);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const nextPropsKey = `${currentType}|${currentScheduleId}`;
  if (nextPropsKey !== prevPropsKey) {
    setPrevPropsKey(nextPropsKey);
    setType(currentType);
    setScheduleId(currentScheduleId);
  }

  const cachedSchedule =
    queryClient.getQueryData<ReminderDetailResponse>(["reminder", reminderId])?.schedule ?? null;
  const currentScheduleQuery = useQuery({
    queryKey: ["schedule", "reminder-edit-current", currentScheduleId],
    queryFn: async () => (await getScheduleDetail(currentScheduleId)).schedule,
    enabled: !cachedSchedule && Boolean(currentScheduleId),
  });
  const currentSchedule = cachedSchedule ?? currentScheduleQuery.data ?? null;

  const mutation = useMutation({
    mutationFn: () => updateReminder(reminderId, { type, scheduleId }),
    onSuccess: async () => {
      setErrorMsg(null);
      setSavedNotice("Perubahan reminder tersimpan.");
      await queryClient.invalidateQueries({ queryKey: ["reminder", reminderId] });
      await queryClient.invalidateQueries({ queryKey: ["reminders"] });
    },
    onError: (err: unknown) => {
      setSavedNotice(null);
      setErrorMsg(err instanceof ApiError ? err.message : "Gagal mengubah reminder.");
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSavedNotice(null);
    mutation.mutate();
  }

  return (
    <section className="rounded-xl border border-border bg-white p-5">
      <h2 className="text-lg font-bold text-text">Ubah Reminder</h2>
      <p className="mt-1 text-xs text-muted">
        Mengganti jadwal terkait akan menandai draft yang ada sebagai perlu ditinjau ulang.
      </p>

      {errorMsg ? (
        <div
          role="alert"
          className="mt-3 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger"
        >
          {errorMsg}
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        <Field id="edit-reminder-type" label="Ubah tipe reminder">
          {(controlProps) => (
            <select
              value={type}
              onChange={(e) => setType(e.target.value as ReminderType)}
              className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text sm:max-w-xs"
              {...controlProps}
            >
              <option value="REMINDER">Pengingat Kelas</option>
              <option value="FOLLOW_UP">Follow-up</option>
            </select>
          )}
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <SchedulePicker
            id="edit-reminder-schedule"
            dateInputId="edit-reminder-schedule-date"
            label="Ubah jadwal reminder"
            value={scheduleId}
            onChange={setScheduleId}
            currentSchedule={currentSchedule}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            {savedNotice ? (
              <span className="text-sm font-medium text-emerald-700">{savedNotice}</span>
            ) : null}
          </div>
          <Button type="submit" variant="secondary" loading={mutation.isPending}>
            Simpan perubahan reminder
          </Button>
        </div>
      </form>
    </section>
  );
}
