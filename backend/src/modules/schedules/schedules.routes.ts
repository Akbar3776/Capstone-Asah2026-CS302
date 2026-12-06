import { Router } from "express";
import { z } from "zod";
import type { PrismaClient } from "../../../generated/prisma/client.js";
import { parsePagination } from "../../lib/pagination.js";
import { isValidTimeHm, isValidYmd } from "../../lib/time.js";
import { parse, parseId } from "../../lib/validate.js";
import {
  createSchedule,
  deleteSchedule,
  getScheduleById,
  listSchedules,
  updateSchedule,
} from "./schedules.service.js";

const SESSION_TYPES = ["GROUP_CLASS", "PRIVATE"] as const;

const dateSchema = z
  .string({ error: "Tanggal wajib diisi" })
  .refine(isValidYmd, "Tanggal harus berformat YYYY-MM-DD yang valid");

const timeSchema = z
  .string({ error: "Jam wajib diisi" })
  .trim()
  .min(1, "Jam wajib diisi")
  .refine(isValidTimeHm, "Jam harus berformat HH:MM (00:00–23:59)");

const optionalShortText = z
  .union([z.string().trim().max(100, "Maksimal 100 karakter"), z.null()])
  .optional()
  .transform((value) => (value === "" ? null : value));

const createScheduleSchema = z.object({
  className: z
    .string({ error: "Nama kelas wajib diisi" })
    .trim()
    .min(1, "Nama kelas wajib diisi")
    .max(100, "Nama kelas maksimal 100 karakter"),
  sessionType: z.enum(SESSION_TYPES, { error: "Tipe sesi tidak valid" }),
  date: dateSchema,
  time: timeSchema,
  durationMinutes: z
    .number({ error: "Durasi harus berupa angka bulat" })
    .int("Durasi harus berupa angka bulat")
    .min(15, "Durasi minimal 15 menit")
    .max(240, "Durasi maksimal 240 menit")
    .default(60),
  coachName: optionalShortText,
  location: optionalShortText,
  capacity: z
    .union([
      z
        .number({ error: "Kapasitas harus berupa angka bulat" })
        .int("Kapasitas harus berupa angka bulat")
        .min(1, "Kapasitas minimal 1")
        .max(100, "Kapasitas maksimal 100"),
      z.null(),
    ])
    .optional(),
});

const updateScheduleSchema = z.object({
  className: z
    .string({ error: "Nama kelas wajib diisi" })
    .trim()
    .min(1, "Nama kelas wajib diisi")
    .max(100, "Nama kelas maksimal 100 karakter")
    .optional(),
  sessionType: z.enum(SESSION_TYPES, { error: "Tipe sesi tidak valid" }).optional(),
  date: dateSchema.optional(),
  time: timeSchema.optional(),
  durationMinutes: z
    .number({ error: "Durasi harus berupa angka bulat" })
    .int("Durasi harus berupa angka bulat")
    .min(15, "Durasi minimal 15 menit")
    .max(240, "Durasi maksimal 240 menit")
    .optional(),
  coachName: optionalShortText,
  location: optionalShortText,
  capacity: z
    .union([
      z
        .number({ error: "Kapasitas harus berupa angka bulat" })
        .int("Kapasitas harus berupa angka bulat")
        .min(1, "Kapasitas minimal 1")
        .max(100, "Kapasitas maksimal 100"),
      z.null(),
    ])
    .optional(),
});

const isoDateQuerySchema = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), "Format tanggal ISO tidak valid")
  .transform((value) => new Date(value));

const listSchedulesQuerySchema = z.object({
  from: isoDateQuerySchema.optional(),
  to: isoDateQuerySchema.optional(),
});

export function createSchedulesRouter(prisma: PrismaClient): Router {
  const router = Router();

  router.get("/", async (req, res, next) => {
    try {
      const filters = parse(listSchedulesQuerySchema, req.query);
      const pagination = parsePagination(req.query);
      const result = await listSchedules(prisma, { ...filters, ...pagination });
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post("/", async (req, res, next) => {
    try {
      const body = parse(createScheduleSchema, req.body);
      const schedule = await createSchedule(prisma, body);
      res.status(201).json({ schedule });
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id", async (req, res, next) => {
    try {
      const id = parseId(req.params.id);
      const detail = await getScheduleById(prisma, id);
      res.status(200).json(detail);
    } catch (err) {
      next(err);
    }
  });

  router.patch("/:id", async (req, res, next) => {
    try {
      const id = parseId(req.params.id);
      const body = parse(updateScheduleSchema, req.body);
      const schedule = await updateSchedule(prisma, id, body);
      res.status(200).json({ schedule });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/:id", async (req, res, next) => {
    try {
      const id = parseId(req.params.id);
      await deleteSchedule(prisma, id);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
