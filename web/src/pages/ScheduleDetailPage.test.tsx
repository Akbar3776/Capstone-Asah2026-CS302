import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../auth/AuthProvider.tsx";
import * as apiModule from "../lib/api.ts";
import { ScheduleDetailPage } from "./ScheduleDetailPage.tsx";

function renderScheduleDetail(scheduleId = "s1") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/schedules/${scheduleId}`]}>
        <AuthProvider>
          <Routes>
            <Route path="/schedules/:id" element={<ScheduleDetailPage />} />
            <Route path="/reminders/:id" element={<div>Detail Reminder Page</div>} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("ScheduleDetailPage & AddParticipant", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("displays participants ordered by priority, limits attendance options for future schedules, and links to reminder", async () => {
    vi.spyOn(apiModule, "apiFetch").mockImplementation((path: string) => {
      if (path === "/api/auth/me") {
        return Promise.resolve({
          admin: { id: "a1", email: "admin@gym.local", name: "Admin" },
        });
      }
      if (path === "/api/schedules/s1") {
        return Promise.resolve({
          schedule: {
            id: "s1",
            className: "Senam Pagi",
            sessionType: "GROUP_CLASS",
            date: "2099-12-08",
            time: "07:00",
            startsAt: "2099-12-08T00:00:00.000Z",
            durationMinutes: 60,
            coachName: "Coach Sari",
            location: "Studio A",
            capacity: 15,
          },
          participants: [
            {
              bookingId: "b1",
              attendance: "BOOKED",
              customer: { id: "c1", name: "Siti Aminah", phone: "628111", segment: "LANSIA" },
              priority: {
                label: "HIGH",
                probabilities: { LOW: 0.05, MEDIUM: 0.15, HIGH: 0.8 },
                predictedAt: "2026-12-06T00:00:00.000Z",
                isStale: false,
              },
              reminders: [{ id: "r1", type: "REMINDER", status: "SCHEDULED" }],
            },
            {
              bookingId: "b2",
              attendance: "BOOKED",
              customer: { id: "c2", name: "Budi", phone: "628222", segment: "UMUM" },
              priority: {
                label: "LOW",
                probabilities: { LOW: 0.8, MEDIUM: 0.15, HIGH: 0.05 },
                predictedAt: "2026-12-06T00:00:00.000Z",
                isStale: false,
              },
              reminders: [],
            },
          ],
        });
      }
      return Promise.resolve({ data: [], pagination: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0 } });
    });

    renderScheduleDetail();

    expect(await screen.findByText("Senam Pagi")).toBeInTheDocument();
    const names = screen
      .getAllByRole("link")
      .filter((el) => el.getAttribute("href")?.startsWith("/customers/"))
      .map((el) => el.textContent);
    expect(names).toEqual(["Siti Aminah", "Budi"]);

    const select = screen.getByLabelText("Kehadiran Siti Aminah") as HTMLSelectElement;
    const optionValues = Array.from(select.options).map((opt) => opt.value);
    expect(optionValues).toEqual(["BOOKED", "CANCELLED"]);

    const reminderLink = screen.getByRole("link", { name: /Buka reminder/i });
    expect(reminderLink.getAttribute("href")).toBe("/reminders/r1");
  });

  it("searches customers in AddParticipant and shows 409 error when already enrolled", async () => {
    const user = userEvent.setup();
    vi.spyOn(apiModule, "apiFetch").mockImplementation((path: string, init?: RequestInit) => {
      if (path === "/api/auth/me") {
        return Promise.resolve({
          admin: { id: "a1", email: "admin@gym.local", name: "Admin" },
        });
      }
      if (path === "/api/schedules/s1") {
        return Promise.resolve({
          schedule: {
            id: "s1",
            className: "Senam Pagi",
            sessionType: "GROUP_CLASS",
            date: "2099-12-08",
            time: "07:00",
            startsAt: "2099-12-08T00:00:00.000Z",
            durationMinutes: 60,
            coachName: null,
            location: null,
            capacity: 15,
          },
          participants: [],
        });
      }
      if (path.startsWith("/api/customers")) {
        return Promise.resolve({
          data: [
            {
              id: "c1",
              name: "Siti Aminah",
              phone: "628111",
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
      }
      if (path === "/api/priorities/refresh") {
        return Promise.resolve({ updated: 0, skipped: 0, modelVersion: null });
      }
      if (path === "/api/schedules/s1/participants" && init?.method === "POST") {
        return Promise.reject(
          new apiModule.ApiError(409, "ALREADY_PARTICIPANT", "Customer sudah terdaftar di jadwal ini."),
        );
      }
      return Promise.reject(new Error(`Unexpected ${path}`));
    });

    renderScheduleDetail();

    const searchInput = await screen.findByLabelText("Cari customer untuk ditambahkan");
    await user.type(searchInput, "Siti");

    const addBtn = await screen.findByRole("button", { name: /Tambahkan Siti Aminah/i });
    await user.click(addBtn);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("Customer sudah terdaftar di jadwal ini.");
    });
  });

  it("refreshes priorities once on mount, shows 503 banner while keeping participants, and displays updated count on manual click", async () => {
    const user = userEvent.setup();
    let refreshCount = 0;
    let shouldFail503 = true;

    vi.spyOn(apiModule, "apiFetch").mockImplementation((path: string) => {
      if (path === "/api/auth/me") {
        return Promise.resolve({
          admin: { id: "a1", email: "admin@gym.local", name: "Admin" },
        });
      }
      if (path === "/api/priorities/refresh") {
        refreshCount += 1;
        if (shouldFail503) {
          return Promise.reject(
            new apiModule.ApiError(503, "AI_SERVICE_UNAVAILABLE", "Layanan AI tidak tersedia."),
          );
        }
        return Promise.resolve({ updated: 2, skipped: 0, modelVersion: "rf-v1" });
      }
      if (path === "/api/schedules/s1") {
        return Promise.resolve({
          schedule: {
            id: "s1",
            className: "Senam Pagi",
            sessionType: "GROUP_CLASS",
            date: "2099-12-08",
            time: "07:00",
            startsAt: "2099-12-08T00:00:00.000Z",
            durationMinutes: 60,
            coachName: null,
            location: null,
            capacity: 15,
          },
          participants: [
            {
              bookingId: "b1",
              attendance: "BOOKED",
              customer: { id: "c1", name: "Siti Aminah", phone: "628111", segment: "LANSIA" },
              priority: {
                label: "HIGH",
                probabilities: { LOW: 0.05, MEDIUM: 0.15, HIGH: 0.8 },
                predictedAt: "2026-12-06T00:00:00.000Z",
                isStale: true,
              },
              reminders: [],
            },
          ],
        });
      }
      return Promise.resolve({ data: [], pagination: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0 } });
    });

    renderScheduleDetail();

    expect(await screen.findByText("Siti Aminah")).toBeInTheDocument();
    expect(
      await screen.findByText(
        "Prioritas belum diperbarui karena layanan AI tidak tersedia. Label terakhir ditampilkan.",
      ),
    ).toBeInTheDocument();
    expect(refreshCount).toBe(1);

    shouldFail503 = false;
    await user.click(screen.getByRole("button", { name: /Muat ulang prioritas/i }));
    expect(await screen.findByText("Prioritas diperbarui (2 customer)")).toBeInTheDocument();
    expect(refreshCount).toBe(2);
  });
});
