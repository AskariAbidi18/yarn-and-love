import 'server-only'
import { ObjectId } from 'mongodb'
import { z } from 'zod'
import type { Collections } from '@/lib/db/collections'
import type { ProductDoc } from '@/lib/db/types'
import { HttpError, escapeRegex } from '@/lib/http'
import { deleteUnreferencedImages } from '@/lib/media'
import { loadSettings } from '@/lib/settings'
import { COLOR_OPTION_NAME } from '@/lib/store'

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export function slugify(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/, '')
}

// Only first-party images are accepted: bundled /images/* files or uploads served from /api/media/*.
const imageUrl = z
  .string()
  .max(300)
  .regex(/^\/(?:images\/[A-Za-z0-9._\-/]+|api\/media\/[a-f0-9]{24})$/, 'Images must be uploaded here or come from /images.')
  .refine((value) => !value.includes('..'), 'Invalid image path.')

const list = (maxItems: number, maxLength: number) => z.array(z.string().trim().min(1).max(maxLength)).max(maxItems)

export const productInputSchema = z
  .object({
    name: z.string().trim().min(1, 'Give the piece a name.').max(120),
    slug: z.string().trim().toLowerCase().max(80).regex(SLUG, 'Use lowercase letters, numbers and hyphens.').optional(),
    description: z.string().trim().max(300).default(''),
    details: z.string().trim().max(4000).default(''),
    images: z.array(imageUrl).max(10).default([]),
    imageAlt: z.string().trim().max(200).default(''),
    priceInCents: z.number().int('Price must be a whole number of cents.').min(1, 'Price must be above zero.').max(99_999_999),
    category: z.string().trim().min(1, 'Choose a category.').max(40),
    featured: z.boolean().default(false),
    status: z.enum(['published', 'draft']).default('draft'),
    colors: list(20, 40).default([]),
    options: z.array(z.object({ name: z.string().trim().min(1).max(40), values: list(20, 40).min(1, 'Each option needs at least one value.') })).max(5).default([]),
    availability: z.enum(['made-to-order', 'in-stock', 'sold-out']).default('made-to-order'),
    inventory: z.number().int().min(0).max(100_000).nullable().default(null),
    productionTime: z.string().trim().max(160).default(''),
    materials: list(20, 120).default([]),
    dimensions: z.string().trim().max(160).default(''),
    care: list(20, 200).default([]),
    sortOrder: z.number().int().min(0).max(100_000).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.status === 'published' && value.images.length === 0) ctx.addIssue({ code: 'custom', path: ['images'], message: 'Add at least one photo before publishing.' })
    const names = value.options.map((option) => option.name.toLowerCase())
    if (new Set(names).size !== names.length) ctx.addIssue({ code: 'custom', path: ['options'], message: 'Option names must be different from each other.' })
    if (value.colors.length && names.includes(COLOR_OPTION_NAME.toLowerCase())) ctx.addIssue({ code: 'custom', path: ['options'], message: `"${COLOR_OPTION_NAME}" is already used by the colours list.` })
    if (new Set(value.colors.map((c) => c.toLowerCase())).size !== value.colors.length) ctx.addIssue({ code: 'custom', path: ['colors'], message: 'Colours must be different from each other.' })
    for (const option of value.options) {
      if (new Set(option.values.map((v) => v.toLowerCase())).size !== option.values.length) ctx.addIssue({ code: 'custom', path: ['options'], message: `"${option.name}" has repeated values.` })
    }
  })

export type ProductInput = z.infer<typeof productInputSchema>

export type ProductView = Omit<ProductDoc, '_id' | 'createdAt' | 'updatedAt'> & { id: string; createdAt: string; updatedAt: string }

export function toProductView(doc: ProductDoc): ProductView {
  const { _id, createdAt, updatedAt, ...rest } = doc
  return { ...rest, id: _id.toHexString(), createdAt: createdAt.toISOString(), updatedAt: updatedAt.toISOString() }
}

function isDuplicateKey(error: unknown) {
  return typeof error === 'object' && error !== null && (error as { code?: number }).code === 11000
}

async function assertCategory(c: Collections, category: string) {
  const settings = await loadSettings(c)
  if (!settings.categories.includes(category)) throw new HttpError(400, 'That category does not exist. Add it under Settings first.')
  return settings
}

