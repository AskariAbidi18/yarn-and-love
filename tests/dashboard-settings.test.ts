import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { ObjectId } from 'mongodb'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { OrderDoc } from '@/lib/db/types'
import { configureShop, hasMongo, makeAdminSession, req, seedProduct, setupDb } from './helpers'

describe.skipIf(!hasMongo)('dashboard metrics and store settings', () => {
  let t: Awaited<ReturnType<typeof setupDb>>
  let cookie: string
  let n = 0

  beforeAll(async () => {
    t = await setupDb('dash')
    cookie = (await makeAdminSession(t.c)).cookie
  })
  afterAll(async () => t.teardown())

  const order = async (o: Partial<OrderDoc>) => {
    n += 1
    const now = new Date()
    const paid = (o.paymentStatus ?? 'paid') !== 'unpaid'
    await t.c.orders.insertOne({
      _id: new ObjectId(), orderNumber: `YL-${5000 + n}`, fulfillmentStatus: 'confirmed', paymentStatus: 'paid',
      items: [{ productId: 'bunny', name: 'Bunny', description: '', selections: {}, unitAmount: 1000, quantity: 1, lineTotal: 1000, currency: 'usd' }],
      currency: 'usd', subtotal: 1000, shipping: 0, discount: 0, total: 1000, customer: { name: 'A', email: 'a@x.test', phone: null }, shippingAddress: null,
      customerNote: null, stripe: { checkoutSessionId: `cs_d${n}`, paymentIntentId: null, chargeId: null, customerId: null }, dedupeKey: `d${n}`,
      checkoutExpiresAt: now, tracking: null, internalNotes: [], history: [], refundedAmount: 0, needsReview: null, inventoryAdjusted: true,
      createdAt: new Date(now.getTime() + n), updatedAt: now, paidAt: paid ? now : null, shippedAt: null, deliveredAt: null, ...o,
    } as OrderDoc)
  }

  it('is all computed from the database, and moves when the data moves', async () => {
    const { getDashboardMetrics } = await import('@/lib/admin/dashboard')
    const empty = await getDashboardMetrics(t.c)
    expect(empty).toMatchObject({ totalOrders: 0, newOrders: 0, inProduction: 0, shipped: 0, delivered: 0, revenue: [], recentOrders: [], activeProducts: 0, unavailableProducts: 0, pendingCustomRequests: 0 })

    await order({ fulfillmentStatus: 'confirmed' })
    await order({ fulfillmentStatus: 'confirmed' })
    await order({ fulfillmentStatus: 'making' })
    await order({ fulfillmentStatus: 'ready_to_ship' })
    await order({ fulfillmentStatus: 'shipped' })
    await order({ fulfillmentStatus: 'delivered', total: 3000 })
    await order({ fulfillmentStatus: 'delivered', paymentStatus: 'partially_refunded', total: 2000, refundedAmount: 500 })
    await order({ fulfillmentStatus: 'refunded', paymentStatus: 'refunded', total: 7000, refundedAmount: 7000 })
    await order({ fulfillmentStatus: 'pending_payment', paymentStatus: 'unpaid', paidAt: null })
    await order({ fulfillmentStatus: 'cancelled', paymentStatus: 'expired', paidAt: null })
    await order({ fulfillmentStatus: 'confirmed', needsReview: 'check me' })

    await seedProduct(t.c, { slug: 'a' })
    await seedProduct(t.c, { slug: 'b', availability: 'in-stock', inventory: 3 })
    await seedProduct(t.c, { slug: 'c', availability: 'sold-out' })
    await seedProduct(t.c, { slug: 'd', availability: 'in-stock', inventory: 0 })
    await seedProduct(t.c, { slug: 'e', status: 'draft' })

    const now = new Date()
    const request = (status: string) => t.c.customRequests.insertOne({ _id: new ObjectId(), name: 'x', email: null, phone: '1', description: 'long enough text', preferredColors: '', size: '', occasion: '', notes: '', referenceImageId: null, status, internalNotes: [], history: [], createdAt: now, updatedAt: now } as never)
    await request('new'); await request('reviewing'); await request('quoted'); await request('declined')

    const m = await getDashboardMetrics(t.c)
    expect(m.totalOrders).toBe(9) // paid orders only: 3 confirmed + making + ready + shipped + 2 delivered + refunded
    expect(m.newOrders).toBe(3)
    expect(m.inProduction).toBe(2)
    expect(m.shipped).toBe(1)
    expect(m.delivered).toBe(2)
    expect(m.pendingCheckouts).toBe(1)
    expect(m.needsReview).toBe(1)
    // paid orders net of partial refunds, fully refunded excluded: 1000*5 (confirmed x3, making, ready, shipped = 6 x 1000) + 3000 + 1500
    expect(m.revenue).toEqual([{ currency: 'usd', amount: 6 * 1000 + 3000 + 1500 }])
    expect(m.recentOrders).toHaveLength(8)
    expect(m.recentOrders.every((o) => o.paymentStatus !== 'unpaid')).toBe(true)
    expect(m.activeProducts).toBe(2) // a, b
    expect(m.unavailableProducts).toBe(2) // c sold out, d zero stock
    expect(m.draftProducts).toBe(1)
    expect(m.pendingCustomRequests).toBe(2)
  })

  describe('settings', () => {
    const valid = () => ({
      currency: 'gbp', contactEmail: 'hello@example.test', whatsappNumber: '+44 7700 900123', location: 'Somewhere', announcement: { enabled: true, text: 'Free gift this week' },
      store: { open: true, closedMessage: '' }, shipping: { mode: 'flat', flatRateCents: 450, freeOverCents: 5000, allowedCountries: ['gb', 'ie', 'gb'], note: 'Ships in 3 days' },
      customOrders: { open: true, note: '' }, productionEstimate: '1–2 weeks', social: { instagram: 'https://instagram.com/yarnandlove', facebook: '', tiktok: '', pinterest: '', youtube: '' },
      categories: ['Gifts', 'Bags', 'Gifts'],
    })
    const put = async (body: unknown, c = cookie) => (await import('@/app/api/admin/settings/route')).PUT(req('/api/admin/settings', { method: 'PUT', cookie: c, json: body }), undefined)

    it('requires admin auth', async () => {
      const { GET } = await import('@/app/api/admin/settings/route')
      expect((await GET(req('/api/admin/settings'), undefined)).status).toBe(401)
      expect((await put(valid(), '')).status).toBe(401)
    })
    it('persists, normalises, and feeds the storefront', async () => {
      const res = await put(valid())
      expect(res.status).toBe(200)
      const { settings } = await res.json()
      expect(settings.whatsappNumber).toBe('447700900123')
      expect(settings.shipping.allowedCountries).toEqual(['GB', 'IE'])
      expect(settings.categories).toEqual(['Gifts', 'Bags'])
      const stored = (await t.c.settings.findOne({ _id: 'store' }))!
      expect(stored).toMatchObject({ currency: 'gbp', contactEmail: 'hello@example.test', productionEstimate: '1–2 weeks', updatedBy: 'admin@example.test' })

      const { loadSettings, toPublicSettings } = await import('@/lib/settings')
      const pub = toPublicSettings(await loadSettings(t.c))
      expect(pub).toMatchObject({ currency: 'gbp', whatsappNumber: '447700900123', announcement: { enabled: true, text: 'Free gift this week' }, storeOpen: true, shippingNote: 'Ships in 3 days', productionEstimate: '1–2 weeks' })
      expect(pub.social).toEqual([{ label: 'Instagram', href: 'https://instagram.com/yarnandlove' }])
      expect(pub).not.toHaveProperty('shipping') // private details are not in the public slice
      expect(JSON.stringify(pub)).not.toContain('admin@example.test')
    })
    it('rejects invalid values', async () => {
      const bad = (patch: Record<string, unknown>) => put({ ...valid(), ...patch })
      expect((await bad({ currency: 'jpy' })).status).toBe(400)
      expect((await bad({ contactEmail: 'nope' })).status).toBe(400)
      expect((await bad({ whatsappNumber: '12' })).status).toBe(400)
      expect((await bad({ social: { ...valid().social, instagram: 'javascript:alert(1)' } })).status).toBe(400)
      expect((await bad({ shipping: { ...valid().shipping, allowedCountries: ['GBR'] } })).status).toBe(400)
      expect((await bad({ shipping: { ...valid().shipping, mode: 'teleport' } })).status).toBe(400)
      expect((await bad({ shipping: { ...valid().shipping, flatRateCents: -1 } })).status).toBe(400)
      expect((await bad({ categories: [] })).status).toBe(400)
      expect((await bad({ announcement: { enabled: true, text: 'x'.repeat(201) } })).status).toBe(400)
    })
    it('falls back to environment defaults only when nothing is saved', async () => {
      await t.c.settings.deleteMany({})
      process.env.NEXT_PUBLIC_CONTACT_EMAIL = 'env@example.test'
      try {
        const { loadSettings } = await import('@/lib/settings')
        expect((await loadSettings(t.c)).contactEmail).toBe('env@example.test')
        await configureShop(t.c, { contactEmail: 'db@example.test' })
        expect((await loadSettings(t.c)).contactEmail).toBe('db@example.test')
      } finally {
        delete process.env.NEXT_PUBLIC_CONTACT_EMAIL
      }
    })
  })
})

