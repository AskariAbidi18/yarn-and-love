import Link from 'next/link'
import { ObjectId } from 'mongodb'
import { getOrdersCollection } from '@/lib/mongodb'
import { stripe } from '@/lib/stripe'
import { ClearCartOnSuccess } from '@/components/clear-cart'
import { contactChannelLabel, getContactLink } from '@/lib/site-config'

export const dynamic = 'force-dynamic'

export default async function CheckoutSuccess({ searchParams }: { searchParams: Promise<{ session_id?: string }> }) {
  const { session_id: sessionId } = await searchParams
  let paid = false
  let reference = ''

  if (sessionId?.startsWith('cs_')) {
    try {
      const session = await stripe.checkout.sessions.retrieve(sessionId)
      const orderId = session.metadata?.orderId
      if (session.payment_status === 'paid' && orderId && ObjectId.isValid(orderId)) {
        const orders = await getOrdersCollection()
        await orders.updateOne(
          { _id: new ObjectId(orderId), checkoutSessionId: session.id, status: 'pending' },
          { $set: { status: 'paid', paidAt: new Date(), customerEmail: session.customer_details?.email ?? null, customerPhone: session.customer_details?.phone ?? null, updatedAt: new Date() } },
        )
        paid = true
        reference = orderId.slice(-8).toUpperCase()
      }
    } catch (error) {
      console.error('[v0] Could not confirm checkout session:', error instanceof Error ? error.message : 'Unknown error')
    }
  }

  const contact = getContactLink('Hello Yarn & Love, I just placed an order.')

  return (
    <main id="main" className="confirmation-page">
      {paid && <ClearCartOnSuccess />}
      <div className="confirmation-mark" aria-hidden="true">{paid ? '♡' : '…'}</div>
      <span className="eyebrow">Yarn & Love</span>
      <h1>{paid ? <>Your little bundle<br /><em>is on its way.</em></> : <>Your payment is<br /><em>still processing.</em></>}</h1>
      <p>{paid ? 'Thank you for choosing handmade. Mum will be in touch to arrange the delivery details.' : 'We could not confirm the payment just yet. If you completed checkout, please message us and we will help.'}</p>
      {reference && <span className="order-reference">Order note · {reference}</span>}
      <div className="confirmation-actions">
        <Link className="button button-primary" href="/">Back to the little shop</Link>
        {contact && <a className="text-link" href={contact.href} {...(contact.external ? { target: '_blank', rel: 'noreferrer' } : {})}>Arrange delivery {contactChannelLabel(contact)}</a>}
      </div>
    </main>
  )
}
