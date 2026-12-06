import process from "node:process";
import { expect, type Page } from "@playwright/test";

export const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? "e2e-admin@gymnasyum.local";
export const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "";

export function futureWibDate(daysAhead: number): string {
  const target = new Date(Date.now() + daysAhead * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(target);
}

export async function loginAsAdmin(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN_EMAIL);
  await page.getByLabel("Kata sandi").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { name: "Jadwal Mendatang" })).toBeVisible();
}

export async function loginViaApi(page: Page): Promise<void> {
  const res = await page.request.post("/api/auth/login", {
    data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  });
  expect(res.status()).toBe(200);
}

export async function listAllE2eSchedules(page: Page): Promise<Array<{ id: string; className: string }>> {
  const matches: Array<{ id: string; className: string }> = [];
  const sinceIso = new Date(Date.now() - 86_400_000).toISOString();
  let currentPage = 1;
  let totalPages = 1;
  while (currentPage <= totalPages) {
    const res = await page.request.get(
      `/api/schedules?from=${encodeURIComponent(sinceIso)}&page=${currentPage}&pageSize=100`,
    );
    if (!res.ok()) {
      break;
    }
    const body = (await res.json()) as {
      data: Array<{ id: string; className: string }>;
      pagination: { totalPages: number };
    };
    totalPages = body.pagination.totalPages;
    for (const item of body.data) {
      if (item.className.startsWith("E2E ")) {
        matches.push(item);
      }
    }
    currentPage += 1;
  }
  return matches;
}

export async function cleanupE2ePrefixData(page: Page): Promise<void> {
  const customersRes = await page.request.get("/api/customers?q=E2E&pageSize=100");
  if (customersRes.ok()) {
    const body = (await customersRes.json()) as {
      data: Array<{ id: string; name: string }>;
    };
    for (const c of body.data) {
      if (c.name.startsWith("E2E ")) {
        await page.request.delete(`/api/customers/${c.id}`);
      }
    }
  }

  const schedules = await listAllE2eSchedules(page);
  for (const s of schedules) {
    await page.request.delete(`/api/schedules/${s.id}`);
  }
}
