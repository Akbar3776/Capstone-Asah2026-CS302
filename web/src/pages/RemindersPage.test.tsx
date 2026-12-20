import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../auth/AuthProvider.tsx";
import * as apiModule from "../lib/api.ts";
import { toDateKeyWib } from "../lib/format.ts";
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

// Relatif terhadap hari ini agar uji tidak gagal saat tanggal contoh terlewati.
const futureDateA = toDateKeyWib(new Date(Date.now() + 7 * 86_400_000));
const futureDateB = toDateKeyWib(new Date(Date.now() + 8 * 86_400_000));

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
    const user = userEvent.setup({ delay: null });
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

    await user.click(screen.getByLabelText("Cari customer"));
    await user.paste("Siti");
    await user.click(await screen.findByRole("button", { name: "Pilih Siti Aminah" }));
    expect(await screen.findByRole("option", { name: "Senam Pagi — Selasa, 8 Desember 2026, 07.00 WIB" })).toBeInTheDocument();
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

  it("defaults from to today WIB, removes from when showPast is checked, keeps explicit fromDate, and formats dates in Indonesian", async () => {
    const user = userEvent.setup();
    const todayWib = toDateKeyWib(new Date());
    const expectedDefaultFrom = `${todayWib}T00:00:00.000+07:00`;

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
              type: "REMINDER",
              status: "SCHEDULED",
              customer: { id: "c1", name: "Siti Aminah" },
              schedule: { id: "s1", className: "Senam Pagi", date: "2026-12-08", time: "07:00" },
              hasDraft: false,
              draftIsStale: false,
              sentAt: null,
              closedAt: null,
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

    expect(await screen.findByText("Siti Aminah")).toBeInTheDocument();
    expect(screen.getByText(/Selasa, 8 Desember 2026, 07\.00 WIB/)).toBeInTheDocument();
    expect(screen.queryByText(/2026-12-08 07:00 WIB/)).not.toBeInTheDocument();

    const reminderCalls = () =>
      apiMock.mock.calls
        .map(([callPath]) => String(callPath))
        .filter((callPath) => callPath.startsWith("/api/reminders"));

    await waitFor(() => {
      const firstCall = decodeURIComponent(reminderCalls()[0] ?? "");
      expect(firstCall).toContain(`from=${expectedDefaultFrom}`);
    });

    await user.click(screen.getByRole("button", { name: /Tambah reminder/i }));
    expect(
      await screen.findByRole("option", { name: "Senam Pagi — Selasa, 8 Desember 2026, 07.00 WIB" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Batal" }));

    const callCountBeforePast = reminderCalls().length;
    await user.click(screen.getByLabelText("Tampilkan yang sudah lewat"));
    await waitFor(() => {
      expect(reminderCalls().length).toBeGreaterThan(callCountBeforePast);
    });
    const pastCall = decodeURIComponent(reminderCalls().at(-1) ?? "");
    expect(pastCall).not.toContain("from=");

    const callCountBeforeExplicit = reminderCalls().length;
    fireEvent.change(screen.getByLabelText("Dari tanggal"), { target: { value: "2026-06-01" } });
    await waitFor(() => {
      expect(reminderCalls().length).toBeGreaterThan(callCountBeforeExplicit);
    });
    const explicitCall = decodeURIComponent(reminderCalls().at(-1) ?? "");
    expect(explicitCall).toContain("from=2026-06-01T00:00:00.000+07:00");
  });

  it("omits default from on Terkirim tab unless Dari tanggal is set, while keeping default from on other tabs", async () => {
    const user = userEvent.setup();
    const todayWib = toDateKeyWib(new Date());
    const expectedDefaultFrom = `${todayWib}T00:00:00.000+07:00`;

    const apiMock = vi.spyOn(apiModule, "apiFetch").mockImplementation((path: string) => {
      if (path === "/api/auth/me") {
        return Promise.resolve({
          admin: { id: "a1", email: "admin@gym.local", name: "Admin" },
        });
      }
      return Promise.resolve({
        data: [],
        pagination: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0 },
      });
    });

    const reminderCalls = () =>
      apiMock.mock.calls
        .map(([callPath]) => String(callPath))
        .filter((callPath) => callPath.startsWith("/api/reminders"));

    renderRemindersPage();

    await waitFor(() => {
      expect(reminderCalls().length).toBeGreaterThanOrEqual(1);
    });
    expect(decodeURIComponent(reminderCalls().at(-1) ?? "")).toContain(`from=${expectedDefaultFrom}`);

    const countBeforeSent = reminderCalls().length;
    await user.click(screen.getByRole("tab", { name: "Terkirim" }));
    await waitFor(() => {
      expect(reminderCalls().length).toBeGreaterThan(countBeforeSent);
    });
    const sentCall = decodeURIComponent(reminderCalls().at(-1) ?? "");
    expect(sentCall).toContain("status=SENT");
    expect(sentCall).not.toContain("from=");

    const countBeforeExplicitOnSent = reminderCalls().length;
    const fromInput = screen.getByLabelText("Dari tanggal");
    fireEvent.change(fromInput, { target: { value: "2026-06-01" } });
    await waitFor(() => {
      expect(reminderCalls().length).toBeGreaterThan(countBeforeExplicitOnSent);
    });
    const explicitSentCall = decodeURIComponent(reminderCalls().at(-1) ?? "");
    expect(explicitSentCall).toContain("status=SENT");
    expect(explicitSentCall).toContain("from=2026-06-01T00:00:00.000+07:00");

    fireEvent.change(fromInput, { target: { value: "" } });
    const countBeforeScheduled = reminderCalls().length;
    await user.click(screen.getByRole("tab", { name: "Terjadwal" }));
    await waitFor(() => {
      expect(reminderCalls().length).toBeGreaterThan(countBeforeScheduled);
    });
    const scheduledCall = decodeURIComponent(reminderCalls().at(-1) ?? "");
    expect(scheduledCall).toContain("status=SCHEDULED");
    expect(scheduledCall).toContain(`from=${expectedDefaultFrom}`);
  });

  it("paginates reminders, resets page on filter changes, and clamps out-of-range page", async () => {
    const user = userEvent.setup();
    const makeReminder = (id: string, customerName: string) => ({
      id,
      type: "REMINDER",
      status: "SCHEDULED",
      customer: { id: `c-${id}`, name: customerName },
      schedule: { id: "s1", className: "Senam Pagi", date: "2026-12-08", time: "07:00" },
      hasDraft: false,
      draftIsStale: false,
      sentAt: null,
      closedAt: null,
    });

    vi.spyOn(apiModule, "apiFetch").mockImplementation((path: string) => {
      if (path === "/api/auth/me") {
        return Promise.resolve({
          admin: { id: "a1", email: "admin@gym.local", name: "Admin" },
        });
      }
      if (path.includes("page=2")) {
        return Promise.resolve({
          data: [makeReminder("r2", "Budi Halaman 2")],
          pagination: { page: 2, pageSize: 20, totalItems: 25, totalPages: 2 },
        });
      }
      if (path.includes("page=9")) {
        return Promise.resolve({
          data: [],
          pagination: { page: 9, pageSize: 20, totalItems: 25, totalPages: 2 },
        });
      }
      return Promise.resolve({
        data: [makeReminder("r1", "Siti Halaman 1")],
        pagination: { page: 1, pageSize: 20, totalItems: 25, totalPages: 2 },
      });
    });

    renderRemindersPage("/reminders?page=9");

    await waitFor(() => {
      expect(screen.getByTestId("location-search").textContent).toBe("?page=2");
    });
    expect(await screen.findByText("Budi Halaman 2")).toBeInTheDocument();
    expect(screen.getByText("Halaman 2 dari 2 (25 reminder)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Berikutnya" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Sebelumnya" }));
    expect(await screen.findByText("Siti Halaman 1")).toBeInTheDocument();
    expect(screen.getByText("Halaman 1 dari 2 (25 reminder)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sebelumnya" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Berikutnya" }));
    expect(await screen.findByText("Budi Halaman 2")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Tipe reminder"), "FOLLOW_UP");
    await waitFor(() => {
      expect(screen.getByTestId("location-search").textContent).not.toContain("page=2");
    });

    await user.click(screen.getByRole("button", { name: "Berikutnya" }));
    expect(await screen.findByText("Budi Halaman 2")).toBeInTheDocument();
    await user.click(screen.getByLabelText("Tampilkan yang sudah lewat"));
    await waitFor(() => {
      expect(screen.getByTestId("location-search").textContent).not.toContain("page=2");
    });
  });

  it("loads initial customer outside top 100 from URL and allows selecting a 21st+ schedule on a future date (T90 AC 1 & 2)", async () => {
    const user = userEvent.setup();
    const apiMock = vi
      .spyOn(apiModule, "apiFetch")
      .mockImplementation((path: string, init?: RequestInit) => {
        if (path === "/api/auth/me") {
          return Promise.resolve({
            admin: { id: "a1", email: "admin@gym.local", name: "Admin" },
          });
        }
        if (path === "/api/customers/c-550") {
          return Promise.resolve({
            customer: {
              id: "c-550",
              name: "Ibu Ratna 550",
              phone: "6280000550",
              segment: "IBU",
              remainingSessions: 3,
              joinedAt: "2026-06-01",
            },
            priority: null,
            upcomingSchedules: [],
            bookings: [],
            reminders: [],
          });
        }
        if (path.startsWith("/api/schedules") && path.includes(futureDateA)) {
          return Promise.resolve({
            data: [
              {
                id: "s21",
                className: "Zumba Malam 21",
                sessionType: "GROUP_CLASS",
                date: futureDateA,
                time: "19:00",
                startsAt: `${futureDateA}T12:00:00.000Z`,
                durationMinutes: 60,
                coachName: "Coach Maya",
                location: "Studio A",
                capacity: 20,
              },
            ],
            pagination: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
          });
        }
        if (path === "/api/reminders" && init?.method === "POST") {
          return Promise.resolve({ reminder: { id: "r-new" } });
        }
        return Promise.resolve({
          data: [],
          pagination: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0 },
        });
      });

    renderRemindersPage("/reminders?new=1&customerId=c-550");

    expect(await screen.findByText("Ibu Ratna 550")).toBeInTheDocument();
    expect(apiMock).toHaveBeenCalledWith("/api/customers/c-550");

    const dateInput = screen.getByLabelText("Tanggal jadwal") as HTMLInputElement;
    fireEvent.change(dateInput, { target: { value: futureDateA } });

    expect(
      await screen.findByRole("option", { name: /Zumba Malam 21 —/ }),
    ).toBeInTheDocument();
    expect(apiMock).toHaveBeenCalledWith(expect.stringContaining("pageSize=100"));

    await user.selectOptions(screen.getByLabelText("Jadwal"), "s21");
    await user.click(screen.getByRole("button", { name: "Simpan" }));

    await waitFor(() => {
      expect(apiMock).toHaveBeenCalledWith(
        "/api/reminders",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ customerId: "c-550", scheduleId: "s21", type: "REMINDER" }),
        }),
      );
    });
  });

  it("uses current time for today from filter and resets schedule selection to placeholder when date changes (T91 AC 2 & 3)", async () => {
    const user = userEvent.setup({ delay: null });
    const todayWib = toDateKeyWib(new Date());

    const apiMock = vi.spyOn(apiModule, "apiFetch").mockImplementation((path: string) => {
      if (path === "/api/auth/me") {
        return Promise.resolve({
          admin: { id: "a1", email: "admin@gym.local", name: "Admin" },
        });
      }
      if (path.startsWith("/api/schedules") && path.includes(futureDateA)) {
        return Promise.resolve({
          data: [
            {
              id: "s21",
              className: "Zumba Malam 21",
              sessionType: "GROUP_CLASS",
              date: futureDateA,
              time: "19:00",
              startsAt: `${futureDateA}T12:00:00.000Z`,
              durationMinutes: 60,
              coachName: null,
              location: null,
              capacity: 20,
            },
          ],
          pagination: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
        });
      }
      if (path.startsWith("/api/schedules") && path.includes(futureDateB)) {
        return Promise.resolve({
          data: [
            {
              id: "s22",
              className: "Pilates Pagi 22",
              sessionType: "GROUP_CLASS",
              date: futureDateB,
              time: "08:00",
              startsAt: `${futureDateB}T01:00:00.000Z`,
              durationMinutes: 60,
              coachName: null,
              location: null,
              capacity: 20,
            },
          ],
          pagination: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
        });
      }
      if (path.startsWith("/api/schedules")) {
        return Promise.resolve({
          data: [
            {
              id: "s-today",
              className: "Senam Hari Ini",
              sessionType: "GROUP_CLASS",
              date: todayWib,
              time: "23:30",
              startsAt: `${todayWib}T16:30:00.000Z`,
              durationMinutes: 60,
              coachName: null,
              location: null,
              capacity: 15,
            },
          ],
          pagination: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
        });
      }
      return Promise.resolve({
        data: [],
        pagination: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0 },
      });
    });

    renderRemindersPage();

    const beforeOpenMs = Date.now();
    await user.click(await screen.findByRole("button", { name: /Tambah reminder/i }));
    expect(await screen.findByRole("option", { name: /Senam Hari Ini —/ })).toBeInTheDocument();

    const todayScheduleCall = apiMock.mock.calls
      .map(([callPath]) => String(callPath))
      .find((callPath) => callPath.startsWith("/api/schedules"));
    expect(todayScheduleCall).toBeDefined();
    const todayParams = new URLSearchParams(todayScheduleCall!.split("?")[1] ?? "");
    const fromParam = todayParams.get("from");
    expect(fromParam).not.toBeNull();
    const fromMs = Date.parse(fromParam!);
    expect(Number.isNaN(fromMs)).toBe(false);
    expect(fromMs).toBeGreaterThanOrEqual(beforeOpenMs);
    expect(fromMs).toBeLessThanOrEqual(Date.now());

    const dateInput = screen.getByLabelText("Tanggal jadwal") as HTMLInputElement;
    const scheduleSelect = screen.getByLabelText("Jadwal") as HTMLSelectElement;

    fireEvent.change(dateInput, { target: { value: futureDateA } });
    expect(await screen.findByRole("option", { name: /Zumba Malam 21 —/ })).toBeInTheDocument();
    await user.selectOptions(scheduleSelect, "s21");
    expect(scheduleSelect).toHaveValue("s21");

    fireEvent.change(dateInput, { target: { value: futureDateB } });
    expect(await screen.findByRole("option", { name: /Pilates Pagi 22 —/ })).toBeInTheDocument();
    expect(scheduleSelect).toHaveValue("");
  });
});
