import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import { generateDraft, saveDraft, type DraftRecord, type DraftSource } from "../api/drafts.ts";
import { ApiError } from "../lib/api.ts";
import { Button, ConfirmDialog, Field } from "./ui.tsx";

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
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const initialContent = draft?.content ?? "";
  const [content, setContent] = useState(initialContent);
  const [source, setSource] = useState<DraftSource>(draft?.source ?? "MANUAL");
  const [generatedContent, setGeneratedContent] = useState<string | null>(null);
  const [hasUnsavedAi, setHasUnsavedAi] = useState(false);
  const [confirmOverwriteOpen, setConfirmOverwriteOpen] = useState(false);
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
    setGeneratedContent(null);
    setHasUnsavedAi(false);
    setConfirmOverwriteOpen(false);
  }

  const mutation = useMutation({
    mutationFn: () => {
      const saveSource: DraftSource =
        generatedContent !== null
          ? content === generatedContent
            ? source
            : "MANUAL"
          : content === initialContent
            ? source
            : "MANUAL";
      return saveDraft(reminderId, {
        content: content.trim(),
        source: saveSource,
      });
    },
    onSuccess: async (res) => {
      setErrorMsg(null);
      setSavedNotice("Tersimpan");
      setHasUnsavedAi(false);
      setGeneratedContent(null);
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

  const generateMutation = useMutation({
    mutationFn: () => generateDraft(reminderId),
    onSuccess: (res) => {
      setErrorMsg(null);
      setSavedNotice(null);
      setConfirmOverwriteOpen(false);
      setContent(res.content);
      setSource(res.source);
      setGeneratedContent(res.content);
      setHasUnsavedAi(true);
    },
    onError: (err: unknown) => {
      setConfirmOverwriteOpen(false);
      setSavedNotice(null);
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : "Layanan AI tidak tersedia. Tulis draft secara manual.",
      );
      textareaRef.current?.focus();
    },
  });

  const isBlank = content.trim().length === 0;
  const isOverLimit = content.trim().length > 1000;
  const unchanged = content === initialContent && !draft?.isStale && !hasUnsavedAi;
  const disableSave = locked || isBlank || isOverLimit || unchanged;
  const isDirty = !locked && !savedNotice && (hasUnsavedAi || content !== initialContent);
  const showSourceBadge = draft !== null || hasUnsavedAi;

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (disableSave) {
      return;
    }
    setErrorMsg(null);
    mutation.mutate();
  }

  function handleGenerateClick() {
    if (generateMutation.isPending) {
      return;
    }
    setErrorMsg(null);
    if (!isBlank) {
      setConfirmOverwriteOpen(true);
      return;
    }
    generateMutation.mutate();
  }

  return (
    <section className="rounded-xl border border-border bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-bold text-text">Draft Pesan</h2>
          {isDirty ? (
            <span className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-900">
              Belum disimpan
            </span>
          ) : null}
        </div>
        {showSourceBadge ? (
          <span className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs font-medium text-muted">
            {SOURCE_LABELS[source]}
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
          error={errorMsg ?? (isOverLimit ? "Draft maksimal 1000 karakter" : undefined)}
        >
          {(controlProps) => (
            <textarea
              ref={textareaRef}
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
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={generateMutation.isPending}
                onClick={handleGenerateClick}
              >
                {generateMutation.isPending ? "Membuat draft…" : "Buat Draft dengan AI"}
              </Button>
              <Button type="submit" disabled={disableSave} loading={mutation.isPending}>
                {draft?.isStale ? "Tinjau & simpan ulang" : "Simpan draft"}
              </Button>
            </div>
          </div>
        ) : null}
      </form>

      <ConfirmDialog
        open={confirmOverwriteOpen}
        title="Timpa draft yang ada?"
        message="Draft saat ini di editor akan diganti dengan hasil baru dari AI."
        confirmLabel="Ya, buat ulang"
        onConfirm={() => {
          setConfirmOverwriteOpen(false);
          generateMutation.mutate();
        }}
        onCancel={() => setConfirmOverwriteOpen(false)}
      />
    </section>
  );
}
