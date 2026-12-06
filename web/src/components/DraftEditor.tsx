import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { saveDraft, type DraftRecord, type DraftSource } from "../api/drafts.ts";
import { ApiError } from "../lib/api.ts";
import { Button, Field } from "./ui.tsx";

interface DraftEditorProps {
  reminderId: string;
  draft: DraftRecord | null;
  locked: boolean;
}

const SOURCE_LABELS: Record<DraftSource, string> = {
  GEMINI: "AI Gemini",
  TEMPLATE: "Template",
  MANUAL: "Manual",
};

export function DraftEditor({ reminderId, draft, locked }: DraftEditorProps) {
  const queryClient = useQueryClient();
  const initialContent = draft?.content ?? "";
  const [content, setContent] = useState(initialContent);
  const [source, setSource] = useState<DraftSource>(draft?.source ?? "MANUAL");
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [prevKey, setPrevKey] = useState(
    `${draft?.content ?? ""}|${draft?.isStale ?? false}|${draft?.source ?? ""}`,
  );

  const nextKey = `${draft?.content ?? ""}|${draft?.isStale ?? false}|${draft?.source ?? ""}`;
  if (nextKey !== prevKey) {
    setPrevKey(nextKey);
    setContent(draft?.content ?? "");
    setSource(draft?.source ?? "MANUAL");
  }

  const mutation = useMutation({
    mutationFn: () =>
      saveDraft(reminderId, {
        content: content.trim(),
        source: content === initialContent ? source : "MANUAL",
      }),
    onSuccess: async (res) => {
      setErrorMsg(null);
      setSavedNotice("Tersimpan");
      setContent(res.draft.content);
      setSource(res.draft.source);
      await queryClient.invalidateQueries({ queryKey: ["reminder", reminderId] });
      await queryClient.invalidateQueries({ queryKey: ["reminders"] });
    },
    onError: (err: unknown) => {
      setSavedNotice(null);
      setErrorMsg(err instanceof ApiError ? err.message : "Gagal menyimpan draft.");
    },
  });

  const isBlank = content.trim().length === 0;
  const isOverLimit = content.trim().length > 1000;
  const unchanged = content === initialContent && !draft?.isStale;
  const disableSave = locked || isBlank || isOverLimit || unchanged;

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (disableSave) {
      return;
    }
    setErrorMsg(null);
    mutation.mutate();
  }

  return (
    <section className="rounded-xl border border-border bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold text-text">Draft Pesan</h2>
        {draft ? (
          <span className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs font-medium text-muted">
            {SOURCE_LABELS[draft.source]}
          </span>
        ) : null}
      </div>

      {draft?.isStale && !locked ? (
        <div
          role="alert"
          className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900"
        >
          Jadwal berubah — tinjau &amp; simpan ulang draft sebelum menandai reminder terkirim.
        </div>
      ) : null}

      {locked ? (
        <p className="mt-2 text-xs text-muted">
          Reminder sudah terkirim atau selesai; draft hanya dapat dibaca sebagai catatan.
        </p>
      ) : null}

      <form onSubmit={handleSubmit} className="mt-4 space-y-3">
        <Field
          id="draft-content"
          label="Isi pesan reminder"
          hint={`${content.length} / 1000 karakter`}
          error={
            errorMsg ?? (isOverLimit ? "Draft maksimal 1000 karakter" : undefined)
          }
        >
          {(controlProps) => (
            <textarea
              rows={5}
              readOnly={locked}
              value={content}
              onChange={(e) => {
                setSavedNotice(null);
                setErrorMsg(null);
                setContent(e.target.value);
              }}
              placeholder="Tulis pesan reminder WhatsApp untuk customer..."
              className="w-full rounded-lg border border-border px-3 py-2 text-sm text-text read-only:bg-surface"
              {...controlProps}
            />
          )}
        </Field>

        {!locked ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              {savedNotice ? (
                <span className="text-sm font-medium text-emerald-700">{savedNotice}</span>
              ) : null}
            </div>
            <Button type="submit" disabled={disableSave} loading={mutation.isPending}>
              {draft?.isStale ? "Tinjau & simpan ulang" : "Simpan draft"}
            </Button>
          </div>
        ) : null}
      </form>
    </section>
  );
}
