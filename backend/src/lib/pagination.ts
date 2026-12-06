import { z } from "zod";
import { parse } from "./validate.js";

const paginationSchema = z.object({
  page: z.coerce.number().int().min(1, "Halaman minimal 1").default(1),
  pageSize: z.coerce
    .number()
    .int()
    .min(1, "Ukuran halaman minimal 1")
    .max(100, "Ukuran halaman maksimal 100")
    .default(20),
});

export interface PaginationMeta {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}

export interface PaginatedResult<T> {
  data: T[];
  pagination: PaginationMeta;
}

export function parsePagination(query: unknown): { page: number; pageSize: number } {
  return parse(paginationSchema, query);
}

export function paginatedResponse<T>(
  data: T[],
  page: number,
  pageSize: number,
  totalItems: number,
): PaginatedResult<T> {
  return {
    data,
    pagination: {
      page,
      pageSize,
      totalItems,
      totalPages: Math.ceil(totalItems / pageSize),
    },
  };
}
