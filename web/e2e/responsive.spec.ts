import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { loginAsAdmin } from "./helpers.ts";

const SCREENS_DIR = path.resolve(import.meta.dirname, "../test-results/screens");

const VIEWPORTS = [
  { width: 360, height: 740 },
  { width: 768, height: 1024 },
  { width: 1366, height: 768 },
] as const;

test.describe("responsivitas semua route Phase 4", () => {
  let sampleScheduleId = "";
  let sampleCustomerId = "";
  let sampleReminderId = "";

  test.beforeAll(async ({ browser }) => {
    fs.mkdirSync(SCREENS_DIR, { recursive: true });

    const context = await browser.newContext();
    const page = await context.newPage();
    await loginAsAdmin(page);

    const [schedRes, custRes, remRes] = await Promise.all([
      page.request.get("/api/schedules?from=1970-01-01T00:00:00.000Z&pageSize=1"),
      page.request.get("/api/customers?pageSize=1"),
      page.request.get("/api/reminders?pageSize=1"),
    ]);

    const schedBody = (await schedRes.json()) as { data: Array<{ id: string }> };
    const custBody = (await custRes.json()) as { data: Array<{ id: string }> };
    const remBody = (await remRes.json()) as { data: Array<{ id: string }> };

    sampleScheduleId = schedBody.data[0]?.id ?? "";
    sampleCustomerId = custBody.data[0]?.id ?? "";
    sampleReminderId = remBody.data[0]?.id ?? "";

    expect(sampleScheduleId).not.toBe("");
    expect(sampleCustomerId).not.toBe("");
    expect(sampleReminderId).not.toBe("");

    await context.close();
  });

  test("tampilan 360/768/1366 px bebas scroll horizontal di 7 route dan menyimpan 21 screenshot", async ({
    browser,
  }) => {
    const unauthContext = await browser.newContext();
    const unauthPage = await unauthContext.newPage();
    for (const vp of VIEWPORTS) {
      await unauthPage.setViewportSize({ width: vp.width, height: vp.height });
      await unauthPage.goto("/login");
      await expect(unauthPage.getByRole("button", { name: "Masuk" })).toBeVisible();
      const fits = await unauthPage.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      );
      expect(fits, `Horizontal overflow on /login at ${vp.width}px`).toBe(true);
      await unauthPage.screenshot({
        path: path.join(SCREENS_DIR, `login-${vp.width}.png`),
        fullPage: true,
      });
    }
    await unauthContext.close();

    const authContext = await browser.newContext();
    const page = await authContext.newPage();
    await loginAsAdmin(page);

    const protectedRoutes = [
      { slug: "schedules", url: "/", readyHeading: "Jadwal Mendatang" },
      { slug: "schedule-detail", url: `/schedules/${sampleScheduleId}`, readyHeading: "Daftar Peserta" },
      { slug: "customers", url: "/customers", readyHeading: "Daftar Customer" },
      { slug: "customer-detail", url: `/customers/${sampleCustomerId}`, readyHeading: "Profil Customer" },
      { slug: "reminders", url: "/reminders", readyHeading: "Daftar Reminder" },
      { slug: "reminder-detail", url: `/reminders/${sampleReminderId}`, readyHeading: "Detail Reminder" },
    ] as const;

    for (const route of protectedRoutes) {
      for (const vp of VIEWPORTS) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto(route.url);
        await expect(page.getByRole("heading", { name: route.readyHeading })).toBeVisible();
        if (vp.width < 768) {
          await expect(page.getByRole("button", { name: "Menu" })).toBeVisible();
        } else {
          await expect(page.getByRole("navigation", { name: "Navigasi utama" })).toBeVisible();
        }
        const fits = await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        );
        expect(fits, `Horizontal overflow on ${route.url} at ${vp.width}px`).toBe(true);
        await page.screenshot({
          path: path.join(SCREENS_DIR, `${route.slug}-${vp.width}.png`),
          fullPage: true,
        });
      }
    }

    await authContext.close();
  });
});
