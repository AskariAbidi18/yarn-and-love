import { getCollections } from '@/lib/db/collections'
import { requireAdminApi } from '@/lib/auth/guard'
import { handle } from '@/lib/http'
import { readImage } from '@/lib/media'

export const runtime = 'nodejs'

/** Any stored image, including private customer reference photos. Admin-only. */
export const GET = handle(async (request, { params }: { params: Promise<{ id: string }> }) => {
  await requireAdminApi(request)
  const { db } = await getCollections()
  const image = await readImage(db, (await params).id, ['public', 'private'])
  if (!image) return new Response('Not found', { status: 404 })
  return new Response(new Uint8Array(image.bytes), {
    headers: { 'Content-Type': image.contentType, 'Cache-Control': 'private, no-store', 'Content-Security-Policy': "default-src 'none'; sandbox", 'X-Content-Type-Options': 'nosniff' },
  })
})
