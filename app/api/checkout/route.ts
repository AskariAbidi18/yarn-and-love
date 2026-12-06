import { randomBytes } from 'node:crypto'
import { NextResponse } from 'next/server'
import { getCollections } from '@/lib/db/collections'
import { rateLimitHit } from '@/lib/auth/rate-limit'
import { parseCookie } from '@/lib/auth/session'
import { HttpError, clientIp, handle, readJson, siteOrigin } from '@/lib/http'
import { checkoutSchema, startCheckout } from '@/lib/orders/checkout'

export const runtime = 'nodejs'

const BROWSER_COOKIE = 'yl_browser'

/**
 * Creates a pending order from the catalog and returns the hosted Stripe Checkout URL.
 * Prices, names and options are read from MongoDB; whatever the browser sends beyond
 * product ids, options and quantities is ignored. Payment is confirmed only by the webhook.
 */
export const POST = handle(async (request) => {
  const parsed = checkoutSchema.safeParse(await readJson(request, 20_000))
  if (!parsed.success) throw new HttpError(400, 'Please check the items in your bag and try again.')

  const c = await getCollections()
  if ((await rateLimitHit(c.db, `checkout-ip:${clientIp(request)}`, 10 * 60 * 1000)) > 30) {
    throw new HttpError(429, 'Too many checkout attempts. Please wait a few minutes and try again.')
  }

  const existing = parseCookie(request.headers.get('cookie'), BROWSER_COOKIE)
  const hasValidCookie = !!existing && /^[A-Za-z0-9_-]{20,64}$/.test(existing)
  const browserId = hasValidCookie ? existing : randomBytes(24).toString('base64url')

  const result = await startCheckout(c, { items: parsed.data.items, browserId, origin: siteOrigin(request) })
  const response = NextResponse.json({ url: result.url })
  if (!hasValidCookie) {
    response.cookies.set(BROWSER_COOKIE, browserId, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 60 * 60 * 24 * 30 })
  }
  return response
})
