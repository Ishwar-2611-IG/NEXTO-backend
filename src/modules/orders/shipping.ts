/**
 * Shipping rules for the storefront. All monetary values are in paise.
 *
 * The UI advertises free delivery on orders above ₹999, so orders below that
 * threshold pay a flat delivery fee. Keep these values in sync with
 * `frontend/src/constants/commerce.ts`.
 */
export const FREE_SHIPPING_THRESHOLD_PAISE = 99_900;
export const STANDARD_SHIPPING_FEE_PAISE = 9_900;

/** Empty carts never pay shipping; otherwise charge a flat fee below the threshold. */
export function calculateShippingFee(subtotalPaise: number): number {
  if (!Number.isFinite(subtotalPaise) || subtotalPaise <= 0) return 0;
  return subtotalPaise >= FREE_SHIPPING_THRESHOLD_PAISE
    ? 0
    : STANDARD_SHIPPING_FEE_PAISE;
}
