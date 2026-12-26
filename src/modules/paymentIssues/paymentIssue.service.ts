import type { z } from "zod";
import { AppError } from "../../common/AppError.js";
import { PaymentIssue } from "./paymentIssue.model.js";
import type { listSchema, resolveSchema } from "./paymentIssue.validation.js";

export function listPaymentIssues(query: z.infer<typeof listSchema>) {
  return PaymentIssue.find(query.status ? { status: query.status } : {}).sort({ createdAt: -1 }).limit(query.limit).lean().exec();
}

export async function updatePaymentIssue(id: string, input: z.infer<typeof resolveSchema>, actorUserId: string) {
  const issue = await PaymentIssue.findByIdAndUpdate(id, { $set: { status: input.status, resolution: input.resolution, ...(input.status === "resolved" ? { resolvedBy: actorUserId, resolvedAt: new Date() } : {}) } }, { new: true, runValidators: true }).exec();
  if (!issue) throw AppError.notFound("Payment issue not found");
  return issue;
}
