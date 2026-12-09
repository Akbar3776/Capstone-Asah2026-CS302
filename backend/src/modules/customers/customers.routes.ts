import { Router } from "express";
import { z } from "zod";
import type { PrismaClient } from "../../../generated/prisma/client.js";
import { parsePagination } from "../../lib/pagination.js";
import { parse, parseId } from "../../lib/validate.js";
import {
  SEGMENTS,
  createCustomer,
  createCustomerSchema,
  deleteCustomer,
  getCustomerById,
  importCustomersCsv,
  listCustomers,
  todayWibDateString,
  updateCustomer,
  updateCustomerSchema,
} from "./customers.service.js";

const importCustomersBodySchema = z.object({
  csv: z.string({ error: "Isi CSV wajib diisi" }),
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

  router.post("/import", async (req, res, next) => {
    try {
      const body = parse(importCustomersBodySchema, req.body);
      const result = await importCustomersCsv(prisma, body.csv);
      res.status(201).json(result);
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
