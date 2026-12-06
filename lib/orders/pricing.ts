import type { SettingsDoc } from '@/lib/db/types'

export const MAX_ORDER_TOTAL_CENTS = 99_999_999 // Stripe's upper bound for a single charge amount

/** Shipping charged online, in cents. "arrange" and "free" never add a charge. */
export function computeShipping(shipping: Pick<SettingsDoc['shipping'], 'mode' | 'flatRateCents' | 'freeOverCents'>, subtotal: number): number {
  if (shipping.mode !== 'flat') return 0
  if (shipping.freeOverCents !== null && subtotal >= shipping.freeOverCents) return 0
  return shipping.flatRateCents
}
