import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../auth/AuthProvider.tsx";
import * as apiModule from "../lib/api.ts";
import { CustomersPage } from "./CustomersPage.tsx";

function LocationEcho() {
  const location = useLocation();
  return <div data-testid="location-search">{location.search}</div>;
}

function renderCustomersPage(initialEntry = "/customers") {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <AuthProvider>
          <LocationEcho />
          <Routes>
            <Route path="/customers" element={<CustomersPage />} />
            <Route path="/customers/:id" element={<div>Detail Customer Page</div>} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("CustomersPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders list with PriorityBadge, stale text, disclaimer, and updates URL on filter", async () => {
    const user = userEvent.setup();
    const apiMock = vi.spyOn(apiModule, "apiFetch").mockImplementation((path: string) => {
      if (path === "/api/auth/me") {
        return Promise.resolve({
          admin: { id: "a1", email: "admin@gym.local", name: "Admin" },
        });
      }
      if (path === "/api/priorities/refresh") {
        return Promise.resolve({ updated: 0, skipped: 1, modelVersion: null });
      }
      if (path.startsWith("/api/customers")) {
        return Promise.resolve({
          data: [
            {
              id: "c1",
              name: "Siti Aminah",
              phone: "6281234567890",
              segment: "LANSIA",
              remainingSessions: 4,
              joinedAt: "2026-06-01",
              lastVisitAt: "2026-11-25T00:00:00.000Z",
              lastReminderStatus: "NO_RESPONSE",
              priority: {
                label: "HIGH",
                probabilities: { LOW: 0.05, MEDIUM: 0.15, HIGH: 0.8 },
                predictedAt: "2026-12-06T01:00:00.000Z",
                isStale: true,
              },
            },
          ],
          pagination: { page: 1, pageSize: 20, totalItems: 25, totalPages: 2 },
        });
      }
      return Promise.reject(new Error(`Unexpected path: ${path}`));
    });

    renderCustomersPage();

    expect(
      await screen.findByText(/Prioritas adalah rekomendasi model, bukan keputusan final/i),
    ).toBeInTheDocument();
    expect(await screen.findByText("Siti Aminah")).toBeInTheDocument();
    expect(screen.getByText("Tinggi")).toBeInTheDocument();
    expect(screen.getByText(/Perlu diperbarui/i)).toBeInTheDocument();

    const prioritySelect = screen.getByLabelText("Filter prioritas");
    await user.selectOptions(prioritySelect, "HIGH");

    await waitFor(() => {
      expect(screen.getByTestId("location-search").textContent).toContain("priority=HIGH");
      expect(apiMock).toHaveBeenCalledWith(expect.stringContaining("priority=HIGH"));
    });

    const nextBtn = screen.getByRole("button", { name: /Berikutnya/i });
    await user.click(nextBtn);
    await waitFor(() => {
      expect(screen.getByTestId("location-search").textContent).toContain("page=2");
      expect(apiMock).toHaveBeenCalledWith(expect.stringContaining("page=2"));
    });
  });

  it("renders empty state when no customers returned", async () => {
    vi.spyOn(apiModule, "apiFetch").mockImplementation((path: string) => {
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

    renderCustomersPage();

    expect(await screen.findByText("Belum ada customer")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Tambah customer/i }).length).toBeGreaterThan(0);
  });

  it("renders error state with retry button when query fails", async () => {
    const user = userEvent.setup();
    let shouldFail = true;
    vi.spyOn(apiModule, "apiFetch").mockImplementation((path: string) => {
      if (path === "/api/auth/me") {
        return Promise.resolve({
          admin: { id: "a1", email: "admin@gym.local", name: "Admin" },
        });
      }
      if (path === "/api/priorities/refresh") {
        return Promise.resolve({ updated: 0, skipped: 0, modelVersion: null });
      }
      if (shouldFail) {
        return Promise.reject(new apiModule.ApiError(500, "INTERNAL", "Server gagal"));
      }
      return Promise.resolve({
        data: [],
        pagination: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0 },
      });
    });

    renderCustomersPage();

    expect(await screen.findByText("Server gagal")).toBeInTheDocument();
    shouldFail = false;
    await user.click(screen.getByRole("button", { name: /Coba lagi/i }));
    expect(await screen.findByText("Belum ada customer")).toBeInTheDocument();
  });

  it("preserves both search query and Perlu follow-up toggle when used together", async () => {
    const user = userEvent.setup();
    vi.spyOn(apiModule, "apiFetch").mockImplementation((path: string) => {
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

    renderCustomersPage();
    await screen.findByText("Belum ada customer");

    await user.type(screen.getByLabelText("Cari nama atau telepon"), "Budi");
    const checkbox = screen.getByLabelText("Perlu follow-up") as HTMLInputElement;
    await user.click(checkbox);

    expect(checkbox.checked).toBe(true);
    await waitFor(() => {
      const search = screen.getByTestId("location-search").textContent ?? "";
      expect(search).toContain("q=Budi");
      expect(search).toContain("needsFollowUp=true");
    });
  });

  it("refreshes priorities once on mount, shows 503 banner while keeping list, and shows count on manual click", async () => {
    const user = userEvent.setup();
    let refreshCount = 0;
    let returnUnavailable = true;

    vi.spyOn(apiModule, "apiFetch").mockImplementation((path: string) => {
      if (path === "/api/auth/me") {
        return Promise.resolve({
          admin: { id: "a1", email: "admin@gym.local", name: "Admin" },
        });
      }
      if (path === "/api/priorities/refresh") {
        refreshCount += 1;
        if (returnUnavailable) {
          return Promise.reject(
            new apiModule.ApiError(503, "AI_SERVICE_UNAVAILABLE", "Layanan AI tidak tersedia."),
          );
        }
        return Promise.resolve({ updated: 4, skipped: 0, modelVersion: "rf-v1" });
      }
      return Promise.resolve({
        data: [
          {
            id: "c1",
            name: "Siti Aminah",
            phone: "6281234567890",
            segment: "LANSIA",
            remainingSessions: 4,
            joinedAt: "2026-06-01",
            lastVisitAt: null,
            lastReminderStatus: null,
            priority: {
              label: "HIGH",
              probabilities: { LOW: 0.05, MEDIUM: 0.15, HIGH: 0.8 },
              predictedAt: "2026-12-06T01:00:00.000Z",
              isStale: true,
            },
          },
        ],
        pagination: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1 },
      });
    });

    renderCustomersPage();

    expect(await screen.findByText("Siti Aminah")).toBeInTheDocument();
    expect(
      await screen.findByText(
        "Prioritas belum diperbarui karena layanan AI tidak tersedia. Label terakhir ditampilkan.",
      ),
    ).toBeInTheDocument();
    expect(refreshCount).toBe(1);

    // Filter re-render should not retrigger mount refresh
    await user.selectOptions(screen.getByLabelText("Filter segmen"), "LANSIA");
    expect(refreshCount).toBe(1);

    returnUnavailable = false;
    await user.click(screen.getByRole("button", { name: /Muat ulang prioritas/i }));

    expect(await screen.findByText("Prioritas diperbarui (4 customer)")).toBeInTheDocument();
    expect(refreshCount).toBe(2);
  });
});
