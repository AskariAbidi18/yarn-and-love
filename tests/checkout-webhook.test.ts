import { ObjectId } from 'mongodb'
import Stripe from 'stripe'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { configureShop, hasMongo, req, seedProduct, setupDb } from './helpers'

// Stripe's network calls are replaced; its real signature verification code is used.
const stripeMock = vi.hoisted(() => ({ create: vi.fn(), retrieve: vi.fn(), expire: vi.fn() }))
vi.mock('@/lib/stripe', async () => {
  const { default: StripeSdk } = await import('stripe')
  const real = new StripeSdk('sk_test_dummy')
  const fake = { webhooks: real.webhooks, checkout: { sessions: stripeMock } }
  return { getStripe: () => fake }
})

const SECRET = 'whsec_test_secret'
const signer = new Stripe('sk_test_dummy')

function textOf(node: unknown): string {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join(' ')
  const props = (node as { props?: { children?: unknown } }).props
  return props ? textOf(props.children) : ''
}

describe.skipIf(!hasMongo)('checkout, webhook and payment confirmation', () => {
  let t: Awaited<ReturnType<typeof setupDb>>
  let sessionCounter = 0
  let eventCounter = 0

  beforeAll(async () => {
    t = await setupDb('checkout')
    process.env.STRIPE_WEBHOOK_SECRET = SECRET
  })
  afterAll(async () => t.teardown())

  beforeEach(async () => {
    await Promise.all([t.c.orders.deleteMany({}), t.c.products.deleteMany({}), t.c.stripeEvents.deleteMany({}), t.c.settings.deleteMany({}), t.c.db.collection('rate_limits').deleteMany({})])
    await configureShop(t.c)
    stripeMock.create.mockReset().mockImplementation(async () => {
      sessionCounter += 1
      const id = `cs_test_session${sessionCounter}`
      return { id, url: `https://checkout.stripe.test/${id}`, status: 'open' }
    })
    stripeMock.retrieve.mockReset().mockImplementation(async (id: string) => ({ id, status: 'open', url: `https://checkout.stripe.test/${id}` }))
    stripeMock.expire.mockReset().mockResolvedValue({})
  })

  // ---------------------------------------------------------------- helpers
  const checkout = async (items: unknown, browser = 'b'.repeat(24)) => {
    const { POST } = await import('@/app/api/checkout/route')
    return POST(req('/api/checkout', { json: { items }, headers: { cookie: `yl_browser=${browser}` } }), undefined)
  }
  const bag = (productId = 'bunny', quantity = 1, selections: Record<string, string> = {}) => [{ productId, quantity, selections }]

  async function placeOrder(items = bag(), browser = 'b'.repeat(24)) {
    const res = await checkout(items, browser)
    expect(res.status).toBe(200)
    const order = (await t.c.orders.findOne({}, { sort: { createdAt: -1 } }))!
    return { order, sessionId: order.stripe.checkoutSessionId! }
  }

  const paidSession = (order: { _id: ObjectId; total: number; currency: string }, sessionId: string, extra: Record<string, unknown> = {}) => ({
    id: sessionId, object: 'checkout.session', payment_status: 'paid', status: 'complete', amount_total: order.total, currency: order.currency,
    metadata: { orderId: order._id.toHexString() }, client_reference_id: order._id.toHexString(), payment_intent: 'pi_test_1', customer: null,
    customer_details: { name: 'Ada Lovelace', email: 'ada@example.test', phone: '+44 20 7946 0000' },
    collected_information: { shipping_details: { name: 'Ada Lovelace', address: { line1: '1 Loop Lane', line2: null, city: 'London', state: null, postal_code: 'N1 1AA', country: 'GB' } } },
    custom_fields: [{ key: 'order_note', text: { value: 'Please gift wrap' } }], ...extra,
  })
  const evt = (type: string, object: unknown, id?: string) => ({ id: id ?? `evt_${(eventCounter += 1)}`, object: 'event', type, data: { object } })

  async function deliver(event: unknown, secret = SECRET, tamper = false) {
    const { POST } = await import('@/app/api/stripe/webhook/route')
    const payload = JSON.stringify(event)
    const signature = signer.webhooks.generateTestHeaderString({ payload, secret })
    return POST(new Request('http://localhost/api/stripe/webhook', { method: 'POST', headers: { 'stripe-signature': signature, 'content-type': 'application/json' }, body: tamper ? payload.replace('Ada', 'Eve') : payload }))
  }
  const reload = async (id: ObjectId) => (await t.c.orders.findOne({ _id: id }))!

  // ---------------------------------------------------------------- checkout
  describe('creating a checkout', () => {
    it('builds the order from database prices and ignores anything the browser claims', async () => {
      await seedProduct(t.c, { priceInCents: 2000 })
      const { POST } = await import('@/app/api/checkout/route')
      const res = await POST(req('/api/checkout', { json: { items: [{ productId: 'bunny', quantity: 2, selections: {}, priceInCents: 1, unitAmount: 1, name: 'Free bunny' }], total: 1, amountTotal: 1, status: 'paid', paymentStatus: 'paid' }, headers: { cookie: `yl_browser=${'c'.repeat(24)}` } }), undefined)
      expect(res.status).toBe(200)
      expect((await res.json()).url).toMatch(/^https:\/\/checkout\.stripe\.test\//)

      const order = (await t.c.orders.findOne({}))!
      expect(order.total).toBe(4000)
      expect(order.items[0]).toMatchObject({ productId: 'bunny', name: 'Bunny', unitAmount: 2000, quantity: 2, lineTotal: 4000 })
      expect(order.fulfillmentStatus).toBe('pending_payment')
      expect(order.paymentStatus).toBe('unpaid')
      expect(order.paidAt).toBeNull()
      expect(order.orderNumber).toMatch(/^YL-\d+$/)

      const params = stripeMock.create.mock.calls[0][0]
      expect(params.line_items[0].price_data.unit_amount).toBe(2000)
      expect(params.line_items[0].quantity).toBe(2)
      expect(params.shipping_address_collection.allowed_countries).toEqual(['GB', 'US'])
      expect(params.phone_number_collection.enabled).toBe(true)
      expect(params.metadata.orderId).toBe(order._id.toHexString())
      expect(params.payment_intent_data.metadata.orderId).toBe(order._id.toHexString())
      expect(params.expires_at).toBeGreaterThan(Date.now() / 1000)
      expect(params.success_url).toBe('http://localhost/checkout/success?session_id={CHECKOUT_SESSION_ID}')
      expect(stripeMock.create.mock.calls[0][1].idempotencyKey).toContain(order._id.toHexString())
    })

    it('sets a browser cookie used to scope duplicate protection', async () => {
      await seedProduct(t.c)
      const { POST } = await import('@/app/api/checkout/route')
      const res = await POST(req('/api/checkout', { json: { items: bag() } }), undefined)
      expect(res.headers.get('set-cookie')).toMatch(/yl_browser=.+HttpOnly/i)
    })

    it('does not create a second order or Stripe session when the same bag is submitted twice', async () => {
      await seedProduct(t.c)
      const first = await (await checkout(bag())).json()
      const second = await (await checkout(bag())).json()
      expect(second.url).toBe(first.url)
      expect(await t.c.orders.countDocuments()).toBe(1)
      expect(stripeMock.create).toHaveBeenCalledTimes(1)
    })

    it('survives a double-click: simultaneous identical requests produce one order', async () => {
      await seedProduct(t.c)
      const results = await Promise.all([checkout(bag()), checkout(bag()), checkout(bag()), checkout(bag())])
      expect(await t.c.orders.countDocuments({ fulfillmentStatus: 'pending_payment' })).toBe(1)
      expect(results.filter((r) => r.status === 200).length).toBeGreaterThanOrEqual(1)
      for (const r of results) expect([200, 409]).toContain(r.status)
    })

    it('gives different shoppers their own orders for the same bag', async () => {
      await seedProduct(t.c)
      await checkout(bag(), 'a'.repeat(24))
      await checkout(bag(), 'z'.repeat(24))
      expect(await t.c.orders.countDocuments()).toBe(2)
    })

    it('replaces a stale pending order whose Stripe session is no longer open', async () => {
      await seedProduct(t.c)
      await checkout(bag())
      stripeMock.retrieve.mockImplementation(async (id: string) => ({ id, status: 'expired', url: null }))
      const res = await checkout(bag())
      expect(res.status).toBe(200)
      expect(await t.c.orders.countDocuments({ fulfillmentStatus: 'pending_payment' })).toBe(1)
      expect(await t.c.orders.countDocuments({ fulfillmentStatus: 'cancelled', paymentStatus: 'expired' })).toBe(1)
    })

    it('refuses to start over when the earlier session was actually paid', async () => {
      await seedProduct(t.c)
      await checkout(bag())
      stripeMock.retrieve.mockImplementation(async (id: string) => ({ id, status: 'complete', url: null }))
      expect((await checkout(bag())).status).toBe(409)
      expect(await t.c.orders.countDocuments({ fulfillmentStatus: 'cancelled' })).toBe(0)
    })

    it('keeps old orders at their original price after the product price changes', async () => {
      await seedProduct(t.c, { priceInCents: 2000 })
      const { order } = await placeOrder()
      await t.c.products.updateOne({ slug: 'bunny' }, { $set: { priceInCents: 9999, name: 'Renamed bunny' } })
      const after = await reload(order._id)
      expect(after.total).toBe(2000)
      expect(after.items[0]).toMatchObject({ name: 'Bunny', unitAmount: 2000, lineTotal: 2000 })
      await checkout(bag(), 'n'.repeat(24))
      const newest = (await t.c.orders.findOne({}, { sort: { createdAt: -1 } }))!
      expect(newest.total).toBe(9999)
    })

    it('rejects bad bags', async () => {
      await seedProduct(t.c, { options: [{ name: 'Size', values: ['S', 'L'] }] })
      await seedProduct(t.c, { slug: 'gone', availability: 'sold-out' })
      await seedProduct(t.c, { slug: 'draft', status: 'draft' })
      await seedProduct(t.c, { slug: 'few', availability: 'in-stock', inventory: 2 })
      expect((await checkout(bag('nope'))).status).toBe(400)
      expect((await checkout(bag('gone'))).status).toBe(400)
      expect((await checkout(bag('draft'))).status).toBe(400)
      expect((await checkout(bag('bunny', 1, {}))).status).toBe(400) // missing required option
      expect((await checkout(bag('bunny', 1, { Size: 'XXL' }))).status).toBe(400) // invalid option
      expect((await checkout(bag('few', 3))).status).toBe(400) // more than stock
      expect((await checkout(bag('few', 0))).status).toBe(400)
      expect((await checkout(bag('few', 11))).status).toBe(400)
      expect((await checkout([])).status).toBe(400)
      expect(await t.c.orders.countDocuments()).toBe(0)
      expect(stripeMock.create).not.toHaveBeenCalled()
    })

    it('switches checkout off while the store is closed or shipping countries are not set', async () => {
      await seedProduct(t.c)
      await configureShop(t.c, { store: { open: false, closedMessage: 'Back soon' } })
      const closed = await checkout(bag())
      expect(closed.status).toBe(503)
      expect((await closed.json()).error).toBe('Back soon')
      await configureShop(t.c, { shipping: { mode: 'arrange', flatRateCents: 0, freeOverCents: null, allowedCountries: [], note: '' } })
      expect((await (await checkout(bag())).json()).code).toBe('checkout_not_configured')
      expect(await t.c.orders.countDocuments()).toBe(0)
    })

    it('adds flat-rate shipping to the total and to Stripe, with a free-over threshold', async () => {
      await seedProduct(t.c, { priceInCents: 2000 })
      await configureShop(t.c, { shipping: { mode: 'flat', flatRateCents: 500, freeOverCents: 3000, allowedCountries: ['GB'], note: '' } })
      await checkout(bag('bunny', 1))
      const small = (await t.c.orders.findOne({}))!
      expect(small).toMatchObject({ subtotal: 2000, shipping: 500, total: 2500 })
      expect(stripeMock.create.mock.calls[0][0].shipping_options[0].shipping_rate_data.fixed_amount.amount).toBe(500)
      await checkout(bag('bunny', 2), 'q'.repeat(24))
      const big = (await t.c.orders.findOne({}, { sort: { createdAt: -1 } }))!
      expect(big).toMatchObject({ subtotal: 4000, shipping: 0, total: 4000 })
    })

    it('cancels the order when Stripe fails, and frees the bag to try again', async () => {
      await seedProduct(t.c)
      stripeMock.create.mockRejectedValueOnce(new Error('stripe is down'))
      const failed = await checkout(bag())
      expect(failed.status).toBe(503)
      expect(JSON.stringify(await failed.json())).not.toContain('stripe is down')
      const order = (await t.c.orders.findOne({}))!
      expect(order).toMatchObject({ fulfillmentStatus: 'cancelled', paymentStatus: 'failed' })
      expect((await checkout(bag())).status).toBe(200)
    })
  })

  // ---------------------------------------------------------------- webhook verification
  describe('webhook signature verification', () => {
    it('rejects requests without a signature, with a wrong secret, or with a tampered body', async () => {
      await seedProduct(t.c)
      const { order, sessionId } = await placeOrder()
      const event = evt('checkout.session.completed', paidSession(order, sessionId))
      const { POST } = await import('@/app/api/stripe/webhook/route')

      expect((await POST(new Request('http://localhost/api/stripe/webhook', { method: 'POST', body: JSON.stringify(event) }))).status).toBe(400)
      expect((await deliver(event, 'whsec_wrong')).status).toBe(400)
      expect((await deliver(event, SECRET, true)).status).toBe(400)
      expect((await POST(new Request('http://localhost/api/stripe/webhook', { method: 'POST', headers: { 'stripe-signature': 'garbage' }, body: '{}' }))).status).toBe(400)

      const untouched = await reload(order._id)
      expect(untouched.paymentStatus).toBe('unpaid')
      expect(await t.c.stripeEvents.countDocuments()).toBe(0)
    })

    it('refuses to run at all when no webhook secret is configured', async () => {
      delete process.env.STRIPE_WEBHOOK_SECRET
      try {
        expect((await deliver(evt('ping', {}))).status).toBe(500)
      } finally {
        process.env.STRIPE_WEBHOOK_SECRET = SECRET
      }
    })
  })

  // ---------------------------------------------------------------- payment confirmation
  describe('payment confirmation', () => {
    it('marks the order paid and confirmed, copying customer, address and note from Stripe', async () => {
      await seedProduct(t.c)
      const { order, sessionId } = await placeOrder()
      const res = await deliver(evt('checkout.session.completed', paidSession(order, sessionId)))
      expect(res.status).toBe(200)
      expect((await res.json()).status).toBe('processed')

      const paid = await reload(order._id)
      expect(paid.paymentStatus).toBe('paid')
      expect(paid.fulfillmentStatus).toBe('confirmed')
      expect(paid.paidAt).toBeInstanceOf(Date)
      expect(paid.needsReview).toBeNull()
      expect(paid.customer).toEqual({ name: 'Ada Lovelace', email: 'ada@example.test', phone: '+44 20 7946 0000' })
      expect(paid.shippingAddress).toMatchObject({ line1: '1 Loop Lane', city: 'London', postalCode: 'N1 1AA', country: 'GB' })
      expect(paid.customerNote).toBe('Please gift wrap')
      expect(paid.stripe.paymentIntentId).toBe('pi_test_1')
      expect(paid.history.map((h) => h.kind)).toEqual(['created', 'payment', 'status'])
      expect(paid.history.at(-1)!.actor.type).toBe('stripe')
    })

    it('processes a replayed event exactly once', async () => {
      await seedProduct(t.c, { availability: 'in-stock', inventory: 5 })
      const { order, sessionId } = await placeOrder(bag('bunny', 2))
      const event = evt('checkout.session.completed', paidSession(order, sessionId), 'evt_replay')
      expect((await (await deliver(event)).json()).status).toBe('processed')
      const historyAfterFirst = (await reload(order._id)).history.length
      for (let i = 0; i < 3; i += 1) expect((await (await deliver(event)).json()).status).toBe('duplicate')

      const after = await reload(order._id)
      expect(after.history.length).toBe(historyAfterFirst)
      expect((await t.c.products.findOne({ slug: 'bunny' }))!.inventory).toBe(3) // 5 - 2, once
      expect(await t.c.stripeEvents.countDocuments({ _id: 'evt_replay' as never })).toBe(1)
    })

    it('does not double-process the same payment arriving as two different events', async () => {
      await seedProduct(t.c, { availability: 'in-stock', inventory: 5 })
      const { order, sessionId } = await placeOrder(bag('bunny', 1))
      await deliver(evt('checkout.session.completed', paidSession(order, sessionId)))
      await deliver(evt('checkout.session.async_payment_succeeded', paidSession(order, sessionId)))
      const after = await reload(order._id)
      expect(after.history.filter((h) => h.kind === 'payment' && h.to === 'paid')).toHaveLength(1)
      expect((await t.c.products.findOne({ slug: 'bunny' }))!.inventory).toBe(4)
    })

    it('stays correct when the same event is delivered concurrently', async () => {
      await seedProduct(t.c, { availability: 'in-stock', inventory: 9 })
      const { order, sessionId } = await placeOrder(bag('bunny', 3))
      const event = evt('checkout.session.completed', paidSession(order, sessionId), 'evt_race')
      const results = await Promise.all(Array.from({ length: 8 }, () => deliver(event)))
      const statuses = await Promise.all(results.map(async (r) => ({ http: r.status, body: (await r.json()).status })))
      expect(statuses.filter((s) => s.body === 'processed')).toHaveLength(1)
      for (const s of statuses) expect([200, 409]).toContain(s.http)
      const after = await reload(order._id)
      expect(after.history.filter((h) => h.to === 'paid')).toHaveLength(1)
      expect((await t.c.products.findOne({ slug: 'bunny' }))!.inventory).toBe(6)
    })

    it('flags a paid amount that differs from the order snapshot instead of confirming', async () => {
      await seedProduct(t.c)
      const { order, sessionId } = await placeOrder()
      await deliver(evt('checkout.session.completed', paidSession(order, sessionId, { amount_total: order.total - 500 })))
      const after = await reload(order._id)
      expect(after.paymentStatus).toBe('paid')
      expect(after.fulfillmentStatus).toBe('pending_payment')
      expect(after.needsReview).toMatch(/Stripe collected/)
    })

    it('ignores a paid session that does not belong to the order', async () => {
      await seedProduct(t.c)
      const { order } = await placeOrder()
      await deliver(evt('checkout.session.completed', paidSession(order, 'cs_test_someone_elses')))
      expect((await reload(order._id)).paymentStatus).toBe('unpaid')
    })

    it('waits for delayed payment methods, then confirms or fails them', async () => {
      await seedProduct(t.c)
      const a = await placeOrder(bag('bunny', 1), 'a'.repeat(24))
      await deliver(evt('checkout.session.completed', paidSession(a.order, a.sessionId, { payment_status: 'unpaid' })))
      expect(await reload(a.order._id)).toMatchObject({ paymentStatus: 'unpaid', fulfillmentStatus: 'pending_payment' })
      await deliver(evt('checkout.session.async_payment_succeeded', paidSession(a.order, a.sessionId)))
      expect(await reload(a.order._id)).toMatchObject({ paymentStatus: 'paid', fulfillmentStatus: 'confirmed' })

      const b = await placeOrder(bag('bunny', 2), 'b2'.repeat(12))
      await deliver(evt('checkout.session.async_payment_failed', { ...paidSession(b.order, b.sessionId), payment_status: 'unpaid' }))
      expect(await reload(b.order._id)).toMatchObject({ paymentStatus: 'failed', fulfillmentStatus: 'cancelled' })
    })

    it('cancels abandoned checkouts when the session expires, but never touches a paid order', async () => {
      await seedProduct(t.c)
      const abandoned = await placeOrder(bag('bunny', 1), 'a'.repeat(24))
      await deliver(evt('checkout.session.expired', { ...paidSession(abandoned.order, abandoned.sessionId), payment_status: 'unpaid', status: 'expired' }))
      expect(await reload(abandoned.order._id)).toMatchObject({ paymentStatus: 'expired', fulfillmentStatus: 'cancelled' })

      const paid = await placeOrder(bag('bunny', 2), 'p'.repeat(24))
      await deliver(evt('checkout.session.completed', paidSession(paid.order, paid.sessionId)))
      await deliver(evt('checkout.session.expired', { ...paidSession(paid.order, paid.sessionId), status: 'expired' }))
      expect(await reload(paid.order._id)).toMatchObject({ paymentStatus: 'paid', fulfillmentStatus: 'confirmed' })
    })

    it('records, rather than loses, a payment that arrives after an admin cancelled the order', async () => {
      await seedProduct(t.c)
      const { order, sessionId } = await placeOrder()
      await t.c.orders.updateOne({ _id: order._id }, { $set: { fulfillmentStatus: 'cancelled' } })
      await deliver(evt('checkout.session.completed', paidSession(order, sessionId)))
      const after = await reload(order._id)
      expect(after.paymentStatus).toBe('paid')
      expect(after.fulfillmentStatus).toBe('cancelled')
      expect(after.needsReview).toMatch(/after this order was cancelled/)
    })

    it('records a failed payment attempt without cancelling the still-open checkout', async () => {
      await seedProduct(t.c)
      const { order } = await placeOrder()
      await deliver(evt('payment_intent.payment_failed', { id: 'pi_x', metadata: { orderId: order._id.toHexString() }, last_payment_error: { decline_code: 'insufficient_funds' } }))
      const after = await reload(order._id)
      expect(after.fulfillmentStatus).toBe('pending_payment')
      expect(after.history.at(-1)!.message).toMatch(/insufficient_funds/)
    })

    it('handles partial then full refunds, once each', async () => {
      await seedProduct(t.c, { priceInCents: 2000 })
      const { order, sessionId } = await placeOrder(bag('bunny', 1))
      await deliver(evt('checkout.session.completed', paidSession(order, sessionId)))
      const charge = (refunded: number) => ({ id: 'ch_1', amount: 2000, amount_refunded: refunded, refunded: refunded >= 2000, payment_intent: 'pi_test_1', metadata: {} })

      const partial = evt('charge.refunded', charge(500), 'evt_partial')
      await deliver(partial)
      await deliver(partial)
      let after = await reload(order._id)
      expect(after).toMatchObject({ paymentStatus: 'partially_refunded', refundedAmount: 500, fulfillmentStatus: 'confirmed' })
      expect(after.history.filter((h) => h.message.includes('Partial refund'))).toHaveLength(1)

      await deliver(evt('charge.refunded', charge(2000), 'evt_full'))
      after = await reload(order._id)
      expect(after).toMatchObject({ paymentStatus: 'refunded', refundedAmount: 2000, fulfillmentStatus: 'refunded', needsReview: null })
      expect(after.stripe.chargeId).toBe('ch_1')
    })

    it('acknowledges event types it does not use', async () => {
      const res = await deliver(evt('customer.created', { id: 'cus_1' }))
      expect(res.status).toBe(200)
      expect((await res.json()).status).toBe('processed')
    })

    it('releases its claim when handling fails, so Stripe retries succeed', async () => {
      await seedProduct(t.c)
      const { order, sessionId } = await placeOrder()
      const event = evt('checkout.session.completed', paidSession(order, sessionId), 'evt_flaky')
      const { processStripeEvent } = await import('@/lib/payments/stripe-events')
      const broken = { ...t.c, orders: { findOne: async () => { throw new Error('db hiccup') } } } as unknown as typeof t.c

      await expect(processStripeEvent(broken, event as never)).rejects.toThrow('db hiccup')
      expect((await t.c.stripeEvents.findOne({ _id: 'evt_flaky' as never }))!.status).toBe('failed')
      expect((await reload(order._id)).paymentStatus).toBe('unpaid')

      expect((await (await deliver(event)).json()).status).toBe('processed')
      expect((await reload(order._id)).paymentStatus).toBe('paid')
    })
  })

  // ---------------------------------------------------------------- success page
  describe('success page is not a source of truth', () => {
    it('visiting it with a real session id never marks anything paid', async () => {
      await seedProduct(t.c)
      const { order, sessionId } = await placeOrder()
      const { default: Page } = await import('@/app/checkout/success/page')
      const before = JSON.stringify(await reload(order._id))

      const element = await Page({ searchParams: Promise.resolve({ session_id: sessionId }) })
      const text = textOf(element)
      expect(text).toMatch(/still processing/)
      expect(text).not.toMatch(/on its way/)
      expect(JSON.stringify(await reload(order._id))).toBe(before)
      expect(stripeMock.retrieve).not.toHaveBeenCalledWith(sessionId) // it does not even ask Stripe
    })

    it('reports "paid" only after the webhook recorded it, and shows no customer details', async () => {
      await seedProduct(t.c)
      const { order, sessionId } = await placeOrder()
      const { default: Page } = await import('@/app/checkout/success/page')
      await deliver(evt('checkout.session.completed', paidSession(order, sessionId)))
      const text = textOf(await Page({ searchParams: Promise.resolve({ session_id: sessionId }) }))
      expect(text).toMatch(/on its way/)
      expect(text).toContain(order.orderNumber)
      expect(text).not.toContain('ada@example.test')
      expect(text).not.toContain('Loop Lane')
    })

    it('shows nothing paid for forged, malformed or missing session ids', async () => {
      const { default: Page } = await import('@/app/checkout/success/page')
      for (const id of ['cs_test_forged1234567890', 'garbage', undefined, "cs_test_'; drop table"]) {
        const text = textOf(await Page({ searchParams: Promise.resolve({ session_id: id }) }))
        expect(text).not.toMatch(/on its way/)
      }
    })
  })

  it('persists orders across a fresh connection (database persistence)', async () => {
    await seedProduct(t.c)
    const { order } = await placeOrder()
    const { MongoClient } = await import('mongodb')
    const other = await new MongoClient(process.env.MONGODB_URI!).connect()
    try {
      const doc = await other.db(process.env.MONGODB_DB).collection('orders').findOne({ _id: order._id })
      expect(doc).toMatchObject({ orderNumber: order.orderNumber, total: order.total, fulfillmentStatus: 'pending_payment' })
    } finally {
      await other.close()
    }
  })
})
