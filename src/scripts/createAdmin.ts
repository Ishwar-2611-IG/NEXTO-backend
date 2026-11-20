import bcrypt from "bcrypt";
import { env } from "../config/env.js";
import { logger } from "../common/logger.js";
import { connectDatabase, disconnectDatabase } from "../config/database.js";
import { User } from "../modules/users/user.model.js";
import { BCRYPT_ROUNDS } from "../modules/users/user.service.js";

// Operator-only bootstrap. Credentials must be supplied through the backend environment.
async function main() {
  const email = env.ADMIN_EMAIL.trim().toLowerCase();
  const password = env.ADMIN_PASSWORD;
  if (!password) throw new Error("Set ADMIN_PASSWORD in backend/.env before running this script.");
  const force = process.argv.includes("--force");
  await connectDatabase();
  try {
    const admins = await User.find({ role: "admin" }).select("_id email").limit(2).exec();
    const existingAdmin = admins.find((admin) => admin.email === email);
    if (admins.some((admin) => admin.email !== email)) {
      throw new Error("An admin with a different email already exists. Refusing to create another seeded admin.");
    }
    if (existingAdmin && !force) {
      logger.info("admin_bootstrap_already_initialized", { email });
      return;
    }

    const existingUser = await User.findOne({ email }).exec();
    if (existingUser && existingUser.role !== "admin" && !force) {
      throw new Error("An account already uses ADMIN_EMAIL. Use --force only if you intend to promote that account.");
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    if (existingUser) {
      existingUser.name = existingUser.name || email.split("@")[0] || "NEXTO Admin";
      existingUser.passwordHash = passwordHash;
      existingUser.emailVerified = true;
      existingUser.isActive = true;
      existingUser.role = "admin";
      existingUser.mustChangePassword = false;
      existingUser.tokenVersion += 1;
      await existingUser.save();
    } else {
      await User.create({ name: email.split("@")[0] || "NEXTO Admin", email, passwordHash, emailVerified: true, role: "admin", isActive: true, mustChangePassword: false });
    }
    const created = await User.findOne({ email }).select("_id email role isActive").lean().exec();
    if (!created || created.role !== "admin" || !created.isActive) throw new Error("Admin account verification failed.");
    logger.info("admin_bootstrap_complete", { email: created.email, role: created.role });
  } finally {
    await disconnectDatabase();
  }
}
main().catch((error: unknown) => {
  logger.error("admin_bootstrap_failed", { message: error instanceof Error ? error.message : "unknown" });
  process.exitCode = 1;
});
