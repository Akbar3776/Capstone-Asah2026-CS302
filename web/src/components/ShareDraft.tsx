import { useState } from "react";
import type { DraftRecord } from "../api/drafts.ts";
import { Button } from "./ui.tsx";

interface ShareDraftProps {
  phone: string;
  draft: DraftRecord | null;
}

function fallbackCopyText(text: string): boolean {
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.left = "-9999px";
  document.body.appendChild(textarea);
  textarea.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } finally {
    document.body.removeChild(textarea);
  }
  return ok;
}

export function ShareDraft({ phone, draft }: ShareDraftProps) {
  const [copiedContent, setCopiedContent] = useState<string | null>(null);
  const [failedContent, setFailedContent] = useState<string | null>(null);

  if (!draft || !draft.content.trim() || draft.isStale) {
    return null;
  }

  const digits = phone.replace(/\D/g, "");
  const waUrl = `https://wa.me/${digits}?text=${encodeURIComponent(draft.content)}`;
  const copied = copiedContent === draft.content;
  const copyFailed = !copied && failedContent === draft.content;

  async function handleCopy() {
    if (!draft) {
      return;
    }
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(draft.content);
        setFailedContent(null);
        setCopiedContent(draft.content);
        return;
      }
    } catch {
      // Lanjut ke fallback textarea bila Clipboard API diblokir
    }

    const ok = fallbackCopyText(draft.content);
    setFailedContent(ok ? null : draft.content);
    setCopiedContent(ok ? draft.content : null);
  }

  return (
    <section className="rounded-xl border border-border bg-white p-6">
      <div className="space-y-3">
        <div>
          <h2 className="text-lg font-bold text-text">Kirim Pesan</h2>
          <p className="mt-1 text-xs text-muted">
            Buka WhatsApp atau salin teks untuk mengirim pesan, lalu klik &ldquo;Tandai Terkirim&rdquo;
            setelah terkirim.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              void handleCopy();
            }}
          >
            Salin
          </Button>
          <a
            href={waUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-10 items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:opacity-95"
          >
            Buka WhatsApp
          </a>
          <span role="status" aria-live="polite" className="text-xs font-semibold text-primary">
            {copied ? "Disalin" : copyFailed ? "Gagal menyalin otomatis" : ""}
          </span>
        </div>
      </div>
    </section>
  );
}
