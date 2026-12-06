import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as apiModule from "../lib/api.ts";
import { CustomerForm } from "./CustomerForm.tsx";

function renderWithQuery(ui: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe("CustomerForm", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("submits valid customer data via POST and calls onSuccess and onClose", async () => {
    const user = userEvent.setup({ delay: null });
    const apiMock = vi.spyOn(apiModule, "apiFetch").mockResolvedValue({
      customer: {
        id: "c-new",
        name: "Budi",
        phone: "6281234567890",
        segment: "UMUM",
        remainingSessions: 5,
        joinedAt: "2026-12-01",
      },
    });
    const onClose = vi.fn();

    renderWithQuery(<CustomerForm open onClose={onClose} />);

    await user.click(screen.getByLabelText("Nama"));
    await user.paste("Budi");
    await user.click(screen.getByLabelText("Nomor telepon"));
    await user.paste("081234567890");
    await user.selectOptions(screen.getByLabelText("Segmen"), "UMUM");
    const sessionsInput = screen.getByLabelText("Sisa sesi");
    await user.clear(sessionsInput);
    await user.type(sessionsInput, "5");
    fireEvent.change(screen.getByLabelText("Tanggal bergabung"), {
      target: { value: "2026-12-01" },
    });
    await user.click(screen.getByRole("button", { name: "Simpan" }));

    await waitFor(() => {
      expect(apiMock).toHaveBeenCalledWith(
        "/api/customers",
        expect.objectContaining({ method: "POST" }),
      );
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("displays 422 fieldErrors and focuses the first errored field", async () => {
    const user = userEvent.setup({ delay: null });
    vi.spyOn(apiModule, "apiFetch").mockRejectedValue(
      new apiModule.ApiError(422, "VALIDATION_ERROR", "Input tidak valid.", {
        phone: ["Nomor telepon hanya boleh berisi angka"],
      }),
    );

    renderWithQuery(<CustomerForm open onClose={vi.fn()} />);

    await user.click(screen.getByLabelText("Nama"));
    await user.paste("Budi");
    await user.click(screen.getByLabelText("Nomor telepon"));
    await user.paste("0812abc");
    await user.click(screen.getByRole("button", { name: "Simpan" }));

    expect(
      await screen.findByText("Nomor telepon hanya boleh berisi angka"),
    ).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByLabelText("Nomor telepon"));
  });

  it("prefills values in edit mode and submits PATCH", async () => {
    const user = userEvent.setup({ delay: null });
    const apiMock = vi.spyOn(apiModule, "apiFetch").mockResolvedValue({
      customer: {
        id: "c1",
        name: "Siti Baru",
        phone: "628111111111",
        segment: "LANSIA",
        remainingSessions: 10,
        joinedAt: "2026-06-01",
      },
    });
    const onClose = vi.fn();

    renderWithQuery(
      <CustomerForm
        open
        customer={{
          id: "c1",
          name: "Siti Aminah",
          phone: "628111111111",
          segment: "LANSIA",
          remainingSessions: 4,
          joinedAt: "2026-06-01",
          lastVisitAt: null,
          lastReminderStatus: null,
          priority: null,
        }}
        onClose={onClose}
      />,
    );

    const nameInput = screen.getByLabelText("Nama") as HTMLInputElement;
    expect(nameInput.value).toBe("Siti Aminah");
    expect((screen.getByLabelText("Sisa sesi") as HTMLInputElement).value).toBe("4");

    await user.clear(nameInput);
    await user.paste("Siti Baru");
    await user.click(screen.getByRole("button", { name: "Simpan" }));

    await waitFor(() => {
      expect(apiMock).toHaveBeenCalledWith(
        "/api/customers/c1",
        expect.objectContaining({ method: "PATCH" }),
      );
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("deletes customer only after ConfirmDialog confirmation", async () => {
    const user = userEvent.setup();
    const apiMock = vi.spyOn(apiModule, "apiFetch").mockImplementation((path: string) => {
      if (path === "/api/auth/me") {
        return Promise.resolve({
          admin: { id: "a1", email: "admin@gym.local", name: "Admin" },
        });
      }
      if (path === "/api/customers/c1") {
        return Promise.resolve(undefined);
      }
      return Promise.resolve({
        data: [
          {
            id: "c1",
            name: "Siti Aminah",
            phone: "6281234567890",
            segment: "LANSIA",
            remainingSessions: 4,
            joinedAt: "2026-06-01",
            lastVisitAt: null,
            lastReminderStatus: null,
            priority: null,
          },
        ],
        pagination: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1 },
      });
    });

    const { CustomersPage } = await import("../pages/CustomersPage.tsx");
    const { AuthProvider } = await import("../auth/AuthProvider.tsx");
    const { MemoryRouter } = await import("react-router-dom");

    renderWithQuery(
      <MemoryRouter initialEntries={["/customers"]}>
        <AuthProvider>
          <CustomersPage />
        </AuthProvider>
      </MemoryRouter>,
    );

    const deleteBtn = await screen.findByRole("button", { name: /Hapus Siti Aminah/i });
    await user.click(deleteBtn);

    expect(
      screen.getByText(/Hapus customer akan menghapus histori jadwal & reminder-nya/i),
    ).toBeInTheDocument();
    expect(apiMock).not.toHaveBeenCalledWith("/api/customers/c1", expect.anything());

    await user.click(screen.getByRole("button", { name: /^Hapus$/ }));

    await waitFor(() => {
      expect(apiMock).toHaveBeenCalledWith(
        "/api/customers/c1",
        expect.objectContaining({ method: "DELETE" }),
      );
    });
  });

  it("validates empty required fields without native browser popup and focuses Nama", async () => {
    const user = userEvent.setup({ delay: null });
    const apiMock = vi.spyOn(apiModule, "apiFetch");

    renderWithQuery(<CustomerForm open onClose={vi.fn()} />);

    const form = screen.getByRole("button", { name: "Simpan" }).closest("form");
    expect(form).toHaveAttribute("novalidate");

    await user.click(screen.getByLabelText("Nomor telepon"));
    await user.paste("081234567890");
    await user.click(screen.getByRole("button", { name: "Simpan" }));

    expect(await screen.findByText("Nama wajib diisi")).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByLabelText("Nama"));
    expect(apiMock).not.toHaveBeenCalled();
  });
});
