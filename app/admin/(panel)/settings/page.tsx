import { PageHeader } from '@/components/admin/ui'
import { SettingsForm } from '@/components/admin/settings-form'
import { getCollections } from '@/lib/db/collections'
import { requireAdmin } from '@/lib/auth/page-guard'
import { loadSettings } from '@/lib/settings'

export const dynamic = 'force-dynamic'

export default async function SettingsPage() {
  await requireAdmin()
  const { _id, updatedAt, updatedBy, ...initial } = await loadSettings(await getCollections())
  void _id; void updatedAt; void updatedBy
  return (<><PageHeader title="Settings" subtitle="Store details, shipping and availability. Nothing here is hardcoded." /><SettingsForm initial={initial} /></>)
}
