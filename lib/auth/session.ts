import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import type { ObjectId } from 'mongodb'
import type { Collections } from '@/lib/db/collections'

export const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000 // absolute lifetime
export const SESSION_IDLE_MS = 24 * 60 * 60 * 1000 // sign out after a day of inactivity
const TOUCH_AFTER_MS = 5 * 60 * 1000

export type AdminIdentity = { id: string; email: string; name: string }

export const isSecureCookies = () => process.env.NODE_ENV === 'production'
/** The __Host- prefix makes browsers refuse the cookie unless it is Secure, host-only and path=/. */
export const sessionCookieName = () => (isSecureCookies() ? '__Host-yl_admin' : 'yl_admin')

export function sessionCookieOptions(expires: Date) {
  return { httpOnly: true, secure: isSecureCookies(), sameSite: 'lax' as const, path: '/', expires }
}

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

export function parseCookie(header: string | null, name: string): string | null {
  if (!header) return null
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index === -1) continue
    if (part.slice(0, index).trim() === name) return decodeURIComponent(part.slice(index + 1).trim())
  }
  return null
}

export async function createSession(c: Collections, adminId: ObjectId): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url')
  const now = new Date()
  const expiresAt = new Date(now.getTime() + SESSION_MAX_AGE_MS)
  // Only the hash is stored: a database leak does not expose usable session tokens.
  await c.adminSessions.insertOne({ _id: hashToken(token), adminId, createdAt: now, lastSeenAt: now, expiresAt })
  return { token, expiresAt }
}

export async function resolveSession(c: Collections, token: string): Promise<AdminIdentity | null> {
  if (!token || token.length < 20 || token.length > 200) return null
  const id = hashToken(token)
  const session = await c.adminSessions.findOne({ _id: id })
  if (!session) return null
  const now = Date.now()
  if (session.expiresAt.getTime() <= now || session.lastSeenAt.getTime() + SESSION_IDLE_MS <= now) {
    await c.adminSessions.deleteOne({ _id: id })
    return null
  }
  const admin = await c.adminUsers.findOne({ _id: session.adminId })
  if (!admin) {
    await c.adminSessions.deleteOne({ _id: id })
    return null
  }
  if (now - session.lastSeenAt.getTime() > TOUCH_AFTER_MS) await c.adminSessions.updateOne({ _id: id }, { $set: { lastSeenAt: new Date(now) } })
  return { id: admin._id.toHexString(), email: admin.email, name: admin.name }
}

export async function destroySession(c: Collections, token: string) {
  await c.adminSessions.deleteOne({ _id: hashToken(token) })
}

export async function destroyAllSessions(c: Collections, adminId: ObjectId) {
  await c.adminSessions.deleteMany({ adminId })
}