describe('source hygiene', () => {
  function walk(dir: string, out: string[] = []) {
    for (const name of readdirSync(dir)) {
      if (['node_modules', '.next', '.git', 'tests', '.v0-cms'].includes(name)) continue
      const full = path.join(dir, name)
      if (statSync(full).isDirectory()) walk(full, out)
      else if (/\.(ts|tsx|mjs|css|json|md)$/.test(name) && name !== 'pnpm-lock.yaml' && name !== 'package-lock.json') out.push(full)
    }
    return out
  }
  it('contains no Lebanon / Beirut references or hardcoded phone numbers', () => {
    const offenders = walk(process.cwd()).filter((f) => /lebanon|lebanese|beirut|\+961|\b961\d{6,}\b/i.test(readFileSync(f, 'utf8')))
    expect(offenders).toEqual([])
  })
  it('keeps secret keys out of client code', () => {
    const clientFiles = walk(path.join(process.cwd(), 'components')).concat(walk(path.join(process.cwd(), 'app')).filter((f) => !f.includes('/api/')))
    const leaking = clientFiles.filter((f) => /STRIPE_SECRET_KEY|STRIPE_WEBHOOK_SECRET|MONGODB_URI/.test(readFileSync(f, 'utf8')))
    expect(leaking.map((f) => path.relative(process.cwd(), f))).toEqual([]) 
  })
})
