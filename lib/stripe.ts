import 'server-only'
import Stripe from 'stripe'

let client: Stripe | null = null

/** Lazily created so builds and tests never need Stripe credentials. */
export function getStripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY
  if (!key) throw new Error('STRIPE_SECRET_KEY is not configured')
  client ??= new Stripe(key)
  return client
}
