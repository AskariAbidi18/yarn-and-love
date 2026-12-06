import { randomBytes } from 'node:crypto'
import { ObjectId } from 'mongodb'
import { vi } from 'vitest'

/** True when a MongoDB for integration tests is available. Set TEST_MONGODB_URI to run them. */
export const TEST_URI = process.env.TEST_MONGODB_URI ?? ''
export const hasMongo = TEST_URI !== ''

export async function setupDb(label: string) {
  process.env.MONGODB_URI = TEST_URI
  process.env.MONGODB_DB = `yl_test_${label}_${randomBytes(4).toString('hex')}`
  ;(process.env as Record<string, string>).NODE_ENV = 'test'
  process.env.SITE_URL = 'http://localhost'
  const { getCollections } = await import('@/lib/db/collections')
  const { getMongoClient } = await import('@/lib/mongodb')
  const c = await getCollections()
  return {
    c,
    async teardown() {
      await c.db.dropDatabase()
      await (await getMongoClient()).close()
    },
  }
}

export async function makeAdminSession(c: Awaited<ReturnType<typeof setupDb>>['c'], email = 'admin@example.test') {
  const { hashPassword } = await import('@/lib/auth/password')
  const { createSession, sessionCookieName } = await import('@/lib/auth/session')
  const now = new Date()
  const inserted = await c.adminUsers.insertOne({ _id: new ObjectId(), email, name: 'Test Admin', passwordHash: await hashPassword('a very long test password'), createdAt: now, updatedAt: now, lastLoginAt: null })
  const { token } = await createSession(c, inserted.insertedId)
  return { cookie: `${sessionCookieName()}=${token}`, adminId: inserted.insertedId, email, token }
}

type ReqInit = { method?: string; cookie?: string; json?: unknown; form?: FormData; headers?: Record<string, string>; sameOrigin?: boolean }

/** Builds a Request the way a same-origin browser fetch would. */
export function req(pathname: string, init: ReqInit = {}) {
  const headers: Record<string, string> = { host: 'localhost', ...(init.headers ?? {}) }
  if (init.sameOrigin !== false) headers.origin = 'http://localhost'
  if (init.cookie) headers.cookie = init.cookie
  let body: BodyInit | undefined
  if (init.json !== undefined) {
    headers['content-type'] = 'application/json'
    body = JSON.stringify(init.json)
  } else if (init.form) body = init.form
  return new Request(`http://localhost${pathname}`, { method: init.method ?? (body ? 'POST' : 'GET'), headers, body })
}

export const ctx = <T extends Record<string, string>>(params: T) => ({ params: Promise.resolve(params) })

export const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)])

export function productInput(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Test Bunny', description: 'A bunny', details: '', images: ['/images/crochet-bag.png'], imageAlt: 'bunny', priceInCents: 2500,
    category: 'Little gifts', featured: false, status: 'published', colors: [], options: [], availability: 'made-to-order', inventory: null,
    productionTime: '', materials: [], dimensions: '', care: [], ...overrides,
  }
}

export async function seedProduct(c: Awaited<ReturnType<typeof setupDb>>['c'], overrides: Record<string, unknown> = {}) {
  const now = new Date()
  const doc = {
    _id: new ObjectId(), slug: 'bunny', name: 'Bunny', description: 'A bunny', details: '', images: ['/images/crochet-bag.png'], imageAlt: 'bunny',
    priceInCents: 2000, currency: 'usd', category: 'Little gifts', featured: false, status: 'published' as const, colors: [], options: [],
    availability: 'made-to-order' as const, inventory: null, productionTime: '', materials: [], dimensions: '', care: [], sortOrder: 10,
    legacySource: null, createdAt: now, updatedAt: now, updatedBy: null, ...overrides,
  }
  await c.products.insertOne(doc as never)
  return doc
}

export async function configureShop(c: Awaited<ReturnType<typeof setupDb>>['c'], overrides: Record<string, unknown> = {}) {
  const { defaultSettings } = await import('@/lib/settings-defaults')
  const base = defaultSettings()
  await c.settings.replaceOne(
    { _id: 'store' },
    { ...base, shipping: { ...base.shipping, allowedCountries: ['GB', 'US'] }, ...overrides, updatedAt: new Date(), updatedBy: null } as never,
    { upsert: true },
  )
}

export { vi }
