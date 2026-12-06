import { getCollections } from '@/lib/db/collections'
import { requireAdminApi } from '@/lib/auth/guard'
import { getCustomRequest } from '@/lib/custom-requests'
import { HttpError, handle, json } from '@/lib/http'

export const runtime = 'nodejs'

export const GET = handle(async (request, { params }: { params: Promise<{ id: string }> }) => {
  await requireAdminApi(request)
  const found = await getCustomRequest(await getCollections(), (await params).id)
  if (!found) throw new HttpError(404, 'Request not found.')
  return json({ request: found })
})
