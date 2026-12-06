/**
 * One-time (and safely repeatable) migration: v0 CMS files -> MongoDB.
 *
 *   pnpm migrate:products            # import any product that is not in MongoDB yet
 *   pnpm migrate:products --dry-run  # show what would happen, change nothing
 *
 * Idempotent: products are matched by slug and inserted only if missing, so re-running never
 * overwrites edits made later in the admin. The .v0-cms files are left untouched as a backup.
 * Also creates the store settings document (with the original three categories) if missing.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import matter from 'gray-matter'
import { ObjectId } from 'mongodb'
import { defaultSettings } from '@/lib/settings-defaults'
import { connect } from './_db'

const DIR = path.join(process.cwd(), '.v0-cms', 'products')

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim()) : [])
const options = (v: unknown) =>
  Array.isArray(v)
    ? v.flatMap((o) => {
        const name = text((o as { name?: unknown })?.name)
        const values = list((o as { values?: unknown })?.values)
        return name && values.length ? [{ name, values }] : []
      })
    : []

async function main() {
  const dryRun = process.argv.includes('--dry-run')
  if (!existsSync(DIR)) {
    console.error(`No CMS products folder at ${DIR}. Nothing to migrate.`)
    process.exit(1)
  }
  const files = readdirSync(DIR).filter((f) => f.endsWith('.md')).sort()
  const { client, db } = await connect()
  try {
    const products = db.collection('products')
    let inserted = 0
    let skipped = 0
    const warnings: string[] = []

    for (const [index, file] of files.entries()) {
      const slug = file.replace(/\.md$/, '')
      const parsed = matter(readFileSync(path.join(DIR, file), 'utf8'))
      const d = parsed.data as Record<string, unknown>

      const images = [text(d.image), ...list(d.gallery)].filter(Boolean)
      for (const image of images) {
        if (image.startsWith('/') && !existsSync(path.join(process.cwd(), 'public', image))) warnings.push(`${slug}: image file ${image} not found in /public`)
      }
      const availability = text(d.availability)
      const created = d.date ? new Date(String(d.date)) : new Date()
      const now = new Date()
      const doc = {
        _id: new ObjectId(),
        slug,
        name: text(d.title) || slug,
        description: text(d.description),
        details: parsed.content.trim(),
        images,
        imageAlt: text(d.imageAlt),
        priceInCents: Number(d.priceInCents),
        currency: text(d.currency) || 'usd',
        category: text(d.category),
        featured: d.featured === true,
        status: text(d.status) === 'published' ? 'published' : 'draft',
        colors: list(d.colors),
        options: options(d.options),
        availability: availability === 'in-stock' || availability === 'sold-out' ? availability : 'made-to-order',
        inventory: null,
        productionTime: text(d.productionTime),
        materials: list(d.materials),
        dimensions: text(d.dimensions),
        care: list(d.care),
        sortOrder: (index + 1) * 10,
        legacySource: `.v0-cms/products/${file}`,
        createdAt: Number.isNaN(created.getTime()) ? now : created,
        updatedAt: now,
        updatedBy: 'migration',
      }
      if (!Number.isInteger(doc.priceInCents) || doc.priceInCents <= 0 || !doc.category) {
        warnings.push(`${slug}: skipped, missing a valid price or category`)
        skipped += 1
        continue
      }
      if (await products.findOne({ slug }, { projection: { _id: 1 } })) {
        console.log(`= ${slug} (already in MongoDB, left unchanged)`)
        skipped += 1
        continue
      }
      console.log(`+ ${slug}  ${doc.name}  ${(doc.priceInCents / 100).toFixed(2)} ${doc.currency.toUpperCase()}  [${doc.category}]  images: ${images.length}`)
      if (!dryRun) await products.insertOne(doc as never)
      inserted += 1
    }

    const settingsExists = await db.collection('settings').findOne({ _id: 'store' as never }, { projection: { _id: 1 } })
    if (!settingsExists) {
      console.log('+ store settings (defaults; contact details copied from NEXT_PUBLIC_* env vars if set)')
      if (!dryRun) await db.collection('settings').insertOne({ ...defaultSettings(), updatedAt: new Date(), updatedBy: 'migration' } as never)
    }

    console.log(`\n${dryRun ? '[dry run] ' : ''}Products: ${inserted} imported, ${skipped} skipped, ${files.length} found in .v0-cms.`)
    for (const warning of warnings) console.warn(`WARNING: ${warning}`)
  } finally {
    await client.close()
  }
}

main().catch((error) => {
  console.error('Migration failed:', error instanceof Error ? error.message : error)
  process.exit(1)
})
