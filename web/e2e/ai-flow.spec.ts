import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { expect, test } from "@playwright/test";
import {
  cleanupE2ePrefixData,
  futureWibDate,
  listAllE2eSchedules,
  loginViaApi,
} from "./helpers.ts";

const REAL_DRAFT_EVIDENCE_PATH = path.resolve(
  import.meta.dirname,
  "../test-results/real-ai-draft.json",
);

test.describe.serial("alur AI Phase 5", () => {
  const runSuffix = String(Date.now()).slice(-6);
  const scheduleTitle = `E2E AI Senam ${runSuffix}`;
  const customerAName = `E2E AI Peserta A ${runSuffix}`;
  const customerAPhone = `0893${runSuffix}01`;
  const customerBName = `E2E AI Peserta B ${runSuffix}`;
  const customerBPhone = `0893${runSuffix}02`;

  let scheduleId = "";
  let customerAId = "";
  let customerBId = "";
  let reminderAId = "";
  let reminderBId = "";

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await loginViaApi(page);
    await cleanupE2ePrefixData(page);

    const custARes = await page.request.post("/api/customers", {
      data: {
        name: customerAName,
        phone: customerAPhone,
        segment: "LANSIA",
        remainingSessions: 4,
      },
    });
    expect(custARes.status()).toBe(201);
    customerAId = ((await custARes.json()) as { customer: { id: string } }).customer.id;

    const custBRes = await page.request.post("/api/customers", {
      data: {
        name: customerBName,
        phone: customerBPhone,
        segment: "UMUM",
        remainingSessions: 3,
      },
    });
    expect(custBRes.status()).toBe(201);
    customerBId = ((await custBRes.json()) as { customer: { id: string } }).customer.id;

    const schedRes = await page.request.post("/api/schedules", {
      data: {
        className: scheduleTitle,
        sessionType: "GROUP_CLASS",
        date: futureWibDate(1),
        time: "07:00",
        durationMinutes: 60,
        coachName: "Coach Sari",
        location: "Studio A",
        capacity: 10,
      },
    });
    expect(schedRes.status()).toBe(201);
    scheduleId = ((await schedRes.json()) as { schedule: { id: string } }).schedule.id;

    const addARes = await page.request.post(`/api/schedules/${scheduleId}/participants`, {
      data: { customerId: customerAId },
    });
    expect(addARes.status()).toBe(201);

    const addBRes = await page.request.post(`/api/schedules/${scheduleId}/participants`, {
      data: { customerId: customerBId },
    });
    expect(addBRes.status()).toBe(201);

    const detailRes = await page.request.get(`/api/schedules/${scheduleId}`);
    expect(detailRes.status()).toBe(200);
    const detail = (await detailRes.json()) as {
      participants: Array<{
        customer: { id: string };
        reminders: Array<{ id: string }>;
      }>;
    };

    reminderAId =
      detail.participants.find((p) => p.customer.id === customerAId)?.reminders[0]?.id ?? "";
    reminderBId =
      detail.participants.find((p) => p.customer.id === customerBId)?.reminders[0]?.id ?? "";

    expect(reminderAId).not.toBe("");
    expect(reminderBId).not.toBe("");

    await context.close();
  });

  test.afterAll(async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await loginViaApi(page);
    await cleanupE2ePrefixData(page);

    const checkCust = await page.request.get(`/api/customers?q=${encodeURIComponent("E2E ")}`);
    const custBody = (await checkCust.json()) as { data: Array<{ name: string }> };
    expect(custBody.data.filter((c) => c.name.startsWith("E2E "))).toHaveLength(0);

    const remainingSchedules = await listAllE2eSchedules(page);
    expect(remainingSchedules).toHaveLength(0);
    await context.close();
  });

  test("jadwal → prioritas tampil di daftar customer & detail jadwal", async ({ page }) => {
    await loginViaApi(page);

    const mountRefreshPromise = page.waitForResponse(
      (res) =>
        res.url().includes("/api/priorities/refresh") && res.request().method() === "POST",
    );
    await page.goto(`/customers?q=${encodeURIComponent(customerAName)}`);
    const mountRefreshRes = await mountRefreshPromise;
    expect(mountRefreshRes.status()).toBe(200);

    await expect(page.locator(".animate-pulse")).toHaveCount(0);
    const custRow = page.locator("main table tbody tr", { hasText: customerAName }).first();
    await expect(custRow).toBeVisible();
    await expect(custRow).toContainText(/Tinggi|Sedang|Rendah/, { timeout: 30_000 });
    await expect(custRow).not.toContainText("Belum ada");

    await page.goto(`/schedules/${scheduleId}`);
    await expect(page.locator(".animate-pulse")).toHaveCount(0);
    const participantRows = page.locator("main section div.divide-y > div");
    const rowA = participantRows.filter({ hasText: customerAName });
    const rowB = participantRows.filter({ hasText: customerBName });
    await expect(rowA).toContainText(/Tinggi|Sedang|Rendah/, { timeout: 30_000 });
    await expect(rowA).not.toContainText("Belum ada");
    await expect(rowB).toContainText(/Tinggi|Sedang|Rendah/, { timeout: 30_000 });
    await expect(rowB).not.toContainText("Belum ada");
  });

  test("Buat Draft dengan AI → sunting → simpan → Sent → Responded", async ({ page }) => {
    await loginViaApi(page);
    await page.goto(`/reminders/${reminderAId}`);
    await expect(page.locator(".animate-pulse")).toHaveCount(0);

    const generatePromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/reminders/${reminderAId}/draft/generate`) &&
        res.request().method() === "POST",
    );

    await page.getByRole("button", { name: "Buat Draft dengan AI" }).click();
    const generateRes = await generatePromise;
    expect(generateRes.status()).toBe(200);

    const generated = (await generateRes.json()) as {
      content: string;
      source: "GEMINI" | "TEMPLATE";
      fallbackReason: string | null;
    };
    expect(["GEMINI", "TEMPLATE"]).toContain(generated.source);
    expect(generated.content.trim().length).toBeGreaterThan(0);

    if (process.env.E2E_AI?.trim().toLowerCase() === "real") {
      fs.mkdirSync(path.dirname(REAL_DRAFT_EVIDENCE_PATH), { recursive: true });
      fs.writeFileSync(
        REAL_DRAFT_EVIDENCE_PATH,
        JSON.stringify(
          {
            source: generated.source,
            fallbackReason: generated.fallbackReason,
            content: generated.content,
          },
          null,
          2,
        ),
        "utf-8",
      );
    }

    const textarea = page.getByLabel("Isi pesan reminder");
    await expect(textarea).toHaveValue(generated.content);
    await expect(page.getByText("Belum disimpan")).toBeVisible();
    const expectedSourceLabel = generated.source === "GEMINI" ? "AI Gemini" : "Template";
    await expect(page.getByText(expectedSourceLabel)).toBeVisible();

    const beforeSaveRes = await page.request.get(`/api/reminders/${reminderAId}`);
    expect(beforeSaveRes.status()).toBe(200);
    const beforeSaveBody = (await beforeSaveRes.json()) as { draft: unknown };
    expect(beforeSaveBody.draft).toBeNull();

    const editedDraft = `${generated.content} Mohon konfirmasi kehadiran.`;
    await textarea.fill(editedDraft);
    await page.getByRole("button", { name: "Simpan draft" }).click();
    await expect(page.getByText("Tersimpan")).toBeVisible();

    await page.getByRole("button", { name: "Tandai Terkirim" }).click();
    await page.getByRole("button", { name: "Ya, lanjutkan" }).click();
    await expect(page.getByRole("button", { name: "Tandai Direspons" })).toBeVisible();

    await page.getByRole("button", { name: "Tandai Direspons" }).click();
    await page.getByRole("button", { name: "Ya, lanjutkan" }).click();

    const timelineItems = page
      .getByRole("list", { name: "Riwayat status reminder" })
      .getByRole("listitem");
    await expect(timelineItems).toHaveCount(3);
    await expect(timelineItems.nth(0)).toContainText("Terjadwal");
    await expect(timelineItems.nth(1)).toContainText("Terkirim");
    await expect(timelineItems.nth(2)).toContainText("Direspons");
  });

  test("No Response → Muat ulang prioritas → predictedAt berubah (U-10)", async ({ page }) => {
    await loginViaApi(page);

    let beforeDetailRes = await page.request.get(`/api/customers/${customerBId}`);
    expect(beforeDetailRes.status()).toBe(200);
    let beforeDetail = (await beforeDetailRes.json()) as {
      priority: { predictedAt: string } | null;
    };
    if (!beforeDetail.priority) {
      const seedRefresh = await page.request.post("/api/priorities/refresh", {
        data: { customerIds: [customerBId] },
      });
      expect(seedRefresh.status()).toBe(200);
      beforeDetailRes = await page.request.get(`/api/customers/${customerBId}`);
      beforeDetail = (await beforeDetailRes.json()) as {
        priority: { predictedAt: string } | null;
      };
    }
    const beforePredictedAt = beforeDetail.priority?.predictedAt ?? "";
    expect(beforePredictedAt).not.toBe("");

    await page.goto(`/reminders/${reminderBId}`);
    await expect(page.locator(".animate-pulse")).toHaveCount(0);

    await page
      .getByLabel("Isi pesan reminder")
      .fill(`Halo ${customerBName}, kami mengingatkan kelas ${scheduleTitle} pukul 07.00 WIB.`);
    await page.getByRole("button", { name: "Simpan draft" }).click();
    await expect(page.getByText("Tersimpan")).toBeVisible();

    await page.getByRole("button", { name: "Tandai Terkirim" }).click();
    await page.getByRole("button", { name: "Ya, lanjutkan" }).click();
    await expect(page.getByRole("button", { name: "Tandai Tidak Merespons" })).toBeVisible();

    await page.getByRole("button", { name: "Tandai Tidak Merespons" }).click();
    await page.getByRole("button", { name: "Ya, lanjutkan" }).click();

    const timelineItems = page
      .getByRole("list", { name: "Riwayat status reminder" })
      .getByRole("listitem");
    await expect(timelineItems).toHaveCount(3);
    await expect(timelineItems.nth(2)).toContainText("Tidak Merespons");

    const mountRefreshPromise = page.waitForResponse(
      (res) =>
        res.url().includes("/api/priorities/refresh") && res.request().method() === "POST",
    );
    await page.goto(`/customers?q=${encodeURIComponent(customerBName)}`);
    const mountRefreshRes = await mountRefreshPromise;
    expect(mountRefreshRes.status()).toBe(200);

    await expect(page.locator(".animate-pulse")).toHaveCount(0);
    const refreshBtn = page.getByRole("button", { name: "Muat ulang prioritas" });
    await expect(refreshBtn).toBeEnabled();

    const manualRefreshPromise = page.waitForResponse(
      (res) =>
        res.url().includes("/api/priorities/refresh") && res.request().method() === "POST",
    );
    await refreshBtn.click();
    const manualRefreshRes = await manualRefreshPromise;
    expect(manualRefreshRes.status()).toBe(200);
    await expect(page.getByText(/Prioritas diperbarui/)).toBeVisible();

    const afterDetailRes = await page.request.get(`/api/customers/${customerBId}`);
    expect(afterDetailRes.status()).toBe(200);
    const afterDetail = (await afterDetailRes.json()) as {
      priority: {
        predictedAt: string;
        features?: { consecutive_no_response?: number };
      } | null;
    };
    const afterPredictedAt = afterDetail.priority?.predictedAt ?? "";
    expect(afterPredictedAt).not.toBe("");
    expect(new Date(afterPredictedAt).getTime()).toBeGreaterThan(
      new Date(beforePredictedAt).getTime(),
    );
    expect(afterDetail.priority?.features?.consecutive_no_response ?? 0).toBeGreaterThanOrEqual(1);
  });
});
