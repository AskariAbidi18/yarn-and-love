import { getCollections } from '@/lib/db/collections'
import { requireAdminApi } from '@/lib/auth/guard'
import { handle, json, readJson } from '@/lib/http'
import { createProduct, listAdminProducts, productInputSchema } from '@/lib/products'

export const runtime = 'nodejs'

export const GET = handle(async (request) => {
  await requireAdminApi(request)
  const params = new URL(request.url).searchParams
  return json({ products: await listAdminProducts(await getCollections(), { q: params.get('q') ?? undefined, status: params.get('status') ?? undefined }) })
})

export const POST = handle(async (request) => {
  const admin = await requireAdminApi(request)
  const input = productInputSchema.parse(await readJson(request, 60_000))
  return json({ product: await createProduct(await getCollections(), input, admin) }, { status: 201 })
})
