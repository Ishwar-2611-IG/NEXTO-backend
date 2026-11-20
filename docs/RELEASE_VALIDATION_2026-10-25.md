# NEXTO backend follow-up release validation — 2026-10-25

## Completed in this follow-up

### Task 1 — webhook reconciliation idempotency
- Changed the payment-webhook reconciliation path to write `PaymentIssue` with an upsert keyed by the unique `providerEventId`.
- Repeated delivery of the same reconciliation event no longer performs an unconditional insert for the same incident row.
- Kept incident fields in `$setOnInsert`, so retries do not overwrite the original diagnostic record.

### Task 2 — reproducible dependency metadata
- Removed `package-lock.json` from `.gitignore`. The lockfile is already part of this backend package and should be version-controlled for repeatable CI/deploy installs.

### Task 3 — documentation accuracy
- Corrected the refund lifecycle documentation: a `refund.failed` event does not automatically release the reserved refund capacity. The provider state must be reconciled before another refund can use that capacity.
- Recorded the actual verification limitation from this environment rather than treating previous-run checks as proof of the latest change.

## Checks run

- Static release sanity script: **PASS** (required files, lockfile root metadata, no `.env`/`node_modules`/`dist` in the source tree, webhook upsert pattern, lockfile not ignored).
- Node/npm versions available: Node `v22.16.0`, npm `10.9.2`.
- `npm ci --ignore-scripts --no-audit --no-fund`: **BLOCKED** — did not finish before the execution timeout in this environment.
- `npm run build`: **BLOCKED** — TypeScript compiler could not resolve dependencies and `@types/node` after installation failed to complete. This is an environment/dependency-install blocker; it is not a passing build.
- Unit and MongoDB integration tests: **NOT RUN in this follow-up** because dependencies were unavailable. The prior pass's test results are documented in `IMPLEMENTATION_STATUS.md` as historical, not validation of this change.

## Required before production

1. In a network-enabled environment, run `npm ci`, `npm run typecheck`, `npm test`, and `npm run test:integration` against a disposable MongoDB replica set.
2. Add/run an integration test that replays the same signed reconciliation webhook twice and confirms one `PaymentIssue` record and successful idempotent acknowledgements.
3. Run a Razorpay sandbox test for captured/failed/authorized event ordering, duplicate capture, refund processed/failed ordering, and payment-after-cancellation.
4. Complete the outstanding work listed in `IMPLEMENTATION_STATUS.md`, especially durable provider reconciliation/alerts, account recovery and verification, Redis/BullMQ, shared Socket.IO adapter, observability, GST/shipping/invoices/returns, and staging/load/rollback testing.
5. Rotate any credentials that were present in the original uploaded archive and remove them from the actual Git history before deploying.

## Release status

**Improved review archive; not certified production-ready.** A source ZIP cannot prove provider behavior, multi-instance correctness, infrastructure readiness, or production operations. Do not assign a final 9/10 rating until the outstanding acceptance tests and operational evidence pass.
