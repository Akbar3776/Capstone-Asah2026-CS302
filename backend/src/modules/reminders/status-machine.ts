import type { ReminderStatus } from "../../../generated/prisma/client.js";
import { HttpError } from "../../lib/validate.js";

export const ALLOWED: Record<ReminderStatus, readonly ReminderStatus[]> = {
  SCHEDULED: ["SENT"],
  SENT: ["RESPONDED", "NO_RESPONSE"],
  RESPONDED: [],
  NO_RESPONSE: [],
};

export function canTransition(from: ReminderStatus, to: ReminderStatus): boolean {
  return ALLOWED[from].includes(to);
}

export function assertTransition(from: ReminderStatus, to: ReminderStatus): void {
  if (!canTransition(from, to)) {
    throw new HttpError(
      422,
      "INVALID_TRANSITION",
      `Transisi status dari ${from} ke ${to} tidak diizinkan.`,
    );
  }
}
