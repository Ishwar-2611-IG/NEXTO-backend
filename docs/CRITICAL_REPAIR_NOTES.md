# Critical repair pass — 2026-10-25

This pass repairs two specific race/consistency weaknesses found while re-reading the PDF-improved archive. It is not a claim that all six acceptance criteria are fully satisfied.

## 1. Refund reservation and idempotency are now in one MongoDB transaction

`src/modules/refunds/refund.service.ts`

- The refund record insert and conditional `Payment.refundedAmount` reservation run in the same MongoDB transaction.
- The unique `(orderId, idempotencyKey)` index is exercised before reserving funds, so a concurrent duplicate request cannot reserve capacity and then accidentally decrement another request's reservation during cleanup.
- If the reservation fails, the refund record insert rolls back.
- Provider API calls remain outside the MongoDB transaction because Razorpay cannot participate in the transaction. Ambiguous provider outcomes keep the reservation and require reconciliation.

## 2. Out-of-order refund failure webhooks no longer downgrade a processed refund

`src/modules/payments/payment.service.ts`

- A `refund.failed` event received after a refund is already marked `processed` is recorded as a reconciliation issue and cannot downgrade the processed state.
- A refund failure webhook does not immediately release reserved refund capacity. The event may be out of order; releasing capacity prematurely could permit an over-refund. The reservation must be released only after provider state is explicitly reconciled. This conservative choice can temporarily reduce available refund capacity, so an operational reconciliation procedure is still required.

## 3. Payment verification reconciliation issues are deduplicated

`src/modules/paymentIssues/paymentIssue.model.ts` and `src/modules/payments/payment.service.ts`

- Added an optional unique sparse `dedupeKey`.
- Repeated verification of the same provider payment anomaly uses an upsert instead of creating duplicate open issues.

## Verification limitations

- `npm ci` could not complete in the execution environment due to timeout.
- TypeScript typecheck/build and test suite could not be run against installed project dependencies in this repair pass.
- MongoDB replica-set integration tests, concurrent refund tests, Razorpay sandbox tests, two-instance tests, and CI execution remain unverified.
- Do not deploy to production until a clean install/build/test and staging acceptance checklist passes.

## Remaining acceptance criteria

1. Payment issue alert delivery and scheduled Razorpay reconciliation worker.
2. Concurrent refund integration tests and a reconciliation action to safely release reservations only after provider confirmation.
3. Stock concurrency tests proving checkout/admin adjustment behavior against MongoDB replica set.
4. End-to-end password reset/email verification/admin MFA; verify frontend cross-site cookie/CSRF contract.
5. Redis rate-limit store, Socket.IO Redis adapter, shared connection/message limits, BullMQ workers and multi-instance test.
6. CI execution with real MongoDB replica set, secret scanning, migrations, lint/coverage gates, Docker startup and deployment/rollback rehearsal.
