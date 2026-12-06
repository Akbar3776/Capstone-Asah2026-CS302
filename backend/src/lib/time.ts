const WIB_OFFSET_MS = 7 * 3_600_000;

export function isValidYmd(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return false;
  }
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

export function isValidTimeHm(time: string): boolean {
  const match = /^(\d{2}):(\d{2})$/.exec(time);
  if (!match) {
    return false;
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59;
}

export function toInstant(date: string, time: string): Date {
  if (!isValidYmd(date)) {
    throw new Error(`Invalid WIB date: ${date}`);
  }
  if (!isValidTimeHm(time)) {
    throw new Error(`Invalid WIB time: ${time}`);
  }
  return new Date(`${date}T${time}:00.000+07:00`);
}

export function toWibParts(instant: Date): { date: string; time: string } {
  const shifted = new Date(instant.getTime() + WIB_OFFSET_MS);
  const iso = shifted.toISOString();
  return {
    date: iso.slice(0, 10),
    time: iso.slice(11, 16),
  };
}

export function isPast(instant: Date, now: Date = new Date()): boolean {
  return instant.getTime() <= now.getTime();
}
