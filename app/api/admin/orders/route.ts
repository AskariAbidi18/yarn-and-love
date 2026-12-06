import { getCollections } from '@/lib/db/collections'
import { requireAdminApi } from '@/lib/auth/guard'
import { handle, json } from '@/lib/http'
import { listOrders, parseOrderFilters } from '@/lib/orders/service'

export const runtime = 'nodejs'

export const GET = handle(async (request) => {
  await requireAdminApi(request)
  const filters = parseOrderFilters(Object.fromEntries(new URL(request.url).searchParams))
  return json(await listOrders(await getCollections(), filters))
})
