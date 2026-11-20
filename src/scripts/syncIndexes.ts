import "dotenv/config";
import { logger } from "../common/logger.js";

import "../routes/index.js";
import "../jobs/jobLease.model.js";
import { connectDatabase, createDatabaseIndexes } from "../config/database.js";

async function main(): Promise<void> {
  await connectDatabase();
  await createDatabaseIndexes();
  logger.info("mongodb_indexes_created_or_verified");
  process.exit(0);
}

main().catch((error: unknown) => {
  logger.error("mongodb_index_sync_failed", { message: error instanceof Error ? error.message : "unknown" });
  process.exit(1);
});
