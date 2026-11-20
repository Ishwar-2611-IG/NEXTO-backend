import type { Request, Response } from "express";
import { createHash, randomBytes } from "node:crypto";
import { Types } from "mongoose";
import { z } from "zod";
import { asyncHandler } from "../../common/asyncHandler.js";
import { AppError } from "../../common/AppError.js";
import { User, USER_ROLES, type UserRole } from "../users/user.model.js";
import { RefreshSession } from "../users/refreshSession.model.js";
import { AuditLog } from "../audit/auditLog.model.js";
import { StaffInvite } from "./staffInvite.model.js";
import { env } from "../../config/env.js";
import { sendTransactionalEmail } from "../../common/email.js";

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(100).optional(),
  role: z.enum(USER_ROLES).optional(),
  status: z.enum(["active", "blocked"]).optional(),
}).strict();

const statusSchema = z.strictObject({ isActive: z.boolean() });
const roleSchema = z.strictObject({ role: z.enum(USER_ROLES) });

function actor(req: Request) {
  if (!req.auth?.userId) throw AppError.unauthorized();
  return req.auth.userId;
}

async function audit(req: Request, action: string, entityId: string, metadata: Record<string, unknown>) {
  await AuditLog.create({
    actorUserId: actor(req),
    action,
    entityType: "user",
    entityId,
    requestId: req.get("x-request-id") ?? "",
    ipAddress: req.ip ?? "",
    metadata,
  });
}

export const listAdminCustomersController = asyncHandler(async (req: Request, res: Response) => {
  const parsed = listSchema.safeParse(req.query);
  if (!parsed.success) throw AppError.badRequest("Invalid customer filters", "VALIDATION_ERROR", parsed.error.flatten().fieldErrors);
  const { page, limit, search, role, status } = parsed.data;
  const filter: Record<string, unknown> = {};
  if (role) filter.role = role;
  if (status) filter.isActive = status === "active";
  if (search) filter.$or = [
    { name: { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } },
    { email: { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } },
  ];
  const [items, total] = await Promise.all([
    User.find(filter).select("_id name email role isActive emailVerified createdAt").sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean().exec(),
    User.countDocuments(filter),
  ]);
  res.status(200).json({ success: true, data: { items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } } });
});

const customerNoteSchema = z.strictObject({
  text: z.string().trim().min(3).max(2000),
});

export const listAdminCustomerNotesController = asyncHandler(async (req: Request, res: Response) => {
  const id = req.params.id;
  if (typeof id !== "string" || !/^[a-f\d]{24}$/i.test(id)) throw AppError.badRequest("Invalid customer ID", "INVALID_CUSTOMER_ID");
  const customer = await User.findById(id).select("adminNotes").populate("adminNotes.actorUserId", "name email").lean().exec();
  if (!customer) throw AppError.notFound("Customer not found", "USER_NOT_FOUND");
  res.status(200).json({ success: true, data: { notes: customer.adminNotes ?? [] } });
});

export const createAdminCustomerNoteController = asyncHandler(async (req: Request, res: Response) => {
  const parsed = customerNoteSchema.safeParse(req.body);
  if (!parsed.success) throw AppError.badRequest("Invalid customer note", "VALIDATION_ERROR", parsed.error.flatten().fieldErrors);
  const id = req.params.id;
  if (typeof id !== "string" || !/^[a-f\d]{24}$/i.test(id)) throw AppError.badRequest("Invalid customer ID", "INVALID_CUSTOMER_ID");
  const note = {
    text: parsed.data.text,
    actorUserId: new Types.ObjectId(actor(req)),
    createdAt: new Date(),
  };
  const result = await User.updateOne(
    { _id: id },
    { $push: { adminNotes: { $each: [note], $slice: -500 } } },
  ).exec();
  if (result.matchedCount !== 1) throw AppError.notFound("Customer not found", "USER_NOT_FOUND");
  await audit(req, "customer.note_added", id, { noteLength: note.text.length });
  res.status(201).json({ success: true, data: { note } });
});

