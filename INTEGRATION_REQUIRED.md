# Frontend / deployment integration checklist

## Implemented in this project

- [x] Checkout `POST /api/v1/orders` sends an `Idempotency-Key` UUID and reuses it for retries of the same unchanged checkout intent.
- [x] Login/register/refresh/logout requests include credentials so the HttpOnly refresh cookie is accepted and sent.
- [x] Access-token refresh is deduplicated, replaces the in-memory access token and retries an eligible original request once.
- [x] Logout calls `POST /api/v1/auth/logout`, includes the CSRF header and clears the in-memory access token.
- [x] Public product listing and slug detail are adapted from backend paise prices to frontend INR display; product variants retain SKU and stock.
- [x] Server cart, wishlist, coupon validation, COD/Razorpay checkout, order history/detail, saved address CRUD, approved review listing and support-ticket creation are connected.
- [x] `FRONTEND_BASE_URL` is documented for absolute SEO canonical and JSON-LD URLs.

## Still required before production

- [ ] Admin product create/update forms and refund-management UI are not included in the storefront. The backend admin APIs remain separate workflows.
- [ ] Razorpay dashboard must subscribe to `payment.captured`, `payment.failed`, `refund.processed`, and `refund.failed` webhook events with the matching configured webhook secret.
- [ ] Configure real Razorpay live credentials and webhook secrets only in the server environment; never use test keys in production.
- [ ] Use HTTPS in production and confirm the refresh cookie's `Secure`/`SameSite` behaviour across the deployed frontend/API origins.
- [ ] Run `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, both production builds, and `npm run smoke` in a dependency-enabled environment.
- [ ] Configure and verify a dedicated MongoDB replica-set test database before running `npm run test:integration`; never use production data.
- [ ] The AI Stylist requires a trusted server-side proxy. Browser-side provider API keys are disabled.
