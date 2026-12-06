import { getCollections } from '@/lib/db/collections'
import { requireAdminApi } from '@/lib/auth/guard'
import { HttpError, handle, json } from '@/lib/http'
import { MAX_UPLOAD_BYTES, saveImage } from '@/lib/media'

export const runtime = 'nodejs'

/** Product photo upload. Validates the real file type from its bytes and stores it in GridFS. */
export const POST = handle(async (request) => {
  const admin = await requireAdminApi(request)
  const declared = Number(request.headers.get('content-length') ?? 0)
  if (declared > MAX_UPLOAD_BYTES + 200_000) throw new HttpError(413, 'Images must be 4 MB or smaller.')
  let form: FormData
  try {
    form = await request.formData()
  } catch {
    throw new HttpError(400, 'Upload a PNG, JPEG or WebP image.')
  }
  const file = form.get('file')
  if (!(file instanceof File)) throw new HttpError(400, 'Choose an image to upload.')
  const { db } = await getCollections()
  const saved = await saveImage(db, Buffer.from(await file.arrayBuffer()), 'public', admin.email)
  return json({ url: saved.url }, { status: 201 })
})
