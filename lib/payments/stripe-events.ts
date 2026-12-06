import 'server-only'
import { ObjectId } from 'mongodb'
import type Stripe from 'stripe'
import type { Collections } from '@/lib/db/collections'
import type { Actor, OrderDoc } from '@/lib/db/types'
import { isObjectIdString } from '@/lib/http'

// The Stripe webhook is the ONLY code path that can mark an order paid, failed,
// expired or refunded. Every handler is idempotent: it uses conditional updates
// that can only succeed once, on top of the event-level claim below.

const STRIPE: Actor = { type: 'stripe' }
const LOCK_TIMEOUT_MS = 2 * 60 * 1000

export type EventResult = 'processed' | 'duplicate' | 'in_progress'

function isDuplicateKey(error: unknown) {
  return typeof error === 'object' && error !== null && (error as { code?: number }).code === 11000
}

const idOf = (value: string | { id: string } | null | undefined) => (typeof value === 'string' ? value : value?.id ?? null)

/**
 * Claims the event id (unique), dispatches it, then marks it processed.
 *  - Already processed  -> "duplicate" (acknowledge, do nothing).
 *  - Being processed by another request -> "in_progress" (ask Stripe to retry later).
 *  - Handler throws -> claim is released as "failed" and the error propagates so Stripe retries.
 */
export async function processStripeEvent(c: Collections, event: Stripe.Event): Promise<EventResult> {
  const now = new Date()
  try {
    await c.stripeEvents.insertOne({ _id: event.id, type: event.type, status: 'processing', receivedAt: now, lockedAt: now, processedAt: null, error: null })
  } catch (error) {
    if (!isDuplicateKey(error)) throw error
    const existing = await c.stripeEvents.findOne({ _id: event.id })
    if (existing?.status === 'processed') return 'duplicate'
    // Re-take a failed claim, or one abandoned by a crashed request, atomically.
    const claimed = await c.stripeEvents.findOneAndUpdate(
      { _id: event.id, $or: [{ status: 'failed' }, { status: 'processing', lockedAt: { $lt: new Date(Date.now() - LOCK_TIMEOUT_MS) } }] },
      { $set: { status: 'processing', lockedAt: new Date(), error: null } },
    )
    if (!claimed) return 'in_progress'
  }

  try {
    await dispatch(c, event)
    await c.stripeEvents.updateOne({ _id: event.id }, { $set: { status: 'processed', processedAt: new Date() } })
    return 'processed'
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 300) : 'Unknown error'
    await c.stripeEvents.updateOne({ _id: event.id }, { $set: { status: 'failed', error: message } })
    throw error
  }
}

async function dispatch(c: Collections, event: Stripe.Event) {
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
      return handleCheckoutCompleted(c, event.data.object as Stripe.Checkout.Session)
    case 'checkout.session.async_payment_failed':
      return closeUnpaidOrder(c, event.data.object as Stripe.Checkout.Session, 'failed', 'Payment failed to clear.')
    case 'checkout.session.expired':
      return closeUnpaidOrder(c, event.data.object as Stripe.Checkout.Session, 'expired', 'Checkout expired without payment.')
    case 'payment_intent.payment_failed':
      return notePaymentAttemptFailed(c, event.data.object as Stripe.PaymentIntent)
    case 'charge.refunded':
      return handleRefund(c, event.data.object as Stripe.Charge)
    case 'charge.dispute.created':
      return handleDispute(c, event.data.object as Stripe.Dispute)
    default:
      return // Acknowledged and recorded, nothing to do.
  }
}

function orderIdFrom(session: { metadata?: Stripe.Metadata | null; client_reference_id?: string | null }): ObjectId | null {
  const raw = session.metadata?.orderId ?? session.client_reference_id ?? ''
  return isObjectIdString(raw) ? new ObjectId(raw) : null
}

// ------------------------------------------------------------------ payment confirmed

