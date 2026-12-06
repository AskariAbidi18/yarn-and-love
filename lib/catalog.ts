import 'server-only'
import { cache } from 'react'
import { getCollections } from '@/lib/db/collections'
import type { ProductDoc } from '@/lib/db/types'
import type { StoreProduct } from '@/lib/store'

const FALLBACK_IMAGE = '/images/crochet-flowers.png'

/** Storefront view of a product. Prices and options come straight from MongoDB; nothing is invented. */
export function toStoreProduct(doc: ProductDoc): StoreProduct {
  const images = doc.images.length ? doc.images : [FALLBACK_IMAGE]
  // A tracked in-stock piece with nothing left reads as unavailable to customers.
  const soldOut = doc.availability === 'sold-out' || (doc.availability === 'in-stock' && doc.inventory !== null && doc.inventory <= 0)
  return {
    id: doc.slug,
    name: doc.name,
    description: doc.description || 'Handmade with love.',
    details: doc.details,
    image: images[0],
    imageAlt: doc.imageAlt || doc.name,
    gallery: images.slice(1),
    priceInCents: doc.priceInCents,
    currency: doc.currency,
    category: doc.category,
    featured: doc.featured,
    colors: doc.colors,
    options: doc.options,
    availability: soldOut ? 'sold-out' : doc.availability,
    productionTime: doc.productionTime,
    materials: doc.materials,
    dimensions: doc.dimensions,
    care: doc.care,
  }
}

/** All published products. Cached per request so layout, page and API share one read. */
export const getCatalog = cache(async (): Promise<StoreProduct[]> => {
  const { products } = await getCollections()
  const docs = await products.find({ status: 'published' }).sort({ sortOrder: 1, createdAt: -1 }).toArray()
  return docs.map(toStoreProduct)
})

export async function getProduct(slug: string): Promise<StoreProduct | null> {
  const { products } = await getCollections()
  const doc = await products.findOne({ slug, status: 'published' })
  return doc ? toStoreProduct(doc) : null
}
