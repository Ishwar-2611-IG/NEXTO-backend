# Nexto backend integration checklist

Run these checks after merging the payment raw-body middleware and the latest order/payment/chat fixes.

## Build and type checks
- [ ] `npm.cmd run build`
- [ ] `npm.cmd run typecheck`
- [ ] Confirm the app starts and connects to the intended MongoDB database.

## Money and inventory
- [ ] Confirm product and order prices are stored in paise (e.g. ₹499.00 = `49900`).
- [ ] Create a Razorpay order and verify the provider amount equals the order total in paise (do not multiply by 100 again).
- [ ] A failed/expired unpaid order releases reserved stock exactly once.
- [ ] A paid/captured order never has stock restored by a delayed failure or expiry event.
- [ ] Duplicate webhook event IDs do not repeat a state change.

## Webhook security
- [ ] Raw-body middleware runs before `express.json()` for `/api/payments/webhook`.
- [ ] Missing/invalid `x-razorpay-signature` is rejected.
- [ ] A valid signed event returns HTTP 200 after successful processing.
- [ ] If processing fails, inspect logs and ensure the provider can retry safely.

## Chat permissions
- [ ] Customer can only read their own conversation and messages.
- [ ] Non-admin users cannot access admin conversation listing or assignment endpoints.
- [ ] An admin cannot close a conversation assigned to another admin.
- [ ] Closed conversations cannot be reassigned or closed a second time.

## Manual test safety
- [ ] Use Razorpay test keys and test webhook secret only.
- [ ] Do not expose secrets in screenshots, logs, or chat messages.
