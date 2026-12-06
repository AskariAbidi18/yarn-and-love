'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { Menu, ShoppingBag, X } from 'lucide-react'
import { useCart } from '@/components/cart-provider'
import { useSettings } from '@/components/settings-provider'
import { contactChannelLabel, getContactLink } from '@/lib/site-config'

const logoUrl = 'https://hebbkx1anhila5yf.public.blob.vercel-storage.com/image-wwHjJZnvMFo42rZcNJp1Rhr454kPip.png'

export function SiteHeader() {
  const { count, open } = useCart()
  const [menuOpen, setMenuOpen] = useState(false)
  const settings = useSettings()

  // Close the mobile menu with Escape, and reset it when the layout switches to desktop.
  useEffect(() => {
    if (!menuOpen) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenuOpen(false) }
    const wide = window.matchMedia('(min-width: 801px)')
    const onChange = () => { if (wide.matches) setMenuOpen(false) }
    document.addEventListener('keydown', onKey)
    wide.addEventListener('change', onChange)
    return () => {
      document.removeEventListener('keydown', onKey)
      wide.removeEventListener('change', onChange)
    }
  }, [menuOpen])

  const close = () => setMenuOpen(false)

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <div className="announcement">
        {!settings.storeOpen ? (
          settings.storeClosedMessage || 'The shop is taking a little break. Please check back soon.'
        ) : settings.announcement.enabled && settings.announcement.text ? (
          settings.announcement.text
        ) : (
          <>A little love, looped by loop <span aria-hidden="true">♡</span> Made by hand{settings.location ? ` in ${settings.location}` : ' with love'}</>
        )}
      </div>
      <header className="site-header">
        <Link className="brand-lockup" href="/" aria-label="Yarn & Love home">
          <Image src={logoUrl} alt="" width={56} height={56} className="brand-mark" unoptimized />
          <span className="brand-name">yarn <i>&</i> love</span>
        </Link>
        <nav id="main-nav" className={menuOpen ? 'main-nav is-open' : 'main-nav'} aria-label="Main navigation">
          <Link href="/#shop" onClick={close}>Shop the little things</Link>
          <Link href="/#story" onClick={close}>Our little story</Link>
          {settings.customOrdersOpen ? (
            <Link href="/custom-order" onClick={close}>Custom requests</Link>
          ) : (
            <Link href="/#custom" onClick={close}>Custom requests</Link>
          )}
        </nav>
        <div className="header-actions">
          <button className="bag-button" type="button" onClick={open} aria-label={`Open shopping bag, ${count} ${count === 1 ? 'item' : 'items'}`}>
            <ShoppingBag size={18} strokeWidth={1.7} /><span>Bag</span><span className="bag-count">{count}</span>
          </button>
          <button className="mobile-menu" type="button" onClick={() => setMenuOpen((value) => !value)} aria-label={menuOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={menuOpen} aria-controls="main-nav">
            {menuOpen ? <X size={21} /> : <Menu size={21} />}
          </button>
        </div>
      </header>
    </>
  )
}

export function SiteFooter() {
  const settings = useSettings()
  const contact = getContactLink(settings)
  return (
    <footer className="site-footer">
      <Link href="/" className="footer-brand">yarn <i>&</i> love</Link>
      <p>Little stitches, lots of love.</p>
      {contact && (
        <a href={contact.href} {...(contact.external ? { target: '_blank', rel: 'noreferrer' } : {})}>
          Say hello {contactChannelLabel(contact)}
        </a>
      )}
      {settings.social.map((link) => (
        <a key={link.label} href={link.href} target="_blank" rel="noreferrer noopener">{link.label}</a>
      ))}
      <span className="copyright">© {new Date().getFullYear()} Yarn & Love</span>
    </footer>
  )
}
