import { Router } from "express";
import { z } from "zod";
import type { PrismaClient } from "../../../generated/prisma/client.js";
import { parsePagination } from "../../lib/pagination.js";
import { parse, parseId } from "../../lib/validate.js";
import { getAdmin } from "../../middleware/require-auth.js";
import {
  createReminder,
  deleteReminder,
  getReminderDetail,
  listReminders,
  transitionReminderStatus,
  updateReminder,
} from "./reminders.service.js";

const REMINDER_TYPES = ["REMINDER", "FOLLOW_UP"] as const;
const REMINDER_STATUSES = ["SCHEDULED", "SENT", "RESPONDED", "NO_RESPONSE"] as const;

const isoDateQuerySchema = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), "Format tanggal ISO tidak valid")
  .transform((value) => new Date(value));

const listRemindersQuerySchema = z.object({
  status: z.enum(REMINDER_STATUSES).optional(),
  type: z.enum(REMINDER_TYPES).optional(),
  scheduleId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  from: isoDateQuerySchema.optional(),
  to: isoDateQuerySchema.optional(),
});

const createReminderSchema = z.object({
  customerId: z.string({ error: "Customer wajib dipilih" }).uuid("customerId tidak valid"),
  scheduleId: z.string({ error: "Jadwal wajib dipilih" }).uuid("scheduleId tidak valid"),
  type: z.enum(REMINDER_TYPES, { error: "Tipe reminder tidak valid" }).default("REMINDER"),
});

const updateReminderSchema = z.object({
  type: z.enum(REMINDER_TYPES, { error: "Tipe reminder tidak valid" }).optional(),
  scheduleId: z.string().uuid("scheduleId tidak valid").optional(),
});

const statusTransitionSchema = z.object({
  to: z.enum(REMINDER_STATUSES, { error: "Status tujuan tidak valid" }),
});

export function createRemindersRouter(prisma: PrismaClient): Router {
  const router = Router();

  router.get("/", async (req, res, next) => {
    try {
      const filters = parse(listRemindersQuerySchema, req.query);
      const pagination = parsePagination(req.query);
      const result = await listReminders(prisma, { ...filters, ...pagination });
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post("/", async (req, res, next) => {
    try {
      const body = parse(createReminderSchema, req.body);
      const admin = getAdmin(res);
      const reminder = await createReminder(prisma, body, admin.id);
      res.status(201).json({ reminder });
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id", async (req, res, next) => {
    try {
      const id = parseId(req.params.id);
      const detail = await getReminderDetail(prisma, id);
      res.status(200).json(detail);
    } catch (err) {
      next(err);
    }
  });

  router.patch("/:id", async (req, res, next) => {
    try {
      const id = parseId(req.params.id);
      const body = parse(updateReminderSchema, req.body);
      const reminder = await updateReminder(prisma, id, body);
      res.status(200).json({ reminder });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/:id", async (req, res, next) => {
    try {
      const id = parseId(req.params.id);
      await deleteReminder(prisma, id);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  router.post("/:id/status", async (req, res, next) => {
    try {
      const id = parseId(req.params.id);
      const body = parse(statusTransitionSchema, req.body);
      const admin = getAdmin(res);
      const result = await transitionReminderStatus(prisma, id, body.to, admin.id);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
