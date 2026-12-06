import 'server-only'
import { randomUUID } from 'node:crypto'
import { ObjectId } from 'mongodb'
import { z } from 'zod'
import type { Collections } from '@/lib/db/collections'
import { CUSTOM_REQUEST_STATUSES, type Actor, type CustomRequestDoc, type CustomRequestStatus } from '@/lib/db/types'
import { HttpError, escapeRegex, isObjectIdString } from '@/lib/http'
import { saveImage } from '@/lib/media'

import { CUSTOM_STATUS_LABELS } from '@/lib/custom-request-labels'

export { CUSTOM_STATUS_LABELS }

const optional = (max: number) => z.string().trim().max(max).default('')

export const customRequestSchema = z
  .object({
    name: z.string().trim().min(1, 'Please tell us your name.').max(100),
    email: z
      .string()
      .trim()
      .max(200)
      .default('')
      .refine((v) => v === '' || z.email().safeParse(v).success, 'That email address does not look right.'),
    phone: z
      .string()
      .trim()
      .max(40)
      .default('')
      .refine((v) => v === '' || /^\+?[\d\s().-]{6,}$/.test(v), 'That phone number does not look right.'),
    description: z.string().trim().min(10, 'Please tell us a little more about what you have in mind.').max(3000),
    preferredColors: optional(300),
    size: optional(200),
    occasion: optional(200),
    notes: optional(2000),
  })
  .refine((v) => v.email !== '' || v.phone !== '', { message: 'Please share an email or phone number so we can reply.', path: ['email'] })

export type CustomRequestInput = z.infer<typeof customRequestSchema>

export async function createCustomRequest(c: Collections, input: CustomRequestInput, image: Buffer | null) {
  const now = new Date()
  // Reference photos are customer uploads: stored privately, only viewable by a signed-in admin.
  const referenceImageId = image && image.length ? (await saveImage(c.db, image, 'private', 'customer')).id : null
  const doc: CustomRequestDoc = {
    _id: new ObjectId(),
    name: input.name,
    email: input.email || null,
    phone: input.phone || null,
    description: input.description,
    preferredColors: input.preferredColors,
    size: input.size,
    occasion: input.occasion,
    notes: input.notes,
    referenceImageId,
    status: 'new',
    internalNotes: [],
    history: [{ at: now, to: 'new', message: 'Request received.', actor: { type: 'customer' } }],
    createdAt: now,
    updatedAt: now,
  }
  await c.customRequests.insertOne(doc)
  return doc._id.toHexString()
}

// ------------------------------------------------------------ admin

export type CustomRequestView = Omit<CustomRequestDoc, '_id' | 'createdAt' | 'updatedAt' | 'history' | 'internalNotes'> & {
  id: string
  createdAt: string
  updatedAt: string
  history: (Omit<CustomRequestDoc['history'][number], 'at'> & { at: string })[]
  internalNotes: (Omit<CustomRequestDoc['internalNotes'][number], 'at'> & { at: string })[]
}

export function toCustomRequestView(doc: CustomRequestDoc): CustomRequestView {
  const { _id, createdAt, updatedAt, history, internalNotes, ...rest } = doc
  return {
    ...rest,
    id: _id.toHexString(),
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
    history: history.map((entry) => ({ ...entry, at: entry.at.toISOString() })),
    internalNotes: internalNotes.map((note) => ({ ...note, at: note.at.toISOString() })),
  }
}

export const customRequestFiltersSchema = z.object({
  status: z.enum(CUSTOM_REQUEST_STATUSES).optional(),
  q: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).max(10_000).optional(),
})
const PAGE_SIZE = 25

export async function listCustomRequests(c: Collections, rawFilters: Record<string, string | string[] | undefined>) {
  const flat: Record<string, string> = {}
  for (const [key, value] of Object.entries(rawFilters)) {
    const single = Array.isArray(value) ? value[0] : value
    if (single) flat[key] = single
  }
  const kept: Record<string, string> = {}
  for (const [key, value] of Object.entries(flat)) if (customRequestFiltersSchema.safeParse({ [key]: value }).success) kept[key] = value
  const filters = customRequestFiltersSchema.parse(kept)

  const query: Record<string, unknown> = {}
  if (filters.status) query.status = filters.status
  if (filters.q) {
    const pattern = new RegExp(escapeRegex(filters.q), 'i')
    query.$or = [{ name: pattern }, { email: pattern }, { phone: pattern }, { description: pattern }]
  }
  const page = filters.page ?? 1
  const [total, docs] = await Promise.all([
    c.customRequests.countDocuments(query),
    c.customRequests
      .find(query, { projection: { history: 0, internalNotes: 0 } })
      .sort({ createdAt: -1 })
      .skip((page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE)
      .toArray(),
  ])
  return { total, page, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)), requests: docs.map((doc) => toCustomRequestView({ ...doc, history: [], internalNotes: [] })) }
}

export async function getCustomRequest(c: Collections, id: string) {
  if (!isObjectIdString(id)) return null
  const doc = await c.customRequests.findOne({ _id: new ObjectId(id) })
  return doc ? toCustomRequestView(doc) : null
}

const adminActor = (admin: { id: string; email: string }): Actor => ({ type: 'admin', id: admin.id, email: admin.email })

export async function changeCustomRequestStatus(c: Collections, id: string, to: CustomRequestStatus, admin: { id: string; email: string }) {
  if (!isObjectIdString(id)) throw new HttpError(404, 'Request not found.')
  const _id = new ObjectId(id)
  const current = await c.customRequests.findOne({ _id })
  if (!current) throw new HttpError(404, 'Request not found.')
  if (current.status === to) return toCustomRequestView(current)
  const now = new Date()
  const updated = await c.customRequests.findOneAndUpdate(
    { _id, status: current.status },
    {
      $set: { status: to, updatedAt: now },
      $push: { history: { at: now, from: current.status, to, message: `Status changed from ${CUSTOM_STATUS_LABELS[current.status]} to ${CUSTOM_STATUS_LABELS[to]}.`, actor: adminActor(admin) } },
    },
    { returnDocument: 'after' },
  )
  if (!updated) throw new HttpError(409, 'This request was just changed. Reload and try again.')
  return toCustomRequestView(updated)
}

export async function addCustomRequestNote(c: Collections, id: string, text: string, admin: { id: string; email: string }) {
  if (!isObjectIdString(id)) throw new HttpError(404, 'Request not found.')
  const now = new Date()
  const updated = await c.customRequests.findOneAndUpdate(
    { _id: new ObjectId(id) },
    {
      $set: { updatedAt: now },
      $push: { internalNotes: { id: randomUUID(), text, by: admin.email, at: now }, history: { at: now, message: 'Internal note added.', actor: adminActor(admin) } },
    },
    { returnDocument: 'after' },
  )
  if (!updated) throw new HttpError(404, 'Request not found.')
  return toCustomRequestView(updated)
}
