import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../auth/AuthProvider.tsx";
import * as apiModule from "../lib/api.ts";
import { RemindersPage } from "./RemindersPage.tsx";

function LocationEcho() {
  const loc = useLocation();
  return <div data-testid="location-search">{loc.search}</div>;
}

function renderRemindersPage(initialEntry = "/reminders") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <AuthProvider>
          <LocationEcho />
          <Routes>
            <Route path="/reminders" element={<RemindersPage />} />
            <Route path="/reminders/:id" element={<div>Detail Reminder</div>} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("RemindersPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("displays reminders with stale indicator text and updates URL & API on status tab change", async () => {
    const user = userEvent.setup();
    const apiMock = vi.spyOn(apiModule, "apiFetch").mockImplementation((path: string) => {
      if (path === "/api/auth/me") {
        return Promise.resolve({
          admin: { id: "a1", email: "admin@gym.local", name: "Admin" },
        });
      }
      if (path.startsWith("/api/reminders")) {
        return Promise.resolve({
          data: [
            {
              id: "r1",
              type: "FOLLOW_UP",
              status: "SCHEDULED",
              customer: { id: "c1", name: "Siti Aminah" },
              schedule: { id: "s1", className: "Senam Pagi", date: "2026-12-08", time: "07:00" },
              hasDraft: true,
              draftIsStale: true,
              sentAt: null,
              closedAt: null,
            },
          ],
          pagination: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1 },
        });
      }
      return Promise.resolve({ data: [], pagination: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0 } });
    });

    renderRemindersPage();

    expect(await screen.findByText("Siti Aminah")).toBeInTheDocument();
    expect(screen.getByText(/Draft perlu diperbarui/i)).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Terkirim" }));
    await waitFor(() => {
      expect(screen.getByTestId("location-search").textContent).toContain("status=SENT");
      expect(apiMock).toHaveBeenCalledWith(expect.stringContaining("status=SENT"));
    });
  });

  it("creates reminder via form and displays 422 SCHEDULE_IN_PAST error", async () => {
    const user = userEvent.setup();
    const apiMock = vi
      .spyOn(apiModule, "apiFetch")
      .mockImplementation((path: string, init?: RequestInit) => {
        if (path === "/api/auth/me") {
          return Promise.resolve({
            admin: { id: "a1", email: "admin@gym.local", name: "Admin" },
          });
        }
        if (path === "/api/reminders" && init?.method === "POST") {
          return Promise.reject(
            new apiModule.ApiError(
              422,
              "SCHEDULE_IN_PAST",
              "Tidak dapat membuat reminder untuk jadwal yang sudah lewat.",
            ),
          );
        }
        if (path.startsWith("/api/customers")) {
          return Promise.resolve({
            data: [
              {
                id: "c1",
                name: "Siti Aminah",
                phone: "628111",
                segment: "LANSIA",
                remainingSessions: 2,
                joinedAt: "2026-06-01",
                lastVisitAt: null,
                lastReminderStatus: null,
                priority: null,
              },
            ],
            pagination: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1 },
          });
        }
        if (path.startsWith("/api/schedules")) {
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
                capacity: 15,
              },
            ],
            pagination: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1 },
          });
        }
        return Promise.resolve({
          data: [],
          pagination: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0 },
        });
      });

    renderRemindersPage();

    const addBtns = await screen.findAllByRole("button", { name: /Tambah reminder/i });
    await user.click(addBtns[0]!);

    await user.selectOptions(screen.getByLabelText("Customer"), "c1");
    await user.selectOptions(screen.getByLabelText("Jadwal"), "s1");
    await user.selectOptions(screen.getByLabelText("Tipe"), "FOLLOW_UP");
    await user.click(screen.getByRole("button", { name: "Simpan" }));

    await waitFor(() => {
      expect(apiMock).toHaveBeenCalledWith(
        "/api/reminders",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ customerId: "c1", scheduleId: "s1", type: "FOLLOW_UP" }),
        }),
      );
    });
    expect(
      await screen.findByText("Tidak dapat membuat reminder untuk jadwal yang sudah lewat."),
    ).toBeInTheDocument();
  });

  it("renders error state with retry button on load failure", async () => {
    const user = userEvent.setup();
    let fail = true;
    vi.spyOn(apiModule, "apiFetch").mockImplementation((path: string) => {
      if (path === "/api/auth/me") {
        return Promise.resolve({
          admin: { id: "a1", email: "admin@gym.local", name: "Admin" },
        });
      }
      if (path.startsWith("/api/reminders") && fail) {
        return Promise.reject(new apiModule.ApiError(500, "INTERNAL", "Gagal memuat reminder"));
      }
      return Promise.resolve({
        data: [],
        pagination: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0 },
      });
    });

    renderRemindersPage();

    expect(await screen.findByText("Gagal memuat reminder")).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: /Coba lagi/i }));
    expect(await screen.findByText("Belum ada reminder")).toBeInTheDocument();
  });
});
