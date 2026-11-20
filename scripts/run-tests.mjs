import { readdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";

const root = resolve(process.argv[2] ?? "dist");
const testEnv = {
  ...process.env,
  NODE_ENV: process.env.NODE_ENV ?? "test",
  MONGODB_URI: process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/nexto_backend_test?replicaSet=rs0",
  JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET ?? "unit-test-only-secret-at-least-32-characters-long",
  JWT_ACCESS_EXPIRES_MINUTES: process.env.JWT_ACCESS_EXPIRES_MINUTES ?? "15",
  RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID ?? "rzp_test_unit",
  RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET ?? "unit-test-razorpay-secret",
  RAZORPAY_WEBHOOK_SECRET: process.env.RAZORPAY_WEBHOOK_SECRET ?? "unit-test-webhook-secret",
  CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME ?? "unit-test-cloud",
  CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY ?? "unit-test-cloudinary-key",
  CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET ?? "unit-test-cloudinary-secret",
  CLIENT_ORIGINS: process.env.CLIENT_ORIGINS ?? "http://localhost:5173",
  TRUST_PROXY: process.env.TRUST_PROXY ?? "0",
  APPLE_AUTH_ENABLED: process.env.APPLE_AUTH_ENABLED ?? "false",
};
if (process.argv.includes("--integration")) testEnv.RUN_DB_INTEGRATION = "1";
const tests = [];
async function walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) await walk(fullPath);
    else if (entry.isFile() && entry.name.endsWith(".test.js")) tests.push(fullPath);
  }
}
await walk(root);
if (tests.length === 0) {
  console.error(`No compiled tests found under ${root}`);
  process.exit(1);
}
const result = spawnSync(process.execPath, ["--test", ...tests], { stdio: "inherit", env: testEnv });
process.exit(result.status ?? 1);
