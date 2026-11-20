import type { Request, Response } from "express";
import { AppError } from "../../common/AppError.js";
import * as service from "./coupon.service.js";
function getUserId(req: Request) { const id = req.auth?.userId; if (!id) throw AppError.unauthorized(); return id; }
function page(value: unknown, fallback: number) { const n = Number(value ?? fallback); return Number.isInteger(n) && n > 0 ? Math.min(n, 100) : fallback; }
export async function validateCouponController(req: Request, res: Response) {
  const result = await service.validateCoupon(getUserId(req), req.body.code, req.body.subtotal);
  res.status(200).json({ success: true, message: "Coupon is valid", data: result });
}
export async function createCouponController(req: Request, res: Response) {
  const coupon = await service.createCoupon(req.body);
  res.status(201).json({ success: true, message: "Coupon created", data: { coupon } });
}
export async function listCouponsController(req: Request, res: Response) {
  const result = await service.listCoupons(page(req.query.page, 1), page(req.query.limit, 20));
  res.status(200).json({ success: true, data: result });
}
export async function updateCouponController(req: Request, res: Response) {
  const coupon = await service.updateCoupon(req.params.couponId as string, req.body);
  res.status(200).json({ success: true, data: { coupon } });
}
export async function deleteCouponController(req: Request, res: Response) {
  await service.deleteCoupon(req.params.couponId as string);
  res.status(200).json({ success: true, message: "Coupon deleted" });
}
