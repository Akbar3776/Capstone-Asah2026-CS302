import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DraftRecord } from "../api/drafts.ts";
import { ShareDraft } from "./ShareDraft.tsx";

function makeDraft(overrides: Partial<DraftRecord> = {}): DraftRecord {
  return {
    id: "d1",
    reminderId: "r1",
    content: "Halo Kak, kelas Yoga besok?\nInfo & konfirmasi ya 😊",
    source: "MANUAL",
    isStale: false,
    updatedAt: "2026-12-06T01:00:00.000Z",
    ...overrides,
  };
}

describe("ShareDraft", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("hides Salin and Buka WhatsApp when draft is missing, blank, or stale", () => {
    const { rerender, container } = render(<ShareDraft phone="6281234567890" draft={null} />);
    expect(container.firstChild).toBeNull();
    expect(screen.queryByRole("button", { name: "Salin" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Buka WhatsApp" })).not.toBeInTheDocument();

    rerender(<ShareDraft phone="6281234567890" draft={makeDraft({ content: "   " })} />);
    expect(screen.queryByRole("button", { name: "Salin" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Buka WhatsApp" })).not.toBeInTheDocument();

    rerender(<ShareDraft phone="6281234567890" draft={makeDraft({ isStale: true })} />);
    expect(screen.queryByRole("button", { name: "Salin" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Buka WhatsApp" })).not.toBeInTheDocument();
  });

  it("builds a properly encoded wa.me link with target=_blank and rel=noopener noreferrer", () => {
    const content = "Halo Bapak/Ibu Siti,\nKelas Yoga & Pilates jam 07.00?\nTerima kasih 😊";
    render(<ShareDraft phone="+62 812-3456-7890" draft={makeDraft({ content })} />);

    const link = screen.getByRole("link", { name: "Buka WhatsApp" });
    expect(link).toHaveAttribute(
      "href",
      `https://wa.me/6281234567890?text=${encodeURIComponent(content)}`,
    );
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(link.getAttribute("href")).toContain("%0A");
    expect(link.getAttribute("href")).toContain("%26");
    expect(link.getAttribute("href")).toContain("%3F");
  });

  it("copies draft content via clipboard API and announces Disalin in aria-live region", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    const draft = makeDraft();
    render(<ShareDraft phone="6281234567890" draft={draft} />);

    fireEvent.click(screen.getByRole("button", { name: "Salin" }));

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(draft.content);
      expect(screen.getByRole("status")).toHaveTextContent("Disalin");
    });
    expect(screen.getByRole("status")).toHaveAttribute("aria-live", "polite");
  });

  it("falls back to document.execCommand copy when navigator.clipboard is unavailable", async () => {
    Object.defineProperty(navigator, "clipboard", {
      value: undefined,
      configurable: true,
    });
    const execMock = vi.fn().mockReturnValue(true);
    Object.defineProperty(document, "execCommand", {
      value: execMock,
      configurable: true,
    });

    const draft = makeDraft({ content: "Draft cadangan copy" });
    render(<ShareDraft phone="6281234567890" draft={draft} />);

    fireEvent.click(screen.getByRole("button", { name: "Salin" }));

    await waitFor(() => {
      expect(execMock).toHaveBeenCalledWith("copy");
      expect(screen.getByRole("status")).toHaveTextContent("Disalin");
    });
  });
});
