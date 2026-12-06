import { getCollections } from '@/lib/db/collections'
import { requireAdminApi } from '@/lib/auth/guard'
import { HttpError, handle, json } from '@/lib/http'
import { getOrder } from '@/lib/orders/service'

export const runtime = 'nodejs'

export const GET = handle(async (request, { params }: { params: Promise<{ id: string }> }) => {
  await requireAdminApi(request)
  const order = await getOrder(await getCollections(), (await params).id)
  if (!order) throw new HttpError(404, 'Order not found.')
  return json({ order })
})
