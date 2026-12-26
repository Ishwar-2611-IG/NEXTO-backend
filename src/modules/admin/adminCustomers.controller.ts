import type { Request } from "express";
import { asyncHandler } from "../../common/asyncHandler.js";
import { AppError } from "../../common/AppError.js";
import { listSchema, statusSchema, roleSchema, customerNoteSchema, inviteSchema, staffListSchema } from "./adminCustomers.validation.js";
import { listAdminCustomers, listAdminCustomerNotes, createAdminCustomerNote, updateAdminCustomerStatus, updateAdminCustomerRole, createStaffInvite, listAdminStaff } from "./adminCustomers.service.js";

function auditContext(req: Request) {
  const actorId = req.auth?.userId;
  if (!actorId) throw AppError.unauthorized();
  return { actorId, requestId: req.get("x-request-id") ?? "", ipAddress: req.ip ?? "" };
}

function customerId(req: Request) {
  const id = req.params.id;
  if (typeof id !== "string" || !/^[a-f\d]{24}$/i.test(id)) {
    throw AppError.badRequest("Invalid customer ID", "INVALID_CUSTOMER_ID");
  }
  return id;
}

export const listAdminCustomersController = asyncHandler(async (req, res) => {
  const parsed = listSchema.safeParse(req.query);
  if (!parsed.success) throw AppError.badRequest("Invalid customer filters", "VALIDATION_ERROR", parsed.error.flatten().fieldErrors);
  const data = await listAdminCustomers(parsed.data);
  res.status(200).json({ success: true, data });
});

export const listAdminCustomerNotesController = asyncHandler(async (req, res) => {
  const id = customerId(req);
  const data = await listAdminCustomerNotes(id);
  res.status(200).json({ success: true, data });
});

export const createAdminCustomerNoteController = asyncHandler(async (req, res) => {
  const parsed = customerNoteSchema.safeParse(req.body);
  if (!parsed.success) throw AppError.badRequest("Invalid customer note", "VALIDATION_ERROR", parsed.error.flatten().fieldErrors);
  const id = customerId(req);
  const data = await createAdminCustomerNote(id, parsed.data, auditContext(req));
  res.status(201).json({ success: true, data });
});

export const updateAdminCustomerStatusController = asyncHandler(async (req, res) => {
  const parsed = statusSchema.safeParse(req.body);
  if (!parsed.success) throw AppError.badRequest("Invalid account status", "VALIDATION_ERROR", parsed.error.flatten().fieldErrors);
  const id = customerId(req);
  const data = await updateAdminCustomerStatus(id, parsed.data, auditContext(req));
  res.status(200).json({ success: true, data });
});

export const updateAdminCustomerRoleController = asyncHandler(async (req, res) => {
  const parsed = roleSchema.safeParse(req.body);
  if (!parsed.success) throw AppError.badRequest("Invalid account role", "VALIDATION_ERROR", parsed.error.flatten().fieldErrors);
  const id = customerId(req);
  const data = await updateAdminCustomerRole(id, parsed.data, auditContext(req));
  res.status(200).json({ success: true, data });
});

export const createStaffInviteController = asyncHandler(async (req, res) => {
  const parsed = inviteSchema.safeParse(req.body);
  if (!parsed.success) throw AppError.badRequest("Invalid staff invitation", "VALIDATION_ERROR", parsed.error.flatten().fieldErrors);
  const data = await createStaffInvite(parsed.data, auditContext(req));
  res.status(201).json({ success: true, data });
});

export const listAdminStaffController = asyncHandler(async (req, res) => {
  const parsed = staffListSchema.safeParse(req.query);
  if (!parsed.success) throw AppError.badRequest("Invalid staff filters", "VALIDATION_ERROR");
  const data = await listAdminStaff(parsed.data);
  res.status(200).json({ success: true, data });
});
