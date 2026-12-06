'use client'

import { Analytics } from '@vercel/analytics/next'

/** Vercel Analytics for the storefront only: admin pages are never reported. */
export function StorefrontAnalytics() {
  return <Analytics beforeSend={(event) => (new URL(event.url).pathname.startsWith('/admin') ? null : event)} />
}
