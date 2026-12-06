import { z } from 'zod'
import { getCollections } from '@/lib/db/collections'
import { requireAdminApi } from '@/lib/auth/guard'
import { FULFILLMENT_STATUSES } from '@/lib/db/types'
import { HttpError, handle, json, readJson } from '@/lib/http'
import { changeFulfillmentStatus } from '@/lib/orders/service'

export const runtime = 'nodejs'

const bodySchema = z.object({ status: z.enum(FULFILLMENT_STATUSES) })

export const POST = handle(async (request, { params }: { params: Promise<{ id: string }> }) => {
  const admin = await requireAdminApi(request)
  const body = bodySchema.safeParse(await readJson(request, 2_000))
  if (!body.success) throw new HttpError(400, 'Choose a valid status.')
  const order = await changeFulfillmentStatus(await getCollections(), (await params).id, body.data.status, admin)
  return json({ order })
})
