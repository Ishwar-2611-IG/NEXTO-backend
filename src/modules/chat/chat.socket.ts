import { logger } from "../../common/logger.js";

import type { Server, Socket } from "socket.io";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { z } from "zod";

import { env, allowedOrigins } from "../../config/env.js";
import { User, USER_ROLES, type UserRole } from "../users/user.model.js";
import { Conversation, Message } from "./chat.model.js";

type ChatSocketData = {
  userId: string;
  role: UserRole;
};

type Ack = (result: {
  success: boolean;
  message?: string;
  data?: unknown;
}) => void;

type ChatSocket = Socket<
  Record<string, never>,
  Record<string, never>,
  Record<string, never>,
  ChatSocketData
>;

const joinConversationSchema = z.object({
  conversationId: z.string().regex(/^[0-9a-fA-F]{24}$/),
});

const sendMessageSchema = z.object({
  conversationId: z.string().regex(/^[0-9a-fA-F]{24}$/),
  body: z.string().trim().min(1).max(3000),
});

type MessageRateBucket = {
  timestamps: number[];
  lastSeenAt: number;
};

const recentMessagesByUser = new Map<string, MessageRateBucket>();
const activeSocketsByUser = new Map<string, Set<string>>();
const MESSAGE_RATE_LIMIT = 30;
const MESSAGE_RATE_LIMIT_WINDOW_MS = 60_000;
const MAX_RATE_LIMIT_USERS = 10_000;
const MAX_CONNECTIONS_PER_USER = 5;
const MAX_ACTIVE_CONNECTIONS = 2_000;
let activeConnectionCount = 0;

function acknowledge(ack: unknown, result: Parameters<Ack>[0]) {
  if (typeof ack === "function") {
    (ack as Ack)(result);
  }
}

function enforceMessageRateLimit(socket: ChatSocket): boolean {
  const now = Date.now();
  let bucket = recentMessagesByUser.get(socket.data.userId);

  if (!bucket && recentMessagesByUser.size >= MAX_RATE_LIMIT_USERS) {
    for (const [userId, existingBucket] of recentMessagesByUser) {
      if (now - existingBucket.lastSeenAt >= MESSAGE_RATE_LIMIT_WINDOW_MS) {
        recentMessagesByUser.delete(userId);
      }
    }

    if (recentMessagesByUser.size >= MAX_RATE_LIMIT_USERS) {
      return false;
    }
  }

  const recent = (bucket?.timestamps ?? []).filter(
    (timestamp) => now - timestamp < MESSAGE_RATE_LIMIT_WINDOW_MS,
  );

  if (recent.length >= MESSAGE_RATE_LIMIT) {
    if (bucket) {
      bucket.timestamps = recent;
      bucket.lastSeenAt = now;
    }
    return false;
  }

  recent.push(now);
  bucket = { timestamps: recent, lastSeenAt: now };
  recentMessagesByUser.set(socket.data.userId, bucket);
  return true;
}

function registerActiveSocket(socket: ChatSocket): boolean {
  const userSockets = activeSocketsByUser.get(socket.data.userId);

  if (
    activeConnectionCount >= MAX_ACTIVE_CONNECTIONS ||
    (userSockets?.size ?? 0) >= MAX_CONNECTIONS_PER_USER
  ) {
    return false;
  }

  const sockets = userSockets ?? new Set<string>();
  sockets.add(socket.id);
  activeSocketsByUser.set(socket.data.userId, sockets);
  activeConnectionCount += 1;

  socket.once("disconnect", () => {
    const currentSockets = activeSocketsByUser.get(socket.data.userId);
    if (!currentSockets?.delete(socket.id)) return;

    activeConnectionCount -= 1;
    if (currentSockets.size === 0) {
      activeSocketsByUser.delete(socket.data.userId);
    }
  });

  return true;
}

async function canAccessConversation(
  socket: ChatSocket,
  conversationId: string,
) {
  if (!mongoose.isValidObjectId(conversationId)) return false;

  const conversation = await Conversation.findById(conversationId)
    .select("customerId assignedAdminId status")
    .lean()
    .exec();

  if (!conversation) return false;

  const isCustomer =
    conversation.customerId.toString() === socket.data.userId;

  const isAssignedAdmin =
    socket.data.role === "admin" &&
    (!conversation.assignedAdminId ||
      conversation.assignedAdminId.toString() === socket.data.userId);

  return { conversation, allowed: isCustomer || isAssignedAdmin };
}

