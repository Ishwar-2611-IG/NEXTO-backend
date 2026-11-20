# NEXTO backend — implementation update

This release adds concrete backend capabilities while preserving the existing Express/Mongoose/Razorpay API shape where possible.

## Implemented in this update

### Checkout idempotency
- `POST /api/v1/orders` now requires an `Idempotency-Key` request header (UUID recommended).
- The order stores the key and SHA-256 hash of the normalized checkout payload.
- Repeating the same key and same payload returns the original order.
- Reusing a key with a different payload returns `409 IDEMPOTENCY_KEY_REUSED`.
- A unique partial MongoDB index resolves concurrent retry races; failed transactions roll back inventory changes.
- Frontend must send a fresh UUID per intentional checkout attempt and reuse it only for retries of that same attempt.

### Refresh-token rotation
- Registration and login issue the existing short-lived access token plus an opaque refresh token in an `HttpOnly` cookie named `nexto_refresh`.
- Only a SHA-256 hash of the refresh token is stored in MongoDB.
- `POST /api/v1/auth/refresh` rotates the token and returns a new access token.
- Reuse of a revoked refresh token revokes the active sessions in that token family.
- `POST /api/v1/auth/logout` revokes the current refresh token and clears the cookie.
- The frontend must send credentialed requests for login/register/refresh/logout when API and frontend origins differ, and call refresh when an access token expires.
- Production requires HTTPS; cookie `Secure` is enabled in production. Review SameSite/CSRF settings for your deployment domains.

### Payment refund workflow
- Admin endpoint: `POST /api/v1/admin/refunds`.
- Requires admin bearer authentication, a request body with `orderId` and `reason`, optional `amount` in paise, and an `Idempotency-Key` header.
- Refund requests are persisted and reserved against the remaining refundable amount before calling Razorpay.
- Razorpay `refund.processed` and `refund.failed` webhooks are signature-verified by the existing raw-body webhook path and deduplicated per local refund record. Failed refunds retain their reserved capacity until provider state is reconciled; a durable provider reconciliation worker remains outstanding.
- An order/payment is marked fully refunded only when the sum of processed refunds reaches the captured amount.
- If the provider call result is uncertain, the record remains reserved for reconciliation to avoid accidentally issuing a duplicate refund. Reconcile this state in the Razorpay dashboard before retrying.

### Product variants and scheduled pricing
- Variants can now store `pricePaise`, `weightGrams`, and their own image array. Existing products continue to fall back to base product price/images.
- Products support `salePricePaise`, `saleStartsAt`, and `saleEndsAt`; active sale price is applied to catalog responses and checkout snapshots.
- Product records support `metaTitle`, `metaDescription`, and `ogImage`.
- Product detail response includes an SEO payload and basic Product JSON-LD data. The frontend should map these values into actual page metadata and canonical URLs.

### Audit trail and request logs
- Admin product create/update/deactivate and order-status changes write audit events.
- Admin endpoint `GET /api/v1/admin/audit-logs?page=1&limit=50&action=...&entityType=...` returns paginated audit entries.
- HTTP requests produce structured JSON logs with a correlation ID, method, path, status, and duration. Authorization headers, cookies, and request bodies are intentionally not logged.

### Test runner
- `npm test` now compiles TypeScript and recursively runs all compiled `*.test.js` files, avoiding shell-glob omissions and platform-specific `tsx/esbuild` problems.
- `npm run test:integration` opts into database integration tests. Use only a disposable MongoDB replica-set database named `nexto_backend_test`; the integration tests mutate and clear test data.

## Verification completed in this workspace

- `npm run typecheck`: passed.
- `npm run build`: passed.
- `npm test`: passed — 11 tests passed, 0 failed, 1 database integration test skipped by default.
- Database integration tests were not run because a dedicated disposable replica-set was not configured for this verification.

## Still not implemented / requires external configuration

This is not yet a claim of full industry-feature parity. The following remain to be implemented or integrated:

- Shared Redis-backed rate limiting for multiple backend instances.
- Fine-grained permission grants and separate vendor/moderator/super-admin workflows (current deployed role model remains customer/admin).
- Social OAuth providers (requires registered client credentials and callback URLs).
- Tax calculation by jurisdiction and live carrier shipping rates (requires a tax rules provider and carrier credentials/contracts).
- Full return/RMA/replacement workflow and warehouse scan/restock events.
- BullMQ/Redis workers for invoices, emails, abandoned-cart recovery, and other scheduled jobs.
- CSV/XLSX bulk catalog import/export.
- Named/shareable wishlists and back-in-stock notifications.
- Loyalty ledger/wallet and analytics/KPI APIs.
- Advanced fuzzy search/faceting (current MongoDB text search/indexes are not Atlas Search or Elasticsearch).
- End-to-end production reconciliation jobs and external-provider sandbox tests.

## Deployment notes

1. Copy `.env.example` to `.env` and fill real values locally; never commit `.env`.
2. Run `npm ci`, `npm run sync:indexes`, `npm run typecheck`, `npm test`, and `npm run build` in CI.
3. Ensure MongoDB is a replica set for transaction-dependent checkout/payment flows.
4. Update the frontend checkout to send `Idempotency-Key` and configure credentialed auth requests for refresh cookies.
5. Before deploying refunds, configure Razorpay webhook subscriptions for `payment.captured`, `payment.failed`, `refund.processed`, and `refund.failed` and verify them in the provider dashboard.
6. Review production CORS origins, HTTPS, refresh cookie behavior, database backups, logs/alerts, and payment reconciliation procedures.
