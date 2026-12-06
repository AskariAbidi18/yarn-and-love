import { getCollections } from '@/lib/db/collections'
import { requireAdminApi } from '@/lib/auth/guard'
import { handle, json, readJson } from '@/lib/http'
import { loadSettings, saveSettings, settingsInputSchema } from '@/lib/settings'

export const runtime = 'nodejs'

export const GET = handle(async (request) => {
  await requireAdminApi(request)
  return json({ settings: await loadSettings(await getCollections()) })
})

export const PUT = handle(async (request) => {
  const admin = await requireAdminApi(request)
  const input = settingsInputSchema.parse(await readJson(request, 30_000))
  return json({ settings: await saveSettings(await getCollections(), input, admin.email) })
})
