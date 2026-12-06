import { Router } from "express";
import { z } from "zod";
import type { PrismaClient } from "../../../generated/prisma/client.js";
import { parsePagination } from "../../lib/pagination.js";
import { parse, parseId } from "../../lib/validate.js";
import {
  createCustomer,
  deleteCustomer,
  getCustomerById,
  listCustomers,
  todayWibDateString,
  updateCustomer,
} from "./customers.service.js";

const SEGMENTS = ["LANSIA", "IBU", "MENENGAH_ATAS", "UMUM"] as const;

function isValidYmd(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

const phoneSchema = z
  .string({ error: "Nomor telepon wajib diisi" })
  .transform((raw, ctx) => {
    const trimmed = raw.trim();
    if (trimmed === "") {
      ctx.addIssue({ code: "custom", message: "Nomor telepon wajib diisi" });
      return z.NEVER;
    }
    const stripped = trimmed.replace(/[\s-]+/g, "");
    const normalized = stripped.startsWith("+62")
      ? `62${stripped.slice(3)}`
      : stripped.startsWith("0")
        ? `62${stripped.slice(1)}`
        : stripped;

    if (/[^0-9]/.test(normalized)) {
      ctx.addIssue({ code: "custom", message: "Nomor telepon hanya boleh berisi angka" });
      return z.NEVER;
    }
    if (!/^62\d{8,13}$/.test(normalized)) {
      ctx.addIssue({
        code: "custom",
        message: "Nomor telepon harus berawalan 62 atau 0 dengan panjang 10–15 digit",
      });
      return z.NEVER;
    }
    return normalized;
  });

const joinedAtSchema = z
  .string({ error: "Tanggal bergabung harus berformat YYYY-MM-DD" })
  .refine(isValidYmd, "Tanggal bergabung harus berformat YYYY-MM-DD yang valid")
  .refine(
    (value) => value <= todayWibDateString(),
    "Tanggal bergabung tidak boleh melebihi hari ini",
  );

const createCustomerSchema = z.object({
  name: z
    .string({ error: "Nama wajib diisi" })
    .trim()
    .min(1, "Nama wajib diisi")
    .max(100, "Nama maksimal 100 karakter"),
  phone: phoneSchema,
  segment: z.enum(SEGMENTS, { error: "Segmen tidak valid" }),
  remainingSessions: z
    .number({ error: "Sisa sesi harus berupa angka bulat" })
    .int("Sisa sesi harus berupa angka bulat")
    .min(0, "Sisa sesi minimal 0")
    .max(500, "Sisa sesi maksimal 500")
    .default(0),
  joinedAt: joinedAtSchema.optional(),
});

const updateCustomerSchema = z.object({
  name: z
    .string({ error: "Nama wajib diisi" })
    .trim()
    .min(1, "Nama wajib diisi")
    .max(100, "Nama maksimal 100 karakter")
    .optional(),
  phone: phoneSchema.optional(),
  segment: z.enum(SEGMENTS, { error: "Segmen tidak valid" }).optional(),
  remainingSessions: z
    .number({ error: "Sisa sesi harus berupa angka bulat" })
    .int("Sisa sesi harus berupa angka bulat")
    .min(0, "Sisa sesi minimal 0")
    .max(500, "Sisa sesi maksimal 500")
    .optional(),
  joinedAt: joinedAtSchema.optional(),
});

const listCustomersQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  segment: z.enum(SEGMENTS).optional(),
  priority: z.enum(["HIGH", "MEDIUM", "LOW", "NONE"]).optional(),
  needsFollowUp: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === "true")),
  sortBy: z.enum(["priority", "name", "createdAt"]).default("priority"),
  sortOrder: z.enum(["asc", "desc"]).optional(),
});

export function createCustomersRouter(prisma: PrismaClient): Router {
  const router = Router();

  router.get("/", async (req, res, next) => {
    try {
      const filters = parse(listCustomersQuerySchema, req.query);
      const pagination = parsePagination(req.query);
      const result = await listCustomers(prisma, { ...filters, ...pagination });
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post("/", async (req, res, next) => {
    try {
      const body = parse(createCustomerSchema, req.body);
      const customer = await createCustomer(prisma, {
        ...body,
        joinedAt: body.joinedAt ?? todayWibDateString(),
      });
      res.status(201).json({ customer });
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id", async (req, res, next) => {
    try {
      const id = parseId(req.params.id);
      const detail = await getCustomerById(prisma, id);
      res.status(200).json(detail);
    } catch (err) {
      next(err);
    }
  });

  router.patch("/:id", async (req, res, next) => {
    try {
      const id = parseId(req.params.id);
      const body = parse(updateCustomerSchema, req.body);
      const customer = await updateCustomer(prisma, id, body);
      res.status(200).json({ customer });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/:id", async (req, res, next) => {
    try {
      const id = parseId(req.params.id);
      await deleteCustomer(prisma, id);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
