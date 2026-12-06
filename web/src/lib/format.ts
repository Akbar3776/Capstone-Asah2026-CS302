const WIB_TIMEZONE = "Asia/Jakarta";
const FALLBACK = "—";

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  timeZone: WIB_TIMEZONE,
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});

const timePartsFormatter = new Intl.DateTimeFormat("id-ID", {
  timeZone: WIB_TIMEZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const keyPartsFormatter = new Intl.DateTimeFormat("id-ID", {
  timeZone: WIB_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function parseDateInput(input: string | Date | null | undefined): Date | null {
  if (input === null || input === undefined) {
    return null;
  }
  if (typeof input === "string" && input.trim() === "") {
    return null;
  }
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date;
}

function getPartMap(parts: Intl.DateTimeFormatPart[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const part of parts) {
    map[part.type] = part.value;
  }
  return map;
}

export function formatTanggal(iso: string | Date | null | undefined): string {
  const date = parseDateInput(iso);
  if (!date) {
    return FALLBACK;
  }
  return dateFormatter.format(date);
}

export function formatJam(iso: string | Date | null | undefined): string {
  const date = parseDateInput(iso);
  if (!date) {
    return FALLBACK;
  }
  const parts = getPartMap(timePartsFormatter.formatToParts(date));
  return `${parts.hour ?? "00"}.${parts.minute ?? "00"}`;
}

export function formatTanggalJam(iso: string | Date | null | undefined): string {
  const date = parseDateInput(iso);
  if (!date) {
    return FALLBACK;
  }
  return `${formatTanggal(date)}, ${formatJam(date)} WIB`;
}

export function toDateKeyWib(iso: string | Date | null | undefined): string {
  const date = parseDateInput(iso);
  if (!date) {
    return FALLBACK;
  }
  const parts = getPartMap(keyPartsFormatter.formatToParts(date));
  return `${parts.year ?? "0000"}-${parts.month ?? "00"}-${parts.day ?? "00"}`;
}
