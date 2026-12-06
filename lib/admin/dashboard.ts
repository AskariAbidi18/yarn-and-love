import 'server-only'
import type { Collections } from '@/lib/db/collections'
import { loadSettings } from '@/lib/settings'
import { toOrderView, type OrderView } from '@/lib/orders/service'

export type DashboardMetrics = {
  totalOrders: number
  newOrders: number
  inProduction: number
  shipped: number
  delivered: number
  pendingCheckouts: number
  needsReview: number
  revenue: { currency: string; amount: number }[]
  recentOrders: OrderView[]
  activeProducts: number
  unavailableProducts: number
  draftProducts: number
  pendingCustomRequests: number
  setupWarnings: string[]
}

/** Everything on the dashboard is counted from the database at request time. */
export async function getDashboardMetrics(c: Collections): Promise<DashboardMetrics> {
  const placed = { paidAt: { $ne: null } }
  const [totalOrders, newOrders, making, ready, shipped, delivered, pendingCheckouts, needsReview, revenueRows, recent, active, soldOut, drafts, pendingCustom, settings] = await Promise.all([
    c.orders.countDocuments(placed),
    c.orders.countDocuments({ ...placed, fulfillmentStatus: 'confirmed' }),
    c.orders.countDocuments({ fulfillmentStatus: 'making' }),
    c.orders.countDocuments({ fulfillmentStatus: 'ready_to_ship' }),
    c.orders.countDocuments({ fulfillmentStatus: 'shipped' }),
    c.orders.countDocuments({ fulfillmentStatus: 'delivered' }),
    c.orders.countDocuments({ fulfillmentStatus: 'pending_payment', paymentStatus: 'unpaid' }),
    c.orders.countDocuments({ needsReview: { $ne: null } }),
    // Paid orders, net of any partial refund. Fully refunded orders are excluded.
    c.orders
      .aggregate<{ _id: string; amount: number }>([
        { $match: { paymentStatus: { $in: ['paid', 'partially_refunded'] } } },
        { $group: { _id: '$currency', amount: { $sum: { $subtract: ['$total', '$refundedAmount'] } } } },
        { $sort: { _id: 1 } },
      ])
      .toArray(),
    c.orders.find(placed, { projection: { history: 0, internalNotes: 0 } }).sort({ createdAt: -1 }).limit(8).toArray(),
    c.products.countDocuments({ status: 'published', availability: { $ne: 'sold-out' }, $nor: [{ availability: 'in-stock', inventory: 0 }] }),
    c.products.countDocuments({ status: 'published', $or: [{ availability: 'sold-out' }, { availability: 'in-stock', inventory: 0 }] }),
    c.products.countDocuments({ status: 'draft' }),
    c.customRequests.countDocuments({ status: { $in: ['new', 'reviewing'] } }),
    loadSettings(c),
  ])

  const setupWarnings: string[] = []
  if (settings.shipping.allowedCountries.length === 0) setupWarnings.push('Checkout is switched off until you choose the countries you ship to (Settings → Shipping).')
  if (!settings.contactEmail && !settings.whatsappNumber) setupWarnings.push('No contact email or WhatsApp number is set, so customers have no way to reach you from the site (Settings).')
  if (!process.env.STRIPE_SECRET_KEY) setupWarnings.push('STRIPE_SECRET_KEY is not set on this server.')
  if (!process.env.STRIPE_WEBHOOK_SECRET) setupWarnings.push('STRIPE_WEBHOOK_SECRET is not set: payments cannot be confirmed until the Stripe webhook is configured.')

  return {
    totalOrders,
    newOrders,
    inProduction: making + ready,
    shipped,
    delivered,
    pendingCheckouts,
    needsReview,
    revenue: revenueRows.map((row) => ({ currency: row._id, amount: row.amount })),
    recentOrders: recent.map((doc) => toOrderView({ ...doc, history: [], internalNotes: [] })),
    activeProducts: active,
    unavailableProducts: soldOut,
    draftProducts: drafts,
    pendingCustomRequests: pendingCustom,
    setupWarnings,
  }
}
