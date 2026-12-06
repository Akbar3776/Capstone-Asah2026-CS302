import { expect, test } from "@playwright/test";
import {
  cleanupE2ePrefixData,
  futureWibDate,
  listAllE2eSchedules,
  loginAsAdmin,
  loginViaApi,
} from "./helpers.ts";

test.describe.serial("alur admin Phase 4", () => {
  const runSuffix = String(Date.now()).slice(-6);
  const scheduleTitle = `E2E Senam Pagi ${runSuffix}`;
  const customerAName = `E2E Peserta A ${runSuffix}`;
  const customerAPhone = `0891${runSuffix}01`;
  const customerBName = `E2E Peserta B ${runSuffix}`;
  const customerBPhone = `0891${runSuffix}02`;

  let scheduleId = "";
  let reminderAId = "";
  let reminderBId = "";

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await loginViaApi(page);
    await cleanupE2ePrefixData(page);

    for (const item of [
      { name: customerAName, phone: customerAPhone, segment: "LANSIA" },
      { name: customerBName, phone: customerBPhone, segment: "UMUM" },
    ]) {
      const res = await page.request.post("/api/customers", {
        data: {
          name: item.name,
          phone: item.phone,
          segment: item.segment,
          remainingSessions: 5,
        },
      });
      expect(res.ok()).toBe(true);
    }

    await context.close();
  });

  test.afterAll(async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await loginViaApi(page);
    await cleanupE2ePrefixData(page);

    const checkCust = await page.request.get(`/api/customers?q=${encodeURIComponent(`E2E `)}`);
    const custBody = (await checkCust.json()) as { data: Array<{ name: string }> };
    expect(custBody.data.filter((c) => c.name.startsWith("E2E "))).toHaveLength(0);

    const remainingSchedules = await listAllE2eSchedules(page);
    expect(remainingSchedules).toHaveLength(0);
    await context.close();
  });

  test("login → buat jadwal besok → tambah peserta (reminder SCHEDULED)", async ({ page }) => {
    await loginAsAdmin(page);

    await page.getByRole("button", { name: "Tambah jadwal" }).first().click();
    await page.getByLabel("Nama kelas").fill(scheduleTitle);
    await page.getByLabel("Tanggal", { exact: true }).fill(futureWibDate(1));
    await page.getByLabel("Jam (WIB)").fill("07:00");
    await page.getByLabel("Pelatih").fill("Coach Sari");
    await page.getByLabel("Lokasi").fill("Studio A");
    await page.getByLabel("Kapasitas").fill("10");
    await page.getByRole("button", { name: "Simpan" }).click();

    const schedLink = page.getByRole("link", { name: scheduleTitle });
    await expect(schedLink).toBeVisible();
    await schedLink.click();

    await expect(page).toHaveURL(/\/schedules\/[0-9a-f-]+$/);
    scheduleId = page.url().split("/").pop() ?? "";
    expect(scheduleId).not.toBe("");

    await page.getByLabel("Cari customer untuk ditambahkan").fill(customerAName);
    await page.getByRole("button", { name: `Tambahkan ${customerAName}` }).click();
    await expect(page.getByRole("link", { name: customerAName })).toBeVisible();

    await page.getByLabel("Cari customer untuk ditambahkan").fill(customerBName);
    await page.getByRole("button", { name: `Tambahkan ${customerBName}` }).click();
    await expect(page.getByRole("link", { name: customerBName })).toBeVisible();

    const detailRes = await page.request.get(`/api/schedules/${scheduleId}`);
    const detail = (await detailRes.json()) as {
      participants: Array<{
        customer: { name: string };
        reminders: Array<{ id: string; status: string }>;
      }>;
    };
    const partA = detail.participants.find((p) => p.customer.name === customerAName);
    const partB = detail.participants.find((p) => p.customer.name === customerBName);
    expect(partA?.reminders[0]?.status).toBe("SCHEDULED");
    expect(partB?.reminders[0]?.status).toBe("SCHEDULED");
    reminderAId = partA?.reminders[0]?.id ?? "";
    reminderBId = partB?.reminders[0]?.id ?? "";
    expect(reminderAId).not.toBe("");
    expect(reminderBId).not.toBe("");
  });

  test("buka reminder → tulis & simpan draft → Sent → Responded", async ({ page }) => {
    await loginViaApi(page);
    await page.goto(`/reminders/${reminderAId}`);

    await page.getByLabel("Isi pesan reminder").fill(`Halo ${customerAName}, sesi Anda jam 07.00 WIB.`);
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

  test("reminder lain Sent → No Response", async ({ page }) => {
    await loginViaApi(page);
    await page.goto(`/reminders/${reminderBId}`);

    await page.getByLabel("Isi pesan reminder").fill(`Halo ${customerBName}, kelas jam 07.00 WIB.`);
    await page.getByRole("button", { name: "Simpan draft" }).click();
    await expect(page.getByText("Tersimpan")).toBeVisible();

    await page.getByRole("button", { name: "Tandai Terkirim" }).click();
    await page.getByRole("button", { name: "Ya, lanjutkan" }).click();
    await expect(page.getByRole("button", { name: "Tandai Tidak Merespons" })).toBeVisible();

    await page.getByRole("button", { name: "Tandai Tidak Merespons" }).click();
    await page.getByRole("button", { name: "Ya, lanjutkan" }).click();

    await expect(
      page.getByRole("list", { name: "Riwayat status reminder" }).getByRole("listitem"),
    ).toHaveCount(3);
    await expect(page.getByRole("button", { name: "Tandai Direspons" })).toHaveCount(0);
  });

  test("Scheduled→Responded tidak tersedia & ditolak API", async ({ page }) => {
    await loginViaApi(page);

    const custRes = await page.request.get(`/api/customers?q=${encodeURIComponent(customerAName)}`);
    const custBody = (await custRes.json()) as { data: Array<{ id: string }> };
    const customerAId = custBody.data[0]?.id ?? "";

    const createRem = await page.request.post("/api/reminders", {
      data: { customerId: customerAId, scheduleId, type: "FOLLOW_UP" },
    });
    expect(createRem.status()).toBe(201);
    const createdId = ((await createRem.json()) as { reminder: { id: string } }).reminder.id;

    await page.goto(`/reminders/${createdId}`);
    await expect(page.getByRole("button", { name: "Tandai Terkirim" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Tandai Direspons" })).toHaveCount(0);

    const invalidRes = await page.request.post(`/api/reminders/${createdId}/status`, {
      data: { to: "RESPONDED" },
    });
    expect(invalidRes.status()).toBe(422);
    const errBody = (await invalidRes.json()) as { error: { code: string } };
    expect(errBody.error.code).toBe("INVALID_TRANSITION");
  });

  test("reschedule → draft stale → simpan ulang → Sent", async ({ page }) => {
    await loginViaApi(page);

    const listRem = await page.request.get(`/api/reminders?scheduleId=${scheduleId}&status=SCHEDULED`);
    const scheduledId = ((await listRem.json()) as { data: Array<{ id: string }> }).data[0]?.id ?? "";
    expect(scheduledId).not.toBe("");

    const putDraftRes = await page.request.put(`/api/reminders/${scheduledId}/draft`, {
      data: { content: `Halo ${customerAName}, sesi awal jam 07.00.`, source: "MANUAL" },
    });
    expect(putDraftRes.status()).toBe(200);

    await page.goto("/");
    await page.getByRole("button", { name: `Ubah ${scheduleTitle}` }).click();
    await expect(
      page.getByText(/Draft reminder yang belum dikirim akan ditandai perlu diperbarui/i),
    ).toBeVisible();
    await page.getByLabel("Tanggal", { exact: true }).fill(futureWibDate(2));
    await page.getByLabel("Jam (WIB)").fill("09:00");
    await page.getByRole("button", { name: "Simpan" }).click();

    await page.goto(`/reminders/${scheduledId}`);
    await expect(page.getByText(/Jadwal berubah — tinjau & simpan ulang draft/i)).toBeVisible();

    await page.getByRole("button", { name: "Tandai Terkirim" }).click();
    await page.getByRole("button", { name: "Ya, lanjutkan" }).click();
    await expect(page.getByText(/Simpan draft terlebih dahulu/i)).toBeVisible();

    await page.getByRole("button", { name: "Tinjau & simpan ulang" }).click();
    await expect(page.getByText("Tersimpan")).toBeVisible();

    await page.getByRole("button", { name: "Tandai Terkirim" }).click();
    await page.getByRole("button", { name: "Ya, lanjutkan" }).click();
    await expect(page.getByRole("button", { name: "Tandai Direspons" })).toBeVisible();
  });

  test("ubah tipe reminder SCHEDULED", async ({ page }) => {
    await loginViaApi(page);

    const custRes = await page.request.get(`/api/customers?q=${encodeURIComponent(customerBName)}`);
    const custBId = ((await custRes.json()) as { data: Array<{ id: string }> }).data[0]?.id ?? "";

    const created = await page.request.post("/api/reminders", {
      data: { customerId: custBId, scheduleId, type: "REMINDER" },
    });
    expect(created.status()).toBe(201);
    const remId = ((await created.json()) as { reminder: { id: string } }).reminder.id;

    await page.goto(`/reminders/${remId}`);
    await page.getByLabel("Ubah tipe reminder").selectOption("FOLLOW_UP");
    await page.getByRole("button", { name: "Simpan perubahan reminder" }).click();
    await expect(page.getByText("Perubahan reminder tersimpan.")).toBeVisible();

    await page.reload();
    await expect(page.getByLabel("Ubah tipe reminder")).toHaveValue("FOLLOW_UP");
    await expect(page.getByText("Follow-up").first()).toBeVisible();
  });

  test("customer: nama kosong & telepon berhuruf ditolak", async ({ page }) => {
    await loginViaApi(page);
    await page.goto("/customers");

    const dialog = page.getByRole("dialog");
    await page.getByRole("button", { name: "Tambah customer" }).first().click();
    await dialog.getByLabel("Nomor telepon").fill("0812abc9999");
    await dialog.getByRole("button", { name: "Simpan" }).click();
    await expect(dialog.getByText(/Nama wajib diisi/i)).toBeVisible();

    const tempName = `E2E Uji Validasi ${runSuffix}`;
    await dialog.getByLabel("Nama", { exact: true }).fill(tempName);
    await dialog.getByLabel("Nomor telepon").fill("0812abc9999");
    await dialog.getByRole("button", { name: "Simpan" }).click();
    await expect(dialog.getByText(/Nomor telepon hanya boleh berisi angka/i)).toBeVisible();

    await dialog.getByLabel("Nomor telepon").fill(`0892${runSuffix}99`);
    await dialog.getByRole("button", { name: "Simpan" }).click();
    await expect(dialog).toHaveCount(0);
    await page.getByLabel("Cari nama atau telepon").fill(tempName);
    await expect(page.getByRole("link", { name: tempName })).toBeVisible();

    const renamed = `${tempName} Edited`;
    await page.getByRole("button", { name: `Ubah ${tempName}` }).click();
    await dialog.getByLabel("Nama", { exact: true }).fill(renamed);
    await dialog.getByRole("button", { name: "Simpan" }).click();
    await expect(page.getByRole("link", { name: renamed })).toBeVisible();

    await page.getByRole("button", { name: `Hapus ${renamed}` }).click();
    await page.getByRole("button", { name: /^Hapus$/ }).click();
    await expect(page.getByRole("link", { name: renamed })).toHaveCount(0);
  });

  test('filter "Perlu follow-up" berfungsi', async ({ page }) => {
    await loginViaApi(page);
    await page.goto("/customers");

    await page.getByLabel("Cari nama atau telepon").fill(`E2E Peserta`);
    await expect(page.getByRole("link", { name: customerAName })).toBeVisible();
    await expect(page.getByRole("link", { name: customerBName })).toBeVisible();

    await page.getByLabel("Perlu follow-up").check();
    await expect(page).toHaveURL(/needsFollowUp=true/);
    await expect(page.getByRole("link", { name: customerBName })).toBeVisible();
    await expect(page.getByRole("link", { name: customerAName })).toHaveCount(0);
  });
});
