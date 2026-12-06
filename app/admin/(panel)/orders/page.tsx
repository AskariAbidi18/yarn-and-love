import Link from 'next/link'
import { Card, FulfillmentBadge, PageHeader, PaymentBadge, buttonClass, inputClass, labelClass } from '@/components/admin/ui'
import { getCollections } from '@/lib/db/collections'
import { FULFILLMENT_STATUSES, PAYMENT_STATUSES } from '@/lib/db/types'
import { requireAdmin } from '@/lib/auth/page-guard'
import { formatDate } from '@/lib/admin/format'
import { FULFILLMENT_LABELS, PAYMENT_LABELS } from '@/lib/orders/lifecycle'
import { listOrders, parseOrderFilters } from '@/lib/orders/service'
import { money } from '@/lib/store'

export const dynamic = 'force-dynamic'

export default async function OrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin()
  const filters = parseOrderFilters(await searchParams)
  const { orders, total, page, pages } = await listOrders(await getCollections(), filters)

  const carry = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) if (value !== undefined && key !== 'page') carry.set(key, String(value))
  const pageHref = (target: number) => `/admin/orders?${new URLSearchParams({ ...Object.fromEntries(carry), page: String(target) })}`

  return (
    <>
      <PageHeader
        title="Orders"
        subtitle={`${total} order${total === 1 ? '' : 's'} match. Dates are UTC.`}
        actions={<a className={buttonClass.secondary} href={`/api/admin/orders/export?${carry}`}>Export CSV</a>}
      />
      <Card className="mb-6">
        <form method="get" className="grid gap-3 md:grid-cols-4">
          <div className="md:col-span-2"><label className={labelClass} htmlFor="q">Search</label><input id="q" name="q" defaultValue={filters.q} placeholder="Order number, name, email, phone, product, Stripe id" className={inputClass} /></div>
          <div><label className={labelClass} htmlFor="status">Fulfillment status</label>
            <select id="status" name="status" defaultValue={filters.status ?? ''} className={inputClass}><option value="">Any</option>{FULFILLMENT_STATUSES.map((s) => <option key={s} value={s}>{FULFILLMENT_LABELS[s]}</option>)}</select></div>
          <div><label className={labelClass} htmlFor="payment">Payment status</label>
            <select id="payment" name="payment" defaultValue={filters.payment ?? ''} className={inputClass}><option value="">Any</option>{PAYMENT_STATUSES.map((s) => <option key={s} value={s}>{PAYMENT_LABELS[s]}</option>)}</select></div>
          <div><label className={labelClass} htmlFor="from">From date</label><input id="from" type="date" name="from" defaultValue={filters.from} className={inputClass} /></div>
          <div><label className={labelClass} htmlFor="to">To date</label><input id="to" type="date" name="to" defaultValue={filters.to} className={inputClass} /></div>
          <div><label className={labelClass} htmlFor="sort">Sort</label>
            <select id="sort" name="sort" defaultValue={filters.sort ?? 'newest'} className={inputClass}><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="total_desc">Highest total</option><option value="total_asc">Lowest total</option></select></div>
          <div><label className={labelClass} htmlFor="scope">Show</label>
            <select id="scope" name="scope" defaultValue={filters.scope ?? 'placed'} className={inputClass}><option value="placed">Paid orders</option><option value="all">Everything, incl. unpaid checkouts</option></select></div>
          <div className="flex gap-2 md:col-span-4"><button className={buttonClass.primary} type="submit">Apply</button><Link className={buttonClass.secondary} href="/admin/orders">Reset</Link></div>
        </form>
      </Card>

      <Card>
        {orders.length === 0 ? (
          <p className="text-sm text-stone-500">No orders match these filters.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-stone-500"><tr><th className="py-2 pr-4">Order</th><th className="pr-4">Placed</th><th className="pr-4">Customer</th><th className="pr-4">Items</th><th className="pr-4">Total</th><th className="pr-4">Status</th><th>Payment</th></tr></thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.id} className="border-t border-stone-100 align-top">
                    <td className="py-2 pr-4 font-medium"><Link href={`/admin/orders/${order.id}`} className="text-primary hover:underline">{order.orderNumber}</Link>{order.needsReview && <span title={order.needsReview} className="ml-1 text-red-600">●</span>}</td>
                    <td className="pr-4 text-stone-600">{formatDate(order.createdAt)}</td>
                    <td className="pr-4">{order.customer.name ?? '—'}<div className="text-xs text-stone-500">{order.customer.email ?? ''}</div></td>
                    <td className="pr-4 text-stone-600">{order.items.reduce((n, i) => n + i.quantity, 0)}</td>
                    <td className="pr-4">{money(order.total, order.currency)}</td>
                    <td className="pr-4"><FulfillmentBadge status={order.fulfillmentStatus} /></td>
                    <td><PaymentBadge status={order.paymentStatus} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 && (
          <div className="mt-4 flex items-center justify-between text-sm">
            <span className="text-stone-500">Page {page} of {pages}</span>
            <div className="flex gap-2">
              {page > 1 && <Link className={buttonClass.secondary} href={pageHref(page - 1)}>Previous</Link>}
              {page < pages && <Link className={buttonClass.secondary} href={pageHref(page + 1)}>Next</Link>}
            </div>
          </div>
        )}
      </Card>
    </>
  )
}
