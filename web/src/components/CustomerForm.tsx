import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  createCustomer,
  updateCustomer,
  type CustomerListItem,
  type Segment,
} from "../api/customers.ts";
import { ApiError } from "../lib/api.ts";
import { Button, Field } from "./ui.tsx";

interface CustomerFormProps {
  open: boolean;
  customer?: CustomerListItem | null;
  onClose: () => void;
}

const FIELD_ORDER = ["name", "phone", "segment", "remainingSessions", "joinedAt"] as const;

export function CustomerForm({ open, customer, onClose }: CustomerFormProps) {
  const queryClient = useQueryClient();
  const isEdit = Boolean(customer);

  const [name, setName] = useState(customer?.name ?? "");
  const [phone, setPhone] = useState(customer?.phone ?? "");
  const [segment, setSegment] = useState<Segment>(customer?.segment ?? "UMUM");
  const [remainingSessions, setRemainingSessions] = useState(
    String(customer?.remainingSessions ?? 0),
  );
  const [joinedAt, setJoinedAt] = useState(customer?.joinedAt ?? "");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDialogElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const segmentRef = useRef<HTMLSelectElement>(null);
  const sessionsRef = useRef<HTMLInputElement>(null);
  const joinedAtRef = useRef<HTMLInputElement>(null);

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

  function focusFirstErroredField(errors: Record<string, string[]>) {
    const refs: Record<(typeof FIELD_ORDER)[number], HTMLElement | null> = {
      name: nameRef.current,
      phone: phoneRef.current,
      segment: segmentRef.current,
      remainingSessions: sessionsRef.current,
      joinedAt: joinedAtRef.current,
    };
    for (const key of FIELD_ORDER) {
      if (errors[key]?.length) {
        refs[key]?.focus();
        break;
      }
    }
  }

  const mutation = useMutation({
    mutationFn: async () => {
      const payload = {
        name: name.trim(),
        phone: phone.trim(),
        segment,
        remainingSessions: Number(remainingSessions),
        ...(joinedAt ? { joinedAt } : {}),
      };
      if (customer) {
        return updateCustomer(customer.id, payload);
      }
      return createCustomer(payload);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["customers"] });
      onClose();
    },
    onError: (err: unknown) => {
      if (err instanceof ApiError) {
        if (Object.keys(err.fieldErrors).length > 0) {
          setFieldErrors(err.fieldErrors);
          focusFirstErroredField(err.fieldErrors);
          setFormError(null);
          return;
        }
        if (err.code === "PHONE_TAKEN") {
          const phoneErrors = { phone: [err.message] };
          setFieldErrors(phoneErrors);
          focusFirstErroredField(phoneErrors);
          setFormError(null);
          return;
        }
        setFormError(err.message);
        return;
      }
      setFormError("Gagal menyimpan data customer.");
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const clientErrors: Record<string, string[]> = {};
    if (name.trim() === "") {
      clientErrors.name = ["Nama wajib diisi"];
    }
    if (phone.trim() === "") {
      clientErrors.phone = ["Nomor telepon wajib diisi"];
    }
    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors);
      focusFirstErroredField(clientErrors);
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
      aria-labelledby="customer-form-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-auto w-full max-w-lg rounded-xl border border-border bg-white p-6 text-text shadow-lg backdrop:bg-slate-900/40"
    >
      <h2 id="customer-form-title" className="text-lg font-bold text-text">
        {isEdit ? "Ubah Customer" : "Tambah Customer"}
      </h2>

      {formError ? (
        <div
          role="alert"
          className="mt-3 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger"
        >
          {formError}
        </div>
      ) : null}

      <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-4">
        <Field id="customer-name" label="Nama" error={fieldErrors.name?.[0]}>
          {(controlProps) => (
            <input
              ref={nameRef}
              type="text"
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-border px-3 py-2 text-sm text-text"
              {...controlProps}
            />
          )}
        </Field>

        <Field
          id="customer-phone"
          label="Nomor telepon"
          hint="Format: 08... atau +628... (disimpan 62...)"
          error={fieldErrors.phone?.[0]}
        >
          {(controlProps) => (
            <input
              ref={phoneRef}
              type="tel"
              inputMode="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full rounded-lg border border-border px-3 py-2 text-sm text-text"
              {...controlProps}
            />
          )}
        </Field>

        <Field id="customer-segment" label="Segmen" error={fieldErrors.segment?.[0]}>
          {(controlProps) => (
            <select
              ref={segmentRef}
              value={segment}
              onChange={(e) => setSegment(e.target.value as Segment)}
              className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text"
              {...controlProps}
            >
              <option value="LANSIA">Lansia</option>
              <option value="IBU">Ibu</option>
              <option value="MENENGAH_ATAS">Menengah Atas</option>
              <option value="UMUM">Umum</option>
            </select>
          )}
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id="customer-sessions"
            label="Sisa sesi"
            error={fieldErrors.remainingSessions?.[0]}
          >
            {(controlProps) => (
              <input
                ref={sessionsRef}
                type="number"
                min={0}
                max={500}
                value={remainingSessions}
                onChange={(e) => setRemainingSessions(e.target.value)}
                className="w-full rounded-lg border border-border px-3 py-2 text-sm text-text"
                {...controlProps}
              />
            )}
          </Field>

          <Field
            id="customer-joined-at"
            label="Tanggal bergabung"
            error={fieldErrors.joinedAt?.[0]}
          >
            {(controlProps) => (
              <input
                ref={joinedAtRef}
                type="date"
                value={joinedAt}
                onChange={(e) => setJoinedAt(e.target.value)}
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
