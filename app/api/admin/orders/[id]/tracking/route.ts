import { getCollections } from '@/lib/db/collections'
import { requireAdminApi } from '@/lib/auth/guard'
import { handle, json, readJson } from '@/lib/http'
import { setTracking, trackingSchema } from '@/lib/orders/service'

export const runtime = 'nodejs'

export const PUT = handle(async (request, { params }: { params: Promise<{ id: string }> }) => {
  const admin = await requireAdminApi(request)
  const body = trackingSchema.parse(await readJson(request, 5_000))
  return json({ order: await setTracking(await getCollections(), (await params).id, body, admin) })
})
