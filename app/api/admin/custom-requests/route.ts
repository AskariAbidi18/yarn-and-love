import { getCollections } from '@/lib/db/collections'
import { requireAdminApi } from '@/lib/auth/guard'
import { listCustomRequests } from '@/lib/custom-requests'
import { handle, json } from '@/lib/http'

export const runtime = 'nodejs'

export const GET = handle(async (request) => {
  await requireAdminApi(request)
  return json(await listCustomRequests(await getCollections(), Object.fromEntries(new URL(request.url).searchParams)))
})
