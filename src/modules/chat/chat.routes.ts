import { Router } from "express";

import { authenticate } from "../../middleware/authenticate.js";
import { requirePermission } from "../../middleware/permissions.js";
import { asyncHandler } from "../../common/asyncHandler.js";

import {
  createConversationController,
  getMyConversationsController,
  getAdminConversationsController,
  getConversationMessagesController,
  assignConversationController,
  closeConversationController,
} from "./chat.controller.js";

const router = Router();

// Require authentication for every chat endpoint.
router.use(authenticate);

// Customer endpoints
router.post(
  "/conversations",
  asyncHandler(createConversationController),
);

router.get(
  "/conversations",
  asyncHandler(getMyConversationsController),
);

router.get(
  "/conversations/:conversationId/messages",
  asyncHandler(getConversationMessagesController),
);

// Staff endpoints
router.get(
  "/admin/conversations",
  requirePermission("chat.manage"),
  asyncHandler(getAdminConversationsController),
);

router.post(
  "/admin/conversations/:conversationId/assign",
  requirePermission("chat.manage"),
  asyncHandler(assignConversationController),
);

router.patch(
  "/admin/conversations/:conversationId/close",
  requirePermission("chat.manage"),
  asyncHandler(closeConversationController),
);

export default router;
