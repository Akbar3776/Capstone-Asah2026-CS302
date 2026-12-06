import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../auth/AuthProvider.tsx";
import * as apiModule from "../lib/api.ts";
import { DashboardPage } from "./DashboardPage.tsx";

function renderDashboard() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/dashboard"]}>
        <AuthProvider>
          <Routes>
            <Route path="/dashboard" element={<DashboardPage />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("DashboardPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders status counts, priority distribution as text, null weekly rate as em dash, and updates on week change", async () => {
    const user = userEvent.setup();
    const apiMock = vi.spyOn(apiModule, "apiFetch").mockImplementation((path: string) => {
      if (path === "/api/auth/me") {
        return Promise.resolve({
          admin: { id: "a1", email: "admin@gym.local", name: "Admin" },
        });
      }
      if (path.startsWith("/api/dashboard/summary")) {
        return Promise.resolve({
          remindersByStatus: {
            SCHEDULED: 14,
            SENT: 5,
            RESPONDED: 24,
            NO_RESPONSE: 8,
          },
          priorityDistribution: {
            HIGH: 30,
            MEDIUM: 45,
            LOW: 20,
            NONE: 5,
          },
          weeklyResponseRate: [
            { weekStart: "2026-11-23", responded: 0, noResponse: 0, rate: null },
            { weekStart: "2026-11-30", responded: 12, noResponse: 4, rate: 0.75 },
          ],
        });
      }
      return Promise.reject(new Error(`Unexpected ${path}`));
    });

    renderDashboard();

    expect(await screen.findByRole("heading", { name: "Dashboard Ringkasan" })).toBeInTheDocument();
    const statusHeading = await screen.findByRole("heading", { name: "Ringkasan Status Reminder" });
    const statusSection = statusHeading.closest("section");
    expect(statusSection).not.toBeNull();
    expect(within(statusSection!).getByText(/semua waktu/i)).toBeInTheDocument();

    expect(screen.getByText("14")).toBeInTheDocument();
    expect(screen.getByText("5")).toBeInTheDocument();
    expect(screen.getByText("24")).toBeInTheDocument();
    expect(screen.getByText("8")).toBeInTheDocument();

    expect(screen.getByText("30 (30%)")).toBeInTheDocument();
    expect(screen.getByText("45 (45%)")).toBeInTheDocument();
    expect(screen.getByText("20 (20%)")).toBeInTheDocument();
    expect(screen.getByText("5 (5%)")).toBeInTheDocument();

    const weeklyHeading = screen.getByRole("heading", { name: "Tingkat Respons per Minggu" });
    const weeklySection = weeklyHeading.closest("section");
    expect(weeklySection).not.toBeNull();

    expect(within(weeklySection!).getByText("Pekan 23–29 Nov 2026")).toBeInTheDocument();
    expect(within(weeklySection!).getByText("Pekan 30 Nov–6 Des 2026")).toBeInTheDocument();
    expect(screen.queryByText(/Minggu Senin/i)).not.toBeInTheDocument();

    expect(screen.getByText("75%")).toBeInTheDocument();
    expect(screen.getByText("12 / 16 direspons")).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.getByText("0 / 0 direspons")).toBeInTheDocument();

    await user.selectOptions(within(weeklySection!).getByLabelText("Rentang waktu"), "12");
    await waitFor(() => {
      expect(apiMock).toHaveBeenCalledWith("/api/dashboard/summary?weeks=12");
    });
  });

  it("renders error state with retry button and recovers on retry", async () => {
    const user = userEvent.setup();
    let shouldFail = true;
    vi.spyOn(apiModule, "apiFetch").mockImplementation((path: string) => {
      if (path === "/api/auth/me") {
        return Promise.resolve({
          admin: { id: "a1", email: "admin@gym.local", name: "Admin" },
        });
      }
      if (path.startsWith("/api/dashboard/summary")) {
        if (shouldFail) {
          return Promise.reject(new apiModule.ApiError(500, "INTERNAL", "Gagal memuat ringkasan"));
        }
        return Promise.resolve({
          remindersByStatus: { SCHEDULED: 1, SENT: 0, RESPONDED: 0, NO_RESPONSE: 0 },
          priorityDistribution: { HIGH: 0, MEDIUM: 0, LOW: 0, NONE: 0 },
          weeklyResponseRate: [{ weekStart: "2026-11-30", responded: 0, noResponse: 0, rate: null }],
        });
      }
      return Promise.reject(new Error(`Unexpected ${path}`));
    });

    renderDashboard();

    expect(await screen.findByText("Gagal memuat ringkasan")).toBeInTheDocument();
    shouldFail = false;
    await user.click(screen.getByRole("button", { name: /Coba lagi/i }));
    expect(await screen.findByRole("heading", { name: "Ringkasan Status Reminder" })).toBeInTheDocument();
  });
});
