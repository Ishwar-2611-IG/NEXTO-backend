import assert from "node:assert/strict";
import { describe, it } from "node:test";
import jwt from "jsonwebtoken";

import { env } from "../config/env.js";
import { User } from "../modules/users/user.model.js";
import { authenticate } from "./authenticate.js";

describe("authenticate middleware", () => {
  it("rejects inactive accounts even with a valid token", async () => {
    const originalFindById = User.findById;

    User.findById = (() => ({
      select: () => ({
        exec: async () => ({
          id: "507f1f77bcf86cd799439011",
          role: "customer",
          isActive: false,
          tokenVersion: 0,
        }),
      }),
    })) as unknown as typeof User.findById;

    try {
      const token = jwt.sign(
        {
          sub: "507f1f77bcf86cd799439011",
          role: "customer",
          tokenVersion: 0,
        },
        env.JWT_ACCESS_SECRET,
        { algorithm: "HS256", expiresIn: "1h" },
      );

      const req = {
        get: () => `Bearer ${token}`,
      } as any;

      let nextError: unknown;

      await new Promise<void>((resolve) => {
        authenticate(req, {} as any, (error) => {
          nextError = error;
          resolve();
        });
      });

      assert.ok(nextError, "middleware should reject inactive users");
      assert.equal((nextError as { statusCode?: number }).statusCode, 401);
    } finally {
      User.findById = originalFindById;
    }
  });

  it("rejects a token whose role no longer matches the account", async () => {
    const originalFindById = User.findById;

    User.findById = (() => ({
      select: () => ({
        exec: async () => ({
          id: "507f1f77bcf86cd799439011",
          role: "customer",
          isActive: true,
          tokenVersion: 0,
        }),
      }),
    })) as unknown as typeof User.findById;

    try {
      const token = jwt.sign(
        {
          sub: "507f1f77bcf86cd799439011",
          role: "admin",
          tokenVersion: 0,
        },
        env.JWT_ACCESS_SECRET,
        { algorithm: "HS256", expiresIn: "1h" },
      );

      const req = {
        get: () => `Bearer ${token}`,
      } as any;

      let nextError: unknown;

      await new Promise<void>((resolve) => {
        authenticate(req, {} as any, (error) => {
          nextError = error;
          resolve();
        });
      });

      assert.ok(nextError, "middleware should reject a stale role claim");
      assert.equal((nextError as { statusCode?: number }).statusCode, 401);
    } finally {
      User.findById = originalFindById;
    }
  });
});
