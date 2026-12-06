import { getCollections } from '@/lib/db/collections'
import { handle } from '@/lib/http'
import { readImage } from '@/lib/media'

export const runtime = 'nodejs'

/** Public product photos only. Private customer uploads return 404 here. */
export const GET = handle(async (_request, { params }: { params: Promise<{ id: string }> }) => {
  const { db } = await getCollections()
  const image = await readImage(db, (await params).id, ['public'])
  if (!image) return new Response('Not found', { status: 404 })
  return new Response(new Uint8Array(image.bytes), {
    headers: {
      'Content-Type': image.contentType,
      // Ids are never reused, so the bytes behind a URL never change.
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'X-Content-Type-Options': 'nosniff',
    },
  })
})
