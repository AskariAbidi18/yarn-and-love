import Link from 'next/link'
import { notFound } from 'next/navigation'
import { PageHeader } from '@/components/admin/ui'
import { ProductForm } from '@/components/admin/product-form'
import { getCollections } from '@/lib/db/collections'
import { requireAdmin } from '@/lib/auth/page-guard'
import { getAdminProduct } from '@/lib/products'
import { loadSettings } from '@/lib/settings'

export const dynamic = 'force-dynamic'

export default async function EditProduct({ params }: { params: Promise<{ slug: string }> }) {
  await requireAdmin()
  const c = await getCollections()
  const product = await getAdminProduct(c, (await params).slug)
  if (!product) notFound()
  const settings = await loadSettings(c)
  return (
    <>
      <PageHeader title={product.name} subtitle="Changes appear on the shop straight away." actions={product.status === 'published' ? <Link href={`/products/${product.slug}`} target="_blank" className="text-sm text-primary hover:underline">View on shop ↗</Link> : undefined} />
      <ProductForm product={product} categories={settings.categories} currency={settings.currency} />
    </>
  )
}
