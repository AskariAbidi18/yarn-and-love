import { NextResponse } from 'next/server'
import { getCollections } from '@/lib/db/collections'
import { processStripeEvent } from '@/lib/payments/stripe-events'
import { getStripe } from '@/lib/stripe'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Stripe webhook. The raw body is verified against STRIPE_WEBHOOK_SECRET before anything
 * is parsed or trusted, then processed idempotently. This is the only route that can mark
 * an order paid.
 */
export async function POST(request: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET
  if (!secret) {
    console.error('[stripe] STRIPE_WEBHOOK_SECRET is not configured; refusing webhook')
    return NextResponse.json({ error: 'Webhook is not configured.' }, { status: 500 })
  }

  const signature = request.headers.get('stripe-signature')
  if (!signature) return NextResponse.json({ error: 'Missing signature.' }, { status: 400 })

  let event
  try {
    // Must be the exact raw text Stripe sent; re-serialised JSON would not verify.
    const payload = await request.text()
    event = getStripe().webhooks.constructEvent(payload, signature, secret)
  } catch {
    return NextResponse.json({ error: 'Invalid signature.' }, { status: 400 })
  }

  try {
    const result = await processStripeEvent(await getCollections(), event)
    // 409 asks Stripe to retry later while another delivery of the same event is mid-flight.
    if (result === 'in_progress') return NextResponse.json({ received: true, status: result }, { status: 409 })
    return NextResponse.json({ received: true, status: result })
  } catch (error) {
    console.error('[stripe] Event handling failed:', event.type, error instanceof Error ? error.message : 'Unknown error')
    // Non-2xx makes Stripe retry with backoff; the claim was released so the retry can run.
    return NextResponse.json({ error: 'Event handling failed.' }, { status: 500 })
  }
}
