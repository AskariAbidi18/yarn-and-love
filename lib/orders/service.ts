import 'server-only'
import { randomUUID } from 'node:crypto'
import { ObjectId, type Filter, type Sort } from 'mongodb'
import { z } from 'zod'
import type { Collections } from '@/lib/db/collections'
import { FULFILLMENT_STATUSES, PAYMENT_STATUSES, type Actor, type FulfillmentStatus, type OrderDoc } from '@/lib/db/types'
import { HttpError, escapeRegex, isObjectIdString } from '@/lib/http'
import { getStripe } from '@/lib/stripe'
import { moneyCell, toCsv } from '@/lib/orders/csv'
import { canTransition, describeBlockedTransition, FULFILLMENT_LABELS } from '@/lib/orders/lifecycle'
import { selectionLabel } from '@/lib/store'

export const PAGE_SIZE = 25
export const EXPORT_LIMIT = 5000

// ---------------------------------------------------------------- filters

export const orderFiltersSchema = z.object({
  q: z.string().trim().max(80).optional(),
  status: z.enum(FULFILLMENT_STATUSES).optional(),
  payment: z.enum(PAYMENT_STATUSES).optional(),
  scope: z.enum(['placed', 'all']).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  sort: z.enum(['newest', 'oldest', 'total_desc', 'total_asc']).optional(),
  page: z.coerce.number().int().min(1).max(10_000).optional(),
})
export type OrderFilters = z.infer<typeof orderFiltersSchema>

/** Parses loose query-string input (empty strings become "not set"); invalid values are dropped, never trusted. */
export function parseOrderFilters(input: Record<string, string | string[] | undefined>): OrderFilters {
  const flat: Record<string, string> = {}
  for (const [key, value] of Object.entries(input)) {
    const single = Array.isArray(value) ? value[0] : value
    if (single !== undefined && single !== '') flat[key] = single
  }
  const parsed = orderFiltersSchema.safeParse(flat)
  if (parsed.success) return parsed.data
  // Keep whichever fields are individually valid.
  const kept: Record<string, string> = {}
  for (const [key, value] of Object.entries(flat)) {
    if (orderFiltersSchema.safeParse({ [key]: value }).success) kept[key] = value
  }
  return orderFiltersSchema.parse(kept)
}

function dayStart(day: string) {
  return new Date(`${day}T00:00:00.000Z`)
}
function dayEnd(day: string) {
  return new Date(`${day}T23:59:59.999Z`)
}

export function buildOrderQuery(filters: OrderFilters): Filter<OrderDoc> {
  const and: Filter<OrderDoc>[] = []
  if (filters.status) and.push({ fulfillmentStatus: filters.status })
  if (filters.payment) and.push({ paymentStatus: filters.payment })

  // By default only orders that were actually paid for; abandoned checkouts are a filter away.
  const unpaidView = filters.status === 'pending_payment' || (filters.payment !== undefined && ['unpaid', 'expired', 'failed'].includes(filters.payment))
  if (filters.scope !== 'all' && !unpaidView) and.push({ paidAt: { $ne: null } })

  if (filters.from && !Number.isNaN(dayStart(filters.from).getTime())) and.push({ createdAt: { $gte: dayStart(filters.from) } })
  if (filters.to && !Number.isNaN(dayEnd(filters.to).getTime())) and.push({ createdAt: { $lte: dayEnd(filters.to) } })

  const q = filters.q?.trim()
  if (q) {
    const orderNumber = /^(?:yl-?)?(\d{3,8})$/i.exec(q)
    const or: Filter<OrderDoc>[] = []
    if (orderNumber) or.push({ orderNumber: `YL-${orderNumber[1]}` })
    if (isObjectIdString(q)) or.push({ _id: new ObjectId(q) })
    const pattern = new RegExp(escapeRegex(q), 'i') // escaped: user input is never used as a raw regex
    or.push(
      { 'customer.name': pattern },
      { 'customer.email': pattern },
      { 'customer.phone': pattern },
      { orderNumber: pattern },
      { 'stripe.checkoutSessionId': pattern },
      { 'stripe.paymentIntentId': pattern },
      { 'items.name': pattern },
    )
    and.push({ $or: or })
  }
  return and.length ? { $and: and } : {}
}

function sortFor(sort: OrderFilters['sort']): Sort {
  switch (sort) {
    case 'oldest':
      return { createdAt: 1, _id: 1 }
    case 'total_desc':
      return { total: -1, createdAt: -1 }
    case 'total_asc':
      return { total: 1, createdAt: -1 }
    default:
      return { createdAt: -1, _id: -1 }
  }
}

