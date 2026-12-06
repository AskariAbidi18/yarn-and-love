import 'server-only'
import { GridFSBucket, ObjectId } from 'mongodb'
import { Readable } from 'node:stream'
import type { Db } from 'mongodb'
import { HttpError, isObjectIdString } from '@/lib/http'

// Uploaded images live in MongoDB GridFS so the shop needs no extra credentials and
// works on read-only serverless filesystems. Public product photos and private
// customer reference images share one bucket, separated by metadata.visibility.

export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024 // stays under Vercel's 4.5 MB request limit
export type MediaVisibility = 'public' | 'private'

const SIGNATURES: { type: string; ext: string; test: (b: Buffer) => boolean }[] = [
  { type: 'image/png', ext: 'png', test: (b) => b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { type: 'image/jpeg', ext: 'jpg', test: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { type: 'image/webp', ext: 'webp', test: (b) => b.length > 12 && b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP' },
]

/** Detects the real image type from the bytes; the filename and declared MIME type are never trusted. SVG is rejected on purpose (script injection). */
export function sniffImage(bytes: Buffer) {
  return SIGNATURES.find((signature) => signature.test(bytes)) ?? null
}

function bucket(db: Db) {
  return new GridFSBucket(db, { bucketName: 'media' })
}

export async function saveImage(db: Db, bytes: Buffer, visibility: MediaVisibility, uploadedBy: string): Promise<{ id: string; url: string }> {
  if (bytes.length === 0) throw new HttpError(400, 'That file is empty.')
  if (bytes.length > MAX_UPLOAD_BYTES) throw new HttpError(413, 'Images must be 4 MB or smaller.')
  const kind = sniffImage(bytes)
  if (!kind) throw new HttpError(415, 'Please upload a PNG, JPEG or WebP image.')
  const id = new ObjectId()
  await new Promise<void>((resolve, reject) => {
    const upload = bucket(db).openUploadStreamWithId(id, `${id.toHexString()}.${kind.ext}`, {
      metadata: { contentType: kind.type, visibility, uploadedBy, size: bytes.length },
    })
    upload.on('error', reject)
    upload.on('finish', () => resolve())
    Readable.from(bytes).pipe(upload)
  })
  return { id: id.toHexString(), url: `/api/media/${id.toHexString()}` }
}

export async function readImage(db: Db, id: string, allow: MediaVisibility[]): Promise<{ bytes: Buffer; contentType: string } | null> {
  if (!isObjectIdString(id)) return null
  const _id = new ObjectId(id)
  const file = await db.collection('media.files').findOne({ _id })
  const visibility = file?.metadata?.visibility as MediaVisibility | undefined
  if (!file || !visibility || !allow.includes(visibility)) return null
  const chunks: Buffer[] = []
  for await (const chunk of bucket(db).openDownloadStream(_id)) chunks.push(chunk as Buffer)
  return { bytes: Buffer.concat(chunks), contentType: String(file.metadata?.contentType ?? 'application/octet-stream') }
}

export function mediaIdFromUrl(url: string): string | null {
  const match = /^\/api\/media\/([a-f0-9]{24})$/i.exec(url)
  return match ? match[1] : null
}

export async function deleteImage(db: Db, id: string) {
  if (!isObjectIdString(id)) return
  try {
    await bucket(db).delete(new ObjectId(id))
  } catch {
    // Already gone; deleting is idempotent.
  }
}

/** Deletes uploaded images from the given URLs unless another product still shows them. */
export async function deleteUnreferencedImages(db: Db, urls: string[]) {
  for (const url of urls) {
    const id = mediaIdFromUrl(url)
    if (!id) continue
    const stillUsed = await db.collection('products').countDocuments({ images: url }, { limit: 1 })
    if (!stillUsed) await deleteImage(db, id)
  }
}
