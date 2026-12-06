import Link from 'next/link'
import { notFound } from 'next/navigation'
import { OrderActions } from '@/components/admin/order-actions'
import { Card, FulfillmentBadge, PageHeader, PaymentBadge } from '@/components/admin/ui'
import { getCollections } from '@/lib/db/collections'
import { requireAdmin } from '@/lib/auth/page-guard'
import { formatDate } from '@/lib/admin/format'
import { allowedNextStatuses } from '@/lib/orders/lifecycle'
import { getOrder } from '@/lib/orders/service'
import { money, selectionLabel } from '@/lib/store'

export const dynamic = 'force-dynamic'

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><dt className="text-xs uppercase tracking-wide text-stone-500">{label}</dt><dd className="mt-0.5 break-words text-sm">{children || '—'}</dd></div>
}

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin()
  const order = await getOrder(await getCollections(), (await params).id)
  if (!order) notFound()
  const a = order.shippingAddress
  const paid = order.paymentStatus === 'paid' || order.paymentStatus === 'partially_refunded'

  return (
    <>
      <PageHeader
        title={`Order ${order.orderNumber}`}
        subtitle={`Placed ${formatDate(order.createdAt)}`}
        actions={<Link href="/admin/orders" className="text-sm text-primary hover:underline">← All orders</Link>}
      />
      <div className="mb-4 flex flex-wrap gap-2"><FulfillmentBadge status={order.fulfillmentStatus} /><PaymentBadge status={order.paymentStatus} /></div>
      {order.needsReview && <p className="mb-4 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-800"><strong>Needs attention:</strong> {order.needsReview}</p>}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Items">
            <div className="overflow-x-auto"><table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-stone-500"><tr><th className="py-2 pr-4">Product</th><th className="pr-4">Variant</th><th className="pr-4 text-right">Unit price</th><th className="pr-4 text-right">Qty</th><th className="text-right">Line total</th></tr></thead>
              <tbody>{order.items.map((item, i) => (
                <tr key={i} className="border-t border-stone-100"><td className="py-2 pr-4">{item.name}<div className="text-xs text-stone-400">{item.productId}</div></td><td className="pr-4 text-stone-600">{Object.keys(item.selections).length ? selectionLabel(item.selections) : '—'}</td><td className="pr-4 text-right">{money(item.unitAmount, item.currency)}</td><td className="pr-4 text-right">{item.quantity}</td><td className="text-right">{money(item.lineTotal, item.currency)}</td></tr>
              ))}</tbody></table></div>
            <dl className="mt-4 ml-auto max-w-xs space-y-1 text-sm">
              <div className="flex justify-between"><dt className="text-stone-500">Subtotal</dt><dd>{money(order.subtotal, order.currency)}</dd></div>
              <div className="flex justify-between"><dt className="text-stone-500">Shipping</dt><dd>{money(order.shipping, order.currency)}</dd></div>
              <div className="flex justify-between"><dt className="text-stone-500">Discounts</dt><dd>−{money(order.discount, order.currency)}</dd></div>
              <div className="flex justify-between border-t border-stone-200 pt-1 font-semibold"><dt>Total ({order.currency.toUpperCase()})</dt><dd>{money(order.total, order.currency)}</dd></div>
              {order.refundedAmount > 0 && <div className="flex justify-between text-red-700"><dt>Refunded</dt><dd>−{money(order.refundedAmount, order.currency)}</dd></div>}
            </dl>
            <p className="mt-3 text-xs text-stone-400">Prices are a snapshot from when the order was placed. Later product price changes never alter this order.</p>
          </Card>

          <div className="grid gap-6 md:grid-cols-2">
            <Card title="Customer"><dl className="space-y-3"><Field label="Name">{order.customer.name}</Field><Field label="Email">{order.customer.email && <a className="text-primary hover:underline" href={`mailto:${order.customer.email}`}>{order.customer.email}</a>}</Field><Field label="Phone">{order.customer.phone && <a className="text-primary hover:underline" href={`tel:${order.customer.phone}`}>{order.customer.phone}</a>}</Field><Field label="Customer note">{order.customerNote}</Field></dl></Card>
            <Card title="Shipping address">{a ? <address className="text-sm not-italic leading-6">{[a.name, a.line1, a.line2, [a.postalCode, a.city].filter(Boolean).join(' '), a.state, a.country].filter(Boolean).map((line, i) => <div key={i}>{line}</div>)}</address> : <p className="text-sm text-stone-500">Collected when payment completes.</p>}</Card>
          </div>

          <Card title="Payment & Stripe">
            <dl className="grid gap-3 md:grid-cols-2">
              <Field label="Payment status">{order.paymentStatus.replace('_', ' ')}</Field>
              <Field label="Paid at">{order.paidAt ? formatDate(order.paidAt) : ''}</Field>
              <Field label="Checkout session"><code className="text-xs">{order.stripe.checkoutSessionId}</code></Field>
              <Field label="Payment intent"><code className="text-xs">{order.stripe.paymentIntentId}</code></Field>
              <Field label="Charge"><code className="text-xs">{order.stripe.chargeId}</code></Field>
              <Field label="Stripe customer"><code className="text-xs">{order.stripe.customerId}</code></Field>
            </dl>
          </Card>

          <Card title="Order history">
            <ol className="space-y-3">{[...order.history].reverse().map((h, i) => (
              <li key={i} className="border-l-2 border-stone-200 pl-3 text-sm"><div>{h.message}</div><div className="text-xs text-stone-500">{formatDate(h.at)} · {h.actor.type === 'admin' ? h.actor.email : h.actor.type}</div></li>
            ))}</ol>
          </Card>
        </div>

        <div className="space-y-6">
          <OrderActions orderId={order.id} allowedStatuses={allowedNextStatuses(order, 'admin')} canTrack={paid} tracking={order.tracking} />
          <Card title="Internal notes">
            {order.internalNotes.length === 0 ? <p className="text-sm text-stone-500">No notes yet.</p> : (
              <ul className="space-y-3">{[...order.internalNotes].reverse().map((n) => (
                <li key={n.id} className="rounded-lg bg-stone-50 p-3 text-sm"><p className="whitespace-pre-wrap">{n.text}</p><p className="mt-1 text-xs text-stone-500">{n.by} · {formatDate(n.at)}</p></li>
              ))}</ul>
            )}
          </Card>
        </div>
      </div>
    </>
  )
}
