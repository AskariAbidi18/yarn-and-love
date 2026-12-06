import { ObjectId } from 'mongodb'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OrderDoc } from '@/lib/db/types'
import { ctx, hasMongo, makeAdminSession, req, setupDb } from './helpers'

const expire = vi.hoisted(() => vi.fn())
vi.mock('@/lib/stripe', () => ({ getStripe: () => ({ checkout: { sessions: { expire } } }) }))

describe.skipIf(!hasMongo)('order management', () => {
  let t: Awaited<ReturnType<typeof setupDb>>
  let cookie: string
  let adminEmail: string
  let n = 1000

  beforeAll(async () => {
    t = await setupDb('orders')
    const session = await makeAdminSession(t.c)
    cookie = session.cookie
    adminEmail = session.email
  })
  afterAll(async () => t.teardown())
  beforeEach(async () => {
    await t.c.orders.deleteMany({})
    expire.mockReset().mockResolvedValue({})
  })

  async function seedOrder(o: Partial<OrderDoc> = {}) {
    n += 1
    const now = o.createdAt ?? new Date()
    const paid = (o.paymentStatus ?? 'paid') === 'paid'
    const doc: OrderDoc = {
      _id: new ObjectId(), orderNumber: `YL-${n}`, fulfillmentStatus: 'confirmed', paymentStatus: 'paid',
      items: [{ productId: 'bunny', name: 'Bunny', description: 'A bunny', selections: { Colour: 'Blush' }, unitAmount: 2000, quantity: 2, lineTotal: 4000, currency: 'usd' }],
      currency: 'usd', subtotal: 4000, shipping: 0, discount: 0, total: 4000,
      customer: { name: 'Ada Lovelace', email: 'ada@example.test', phone: '+44 20 7946 0000' },
      shippingAddress: { name: 'Ada Lovelace', line1: '1 Loop Lane', line2: null, city: 'London', state: null, postalCode: 'N1', country: 'GB' },
      customerNote: null, stripe: { checkoutSessionId: `cs_test_${n}`, paymentIntentId: `pi_${n}`, chargeId: null, customerId: null },
      dedupeKey: `k${n}`, checkoutExpiresAt: new Date(Date.now() + 3600_000), tracking: null, internalNotes: [],
      history: [{ at: now, kind: 'created', message: 'Checkout started.', actor: { type: 'customer' } }],
      refundedAmount: 0, needsReview: null, inventoryAdjusted: true, createdAt: now, updatedAt: now,
      paidAt: paid ? now : null, shippedAt: null, deliveredAt: null, ...o,
    }
    await t.c.orders.insertOne(doc)
    return doc
  }

  const statusRoute = async (id: ObjectId, status: unknown) => {
    const { POST } = await import('@/app/api/admin/orders/[id]/status/route')
    return POST(req(`/api/admin/orders/${id}/status`, { cookie, json: { status } }), ctx({ id: id.toHexString() }))
  }
  const list = async (query = '') => {
    const { GET } = await import('@/app/api/admin/orders/route')
    return (await GET(req(`/api/admin/orders${query}`, { cookie }), undefined)).json()
  }

  describe('listing, search, filters and sorting', () => {
    beforeEach(async () => {
      await seedOrder({ orderNumber: 'YL-2001', customer: { name: 'Grace Hopper', email: 'grace@navy.test', phone: '+1 555 0100' }, createdAt: new Date('2026-01-10T12:00:00Z'), total: 1000, fulfillmentStatus: 'shipped' })
      await seedOrder({ orderNumber: 'YL-2002', customer: { name: 'Alan Turing', email: 'alan@bletchley.test', phone: '+44 7700 900123' }, createdAt: new Date('2026-02-15T12:00:00Z'), total: 9000, fulfillmentStatus: 'making', items: [{ productId: 'tulip', name: 'Tulip bouquet', description: '', selections: {}, unitAmount: 9000, quantity: 1, lineTotal: 9000, currency: 'usd' }] })
      await seedOrder({ orderNumber: 'YL-2003', createdAt: new Date('2026-03-20T12:00:00Z'), total: 5000, fulfillmentStatus: 'delivered', stripe: { checkoutSessionId: 'cs_test_findme', paymentIntentId: 'pi_findme', chargeId: null, customerId: null } })
      await seedOrder({ orderNumber: 'YL-2004', fulfillmentStatus: 'pending_payment', paymentStatus: 'unpaid', createdAt: new Date('2026-03-21T12:00:00Z') })
    })
    const numbers = (r: { orders: { orderNumber: string }[] }) => r.orders.map((o) => o.orderNumber)

    it('hides unpaid checkouts by default and shows them on request', async () => {
      expect(numbers(await list())).toEqual(['YL-2003', 'YL-2002', 'YL-2001'])
      expect(numbers(await list('?scope=all'))).toContain('YL-2004')
      expect(numbers(await list('?status=pending_payment'))).toEqual(['YL-2004'])
    })
    it('searches by order number, name, email, phone, product and Stripe reference', async () => {
      expect(numbers(await list('?q=YL-2001'))).toEqual(['YL-2001'])
      expect(numbers(await list('?q=2002'))).toEqual(['YL-2002'])
      expect(numbers(await list('?q=turing'))).toEqual(['YL-2002'])
      expect(numbers(await list('?q=navy.test'))).toEqual(['YL-2001'])
      expect(numbers(await list('?q=7700'))).toEqual(['YL-2002'])
      expect(numbers(await list('?q=tulip'))).toEqual(['YL-2002'])
      expect(numbers(await list('?q=cs_test_findme'))).toEqual(['YL-2003'])
      expect(numbers(await list('?q=pi_findme'))).toEqual(['YL-2003'])
    })
    it('treats search text literally, never as a regular expression', async () => {
      expect((await list('?q=.*')).orders).toHaveLength(0)
      expect((await list('?q=(')).orders).toHaveLength(0)
    })
    it('filters by fulfillment status, payment status and date range', async () => {
      expect(numbers(await list('?status=making'))).toEqual(['YL-2002'])
      expect(numbers(await list('?payment=paid&status=delivered'))).toEqual(['YL-2003'])
      expect(numbers(await list('?from=2026-02-01&to=2026-02-28'))).toEqual(['YL-2002'])
      expect(numbers(await list('?from=2026-03-20&to=2026-03-20'))).toEqual(['YL-2003']) // inclusive day
      expect(numbers(await list('?from=2026-02-01'))).toEqual(['YL-2003', 'YL-2002'])
    })
    it('sorts by date and by total', async () => {
      expect(numbers(await list('?sort=oldest'))).toEqual(['YL-2001', 'YL-2002', 'YL-2003'])
      expect(numbers(await list('?sort=newest'))).toEqual(['YL-2003', 'YL-2002', 'YL-2001'])
      expect(numbers(await list('?sort=total_desc'))).toEqual(['YL-2002', 'YL-2003', 'YL-2001'])
      expect(numbers(await list('?sort=total_asc'))).toEqual(['YL-2001', 'YL-2003', 'YL-2002'])
    })
    it('paginates', async () => {
      for (let i = 0; i < 30; i += 1) await seedOrder({ createdAt: new Date(Date.UTC(2026, 3, 1, 0, i)) })
      const first = await list('?sort=oldest')
      expect(first.total).toBe(33)
      expect(first.pages).toBe(2)
      expect(first.orders).toHaveLength(25)
      expect((await list('?sort=oldest&page=2')).orders).toHaveLength(8)
    })
  })

  describe('order details', () => {
    it('returns everything the admin needs, without internal fields', async () => {
      const order = await seedOrder({ customerNote: 'Gift wrap please', tracking: { carrier: 'Royal Mail', trackingNumber: 'RM1', trackingUrl: 'https://track.test/RM1' } })
      const { GET } = await import('@/app/api/admin/orders/[id]/route')
      const { order: view } = await (await GET(req(`/api/admin/orders/${order._id}`, { cookie }), ctx({ id: order._id.toHexString() }))).json()
      expect(view).toMatchObject({
        id: order._id.toHexString(), orderNumber: order.orderNumber, currency: 'usd', subtotal: 4000, shipping: 0, discount: 0, total: 4000,
        customer: { name: 'Ada Lovelace', email: 'ada@example.test', phone: '+44 20 7946 0000' }, customerNote: 'Gift wrap please',
        paymentStatus: 'paid', fulfillmentStatus: 'confirmed', tracking: { carrier: 'Royal Mail' },
      })
      expect(view.items[0]).toMatchObject({ name: 'Bunny', selections: { Colour: 'Blush' }, unitAmount: 2000, quantity: 2 })
      expect(view.shippingAddress.line1).toBe('1 Loop Lane')
      expect(view.stripe.checkoutSessionId).toBeTruthy()
      expect(view).not.toHaveProperty('dedupeKey')
    })
    it('404s on unknown and malformed ids', async () => {
      const { GET } = await import('@/app/api/admin/orders/[id]/route')
      for (const id of ['0'.repeat(24), 'not-an-id', '{"$ne":null}']) {
        expect((await GET(req(`/api/admin/orders/${id}`, { cookie }), ctx({ id }))).status).toBe(404)
      }
    })
  })

  describe('fulfillment status changes', () => {
    it('walks an order through the lifecycle and records who, when and what', async () => {
      const order = await seedOrder()
      for (const status of ['making', 'ready_to_ship', 'shipped', 'delivered']) {
        const res = await statusRoute(order._id, status)
        expect(res.status).toBe(200)
      }
      const done = (await t.c.orders.findOne({ _id: order._id }))!
      expect(done.fulfillmentStatus).toBe('delivered')
      expect(done.paymentStatus).toBe('paid') // payment is independent of fulfillment
      expect(done.shippedAt).toBeInstanceOf(Date)
      expect(done.deliveredAt).toBeInstanceOf(Date)
      const steps = done.history.filter((h) => h.kind === 'status')
      expect(steps.map((h) => `${h.from}>${h.to}`)).toEqual(['confirmed>making', 'making>ready_to_ship', 'ready_to_ship>shipped', 'shipped>delivered'])
      for (const step of steps) {
        expect(step.actor).toMatchObject({ type: 'admin', email: adminEmail })
        expect(step.at).toBeInstanceOf(Date)
      }
    })
    it('rejects invalid transitions and leaves the order untouched', async () => {
      const order = await seedOrder()
      expect((await statusRoute(order._id, 'shipped')).status).toBe(409)
      expect((await statusRoute(order._id, 'delivered')).status).toBe(409)
      expect((await statusRoute(order._id, 'pending_payment')).status).toBe(409)
      expect((await statusRoute(order._id, 'refunded')).status).toBe(409)
      expect((await statusRoute(order._id, 'banana')).status).toBe(400)
      expect((await statusRoute(order._id, { $ne: null })).status).toBe(400)
      expect((await t.c.orders.findOne({ _id: order._id }))!.fulfillmentStatus).toBe('confirmed')
    })
    it('lets nobody move an unpaid order into production', async () => {
      const unpaid = await seedOrder({ fulfillmentStatus: 'pending_payment', paymentStatus: 'unpaid', paidAt: null })
      for (const status of ['confirmed', 'making', 'shipped']) expect((await statusRoute(unpaid._id, status)).status).toBe(409)
      expect((await t.c.orders.findOne({ _id: unpaid._id }))!.fulfillmentStatus).toBe('pending_payment')
    })
    it('treats final states as final', async () => {
      for (const status of ['cancelled', 'delivered', 'refunded'] as const) {
        const order = await seedOrder({ fulfillmentStatus: status })
        expect((await statusRoute(order._id, 'making')).status).toBe(409)
      }
    })
    it('expires the Stripe session when an unpaid order is cancelled', async () => {
      const unpaid = await seedOrder({ fulfillmentStatus: 'pending_payment', paymentStatus: 'unpaid', paidAt: null })
      expect((await statusRoute(unpaid._id, 'cancelled')).status).toBe(200)
      expect(expire).toHaveBeenCalledWith(unpaid.stripe.checkoutSessionId)
    })
    it('flags a paid order that is cancelled so the refund is not forgotten', async () => {
      const order = await seedOrder()
      expect((await statusRoute(order._id, 'cancelled')).status).toBe(200)
      expect((await t.c.orders.findOne({ _id: order._id }))!.needsReview).toMatch(/refund/i)
      expect(expire).not.toHaveBeenCalled()
    })
    it('never loses or duplicates a change when admins act at the same moment', async () => {
      const order = await seedOrder()
      const results = await Promise.all([statusRoute(order._id, 'making'), statusRoute(order._id, 'cancelled'), statusRoute(order._id, 'making'), statusRoute(order._id, 'cancelled')])
      const succeeded = results.filter((r) => r.status === 200).length
      for (const r of results) expect([200, 409]).toContain(r.status)
      expect(succeeded).toBeGreaterThanOrEqual(1)

      const final = (await t.c.orders.findOne({ _id: order._id }))!
      const steps = final.history.filter((h) => h.kind === 'status')
      // Every success is recorded exactly once...
      expect(steps).toHaveLength(succeeded)
      // ...and the recorded steps form one unbroken chain: no two changes ever started from the same state.
      let expectedFrom = 'confirmed'
      for (const step of steps) {
        expect(step.from).toBe(expectedFrom)
        expectedFrom = step.to!
      }
      expect(final.fulfillmentStatus).toBe(expectedFrom)
    })
  })

  describe('internal notes and tracking', () => {
    it('adds internal notes attributed to the admin', async () => {
      const order = await seedOrder()
      const { POST } = await import('@/app/api/admin/orders/[id]/notes/route')
      const res = await POST(req(`/api/admin/orders/${order._id}/notes`, { cookie, json: { text: '  Customer asked for pink  ' } }), ctx({ id: order._id.toHexString() }))
      expect(res.status).toBe(200)
      const saved = (await t.c.orders.findOne({ _id: order._id }))!
      expect(saved.internalNotes).toHaveLength(1)
      expect(saved.internalNotes[0]).toMatchObject({ text: 'Customer asked for pink', by: adminEmail })
      expect(saved.history.at(-1)!.kind).toBe('note')
      expect((await POST(req(`/api/admin/orders/${order._id}/notes`, { cookie, json: { text: '   ' } }), ctx({ id: order._id.toHexString() }))).status).toBe(400)
      expect((await POST(req(`/api/admin/orders/${order._id}/notes`, { cookie, json: { text: 'x'.repeat(2001) } }), ctx({ id: order._id.toHexString() }))).status).toBe(400)
    })
    it('stores tracking for paid orders, rejects non-https links, and can clear it', async () => {
      const order = await seedOrder()
      const { PUT } = await import('@/app/api/admin/orders/[id]/tracking/route')
      const put = (body: unknown, id = order._id) => PUT(req(`/api/admin/orders/${id}/tracking`, { method: 'PUT', cookie, json: body }), ctx({ id: id.toHexString() }))
      expect((await put({ carrier: 'DHL', trackingNumber: 'JD0123', trackingUrl: 'https://dhl.test/JD0123' })).status).toBe(200)
      expect((await t.c.orders.findOne({ _id: order._id }))!.tracking).toEqual({ carrier: 'DHL', trackingNumber: 'JD0123', trackingUrl: 'https://dhl.test/JD0123' })
      expect((await put({ carrier: 'DHL', trackingNumber: '1', trackingUrl: 'javascript:alert(1)' })).status).toBe(400)
      expect((await put({ carrier: '', trackingNumber: '', trackingUrl: '' })).status).toBe(200)
      expect((await t.c.orders.findOne({ _id: order._id }))!.tracking).toBeNull()
      const unpaid = await seedOrder({ fulfillmentStatus: 'pending_payment', paymentStatus: 'unpaid', paidAt: null })
      expect((await put({ carrier: 'DHL' }, unpaid._id)).status).toBe(409)
    })
  })

  describe('CSV export', () => {
    it('is admin-only', async () => {
      const { GET } = await import('@/app/api/admin/orders/export/route')
      expect((await GET(req('/api/admin/orders/export'), undefined)).status).toBe(401)
    })
    it('exports the filtered orders with every key column', async () => {
      await seedOrder({ orderNumber: 'YL-3001', fulfillmentStatus: 'shipped', tracking: { carrier: 'DHL', trackingNumber: 'T1', trackingUrl: null }, customerNote: 'Hi, "friend"' })
      await seedOrder({ orderNumber: 'YL-3002', fulfillmentStatus: 'making' })
      const { GET } = await import('@/app/api/admin/orders/export/route')
      const res = await GET(req('/api/admin/orders/export?status=shipped', { cookie }), undefined)
      expect(res.headers.get('content-type')).toMatch(/text\/csv/)
      expect(res.headers.get('content-disposition')).toMatch(/attachment; filename=".*\.csv"/)
      expect(res.headers.get('cache-control')).toBe('no-store')
      const bytes = Buffer.from(await res.arrayBuffer())
      expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]) // UTF-8 BOM so Excel reads accents correctly
      const csv = bytes.toString('utf8').replace(/^\uFEFF/, '')
      expect(csv.startsWith('Order,')).toBe(true)
      expect(csv).toContain('YL-3001')
      expect(csv).not.toContain('YL-3002')
      expect(csv).toContain('40.00') // total from cents
      expect(csv).toContain('"Hi, ""friend"""') // quoting
      expect(csv).toContain('DHL')
      expect(csv).toContain('2 x Bunny (Colour: Blush) @ 20.00')
    })
    it('defuses spreadsheet formulas in customer-supplied fields', async () => {
      await seedOrder({ orderNumber: 'YL-3003', customer: { name: `=HYPERLINK("http://evil.test","click")`, email: '+evil@x.test', phone: '@cmd' } })
      const { GET } = await import('@/app/api/admin/orders/export/route')
      const csv = await (await GET(req('/api/admin/orders/export', { cookie }), undefined)).text()
      const row = csv.split('\r\n').find((l) => l.includes('YL-3003'))!
      expect(row).not.toMatch(/(^|,)=HYPERLINK/)
      expect(row).toContain(`"'=HYPERLINK(""http://evil.test"",""click"")"`)
      expect(row).toContain("'+evil@x.test")
      expect(row).toContain("'@cmd")
    })
  })
})
