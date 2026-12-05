import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";

interface ErrorBody {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
    stack?: unknown;
  };
}

describe("app scaffold", () => {
  it("returns ok on GET /api/health without x-powered-by header", async () => {
    const app = createApp();
    const res = await request(app).get("/api/health");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  it("returns 404 NOT_FOUND for unknown path", async () => {
    const app = createApp();
    const res = await request(app).get("/api/unknown-route");

    expect(res.status).toBe(404);
    const body = res.body as ErrorBody;
    expect(body.error.code).toBe("NOT_FOUND");
  });

  it("returns 400 BAD_JSON for malformed JSON body", async () => {
    const app = createApp({
      configureRoutes: (router) => {
        router.post("/api/echo", (req, res) => {
          res.json(req.body);
        });
      },
    });

    const res = await request(app)
      .post("/api/echo")
      .set("Content-Type", "application/json")
      .send("{invalid");

    expect(res.status).toBe(400);
    const body = res.body as ErrorBody;
    expect(body.error.code).toBe("BAD_JSON");
  });

  it("returns 413 PAYLOAD_TOO_LARGE when JSON body exceeds 100kb", async () => {
    const app = createApp({
      configureRoutes: (router) => {
        router.post("/api/echo", (req, res) => {
          res.json(req.body);
        });
      },
    });

    const largeText = "a".repeat(120 * 1024);
    const res = await request(app)
      .post("/api/echo")
      .set("Content-Type", "application/json")
      .send(JSON.stringify({ data: largeText }));

    expect(res.status).toBe(413);
    const body = res.body as ErrorBody;
    expect(body.error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("forwards structured status+code errors and hides stack on unexpected errors", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const app = createApp({
      configureRoutes: (router) => {
        router.get("/api/conflict", () => {
          const err = Object.assign(new Error("Konflik test"), {
            status: 409,
            code: "X",
            details: { reason: "dup" },
          });
          throw err;
        });
        router.get("/api/boom", () => {
          throw new Error("Sensitive DB detail");
        });
      },
    });

    const conflictRes = await request(app).get("/api/conflict");
    expect(conflictRes.status).toBe(409);
    expect(conflictRes.body).toEqual({
      error: {
        code: "X",
        message: "Konflik test",
        details: { reason: "dup" },
      },
    });

    const boomRes = await request(app).get("/api/boom");
    expect(boomRes.status).toBe(500);
    const boomBody = boomRes.body as ErrorBody;
    expect(boomBody.error.code).toBe("INTERNAL");
    expect(boomBody.error.message).not.toContain("Sensitive DB detail");
    expect(boomBody.error.stack).toBeUndefined();
    expect(JSON.stringify(boomBody)).not.toContain("Sensitive DB detail");

    consoleSpy.mockRestore();
  });
});
