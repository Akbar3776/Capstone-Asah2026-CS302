import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CustomerImport } from "./CustomerImport.tsx";

function renderCustomerImport(open = true, onClose = vi.fn()) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const invalidateSpy = vi.spyOn(client, "invalidateQueries");
  render(
    <QueryClientProvider client={client}>
      <CustomerImport open={open} onClose={onClose} />
    </QueryClientProvider>,
  );
  return { client, invalidateSpy, onClose };
}

describe("CustomerImport", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("uploads selected CSV file, sends contents to /api/customers/import, shows status, and invalidates customers query", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ created: 2 }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const { invalidateSpy } = renderCustomerImport(true);
    const csvContent = [
      "name,phone,segment,remaining_sessions,joined_at",
      "Siti,081122334455,IBU,5,2026-06-01",
      "Budi,6281234567890,UMUM,3,2026-06-02",
    ].join("\n");
    const file = new File([csvContent], "customers.csv", { type: "text/csv" });

    const input = screen.getByLabelText(/File CSV/i);
    await user.upload(input, file);
    await user.click(screen.getByRole("button", { name: "Impor" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/customers/import",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ csv: csvContent }),
        }),
      );
    });

    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent(/2/);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["customers"] });
  });

  it("displays accessible per-row validation errors when import returns 422 IMPORT_INVALID", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: "IMPORT_INVALID",
            message: "Impor gagal: ditemukan 2 kesalahan.",
            details: {
              rows: [
                { line: 2, field: "phone", message: "Nomor telepon hanya boleh berisi angka" },
                { line: 4, field: "segment", message: "Segmen tidak valid" },
              ],
            },
          },
        }),
        { status: 422, headers: { "Content-Type": "application/json" } },
      ),
    );

    renderCustomerImport(true);
    const file = new File(["name,phone,segment,remaining_sessions,joined_at\n"], "bad.csv", {
      type: "text/csv",
    });

    await user.upload(screen.getByLabelText(/File CSV/i), file);
    await user.click(screen.getByRole("button", { name: "Impor" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/Impor gagal/i);
    expect(within(alert).getByText(/Baris 2/i)).toHaveTextContent(
      /Nomor telepon hanya boleh berisi angka/i,
    );
    expect(within(alert).getByText(/Baris 4/i)).toHaveTextContent(/Segmen tidak valid/i);
  });

  it("triggers downloadable sample CSV with required header and 6280000 prefix", async () => {
    const user = userEvent.setup();
    let capturedBlob: Blob | null = null;
    const createObjSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockImplementation((obj: Blob | MediaSource) => {
        capturedBlob = obj as Blob;
        return "blob:sample-csv";
      });
    const revokeSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);

    renderCustomerImport(true);
    await user.click(screen.getByRole("button", { name: /Unduh contoh/i }));

    expect(createObjSpy).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeSpy).toHaveBeenCalledWith("blob:sample-csv");
    expect(capturedBlob).not.toBeNull();
    const text = await capturedBlob!.text();
    expect(text).toContain("name,phone,segment,remaining_sessions,joined_at");
    expect(text).toContain("6280000");
  });
});
