import mongoose from "mongoose";
import { env } from "./env.js";
import { ensureAdditiveIndex } from "./additiveIndexes.js";
import { logger } from "../common/logger.js";

// Ignore unknown fields in query filters instead of passing them to MongoDB
mongoose.set("strictQuery", true);

// Auto-creating indexes on every production start is slow and risky.
// In production, run the additive sync:indexes task deliberately during deploys.
mongoose.set("autoIndex", env.NODE_ENV !== "production");

// Listeners are registered before connecting so early errors are not missed
mongoose.connection.on("error", (error) => {
  logger.error("mongodb_connection_error", { message: error.message });
});

mongoose.connection.on("disconnected", () => {
  logger.warn("mongodb_disconnected");
});

export async function connectDatabase(): Promise<void> {
  await mongoose.connect(env.MONGODB_URI, {
    maxPoolSize: 10,
    minPoolSize: 2,
    serverSelectionTimeoutMS: 10_000,
    socketTimeoutMS: 45_000,
  });

  logger.info("mongodb_connected");
}

export async function createDatabaseIndexes(): Promise<void> {
  const models = mongoose.modelNames().map((name) => mongoose.model(name));
    await Promise.all(models.map(async (model) => {
    // These two schemas historically used different names for equivalent
    // migration indexes. Every declared index remains required, no drops.
    if (model.modelName === "AuthIdentity" || model.modelName === "JobLease") {
      for (const [keys, options] of model.schema.indexes()) {
        await ensureAdditiveIndex(model.collection, keys as Record<string, 1 | -1>, {
          ...(options.name ? { name: options.name } : {}),
          ...(options.unique ? { unique: true } : {}),
        });
      }
    } else {
      await model.createIndexes();
    }
  }));
}

// Used by server.ts on SIGINT/SIGTERM for a clean shutdown
export async function disconnectDatabase(): Promise<void> {
  await mongoose.connection.close();
}