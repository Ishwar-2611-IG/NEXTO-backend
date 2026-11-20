
import "dotenv/config";

import { createServer } from "node:http";
import mongoose from "mongoose";
import { Server as SocketIOServer } from "socket.io";

import app from "./app.js";
import { logger } from "./common/logger.js";
import { connectDatabase } from "./config/database.js";
import { env } from "./config/env.js";
import {
  startUnpaidOrderExpiryJob,
  stopUnpaidOrderExpiryJob,
} from "./jobs/unpaidOrderExpiry.job.js";

import {
  registerChatHandlers,
  createChatSocketOptions,
} from "./modules/chat/chat.socket.js";

async function startServer(): Promise<void> {
  // 1. Connect to MongoDB before starting the application.
  await connectDatabase();

  // 2. Create the HTTP server for Express.
  const httpServer = createServer(app);

  // 3. Attach Socket.IO to the same HTTP server.
  const io = new SocketIOServer(
    httpServer,
    createChatSocketOptions(),
  );

  registerChatHandlers(io);

  let shuttingDown = false;

  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) {
      return;
    }

    shuttingDown = true;
    logger.info("shutdown_started", { signal });

    const forceExitTimer = setTimeout(() => {
      logger.error("graceful_shutdown_timeout");
      process.exit(1);
    }, 10_000);

    forceExitTimer.unref();

    await stopUnpaidOrderExpiryJob();

    await new Promise<void>((resolve, reject) => {
      io.close((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    }).catch((error: unknown) => {
      logger.error("socket_shutdown_failed", { message: error instanceof Error ? error.message : "unknown" });
    });

    try {
      await mongoose.disconnect();
      clearTimeout(forceExitTimer);
      logger.info("shutdown_completed");
      process.exit(0);
    } catch (error) {
      clearTimeout(forceExitTimer);
      logger.error("database_disconnect_failed", { message: error instanceof Error ? error.message : "unknown" });
      process.exit(1);
    }
  };

  const registerProcessHandlers = () => {
    process.once("SIGINT", () => {
      void shutdown("SIGINT");
    });

    process.once("SIGTERM", () => {
      void shutdown("SIGTERM");
    });

    process.on("unhandledRejection", (reason) => {
      logger.error("unhandled_rejection", { message: reason instanceof Error ? reason.message : "unknown" });
      void shutdown("UNHANDLED_REJECTION");
    });

    process.on("uncaughtException", (error) => {
      logger.error("uncaught_exception", { message: error.message });
      void shutdown("UNCAUGHT_EXCEPTION");
    });
  };

  registerProcessHandlers();

  httpServer.listen(env.PORT, () => {
    logger.info("api_listening", { port: env.PORT });
    logger.info("chat_socket_ready");

    startUnpaidOrderExpiryJob();

    logger.info("unpaid_order_expiry_job_started");
  });
}

startServer().catch((error: unknown) => {
  logger.error("startup_failed", { message: error instanceof Error ? error.message : "unknown" });
  process.exit(1);
});
