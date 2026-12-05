import { z } from "zod";

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function parse<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const { fieldErrors } = z.flattenError(result.error);
    throw new HttpError(422, "VALIDATION_ERROR", "Input tidak valid.", { fieldErrors });
  }
  return result.data;
}

const uuidSchema = z.uuid();

export function parseId(value: unknown): string {
  const result = uuidSchema.safeParse(value);
  if (!result.success) {
    throw new HttpError(404, "NOT_FOUND", "Resource tidak ditemukan.");
  }
  return result.data;
}
