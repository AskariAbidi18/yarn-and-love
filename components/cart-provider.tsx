'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  MAX_LINE_QUANTITY,
  lineKey,
  validateSelections,
  type CartProduct,
  type Selections,
} from '@/lib/store'

// Only product ids, option choices and quantities are stored in the browser.
// Prices and names are always re-read from the catalog, and no customer or
// payment details ever touch localStorage.
type StoredItem = { productId: string; quantity: number; selections: Selections }

export type CartLine = {
  key: string
  productId: string
  quantity: number
  selections: Selections
  product: CartProduct | null
  /** Set when the line cannot be bought as stored (removed product, changed options, sold out). */
  problem: string | null
  lineTotal: number
}

type CartContextValue = {
  ready: boolean
  lines: CartLine[]
  count: number
  total: number
  currency: string
  isOpen: boolean
  open: () => void
  close: () => void
  add: (product: CartProduct, selections: Selections, quantity?: number) => void
  setQuantity: (key: string, quantity: number) => void
  remove: (key: string) => void
  storageFailed: boolean
  notice: string
  checkoutBusy: boolean
  checkoutError: string
  canCheckout: boolean
  checkout: () => Promise<void>
  clear: () => void
}

const STORAGE_KEY = 'yarnlove.cart.v1'
const CartContext = createContext<CartContextValue | null>(null)

function sanitize(raw: unknown): StoredItem[] {
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as { items?: unknown }).items)) return []
  const items: StoredItem[] = []
  for (const entry of (raw as { items: unknown[] }).items) {
    if (!entry || typeof entry !== 'object') continue
    const { productId, quantity, selections } = entry as Record<string, unknown>
    if (typeof productId !== 'string' || !productId) continue
    const qty = Number(quantity)
    if (!Number.isInteger(qty) || qty < 1) continue
    const clean: Selections = {}
    if (selections && typeof selections === 'object') {
      for (const [name, value] of Object.entries(selections as Record<string, unknown>)) {
        if (typeof value === 'string') clean[name] = value
      }
    }
    items.push({ productId, quantity: Math.min(qty, MAX_LINE_QUANTITY), selections: clean })
  }
  return items.slice(0, 20)
}

function readStorage(): StoredItem[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    return raw ? sanitize(JSON.parse(raw)) : []
  } catch {
    return []
  }
}

