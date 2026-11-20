
import mongoose from "mongoose";
import { AppError } from "../../common/AppError.js";
import { User } from "../users/user.model.js";
import { Conversation, Message } from "./chat.model.js";

async function ensureActiveUser(userId: string) {
  const user = await User.findById(userId)
    .select("role isActive")
    .lean()
    .exec();

  if (!user || !user.isActive) {
    throw AppError.unauthorized("Account unavailable");
  }

  return user;
}

function validateId(id: string, label: string) {
  if (!mongoose.isValidObjectId(id)) {
    throw AppError.badRequest(`Invalid ${label}`);
  }
}

function pagination(page = 1, limit = 20) {
  if (
    !Number.isInteger(page) ||
    page < 1 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100
  ) {
    throw AppError.badRequest(
      "Page must be positive and limit must be between 1 and 100",
    );
  }

  return { page, limit, skip: (page - 1) * limit };
}

export async function createOrGetConversation(userId: string) {
  const user = await ensureActiveUser(userId);

  if (user.role === "admin") {
    throw AppError.forbidden(
      "Administrators cannot create customer conversations",
    );
  }

  const existing = await Conversation.findOne({
    customerId: userId,
    status: "open",
  })
    .sort({ updatedAt: -1 })
    .exec();

  if (existing) return existing;

  return Conversation.create({ customerId: userId });
}

export async function getMyConversations(
  userId: string,
  page = 1,
  limit = 20,
) {
  await ensureActiveUser(userId);
  const paging = pagination(page, limit);

  const filter = { customerId: userId };

  const [conversations, total] = await Promise.all([
    Conversation.find(filter)
      .sort({ updatedAt: -1 })
      .skip(paging.skip)
      .limit(paging.limit)
      .lean()
      .exec(),
    Conversation.countDocuments(filter).exec(),
  ]);

  return {
    conversations,
    pagination: {
      page: paging.page,
      limit: paging.limit,
      total,
      totalPages: Math.ceil(total / paging.limit),
    },
  };
}

export async function getAdminConversations(
  adminId: string,
  page = 1,
  limit = 20,
  status?: "open" | "closed",
) {
  if (!mongoose.isValidObjectId(adminId)) {
    throw AppError.badRequest("Invalid admin ID");
  }

  const safePage = Math.max(1, Math.floor(page));
  const safeLimit = Math.min(100, Math.max(1, Math.floor(limit)));
  const adminObjectId = new mongoose.Types.ObjectId(adminId);

  const filter: Record<string, unknown> = {
    $or: [
      { assignedAdminId: adminObjectId },
      { assignedAdminId: null },
      { assignedAdminId: { $exists: false } },
    ],
  };

  if (status) filter.status = status;

  const [conversations, total] = await Promise.all([
    Conversation.find(filter)
      .sort({ updatedAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
    Conversation.countDocuments(filter),
  ]);

  return {
    conversations,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.ceil(total / safeLimit),
    },
  };
}

export async function getConversationMessages(
  userId: string,
  role: string,
  conversationId: string,
  page = 1,
  limit = 50,
) {
  await ensureActiveUser(userId);
  validateId(conversationId, "conversation ID");

  const paging = pagination(page, limit);

  const conversation = await Conversation.findById(conversationId)
    .select("customerId assignedAdminId")
    .lean()
    .exec();

  if (!conversation) {
    throw AppError.notFound("Conversation not found");
  }

  const isCustomer = conversation.customerId.toString() === userId;

  const isAdmin =
    role === "admin" &&
    (!conversation.assignedAdminId ||
      conversation.assignedAdminId.toString() === userId);

  if (!isCustomer && !isAdmin) {
    throw AppError.forbidden("You cannot access this conversation");
  }

  const filter = { conversationId: conversation._id };

  const [messages, total] = await Promise.all([
    Message.find(filter)
      .sort({ createdAt: -1 })
      .skip(paging.skip)
      .limit(paging.limit)
      .lean()
      .exec(),
    Message.countDocuments(filter).exec(),
  ]);

  return {
    messages: messages.reverse(),
    pagination: {
      page: paging.page,
      limit: paging.limit,
      total,
      totalPages: Math.ceil(total / paging.limit),
    },
  };
}

export async function assignConversationToAdmin(
  adminId: string,
  conversationId: string,
) {
  validateId(conversationId, "conversation ID");

  const admin = await User.findById(adminId)
    .select("role isActive")
    .exec();

  if (!admin || !admin.isActive || admin.role !== "admin") {
    throw AppError.forbidden("An active admin account is required");
  }

  const conversation = await Conversation.findOneAndUpdate(
    { _id: conversationId, status: "open" },
    { $set: { assignedAdminId: adminId } },
    { new: true, runValidators: true },
  ).exec();

  if (!conversation) {
    throw AppError.notFound("Open conversation not found");
  }

  return conversation;
}

export async function closeConversation(
  adminId: string,
  conversationId: string,
) {
  validateId(conversationId, "conversation ID");

  const admin = await User.findById(adminId)
    .select("role isActive")
    .exec();

  if (!admin || !admin.isActive || admin.role !== "admin") {
    throw AppError.forbidden("An active admin account is required");
  }

  const conversation = await Conversation.findOneAndUpdate(
    {
      _id: conversationId,
      status: "open",
      $or: [
        { assignedAdminId: adminId },
        { assignedAdminId: { $exists: false } },
        { assignedAdminId: null },
      ],
    },
    { $set: { status: "closed" } },
    { new: true, runValidators: true },
  ).exec();

  if (!conversation) {
    throw AppError.notFound(
      "Open conversation not found or assigned to another admin",
    );
  }

  return conversation;
}

