import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { loginViaApi } from "./helpers.ts";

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
    await loginViaApi(page);

    const [upcomingSchedRes, custRes, schedRemRes] = await Promise.all([
      page.request.get("/api/schedules?pageSize=20"),
      page.request.get("/api/customers?pageSize=1"),
      page.request.get("/api/reminders?status=SCHEDULED&pageSize=1"),
    ]);

    const upcomingSchedBody = (await upcomingSchedRes.json()) as {
      data: Array<{ id: string; participantCount?: number }>;
    };
    const custBody = (await custRes.json()) as { data: Array<{ id: string }> };
    const schedRemBody = (await schedRemRes.json()) as { data: Array<{ id: string }> };

    sampleScheduleId =
      upcomingSchedBody.data.find((s) => (s.participantCount ?? 0) > 0)?.id ??
      upcomingSchedBody.data[0]?.id ??
      "";
    if (!sampleScheduleId) {
      const allSchedRes = await page.request.get(
        "/api/schedules?from=1970-01-01T00:00:00.000Z&pageSize=20",
      );
      const allSchedBody = (await allSchedRes.json()) as {
        data: Array<{ id: string; participantCount?: number }>;
      };
      sampleScheduleId =
        allSchedBody.data.find((s) => (s.participantCount ?? 0) > 0)?.id ??
        allSchedBody.data[0]?.id ??
        "";
    }

    sampleCustomerId = custBody.data[0]?.id ?? "";

    sampleReminderId = schedRemBody.data[0]?.id ?? "";
    if (!sampleReminderId) {
      const anyRemRes = await page.request.get("/api/reminders?pageSize=1");
      const anyRemBody = (await anyRemRes.json()) as { data: Array<{ id: string }> };
      sampleReminderId = anyRemBody.data[0]?.id ?? "";
    }

    expect(sampleScheduleId).not.toBe("");
    expect(sampleCustomerId).not.toBe("");
    expect(sampleReminderId).not.toBe("");

    await context.close();
  });

  test("tampilan 360/768/1366 px bebas scroll horizontal di 8 route dan menyimpan 24 screenshot", async ({
    browser,
  }) => {
    const unauthContext = await browser.newContext();
    const unauthPage = await unauthContext.newPage();
    await unauthPage.goto("/login");
    await expect(unauthPage.getByLabel("Email")).toBeVisible();
    await expect(unauthPage.getByRole("button", { name: "Masuk" })).toBeVisible();
    for (const vp of VIEWPORTS) {
      await unauthPage.setViewportSize({ width: vp.width, height: vp.height });
      await expect(unauthPage.getByLabel("Email")).toBeVisible();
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
    await loginViaApi(page);

    const protectedRoutes = [
      {
        slug: "schedules",
        url: "/",
        readyHeading: "Jadwal Mendatang",
        verifyLoaded: async () => {
          await expect(page.locator('main a[href^="/schedules/"]').first()).toBeVisible();
          await expect(page.getByRole("button", { name: "Tambah jadwal" }).first()).toBeVisible();
        },
      },
      {
        slug: "dashboard",
        url: "/dashboard",
        readyHeading: "Dashboard Ringkasan",
        verifyLoaded: async () => {
          await expect(
            page.getByRole("heading", { name: "Ringkasan Status Reminder" }),
          ).toBeVisible();
          await expect(
            page.getByRole("heading", { name: "Distribusi Prioritas Customer" }),
          ).toBeVisible();
          await expect(
            page.getByRole("heading", { name: "Tingkat Respons per Minggu" }),
          ).toBeVisible();
        },
      },
      {
        slug: "schedule-detail",
        url: `/schedules/${sampleScheduleId}`,
        readyHeading: "Daftar Peserta",
        verifyLoaded: async () => {
          await expect(page.locator('main a[href^="/customers/"]').first()).toBeVisible();
          await expect(page.getByLabel("Cari customer untuk ditambahkan")).toBeVisible();
          await expect(page.getByRole("button", { name: "Muat ulang prioritas" })).toBeVisible();
        },
      },
      {
        slug: "customers",
        url: "/customers",
        readyHeading: "Daftar Customer",
        verifyLoaded: async () => {
          await expect(page.locator("main table tbody tr").first()).toBeVisible();
          await expect(page.locator('main a[href^="/customers/"]').first()).toBeVisible();
          await expect(page.getByRole("button", { name: "Tambah customer" }).first()).toBeVisible();
        },
      },
      {
        slug: "customer-detail",
        url: `/customers/${sampleCustomerId}`,
        readyHeading: "Profil Customer",
        verifyLoaded: async () => {
          await expect(page.getByRole("heading", { name: "Prioritas Follow-up" })).toBeVisible();
          await expect(page.getByRole("heading", { name: "Riwayat Reminder" })).toBeVisible();
          await expect(page.getByRole("link", { name: "Buat reminder follow-up" })).toBeVisible();
        },
      },
      {
        slug: "reminders",
        url: "/reminders",
        readyHeading: "Daftar Reminder",
        verifyLoaded: async () => {
          await expect(page.locator('main a[href^="/reminders/"]').first()).toBeVisible();
          await expect(page.getByRole("button", { name: "Tambah reminder" }).first()).toBeVisible();
        },
      },
      {
        slug: "reminder-detail",
        url: `/reminders/${sampleReminderId}`,
        readyHeading: "Detail Reminder",
        verifyLoaded: async () => {
          await expect(page.getByRole("heading", { name: "Draft Pesan" })).toBeVisible();
          await expect(page.getByLabel("Isi pesan reminder")).toBeVisible();
          await expect(page.getByRole("button", { name: "Simpan draft" })).toBeVisible();
          await expect(page.getByRole("button", { name: "Tandai Terkirim" })).toBeVisible();
        },
      },
    ] as const;

    for (const route of protectedRoutes) {
      await page.goto(route.url);
      await expect(page.getByRole("heading", { name: route.readyHeading })).toBeVisible();
      await expect(page.locator(".animate-pulse")).toHaveCount(0);
      await route.verifyLoaded();
      for (const vp of VIEWPORTS) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await route.verifyLoaded();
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
