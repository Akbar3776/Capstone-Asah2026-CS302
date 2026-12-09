import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  CustomerImportError,
  importCustomersCsv,
  type CustomerImportRowError,
} from "../api/customers.ts";
import { Button } from "./ui.tsx";

interface CustomerImportProps {
  open: boolean;
  onClose: () => void;
}

const SAMPLE_CSV = [
  "name,phone,segment,remaining_sessions,joined_at",
  "Siti Rahayu,6280000123456,IBU,8,2026-06-01",
].join("\n") + "\n";

export function CustomerImport({ open, onClose }: CustomerImportProps) {
  const queryClient = useQueryClient();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<CustomerImportRowError[]>([]);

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
    mutationFn: async (file: File) => {
      const csv = await file.text();
      return importCustomersCsv(csv);
    },
    onSuccess: async (result) => {
      setErrorMessage(null);
      setRowErrors([]);
      setStatusMessage(`Berhasil mengimpor ${result.created} customer.`);
      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      await queryClient.invalidateQueries({ queryKey: ["customers"] });
    },
    onError: (err: unknown) => {
      setStatusMessage(null);
      if (err instanceof CustomerImportError) {
        setErrorMessage(err.message);
        setRowErrors(err.rows);
        return;
      }
      setErrorMessage("Gagal mengimpor file CSV.");
      setRowErrors([]);
    },
  });

  function handleDownloadSample() {
    const blob = new Blob([SAMPLE_CSV], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "contoh-customers.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedFile) {
      setStatusMessage(null);
      setErrorMessage("Pilih file CSV terlebih dahulu.");
      setRowErrors([]);
      return;
    }
    setStatusMessage(null);
    setErrorMessage(null);
    setRowErrors([]);
    mutation.mutate(selectedFile);
  }

  if (!open) {
    return null;
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="customer-import-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-auto w-full max-w-lg rounded-xl border border-border bg-white p-6 text-text shadow-lg backdrop:bg-slate-900/40"
    >
      <h2 id="customer-import-title" className="text-lg font-bold text-text">
        Impor Customer dari CSV
      </h2>
      <p className="mt-1 text-xs text-muted">
        Format header wajib: <code>name,phone,segment,remaining_sessions,joined_at</code> (maks.
        500 baris). Prioritas customer baru berstatus <strong>Belum ada</strong> sampai admin
        menekan <strong>Muat ulang prioritas</strong>.
      </p>

      <div className="mt-3">
        <Button type="button" variant="secondary" onClick={handleDownloadSample}>
          Unduh contoh
        </Button>
      </div>

      {statusMessage ? (
        <div
          role="status"
          className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
        >
          {statusMessage}
        </div>
      ) : null}

      {errorMessage ? (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger"
        >
          <p className="font-medium">{errorMessage}</p>
          {rowErrors.length > 0 ? (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
              {rowErrors.map((row, idx) => (
                <li key={`${row.line}-${row.field}-${idx}`}>
                  Baris {row.line} ({row.field}): {row.message}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        <div>
          <label htmlFor="customer-csv-file" className="block text-sm font-medium text-text">
            File CSV
          </label>
          <input
            ref={fileInputRef}
            id="customer-csv-file"
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => {
              const file = e.target.files?.[0] ?? null;
              setSelectedFile(file);
              setErrorMessage(null);
              setRowErrors([]);
            }}
            className="mt-1 block w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Tutup
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? "Mengimpor…" : "Impor"}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