export function CartProvider({
  products,
  catalogFailed = false,
  children,
}: {
  products: CartProduct[]
  /** True when the catalog could not be loaded, so missing products are not treated as removed. */
  catalogFailed?: boolean
  children: ReactNode
}) {
  const [items, setItems] = useState<StoredItem[]>([])
  const [ready, setReady] = useState(false)
  const [isOpen, setOpen] = useState(false)
  const [storageFailed, setStorageFailed] = useState(false)
  const [notice, setNotice] = useState('')
  const [checkoutBusy, setCheckoutBusy] = useState(false)
  const [checkoutError, setCheckoutError] = useState('')

  // Load after mount so server and client markup match, then keep tabs in sync.
  useEffect(() => {
    // Intentional: reading localStorage during render would cause a hydration mismatch.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setItems(readStorage())
    setReady(true)
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY || event.key === null) setItems(readStorage())
    }
    // Returning from Stripe with the back button restores the page from cache.
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) setCheckoutBusy(false)
    }
    window.addEventListener('storage', onStorage)
    window.addEventListener('pageshow', onPageShow)
    return () => {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('pageshow', onPageShow)
    }
  }, [])

  const persist = useCallback((next: StoredItem[]) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, items: next }))
      setStorageFailed(false)
    } catch {
      setStorageFailed(true)
    }
  }, [])

  const update = useCallback(
    (fn: (current: StoredItem[]) => StoredItem[]) => {
      setItems((current) => {
        const next = fn(current)
        persist(next)
        return next
      })
    },
    [persist],
  )

  const catalog = useMemo(() => new Map(products.map((product) => [product.id, product])), [products])

  const lines = useMemo<CartLine[]>(
    () =>
      items.map((item) => {
        const product = catalog.get(item.productId) ?? null
        let problem: string | null = null
        if (!product) {
          problem = catalogFailed
            ? "We couldn't load this piece's details just now."
            : 'This piece is no longer available.'
        } else if (product.availability === 'sold-out') {
          problem = 'This piece is currently unavailable.'
        } else if (!validateSelections(product, item.selections)) {
          problem = 'The options for this piece have changed. Please remove it and choose again.'
        }
        return {
          key: lineKey(item.productId, item.selections),
          ...item,
          product,
          problem,
          lineTotal: product && !problem ? product.priceInCents * item.quantity : 0,
        }
      }),
    [items, catalog, catalogFailed],
  )

  const count = items.reduce((sum, item) => sum + item.quantity, 0)
  const buyable = lines.filter((line) => !line.problem)
  const total = buyable.reduce((sum, line) => sum + line.lineTotal, 0)
  const currency = buyable[0]?.product?.currency ?? products[0]?.currency ?? 'usd'
  const canCheckout = ready && buyable.length > 0 && buyable.length === lines.length

  const add = useCallback<CartContextValue['add']>(
    (product, selections, quantity = 1) => {
      const key = lineKey(product.id, selections)
      update((current) => {
        const existing = current.find((item) => lineKey(item.productId, item.selections) === key)
        if (existing) {
          return current.map((item) =>
            item === existing ? { ...item, quantity: Math.min(item.quantity + quantity, MAX_LINE_QUANTITY) } : item,
          )
        }
        return [...current, { productId: product.id, quantity: Math.min(quantity, MAX_LINE_QUANTITY), selections }].slice(0, 20)
      })
      setCheckoutError('')
      setNotice(`${product.name} added to your bag.`)
      setOpen(true)
    },
    [update],
  )

  const setQuantity = useCallback(
    (key: string, quantity: number) => {
      update((current) =>
        current.flatMap((item) => {
          if (lineKey(item.productId, item.selections) !== key) return [item]
          return quantity > 0 ? [{ ...item, quantity: Math.min(quantity, MAX_LINE_QUANTITY) }] : []
        }),
      )
      setCheckoutError('')
    },
    [update],
  )

  const remove = useCallback((key: string) => setQuantity(key, 0), [setQuantity])
  const clear = useCallback(() => update(() => []), [update])

  const checkout = useCallback(async () => {
    if (!canCheckout || checkoutBusy) return
    setCheckoutBusy(true)
    setCheckoutError('')
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), 25000)
    try {
      const response = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          items: lines.map(({ productId, quantity, selections }) => ({ productId, quantity, selections })),
        }),
      })
      const data = (await response.json().catch(() => ({}))) as { url?: string; error?: string }
      if (!response.ok || !data.url) throw new Error(data.error || 'Checkout could not start. Please try again.')
      window.location.assign(data.url)
    } catch (error) {
      const timedOut = error instanceof DOMException && error.name === 'AbortError'
      setCheckoutError(
        timedOut
          ? 'Checkout is taking longer than expected. Please try again.'
          : error instanceof Error
            ? error.message
            : 'Checkout could not start. Please try again.',
      )
      setCheckoutBusy(false)
    } finally {
      window.clearTimeout(timeout)
    }
  }, [canCheckout, checkoutBusy, lines])

  const value = useMemo<CartContextValue>(
    () => ({
      ready,
      lines,
      count,
      total,
      currency,
      isOpen,
      open: () => setOpen(true),
      close: () => setOpen(false),
      add,
      setQuantity,
      remove,
      storageFailed,
      notice,
      checkoutBusy,
      checkoutError,
      canCheckout,
      checkout,
      clear,
    }),
    [ready, lines, count, total, currency, isOpen, add, setQuantity, remove, storageFailed, notice, checkoutBusy, checkoutError, canCheckout, checkout, clear],
  )

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>
}

export function useCart() {
  const context = useContext(CartContext)
  if (!context) throw new Error('useCart must be used inside <CartProvider>')
  return context
}
