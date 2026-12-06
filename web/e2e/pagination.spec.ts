import { expect, test } from "@playwright/test";
import { loginViaApi } from "./helpers.ts";

test.describe("paginasi daftar Jadwal dan Reminder (read-only)", () => {
  test("halaman Jadwal (/) berpindah halaman maju/mundur dan kembali ke halaman 1 saat filter berubah", async ({
    page,
  }, testInfo) => {
    await loginViaApi(page);
    await page.goto("/");
    await expect(page.locator(".animate-pulse")).toHaveCount(0);

    const firstScheduleLink = page.locator('main a[href^="/schedules/"]').first();
    await expect(firstScheduleLink).toBeVisible();
    const page1FirstHref = await firstScheduleLink.getAttribute("href");

    const paginationLocator = page.getByText(/Halaman 1 dari \d+ \(\d+ jadwal\)/);
    await expect(paginationLocator).toBeVisible();
    const paginationText = (await paginationLocator.innerText()).trim();
    console.log(`[pagination e2e] / -> ${paginationText}`);

    const match = paginationText.match(/Halaman 1 dari (\d+)/);
    const totalPages = match ? Number(match[1]) : 1;
    if (totalPages < 2) {
      testInfo.annotations.push({
        type: "note",
        description: `Paginasi / tidak diuji karena totalPages=${totalPages} (< 2).`,
      });
      return;
    }

    await page.getByRole("button", { name: "Berikutnya" }).click();
    await expect(page).toHaveURL(/page=2/);
    await expect(page.getByText(new RegExp(`Halaman 2 dari ${totalPages}`))).toBeVisible();

    const page2FirstHref = await firstScheduleLink.getAttribute("href");
    expect(page2FirstHref).not.toBe(page1FirstHref);

    await page.getByRole("button", { name: "Sebelumnya" }).click();
    await expect(page.getByText(new RegExp(`Halaman 1 dari ${totalPages}`))).toBeVisible();
    expect(await firstScheduleLink.getAttribute("href")).toBe(page1FirstHref);

    await page.getByRole("button", { name: "Berikutnya" }).click();
    await expect(page).toHaveURL(/page=2/);
    await page.getByLabel("Tampilkan yang sudah lewat").check();
    await expect(page).not.toHaveURL(/page=2/);
    await expect(page.getByText(/Halaman 1 dari \d+/)).toBeVisible();
  });

  test("halaman Reminder (/reminders) berpindah halaman maju/mundur dan kembali ke halaman 1 saat filter berubah", async ({
    page,
  }, testInfo) => {
    await loginViaApi(page);
    await page.goto("/reminders");
    await expect(page.locator(".animate-pulse")).toHaveCount(0);

    const firstReminderLink = page.locator('main a[href^="/reminders/"]').first();
    await expect(firstReminderLink).toBeVisible();
    const page1FirstHref = await firstReminderLink.getAttribute("href");

    const paginationLocator = page.getByText(/Halaman 1 dari \d+ \(\d+ reminder\)/);
    await expect(paginationLocator).toBeVisible();
    const paginationText = (await paginationLocator.innerText()).trim();
    console.log(`[pagination e2e] /reminders -> ${paginationText}`);

    const match = paginationText.match(/Halaman 1 dari (\d+)/);
    const totalPages = match ? Number(match[1]) : 1;
    if (totalPages < 2) {
      testInfo.annotations.push({
        type: "note",
        description: `Paginasi /reminders tidak diuji karena totalPages=${totalPages} (< 2).`,
      });
      return;
    }

    await page.getByRole("button", { name: "Berikutnya" }).click();
    await expect(page).toHaveURL(/page=2/);
    await expect(page.getByText(new RegExp(`Halaman 2 dari ${totalPages}`))).toBeVisible();

    const page2FirstHref = await firstReminderLink.getAttribute("href");
    expect(page2FirstHref).not.toBe(page1FirstHref);

    await page.getByRole("button", { name: "Sebelumnya" }).click();
    await expect(page.getByText(new RegExp(`Halaman 1 dari ${totalPages}`))).toBeVisible();
    expect(await firstReminderLink.getAttribute("href")).toBe(page1FirstHref);

    await page.getByRole("button", { name: "Berikutnya" }).click();
    await expect(page).toHaveURL(/page=2/);
    await page.getByLabel("Tipe reminder").selectOption("REMINDER");
    await expect(page).not.toHaveURL(/page=2/);
    await expect(page.getByText(/Halaman 1 dari \d+/)).toBeVisible();
  });
});
