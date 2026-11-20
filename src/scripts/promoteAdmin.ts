
import { env } from "../config/env.js";
import { logger } from "../common/logger.js";
import {
  connectDatabase,
  disconnectDatabase,
} from "../config/database.js";
import { User } from "../modules/users/user.model.js";

// Operator-only recovery tool for promoting an existing account.
async function main(): Promise<void> {
  const email = process.argv[2]?.trim().toLowerCase();

  if (!email) {
    throw new Error(
      "Provide the account email as a command-line argument."
    );
  }

  if (env.NODE_ENV === "production") {
    throw new Error(
      "This development-only script cannot run in production."
    );
  }

  await connectDatabase();

  try {
    const user = await User.findOne({ email }).exec();

    if (!user) {
      throw new Error(
        `No user found for ${email} in the configured database.`
      );
    }

    if (!user.isActive) {
      throw new Error(
        "This account is inactive. Activate it through the normal admin process first."
      );
    }

    if (user.role !== "admin") {
      user.role = "admin";
      await user.save();
    }

    const verifiedUser = await User.findById(user._id)
      .select("_id name email role isActive")
      .lean()
      .exec();

    if (!verifiedUser || verifiedUser.role !== "admin") {
      throw new Error("Admin role verification failed.");
    }

    logger.info("admin_role_verified");
    logger.info("admin_role_details", {
      id: verifiedUser._id.toString(),
      name: verifiedUser.name,
      email: verifiedUser.email,
      role: verifiedUser.role,
      isActive: verifiedUser.isActive,
    });
  } finally {
    await disconnectDatabase();
  }
}

main().catch((error: unknown) => {
  logger.error("admin_promotion_failed", { message: error instanceof Error ? error.message : "unknown" });
  process.exitCode = 1;
});
