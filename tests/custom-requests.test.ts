import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { PNG, configureShop, ctx, hasMongo, makeAdminSession, req, setupDb } from './helpers'

describe.skipIf(!hasMongo)('custom order requests', () => {
  let t: Awaited<ReturnType<typeof setupDb>>
  let cookie: string

  beforeAll(async () => {
    t = await setupDb('custom')
    cookie = (await makeAdminSession(t.c)).cookie
  })
  afterAll(async () => t.teardown())
  beforeEach(async () => {
    await Promise.all([t.c.customRequests.deleteMany({}), t.c.db.collection('rate_limits').deleteMany({}), t.c.db.collection('media.files').deleteMany({}), t.c.db.collection('media.chunks').deleteMany({})])
    await configureShop(t.c)
  })

  const fields = (o: Record<string, string> = {}) => ({ name: 'Mia', email: 'mia@example.test', phone: '', description: 'A little frog in lilac with a scarf', preferredColors: 'lilac, cream', size: 'Palm sized', occasion: 'Birthday', notes: 'Needed by May', ...o })
  const submit = async (o: Record<string, string> = {}, image?: { bytes: Buffer; name?: string }, headers: Record<string, string> = {}) => {
    const { POST } = await import('@/app/api/custom-requests/route')
    const form = new FormData()
    for (const [k, v] of Object.entries(fields(o))) form.set(k, v)
    if (image) form.set('referenceImage', new File([new Uint8Array(image.bytes)], image.name ?? 'ref.png', { type: 'image/png' }))
    return POST(req('/api/custom-requests', { form, sameOrigin: false, headers }), undefined)
  }

  it('stores a request with every field and a timestamp, status "new"', async () => {
    const res = await submit()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true }) // nothing stored is echoed back
    const doc = (await t.c.customRequests.findOne({}))!
    expect(doc).toMatchObject({ name: 'Mia', email: 'mia@example.test', phone: null, description: 'A little frog in lilac with a scarf', preferredColors: 'lilac, cream', size: 'Palm sized', occasion: 'Birthday', notes: 'Needed by May', status: 'new', referenceImageId: null })
    expect(doc.createdAt).toBeInstanceOf(Date)
  })

  it('validates on the server', async () => {
    expect((await submit({ name: '' })).status).toBe(400)
    expect((await submit({ description: 'short' })).status).toBe(400)
    expect((await submit({ email: '', phone: '' })).status).toBe(400) // needs some way to reply
    expect((await submit({ email: 'not-an-email' })).status).toBe(400)
    expect((await submit({ email: '', phone: 'abc' })).status).toBe(400)
    expect((await submit({ description: 'x'.repeat(3001) })).status).toBe(400)
    expect((await submit({ email: '', phone: '+44 7700 900123' })).status).toBe(200) // phone alone is enough
    expect(await t.c.customRequests.countDocuments()).toBe(1)
  })

  it('silently drops honeypot submissions', async () => {
    const res = await submit({ website: 'http://spam.test' })
    expect(res.status).toBe(200)
    expect(await t.c.customRequests.countDocuments()).toBe(0)
  })

  it('does not accept requests while custom orders are switched off', async () => {
    await configureShop(t.c, { customOrders: { open: false, note: 'Paused until June' } })
    const res = await submit()
    expect(res.status).toBe(503)
    expect((await res.json()).error).toBe('Paused until June')
    expect(await t.c.customRequests.countDocuments()).toBe(0)
  })

  it('rate limits a single sender', async () => {
    const statuses: number[] = []
    for (let i = 0; i < 7; i += 1) statuses.push((await submit({}, undefined, { 'x-forwarded-for': '198.51.100.7' })).status)
    expect(statuses.slice(0, 5)).toEqual([200, 200, 200, 200, 200])
    expect(statuses.slice(5)).toEqual([429, 429])
  })

  describe('reference images', () => {
    it('stores them privately: not public, visible only to a signed-in admin', async () => {
      expect((await submit({}, { bytes: PNG })).status).toBe(200)
      const doc = (await t.c.customRequests.findOne({}))!
      const id = doc.referenceImageId!
      expect(id).toMatch(/^[a-f0-9]{24}$/)

      const publicRoute = await import('@/app/api/media/[id]/route')
      expect((await publicRoute.GET(req(`/api/media/${id}`), ctx({ id }))).status).toBe(404)

      const adminRoute = await import('@/app/api/admin/media/[id]/route')
      expect((await adminRoute.GET(req(`/api/admin/media/${id}`), ctx({ id }))).status).toBe(401)
      const ok = await adminRoute.GET(req(`/api/admin/media/${id}`, { cookie }), ctx({ id }))
      expect(ok.status).toBe(200)
      expect(ok.headers.get('cache-control')).toMatch(/no-store/)
      expect(Buffer.from(await ok.arrayBuffer()).equals(PNG)).toBe(true)
    })
    it('rejects non-images and oversize files, and saves nothing', async () => {
      expect((await submit({}, { bytes: Buffer.from('<svg onload="alert(1)"/>') })).status).toBe(415)
      expect((await submit({}, { bytes: Buffer.concat([PNG, Buffer.alloc(4 * 1024 * 1024)]) })).status).toBe(413)
      expect(await t.c.db.collection('media.files').countDocuments()).toBe(0)
    })
  })

  describe('admin side', () => {
    it('requires authentication', async () => {
      const list = await import('@/app/api/admin/custom-requests/route')
      expect((await list.GET(req('/api/admin/custom-requests'), undefined)).status).toBe(401)
    })
    it('lists, filters, searches, updates status with history, and takes notes', async () => {
      await submit({ name: 'Mia' })
      await submit({ name: 'Noor', description: 'A crochet teapot cosy for my gran' })
      const list = await import('@/app/api/admin/custom-requests/route')
      const all = await (await list.GET(req('/api/admin/custom-requests', { cookie }), undefined)).json()
      expect(all.total).toBe(2)
      expect((await (await list.GET(req('/api/admin/custom-requests?q=teapot', { cookie }), undefined)).json()).requests.map((r: { name: string }) => r.name)).toEqual(['Noor'])
      expect((await (await list.GET(req('/api/admin/custom-requests?q=.*', { cookie }), undefined)).json()).total).toBe(0)

      const id = all.requests.find((r: { name: string }) => r.name === 'Mia').id as string
      const { POST: setStatus } = await import('@/app/api/admin/custom-requests/[id]/status/route')
      expect((await setStatus(req(`/x/${id}`, { cookie, json: { status: 'quoted' } }), ctx({ id }))).status).toBe(200)
      expect((await setStatus(req(`/x/${id}`, { cookie, json: { status: 'whatever' } }), ctx({ id }))).status).toBe(400)
      const { POST: addNote } = await import('@/app/api/admin/custom-requests/[id]/notes/route')
      expect((await addNote(req(`/x/${id}`, { cookie, json: { text: 'Quoted 35 by email' } }), ctx({ id }))).status).toBe(200)

      const { GET: detail } = await import('@/app/api/admin/custom-requests/[id]/route')
      const { request: saved } = await (await detail(req(`/x/${id}`, { cookie }), ctx({ id }))).json()
      expect(saved.status).toBe('quoted')
      expect(saved.internalNotes[0]).toMatchObject({ text: 'Quoted 35 by email', by: 'admin@example.test' })
      expect(saved.history.map((h: { message: string }) => h.message)).toEqual(['Request received.', 'Status changed from New to Quote sent.', 'Internal note added.'])
      expect((await (await list.GET(req('/api/admin/custom-requests?status=quoted', { cookie }), undefined)).json()).total).toBe(1)
      expect((await detail(req('/x/nope', { cookie }), ctx({ id: 'nope' }))).status).toBe(404)
    })
  })
})
