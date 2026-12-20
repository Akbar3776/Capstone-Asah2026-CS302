import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../auth/AuthProvider.tsx";
import * as apiModule from "../lib/api.ts";
import { toDateKeyWib } from "../lib/format.ts";
import { ReminderDetailPage } from "../pages/ReminderDetailPage.tsx";
import { StatusTimeline } from "./StatusTimeline.tsx";

// Relatif terhadap hari ini agar uji tidak gagal saat tanggal contoh terlewati.
const futureDateA = toDateKeyWib(new Date(Date.now() + 7 * 86_400_000));
const futureDateB = toDateKeyWib(new Date(Date.now() + 8 * 86_400_000));

describe("StatusTimeline & ReminderEditForm", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders StatusTimeline as ordered list with WIB timestamps and admin names", () => {
    render(
      <StatusTimeline
        events={[
          {
            id: "e1",
            fromStatus: null,
            toStatus: "SCHEDULED",
            changedAt: "2026-12-08T00:00:00.000Z",
            changedByAdmin: { id: "a1", name: "Admin Sari" },
          },
          {
            id: "e2",
            fromStatus: "SCHEDULED",
            toStatus: "SENT",
            changedAt: "2026-12-08T02:30:00.000Z",
            changedByAdmin: { id: "a1", name: "Admin Sari" },
          },
        ]}
      />,
    );

    const list = screen.getByRole("list", { name: /Riwayat status reminder/i });
    expect(list.tagName).toBe("OL");
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]?.textContent).toContain("Terjadwal");
    expect(items[0]?.textContent).toContain("07.00 WIB");
    expect(items[0]?.textContent).toContain("Admin Sari");
    expect(items[1]?.textContent).toContain("Terkirim");
    expect(items[1]?.textContent).toContain("09.30 WIB");
  });

  it("allows editing SCHEDULED reminder schedule/type, shows stale banner after change, and displays 409 error", async () => {
    const user = userEvent.setup();
    let staleFlag = false;
    let scheduleId = "s1";
    let failLocked = false;

    const apiMock = vi
      .spyOn(apiModule, "apiFetch")
      .mockImplementation((path: string, init?: RequestInit) => {
        if (path === "/api/auth/me") {
          return Promise.resolve({
            admin: { id: "a1", email: "admin@gym.local", name: "Admin" },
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
              {
                id: "s2",
                className: "Yoga Sore",
                sessionType: "GROUP_CLASS",
                date: "2026-12-09",
                time: "16:00",
                startsAt: "2026-12-09T09:00:00.000Z",
                durationMinutes: 60,
                coachName: null,
                location: null,
                capacity: 15,
              },
            ],
            pagination: { page: 1, pageSize: 20, totalItems: 2, totalPages: 1 },
          });
        }
        if (path === "/api/reminders/r1" && !init?.method) {
          return Promise.resolve({
            reminder: {
              id: "r1",
              customerId: "c1",
              scheduleId,
              type: "REMINDER",
              status: "SCHEDULED",
              sentAt: null,
              closedAt: null,
              createdAt: "2026-12-06T00:00:00.000Z",
            },
            customer: {
              id: "c1",
              name: "Siti Aminah",
              phone: "628111111111",
              segment: "LANSIA",
              remainingSessions: 4,
              joinedAt: "2026-06-01",
            },
            schedule: {
              id: scheduleId,
              className: scheduleId === "s2" ? "Yoga Sore" : "Senam Pagi",
              sessionType: "GROUP_CLASS",
              date: scheduleId === "s2" ? "2026-12-09" : "2026-12-08",
              time: scheduleId === "s2" ? "16:00" : "07:00",
              startsAt:
                scheduleId === "s2"
                  ? "2026-12-09T09:00:00.000Z"
                  : "2026-12-08T00:00:00.000Z",
              durationMinutes: 60,
              coachName: null,
              location: null,
              capacity: 15,
            },
            draft: {
              id: "d1",
              reminderId: "r1",
              content: "Halo Ibu Siti",
              source: "MANUAL",
              isStale: staleFlag,
              updatedAt: "2026-12-06T00:00:00.000Z",
            },
            events: [
              {
                id: "e1",
                fromStatus: null,
                toStatus: "SCHEDULED",
                changedAt: "2026-12-08T00:00:00.000Z",
                changedByAdmin: { id: "a1", name: "Admin Sari" },
              },
            ],
          });
        }
        if (path === "/api/reminders/r1" && init?.method === "PATCH") {
          if (failLocked) {
            return Promise.reject(
              new apiModule.ApiError(
                409,
                "REMINDER_LOCKED",
                "Reminder yang sudah dikirim atau selesai tidak dapat diubah.",
              ),
            );
          }
          scheduleId = "s2";
          staleFlag = true;
          return Promise.resolve({ reminder: { id: "r1" } });
        }
        return Promise.reject(new Error(`Unexpected ${path}`));
      });

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/reminders/r1"]}>
          <AuthProvider>
            <Routes>
              <Route path="/reminders/:id" element={<ReminderDetailPage />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const scheduleSelect = await screen.findByLabelText("Ubah jadwal reminder");
    await screen.findByRole("option", { name: "Yoga Sore — Rabu, 9 Desember 2026, 16.00 WIB" });
    expect(
      screen.getByRole("option", { name: "Senam Pagi — Selasa, 8 Desember 2026, 07.00 WIB" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /2026-12-08 07:00 WIB/ })).not.toBeInTheDocument();
    await user.selectOptions(scheduleSelect, "s2");
    await user.click(screen.getByRole("button", { name: /Simpan perubahan reminder/i }));

    await waitFor(() => {
      expect(apiMock).toHaveBeenCalledWith(
        "/api/reminders/r1",
        expect.objectContaining({ method: "PATCH" }),
      );
      expect(screen.getByText(/Perubahan reminder tersimpan\./i)).toBeInTheDocument();
      expect(
        screen.getByText(/Jadwal berubah — tinjau & simpan ulang draft/i),
      ).toBeInTheDocument();
    });

    failLocked = true;
    await user.click(screen.getByRole("button", { name: /Simpan perubahan reminder/i }));
    expect(
      await screen.findByText(/Reminder yang sudah dikirim atau selesai tidak dapat diubah/i),
    ).toBeInTheDocument();
  });

  it("keeps current schedule selected across date changes and allows picking a 21st+ schedule on another date (T90 AC 2 & 3)", async () => {
    const user = userEvent.setup();
    const apiMock = vi
      .spyOn(apiModule, "apiFetch")
      .mockImplementation((path: string, init?: RequestInit) => {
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
        if (path.startsWith("/api/schedules")) {
          return Promise.resolve({
            data: [],
            pagination: { page: 1, pageSize: 100, totalItems: 0, totalPages: 0 },
          });
        }
        if (path === "/api/reminders/r1" && !init?.method) {
          return Promise.resolve({
            reminder: {
              id: "r1",
              customerId: "c1",
              scheduleId: "s1",
              type: "REMINDER",
              status: "SCHEDULED",
              sentAt: null,
              closedAt: null,
              createdAt: "2026-12-06T00:00:00.000Z",
            },
            customer: {
              id: "c1",
              name: "Siti Aminah",
              phone: "628111111111",
              segment: "LANSIA",
              remainingSessions: 4,
              joinedAt: "2026-06-01",
            },
            schedule: {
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
            draft: null,
            events: [],
          });
        }
        if (path === "/api/reminders/r1" && init?.method === "PATCH") {
          return Promise.resolve({ reminder: { id: "r1" } });
        }
        return Promise.reject(new Error(`Unexpected ${path}`));
      });

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/reminders/r1"]}>
          <AuthProvider>
            <Routes>
              <Route path="/reminders/:id" element={<ReminderDetailPage />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const scheduleSelect = (await screen.findByLabelText("Ubah jadwal reminder")) as HTMLSelectElement;
    expect(scheduleSelect).toHaveValue("s1");
    expect(
      screen.getByRole("option", { name: "Senam Pagi — Selasa, 8 Desember 2026, 07.00 WIB" }),
    ).toBeInTheDocument();

    const dateInput = screen.getByLabelText("Tanggal jadwal") as HTMLInputElement;
    await user.clear(dateInput);
    await user.type(dateInput, futureDateA);

    expect(
      await screen.findByRole("option", { name: /Zumba Malam 21 —/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("option", { name: "Senam Pagi — Selasa, 8 Desember 2026, 07.00 WIB" }),
    ).toBeInTheDocument();
    expect(scheduleSelect).toHaveValue("s1");

    await user.selectOptions(scheduleSelect, "s21");
    await user.click(screen.getByRole("button", { name: /Simpan perubahan reminder/i }));

    await waitFor(() => {
      expect(apiMock).toHaveBeenCalledWith(
        "/api/reminders/r1",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ type: "REMINDER", scheduleId: "s21" }),
        }),
      );
    });
  });

  it("resets schedule selection to current schedule when date changes and sends matching PATCH payload (T91 AC 1)", async () => {
    const user = userEvent.setup({ delay: null });
    const apiMock = vi
      .spyOn(apiModule, "apiFetch")
      .mockImplementation((path: string, init?: RequestInit) => {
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
            data: [],
            pagination: { page: 1, pageSize: 100, totalItems: 0, totalPages: 0 },
          });
        }
        if (path === "/api/reminders/r1" && !init?.method) {
          return Promise.resolve({
            reminder: {
              id: "r1",
              customerId: "c1",
              scheduleId: "s1",
              type: "REMINDER",
              status: "SCHEDULED",
              sentAt: null,
              closedAt: null,
              createdAt: "2026-12-06T00:00:00.000Z",
            },
            customer: {
              id: "c1",
              name: "Siti Aminah",
              phone: "628111111111",
              segment: "LANSIA",
              remainingSessions: 4,
              joinedAt: "2026-06-01",
            },
            schedule: {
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
            draft: null,
            events: [],
          });
        }
        if (path === "/api/reminders/r1" && init?.method === "PATCH") {
          return Promise.resolve({ reminder: { id: "r1" } });
        }
        return Promise.reject(new Error(`Unexpected ${path}`));
      });

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/reminders/r1"]}>
          <AuthProvider>
            <Routes>
              <Route path="/reminders/:id" element={<ReminderDetailPage />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const scheduleSelect = (await screen.findByLabelText("Ubah jadwal reminder")) as HTMLSelectElement;
    const dateInput = screen.getByLabelText("Tanggal jadwal") as HTMLInputElement;

    fireEvent.change(dateInput, { target: { value: futureDateA } });
    expect(await screen.findByRole("option", { name: /Zumba Malam 21 —/ })).toBeInTheDocument();
    await user.selectOptions(scheduleSelect, "s21");
    expect(scheduleSelect).toHaveValue("s21");

    fireEvent.change(dateInput, { target: { value: futureDateB } });
    expect(await screen.findByRole("option", { name: /Pilates Pagi 22 —/ })).toBeInTheDocument();
    expect(scheduleSelect).toHaveValue("s1");
    expect(scheduleSelect.selectedOptions[0]?.textContent).toBe(
      "Senam Pagi — Selasa, 8 Desember 2026, 07.00 WIB",
    );

    await user.click(screen.getByRole("button", { name: /Simpan perubahan reminder/i }));

    await waitFor(() => {
      expect(apiMock).toHaveBeenCalledWith(
        "/api/reminders/r1",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ type: "REMINDER", scheduleId: "s1" }),
        }),
      );
    });

    const patchCall = apiMock.mock.calls.find(
      ([callPath, callInit]) => callPath === "/api/reminders/r1" && callInit?.method === "PATCH",
    );
    const sentPayload = JSON.parse(String(patchCall?.[1]?.body)) as { scheduleId: string };
    expect(scheduleSelect.value).toBe(sentPayload.scheduleId);
  });
});
