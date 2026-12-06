import { Router } from "express";
import { z } from "zod";
import type { PrismaClient } from "../../../generated/prisma/client.js";
import { parse, parseId } from "../../lib/validate.js";
import { getAdmin } from "../../middleware/require-auth.js";
import {
  addParticipant,
  removeParticipant,
  updateBookingAttendance,
} from "./bookings.service.js";

const addParticipantSchema = z.object({
  customerId: z.string({ error: "customerId wajib diisi" }).uuid("customerId harus berupa UUID valid"),
});

const updateAttendanceSchema = z.object({
  attendance: z.enum(["BOOKED", "ATTENDED", "NO_SHOW", "CANCELLED"], {
    error: "Status kehadiran tidak valid",
  }),
});

export function createBookingsRouter(prisma: PrismaClient): Router {
  const router = Router();

  router.post("/schedules/:id/participants", async (req, res, next) => {
    try {
      const scheduleId = parseId(req.params.id);
      const body = parse(addParticipantSchema, req.body);
      const admin = getAdmin(res);
      const result = await addParticipant(prisma, scheduleId, body.customerId, admin.id);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.delete("/schedules/:id/participants/:customerId", async (req, res, next) => {
    try {
      const scheduleId = parseId(req.params.id);
      const customerId = parseId(req.params.customerId);
      await removeParticipant(prisma, scheduleId, customerId);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  router.patch("/bookings/:id", async (req, res, next) => {
    try {
      const bookingId = parseId(req.params.id);
      const body = parse(updateAttendanceSchema, req.body);
      const booking = await updateBookingAttendance(prisma, bookingId, body.attendance);
      res.status(200).json({ booking });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
