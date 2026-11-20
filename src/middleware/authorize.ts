import type { RequestHandler } from "express";
import { AppError } from "../common/AppError.js";
import { type UserRole } from "../modules/users/user.model.js";

/** authenticate already checks active status and compares JWT role/tokenVersion to MongoDB. */
export function authorize(...allowedRoles: UserRole[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth) return next(AppError.unauthorized("Please log in to continue", "UNAUTHORIZED"));
    if (!allowedRoles.includes(req.auth.role)) return next(AppError.forbidden("You do not have permission to access this resource", "INSUFFICIENT_PERMISSIONS"));
    next();
  };
}
