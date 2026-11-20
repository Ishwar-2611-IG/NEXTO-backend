import { AppError } from "./AppError.js";
import { env } from "../config/env.js";
import { logger } from "./logger.js";

export async function sendTransactionalEmail(to: string, subject: string, html: string): Promise<void> {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) throw new AppError(503, "Email delivery is not configured", "EMAIL_NOT_CONFIGURED");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject, html }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    logger.error("transactional_email_delivery_failed", { status: response.status });
    throw new AppError(502, "Email could not be delivered. Please try again later.", "EMAIL_DELIVERY_FAILED");
  }
}
