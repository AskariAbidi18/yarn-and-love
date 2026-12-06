import Link from 'next/link'
import { Card, FulfillmentBadge, PageHeader, PaymentBadge } from '@/components/admin/ui'
import { getCollections } from '@/lib/db/collections'
import { requireAdmin } from '@/lib/auth/page-guard'
import { getDashboardMetrics } from '@/lib/admin/dashboard'
import { formatDate } from '@/lib/admin/format'
import { money } from '@/lib/store'

export const dynamic = 'force-dynamic'

function Stat({ label, value, href, hint }: { label: string; value: string | number; href?: string; hint?: string }) {
  const body = (
    <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm transition hover:border-primary/40">
      <p className="text-xs font-medium uppercase tracking-wide text-stone-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-stone-900">{value}</p>
      {hint && <p className="mt-1 text-xs text-stone-400">{hint}</p>}
    </div>
  )
  return href ? <Link href={href}>{body}</Link> : body
}

export default async function Dashboard() {
  await requireAdmin()
  const m = await getDashboardMetrics(await getCollections())
  return (
    <>
      <PageHeader title="Dashboard" subtitle="Live numbers from your database." />
      {m.setupWarnings.length > 0 && (
        <div className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="mb-1 font-semibold">Setup needed</p>
          <ul className="list-disc space-y-1 pl-5">{m.setupWarnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
        </div>
      )}
      {m.needsReview > 0 && (
        <p className="mb-6 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-800">
          {m.needsReview} order{m.needsReview === 1 ? ' needs' : 's need'} your attention (amount mismatch, dispute, or cancelled after payment). Open the order to see why.
        </p>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Total orders" value={m.totalOrders} href="/admin/orders" hint="Paid orders" />
        <Stat label="New orders" value={m.newOrders} href="/admin/orders?status=confirmed" hint="Paid, not started" />
        <Stat label="In production" value={m.inProduction} href="/admin/orders?status=making" hint="Making + ready to ship" />
        <Stat label="Shipped" value={m.shipped} href="/admin/orders?status=shipped" />
        <Stat label="Delivered" value={m.delivered} href="/admin/orders?status=delivered" />
        <Stat
          label="Revenue (paid)"
          value={m.revenue.length ? m.revenue.map((r) => money(r.amount, r.currency)).join(' + ') : '0'}
          hint="Net of partial refunds"
        />
        <Stat label="Pending custom requests" value={m.pendingCustomRequests} href="/admin/custom-requests" hint="New + reviewing" />
        <Stat label="Unpaid checkouts" value={m.pendingCheckouts} href="/admin/orders?status=pending_payment" hint="Open or abandoned" />
        <Stat label="Active products" value={m.activeProducts} href="/admin/products?status=published" />
        <Stat label="Unavailable products" value={m.unavailableProducts} href="/admin/products?status=sold-out" hint="Sold out" />
        <Stat label="Draft products" value={m.draftProducts} href="/admin/products?status=draft" hint="Not on the shop" />
      </div>

      <Card title="Recent orders" className="mt-6" actions={<Link href="/admin/orders" className="text-sm text-primary hover:underline">All orders →</Link>}>
        {m.recentOrders.length === 0 ? (
          <p className="text-sm text-stone-500">No paid orders yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-stone-500"><tr><th className="py-2 pr-4">Order</th><th className="pr-4">Placed</th><th className="pr-4">Customer</th><th className="pr-4">Total</th><th className="pr-4">Status</th><th>Payment</th></tr></thead>
              <tbody>
                {m.recentOrders.map((order) => (
                  <tr key={order.id} className="border-t border-stone-100">
                    <td className="py-2 pr-4 font-medium"><Link href={`/admin/orders/${order.id}`} className="text-primary hover:underline">{order.orderNumber}</Link></td>
                    <td className="pr-4 text-stone-600">{formatDate(order.createdAt)}</td>
                    <td className="pr-4">{order.customer.name ?? order.customer.email ?? '—'}</td>
                    <td className="pr-4">{money(order.total, order.currency)}</td>
                    <td className="pr-4"><FulfillmentBadge status={order.fulfillmentStatus} /></td>
                    <td><PaymentBadge status={order.paymentStatus} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  )
}
