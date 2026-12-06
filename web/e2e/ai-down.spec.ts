import process from "node:process";
import { expect, test } from "@playwright/test";
import { cleanupE2ePrefixData, futureWibDate, loginViaApi } from "./helpers.ts";

const MOCK_AI_URL = "http://127.0.0.1:8001";

async function setMockAiMode(mode: "ok" | "down"): Promise<void> {
  const apiKey = process.env.E2E_AI_SERVICE_API_KEY ?? "";
  const res = await fetch(`${MOCK_AI_URL}/__mode`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-API-Key": apiKey,
    },
    body: JSON.stringify({ mode }),
  });
  if (!res.ok) {
    throw new Error(`Gagal mengubah mode mock AI ke "${mode}" (HTTP ${res.status}).`);
  }
}

test.describe.serial("simulasi AI mati (mock down)", () => {
  const runSuffix = String(Date.now()).slice(-6);
  const customerName = `E2E AI Down Peserta ${runSuffix}`;
  const customerPhone = `0894${runSuffix}01`;
  const scheduleTitle = `E2E AI Down Kelas ${runSuffix}`;

  let downReminderId = "";

  test.beforeAll(async ({ browser }) => {
    await setMockAiMode("ok");
    const context = await browser.newContext();
    const page = await context.newPage();
    await loginViaApi(page);
    await cleanupE2ePrefixData(page);

    const custRes = await page.request.post("/api/customers", {
      data: {
        name: customerName,
        phone: customerPhone,
        segment: "IBU",
        remainingSessions: 2,
      },
    });
    expect(custRes.status()).toBe(201);
    const customerId = ((await custRes.json()) as { customer: { id: string } }).customer.id;

    const schedRes = await page.request.post("/api/schedules", {
      data: {
        className: scheduleTitle,
        sessionType: "GROUP_CLASS",
        date: futureWibDate(1),
        time: "08:00",
        durationMinutes: 60,
        coachName: "Coach Rina",
        location: "Studio B",
        capacity: 12,
      },
    });
    expect(schedRes.status()).toBe(201);
    const scheduleId = ((await schedRes.json()) as { schedule: { id: string } }).schedule.id;

    const addRes = await page.request.post(`/api/schedules/${scheduleId}/participants`, {
      data: { customerId },
    });
    expect(addRes.status()).toBe(201);

    const detailRes = await page.request.get(`/api/schedules/${scheduleId}`);
    expect(detailRes.status()).toBe(200);
    const detail = (await detailRes.json()) as {
      participants: Array<{
        customer: { id: string };
        reminders: Array<{ id: string }>;
      }>;
    };
    downReminderId =
      detail.participants.find((p) => p.customer.id === customerId)?.reminders[0]?.id ?? "";
    expect(downReminderId).not.toBe("");

    await context.close();
  });

  test.afterAll(async ({ browser }) => {
    try {
      const context = await browser.newContext();
      const page = await context.newPage();
      await loginViaApi(page);
      await cleanupE2ePrefixData(page);
      await context.close();
    } finally {
      await setMockAiMode("ok");
    }
  });

  test("AI mati (mock down) → banner prioritas & pesan draft manual tampil, draft manual tersimpan", async ({
    page,
  }) => {
    await setMockAiMode("down");
    await loginViaApi(page);

    const failedRefreshPromise = page.waitForResponse(
      (res) =>
        res.url().includes("/api/priorities/refresh") && res.request().method() === "POST",
    );
    await page.goto("/customers");
    const failedRefreshRes = await failedRefreshPromise;
    expect(failedRefreshRes.status()).toBe(503);

    await expect(page.locator(".animate-pulse")).toHaveCount(0);
    await expect(page.locator("main table tbody tr").first()).toBeVisible();
    await expect(page.getByRole("status")).toContainText(
      "Prioritas belum diperbarui karena layanan AI tidak tersedia. Label terakhir ditampilkan.",
    );

    await page.goto(`/reminders/${downReminderId}`);
    await expect(page.locator(".animate-pulse")).toHaveCount(0);

    const failedGenPromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/reminders/${downReminderId}/draft/generate`) &&
        res.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Buat Draft dengan AI" }).click();
    const failedGenRes = await failedGenPromise;
    expect(failedGenRes.status()).toBe(503);

    await expect(page.getByText(/Tulis draft secara manual/i)).toBeVisible();
    const textarea = page.getByLabel("Isi pesan reminder");
    await expect(textarea).toBeFocused();

    const manualText = `Halo ${customerName}, kami mengingatkan jadwal kelas ${scheduleTitle} pukul 08.00 WIB.`;
    await textarea.fill(manualText);
    await page.getByRole("button", { name: "Simpan draft" }).click();
    await expect(page.getByText("Tersimpan")).toBeVisible();
    await expect(page.getByText("Manual", { exact: true })).toBeVisible();
  });
});
