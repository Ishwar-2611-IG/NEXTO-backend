# NEXTO Backend

Node.js 20+, Express 5, TypeScript, MongoDB/Mongoose, Razorpay, Cloudinary and Socket.IO.

## Quick start (no Docker)

1. Create a MongoDB Atlas cluster and database user. Allow your current IP address in Atlas Network Access.
2. From the repository root, copy `backend/.env.example` to `backend/.env`.
3. Set `MONGODB_URI` in `backend/.env` to the Atlas Node.js connection string, with database name `nexto`. Atlas supports the replica-set transactions used by checkout.
4. Install dependencies with `npm run install:all` from the repository root, or `npm ci` from this backend folder.
5. Start the API with `npm run dev` from this folder.
6. In another terminal, from the repository root, optionally run migrations, index sync and the demo seed after connecting to the intended non-production database.

```powershell
npm run migrate
npm run sync:indexes
npm run dev
```

For demo products, build first and run `npm run seed:demo`. The seed is idempotent and should never be run against production.

## Validation

```powershell
npm run typecheck
npm test
```

The database integration suite needs a disposable MongoDB replica-set database named `nexto_backend_test`; it must never point at production.

## Operational endpoints

- `GET /api/livez` — process liveness.
- `GET /api/readyz` — MongoDB readiness.
- `GET /api/metrics` — per-process Prometheus text metrics; production requires `Authorization: Bearer <METRICS_TOKEN>`.
- `GET /api/v1/admin/payment-issues` — review persisted payment anomalies (requires the matching permission).
- `POST /api/v1/admin/inventory/adjust` — atomic, audited inventory correction (requires `inventory.adjust`).

## Frontend integration note

Checkout requires a unique `Idempotency-Key` header. For production cross-site refresh/logout requests, send credentialed requests with an allowlisted `Origin` and `X-Nexto-CSRF: 1`. See `docs/IMPLEMENTATION_STATUS.md` and `docs/CRITICAL_REPAIR_NOTES.md` for remaining gaps. This is a development release candidate, not a certified production system.


## Social sign-in configuration

### Google (development and production)

1. Open Google Cloud Console → APIs & Services → Credentials.
2. Configure the OAuth consent screen. During testing, add your Google account as a test user if the app is in testing mode.
3. Create Credentials → OAuth client ID → Web application.
4. Add `http://localhost:5173` under Authorized JavaScript origins for local development.
5. Add your production storefront origin, for example `https://shop.example.com`, before deployment.
6. Copy the Web client ID into both `backend/.env` (`GOOGLE_CLIENT_ID`) and `frontend/.env.local` (`VITE_GOOGLE_CLIENT_ID`). These values must match.
7. Restart both development servers after changing environment files.

The browser uses Google Identity Services to obtain an ID token. The backend verifies it with Google's official `google-auth-library`, including audience and signature checks, and requires `email_verified`.

### Apple (feature-flagged)

Apple sign-in stays disabled until the Apple Developer configuration is complete.

1. An active paid Apple Developer Program membership is required.
2. In Certificates, Identifiers & Profiles, create or select an App ID and enable Sign in with Apple.
3. Create a Services ID and associate it with the primary App ID.
4. Configure the web domain and return URL in the Services ID. Production requires a verified HTTPS domain and exact return URL.
5. Set `APPLE_AUTH_ENABLED=true` and `APPLE_CLIENT_ID` (the Services ID) in `backend/.env`.
6. Set `VITE_APPLE_AUTH_ENABLED=true`, `VITE_APPLE_CLIENT_ID` and `VITE_APPLE_REDIRECT_URI` in `frontend/.env.local`. The redirect URI must exactly match the Apple portal return URL.
7. Restart both servers.

Apple sends the user's name only on the first authorization. NEXTO stores the supplied name on that first successful sign-in and thereafter uses the stable Apple subject (`sub`). `privaterelay.appleid.com` addresses are accepted when Apple marks the email verified. Apple sign-in is not enabled by default; localhost testing is limited by Apple's domain/HTTPS configuration requirements.

`APPLE_TEAM_ID`, `APPLE_KEY_ID` and `APPLE_PRIVATE_KEY` are reserved for a future server-side authorization-code exchange/revocation workflow; the current ID-token verification flow does not require them. Do not put Apple private keys in frontend `VITE_*` variables.

### Admin account

- The default admin email is `admin8033@gmail.com`; set `ADMIN_PASSWORD` in the backend environment before seeding. The password must be at least 11 characters and contain a letter, number, and symbol. Never place the password in source control.
- Run `npm run admin:seed` from `backend`. The script hashes the password with bcrypt and creates an admin that can sign in directly to `/admin`.
- The seed is safe to rerun: it does not reset an existing admin unless `--force` is explicitly passed. `--force` resets the seeded account's password or promotes the configured email; it refuses to create a second seeded admin with a different email.
- To promote a different existing user for local recovery, run `npx tsx src/scripts/promoteAdmin.ts user@example.com` from `backend`.
- Social registration always creates `customer`; a verified identity may link to an existing account, preserving that account's existing role.
- Admin UI: sign in through `/login`; an admin is redirected to `/admin`. Admin role is read from `/auth/me`, not trusted from browser input.

### Additive migration

After updating the code, run `npm run migrate` from `backend` and `npm run sync:indexes` before enabling social sign-in in production. The migration adds `emailVerified` defaults for existing accounts and the unique provider/subject index without dropping existing data.


Configure `RESEND_API_KEY`, `EMAIL_FROM`, and `FRONTEND_BASE_URL` to enable password-reset emails and staff invitations. Keep these values server-side. `createAdmin.ts` and `promoteAdmin.ts` are operator-only tools; they are not client onboarding steps.
