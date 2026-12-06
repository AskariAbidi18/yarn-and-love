import { PageHeader } from '@/components/admin/ui'
import { ProductForm } from '@/components/admin/product-form'
import { getCollections } from '@/lib/db/collections'
import { requireAdmin } from '@/lib/auth/page-guard'
import { loadSettings } from '@/lib/settings'

export const dynamic = 'force-dynamic'

export default async function NewProduct() {
  await requireAdmin()
  const settings = await loadSettings(await getCollections())
  return (<><PageHeader title="Add a piece" subtitle="New pieces start as drafts until you publish them." /><ProductForm categories={settings.categories} currency={settings.currency} /></>)
}
