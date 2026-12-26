import Razorpay from "razorpay";
import { env } from "./env.js";
import { CircuitBreaker, isProviderAvailabilityFailure } from "../common/circuitBreaker.js";

export const razorpay = new Razorpay({
  key_id: env.RAZORPAY_KEY_ID,
  key_secret: env.RAZORPAY_KEY_SECRET,
});

/** Shared availability circuit for provider reads only; creation/refunds are never retried. */
const providerReadCircuit = new CircuitBreaker({ failureThreshold: 3, resetTimeoutMs: 30_000, timeoutMs: 10_000, maxConcurrent: 16, isFailure: isProviderAvailabilityFailure });
export const fetchProviderPayment = (id: string) => providerReadCircuit.run(() => razorpay.payments.fetch(id));
export const fetchProviderOrderPayments = (id: string) => providerReadCircuit.run(() => razorpay.orders.fetchPayments(id));
