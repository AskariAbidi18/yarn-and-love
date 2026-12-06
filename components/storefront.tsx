'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useMemo, useState } from 'react'
import { ArrowDown, ArrowRight, Heart, Plus } from 'lucide-react'
import { useCart } from '@/components/cart-provider'
import { useSettings } from '@/components/settings-provider'
import { SiteFooter, SiteHeader } from '@/components/site-chrome'
import { YarnTrail } from '@/components/yarn-trail'
import { getContactLink, contactChannelLabel } from '@/lib/site-config'
import { availabilityLabel, money, optionGroups, validateSelections, type Category as ProductCategory, type StoreProduct } from '@/lib/store'

export type { StoreProduct }

type Category = 'All pieces' | ProductCategory

export function Storefront({ products }: { products: StoreProduct[] }) {
  const [activeCategory, setActiveCategory] = useState<Category>('All pieces')
  const cart = useCart()
  const settings = useSettings()
  // Categories are managed in the admin; any category still used by a product is always shown.
  const categories: Category[] = ['All pieces', ...new Set([...settings.categories, ...products.map((product) => product.category)])]
  const contact = getContactLink(settings, 'Hello Yarn & Love, I would love to ask about a custom piece.')
  const contactProps = contact?.external ? { target: '_blank', rel: 'noreferrer' } : {}

  const visibleProducts = useMemo(
    () => products.filter((product) => activeCategory === 'All pieces' || product.category === activeCategory),
    [activeCategory, products],
  )

  return (
    <div className="storefront" id="top">
      <YarnTrail />
      <SiteHeader />

      <main id="main">
        <section className="hero">
          <div className="hero-copy">
            <div className="handwritten-note"><span className="note-thread" aria-hidden="true" /> Small stitches. Big feelings.</div>
            <h1 className="font-serif">Made slowly.<br />Loved <em>forever.</em></h1>
            <p>Little crochet treasures, made one loop at a time. Every piece starts with a ball of yarn and a whole lot of love.</p>
            <div className="hero-actions">
              <a className="button button-primary" href="#shop">Find your little something <ArrowRight size={16} /></a>
              {contact ? (
                <a className="text-link" href={contact.href} {...contactProps}>Dreaming of something custom?</a>
              ) : (
                <a className="text-link" href="#custom">Dreaming of something custom?</a>
              )}
            </div>
            <a href="#shop" className="scroll-note"><ArrowDown size={15} /> Take a peek around</a>
          </div>
          <div className="hero-art">
            <div className="hero-image-wrap"><Image src="/images/crochet-flowers.png" alt="A handmade crochet tulip bouquet laid out on a craft table" width={680} height={850} priority /></div>
            <div className="hero-stamp" aria-hidden="true"><span>made with</span><Heart size={15} fill="currentColor" /><span>love</span></div>
          </div>
          <div className="hero-bottom-note"><span className="little-star" aria-hidden="true">✳</span> made just for you <span className="note-divider" /> never quite the same twice</div>
        </section>

        <section className="maker-strip" aria-label="How our pieces are made">
          <p>Pick a little treasure</p><span className="strip-loop" aria-hidden="true">↝</span><p>We make it by hand</p><span className="strip-loop" aria-hidden="true">↝</span><p>You keep it close</p>
        </section>

        <section className="shop-section" id="shop" aria-labelledby="shop-title">
          <div className="section-heading">
            <div><span className="eyebrow">The little things shelf</span><h2 className="font-serif" id="shop-title">Find your <em>favourite.</em></h2></div>
            <p>Each piece has its own little personality. <br />Choose one and we&apos;ll make it with love.</p>
          </div>
          <div className="shop-toolbar">
            <div className="category-tabs" role="group" aria-label="Filter pieces by category">
              {categories.map((category) => <button className={activeCategory === category ? 'category-tab active' : 'category-tab'} key={category} onClick={() => setActiveCategory(category)} type="button" aria-pressed={activeCategory === category}>{category}</button>)}
            </div>
            <span className="piece-count" role="status">{visibleProducts.length} little {visibleProducts.length === 1 ? 'piece' : 'pieces'}</span>
          </div>
          {visibleProducts.length ? <div className="product-grid">
            {visibleProducts.map((product, index) => {
              const href = `/products/${product.id}`
              const needsChoice = optionGroups(product).length > 0
              const soldOut = product.availability === 'sold-out'
              return (
                <article className={`product-card product-card-${index % 3}`} key={product.id}>
                  <div className="product-image-frame">
                    <Link href={href} className="product-image-link" aria-label={`View ${product.name}`}>
                      <Image src={product.image} alt={product.imageAlt} width={560} height={700} sizes="(max-width: 800px) 50vw, 33vw" />
                    </Link>
                    {product.featured && <span className="product-ribbon">A little favourite</span>}
                    {needsChoice || soldOut ? (
                      <Link className="quick-add" href={href}>{soldOut ? 'View piece' : 'Choose options'}</Link>
                    ) : (
                      <button className="quick-add" type="button" onClick={() => cart.add(product, validateSelections(product, {}) ?? {})} aria-label={`Add ${product.name} to bag`}><Plus size={17} /> Add to bag</button>
                    )}
                  </div>
                  <div className="product-details"><div><h3 className="font-serif"><Link href={href}>{product.name}</Link></h3><p>{product.description}</p></div><span className="product-price">{money(product.priceInCents, product.currency)}</span></div>
                  <div className="product-made-note"><span className="stitch-dot" aria-hidden="true" /> {product.availability === 'made-to-order' ? 'Made to order, just for you' : availabilityLabel[product.availability]}</div>
                </article>
              )
            })}
          </div> : <p className="empty-products">New little treasures are coming soon.{contact && <> <a href={contact.href} {...contactProps}>Ask us about a custom piece.</a></>}</p>}
          <div className="shop-footnote"><Heart size={14} aria-hidden="true" /> Every order is crocheted by hand, so yours will be beautifully one of a kind.</div>
        </section>

        <section className="story-section" id="story" aria-labelledby="story-title">
          <div className="story-image"><Image src="/images/crochet-bag.png" alt="A handmade crochet bag with colorful daisy granny squares" width={650} height={700} /></div>
          <div className="story-copy"><span className="eyebrow">A little about us</span><h2 className="font-serif" id="story-title">From a ball of yarn<br />to <em>your hands.</em></h2><p>Yarn & Love began with a hook, a few favourite colours, and the joy of making something someone could keep close. Mum makes every piece by hand, one stitch at a time.</p><p>Pick a piece from the shelf, or tell us what you have in mind. We&apos;ll make the yarn do its thing.</p>{contact && <a className="button button-outline" href={contact.href} {...contactProps}>Tell us your idea <ArrowRight size={16} /></a>}<div className="signature">with love, <span>Yarn & Love</span></div></div>
        </section>

        <section className="custom-banner" id="custom" aria-labelledby="custom-title"><div><span className="eyebrow">Have a little idea?</span><h2 className="font-serif" id="custom-title">Let&apos;s make it <em>yours.</em></h2><p>Colours, size, a special little detail — tell us what you&apos;re imagining and Mum will bring it to life.</p>{!settings.customOrdersOpen && <p>{settings.customOrderNote || 'Custom orders are paused for now. Please check back soon.'}</p>}{!contact && !settings.customOrdersOpen && process.env.NODE_ENV !== 'production' && <p className="dev-note">Developer note: set a WhatsApp number or contact email in Admin → Settings to show a contact button here.</p>}</div><div className="custom-banner-actions">{settings.customOrdersOpen && <Link className="button button-light" href="/custom-order">Send us your idea <ArrowRight size={16} /></Link>}{contact && <a className="button button-light" href={contact.href} {...contactProps}>Get in touch {contactChannelLabel(contact)} <ArrowRight size={16} /></a>}</div></section>
      </main>

      <SiteFooter />
    </div>
  )
}
