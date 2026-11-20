
import type { Request, Response } from "express";
import { AppError } from "../../common/AppError.js";

import {
  createOrGetConversation,
  getMyConversations,
  getAdminConversations,
  getConversationMessages,
  assignConversationToAdmin,
  closeConversation,
} from "./chat.service.js";

function getAuth(req: Request) {
  if (!req.auth) {
    throw AppError.unauthorized("Please log in");
  }

  return req.auth;
}

function getNumberQuery(value: unknown, fallback: number): number {
  if (value === undefined) return fallback;

  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    throw AppError.badRequest("Invalid pagination parameter");
  }

  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed)) {
    throw AppError.badRequest("Invalid pagination parameter");
  }

  return parsed;
}

function getConversationId(req: Request): string {
  const id = req.params.conversationId;

  if (typeof id !== "string" || !id) {
    throw AppError.badRequest("A valid conversation ID is required");
  }

  return id;
}

export async function createConversationController(
  req: Request,
  res: Response,
) {
  const { userId } = getAuth(req);
  const conversation = await createOrGetConversation(userId);

  return res.status(201).json({
    success: true,
    data: conversation,
  });
}

export async function getMyConversationsController(
  req: Request,
  res: Response,
) {
  const { userId } = getAuth(req);

  const result = await getMyConversations(
    userId,
    getNumberQuery(req.query.page, 1),
    getNumberQuery(req.query.limit, 20),
  );

  return res.status(200).json({
    success: true,
    data: result,
  });
}

export async function getAdminConversationsController(
  req: Request,
  res: Response,
) {
  const status = req.query.status;

  if (
    status !== undefined &&
    status !== "open" &&
    status !== "closed"
  ) {
    throw AppError.badRequest("Status must be open or closed");
  }
const result = await getAdminConversations(
  req.auth!.userId,
  getNumberQuery(req.query.page, 1),
  getNumberQuery(req.query.limit, 20),
  status,
);

res.status(200).json({
  success: true,
  data: result,
});
}

export async function getConversationMessagesController(
  req: Request,
  res: Response,
) {
  const { userId, role } = getAuth(req);

  const result = await getConversationMessages(
    userId,
    role,
    getConversationId(req),
    getNumberQuery(req.query.page, 1),
    getNumberQuery(req.query.limit, 50),
  );

  return res.status(200).json({
    success: true,
    data: result,
  });
}

export async function assignConversationController(
  req: Request,
  res: Response,
) {
  const { userId } = getAuth(req);

  const conversation = await assignConversationToAdmin(
    userId,
    getConversationId(req),
  );

  return res.status(200).json({
    success: true,
    data: conversation,
  });
}

export async function closeConversationController(
  req: Request,
  res: Response,
) {
  const { userId } = getAuth(req);

  const conversation = await closeConversation(
    userId,
    getConversationId(req),
  );

  return res.status(200).json({
    success: true,
    data: conversation,
  });
}
