import Link from 'next/link'
import { Badge, Card, PageHeader, buttonClass, inputClass } from '@/components/admin/ui'
import { getCollections } from '@/lib/db/collections'
import { CUSTOM_REQUEST_STATUSES } from '@/lib/db/types'
import { requireAdmin } from '@/lib/auth/page-guard'
import { formatDate } from '@/lib/admin/format'
import { CUSTOM_STATUS_LABELS, listCustomRequests } from '@/lib/custom-requests'

export const dynamic = 'force-dynamic'

export default async function CustomRequests({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin()
  const raw = await searchParams
  const { requests, total, page, pages } = await listCustomRequests(await getCollections(), raw)
  const status = typeof raw.status === 'string' ? raw.status : ''
  const q = typeof raw.q === 'string' ? raw.q : ''
  return (
    <>
      <PageHeader title="Custom requests" subtitle={`${total} request${total === 1 ? '' : 's'}. Dates are UTC.`} />
      <Card className="mb-6">
        <form className="flex flex-wrap gap-3">
          <input name="q" defaultValue={q} placeholder="Search name, contact, description" aria-label="Search" className={`${inputClass} max-w-xs`} />
          <select name="status" defaultValue={status} aria-label="Status" className={`${inputClass} max-w-[12rem]`}><option value="">Any status</option>{CUSTOM_REQUEST_STATUSES.map((s) => <option key={s} value={s}>{CUSTOM_STATUS_LABELS[s]}</option>)}</select>
          <button className={buttonClass.secondary} type="submit">Filter</button>
        </form>
      </Card>
      <Card>
        {requests.length === 0 ? <p className="text-sm text-stone-500">No requests yet.</p> : (
          <ul className="divide-y divide-stone-100">
            {requests.map((r) => (
              <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <Link href={`/admin/custom-requests/${r.id}`} className="font-medium text-primary hover:underline">{r.name}</Link>
                  <p className="line-clamp-2 text-sm text-stone-600">{r.description}</p>
                  <p className="text-xs text-stone-400">{formatDate(r.createdAt)} · {r.email ?? r.phone}</p>
                </div>
                <Badge tone={r.status === 'new' ? 'amber' : r.status === 'declined' || r.status === 'closed' ? 'gray' : r.status === 'completed' ? 'green' : 'blue'}>{CUSTOM_STATUS_LABELS[r.status]}</Badge>
              </li>
            ))}
          </ul>
        )}
        {pages > 1 && <p className="mt-4 text-sm text-stone-500">Page {page} of {pages}{page > 1 && <> · <Link className="text-primary" href={`?${new URLSearchParams({ ...(status && { status }), ...(q && { q }), page: String(page - 1) })}`}>Previous</Link></>}{page < pages && <> · <Link className="text-primary" href={`?${new URLSearchParams({ ...(status && { status }), ...(q && { q }), page: String(page + 1) })}`}>Next</Link></>}</p>}
      </Card>
    </>
  )
}