async function handleCheckoutCompleted(c: Collections, session: Stripe.Checkout.Session) {
  const _id = orderIdFrom(session)
  if (!_id) return
  const order = await c.orders.findOne({ _id })
  if (!order) {
    console.warn('[stripe] Paid session for an unknown order:', session.id)
    return
  }
  if (order.stripe.checkoutSessionId && order.stripe.checkoutSessionId !== session.id) {
    console.warn('[stripe] Session does not belong to order:', session.id)
    return
  }

  const now = new Date()
  if (session.payment_status !== 'paid') {
    // Delayed payment method (bank debit, etc.): money has not arrived yet.
    if (session.payment_status === 'unpaid') {
      await c.orders.updateOne(
        { _id, fulfillmentStatus: 'pending_payment' },
        { $set: { updatedAt: now }, $push: { history: { at: now, kind: 'payment', message: 'Checkout completed; waiting for the payment to clear.', actor: STRIPE } } },
      )
    }
    return
  }

  // Verify what Stripe says was charged against the snapshot we stored. The client never supplies this.
  const amountMatches = session.amount_total === order.total && (session.currency ?? '').toLowerCase() === order.currency
  const paidFields = paymentFields(session)

  const confirmed = await c.orders.updateOne(
    {
      _id,
      fulfillmentStatus: 'pending_payment',
      paymentStatus: 'unpaid',
      $or: [{ 'stripe.checkoutSessionId': session.id }, { 'stripe.checkoutSessionId': null }],
    },
    {
      $set: {
        ...paidFields,
        paymentStatus: 'paid',
        fulfillmentStatus: amountMatches ? 'confirmed' : 'pending_payment',
        paidAt: now,
        updatedAt: now,
        needsReview: amountMatches
          ? null
          : `Stripe collected ${(session.amount_total ?? 0) / 100} ${session.currency?.toUpperCase()} but the order total is ${order.total / 100} ${order.currency.toUpperCase()}. Check before making.`,
      },
      $push: {
        history: {
          $each: [
            { at: now, kind: 'payment' as const, from: 'unpaid', to: 'paid', message: 'Payment verified by Stripe.', actor: STRIPE },
            ...(amountMatches ? [{ at: now, kind: 'status' as const, from: 'pending_payment', to: 'confirmed', message: 'Order confirmed automatically after payment.', actor: STRIPE }] : []),
          ],
        },
      },
    },
  )

  if (confirmed.modifiedCount === 1) {
    if (amountMatches) await adjustInventory(c, _id)
    return
  }

  // Not pending any more. If it was cancelled before the money arrived, record the late payment for a human.
  // Otherwise the order is already paid: a replay, and nothing to do.
  await c.orders.updateOne(
    { _id, fulfillmentStatus: 'cancelled', paymentStatus: { $in: ['unpaid', 'expired', 'failed'] } },
    {
      $set: {
        ...paidFields,
        paymentStatus: 'paid',
        paidAt: now,
        updatedAt: now,
        needsReview: 'Payment arrived after this order was cancelled. Refund it in Stripe unless you will still make it.',
      },
      $push: { history: { at: now, kind: 'payment', from: order.paymentStatus, to: 'paid', message: 'Payment received after the order was cancelled.', actor: STRIPE } },
    },
  )
}

function paymentFields(session: Stripe.Checkout.Session): Record<string, unknown> {
  const loose = session as unknown as {
    collected_information?: { shipping_details?: { name?: string | null; address?: Stripe.Address | null } | null } | null
    shipping_details?: { name?: string | null; address?: Stripe.Address | null } | null
  }
  const shipping = loose.collected_information?.shipping_details ?? loose.shipping_details ?? null
  const address = shipping?.address ?? null
  const note = session.custom_fields?.find((field) => field.key === 'order_note')?.text?.value?.trim() || null
  return {
    customer: {
      name: session.customer_details?.name ?? shipping?.name ?? null,
      email: session.customer_details?.email ?? null,
      phone: session.customer_details?.phone ?? null,
    },
    shippingAddress: address
      ? {
          name: shipping?.name ?? session.customer_details?.name ?? null,
          line1: address.line1 ?? null,
          line2: address.line2 ?? null,
          city: address.city ?? null,
          state: address.state ?? null,
          postalCode: address.postal_code ?? null,
          country: address.country ?? null,
        }
      : null,
    customerNote: note,
    'stripe.checkoutSessionId': session.id,
    'stripe.paymentIntentId': idOf(session.payment_intent),
    'stripe.customerId': idOf(session.customer),
  }
}

/** Takes stock for tracked in-stock pieces exactly once per order. */
async function adjustInventory(c: Collections, orderId: ObjectId) {
  const claimed = await c.orders.findOneAndUpdate({ _id: orderId, paymentStatus: 'paid', inventoryAdjusted: false }, { $set: { inventoryAdjusted: true } })
  if (!claimed) return
  const shortages: string[] = []
  for (const item of claimed.items) {
    const product = await c.products.findOne({ slug: item.productId })
    if (!product || product.availability !== 'in-stock' || product.inventory === null) continue
    const taken = await c.products.updateOne({ slug: item.productId, inventory: { $gte: item.quantity } }, { $inc: { inventory: -item.quantity }, $set: { updatedAt: new Date() } })
    if (taken.modifiedCount === 0) {
      await c.products.updateOne({ slug: item.productId }, { $set: { inventory: 0, updatedAt: new Date() } })
      shortages.push(item.name)
    }
  }
  if (shortages.length) {
    await c.orders.updateOne({ _id: orderId }, { $set: { needsReview: `Stock ran short for: ${shortages.join(', ')}. Contact the customer if needed.` } })
  }
}

