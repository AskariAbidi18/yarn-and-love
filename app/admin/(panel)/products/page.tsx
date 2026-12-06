import Link from 'next/link'
import { Badge, Card, PageHeader, buttonClass, inputClass } from '@/components/admin/ui'
import { getCollections } from '@/lib/db/collections'
import { requireAdmin } from '@/lib/auth/page-guard'
import { listAdminProducts } from '@/lib/products'
import { money } from '@/lib/store'

export const dynamic = 'force-dynamic'

export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string }> }) {
  await requireAdmin()
  const { q, status } = await searchParams
  const products = await listAdminProducts(await getCollections(), { q, status })
  return (
    <>
      <PageHeader title="Products" subtitle={`${products.length} shown`} actions={<Link href="/admin/products/new" className={buttonClass.primary}>Add a piece</Link>} />
      <Card className="mb-6">
        <form className="flex flex-wrap gap-3">
          <input name="q" defaultValue={q} placeholder="Search by name" aria-label="Search" className={`${inputClass} max-w-xs`} />
          <select name="status" defaultValue={status ?? ''} aria-label="Filter" className={`${inputClass} max-w-[12rem]`}><option value="">All</option><option value="published">Published</option><option value="draft">Drafts</option><option value="sold-out">Sold out</option></select>
          <button className={buttonClass.secondary} type="submit">Filter</button>
        </form>
      </Card>
      <Card>
        {products.length === 0 ? <p className="text-sm text-stone-500">No pieces yet.</p> : (
          <ul className="divide-y divide-stone-100">
            {products.map((p) => (
              <li key={p.id} className="flex items-center gap-4 py-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {p.images[0] ? <img src={p.images[0]} alt="" className="h-14 w-14 rounded-lg object-cover" /> : <div className="h-14 w-14 rounded-lg bg-stone-100" />}
                <div className="min-w-0 flex-1">
                  <Link href={`/admin/products/${p.slug}`} className="font-medium text-primary hover:underline">{p.name}</Link>
                  <p className="text-xs text-stone-500">{p.category} · {money(p.priceInCents, p.currency)}{p.inventory !== null && ` · ${p.inventory} in stock`}</p>
                </div>
                <div className="flex flex-wrap justify-end gap-1">
                  <Badge tone={p.status === 'published' ? 'green' : 'gray'}>{p.status === 'published' ? 'Published' : 'Draft'}</Badge>
                  {p.availability === 'sold-out' && <Badge tone="red">Sold out</Badge>}
                  {p.availability === 'made-to-order' && <Badge tone="purple">Made to order</Badge>}
                  {p.featured && <Badge tone="amber">Featured</Badge>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  )
}
