import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PNG, configureShop, ctx, hasMongo, makeAdminSession, productInput, req, setupDb } from './helpers'

describe.skipIf(!hasMongo)('product management (MongoDB)', () => {
  let t: Awaited<ReturnType<typeof setupDb>>
  let cookie: string

  beforeAll(async () => {
    t = await setupDb('products')
    cookie = (await makeAdminSession(t.c)).cookie
    await configureShop(t.c)
  })
  afterAll(async () => t.teardown())

  const create = async (overrides: Record<string, unknown> = {}) => {
    const { POST } = await import('@/app/api/admin/products/route')
    return POST(req('/api/admin/products', { cookie, json: productInput(overrides) }), undefined)
  }

  it('creates a product, generating a slug and using the store currency', async () => {
    const res = await create({ name: 'Cosy Mug Hug', priceInCents: 1800 })
    expect(res.status).toBe(201)
    const { product } = await res.json()
    expect(product.slug).toBe('cosy-mug-hug')
    expect(product.currency).toBe('usd')
    expect(await t.c.products.countDocuments({ slug: 'cosy-mug-hug' })).toBe(1)
  })

  it('suffixes duplicate generated slugs but rejects a duplicate explicit slug', async () => {
    const a = await (await create({ name: 'Twin' })).json()
    const b = await (await create({ name: 'Twin' })).json()
    expect(a.product.slug).toBe('twin')
    expect(b.product.slug).toBe('twin-2')
    expect((await create({ name: 'Other', slug: 'twin' })).status).toBe(409)
  })

  it('validates input on the server', async () => {
    expect((await create({ name: '' })).status).toBe(400)
    expect((await create({ priceInCents: 0 })).status).toBe(400)
    expect((await create({ priceInCents: 12.5 })).status).toBe(400)
    expect((await create({ priceInCents: -100 })).status).toBe(400)
    expect((await create({ category: 'Not a category' })).status).toBe(400)
    expect((await create({ images: ['https://tracker.example/x.png'] })).status).toBe(400)
    expect((await create({ images: ['/images/../../etc/passwd'] })).status).toBe(400)
    expect((await create({ status: 'published', images: [] })).status).toBe(400)
    expect((await create({ options: [{ name: 'Size', values: [] }] })).status).toBe(400)
    expect((await create({ colors: ['Red', 'red'] })).status).toBe(400)
    expect((await create({ name: 'X', slug: 'Bad Slug!' })).status).toBe(400)
  })

  it('updates price, description, variants, inventory and publication, and the storefront sees it immediately', async () => {
    const { product } = await (await create({ name: 'Edit Me', priceInCents: 1000 })).json()
    const { PUT } = await import('@/app/api/admin/products/[slug]/route')
    const res = await PUT(
      req(`/api/admin/products/${product.slug}`, { method: 'PUT', cookie, json: productInput({ name: 'Edit Me', priceInCents: 1500, description: 'New words', colors: ['Blush', 'Lilac'], options: [{ name: 'Size', values: ['S', 'L'] }], availability: 'in-stock', inventory: 4, featured: true, productionTime: '2 weeks', status: 'published' }) }),
      ctx({ slug: product.slug }),
    )
    expect(res.status).toBe(200)

    const { getCatalog, getProduct } = await import('@/lib/catalog')
    const live = (await getCatalog()).find((p) => p.id === product.slug)!
    expect(live.priceInCents).toBe(1500)
    expect(live.description).toBe('New words')
    expect(live.colors).toEqual(['Blush', 'Lilac'])
    expect(live.options).toEqual([{ name: 'Size', values: ['S', 'L'] }])
    expect(live.availability).toBe('in-stock')
    expect(live.featured).toBe(true)
    expect((await getProduct(product.slug))?.productionTime).toBe('2 weeks')
  })

  it('unpublishing hides a product from the storefront; sold-out and zero stock show as unavailable', async () => {
    const { product } = await (await create({ name: 'Hide Me' })).json()
    const { PUT } = await import('@/app/api/admin/products/[slug]/route')
    const { getCatalog, getProduct } = await import('@/lib/catalog')
    const put = (overrides: Record<string, unknown>) => PUT(req(`/api/admin/products/${product.slug}`, { method: 'PUT', cookie, json: productInput({ name: 'Hide Me', ...overrides }) }), ctx({ slug: product.slug }))

    await put({ status: 'draft' })
    expect((await getCatalog()).some((p) => p.id === product.slug)).toBe(false)
    expect(await getProduct(product.slug)).toBeNull()

    await put({ status: 'published', availability: 'sold-out' })
    expect((await getProduct(product.slug))?.availability).toBe('sold-out')

    await put({ status: 'published', availability: 'in-stock', inventory: 0 })
    expect((await getProduct(product.slug))?.availability).toBe('sold-out')
  })

  it('never changes a slug after creation', async () => {
    const { product } = await (await create({ name: 'Fixed Slug' })).json()
    const { PUT } = await import('@/app/api/admin/products/[slug]/route')
    const res = await PUT(req(`/api/admin/products/${product.slug}`, { method: 'PUT', cookie, json: productInput({ name: 'Fixed Slug', slug: 'renamed' }) }), ctx({ slug: product.slug }))
    expect(res.status).toBe(400)
  })

  it('deletes a product and returns 404 afterwards', async () => {
    const { product } = await (await create({ name: 'Delete Me' })).json()
    const { DELETE, GET } = await import('@/app/api/admin/products/[slug]/route')
    expect((await DELETE(req(`/api/admin/products/${product.slug}`, { method: 'DELETE', cookie }), ctx({ slug: product.slug }))).status).toBe(200)
    expect(await t.c.products.countDocuments({ slug: product.slug })).toBe(0)
    expect((await GET(req(`/api/admin/products/${product.slug}`, { cookie }), ctx({ slug: product.slug }))).status).toBe(404)
    expect((await DELETE(req(`/api/admin/products/${product.slug}`, { method: 'DELETE', cookie }), ctx({ slug: product.slug }))).status).toBe(404)
  })

  describe('images', () => {
    const upload = async (bytes: Buffer, name = 'a.png', type = 'image/png') => {
      const { POST } = await import('@/app/api/admin/upload/route')
      const form = new FormData()
      form.set('file', new File([new Uint8Array(bytes)], name, { type }))
      return POST(req('/api/admin/upload', { cookie, form }), undefined)
    }

    it('stores a valid image and serves it publicly with immutable caching', async () => {
      const res = await upload(PNG)
      expect(res.status).toBe(201)
      const { url } = await res.json()
      expect(url).toMatch(/^\/api\/media\/[a-f0-9]{24}$/)
      const { GET } = await import('@/app/api/media/[id]/route')
      const served = await GET(req(url), ctx({ id: url.split('/').pop()! }))
      expect(served.status).toBe(200)
      expect(served.headers.get('content-type')).toBe('image/png')
      expect(served.headers.get('cache-control')).toMatch(/immutable/)
      expect(Buffer.from(await served.arrayBuffer()).equals(PNG)).toBe(true)
    })

    it('rejects SVG, scripts disguised as images, empty files and oversize files', async () => {
      expect((await upload(Buffer.from('<svg><script>alert(1)</script></svg>'), 'x.png', 'image/png')).status).toBe(415)
      expect((await upload(Buffer.from('<?php system($_GET[1]); ?>'), 'shell.png', 'image/png')).status).toBe(415)
      expect((await upload(Buffer.alloc(0))).status).toBe(400)
      expect((await upload(Buffer.concat([PNG, Buffer.alloc(4 * 1024 * 1024)]))).status).toBe(413)
    })

    it('keeps image order, and deletes removed uploads from storage', async () => {
      const urls: string[] = []
      for (let i = 0; i < 3; i += 1) urls.push((await (await upload(Buffer.concat([PNG, Buffer.from([i])]))).json()).url)
      const reordered = [urls[2], urls[0], urls[1]]
      const { product } = await (await create({ name: 'Photo Order', images: reordered })).json()
      const { getProduct } = await import('@/lib/catalog')
      const live = (await getProduct(product.slug))!
      expect([live.image, ...live.gallery]).toEqual(reordered)

      const { PUT } = await import('@/app/api/admin/products/[slug]/route')
      await PUT(req(`/api/admin/products/${product.slug}`, { method: 'PUT', cookie, json: productInput({ name: 'Photo Order', images: [urls[0]] }) }), ctx({ slug: product.slug }))
      const { GET } = await import('@/app/api/media/[id]/route')
      expect((await GET(req(urls[2]), ctx({ id: urls[2].split('/').pop()! }))).status).toBe(404) // removed photo is gone
      expect((await GET(req(urls[0]), ctx({ id: urls[0].split('/').pop()! }))).status).toBe(200) // kept photo remains
    })
  })
})
