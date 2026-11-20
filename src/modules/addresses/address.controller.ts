import type { Request, Response } from "express";
import { AppError } from "../../common/AppError.js";
import * as service from "./address.service.js";
function getUserId(req: Request) { const id = req.auth?.userId; if (!id) throw AppError.unauthorized(); return id; }
export async function listAddressesController(req: Request, res: Response) {
  const addresses = await service.listAddresses(getUserId(req));
  res.status(200).json({ success: true, data: { addresses } });
}
export async function createAddressController(req: Request, res: Response) {
  const address = await service.createAddress(getUserId(req), req.body);
  res.status(201).json({ success: true, message: "Address saved", data: { address } });
}
export async function updateAddressController(req: Request, res: Response) {
  const address = await service.updateAddress(getUserId(req), req.params.addressId as string, req.body);
  res.status(200).json({ success: true, data: { address } });
}
export async function deleteAddressController(req: Request, res: Response) {
  await service.deleteAddress(getUserId(req), req.params.addressId as string);
  res.status(200).json({ success: true, message: "Address deleted" });
}
export async function setDefaultAddressController(req: Request, res: Response) {
  const address = await service.setDefaultAddress(getUserId(req), req.params.addressId as string);
  res.status(200).json({ success: true, message: "Default address updated", data: { address } });
}