export function registerChatHandlers(io: Server) {
  io.use(async (socket, next) => {
    try {
      const rawToken = socket.handshake.auth?.token;

      if (typeof rawToken !== "string" || !rawToken.trim()) {
        return next(new Error("Authentication required"));
      }

      const token = rawToken.replace(/^Bearer\s+/i, "");
      const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, {
        algorithms: ["HS256"],
      });

      if (
        typeof payload === "string" ||
        typeof payload.sub !== "string" ||
        typeof payload.role !== "string" ||
        !USER_ROLES.includes(payload.role as UserRole) ||
        typeof payload.tokenVersion !== "number"
      ) {
        return next(new Error("Invalid access token"));
      }

      const user = await User.findById(payload.sub)
        .select("role isActive tokenVersion")
        .exec();

      if (!user || !user.isActive) {
        return next(new Error("Account unavailable"));
      }

      if (
        typeof user.role !== "string" ||
        !(USER_ROLES as readonly string[]).includes(user.role) ||
        user.role !== payload.role ||
        user.tokenVersion !== payload.tokenVersion
      ) {
        return next(new Error("Invalid account role or session"));
      }

      socket.data.userId = user.id;
      socket.data.role = user.role as UserRole;

      next();
    } catch {
      next(new Error("Invalid or expired access token"));
    }
  });

  io.on("connection", (rawSocket) => {
    const socket = rawSocket as ChatSocket;

    if (!registerActiveSocket(socket)) {
      socket.disconnect(true);
      return;
    }

    socket.on("chat:join", async (payload: unknown, ack?: Ack) => {
      const parsed = joinConversationSchema.safeParse(payload);

      if (!parsed.success) {
        return acknowledge(ack, {
          success: false,
          message: "Invalid conversation ID",
        });
      }

      try {
        const { conversationId } = parsed.data;
        const access = await canAccessConversation(socket, conversationId);

        if (!access || !access.allowed) {
          return acknowledge(ack, {
            success: false,
            message: "Conversation not found or access denied",
          });
        }

        const room = `conversation:${conversationId}`;
        await socket.join(room);

        const messages = await Message.find({ conversationId })
          .sort({ createdAt: -1 })
          .limit(50)
          .lean()
          .exec();

        return acknowledge(ack, {
          success: true,
          data: messages.reverse(),
        });
      } catch {
        return acknowledge(ack, {
          success: false,
          message: "Unable to load conversation",
        });
      }
    });

    socket.on("chat:send", async (payload: unknown, ack?: Ack) => {
      const parsed = sendMessageSchema.safeParse(payload);

      if (!parsed.success) {
        return acknowledge(ack, {
          success: false,
          message: "Message must contain 1-3000 characters",
        });
      }

      if (!enforceMessageRateLimit(socket)) {
        return acknowledge(ack, {
          success: false,
          message: "Too many messages. Please wait a moment.",
        });
      }

      const { conversationId, body } = parsed.data;
      const session = await mongoose.startSession();

      let messagePayload:
        | {
            _id: string;
            conversationId: string;
            senderId: string;
            body: string;
            createdAt: Date;
          }
        | undefined;

      try {
        const sent = await session.withTransaction(async () => {
          messagePayload = undefined;

          const accessFilter =
            socket.data.role === "admin"
              ? {
                  $or: [
                    { assignedAdminId: socket.data.userId },
                    { assignedAdminId: null },
                    { assignedAdminId: { $exists: false } },
                  ],
                }
              : { customerId: socket.data.userId };

          const conversation = await Conversation.findOne({
            _id: conversationId,
            status: "open",
            ...accessFilter,
          })
            .session(session)
            .exec();

          if (!conversation) return false;

          const message = new Message({
            conversationId: conversation._id,
            senderId: socket.data.userId,
            body,
          });

          await message.save({ session });

          const updated = await Conversation.updateOne(
            {
              _id: conversation._id,
              status: "open",
              ...accessFilter,
            },
            {
              $set: {
                lastMessageAt: message.createdAt,
                lastMessagePreview: body.slice(0, 120),
              },
            },
            { session },
          ).exec();

          if (updated.modifiedCount !== 1) {
            throw new Error("Conversation changed while sending");
          }

          messagePayload = {
            _id: message.id,
            conversationId,
            senderId: socket.data.userId,
            body: message.body,
            createdAt: message.createdAt,
          };

          return true;
        });

        if (!sent || !messagePayload) {
          return acknowledge(ack, {
            success: false,
            message: "Conversation closed or access denied",
          });
        }

        io.to(`conversation:${conversationId}`).emit(
          "chat:message",
          messagePayload,
        );

        return acknowledge(ack, { success: true });
      } catch (error: unknown) {
        logger.error("chat_send_failed", { message: error instanceof Error ? error.message : "unknown" });
        const rawSocket = socket as typeof socket & {
          emit: (event: string, payload: { success: boolean; message: string }) => void;
        };
        rawSocket.emit("chat:error", {
          success: false,
          message: "Unable to send message",
        });
        return acknowledge(ack, {
          success: false,
          message: "Unable to send message",
        });
      } finally {
        await session.endSession();
      }
    });
  });
}

export function createChatSocketOptions() {
  return {
    cors: {
      origin: allowedOrigins,
      credentials: true,
    },
    maxHttpBufferSize: 10 * 1024,
  };
}