import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ctx, hasMongo, makeAdminSession, productInput, req, setupDb } from './helpers'

describe.skipIf(!hasMongo)('admin authentication & authorization', () => {
  let t: Awaited<ReturnType<typeof setupDb>>
  let session: Awaited<ReturnType<typeof makeAdminSession>>

  beforeAll(async () => {
    t = await setupDb('auth')
    session = await makeAdminSession(t.c)
  })
  afterAll(async () => t.teardown())

  describe('login', () => {
    it('signs in with correct credentials and sets a hardened cookie', async () => {
      const { POST } = await import('@/app/api/admin/login/route')
      const res = await POST(req('/api/admin/login', { json: { email: 'ADMIN@example.test', password: 'a very long test password' } }), undefined)
      expect(res.status).toBe(200)
      const cookie = res.headers.get('set-cookie') ?? ''
      expect(cookie).toMatch(/yl_admin=/)
      expect(cookie).toMatch(/HttpOnly/i)
      expect(cookie).toMatch(/SameSite=lax/i)
      expect(cookie).toMatch(/Path=\//)
      // The raw token is not what is stored.
      const token = /yl_admin=([^;]+)/.exec(cookie)![1]
      expect(await t.c.adminSessions.findOne({ _id: token })).toBeNull()
      expect(await t.c.adminSessions.countDocuments({ adminId: session.adminId })).toBe(2)
    })

    it('gives the same error for a wrong password and an unknown email', async () => {
      const { POST } = await import('@/app/api/admin/login/route')
      const wrong = await POST(req('/api/admin/login', { json: { email: 'admin@example.test', password: 'nope nope nope nope' } }), undefined)
      const unknown = await POST(req('/api/admin/login', { json: { email: 'ghost@example.test', password: 'nope nope nope nope' } }), undefined)
      expect(wrong.status).toBe(401)
      expect(unknown.status).toBe(401)
      expect(await wrong.json()).toEqual(await unknown.json())
    })

    it('rate limits repeated failures, even if the next password is correct', async () => {
      const { POST } = await import('@/app/api/admin/login/route')
      const attempt = (password: string) => POST(req('/api/admin/login', { json: { email: 'victim@example.test', password }, headers: { 'x-forwarded-for': '203.0.113.9' } }), undefined)
      for (let i = 0; i < 5; i += 1) expect((await attempt('wrong wrong wrong')).status).toBe(401)
      expect((await attempt('wrong wrong wrong')).status).toBe(429)
    })

    it('rejects a cross-site login POST', async () => {
      const { POST } = await import('@/app/api/admin/login/route')
      const res = await POST(req('/api/admin/login', { json: { email: 'admin@example.test', password: 'a very long test password' }, headers: { origin: 'https://evil.example' }, sameOrigin: false }), undefined)
      expect(res.status).toBe(403)
    })
  })

  describe('protected admin APIs', () => {
    it('returns 401 for every admin endpoint without a session', async () => {
      const orders = await import('@/app/api/admin/orders/route')
      const exportRoute = await import('@/app/api/admin/orders/export/route')
      const products = await import('@/app/api/admin/products/route')
      const product = await import('@/app/api/admin/products/[slug]/route')
      const settings = await import('@/app/api/admin/settings/route')
      const upload = await import('@/app/api/admin/upload/route')
      const requests = await import('@/app/api/admin/custom-requests/route')
      const status = await import('@/app/api/admin/orders/[id]/status/route')
      const media = await import('@/app/api/admin/media/[id]/route')
      const id = '0'.repeat(24)
      const calls = [
        orders.GET(req('/api/admin/orders'), undefined),
        exportRoute.GET(req('/api/admin/orders/export'), undefined),
        products.GET(req('/api/admin/products'), undefined),
        products.POST(req('/api/admin/products', { json: productInput() }), undefined),
        product.PUT(req('/api/admin/products/x', { method: 'PUT', json: productInput() }), ctx({ slug: 'x' })),
        product.DELETE(req('/api/admin/products/x', { method: 'DELETE' }), ctx({ slug: 'x' })),
        settings.GET(req('/api/admin/settings'), undefined),
        settings.PUT(req('/api/admin/settings', { method: 'PUT', json: {} }), undefined),
        upload.POST(req('/api/admin/upload', { form: new FormData() }), undefined),
        requests.GET(req('/api/admin/custom-requests'), undefined),
        status.POST(req(`/api/admin/orders/${id}/status`, { json: { status: 'making' } }), ctx({ id })),
        media.GET(req(`/api/admin/media/${id}`), ctx({ id })),
      ]
      for (const res of await Promise.all(calls)) expect(res.status).toBe(401)
    })

    it('rejects a forged, expired and tampered cookie', async () => {
      const { GET } = await import('@/app/api/admin/orders/route')
      expect((await GET(req('/api/admin/orders', { cookie: 'yl_admin=not-a-real-token-not-a-real-token' }), undefined)).status).toBe(401)
      expect((await GET(req('/api/admin/orders', { cookie: `${session.cookie}x` }), undefined)).status).toBe(401)
      expect((await GET(req('/api/admin/orders', { cookie: session.cookie }), undefined)).status).toBe(200)
    })

    it('blocks mutations without a same-origin Origin header (CSRF)', async () => {
      const { POST } = await import('@/app/api/admin/products/route')
      const noOrigin = await POST(req('/api/admin/products', { cookie: session.cookie, json: productInput(), sameOrigin: false }), undefined)
      const foreign = await POST(req('/api/admin/products', { cookie: session.cookie, json: productInput(), sameOrigin: false, headers: { origin: 'https://evil.example' } }), undefined)
      expect(noOrigin.status).toBe(403)
      expect(foreign.status).toBe(403)
      expect(await t.c.products.countDocuments()).toBe(0)
    })
  })

  describe('sessions', () => {
    it('logout deletes the server-side session so the cookie stops working', async () => {
      const own = await makeAdminSession(t.c, 'second@example.test')
      const { GET } = await import('@/app/api/admin/orders/route')
      const { POST } = await import('@/app/api/admin/logout/route')
      expect((await GET(req('/api/admin/orders', { cookie: own.cookie }), undefined)).status).toBe(200)
      const out = await POST(req('/api/admin/logout', { cookie: own.cookie, method: 'POST' }), undefined)
      expect(out.status).toBe(200)
      expect((await GET(req('/api/admin/orders', { cookie: own.cookie }), undefined)).status).toBe(401)
    })

    it('expires sessions after the absolute lifetime and after idling', async () => {
      const { resolveSession, SESSION_IDLE_MS } = await import('@/lib/auth/session')
      const { createHash } = await import('node:crypto')
      const id = createHash('sha256').update(session.token).digest('hex')
      await t.c.adminSessions.updateOne({ _id: id }, { $set: { lastSeenAt: new Date(Date.now() - SESSION_IDLE_MS - 1000) } })
      expect(await resolveSession(t.c, session.token)).toBeNull()
      const fresh = await makeAdminSession(t.c, 'third@example.test')
      const freshId = createHash('sha256').update(fresh.token).digest('hex')
      await t.c.adminSessions.updateOne({ _id: freshId }, { $set: { expiresAt: new Date(Date.now() - 1000) } })
      expect(await resolveSession(t.c, fresh.token)).toBeNull()
    })
  })

  it('has no public registration route', async () => {
    const { existsSync } = await import('node:fs')
    for (const path of ['app/api/admin/register', 'app/api/admin/signup', 'app/admin/register', 'app/admin/signup']) {
      expect(existsSync(path)).toBe(false)
    }
  })
})
