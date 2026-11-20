# Unpaid Razorpay Order Expiry — Test Checklist

- [ ] Start backend with MongoDB connected and confirm there are no startup errors.
- [ ] Create a Razorpay order with an expiry in the future; confirm stock remains reserved.
- [ ] In a test database, create an unpaid Razorpay order whose `paymentExpiresAt` is in the past and whose `inventoryReleasedAt` is absent.
- [ ] Confirm the job cancels that order and restores stock exactly once.
- [ ] Confirm an order with a captured/authorized payment is not cancelled or restocked.
- [ ] Confirm a provider lookup failure leaves the order untouched for a later retry.
- [ ] Confirm a second job pass does not restore stock again.
- [ ] Confirm the MongoDB deployment supports transactions before testing stock restoration.
