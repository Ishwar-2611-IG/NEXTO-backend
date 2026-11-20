# Runbook: credential rotation after archive exposure

The original uploaded archive included `.env` and `.git`. Treat every credential ever stored in those files or repository history as exposed, even if a later ZIP excludes them.

1. Rotate MongoDB database credentials and restrict network access/IP allowlists.
2. Rotate Razorpay API credentials and webhook secret in the provider dashboard; update the production secret manager and staging test environment separately.
3. Rotate Cloudinary API credentials.
4. Generate a new high-entropy `JWT_ACCESS_SECRET`; expect existing access tokens to become invalid and require users to sign in again.
5. Rotate the production `METRICS_TOKEN`.
6. Purge secrets from the real Git history with an approved history-rewrite procedure, coordinate force-push/re-clone, and enable Gitleaks/secret scanning. Deleting `.env` from the latest commit alone is insufficient.
7. Review provider access logs and audit for unexpected activity since the first upload.
8. Never paste real credentials into issues, chat, CI logs, or generated documentation.
