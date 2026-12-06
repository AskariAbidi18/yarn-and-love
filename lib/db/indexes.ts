import type { Db, Document } from 'mongodb'
import { CUSTOM_REQUEST_STATUSES, FULFILLMENT_STATUSES, PAYMENT_STATUSES } from '@/lib/db/types'

// Indexes and server-side JSON Schema validators, applied once per process.
// Application code validates input with zod first; the validators below are a
// second line of defence so that a bug can never persist a malformed record.
// validationLevel "moderate" means documents that already violate the schema
// can still be updated, so a stricter future schema never bricks old data.

const money = { bsonType: 'number', minimum: 0 }

const validators: Record<string, Document> = {
  orders: {
    bsonType: 'object',
    required: ['orderNumber', 'fulfillmentStatus', 'paymentStatus', 'items', 'currency', 'subtotal', 'shipping', 'discount', 'total', 'createdAt'],
    properties: {
      orderNumber: { bsonType: 'string' },
      fulfillmentStatus: { enum: [...FULFILLMENT_STATUSES] },
      paymentStatus: { enum: [...PAYMENT_STATUSES] },
      items: {
        bsonType: 'array',
        minItems: 1,
        items: {
          bsonType: 'object',
          required: ['productId', 'name', 'unitAmount', 'quantity', 'lineTotal'],
          properties: { productId: { bsonType: 'string' }, name: { bsonType: 'string' }, unitAmount: money, quantity: { bsonType: 'number', minimum: 1 }, lineTotal: money },
        },
      },
      currency: { bsonType: 'string', minLength: 3, maxLength: 3 },
      subtotal: money,
      shipping: money,
      discount: money,
      total: money,
      refundedAmount: money,
      createdAt: { bsonType: 'date' },
    },
  },
  products: {
    bsonType: 'object',
    required: ['slug', 'name', 'priceInCents', 'category', 'status', 'availability', 'createdAt'],
    properties: {
      slug: { bsonType: 'string', pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$' },
      name: { bsonType: 'string', minLength: 1 },
      priceInCents: { bsonType: 'number', minimum: 1 },
      status: { enum: ['published', 'draft'] },
      availability: { enum: ['made-to-order', 'in-stock', 'sold-out'] },
      inventory: { bsonType: ['number', 'null'], minimum: 0 },
      images: { bsonType: 'array' },
      createdAt: { bsonType: 'date' },
    },
  },
  custom_requests: {
    bsonType: 'object',
    required: ['name', 'description', 'status', 'createdAt'],
    properties: {
      name: { bsonType: 'string', minLength: 1 },
      description: { bsonType: 'string', minLength: 1 },
      status: { enum: [...CUSTOM_REQUEST_STATUSES] },
      createdAt: { bsonType: 'date' },
    },
  },
  admin_users: {
    bsonType: 'object',
    required: ['email', 'passwordHash'],
    properties: { email: { bsonType: 'string' }, passwordHash: { bsonType: 'string' }, lastLoginAt: { bsonType: ['date', 'null'] } },
  },
  settings: {
    bsonType: 'object',
    required: ['currency'],
    properties: { currency: { bsonType: 'string', minLength: 3, maxLength: 3 }, categories: { bsonType: 'array' } },
  },
}

async function applyValidator(db: Db, name: string, schema: Document) {
  const exists = (await db.listCollections({ name }, { nameOnly: true }).toArray()).length > 0
  const options = { validator: { $jsonSchema: schema }, validationLevel: 'moderate' as const, validationAction: 'error' as const }
  if (exists) await db.command({ collMod: name, ...options })
  else await db.createCollection(name, options)
}

async function run(db: Db) {
  // Validators are defence in depth. A least-privilege database user (readWrite only) may not be
  // allowed to run collMod, and that must never take the shop down, so failures are logged, not thrown.
  for (const [name, schema] of Object.entries(validators)) {
    try {
      await applyValidator(db, name, schema)
    } catch (error) {
      console.warn(`[db] Could not apply the schema validator for "${name}" (${error instanceof Error ? error.message : 'unknown error'}). Run "pnpm migrate:products" once with a privileged MONGODB_URI to apply it.`)
    }
  }

  await Promise.all([
    db.collection('products').createIndexes([
      { key: { slug: 1 }, unique: true, name: 'slug_unique' },
      { key: { status: 1, sortOrder: 1, createdAt: -1 }, name: 'storefront_listing' },
      { key: { category: 1 }, name: 'category' },
      { key: { availability: 1 }, name: 'availability' },
    ]),
    db.collection('orders').createIndexes([
      { key: { orderNumber: 1 }, unique: true, name: 'order_number_unique' },
      { key: { createdAt: -1 }, name: 'created_desc' },
      { key: { fulfillmentStatus: 1, createdAt: -1 }, name: 'status_created' },
      { key: { paymentStatus: 1, createdAt: -1 }, name: 'payment_created' },
      {
        key: { 'stripe.checkoutSessionId': 1 },
        unique: true,
        partialFilterExpression: { 'stripe.checkoutSessionId': { $type: 'string' } },
        name: 'checkout_session_unique',
      },
      {
        key: { 'stripe.paymentIntentId': 1 },
        partialFilterExpression: { 'stripe.paymentIntentId': { $type: 'string' } },
        name: 'payment_intent',
      },
      // At most one open (unpaid) order per bag fingerprint: stops double-clicks creating duplicate orders.
      {
        key: { dedupeKey: 1 },
        unique: true,
        partialFilterExpression: { fulfillmentStatus: 'pending_payment' },
        name: 'pending_dedupe_unique',
      },
    ]),
    db.collection('custom_requests').createIndexes([
      { key: { createdAt: -1 }, name: 'created_desc' },
      { key: { status: 1, createdAt: -1 }, name: 'status_created' },
    ]),
    db.collection('admin_users').createIndexes([{ key: { email: 1 }, unique: true, name: 'email_unique' }]),
    db.collection('admin_sessions').createIndexes([
      { key: { expiresAt: 1 }, expireAfterSeconds: 0, name: 'session_ttl' },
      { key: { adminId: 1 }, name: 'admin' },
    ]),
    db.collection('rate_limits').createIndexes([{ key: { expireAt: 1 }, expireAfterSeconds: 0, name: 'rate_limit_ttl' }]),
    // Stripe retries for at most a few days; keep the dedupe records for 90.
    db.collection('stripe_events').createIndexes([{ key: { receivedAt: 1 }, expireAfterSeconds: 60 * 60 * 24 * 90, name: 'event_ttl' }]),
  ])
}

const g = globalThis as typeof globalThis & { yarnLoveIndexes?: Map<string, Promise<void>> }

export function ensureIndexes(db: Db): Promise<void> {
  const cache = (g.yarnLoveIndexes ??= new Map())
  let pending = cache.get(db.databaseName)
  if (!pending) {
    pending = run(db).catch((error) => {
      cache.delete(db.databaseName)
      throw error
    })
    cache.set(db.databaseName, pending)
  }
  return pending
}
