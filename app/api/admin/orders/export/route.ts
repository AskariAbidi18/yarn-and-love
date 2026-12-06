import { getCollections } from '@/lib/db/collections'
import { requireAdminApi } from '@/lib/auth/guard'
import { handle } from '@/lib/http'
import { exportOrdersCsv, parseOrderFilters } from '@/lib/orders/service'

export const runtime = 'nodejs'

/** CSV export of the current filters. Contains customer data, so it is admin-only and never cached. */
export const GET = handle(async (request) => {
  await requireAdminApi(request)
  const filters = parseOrderFilters(Object.fromEntries(new URL(request.url).searchParams))
  const csv = await exportOrdersCsv(await getCollections(), filters)
  const stamp = new Date().toISOString().slice(0, 10)
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="yarn-and-love-orders-${stamp}.csv"`,
      'Cache-Control': 'no-store',
    },
  })
})
