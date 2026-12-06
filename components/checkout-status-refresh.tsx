'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'

/**
 * The webhook, not this page, confirms payment, and it can land a moment after the customer
 * returns. While the order is still unconfirmed, re-read the (server-rendered) status a few times.
 */
export function CheckoutStatusRefresh({ attempts = 10, everyMs = 3000 }: { attempts?: number; everyMs?: number }) {
  const router = useRouter()
  useEffect(() => {
    let count = 0
    const timer = window.setInterval(() => {
      count += 1
      router.refresh()
      if (count >= attempts) window.clearInterval(timer)
    }, everyMs)
    return () => window.clearInterval(timer)
  }, [router, attempts, everyMs])
  return null
}
