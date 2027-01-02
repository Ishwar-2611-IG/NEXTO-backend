# Nexto — Google Sign-In / Sign-Up
Implemented against the existing Google Identity Services popup flow; no paid provider, Apple login or client secret is required. Existing password and staff login remain supported.

## Enable
1. In Google Cloud Console, use/create a project for Nexto, configure Google Auth Platform branding, appropriate user audience and the actual domain, contact email, homepage/privacy links. For public customers choose External, publish when ready; testing mode only permits named test users.
2. Create a Web application OAuth client. Add existing approved JavaScript origins, for example https://nexto-frontend.vercel.app and the actual development origin http://localhost:5173 (also http://127.0.0.1:5173 only if used). Do not add unsupported wildcard origins. The GIS JS popup does not require an application server redirect URI.
3. Set identical public Web client IDs in Render backend GOOGLE_CLIENT_ID and Vercel frontend VITE_GOOGLE_CLIENT_ID. Keep any OAuth client secret out of the browser and repository; this application does not need it. Keep APPLE_AUTH_ENABLED=false (Apple UI/endpoint disabled). Confirm CLIENT_ORIGINS includes exactly the approved storefront origin.
4. On a staging replica-set database, run additive migration and index creation before enabling the backend flag. Verify existing password login, new customer Google signup and returning Google sign-in. Existing accounts with the same email must sign in by password; Google cannot automatically link or elevate their role.
5. Deploy backend before frontend; only after staging verification. Test with a real authorized Google test user, verify cookie/session persistence and no unexpected third-party blocking, then verify production configuration and rollback.
6. New-user creation is atomic (MongoDB transactions require replica-set MongoDB, such as Atlas). Sign-in challenges expire after ten minutes, are scoped to an allowed browser origin, and consumed atomically. The signed ID token's nonce must match an unexpired challenge. API tokens and Google credentials never enter logs.

## Local validation
Use npm.cmd test in backend and npm.cmd test / npm.cmd run lint / npm.cmd run build in frontend. Mocked Google tests do not substitute for live authorized Google account acceptance after credentials are configured.
