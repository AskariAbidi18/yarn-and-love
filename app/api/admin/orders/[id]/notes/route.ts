import { getCollections } from '@/lib/db/collections'
import { requireAdminApi } from '@/lib/auth/guard'
import { handle, json, readJson } from '@/lib/http'
import { addInternalNote, noteSchema } from '@/lib/orders/service'

export const runtime = 'nodejs'

export const POST = handle(async (request, { params }: { params: Promise<{ id: string }> }) => {
  const admin = await requireAdminApi(request)
  const body = noteSchema.parse(await readJson(request, 5_000))
  return json({ order: await addInternalNote(await getCollections(), (await params).id, body.text, admin) })
})
