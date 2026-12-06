import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../auth/AuthProvider.tsx";
import * as apiModule from "../lib/api.ts";
import { ReminderDetailPage } from "../pages/ReminderDetailPage.tsx";
import { StatusActions } from "./StatusActions.tsx";

function renderWithQuery(ui: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe("StatusActions & ReminderDetailPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders only valid transitions per status and no buttons for final statuses", () => {
    const { rerender } = renderWithQuery(
      <StatusActions reminderId="r1" status="SCHEDULED" />,
    );
    expect(screen.getByRole("button", { name: "Tandai Terkirim" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Direspons/i })).not.toBeInTheDocument();

    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <StatusActions reminderId="r1" status="SENT" />
      </QueryClientProvider>,
    );
    expect(screen.getByRole("button", { name: "Tandai Direspons" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tandai Tidak Merespons" })).toBeInTheDocument();

    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <StatusActions reminderId="r1" status="RESPONDED" />
      </QueryClientProvider>,
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();

    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <StatusActions reminderId="r1" status="NO_RESPONSE" />
      </QueryClientProvider>,
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("maps DRAFT_REQUIRED to Indonesian message and updates ReminderDetailPage status without reload", async () => {
    const user = userEvent.setup();
    let currentStatus = "SCHEDULED";
    const apiMock = vi
      .spyOn(apiModule, "apiFetch")
      .mockImplementation((path: string, init?: RequestInit) => {
        if (path === "/api/auth/me") {
          return Promise.resolve({
            admin: { id: "a1", email: "admin@gym.local", name: "Admin" },
          });
        }
        if (path === "/api/reminders/r1" && !init?.method) {
          return Promise.resolve({
            reminder: {
              id: "r1",
              customerId: "c1",
              scheduleId: "s1",
              type: "REMINDER",
              status: currentStatus,
              sentAt: currentStatus === "SENT" ? "2026-12-06T00:00:00.000Z" : null,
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
              coachName: "Coach Sari",
              location: "Studio A",
              capacity: 15,
            },
            draft: {
              id: "d1",
              reminderId: "r1",
              content: "Halo Ibu Siti",
              source: "MANUAL",
              isStale: false,
              updatedAt: "2026-12-06T00:00:00.000Z",
            },
            events: [
              {
                id: "e1",
                fromStatus: null,
                toStatus: "SCHEDULED",
                changedAt: "2026-12-06T00:00:00.000Z",
                changedByAdmin: { id: "a1", name: "Admin" },
              },
            ],
          });
        }
        if (path === "/api/reminders/r1/status" && init?.method === "POST") {
          if (apiMock.mock.calls.filter((c) => c[0] === "/api/reminders/r1/status").length === 1) {
            return Promise.reject(
              new apiModule.ApiError(
                422,
                "DRAFT_REQUIRED",
                "Simpan draft terlebih dahulu sebelum menandai terkirim.",
              ),
            );
          }
          currentStatus = "SENT";
          return Promise.resolve({
            reminder: { id: "r1", status: "SENT", sentAt: "2026-12-06T00:00:00.000Z", closedAt: null },
            events: [],
          });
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

    await user.click(await screen.findByRole("button", { name: "Tandai Terkirim" }));
    await user.click(screen.getByRole("button", { name: /^Ya, lanjutkan$/i }));
    expect(await screen.findByText(/Simpan draft terlebih dahulu/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Tandai Terkirim" }));
    await user.click(screen.getByRole("button", { name: /^Ya, lanjutkan$/i }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Tandai Direspons" })).toBeInTheDocument();
    });
  });
});
