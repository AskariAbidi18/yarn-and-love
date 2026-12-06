import { z } from 'zod'
import { getCollections } from '@/lib/db/collections'
import { requireAdminApi } from '@/lib/auth/guard'
import { changeCustomRequestStatus } from '@/lib/custom-requests'
import { CUSTOM_REQUEST_STATUSES } from '@/lib/db/types'
import { HttpError, handle, json, readJson } from '@/lib/http'

export const runtime = 'nodejs'

export const POST = handle(async (request, { params }: { params: Promise<{ id: string }> }) => {
  const admin = await requireAdminApi(request)
  const body = z.object({ status: z.enum(CUSTOM_REQUEST_STATUSES) }).safeParse(await readJson(request, 2_000))
  if (!body.success) throw new HttpError(400, 'Choose a valid status.')
  return json({ request: await changeCustomRequestStatus(await getCollections(), (await params).id, body.data.status, admin) })
})
