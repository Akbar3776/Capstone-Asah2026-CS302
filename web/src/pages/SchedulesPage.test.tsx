import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../auth/AuthProvider.tsx";
import * as apiModule from "../lib/api.ts";
import { SchedulesPage } from "./SchedulesPage.tsx";

function LocationEcho() {
  const loc = useLocation();
  return <div data-testid="location-search">{loc.search}</div>;
}

function renderSchedulesPage(initialEntry = "/") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <AuthProvider>
          <LocationEcho />
          <Routes>
            <Route path="/" element={<SchedulesPage />} />
            <Route path="/schedules/:id" element={<div>Detail Jadwal</div>} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("SchedulesPage & ScheduleForm", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("groups schedules by WIB date, supports past toggle, and shows empty state", async () => {
    const user = userEvent.setup();
    const apiMock = vi.spyOn(apiModule, "apiFetch").mockImplementation((path: string) => {
      if (path === "/api/auth/me") {
        return Promise.resolve({
          admin: { id: "a1", email: "admin@gym.local", name: "Admin" },
        });
      }
      if (path.includes("from=1970")) {
        return Promise.resolve({
          data: [],
          pagination: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0 },
        });
      }
      return Promise.resolve({
        data: [
          {
            id: "s1",
            className: "Senam Pagi",
            sessionType: "GROUP_CLASS",
            date: "2026-12-08",
            time: "07:00",
            startsAt: "2026-12-08T00:00:00.000Z",
            durationMinutes: 60,
            coachName: "Coach Sari",
            location: "Studio A",
            capacity: 15,
            participantCount: 3,
          },
        ],
        pagination: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1 },
      });
    });

    renderSchedulesPage();

    expect(await screen.findByText("Senam Pagi")).toBeInTheDocument();
    expect(screen.getByText(/Selasa, 8 Desember 2026/i)).toBeInTheDocument();
    expect(screen.getByText(/07\.00 WIB/)).toBeInTheDocument();
    expect(screen.getByText(/3 \/ 15 peserta/i)).toBeInTheDocument();

    await user.click(screen.getByLabelText("Tampilkan yang sudah lewat"));
    await waitFor(() => {
      expect(apiMock).toHaveBeenCalledWith(expect.stringContaining("from=1970"));
    });
    expect(await screen.findByText("Belum ada jadwal")).toBeInTheDocument();
  });

  it("blocks submit without time and shows 422 SCHEDULE_IN_PAST on date field", async () => {
    const user = userEvent.setup({ delay: null });
    const apiMock = vi
      .spyOn(apiModule, "apiFetch")
      .mockImplementation((path: string, init?: RequestInit) => {
        if (path === "/api/auth/me") {
          return Promise.resolve({
            admin: { id: "a1", email: "admin@gym.local", name: "Admin" },
          });
        }
        if (path === "/api/schedules" && init?.method === "POST") {
          return Promise.reject(
            new apiModule.ApiError(
              422,
              "SCHEDULE_IN_PAST",
              "Tanggal dan jam jadwal harus lebih besar dari waktu sekarang.",
            ),
          );
        }
        return Promise.resolve({
          data: [],
          pagination: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0 },
        });
      });

    renderSchedulesPage();

    const addButtons = await screen.findAllByRole("button", { name: /Tambah jadwal/i });
    await user.click(addButtons[0]!);

    await user.click(screen.getByLabelText("Nama kelas"));
    await user.paste("Yoga Pagi");
    fireEvent.change(screen.getByLabelText("Tanggal"), { target: { value: "2026-12-08" } });
    await user.click(screen.getByRole("button", { name: "Simpan" }));

    expect(await screen.findByText("Jam wajib diisi")).toBeInTheDocument();
    expect(apiMock).not.toHaveBeenCalledWith("/api/schedules", expect.anything());

    fireEvent.change(screen.getByLabelText("Jam (WIB)"), { target: { value: "07:00" } });
    await user.click(screen.getByRole("button", { name: "Simpan" }));

    expect(
      await screen.findByText(/Tanggal dan jam jadwal harus lebih besar/i),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Tanggal").getAttribute("aria-invalid")).toBe("true");
  });

  it("shows reschedule warning in edit mode and deletes schedule after ConfirmDialog", async () => {
    const user = userEvent.setup();
    const apiMock = vi.spyOn(apiModule, "apiFetch").mockImplementation((path: string) => {
      if (path === "/api/auth/me") {
        return Promise.resolve({
          admin: { id: "a1", email: "admin@gym.local", name: "Admin" },
        });
      }
      if (path === "/api/schedules/s1") {
        return Promise.resolve(undefined);
      }
      return Promise.resolve({
        data: [
          {
            id: "s1",
            className: "Senam Pagi",
            sessionType: "GROUP_CLASS",
            date: "2026-12-08",
            time: "07:00",
            startsAt: "2026-12-08T00:00:00.000Z",
            durationMinutes: 60,
            coachName: null,
            location: null,
            capacity: null,
            participantCount: 0,
          },
        ],
        pagination: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1 },
      });
    });

    renderSchedulesPage();

    await user.click(await screen.findByRole("button", { name: /Ubah Senam Pagi/i }));
    expect(
      screen.getByText(/Draft reminder yang belum dikirim akan ditandai perlu diperbarui/i),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Batal" }));
    await user.click(screen.getByRole("button", { name: /Hapus Senam Pagi/i }));
    await user.click(screen.getByRole("button", { name: /^Hapus$/ }));

    await waitFor(() => {
      expect(apiMock).toHaveBeenCalledWith(
        "/api/schedules/s1",
        expect.objectContaining({ method: "DELETE" }),
      );
    });
  });

  it("paginates schedules, filters by Mulai tanggal (overriding showPast), resets page on filter change, and clamps out-of-range page", async () => {
    const user = userEvent.setup();
    const makeSchedule = (id: string, className: string, date: string) => ({
      id,
      className,
      sessionType: "GROUP_CLASS",
      date,
      time: "07:00",
      startsAt: `${date}T00:00:00.000Z`,
      durationMinutes: 60,
      coachName: "Coach Sari",
      location: "Studio A",
      capacity: 15,
      participantCount: 2,
    });

    const apiMock = vi.spyOn(apiModule, "apiFetch").mockImplementation((path: string) => {
      if (path === "/api/auth/me") {
        return Promise.resolve({
          admin: { id: "a1", email: "admin@gym.local", name: "Admin" },
        });
      }
      if (path.includes("page=2")) {
        return Promise.resolve({
          data: [makeSchedule("s2", "Pilates Halaman 2", "2026-12-09")],
          pagination: { page: 2, pageSize: 20, totalItems: 25, totalPages: 2 },
        });
      }
      if (path.includes("from=2026-06-01")) {
        return Promise.resolve({
          data: [makeSchedule("s-past", "Zumba Juni", "2026-06-01")],
          pagination: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1 },
        });
      }
      if (path.includes("page=9")) {
        return Promise.resolve({
          data: [],
          pagination: { page: 9, pageSize: 20, totalItems: 25, totalPages: 2 },
        });
      }
      return Promise.resolve({
        data: [makeSchedule("s1", "Senam Pagi", "2026-12-08")],
        pagination: { page: 1, pageSize: 20, totalItems: 25, totalPages: 2 },
      });
    });

    renderSchedulesPage("/?page=9");

    await waitFor(() => {
      expect(screen.getByTestId("location-search").textContent).toBe("?page=2");
    });
    expect(await screen.findByText("Pilates Halaman 2")).toBeInTheDocument();
    expect(screen.getByText("Halaman 2 dari 2 (25 jadwal)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Berikutnya" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Sebelumnya" }));
    expect(await screen.findByText("Senam Pagi")).toBeInTheDocument();
    expect(screen.getByText("Halaman 1 dari 2 (25 jadwal)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sebelumnya" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Berikutnya" }));
    expect(await screen.findByText("Pilates Halaman 2")).toBeInTheDocument();

    await user.click(screen.getByLabelText("Tampilkan yang sudah lewat"));
    await waitFor(() => {
      expect(screen.getByTestId("location-search").textContent).not.toContain("page=2");
    });

    await user.click(screen.getByRole("button", { name: "Berikutnya" }));
    expect(await screen.findByText("Pilates Halaman 2")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Mulai tanggal"), { target: { value: "2026-06-01" } });
    expect(await screen.findByText("Zumba Juni")).toBeInTheDocument();
    expect(screen.getByTestId("location-search").textContent).toContain("fromDate=2026-06-01");
    expect(screen.getByTestId("location-search").textContent).not.toContain("page=2");
    expect(apiMock).toHaveBeenCalledWith(
      expect.stringContaining(encodeURIComponent("2026-06-01T00:00:00.000+07:00")),
    );
  });
});
