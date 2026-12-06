import process from "node:process";
import { expect, test } from "@playwright/test";

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? "e2e-admin@gymnasyum.local";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "";

test.describe("auth smoke", () => {
  test("redirects unauthenticated user, rejects wrong password, logs in, and logs out", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole("heading", { name: /Gymnasyum Smart Reminder/i })).toBeVisible();

    await page.getByLabel("Email").fill(ADMIN_EMAIL);
    await page.getByLabel("Kata sandi").fill("kata-sandi-salah-123");
    await page.getByRole("button", { name: "Masuk" }).click();
    await expect(page.getByRole("alert")).toContainText("Email atau kata sandi salah.");

    await page.getByLabel("Kata sandi").fill(ADMIN_PASSWORD);
    await page.getByRole("button", { name: "Masuk" }).click();

    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { name: "Jadwal Mendatang" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Navigasi utama" })).toBeVisible();

    await page.getByRole("button", { name: "Keluar" }).click();
    await expect(page).toHaveURL(/\/login$/);
  });
});
