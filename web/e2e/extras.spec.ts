import { expect, test } from "@playwright/test";
import { cleanupE2ePrefixData, futureWibDate, loginViaApi } from "./helpers.ts";

interface DashboardSummaryBody {
  remindersByStatus: {
    SCHEDULED: number;
    SENT: number;
    RESPONDED: number;
    NO_RESPONSE: number;
  };
  priorityDistribution: {
    HIGH: number;
    MEDIUM: number;
    LOW: number;
    NONE: number;
  };
  weeklyResponseRate: Array<{
    weekStart: string;
    responded: number;
    noResponse: number;
    rate: number | null;
  }>;
}

test.describe.serial("fitur tambahan Phase 7", () => {
  const runSuffix = String(Date.now()).slice(-6);

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await loginViaApi(page);
    await cleanupE2ePrefixData(page);
    await context.close();
  });

  test.afterAll(async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await loginViaApi(page);
    await cleanupE2ePrefixData(page);
    await context.close();
  });

  test("Dashboard ringkasan menampilkan angka sebagai teks dan rate null sebagai '—' (C-14)", async ({
    page,
  }) => {
    await loginViaApi(page);
    await page.goto("/dashboard");

    await expect(page.getByRole("heading", { name: "Dashboard Ringkasan" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Ringkasan Status Reminder" })).toBeVisible();
    await expect(page.locator(".animate-pulse")).toHaveCount(0);

    const summary8Res = await page.request.get("/api/dashboard/summary?weeks=8");
    expect(summary8Res.status()).toBe(200);
    const summary8 = (await summary8Res.json()) as DashboardSummaryBody;

    const statusSection = page.locator("section", {
      has: page.getByRole("heading", { name: "Ringkasan Status Reminder" }),
    });
    await expect(statusSection).toContainText(/semua waktu/i);
    for (const [label, count] of [
      ["Terjadwal", summary8.remindersByStatus.SCHEDULED],
      ["Terkirim", summary8.remindersByStatus.SENT],
      ["Direspons", summary8.remindersByStatus.RESPONDED],
      ["Tidak Merespons", summary8.remindersByStatus.NO_RESPONSE],
    ] as const) {
      const card = statusSection.locator("div.rounded-xl", { hasText: label }).first();
      await expect(card).toContainText(String(count));
    }

    const totalCustomers =
      summary8.priorityDistribution.HIGH +
      summary8.priorityDistribution.MEDIUM +
      summary8.priorityDistribution.LOW +
      summary8.priorityDistribution.NONE;
    const prioritySection = page.locator("section", {
      has: page.getByRole("heading", { name: "Distribusi Prioritas Customer" }),
    });
    await expect(prioritySection).toContainText(`Total customer: ${totalCustomers}`);
    for (const count of [
      summary8.priorityDistribution.HIGH,
      summary8.priorityDistribution.MEDIUM,
      summary8.priorityDistribution.LOW,
      summary8.priorityDistribution.NONE,
    ]) {
      const pct = totalCustomers > 0 ? Math.round((count / totalCustomers) * 100) : 0;
      await expect(prioritySection).toContainText(`${count} (${pct}%)`);
    }

    const weeklySection = page.locator("section", {
      has: page.getByRole("heading", { name: "Tingkat Respons per Minggu" }),
    });
    await expect(weeklySection).toContainText(/Pekan \d+/);
    await expect(weeklySection).not.toContainText("Minggu Senin");
    const lastWeek8 = summary8.weeklyResponseRate.at(-1);
    expect(lastWeek8).toBeTruthy();
    if (lastWeek8) {
      const pct = lastWeek8.rate === null ? "—" : `${Math.round(lastWeek8.rate * 100)}%`;
      await expect(weeklySection).toContainText(pct);
    }

    const weeks4Route = "**/api/dashboard/summary?weeks=4";
    const lastThree = summary8.weeklyResponseRate.slice(-3);
    const nullSampleWeekStart = summary8.weeklyResponseRate[0]?.weekStart ?? "2026-10-19";
    await page.route(weeks4Route, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          remindersByStatus: summary8.remindersByStatus,
          priorityDistribution: summary8.priorityDistribution,
          weeklyResponseRate: [
            { weekStart: nullSampleWeekStart, responded: 0, noResponse: 0, rate: null },
            ...lastThree,
          ],
        }),
      });
    });

    await weeklySection.getByLabel("Rentang waktu").selectOption("4");
    await expect(page.locator(".animate-pulse")).toHaveCount(0);
    await expect(weeklySection).toContainText("0 / 0 direspons");
    await expect(weeklySection.getByText("—").first()).toBeVisible();
    await page.unroute(weeks4Route);
  });

  test("Detail customer menampilkan 2-3 faktor prioritas dan catatan X-6 (C-15, X-6)", async ({
    page,
  }) => {
    await loginViaApi(page);

    const custRes = await page.request.post("/api/customers", {
      data: {
        name: `E2E Faktor Prioritas ${runSuffix}`,
        phone: `0894${runSuffix}01`,
        segment: "LANSIA",
        remainingSessions: 3,
      },
    });
    expect(custRes.status()).toBe(201);
    const { customer } = (await custRes.json()) as { customer: { id: string } };

    await page.goto(`/customers/${customer.id}`);
    await expect(page.getByRole("heading", { name: `E2E Faktor Prioritas ${runSuffix}` })).toBeVisible();
    await expect(page.getByText("Ini rekomendasi, bukan keputusan otomatis.")).toBeVisible();

    const factorList = page.getByRole("list", { name: "Faktor alasan prioritas" });
    await expect(factorList).toBeVisible();

    const items = factorList.locator("li");
    const count = await items.count();
    expect(count).toBeGreaterThanOrEqual(2);
    expect(count).toBeLessThanOrEqual(3);

    for (let idx = 0; idx < count; idx += 1) {
      const text = (await items.nth(idx).innerText()).trim();
      expect(text.length).toBeGreaterThan(5);
    }
  });

  test("Editor reminder menyembunyikan tombol sebelum simpan dan menampilkan tautan wa.me ter-encode setelah simpan (C-16, X-1)", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await loginViaApi(page);

    const localPhone = `0894${runSuffix}02`;
    const normalizedPhone = `62894${runSuffix}02`;

    const custRes = await page.request.post("/api/customers", {
      data: {
        name: `E2E Share Draft ${runSuffix}`,
        phone: localPhone,
        segment: "UMUM",
        remainingSessions: 5,
      },
    });
    expect(custRes.status()).toBe(201);
    const { customer } = (await custRes.json()) as { customer: { id: string } };

    const schedRes = await page.request.post("/api/schedules", {
      data: {
        className: `E2E Kelas Share ${runSuffix}`,
        sessionType: "GROUP_CLASS",
        date: futureWibDate(2),
        time: "08:00",
        durationMinutes: 60,
        coachName: "Coach Dina",
        location: "Studio B",
        capacity: 10,
      },
    });
    expect(schedRes.status()).toBe(201);
    const { schedule } = (await schedRes.json()) as { schedule: { id: string } };

    const addPartRes = await page.request.post(`/api/schedules/${schedule.id}/participants`, {
      data: { customerId: customer.id },
    });
    expect(addPartRes.status()).toBe(201);

    const schedDetailRes = await page.request.get(`/api/schedules/${schedule.id}`);
    expect(schedDetailRes.status()).toBe(200);
    const schedDetail = (await schedDetailRes.json()) as {
      participants: Array<{
        customer: { id: string };
        reminders: Array<{ id: string }>;
      }>;
    };
    const reminderId = schedDetail.participants.find((p) => p.customer.id === customer.id)
      ?.reminders[0]?.id;
    expect(reminderId).toBeTruthy();

    await page.goto(`/reminders/${reminderId}`);
    await expect(page.getByRole("heading", { name: "Detail Reminder" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Draft Pesan" })).toBeVisible();

    await expect(page.getByRole("button", { name: "Salin" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Buka WhatsApp" })).toHaveCount(0);

    const message = "Halo Kak, kelas Yoga & Pilates besok?\nJam 08.00 WIB 😊";
    await page.getByLabel("Isi pesan reminder").fill(message);
    await page.getByRole("button", { name: "Simpan draft" }).click();
    await expect(page.getByText("Tersimpan")).toBeVisible();

    const copyBtn = page.getByRole("button", { name: "Salin" });
    const waLink = page.getByRole("link", { name: "Buka WhatsApp" });
    await expect(copyBtn).toBeVisible();
    await expect(waLink).toBeVisible();

    const expectedHref = `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(message)}`;
    await expect(waLink).toHaveAttribute("href", expectedHref);
    await expect(waLink).toHaveAttribute("target", "_blank");
    await expect(waLink).toHaveAttribute("rel", "noopener noreferrer");
    expect(expectedHref).toContain("%0A");
    expect(expectedHref).toContain("%26");
    expect(expectedHref).toContain("%3F");

    await copyBtn.click();
    await expect(page.getByRole("status")).toContainText("Disalin");

    await expect(page.locator("div", { hasText: "Detail Reminder" }).first()).toContainText(
      "Terjadwal",
    );
  });
});
