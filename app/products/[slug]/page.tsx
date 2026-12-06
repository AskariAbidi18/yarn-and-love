import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ChevronRight } from 'lucide-react'
import { ProductGallery, ProductPurchase } from '@/components/product-purchase'
import { SiteFooter, SiteHeader } from '@/components/site-chrome'
import { getProduct } from '@/lib/catalog'
import { getSettings } from '@/lib/settings'
import { contactChannelLabel, getContactLink } from '@/lib/site-config'
import { availabilityLabel, money } from '@/lib/store'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ slug: string }> }

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params
  const product = await getProduct(slug)
  if (!product) return { title: 'Piece not found — Yarn & Love' }
  return {
    title: `${product.name} — Yarn & Love`,
    description: product.description,
    openGraph: { title: product.name, description: product.description, images: [product.image] },
  }
}

export default async function ProductPage({ params }: Params) {
  const { slug } = await params
  const product = await getProduct(slug)
  if (!product) notFound()

  const settings = await getSettings()
  const contact = getContactLink(settings, `Hello Yarn & Love, I have a question about the ${product.name}.`)
  // A piece's own estimate wins; otherwise the store-wide estimate from Settings is shown.
  const productionTime = product.productionTime || settings.productionEstimate

  // Only rows the CMS entry actually provides are shown.
  const specs: { label: string; value: React.ReactNode }[] = [
    { label: 'Availability', value: availabilityLabel[product.availability] },
  ]
  if (productionTime) specs.push({ label: 'Estimated production time', value: productionTime })
  if (product.materials.length) specs.push({ label: 'Materials', value: product.materials.join(', ') })
  if (product.dimensions) specs.push({ label: 'Dimensions', value: product.dimensions })
  if (product.care.length) specs.push({ label: 'Care', value: <ul>{product.care.map((line) => <li key={line}>{line}</li>)}</ul> })
  const missingDetails = !productionTime || !product.materials.length || !product.dimensions || !product.care.length

  return (
    <div className="storefront">
      <SiteHeader />
      <main id="main" className="pdp-page">
        <nav className="breadcrumbs" aria-label="Breadcrumb">
          <Link href="/#shop">The shelf</Link><ChevronRight size={13} aria-hidden="true" />
          <span>{product.category}</span><ChevronRight size={13} aria-hidden="true" />
          <span aria-current="page">{product.name}</span>
        </nav>

        <article className="pdp">
          <ProductGallery product={product} />
          <div className="pdp-info">
            <span className="eyebrow">{product.category}{product.featured ? ' · A little favourite' : ''}</span>
            <h1 className="font-serif">{product.name}</h1>
            <p className="pdp-price">{money(product.priceInCents, product.currency)}</p>
            <p className="pdp-description">{product.description}</p>
            {product.details && <p className="pdp-description">{product.details}</p>}

            <ProductPurchase product={product} />

            <dl className="pdp-specs">
              {specs.map((spec) => (
                <div key={spec.label}><dt>{spec.label}</dt><dd>{spec.value}</dd></div>
              ))}
            </dl>

            {missingDetails && contact && (
              <p className="pdp-help">
                Curious about materials, size or colours? <a href={contact.href} {...(contact.external ? { target: '_blank', rel: 'noreferrer' } : {})}>Ask us {contactChannelLabel(contact)}.</a>
              </p>
            )}
          </div>
        </article>
      </main>
      <SiteFooter />
    </div>
  )
}
