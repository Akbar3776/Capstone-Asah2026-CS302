import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as apiModule from "../lib/api.ts";
import { DraftEditor } from "./DraftEditor.tsx";

function renderEditor(ui: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe("DraftEditor", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("disables save when blank or unchanged, saves edited draft via PUT, and shows Tersimpan", async () => {
    const user = userEvent.setup();
    const apiMock = vi.spyOn(apiModule, "apiFetch").mockResolvedValue({
      draft: {
        id: "d1",
        reminderId: "r1",
        content: "Halo Ibu Siti, kelas jam 08.00.",
        source: "MANUAL",
        isStale: false,
        updatedAt: "2026-12-06T00:00:00.000Z",
      },
    });

    renderEditor(
      <DraftEditor
        reminderId="r1"
        locked={false}
        draft={{
          id: "d1",
          reminderId: "r1",
          content: "Halo Ibu Siti",
          source: "GEMINI",
          isStale: false,
          updatedAt: "2026-12-06T00:00:00.000Z",
        }}
      />,
    );

    expect(screen.getByText("AI Gemini")).toBeInTheDocument();
    const saveBtn = screen.getByRole("button", { name: /Simpan draft/i });
    expect(saveBtn).toBeDisabled();

    const textarea = screen.getByLabelText("Isi pesan reminder") as HTMLTextAreaElement;
    await user.clear(textarea);
    expect(saveBtn).toBeDisabled();

    await user.type(textarea, "Halo Ibu Siti, kelas jam 08.00.");
    expect(saveBtn).toBeEnabled();
    await user.click(saveBtn);

    await waitFor(() => {
      expect(apiMock).toHaveBeenCalledWith(
        "/api/reminders/r1/draft",
        expect.objectContaining({
          method: "PUT",
          body: JSON.stringify({
            content: "Halo Ibu Siti, kelas jam 08.00.",
            source: "MANUAL",
          }),
        }),
      );
    });
    expect(await screen.findByText(/Tersimpan/i)).toBeInTheDocument();
  });

  it("shows stale banner and allows re-saving stale draft without editing text", async () => {
    const user = userEvent.setup();
    const apiMock = vi.spyOn(apiModule, "apiFetch").mockResolvedValue({
      draft: {
        id: "d1",
        reminderId: "r1",
        content: "Halo Ibu Siti",
        source: "MANUAL",
        isStale: false,
        updatedAt: "2026-12-06T00:00:00.000Z",
      },
    });

    renderEditor(
      <DraftEditor
        reminderId="r1"
        locked={false}
        draft={{
          id: "d1",
          reminderId: "r1",
          content: "Halo Ibu Siti",
          source: "TEMPLATE",
          isStale: true,
          updatedAt: "2026-12-06T00:00:00.000Z",
        }}
      />,
    );

    expect(screen.getByText(/Jadwal berubah — tinjau & simpan ulang draft/i)).toBeInTheDocument();
    expect(screen.getByText("Template")).toBeInTheDocument();

    const resaveBtn = screen.getByRole("button", { name: /Tinjau & simpan ulang/i });
    expect(resaveBtn).toBeEnabled();
    await user.click(resaveBtn);

    await waitFor(() => {
      expect(apiMock).toHaveBeenCalledWith(
        "/api/reminders/r1/draft",
        expect.objectContaining({ method: "PUT" }),
      );
    });
  });

  it("renders read-only in locked mode without save capability", () => {
    renderEditor(
      <DraftEditor
        reminderId="r1"
        locked
        draft={{
          id: "d1",
          reminderId: "r1",
          content: "Pesan terkirim",
          source: "MANUAL",
          isStale: false,
          updatedAt: "2026-12-06T00:00:00.000Z",
        }}
      />,
    );

    const textarea = screen.getByLabelText("Isi pesan reminder") as HTMLTextAreaElement;
    expect(textarea).toHaveAttribute("readonly");
    expect(screen.queryByRole("button", { name: /Simpan/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Buat Draft dengan AI/i })).not.toBeInTheDocument();
  });

  it("generates AI draft into textarea as Belum disimpan without auto-saving, and disables button during request", async () => {
    const user = userEvent.setup();
    let resolveGenerate!: (value: unknown) => void;
    const apiMock = vi.spyOn(apiModule, "apiFetch").mockImplementation((path: string) => {
      if (path === "/api/reminders/r1/draft/generate") {
        return new Promise((resolve) => {
          resolveGenerate = resolve;
        });
      }
      return Promise.resolve({});
    });

    renderEditor(<DraftEditor reminderId="r1" locked={false} draft={null} />);

    const genBtn = screen.getByRole("button", { name: "Buat Draft dengan AI" });
    await user.click(genBtn);

    const loadingBtn = screen.getByRole("button", { name: "Membuat draft…" });
    expect(loadingBtn).toBeDisabled();
    await user.click(loadingBtn);
    expect(apiMock).toHaveBeenCalledTimes(1);

    resolveGenerate({
      content: "Halo Siti Aminah, kelas Senam Pagi pukul 07.00 WIB.",
      source: "GEMINI",
      fallbackReason: null,
    });

    const textarea = screen.getByLabelText("Isi pesan reminder") as HTMLTextAreaElement;
    await waitFor(() => {
      expect(textarea.value).toBe("Halo Siti Aminah, kelas Senam Pagi pukul 07.00 WIB.");
    });
    expect(screen.getByText("Belum disimpan")).toBeInTheDocument();
    expect(screen.getByText("AI Gemini")).toBeInTheDocument();
    expect(apiMock).not.toHaveBeenCalledWith(
      "/api/reminders/r1/draft",
      expect.objectContaining({ method: "PUT" }),
    );
  });

  it("asks confirmation before overwriting existing draft content", async () => {
    const user = userEvent.setup();
    const apiMock = vi.spyOn(apiModule, "apiFetch").mockResolvedValue({
      content: "Halo baru dari AI.",
      source: "TEMPLATE",
      fallbackReason: "quota",
    });

    renderEditor(
      <DraftEditor
        reminderId="r1"
        locked={false}
        draft={{
          id: "d1",
          reminderId: "r1",
          content: "Draft lama",
          source: "MANUAL",
          isStale: false,
          updatedAt: "2026-12-06T00:00:00.000Z",
        }}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Buat Draft dengan AI" }));
    expect(screen.getByText("Timpa draft yang ada?")).toBeInTheDocument();
    expect(apiMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Ya, buat ulang" }));
    await waitFor(() => {
      expect((screen.getByLabelText("Isi pesan reminder") as HTMLTextAreaElement).value).toBe(
        "Halo baru dari AI.",
      );
    });
    expect(screen.getByText("Template")).toBeInTheDocument();
  });

  it("focuses textarea on 503 error so admin can type and save manual draft", async () => {
    const user = userEvent.setup();
    const apiMock = vi.spyOn(apiModule, "apiFetch").mockImplementation((path: string) => {
      if (path === "/api/reminders/r1/draft/generate") {
        return Promise.reject(
          new apiModule.ApiError(
            503,
            "AI_SERVICE_UNAVAILABLE",
            "Layanan AI tidak tersedia. Tulis draft secara manual.",
          ),
        );
      }
      return Promise.resolve({
        draft: {
          id: "d1",
          reminderId: "r1",
          content: "Pesan manual",
          source: "MANUAL",
          isStale: false,
          updatedAt: "2026-12-06T00:00:00.000Z",
        },
      });
    });

    renderEditor(<DraftEditor reminderId="r1" locked={false} draft={null} />);

    await user.click(screen.getByRole("button", { name: "Buat Draft dengan AI" }));
    expect(
      await screen.findByText("Layanan AI tidak tersedia. Tulis draft secara manual."),
    ).toBeInTheDocument();

    const textarea = screen.getByLabelText("Isi pesan reminder") as HTMLTextAreaElement;
    expect(document.activeElement).toBe(textarea);

    await user.type(textarea, "Pesan manual");
    await user.click(screen.getByRole("button", { name: "Simpan draft" }));

    await waitFor(() => {
      expect(apiMock).toHaveBeenCalledWith(
        "/api/reminders/r1/draft",
        expect.objectContaining({
          method: "PUT",
          body: JSON.stringify({ content: "Pesan manual", source: "MANUAL" }),
        }),
      );
    });
  });
});
