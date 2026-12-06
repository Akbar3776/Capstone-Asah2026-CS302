import { describe, expect, it } from "vitest";
import { formatJam, formatTanggal, formatTanggalJam, toDateKeyWib } from "./format.ts";

describe("format WIB helpers", () => {
  it("formats UTC timestamp in Asia/Jakarta regardless of TZ=UTC", () => {
    const iso = "2026-12-08T00:00:00Z";
    expect(formatTanggal(iso)).toBe("Selasa, 8 Desember 2026");
    expect(formatJam(iso)).toBe("07.00");
    expect(formatTanggalJam(iso)).toBe("Selasa, 8 Desember 2026, 07.00 WIB");
  });

  it("groups UTC evening timestamp into next WIB calendar date", () => {
    expect(toDateKeyWib("2026-12-07T17:30:00Z")).toBe("2026-12-08");
    expect(toDateKeyWib("2026-12-07T16:59:59Z")).toBe("2026-12-07");
  });

  it("returns em-dash without throwing for invalid or empty inputs", () => {
    for (const input of [null, undefined, "", "bukan-tanggal", new Date("invalid")]) {
      expect(formatTanggal(input)).toBe("—");
      expect(formatJam(input)).toBe("—");
      expect(formatTanggalJam(input)).toBe("—");
      expect(toDateKeyWib(input)).toBe("—");
    }
  });
});
