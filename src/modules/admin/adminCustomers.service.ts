import { createHash, randomBytes } from "node:crypto";
import { Types, type ClientSession } from "mongoose";
import type { z } from "zod";
import { AppError } from "../../common/AppError.js";
import { User, type UserRole } from "../users/user.model.js";
import { RefreshSession } from "../users/refreshSession.model.js";
import { AuditLog } from "../audit/auditLog.model.js";
import { StaffInvite } from "./staffInvite.model.js";
import { env } from "../../config/env.js";
import { sendTransactionalEmail } from "../../common/email.js";

import type { listSchema, statusSchema, roleSchema, customerNoteSchema, inviteSchema, staffListSchema } from "./adminCustomers.validation.js";

interface AuditContext {
  actorId: string;
  requestId: string;
  ipAddress: string;
}

async function audit(context: AuditContext, action: string, entityId: string, metadata: Record<string, unknown>, session?: ClientSession) {
  await AuditLog.create([{
    actorUserId: context.actorId,
    action,
    entityType: "user",
    entityId,
    requestId: context.requestId,
    ipAddress: context.ipAddress,
    metadata,
  }], session ? { session } : {});
}

export async function listAdminCustomers(input: z.infer<typeof listSchema>) {
  const { page, limit, search, role, status } = input;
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
  return { items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
}

export async function listAdminCustomerNotes(id: string) {
  const customer = await User.findById(id).select("adminNotes").populate("adminNotes.actorUserId", "name email").lean().exec();
  if (!customer) throw AppError.notFound("Customer not found", "USER_NOT_FOUND");
  return { notes: customer.adminNotes ?? [] };
}

export async function createAdminCustomerNote(id: string, input: z.infer<typeof customerNoteSchema>, context: AuditContext) {
  const note = {
    text: input.text,
    actorUserId: new Types.ObjectId(context.actorId),
    createdAt: new Date(),
  };
  const result = await User.updateOne(
    { _id: id },
    { $push: { adminNotes: { $each: [note], $slice: -500 } } },
  ).exec();
  if (result.matchedCount !== 1) throw AppError.notFound("Customer not found", "USER_NOT_FOUND");
  await audit(context, "customer.note_added", id, { noteLength: note.text.length });
  return { note };
}


async function requireActiveAdmin(actorId: string, session: ClientSession) {
  // Write to the actor in the same transaction. Concurrent removals that depend
  // on each other's privileges must conflict and recheck the actor on retry.
  const result = await User.updateOne(
    { _id: actorId, role: "admin", isActive: true },
    { $inc: { adminMutationVersion: 1 } },
    { session, timestamps: false },
  ).exec();
  if (!result.matchedCount) throw AppError.forbidden("An active admin account is required");
}

export async function updateAdminCustomerStatus(id: string, input: z.infer<typeof statusSchema>, context: AuditContext) {
  return User.db.transaction(async (session) => {
    await requireActiveAdmin(context.actorId, session);
    const user = await User.findById(id).session(session).exec();
    if (!user) throw AppError.notFound("User not found", "USER_NOT_FOUND");
    if (user._id.toString() === context.actorId) throw AppError.badRequest("You cannot change your own account status", "SELF_MODIFICATION_FORBIDDEN");
    if (!input.isActive && user.role === "admin") {
      const activeAdmins = await User.countDocuments({ role: "admin", isActive: true }).session(session).exec();
      if (activeAdmins <= 1) throw AppError.conflict("The last active admin cannot be blocked", "LAST_ADMIN_PROTECTED");
    }
    user.isActive = input.isActive;
    user.tokenVersion += 1;
    await user.save({ session });
    await RefreshSession.updateMany({ userId: user._id, revokedAt: { $exists: false } }, { $set: { revokedAt: new Date() } }).session(session).exec();
    await audit(context, input.isActive ? "customer.unblocked" : "customer.blocked", user._id.toString(), { isActive: user.isActive }, session);
    return { id: user._id.toString(), isActive: user.isActive };
  });
}

export async function updateAdminCustomerRole(id: string, input: z.infer<typeof roleSchema>, context: AuditContext) {
  return User.db.transaction(async (session) => {
    await requireActiveAdmin(context.actorId, session);
    const user = await User.findById(id).session(session).exec();
    if (!user) throw AppError.notFound("User not found", "USER_NOT_FOUND");
    if (user._id.toString() === context.actorId) throw AppError.badRequest("You cannot change your own role", "SELF_ROLE_CHANGE_FORBIDDEN");
    const previousRole: UserRole = user.role;
    if (previousRole === "admin" && input.role !== "admin") {
      const admins = await User.countDocuments({ role: "admin", isActive: true }).session(session).exec();
      if (admins <= 1) throw AppError.conflict("The last admin cannot be demoted", "LAST_ADMIN_PROTECTED");
    }
    user.role = input.role;
    user.tokenVersion += 1;
    await user.save({ session });
    await RefreshSession.updateMany({ userId: user._id, revokedAt: { $exists: false } }, { $set: { revokedAt: new Date() } }).session(session).exec();
    await audit(context, "user.role_changed", user._id.toString(), { previousRole, role: user.role }, session);
    return { id: user._id.toString(), role: user.role };
  });
}

export async function createStaffInvite(input: z.infer<typeof inviteSchema>, context: AuditContext) {
  const { email, role } = input;
  if (await User.exists({ email })) throw AppError.conflict("An account already exists for this email", "EMAIL_TAKEN");
  const rawToken = randomBytes(32).toString("base64url");
  const invite = await StaffInvite.create({ email, role, tokenHash: createHash("sha256").update(rawToken).digest("hex"), createdBy: context.actorId, expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) });
  const acceptUrl = `${env.FRONTEND_BASE_URL ?? env.CLIENT_ORIGINS[0]}/accept-invite?token=${encodeURIComponent(rawToken)}`;
  try { await sendTransactionalEmail(email, "You are invited to NEXTO staff", `<p>You have been invited to join the NEXTO store team as ${role === "support" ? "Support" : "Inventory Manager"}.</p><p><a href="${acceptUrl}">Accept invitation</a></p><p>This invitation expires in 72 hours.</p>`); }
  catch (error) { await StaffInvite.deleteOne({ _id: invite._id }).exec(); throw error; }
  await audit(context, "staff.invited", invite._id.toString(), { email, role });
  return { id: invite._id.toString(), email, role, expiresAt: invite.expiresAt };
}

export async function listAdminStaff(input: z.infer<typeof staffListSchema>) {
  const { page, limit } = input;
  const filter = { role: { $in: ["admin", "support", "inventory_manager"] } };
  const [items, total] = await Promise.all([User.find(filter as any).select("_id name email role isActive createdAt mustChangePassword").sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean().exec(), User.countDocuments(filter as any)]);
  return { items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
}
