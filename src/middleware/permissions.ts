import type { RequestHandler } from "express";
import { AppError } from "../common/AppError.js";
import type { UserRole } from "../modules/users/user.model.js";

export const ROLE_PERMISSIONS: Record<UserRole, readonly string[]> = {
  customer: ["profile.read", "profile.update", "orders.create", "orders.read_own", "cart.manage", "wishlist.manage"],
  support: ["orders.read", "orders.update", "payment_issues.read", "audit.read", "chat.manage", "reviews.moderate"],
  inventory_manager: ["products.read", "products.manage", "inventory.read", "inventory.adjust", "categories.read", "categories.manage"],
  admin: ["*"],
};

export function requirePermission(permission: string): RequestHandler {
  return (req, _res, next) => {
    const role = req.auth?.role;
    if (!role) return next(AppError.unauthorized());
    const permissions = ROLE_PERMISSIONS[role] ?? [];
    if (!permissions.includes("*") && !permissions.includes(permission)) return next(AppError.forbidden("Missing required permission", "INSUFFICIENT_PERMISSIONS"));
    next();
  };
}
