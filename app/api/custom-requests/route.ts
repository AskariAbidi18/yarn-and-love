import { NextResponse } from 'next/server'
import { getCollections } from '@/lib/db/collections'
import { rateLimitHit, rateLimitPeek } from '@/lib/auth/rate-limit'
import { createCustomRequest, customRequestSchema } from '@/lib/custom-requests'
import { HttpError, clientIp, describeZodError, handle } from '@/lib/http'
import { MAX_UPLOAD_BYTES } from '@/lib/media'
import { loadSettings } from '@/lib/settings'

export const runtime = 'nodejs'

const text = (form: FormData, key: string) => {
  const value = form.get(key)
  return typeof value === 'string' ? value : ''
}

/**
 * Public custom order inquiry. Stores the request for the owner to review: it does not
 * promise that any request will be accepted, and it never returns stored data.
 */
export const POST = handle(async (request) => {
  const declared = Number(request.headers.get('content-length') ?? 0)
  if (declared > MAX_UPLOAD_BYTES + 200_000) throw new HttpError(413, 'That upload is too large. Images must be 4 MB or smaller.')

  const c = await getCollections()
  const settings = await loadSettings(c)
  if (!settings.customOrders.open) {
    throw new HttpError(503, settings.customOrders.note || 'Custom orders are paused for now. Please check back soon.', 'custom_orders_closed')
  }
  // Only valid submissions use up the allowance (counted below), so typos never lock a real customer out.
  const rateKey = `custom-ip:${clientIp(request)}`
  const rateWindow = 60 * 60 * 1000
  if ((await rateLimitPeek(c.db, rateKey, rateWindow)) >= 5) {
    throw new HttpError(429, 'You have sent a few requests already. Please wait a while before sending another.')
  }

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    throw new HttpError(400, 'Please check the form and try again.')
  }

  // Honeypot: real people never fill this hidden field. Pretend success so bots learn nothing.
  if (text(form, 'website').trim() !== '') return NextResponse.json({ ok: true })

  const parsed = customRequestSchema.safeParse({
    name: text(form, 'name'),
    email: text(form, 'email'),
    phone: text(form, 'phone'),
    description: text(form, 'description'),
    preferredColors: text(form, 'preferredColors'),
    size: text(form, 'size'),
    occasion: text(form, 'occasion'),
    notes: text(form, 'notes'),
  })
  if (!parsed.success) throw new HttpError(400, describeZodError(parsed.error))

  let image: Buffer | null = null
  const file = form.get('referenceImage')
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_UPLOAD_BYTES) throw new HttpError(413, 'Images must be 4 MB or smaller.')
    image = Buffer.from(await file.arrayBuffer()) // type is verified from the bytes inside saveImage
  }

  await rateLimitHit(c.db, rateKey, rateWindow)
  await createCustomRequest(c, parsed.data, image)
  return NextResponse.json({ ok: true })
})
