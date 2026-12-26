import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import express, { type ErrorRequestHandler } from "express";
import { env } from "../config/env.js";
import { authRateLimiter, logoutRateLimiter } from "./rateLimiter.js";

test("failed shared authentication attempts do not block logout", async () => {
  // Synthetic endpoints, same middleware instances as the app; no DB/provider.
  const previous = env.NODE_ENV;
  env.NODE_ENV = "development";
  const app = express();
  app.post("/refresh", authRateLimiter, (_req, res) => { res.sendStatus(401); });
  app.post("/logout", logoutRateLimiter, (_req, res) => { res.sendStatus(200); });
  const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
    res.status(error.statusCode ?? 500).json({ code: error.code });
  };
  app.use(errorHandler);
  const server = app.listen(0, "127.0.0.1");
  try {
    if (!server.listening) await once(server, "listening");
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const request = (path: string) => fetch(`${base}${path}`, { method: "POST" });
    for (let i = 0; i < 10; i++) assert.equal((await request("/refresh")).status, 401);
    const blocked = await request("/refresh");
    assert.equal(blocked.status, 429);
    assert.equal((await blocked.json() as { code?: unknown }).code, "AUTH_RATE_LIMITED");
    assert.equal((await request("/logout")).status, 200);
  } finally {
    env.NODE_ENV = previous;
    await new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); });
  }
});