// ---------------------------------------------------------------- views

/** JSON-safe order for server components and APIs (ObjectIds and Dates become strings). */
export type OrderView = Omit<OrderDoc, '_id' | 'createdAt' | 'updatedAt' | 'paidAt' | 'shippedAt' | 'deliveredAt' | 'history' | 'internalNotes' | 'checkoutExpiresAt' | 'dedupeKey'> & {
  id: string
  createdAt: string
  updatedAt: string
  paidAt: string | null
  shippedAt: string | null
  deliveredAt: string | null
  history: (Omit<OrderDoc['history'][number], 'at'> & { at: string })[]
  internalNotes: (Omit<OrderDoc['internalNotes'][number], 'at'> & { at: string })[]
}

export function toOrderView(order: OrderDoc): OrderView {
  const { _id, createdAt, updatedAt, paidAt, shippedAt, deliveredAt, history, internalNotes, checkoutExpiresAt, dedupeKey, ...rest } = order
  void checkoutExpiresAt
  void dedupeKey
  return {
    ...rest,
    id: _id.toHexString(),
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
    paidAt: paidAt?.toISOString() ?? null,
    shippedAt: shippedAt?.toISOString() ?? null,
    deliveredAt: deliveredAt?.toISOString() ?? null,
    history: history.map((entry) => ({ ...entry, at: entry.at.toISOString() })),
    internalNotes: internalNotes.map((note) => ({ ...note, at: note.at.toISOString() })),
  }
}

