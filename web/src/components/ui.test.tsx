import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../auth/AuthProvider.tsx";
import { AppShell } from "./AppShell.tsx";
import { Button, ConfirmDialog, EmptyState, ErrorState, Field, Pagination, Skeleton } from "./ui.tsx";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("UI primitives & AppShell", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders Field with label and links error via aria-describedby", () => {
    render(
      <Field id="customer-name" label="Nama Customer" error="Nama wajib diisi">
        <input type="text" />
      </Field>,
    );

    const input = screen.getByLabelText("Nama Customer");
    expect(input).toHaveAttribute("aria-invalid", "true");
    const describedBy = input.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy ?? "")).toHaveTextContent("Nama wajib diisi");
  });

  it("ConfirmDialog calls onConfirm only on confirm click and calls onCancel on Escape", async () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const user = userEvent.setup();

    render(
      <ConfirmDialog
        open
        title="Hapus item"
        message="Yakin ingin menghapus?"
        confirmLabel="Hapus"
        cancelLabel="Batal"
        danger
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    const cancelBtn = screen.getByRole("button", { name: "Batal" });
    expect(cancelBtn).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Hapus" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("renders Button, Skeleton, EmptyState, and ErrorState with retry", async () => {
    const onRetry = vi.fn();
    const user = userEvent.setup();

    render(
      <div>
        <Button loading>Menyimpan</Button>
        <Skeleton lines={2} />
        <EmptyState title="Kosong" description="Belum ada data." />
        <ErrorState message="Gagal memuat" onRetry={onRetry} />
      </div>,
    );

    expect(screen.getByRole("button", { name: /Menyimpan/i })).toBeDisabled();
    expect(screen.getByText("Kosong")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Coba lagi" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("AppShell provides accessible nav links, mobile toggle aria-expanded, main landmark, and logout", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ admin: { id: "a1", email: "admin@gymnasyum.local", name: "Admin" } }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const user = userEvent.setup();

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <AuthProvider>
            <AppShell>
              <p>Konten utama</p>
            </AppShell>
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByRole("main")).toHaveTextContent("Konten utama");
    expect(screen.getByRole("link", { name: "Jadwal" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Customer" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Reminder" })).toBeInTheDocument();

    const menuToggle = screen.getByRole("button", { name: /Menu/i });
    expect(menuToggle).toHaveAttribute("aria-expanded", "false");
    await user.click(menuToggle);
    expect(menuToggle).toHaveAttribute("aria-expanded", "true");

    await user.click(screen.getByRole("button", { name: "Keluar" }));
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth/logout",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("Pagination renders label, disables boundary buttons, calls onPageChange, and hides when empty", async () => {
    const onPageChange = vi.fn();
    const user = userEvent.setup();

    const { rerender } = render(
      <Pagination
        page={1}
        totalPages={3}
        totalItems={45}
        itemLabel="jadwal"
        onPageChange={onPageChange}
      />,
    );

    expect(screen.getByText("Halaman 1 dari 3 (45 jadwal)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sebelumnya" })).toBeDisabled();
    const nextBtn = screen.getByRole("button", { name: "Berikutnya" });
    expect(nextBtn).toBeEnabled();
    await user.click(nextBtn);
    expect(onPageChange).toHaveBeenCalledWith(2);

    rerender(
      <Pagination
        page={3}
        totalPages={3}
        totalItems={45}
        itemLabel="jadwal"
        onPageChange={onPageChange}
      />,
    );
    expect(screen.getByRole("button", { name: "Sebelumnya" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Berikutnya" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Sebelumnya" }));
    expect(onPageChange).toHaveBeenCalledWith(2);

    rerender(
      <Pagination
        page={1}
        totalPages={0}
        totalItems={0}
        itemLabel="jadwal"
        onPageChange={onPageChange}
      />,
    );
    expect(screen.queryByRole("button", { name: "Berikutnya" })).not.toBeInTheDocument();
  });
});
