import type { ObjectId } from 'mongodb'

// ---------- shared ----------
export type Actor = { type: 'admin' | 'system' | 'stripe' | 'customer'; id?: string; email?: string }

// ---------- orders ----------
// Fulfillment status and payment status are tracked separately on purpose:
// "cancelled" and "refunded" describe what happened to the order, while
// paymentStatus describes the money.
export const FULFILLMENT_STATUSES = [
  'pending_payment',
  'confirmed',
  'making',
  'ready_to_ship',
  'shipped',
  'delivered',
  'cancelled',
  'refunded',
] as const
export type FulfillmentStatus = (typeof FULFILLMENT_STATUSES)[number]

export const PAYMENT_STATUSES = ['unpaid', 'paid', 'failed', 'expired', 'partially_refunded', 'refunded'] as const
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number]

/** Immutable price snapshot: copied from the catalog when the order is created and never recomputed. */
export type OrderItem = {
  productId: string
  name: string
  description: string
  selections: Record<string, string>
  unitAmount: number
  quantity: number
  lineTotal: number
  currency: string
}

export type OrderHistoryEntry = {
  at: Date
  kind: 'created' | 'status' | 'payment' | 'note' | 'tracking' | 'system'
  from?: string
  to?: string
  message: string
  actor: Actor
}

export type OrderDoc = {
  _id: ObjectId
  orderNumber: string
  fulfillmentStatus: FulfillmentStatus
  paymentStatus: PaymentStatus
  items: OrderItem[]
  currency: string
  subtotal: number
  shipping: number
  discount: number
  total: number
  customer: { name: string | null; email: string | null; phone: string | null }
  shippingAddress: {
    name: string | null
    line1: string | null
    line2: string | null
    city: string | null
    state: string | null
    postalCode: string | null
    country: string | null
  } | null
  customerNote: string | null
  stripe: {
    checkoutSessionId: string | null
    paymentIntentId: string | null
    chargeId: string | null
    customerId: string | null
  }
  /** Prevents duplicate pending orders for the same bag from the same browser. */
  dedupeKey: string
  checkoutExpiresAt: Date
  tracking: { carrier: string | null; trackingNumber: string | null; trackingUrl: string | null } | null
  internalNotes: { id: string; text: string; by: string; at: Date }[]
  history: OrderHistoryEntry[]
  refundedAmount: number
  /** Set when a human should look at the order (amount mismatch, dispute, cancelled-but-paid...). */
  needsReview: string | null
  inventoryAdjusted: boolean
  createdAt: Date
  updatedAt: Date
  paidAt: Date | null
  shippedAt: Date | null
  deliveredAt: Date | null
}

// ---------- products ----------
export type ProductOptionDoc = { name: string; values: string[] }
export type ProductDoc = {
  _id: ObjectId
  /** Public id used in URLs and carts. Immutable once created. */
  slug: string
  name: string
  description: string
  details: string
  /** Ordered images. The first one is the primary image. */
  images: string[]
  imageAlt: string
  priceInCents: number
  currency: string
  category: string
  featured: boolean
  status: 'published' | 'draft'
  colors: string[]
  options: ProductOptionDoc[]
  availability: 'made-to-order' | 'in-stock' | 'sold-out'
  /** null = not tracked. Only meaningful for in-stock pieces. */
  inventory: number | null
  productionTime: string
  materials: string[]
  dimensions: string
  care: string[]
  sortOrder: number
  legacySource: string | null
  createdAt: Date
  updatedAt: Date
  updatedBy: string | null
}

// ---------- custom requests ----------
export const CUSTOM_REQUEST_STATUSES = ['new', 'reviewing', 'quoted', 'accepted', 'declined', 'completed', 'closed'] as const
export type CustomRequestStatus = (typeof CUSTOM_REQUEST_STATUSES)[number]

export type CustomRequestDoc = {
  _id: ObjectId
  name: string
  email: string | null
  phone: string | null
  description: string
  preferredColors: string
  size: string
  occasion: string
  notes: string
  /** Private upload; only reachable through the authenticated admin media route. */
  referenceImageId: string | null
  status: CustomRequestStatus
  internalNotes: { id: string; text: string; by: string; at: Date }[]
  history: { at: Date; from?: string; to?: string; message: string; actor: Actor }[]
  createdAt: Date
  updatedAt: Date
}

// ---------- settings ----------
export type SettingsDoc = {
  _id: 'store'
  currency: string
  contactEmail: string
  whatsappNumber: string
  location: string
  announcement: { enabled: boolean; text: string }
  store: { open: boolean; closedMessage: string }
  shipping: {
    mode: 'arrange' | 'flat' | 'free'
    flatRateCents: number
    freeOverCents: number | null
    allowedCountries: string[]
    note: string
  }
  customOrders: { open: boolean; note: string }
  productionEstimate: string
  social: { instagram: string; facebook: string; tiktok: string; pinterest: string; youtube: string }
  categories: string[]
  updatedAt: Date
  updatedBy: string | null
}

// ---------- auth ----------
export type AdminUserDoc = {
  _id: ObjectId
  email: string
  name: string
  passwordHash: string
  createdAt: Date
  updatedAt: Date
  lastLoginAt: Date | null
}

export type AdminSessionDoc = {
  /** SHA-256 of the cookie token. The raw token is never stored. */
  _id: string
  adminId: ObjectId
  createdAt: Date
  lastSeenAt: Date
  expiresAt: Date
}

export type StripeEventDoc = {
  _id: string
  type: string
  status: 'processing' | 'processed' | 'failed'
  receivedAt: Date
  lockedAt: Date
  processedAt: Date | null
  error: string | null
}