export const updateAdminCustomerStatusController = asyncHandler(async (req: Request, res: Response) => {
  const parsed = statusSchema.safeParse(req.body);
  if (!parsed.success) throw AppError.badRequest("Invalid account status", "VALIDATION_ERROR", parsed.error.flatten().fieldErrors);
  const id = req.params.id;
  const user = await User.findById(id).exec();
  if (!user) throw AppError.notFound("User not found", "USER_NOT_FOUND");
  if (user._id.toString() === actor(req)) throw AppError.badRequest("You cannot change your own account status", "SELF_MODIFICATION_FORBIDDEN");
  if (!parsed.data.isActive && user.role === "admin") {
    const activeAdmins = await User.countDocuments({ role: "admin", isActive: true });
    if (activeAdmins <= 1) throw AppError.conflict("The last active admin cannot be blocked", "LAST_ADMIN_PROTECTED");
  }
  user.isActive = parsed.data.isActive;
  user.tokenVersion += 1;
  await user.save();
  await RefreshSession.updateMany({ userId: user._id, revokedAt: { $exists: false } }, { $set: { revokedAt: new Date() } }).exec();
  await audit(req, parsed.data.isActive ? "customer.unblocked" : "customer.blocked", user._id.toString(), { isActive: user.isActive });
  res.status(200).json({ success: true, data: { id: user._id.toString(), isActive: user.isActive } });
});

export const updateAdminCustomerRoleController = asyncHandler(async (req: Request, res: Response) => {
  const parsed = roleSchema.safeParse(req.body);
  if (!parsed.success) throw AppError.badRequest("Invalid account role", "VALIDATION_ERROR", parsed.error.flatten().fieldErrors);
  const id = req.params.id;
  const user = await User.findById(id).exec();
  if (!user) throw AppError.notFound("User not found", "USER_NOT_FOUND");
  if (user._id.toString() === actor(req)) throw AppError.badRequest("You cannot change your own role", "SELF_ROLE_CHANGE_FORBIDDEN");
  const previousRole: UserRole = user.role;
  if (previousRole === "admin" && parsed.data.role !== "admin") {
    const admins = await User.countDocuments({ role: "admin", isActive: true });
    if (admins <= 1) throw AppError.conflict("The last admin cannot be demoted", "LAST_ADMIN_PROTECTED");
  }
  user.role = parsed.data.role;
  user.tokenVersion += 1;
  await user.save();
  await RefreshSession.updateMany({ userId: user._id, revokedAt: { $exists: false } }, { $set: { revokedAt: new Date() } }).exec();
  await audit(req, "user.role_changed", user._id.toString(), { previousRole, role: user.role });
  res.status(200).json({ success: true, data: { id: user._id.toString(), role: user.role } });
});

const inviteSchema = z.strictObject({ email: z.string().trim().toLowerCase().pipe(z.email().max(254)), role: z.enum(["support", "inventory_manager"]) });
export const createStaffInviteController = asyncHandler(async (req: Request, res: Response) => {
  const parsed = inviteSchema.safeParse(req.body);
  if (!parsed.success) throw AppError.badRequest("Invalid staff invitation", "VALIDATION_ERROR", parsed.error.flatten().fieldErrors);
  const { email, role } = parsed.data;
  if (await User.exists({ email })) throw AppError.conflict("An account already exists for this email", "EMAIL_TAKEN");
  const rawToken = randomBytes(32).toString("base64url");
  const invite = await StaffInvite.create({ email, role, tokenHash: createHash("sha256").update(rawToken).digest("hex"), createdBy: actor(req), expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) });
  const acceptUrl = `${env.FRONTEND_BASE_URL ?? env.CLIENT_ORIGINS[0]}/accept-invite?token=${encodeURIComponent(rawToken)}`;
  try { await sendTransactionalEmail(email, "You are invited to NEXTO staff", `<p>You have been invited to join the NEXTO store team as ${role === "support" ? "Support" : "Inventory Manager"}.</p><p><a href="${acceptUrl}">Accept invitation</a></p><p>This invitation expires in 72 hours.</p>`); }
  catch (error) { await StaffInvite.deleteOne({ _id: invite._id }).exec(); throw error; }
  await audit(req, "staff.invited", invite._id.toString(), { email, role });
  res.status(201).json({ success: true, data: { id: invite._id.toString(), email, role, expiresAt: invite.expiresAt } });
});

export const listAdminStaffController = asyncHandler(async (req: Request, res: Response) => {
  const parsed = z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(20) }).strict().safeParse(req.query);
  if (!parsed.success) throw AppError.badRequest("Invalid staff filters", "VALIDATION_ERROR");
  const { page, limit } = parsed.data;
  const filter = { role: { $in: ["admin", "support", "inventory_manager"] } };
  const [items, total] = await Promise.all([User.find(filter as any).select("_id name email role isActive createdAt mustChangePassword").sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean().exec(), User.countDocuments(filter as any)]);
  res.status(200).json({ success: true, data: { items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } } });
});
