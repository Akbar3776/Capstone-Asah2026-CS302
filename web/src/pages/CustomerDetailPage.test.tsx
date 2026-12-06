import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../auth/AuthProvider.tsx";
import * as apiModule from "../lib/api.ts";
import { CustomerDetailPage } from "./CustomerDetailPage.tsx";

function renderCustomerDetail(customerId = "c1") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/customers/${customerId}`]}>
        <AuthProvider>
          <Routes>
            <Route path="/customers/:id" element={<CustomerDetailPage />} />
            <Route path="/reminders/:id" element={<div>Detail Reminder</div>} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("CustomerDetailPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders profile, priority percentages, features, disclaimer, empty states, and reminder link", async () => {
    vi.spyOn(apiModule, "apiFetch").mockImplementation((path: string) => {
      if (path === "/api/auth/me") {
        return Promise.resolve({
          admin: { id: "a1", email: "admin@gym.local", name: "Admin" },
        });
      }
      if (path === "/api/customers/c1") {
        return Promise.resolve({
          customer: {
            id: "c1",
            name: "Siti Aminah",
            phone: "628111111111",
            segment: "LANSIA",
            remainingSessions: 4,
            joinedAt: "2026-06-01",
          },
          priority: {
            label: "HIGH",
            probabilities: { LOW: 0.05, MEDIUM: 0.15, HIGH: 0.8 },
            predictedAt: "2026-12-06T01:00:00.000Z",
            isStale: false,
            features: {
              days_since_last_visit: 45,
              visits_30d: 0,
              visits_90d: 1,
              response_rate_90d: 0.25,
              consecutive_no_response: 2,
            },
            topFactors: null,
          },
          upcomingSchedules: [],
          bookings: [],
          reminders: [
            {
              id: "r1",
              type: "FOLLOW_UP",
              status: "NO_RESPONSE",
              sentAt: "2026-12-05T01:00:00.000Z",
              closedAt: "2026-12-05T05:00:00.000Z",
              hasDraft: true,
              draftIsStale: false,
              schedule: { id: "s1", className: "Senam Pagi", date: "2026-12-08", time: "07:00" },
              events: [
                {
                  id: "e1",
                  fromStatus: null,
                  toStatus: "SCHEDULED",
                  changedAt: "2026-12-05T00:00:00.000Z",
                  changedByAdmin: { id: "a1", name: "Admin Sari" },
                },
              ],
            },
          ],
        });
      }
      return Promise.reject(new Error(`Unexpected ${path}`));
    });

    renderCustomerDetail("c1");

    expect(await screen.findByText("Siti Aminah")).toBeInTheDocument();
    expect(screen.getByText(/Rekomendasi, bukan keputusan otomatis/i)).toBeInTheDocument();
    expect(screen.getByText("80%")).toBeInTheDocument();
    expect(screen.getByText("15%")).toBeInTheDocument();
    expect(screen.getByText("5%")).toBeInTheDocument();
    expect(screen.getByText("45 hari")).toBeInTheDocument();
    expect(screen.getByText("Belum ada jadwal mendatang")).toBeInTheDocument();
    expect(screen.getByText("Belum ada histori kehadiran")).toBeInTheDocument();

    const reminderLink = screen.getByRole("link", { name: /Buka reminder/i });
    expect(reminderLink.getAttribute("href")).toBe("/reminders/r1");

    const cta = screen.getByRole("link", { name: /Buat reminder follow-up/i });
    expect(cta.getAttribute("href")).toBe("/reminders?new=1&customerId=c1");
  });

  it("renders 'Customer tidak ditemukan' on 404 response", async () => {
    vi.spyOn(apiModule, "apiFetch").mockImplementation((path: string) => {
      if (path === "/api/auth/me") {
        return Promise.resolve({
          admin: { id: "a1", email: "admin@gym.local", name: "Admin" },
        });
      }
      return Promise.reject(new apiModule.ApiError(404, "NOT_FOUND", "Customer tidak ditemukan."));
    });

    renderCustomerDetail("missing-id");

    expect(await screen.findByText("Customer tidak ditemukan")).toBeInTheDocument();
  });

  it("renders 2-3 Indonesian topFactors texts and X-6 disclaimer", async () => {
    vi.spyOn(apiModule, "apiFetch").mockImplementation((path: string) => {
      if (path === "/api/auth/me") {
        return Promise.resolve({
          admin: { id: "a1", email: "admin@gym.local", name: "Admin" },
        });
      }
      if (path === "/api/customers/c2") {
        return Promise.resolve({
          customer: {
            id: "c2",
            name: "Budi Santoso",
            phone: "628222222222",
            segment: "UMUM",
            remainingSessions: 2,
            joinedAt: "2026-06-01",
          },
          priority: {
            label: "HIGH",
            probabilities: { LOW: 0.05, MEDIUM: 0.15, HIGH: 0.8 },
            predictedAt: "2026-12-06T01:00:00.000Z",
            isStale: false,
            features: {
              days_since_last_visit: 24,
              visits_30d: 0,
              visits_90d: 2,
              response_rate_90d: 0.5,
              consecutive_no_response: 1,
            },
            topFactors: [
              {
                feature: "days_since_last_visit",
                value: 24,
                direction: "up",
                text: "Sudah 24 hari tidak datang",
              },
              {
                feature: "visits_30d",
                value: 0,
                direction: "up",
                text: "0 kunjungan dalam 30 hari terakhir",
              },
              {
                feature: "visits_90d",
                value: 2,
                direction: "down",
                text: "2 kunjungan dalam 90 hari terakhir",
              },
            ],
          },
          upcomingSchedules: [],
          bookings: [],
          reminders: [],
        });
      }
      return Promise.reject(new Error(`Unexpected ${path}`));
    });

    renderCustomerDetail("c2");

    expect(await screen.findByText("Budi Santoso")).toBeInTheDocument();
    expect(screen.getByText("Ini rekomendasi, bukan keputusan otomatis.")).toBeInTheDocument();
    const list = screen.getByRole("list", { name: "Faktor alasan prioritas" });
    expect(list).toBeInTheDocument();
    expect(screen.getByText("Sudah 24 hari tidak datang")).toBeInTheDocument();
    expect(screen.getByText("0 kunjungan dalam 30 hari terakhir")).toBeInTheDocument();
    expect(screen.getByText("2 kunjungan dalam 90 hari terakhir")).toBeInTheDocument();
  });
});
