'use client'

import { useEffect } from 'react'
import { useCart } from '@/components/cart-provider'

/** Empties the persisted bag once a payment has been confirmed. */
export function ClearCartOnSuccess() {
  const { clear, ready } = useCart()
  useEffect(() => {
    if (ready) clear()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])
  return null
}