export async function listOrders(c: Collections, filters: OrderFilters) {
  const query = buildOrderQuery(filters)
  const page = filters.page ?? 1
  const [total, docs] = await Promise.all([
    c.orders.countDocuments(query),
    c.orders
      .find(query, { projection: { history: 0, internalNotes: 0 } })
      .sort(sortFor(filters.sort))
      .skip((page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE)
      .toArray(),
  ])
  return {
    total,
    page,
    pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    // history/internalNotes were excluded from the projection; give the view empty arrays.
    orders: docs.map((doc) => toOrderView({ ...doc, history: [], internalNotes: [] })),
  }
}

export async function getOrder(c: Collections, id: string): Promise<OrderView | null> {
  if (!isObjectIdString(id)) return null
  const doc = await c.orders.findOne({ _id: new ObjectId(id) })
  return doc ? toOrderView(doc) : null
}

// ---------------------------------------------------------------- mutations

function adminActor(admin: { id: string; email: string }): Actor {
  return { type: 'admin', id: admin.id, email: admin.email }
}

export async function changeFulfillmentStatus(c: Collections, id: string, to: FulfillmentStatus, admin: { id: string; email: string }) {
  if (!isObjectIdString(id)) throw new HttpError(404, 'Order not found.')
  const _id = new ObjectId(id)
  const order = await c.orders.findOne({ _id })
  if (!order) throw new HttpError(404, 'Order not found.')
  if (!canTransition(order, to, 'admin')) throw new HttpError(409, describeBlockedTransition(order, to), 'invalid_transition')

  // A cancelled unpaid order must not stay payable on Stripe's side.
  if (to === 'cancelled' && order.fulfillmentStatus === 'pending_payment' && order.stripe.checkoutSessionId) {
    try {
      await getStripe().checkout.sessions.expire(order.stripe.checkoutSessionId)
    } catch (error) {
      console.warn('[orders] Could not expire the Stripe session:', error instanceof Error ? error.message : 'Unknown error')
    }
  }

  const now = new Date()
  const set: Record<string, unknown> = { fulfillmentStatus: to, updatedAt: now }
  if (to === 'shipped') set.shippedAt = now
  if (to === 'delivered') set.deliveredAt = now
  if (to === 'cancelled' && order.paymentStatus === 'paid') set.needsReview = 'Cancelled after payment. Issue the refund in Stripe.'

  // The expected current status in the filter makes concurrent edits safe: the second one fails cleanly.
  const updated = await c.orders.findOneAndUpdate(
    { _id, fulfillmentStatus: order.fulfillmentStatus },
    {
      $set: set,
      $push: {
        history: {
          at: now,
          kind: 'status',
          from: order.fulfillmentStatus,
          to,
          message: `Status changed from ${FULFILLMENT_LABELS[order.fulfillmentStatus]} to ${FULFILLMENT_LABELS[to]}.`,
          actor: adminActor(admin),
        },
      },
    },
    { returnDocument: 'after' },
  )
  if (!updated) throw new HttpError(409, 'This order was just changed by someone else. Reload and try again.', 'conflict')
  return toOrderView(updated)
}

export const noteSchema = z.object({ text: z.string().trim().min(1, 'Write a note first.').max(2000) })

export async function addInternalNote(c: Collections, id: string, text: string, admin: { id: string; email: string }) {
  if (!isObjectIdString(id)) throw new HttpError(404, 'Order not found.')
  const now = new Date()
  const updated = await c.orders.findOneAndUpdate(
    { _id: new ObjectId(id) },
    {
      $set: { updatedAt: now },
      $push: {
        internalNotes: { id: randomUUID(), text, by: admin.email, at: now },
        history: { at: now, kind: 'note', message: 'Internal note added.', actor: adminActor(admin) },
      },
    },
    { returnDocument: 'after' },
  )
  if (!updated) throw new HttpError(404, 'Order not found.')
  return toOrderView(updated)
}

const optionalText = (max: number) => z.string().trim().max(max).default('').transform((v) => (v === '' ? null : v))
export const trackingSchema = z.object({
  carrier: optionalText(80),
  trackingNumber: optionalText(120),
  trackingUrl: z
    .string()
    .trim()
    .max(500)
    .default('')
    .refine((v) => v === '' || /^https:\/\/[^\s]+$/i.test(v), 'Tracking link must start with https://')
    .transform((v) => (v === '' ? null : v)),
})

export async function setTracking(c: Collections, id: string, input: z.infer<typeof trackingSchema>, admin: { id: string; email: string }) {
  if (!isObjectIdString(id)) throw new HttpError(404, 'Order not found.')
  const _id = new ObjectId(id)
  const order = await c.orders.findOne({ _id })
  if (!order) throw new HttpError(404, 'Order not found.')
  if (order.paymentStatus !== 'paid' && order.paymentStatus !== 'partially_refunded') {
    throw new HttpError(409, 'Tracking can only be added to paid orders.')
  }
  const empty = !input.carrier && !input.trackingNumber && !input.trackingUrl
  const now = new Date()
  const updated = await c.orders.findOneAndUpdate(
    { _id },
    {
      $set: { tracking: empty ? null : input, updatedAt: now },
      $push: { history: { at: now, kind: 'tracking', message: empty ? 'Tracking information removed.' : `Tracking updated${input.trackingNumber ? ` (${input.trackingNumber})` : ''}.`, actor: adminActor(admin) } },
    },
    { returnDocument: 'after' },
  )
  return toOrderView(updated!)
}

// ---------------------------------------------------------------- CSV export

export async function exportOrdersCsv(c: Collections, filters: OrderFilters): Promise<string> {
  const docs = await c.orders.find(buildOrderQuery(filters)).sort(sortFor(filters.sort)).limit(EXPORT_LIMIT).toArray()
  const header = [
    'Order', 'Created (UTC)', 'Fulfillment status', 'Payment status', 'Customer', 'Email', 'Phone', 'Shipping address',
    'Items', 'Subtotal', 'Shipping', 'Discount', 'Total', 'Currency', 'Refunded', 'Carrier', 'Tracking number',
    'Stripe checkout session', 'Stripe payment intent', 'Customer note', 'Internal notes',
  ]
  const rows = docs.map((order) => {
    const address = order.shippingAddress
    const addressLine = address ? [address.name, address.line1, address.line2, address.city, address.state, address.postalCode, address.country].filter(Boolean).join(', ') : ''
    const items = order.items
      .map((item) => `${item.quantity} x ${item.name}${Object.keys(item.selections).length ? ` (${selectionLabel(item.selections)})` : ''} @ ${moneyCell(item.unitAmount)}`)
      .join('; ')
    return [
      order.orderNumber,
      order.createdAt.toISOString(),
      FULFILLMENT_LABELS[order.fulfillmentStatus],
      order.paymentStatus,
      order.customer.name ?? '',
      order.customer.email ?? '',
      order.customer.phone ?? '',
      addressLine,
      items,
      moneyCell(order.subtotal),
      moneyCell(order.shipping),
      moneyCell(order.discount),
      moneyCell(order.total),
      order.currency.toUpperCase(),
      moneyCell(order.refundedAmount),
      order.tracking?.carrier ?? '',
      order.tracking?.trackingNumber ?? '',
      order.stripe.checkoutSessionId ?? '',
      order.stripe.paymentIntentId ?? '',
      order.customerNote ?? '',
      order.internalNotes.map((note) => note.text).join(' | '),
    ]
  })
  return toCsv(header, rows)
}

