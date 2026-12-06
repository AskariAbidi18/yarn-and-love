'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useRef } from 'react'
import { ArrowRight, Heart, Minus, Plus, X } from 'lucide-react'
import { useCart } from '@/components/cart-provider'
import { useSettings } from '@/components/settings-provider'
import { MAX_LINE_QUANTITY, money, selectionLabel } from '@/lib/store'

export function CartDrawer() {
  const cart = useCart()
  const settings = useSettings()
  const dialogRef = useRef<HTMLElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const { isOpen, close } = cart

  // Focus management, focus trap, Escape to close and scroll lock while open.
  useEffect(() => {
    if (!isOpen) return
    const dialog = dialogRef.current
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus()

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        close()
        return
      }
      if (event.key !== 'Tab' || !dialog) return
      const focusable = dialog.querySelectorAll<HTMLElement>('a[href], button:not(:disabled), [tabindex]:not([tabindex="-1"])')
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault()
        last?.focus()
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault()
        first?.focus()
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow
      if (previousFocus?.isConnected) previousFocus.focus()
    }
  }, [isOpen, close])

  return (
    <>
      {/* Announces additions to screen-reader users without moving focus. */}
      <p className="sr-only" role="status" aria-live="polite">{cart.notice}</p>
      {isOpen && (
        <div className="cart-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) close() }}>
          <aside className="cart-panel" role="dialog" aria-modal="true" aria-labelledby="cart-title" ref={dialogRef}>
            <div className="cart-header">
              <div>
                <span className="eyebrow">Your little bundle</span>
                <h2 className="font-serif" id="cart-title">The bag <span>({cart.count})</span></h2>
              </div>
              <button ref={closeRef} type="button" className="close-cart" onClick={close} aria-label="Close shopping bag"><X size={20} /></button>
            </div>

            {!cart.ready ? (
              <div className="cart-loading" aria-busy="true" aria-label="Loading your bag">
                {[0, 1].map((i) => <div className="cart-skeleton" key={i}><span /><div><i /><i /></div></div>)}
              </div>
            ) : cart.lines.length === 0 ? (
              <div className="cart-empty">
                <div className="empty-heart"><Heart size={25} /></div>
                <p>Your bag is waiting for something lovely.</p>
                <Link className="button button-primary" href="/#shop" onClick={close}>Browse little things</Link>
              </div>
            ) : (
              <>
                <ul className="cart-items" aria-label="Items in your bag">
                  {cart.lines.map((line) => (
                    <li className={line.problem ? 'cart-item has-problem' : 'cart-item'} key={line.key}>
                      {line.product ? (
                        <Link href={`/products/${line.productId}`} onClick={close} className="cart-item-image" tabIndex={-1} aria-hidden="true">
                          <Image src={line.product.image} alt="" width={84} height={96} />
                        </Link>
                      ) : (
                        <span className="cart-item-image cart-item-placeholder" aria-hidden="true"><Heart size={18} /></span>
                      )}
                      <div className="cart-item-info">
                        <h3 className="font-serif">
                          {line.product ? <Link href={`/products/${line.productId}`} onClick={close}>{line.product.name}</Link> : 'A piece from your bag'}
                        </h3>
                        {line.product && !line.problem && <span>{money(line.product.priceInCents, line.product.currency)}</span>}
                        {Object.keys(line.selections).length > 0 && <span className="cart-item-options">{selectionLabel(line.selections)}</span>}
                        {line.problem && <span className="cart-item-problem" role="alert">{line.problem}</span>}
                        <div className="cart-item-controls">
                          {!line.problem && (
                            <div className="quantity-control" role="group" aria-label={`Quantity for ${line.product?.name ?? 'item'}`}>
                              <button type="button" onClick={() => cart.setQuantity(line.key, line.quantity - 1)} aria-label={`Remove one ${line.product?.name ?? 'item'}`}><Minus size={13} /></button>
                              <span aria-live="polite">{line.quantity}</span>
                              <button type="button" onClick={() => cart.setQuantity(line.key, line.quantity + 1)} disabled={line.quantity >= MAX_LINE_QUANTITY} aria-label={`Add one ${line.product?.name ?? 'item'}`}><Plus size={13} /></button>
                            </div>
                          )}
                          <button type="button" className="remove-line" onClick={() => cart.remove(line.key)} aria-label={`Remove ${line.product?.name ?? 'item'} from bag`}>Remove</button>
                        </div>
                      </div>
                      {!line.problem && line.product && <span className="cart-line-total">{money(line.lineTotal, line.product.currency)}</span>}
                    </li>
                  ))}
                </ul>
                <div className="cart-footer">
                  <div className="cart-total"><span>Little bundle total</span><strong>{money(cart.total, cart.currency)}</strong></div>
                  <p className="shipping-note">{settings.shippingNote}</p>
                  {cart.storageFailed && <p className="cart-warning" role="status">Your bag could not be saved on this device, so it may be empty after a refresh.</p>}
                  {cart.checkoutError && <p className="checkout-error" role="alert">{cart.checkoutError}</p>}
                  <button type="button" className="button button-primary checkout-button" onClick={cart.checkout} disabled={!cart.canCheckout || cart.checkoutBusy}>
                    {cart.checkoutBusy ? 'Getting your checkout ready…' : <>Continue to secure checkout <ArrowRight size={16} /></>}
                  </button>
                  {!cart.canCheckout && cart.lines.some((line) => line.problem) && <p className="secure-note">Remove the unavailable items above to continue.</p>}
                  <p className="secure-note">Secure payment, handled by Stripe</p>
                </div>
              </>
            )}
          </aside>
        </div>
      )}
    </>
  )
}