// ------------------------------------------------------------------ expired / failed

async function closeUnpaidOrder(c: Collections, session: Stripe.Checkout.Session, paymentStatus: 'failed' | 'expired', message: string) {
  const _id = orderIdFrom(session)
  if (!_id) return
  const now = new Date()
  // Conditional on "still pending and unpaid": a paid order is never cancelled by a late expiry event.
  await c.orders.updateOne(
    { _id, fulfillmentStatus: 'pending_payment', paymentStatus: 'unpaid', $or: [{ 'stripe.checkoutSessionId': session.id }, { 'stripe.checkoutSessionId': null }] },
    {
      $set: { fulfillmentStatus: 'cancelled', paymentStatus, updatedAt: now },
      $push: { history: { at: now, kind: 'payment', from: 'pending_payment', to: 'cancelled', message, actor: STRIPE } },
    },
  )
}

async function notePaymentAttemptFailed(c: Collections, intent: Stripe.PaymentIntent) {
  const raw = intent.metadata?.orderId ?? ''
  if (!isObjectIdString(raw)) return
  const now = new Date()
  const reason = intent.last_payment_error?.decline_code ?? intent.last_payment_error?.code ?? 'declined'
  // The customer may retry inside the same checkout, so the order stays pending; we only record the attempt.
  await c.orders.updateOne(
    { _id: new ObjectId(raw), fulfillmentStatus: 'pending_payment' },
    { $set: { updatedAt: now }, $push: { history: { at: now, kind: 'payment', message: `A payment attempt failed (${reason}). The customer can retry until checkout expires.`, actor: STRIPE } } },
  )
}

// ------------------------------------------------------------------ refunds and disputes

async function findOrderForCharge(c: Collections, paymentIntent: string | null, metadataOrderId?: string): Promise<OrderDoc | null> {
  if (paymentIntent) {
    const byIntent = await c.orders.findOne({ 'stripe.paymentIntentId': paymentIntent })
    if (byIntent) return byIntent
  }
  if (metadataOrderId && isObjectIdString(metadataOrderId)) return c.orders.findOne({ _id: new ObjectId(metadataOrderId) })
  return null
}

async function handleRefund(c: Collections, charge: Stripe.Charge) {
  const order = await findOrderForCharge(c, idOf(charge.payment_intent), charge.metadata?.orderId)
  if (!order) return
  const refunded = charge.amount_refunded
  const full = charge.refunded || refunded >= charge.amount
  const now = new Date()
  // Absolute values + "changed" filter make replays no-ops.
  await c.orders.updateOne(
    { _id: order._id, refundedAmount: { $ne: refunded } },
    {
      $set: {
        refundedAmount: refunded,
        paymentStatus: full ? 'refunded' : 'partially_refunded',
        ...(full ? { fulfillmentStatus: 'refunded' as const, needsReview: null } : {}),
        'stripe.chargeId': charge.id,
        updatedAt: now,
      },
      $push: {
        history: {
          $each: [
            { at: now, kind: 'payment' as const, from: order.paymentStatus, to: full ? 'refunded' : 'partially_refunded', message: `${full ? 'Full' : 'Partial'} refund of ${refunded / 100} ${order.currency.toUpperCase()} recorded from Stripe.`, actor: STRIPE },
            ...(full && order.fulfillmentStatus !== 'refunded'
              ? [{ at: now, kind: 'status' as const, from: order.fulfillmentStatus, to: 'refunded', message: 'Order marked refunded.', actor: STRIPE }]
              : []),
          ],
        },
      },
    },
  )
}

async function handleDispute(c: Collections, dispute: Stripe.Dispute) {
  const order = await findOrderForCharge(c, idOf(dispute.payment_intent), undefined)
  if (!order) return
  const now = new Date()
  await c.orders.updateOne(
    { _id: order._id },
    {
      $set: { needsReview: 'A payment dispute was opened. Respond to it in the Stripe dashboard.', updatedAt: now },
      $push: { history: { at: now, kind: 'payment', message: `Dispute opened (${dispute.reason}).`, actor: STRIPE } },
    },
  )
}
