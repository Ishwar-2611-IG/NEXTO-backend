
import type { RequestHandler } from "express";
import jwt from "jsonwebtoken";

import { AppError } from "../common/AppError.js";
import { env } from "../config/env.js";
import { User, USER_ROLES, type UserRole } from "../modules/users/user.model.js";

// Makes the authenticated user's identity available to controllers.
declare global {
  namespace Express {
    interface Request {
      auth?: {
        userId: string;
        role: UserRole;
      };
    }
  }
}

export const authenticate: RequestHandler = async (req, _res, next) => {
  const authorization = req.get("authorization");
  const match = authorization?.match(/^Bearer\s+(\S+)$/i);

  if (!match) {
    return next(
      AppError.unauthorized(
        "Access token is required",
        "TOKEN_REQUIRED",
      ),
    );
  }

  const token = match[1];

  if (!token) {
    return next(
      AppError.unauthorized(
        "Invalid authorization header",
        "INVALID_TOKEN",
      ),
    );
  }

  try {
    const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      algorithms: ["HS256"],
    });

    if (
      typeof payload === "string" ||
      typeof payload.sub !== "string" ||
      typeof payload.role !== "string" ||
      typeof payload.tokenVersion !== "number" ||
      !USER_ROLES.includes(payload.role as UserRole)
    ) {
      return next(
        AppError.unauthorized(
          "Invalid access token",
          "INVALID_TOKEN",
        ),
      );
    }

    const user = await User.findById(payload.sub)
      .select("role isActive tokenVersion mustChangePassword")
      .exec();

    if (!user || !user.isActive) {
      return next(
        AppError.unauthorized(
          "User account is unavailable",
          "ACCOUNT_UNAVAILABLE",
        ),
      );
    }

    if (
      typeof user.role !== "string" ||
      !(USER_ROLES as readonly string[]).includes(user.role) ||
      user.role !== payload.role ||
      user.tokenVersion !== payload.tokenVersion
    ) {
      return next(
        AppError.unauthorized(
          "Access token is no longer valid",
          "TOKEN_REVOKED",
        ),
      );
    }

    const passwordChangeAllowed = req.originalUrl.split("?", 1)[0]?.endsWith("/auth/change-password") || req.originalUrl.split("?", 1)[0]?.endsWith("/auth/me");
    if (user.mustChangePassword && !passwordChangeAllowed) {
      return next(new AppError(403, "Change your password before continuing", "PASSWORD_CHANGE_REQUIRED"));
    }

    req.auth = {
      userId: payload.sub,
      role: payload.role as UserRole,
    };

    return next();
  } catch (error: unknown) {
    if (error instanceof jwt.TokenExpiredError) {
      return next(
        AppError.unauthorized(
          "Access token has expired",
          "TOKEN_EXPIRED",
        ),
      );
    }

    if (error instanceof jwt.JsonWebTokenError) {
      return next(
        AppError.unauthorized(
          "Invalid access token",
          "INVALID_TOKEN",
        ),
      );
    }

    return next(error);
  }
};
