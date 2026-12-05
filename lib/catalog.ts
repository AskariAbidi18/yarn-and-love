import 'server-only'
import { cache } from 'react'
import { cms } from '@/lib/cms'
import type { Availability, ProductOption, StoreProduct } from '@/lib/store'

// Structural view of a CMS entry; the optional detail fields may be absent.
type Entry = { slug: string; title: string; data: Record<string, any>; body?: unknown; content?: unknown }

function list(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item.trim() !== '') : []
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function options(value: unknown): ProductOption[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const name = text((item as { name?: unknown }).name)
    const values = list((item as { values?: unknown }).values)
    return name && values.length ? [{ name, values }] : []
  })
}

function toProduct(entry: Entry): StoreProduct {
  const data = entry.data
  const rawAvailability = text(data.availability)
  // Every piece on the site is described as "Made to order", so that is the default
  // when the CMS entry does not say otherwise.
  const availability: Availability =
    rawAvailability === 'in-stock' || rawAvailability === 'sold-out' ? rawAvailability : 'made-to-order'
  // The entry body is optional; read it defensively since the CMS typing may differ.
  const body = text(entry.body ?? entry.content)

  return {
    id: entry.slug,
    name: entry.title,
    description: data.description ?? 'Handmade with love.',
    details: body,
    image: data.image ?? '/images/crochet-flowers.png',
    imageAlt: data.imageAlt,
    gallery: list(data.gallery),
    priceInCents: data.priceInCents,
    currency: data.currency,
    category: data.category,
    featured: data.featured,
    colors: list(data.colors),
    options: options(data.options),
    availability,
    productionTime: text(data.productionTime),
    materials: list(data.materials),
    dimensions: text(data.dimensions),
    care: list(data.care),
  }
}

/** All published products. Cached per request so layout, page and API share one CMS read. */
export const getCatalog = cache(async (): Promise<StoreProduct[]> => {
  const entries = await cms.getEntries('products')
  return (entries as Entry[]).filter((entry) => entry.data.status === 'published').map(toProduct)
})

export async function getProduct(slug: string): Promise<StoreProduct | null> {
  const catalog = await getCatalog()
  return catalog.find((product) => product.id === slug) ?? null
}
