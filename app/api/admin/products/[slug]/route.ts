import { getCollections } from '@/lib/db/collections'
import { requireAdminApi } from '@/lib/auth/guard'
import { HttpError, handle, json, readJson } from '@/lib/http'
import { deleteProduct, getAdminProduct, productInputSchema, updateProduct } from '@/lib/products'

export const runtime = 'nodejs'
type Ctx = { params: Promise<{ slug: string }> }

export const GET = handle(async (request, { params }: Ctx) => {
  await requireAdminApi(request)
  const product = await getAdminProduct(await getCollections(), (await params).slug)
  if (!product) throw new HttpError(404, 'Piece not found.')
  return json({ product })
})

export const PUT = handle(async (request, { params }: Ctx) => {
  const admin = await requireAdminApi(request)
  const input = productInputSchema.parse(await readJson(request, 60_000))
  return json({ product: await updateProduct(await getCollections(), (await params).slug, input, admin) })
})

export const DELETE = handle(async (request, { params }: Ctx) => {
  await requireAdminApi(request)
  await deleteProduct(await getCollections(), (await params).slug)
  return json({ ok: true })
})
