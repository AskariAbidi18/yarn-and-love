import Link from 'next/link'
import { getCollections } from '@/lib/db/collections'
import { ClearCartOnSuccess } from '@/components/clear-cart'
import { CheckoutStatusRefresh } from '@/components/checkout-status-refresh'
import { getSettings } from '@/lib/settings'
import { contactChannelLabel, getContactLink } from '@/lib/site-config'

export const dynamic = 'force-dynamic'

type State = 'paid' | 'processing' | 'closed'

/**
 * Read-only. This page only REPORTS what the verified Stripe webhook has already recorded.
 * It never writes to the database, so visiting it (with any session_id) cannot mark anything paid.
 */
export default async function CheckoutSuccess({ searchParams }: { searchParams: Promise<{ session_id?: string }> }) {
  const { session_id: sessionId } = await searchParams
  let state: State = 'processing'
  let reference = ''

  if (sessionId && /^cs_[A-Za-z0-9_]{10,200}$/.test(sessionId)) {
    try {
      const { orders } = await getCollections()
      const order = await orders.findOne({ 'stripe.checkoutSessionId': sessionId }, { projection: { orderNumber: 1, paymentStatus: 1, fulfillmentStatus: 1 } })
      if (order) {
        if (['paid', 'partially_refunded', 'refunded'].includes(order.paymentStatus)) {
          state = 'paid'
          reference = order.orderNumber
        } else if (order.fulfillmentStatus === 'cancelled') {
          state = 'closed'
        }
      }
    } catch (error) {
      console.error('[checkout] Could not read order status:', error instanceof Error ? error.message : 'Unknown error')
    }
  } else {
    state = 'closed'
  }

  const settings = await getSettings()
  const contact = getContactLink(settings, 'Hello Yarn & Love, I just placed an order.')

  return (
    <main id="main" className="confirmation-page">
      {state === 'paid' && <ClearCartOnSuccess />}
      {state === 'processing' && <CheckoutStatusRefresh />}
      <div className="confirmation-mark" aria-hidden="true">{state === 'paid' ? '♡' : '…'}</div>
      <span className="eyebrow">Yarn & Love</span>
      <h1>
        {state === 'paid' ? <>Your little bundle<br /><em>is on its way.</em></> : state === 'closed' ? <>We couldn&apos;t find<br /><em>a paid order.</em></> : <>Your payment is<br /><em>still processing.</em></>}
      </h1>
      <p>
        {state === 'paid'
          ? 'Thank you for choosing handmade. Mum will be in touch to arrange the delivery details.'
          : state === 'closed'
            ? 'This checkout did not complete, so nothing was charged for it. Your bag is still saved if you would like to try again.'
            : 'We are waiting for the payment to be confirmed. This page will update by itself. If you completed checkout and this stays here, please message us and we will help.'}
      </p>
      {reference && <span className="order-reference">Order · {reference}</span>}
      <div className="confirmation-actions">
        <Link className="button button-primary" href="/">Back to the little shop</Link>
        {contact && <a className="text-link" href={contact.href} {...(contact.external ? { target: '_blank', rel: 'noreferrer' } : {})}>Arrange delivery {contactChannelLabel(contact)}</a>}
      </div>
    </main>
  )
}
