# Runbook: payment reconciliation

## Trigger

A `PaymentIssue` is created, a refund remains uncertain, a webhook conflicts with local state, or provider/local payment totals differ.

## First response

1. Open `GET /api/v1/admin/payment-issues?status=open` with an authorized admin/support token.
2. Correlate `orderId`, `paymentId`, `providerOrderId`, and `providerPaymentId`. Do not copy credentials or raw webhook secrets into tickets.
3. Query the Razorpay dashboard/API using the provider IDs and compare amount/currency with the local `Payment` and `Order` snapshots.
4. Do not manually mark an order paid or issue a second refund while the provider outcome is uncertain.
5. If funds were captured for a cancelled order or a duplicate capture exists, follow finance policy to refund or otherwise resolve the funds. Record the provider reference and decision in the issue resolution.
6. Update the issue using `PATCH /api/v1/admin/payment-issues/:issueId` with a status and resolution. A `resolved` status records the acting user and timestamp.
7. Confirm order/payment/refund state and inventory state agree. Record any manual stock correction through `/api/v1/admin/inventory/adjust` so a ledger entry is created.

## Escalate when

- Provider state cannot be fetched, payment amount/currency differs, a refund is stuck, multiple captures exist, or the local database has no matching payment record.
- Do not close an issue solely because the frontend shows a success screen.

## Current limitation

This release persists issues and exposes admin resolution endpoints, but does not yet send a real PagerDuty/Slack/email alert or automatically poll Razorpay. Operations must monitor the issue endpoint until a provider-sync worker and alert integration are deployed.
