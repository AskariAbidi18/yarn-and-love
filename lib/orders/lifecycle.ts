// Pure order lifecycle rules. No server imports, so the admin UI can reuse them
// to show only the transitions that will actually be accepted.
import type { FulfillmentStatus, PaymentStatus } from '@/lib/db/types'

export const FULFILLMENT_LABELS: Record<FulfillmentStatus, string> = {
  pending_payment: 'Pending payment',
  confirmed: 'Confirmed',
  making: 'Making',
  ready_to_ship: 'Ready to ship',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
}

export const PAYMENT_LABELS: Record<PaymentStatus, string> = {
  unpaid: 'Unpaid',
  paid: 'Paid',
  failed: 'Payment failed',
  expired: 'Checkout expired',
  partially_refunded: 'Partially refunded',
  refunded: 'Refunded',
}

/** Moves an admin may make by hand. */
const ADMIN_TRANSITIONS: Record<FulfillmentStatus, FulfillmentStatus[]> = {
  pending_payment: ['cancelled'],
  confirmed: ['making', 'cancelled'],
  making: ['ready_to_ship', 'cancelled'],
  ready_to_ship: ['shipped', 'making', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
  refunded: [],
}

export type TransitionActor = 'admin' | 'system'
type Snapshot = { fulfillmentStatus: FulfillmentStatus; paymentStatus: PaymentStatus }

const PAID_STATES: PaymentStatus[] = ['paid', 'partially_refunded']

/**
 * Statuses the actor may move the order to.
 *  - Only verified payment (the Stripe webhook = "system") can move an order out of "pending payment".
 *    The one exception: an admin may confirm an order whose payment is already recorded as paid
 *    (needed when the webhook flagged an amount mismatch for review).
 *  - "Refunded" is driven by Stripe refund events, never set by hand.
 *  - Cancelled and refunded are terminal for admins.
 */
export function allowedNextStatuses(order: Snapshot, actor: TransitionActor): FulfillmentStatus[] {
  if (actor === 'system') {
    const from = order.fulfillmentStatus
    if (from === 'pending_payment') return ['confirmed', 'cancelled']
    if (from === 'refunded') return []
    return [...new Set<FulfillmentStatus>([...ADMIN_TRANSITIONS[from], 'refunded'])]
  }
  const next = [...ADMIN_TRANSITIONS[order.fulfillmentStatus]]
  if (order.fulfillmentStatus === 'pending_payment' && order.paymentStatus === 'paid') next.unshift('confirmed')
  // Production and shipping states require money in hand.
  return next.filter((status) => status === 'cancelled' || status === 'confirmed' || PAID_STATES.includes(order.paymentStatus))
}

export function canTransition(order: Snapshot, to: FulfillmentStatus, actor: TransitionActor) {
  return allowedNextStatuses(order, actor).includes(to)
}

export function describeBlockedTransition(order: Snapshot, to: FulfillmentStatus): string {
  const from = FULFILLMENT_LABELS[order.fulfillmentStatus]
  if (to === 'refunded') return 'Refunds are recorded automatically when a refund is issued in Stripe.'
  if (order.fulfillmentStatus === 'pending_payment' && to !== 'cancelled') return 'This order has no verified payment yet.'
  return `An order that is "${from}" cannot be moved to "${FULFILLMENT_LABELS[to]}".`
}
