import { describe, expect, it } from "vitest";
import { HttpError } from "../src/lib/validate.js";
import { ALLOWED, assertTransition, canTransition } from "../src/modules/reminders/status-machine.js";

const STATUSES = ["SCHEDULED", "SENT", "RESPONDED", "NO_RESPONSE"] as const;

const EXPECTED_VALID = new Set([
  "SCHEDULED->SENT",
  "SENT->RESPONDED",
  "SENT->NO_RESPONSE",
]);

describe("reminder status-machine (full 4x4 matrix)", () => {
  it("exposes ALLOWED table matching domain rules", () => {
    expect(ALLOWED).toEqual({
      SCHEDULED: ["SENT"],
      SENT: ["RESPONDED", "NO_RESPONSE"],
      RESPONDED: [],
      NO_RESPONSE: [],
    });
  });

  it.each(
    STATUSES.flatMap((from) =>
      STATUSES.map((to) => ({
        from,
        to,
        allowed: EXPECTED_VALID.has(`${from}->${to}`),
      })),
    ),
  )("transition $from -> $to allowed=$allowed", ({ from, to, allowed }) => {
    expect(canTransition(from, to)).toBe(allowed);
    if (allowed) {
      expect(() => assertTransition(from, to)).not.toThrow();
    } else {
      try {
        assertTransition(from, to);
        expect.fail(`Expected assertTransition(${from}, ${to}) to throw`);
      } catch (err) {
        expect(err).toBeInstanceOf(HttpError);
        expect((err as HttpError).status).toBe(422);
        expect((err as HttpError).code).toBe("INVALID_TRANSITION");
      }
    }
  });
});
