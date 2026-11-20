# NEXTO backend — implementation status after PDF roadmap pass

This document separates changes implemented in this archive from work that still needs external infrastructure, business rules, or runtime evidence. The reference review rated the previous build 6.2/10 and projected 9/10 only after all phases and acceptance tests pass. This archive must not be represented as a verified 9/10 production system.

## Implemented in this pass

- Persisted `PaymentIssue` records for missing local payment records and payment capture/authorization states that conflict with the order. Duplicate webhook event IDs are recorded idempotently for the missing-record path. Admin endpoints list and update issues at `/api/v1/admin/payment-issues`.
- Added an atomic `refundedAmount` reservation on `Payment` so concurrent refund requests cannot reserve more than the captured amount. Refund idempotency is now scoped by `(orderId, idempotencyKey)`. Final order/payment state updates run in a MongoDB transaction. A `refund.failed` webhook deliberately does **not** release the reservation automatically; provider state must be reconciled first to avoid an out-of-order event enabling an over-refund.
- Added an `InventoryLedger` and `/api/v1/admin/inventory/adjust`. The update uses a conditional atomic stock change and writes the ledger row in the same MongoDB transaction.
- Product-content updates no longer accept stock as an authoritative edit. Variant metadata updates use a MongoDB update pipeline to preserve the latest stock value for existing SKUs and start new SKUs at zero.
- COD delivery records collection (`codCollectionStatus=collected`) and marks the order paid when an authorized admin records delivery. Cash remittance is still an operational follow-up, not a courier integration.
- Added permission middleware with distinct `support` and `inventory_manager` roles. `authenticate` already validates role, active status and token version against MongoDB, so `authorize` no longer performs a duplicate user lookup.
- Added `POST /api/v1/auth/logout-all`, which increments `tokenVersion` and revokes refresh sessions. Production refresh/logout require an allowlisted Origin and `X-Nexto-CSRF: 1`; production refresh cookies use `SameSite=None; Secure` for cross-site frontends.
- Added Zod validation for product list query parameters and bounded customer order-history output (maximum 100 records for compatibility).
- Added liveness/readiness endpoints (`/api/livez`, `/api/readyz`) and token-protected basic Prometheus text metrics (`/api/metrics`). These metrics are per-process counters, not a complete telemetry platform.
- Added a MongoDB lease for unpaid-order expiry so only one API instance should run that periodic job at a time. This is a temporary shared-database lock, not a substitute for BullMQ/Redis queues.
- Added an idempotent additive migration runner for `refundedAmount` and COD collection fields, Docker/Compose development setup with a MongoDB replica set, and a GitHub Actions CI workflow with typecheck, tests, integration-test invocation, npm audit and Gitleaks.
- Replaced several high-value-path raw console statements with structured JSON logging; added unit tests for permission checks and product query validation.

## Verification performed in this environment

### Current follow-up pass (2026-10-25)

- Fixed payment-webhook reconciliation incident writes to use an idempotent upsert keyed by `providerEventId`; a replay no longer attempts an unconditional duplicate insert for that incident.
- Removed `package-lock.json` from `.gitignore`. The lockfile exists in this project and should be committed so CI and deploys use reproducible dependency versions.
- Re-attempted `npm ci --ignore-scripts --no-audit --no-fund` and `npm run build`. Dependency installation did not complete within the environment timeout; the subsequent build was blocked because installed dependencies and `@types/node` were unavailable. Therefore **the follow-up source change has not been typechecked or test-run in this environment**. Do not treat this archive as passing a fresh build until CI or a network-enabled developer environment completes the commands below.

- The prior repair pass recorded `npm run typecheck` and `npm test` as passing (18 tests passing, 1 DB integration test skipped). Those historical results do not validate the webhook upsert change made in the current follow-up pass.
- MongoDB integration tests have not been run in this follow-up pass.
- No live Razorpay, Cloudinary, email, carrier, multi-replica, load, or failure-injection test was performed.

## Still outstanding from the PDF roadmap

### Phase 0 / security
- Rotate all credentials ever present in the original upload and purge secrets from the user's actual Git history. This cannot be performed safely from a ZIP artifact.
- Add admin MFA, account-level lockout/suspicious-login controls, password change/reset, email verification and full session management.
- The production refresh CSRF contract requires frontend updates to send `X-Nexto-CSRF: 1` and credentials. Verify this with the actual deployment origins before rollout.

### Money, stock and order lifecycle
- Provider reconciliation worker that polls Razorpay payments/refunds, resolves PaymentIssue records, retries with backoff, and emits real alerts.
- COD limits, OTP confirmation, courier cash reconciliation and explicit remittance endpoint.
- Full returns/RMA lifecycle, inspection, restock/scrap ledger events and customer refund requests.
- GST/tax calculation, shipping carrier rates/serviceability, invoices and credit notes.
- Add concurrency integration tests for refund races, webhook ordering, stock edits during checkout, duplicate captures, and payment-after-expiry.

### Shared infrastructure and scale
- Redis-backed rate limiting; the current Express rate limiter remains in-process.
- Socket.IO Redis adapter and shared chat connection/message counters.
- BullMQ workers, retry/backoff and dead-letter queue for expiry, provider sync, email, invoices and abandoned carts.
- Redis catalog caching, CDN/ETag policy, Atlas Search/OpenSearch typo-tolerant search and facets.
- Coupon redemption collection to replace the growing embedded `usedBy` array.
- Cursor pagination for large customer/admin lists.

### Observability and delivery
- Central log sink, Sentry/equivalent exception reporting, OpenTelemetry traces, complete metrics and alert delivery, operational SLOs and runbooks tested in staging.
- Fully run Docker Compose and CI in a Docker-capable environment; verify Mongo replica-set initialization on the target OS.
- OpenAPI/Swagger contract, contract tests, schema migrations for all model/index changes, lint/format gates and coverage thresholds.
- Multi-instance load and chaos tests, staging deployment, rollback rehearsal and production traffic evidence.

### Business features
- Email provider integration and templates, password reset and verification messages.
- GST invoice generation, shipping labels/tracking, abandoned-cart reminders, CSV/XLSX catalog import/export, back-in-stock notifications, named/shared wishlists, loyalty ledger and analytics endpoints.
- OAuth login and promotion extensions such as BOGO remain optional growth features.

## Deploy / migration order

1. Back up the database and rotate exposed secrets before deployment.
2. Review `.env.example`; set real environment-specific values, including a random `METRICS_TOKEN` of at least 32 characters in production.
3. Test the refresh-cookie CSRF change against the actual frontend origin.
4. Run `npm run migrate` against the intended database before rollout; verify the migration log and indexes.
5. Run `npm run sync:indexes` during a controlled deploy window.
6. Run `npm run typecheck`, `npm test`, and `npm run test:integration` against a disposable replica-set database.
7. Deploy to staging first and perform sandbox payment/refund, webhook replay, concurrent inventory/refund and rollback tests.