export async function listAdminProducts(c: Collections, filters: { q?: string; status?: string } = {}) {
  const query: Record<string, unknown> = {}
  if (filters.status === 'published' || filters.status === 'draft') query.status = filters.status
  if (filters.status === 'sold-out') query.availability = 'sold-out'
  const q = filters.q?.trim().slice(0, 80)
  if (q) query.$or = [{ name: new RegExp(escapeRegex(q), 'i') }, { slug: new RegExp(escapeRegex(q), 'i') }]
  const docs = await c.products.find(query).sort({ sortOrder: 1, createdAt: -1 }).limit(500).toArray()
  return docs.map(toProductView)
}

export async function getAdminProduct(c: Collections, slug: string) {
  const doc = await c.products.findOne({ slug })
  return doc ? toProductView(doc) : null
}

export async function createProduct(c: Collections, input: ProductInput, admin: { email: string }) {
  const settings = await assertCategory(c, input.category)
  const base = input.slug ?? slugify(input.name)
  if (!base || !SLUG.test(base)) throw new HttpError(400, 'Could not make a web address from that name. Add a slug using letters or numbers.')
  const last = await c.products.find({}, { projection: { sortOrder: 1 } }).sort({ sortOrder: -1 }).limit(1).toArray()
  const now = new Date()

  for (let attempt = 0; attempt < 20; attempt += 1) {
    const slug = attempt === 0 ? base : `${base.slice(0, 74)}-${attempt + 1}`
    const doc: ProductDoc = {
      _id: new ObjectId(),
      slug,
      name: input.name,
      description: input.description,
      details: input.details,
      images: input.images,
      imageAlt: input.imageAlt,
      priceInCents: input.priceInCents,
      currency: settings.currency,
      category: input.category,
      featured: input.featured,
      status: input.status,
      colors: input.colors,
      options: input.options,
      availability: input.availability,
      inventory: input.availability === 'in-stock' ? input.inventory : null,
      productionTime: input.productionTime,
      materials: input.materials,
      dimensions: input.dimensions,
      care: input.care,
      sortOrder: input.sortOrder ?? (last[0]?.sortOrder ?? 0) + 10,
      legacySource: null,
      createdAt: now,
      updatedAt: now,
      updatedBy: admin.email,
    }
    try {
      await c.products.insertOne(doc)
      return toProductView(doc)
    } catch (error) {
      if (!isDuplicateKey(error)) throw error
      // An explicit slug must be unique; a generated one just gets a numeric suffix.
      if (input.slug) throw new HttpError(409, 'Another piece already uses that web address.')
    }
  }
  throw new HttpError(409, 'Could not find a free web address for that name.')
}

export async function updateProduct(c: Collections, slug: string, input: ProductInput, admin: { email: string }) {
  const existing = await c.products.findOne({ slug })
  if (!existing) throw new HttpError(404, 'Piece not found.')
  // The slug is the id used by carts and orders, so it never changes after creation.
  if (input.slug && input.slug !== slug) throw new HttpError(400, 'The web address of an existing piece cannot be changed.')
  const settings = await assertCategory(c, input.category)

  const now = new Date()
  const updated = await c.products.findOneAndUpdate(
    { slug },
    {
      $set: {
        name: input.name,
        description: input.description,
        details: input.details,
        images: input.images,
        imageAlt: input.imageAlt,
        priceInCents: input.priceInCents,
        currency: settings.currency,
        category: input.category,
        featured: input.featured,
        status: input.status,
        colors: input.colors,
        options: input.options,
        availability: input.availability,
        inventory: input.availability === 'in-stock' ? input.inventory : null,
        productionTime: input.productionTime,
        materials: input.materials,
        dimensions: input.dimensions,
        care: input.care,
        sortOrder: input.sortOrder ?? existing.sortOrder,
        updatedAt: now,
        updatedBy: admin.email,
      },
    },
    { returnDocument: 'after' },
  )
  if (!updated) throw new HttpError(404, 'Piece not found.')
  // Photos removed from the piece are deleted from storage unless something else still uses them.
  await deleteUnreferencedImages(c.db, existing.images.filter((url) => !input.images.includes(url)))
  return toProductView(updated)
}

/**
 * Deleting a product never touches orders: every order line holds its own snapshot of
 * name, options and price, so history and totals stay exactly as they were.
 */
export async function deleteProduct(c: Collections, slug: string) {
  const removed = await c.products.findOneAndDelete({ slug })
  if (!removed) throw new HttpError(404, 'Piece not found.')
  await deleteUnreferencedImages(c.db, removed.images)
}
