import 'server-only'
import { createHash } from 'node:crypto'
import { ObjectId } from 'mongodb'
import { z } from 'zod'
import type { Collections } from '@/lib/db/collections'
import type { OrderDoc, OrderItem } from '@/lib/db/types'
import { HttpError } from '@/lib/http'
import { getStripe } from '@/lib/stripe'
import { loadSettings } from '@/lib/settings'
import { toStoreProduct } from '@/lib/catalog'
import { MAX_ORDER_TOTAL_CENTS, computeShipping } from '@/lib/orders/pricing'
import { lineKey, selectionLabel, validateSelections, type Selections } from '@/lib/store'

export const checkoutSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().min(1).max(120),
        quantity: z.number().int().min(1).max(10),
        selections: z.record(z.string().max(60), z.string().max(80)).optional().default({}),
      }),
    )
    .min(1)
    .max(20),
})

const CHECKOUT_LIFETIME_SECONDS = 60 * 60
const IN_FLIGHT_MS = 30_000

function isDuplicateKey(error: unknown) {
  return typeof error === 'object' && error !== null && (error as { code?: number }).code === 11000
}

export async function nextOrderNumber(c: Collections): Promise<string> {
  const counter = await c.db
    .collection<{ _id: string; seq: number }>('counters')
    .findOneAndUpdate({ _id: 'order' }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' })
  return `YL-${1000 + (counter?.seq ?? 1)}`
}

type StartInput = {
  items: z.infer<typeof checkoutSchema>['items']
  /** Random per-browser id from an httpOnly cookie; scopes duplicate protection to one shopper. */
  browserId: string
  origin: string
  now?: Date
}

/**
 * Builds an order from the catalog (never from client prices), persists it as
 * "pending payment", and opens a Stripe Checkout Session for it. Nothing here marks
 * an order paid: only the verified webhook does that.
 */
export async function startCheckout(c: Collections, input: StartInput): Promise<{ url: string; reused: boolean }> {
  const now = input.now ?? new Date()
  const settings = await loadSettings(c)
  if (!settings.store.open) {
    throw new HttpError(503, settings.store.closedMessage || 'The shop is taking a little break. Please check back soon.', 'store_closed')
  }
  if (settings.shipping.allowedCountries.length === 0) {
    throw new HttpError(503, "Online checkout isn't switched on yet. Please get in touch to place your order.", 'checkout_not_configured')
  }

  // ---- 1. Resolve every line against the live catalog ----
  const slugs = [...new Set(input.items.map((item) => item.productId))]
  const docs = await c.products.find({ slug: { $in: slugs }, status: 'published' }).toArray()
  const bySlug = new Map(docs.map((doc) => [doc.slug, doc]))

  const lines = new Map<string, { slug: string; selections: Selections; quantity: number }>()
  for (const item of input.items) {
    const doc = bySlug.get(item.productId)
    if (!doc || toStoreProduct(doc).availability === 'sold-out' || !Number.isSafeInteger(doc.priceInCents) || doc.priceInCents <= 0) {
      throw new HttpError(400, 'One of those pieces is no longer available. Please refresh the shop.')
    }
    const selections = validateSelections(doc, item.selections)
    if (!selections) throw new HttpError(400, 'Please check the options chosen for the pieces in your bag.')
    const key = lineKey(doc.slug, selections)
    const existing = lines.get(key)
    lines.set(key, { slug: doc.slug, selections, quantity: (existing?.quantity ?? 0) + item.quantity })
  }
  if ([...lines.values()].some((line) => line.quantity > 10)) throw new HttpError(400, 'Please keep each little treasure to 10 or fewer.')

  // Tracked stock: a shopper cannot order more than is left.
  const perProduct = new Map<string, number>()
  for (const line of lines.values()) perProduct.set(line.slug, (perProduct.get(line.slug) ?? 0) + line.quantity)
  for (const [slug, quantity] of perProduct) {
    const doc = bySlug.get(slug)!
    if (doc.availability === 'in-stock' && doc.inventory !== null && quantity > doc.inventory) {
      throw new HttpError(400, `Only ${doc.inventory} of "${doc.name}" ${doc.inventory === 1 ? 'is' : 'are'} left. Please adjust your bag.`)
    }
  }

  // ---- 2. Immutable snapshot: name, options, unit price and totals are frozen on the order ----
  const items: OrderItem[] = [...lines.values()].map((line) => {
    const doc = bySlug.get(line.slug)!
    return {
      productId: doc.slug,
      name: doc.name,
      description: doc.description || doc.name,
      selections: line.selections,
      unitAmount: doc.priceInCents,
      quantity: line.quantity,
      lineTotal: doc.priceInCents * line.quantity,
      currency: doc.currency,
    }
  })
  const currency = items[0].currency
  if (items.some((item) => item.currency !== currency)) {
    throw new HttpError(400, 'Your bag contains different currencies. Please check out one currency at a time.')
  }
  const subtotal = items.reduce((sum, item) => sum + item.lineTotal, 0)
  const shipping = computeShipping(settings.shipping, subtotal)
  const discount = 0
  const total = subtotal + shipping - discount
  if (total <= 0 || total > MAX_ORDER_TOTAL_CENTS) throw new HttpError(400, 'That bag total cannot be processed. Please adjust your bag.')

  // ---- 3. Duplicate protection: one open checkout per shopper per bag ----
  const stripe = getStripe()
  const fingerprint = [...lines.keys()].sort().map((key) => `${key}#${lines.get(key)!.quantity}`).join(';')
  const dedupeKey = createHash('sha256').update(`${input.browserId}|${currency}|${total}|${fingerprint}`).digest('hex')

  const existing = await c.orders.findOne({ dedupeKey, fulfillmentStatus: 'pending_payment' })
  if (existing) {
    const sessionId = existing.stripe.checkoutSessionId
    if (!sessionId) {
      if (now.getTime() - existing.createdAt.getTime() < IN_FLIGHT_MS) {
        throw new HttpError(409, 'Your checkout is already being prepared. Please try again in a moment.')
      }
    } else {
      try {
        const session = await stripe.checkout.sessions.retrieve(sessionId)
        if (session.status === 'complete') throw new HttpError(409, 'Your payment is being confirmed. Please check your email or message us shortly.')
        if (session.status === 'open' && session.url) return { url: session.url, reused: true }
      } catch (error) {
        if (error instanceof HttpError) throw error
        // Stripe could not tell us; fall through and retire the stale order below.
      }
      try {
        await stripe.checkout.sessions.expire(sessionId)
      } catch {
        // Already expired or completed elsewhere.
      }
    }
    await c.orders.updateOne(
      { _id: existing._id, fulfillmentStatus: 'pending_payment', paymentStatus: 'unpaid' },
      {
        $set: { fulfillmentStatus: 'cancelled', paymentStatus: 'expired', updatedAt: now },
        $push: { history: { at: now, kind: 'system', from: 'pending_payment', to: 'cancelled', message: 'Replaced by a newer checkout for the same bag.', actor: { type: 'system' } } },
      },
    )
  }

  // ---- 4. Persist the order before talking to Stripe ----
  const orderId = new ObjectId()
  const order: OrderDoc = {
    _id: orderId,
    orderNumber: await nextOrderNumber(c),
    fulfillmentStatus: 'pending_payment',
    paymentStatus: 'unpaid',
    items,
    currency,
    subtotal,
    shipping,
    discount,
    total,
    customer: { name: null, email: null, phone: null },
    shippingAddress: null,
    customerNote: null,
    stripe: { checkoutSessionId: null, paymentIntentId: null, chargeId: null, customerId: null },
    dedupeKey,
    checkoutExpiresAt: new Date(now.getTime() + CHECKOUT_LIFETIME_SECONDS * 1000),
    tracking: null,
    internalNotes: [],
    history: [{ at: now, kind: 'created', to: 'pending_payment', message: 'Checkout started.', actor: { type: 'customer' } }],
    refundedAmount: 0,
    needsReview: null,
    inventoryAdjusted: false,
    createdAt: now,
    updatedAt: now,
    paidAt: null,
    shippedAt: null,
    deliveredAt: null,
  }
  try {
    await c.orders.insertOne(order)
  } catch (error) {
    if (isDuplicateKey(error)) throw new HttpError(409, 'Your checkout is already being prepared. Please try again in a moment.')
    throw error
  }

  // ---- 5. Open the hosted Stripe Checkout ----
  try {
    const session = await stripe.checkout.sessions.create(
      {
        mode: 'payment',
        client_reference_id: orderId.toHexString(),
        line_items: items.map((item) => ({
          price_data: {
            currency: item.currency,
            product_data: {
              name: item.name,
              description: (Object.keys(item.selections).length ? `${selectionLabel(item.selections)} · ${item.description}` : item.description).slice(0, 500),
            },
            unit_amount: item.unitAmount,
          },
          quantity: item.quantity,
        })),
        // Customer details are collected by Stripe and copied to the order by the webhook.
        phone_number_collection: { enabled: true },
        shipping_address_collection: { allowed_countries: settings.shipping.allowedCountries as never },
        ...(shipping > 0
          ? { shipping_options: [{ shipping_rate_data: { type: 'fixed_amount' as const, fixed_amount: { amount: shipping, currency }, display_name: 'Shipping' } }] }
          : {}),
        custom_fields: [{ key: 'order_note', label: { type: 'custom', custom: 'Note for the maker (optional)' }, type: 'text', optional: true, text: { maximum_length: 300 } }],
        expires_at: Math.floor(now.getTime() / 1000) + CHECKOUT_LIFETIME_SECONDS,
        success_url: `${input.origin}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${input.origin}/?checkout=cancelled#shop`,
        metadata: { orderId: orderId.toHexString(), orderNumber: order.orderNumber },
        payment_intent_data: { metadata: { orderId: orderId.toHexString(), orderNumber: order.orderNumber } },
      },
      // A retried request cannot create a second session for the same order.
      { idempotencyKey: `yl-checkout-${orderId.toHexString()}` },
    )
    if (!session.url) throw new Error('Stripe did not return a hosted checkout URL')
    await c.orders.updateOne({ _id: orderId }, { $set: { 'stripe.checkoutSessionId': session.id, updatedAt: new Date() } })
    return { url: session.url, reused: false }
  } catch (error) {
    await c.orders.updateOne(
      { _id: orderId, fulfillmentStatus: 'pending_payment' },
      {
        $set: { fulfillmentStatus: 'cancelled', paymentStatus: 'failed', updatedAt: new Date() },
        $push: { history: { at: new Date(), kind: 'system', from: 'pending_payment', to: 'cancelled', message: 'Could not open Stripe Checkout.', actor: { type: 'system' } } },
      },
    )
    console.error('[checkout] Stripe session creation failed:', error instanceof Error ? error.message : 'Unknown error')
    throw new HttpError(503, 'Checkout is having a little trouble. Please try again in a moment.')
  }
}
