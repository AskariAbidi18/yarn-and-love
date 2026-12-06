import 'server-only'
import { z } from 'zod'
import type { Collections } from '@/lib/db/collections'
import { HttpError } from '@/lib/http'
import { burnPasswordCheck, verifyPassword } from '@/lib/auth/password'
import { rateLimitHit, rateLimitPeek } from '@/lib/auth/rate-limit'
import { createSession } from '@/lib/auth/session'

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().max(200),
  password: z.string().min(1).max(200),
})

const WINDOW_MS = 15 * 60 * 1000
const MAX_FAILURES_PER_EMAIL = 5
const MAX_FAILURES_PER_IP = 20

/** Verifies credentials and opens a session. Failures are rate limited per email and per IP. */
export async function loginAdmin(c: Collections, input: { email: string; password: string; ip: string }) {
  const emailKey = `login-email:${input.email}`
  const ipKey = `login-ip:${input.ip}`
  const [emailFailures, ipFailures] = await Promise.all([rateLimitPeek(c.db, emailKey, WINDOW_MS), rateLimitPeek(c.db, ipKey, WINDOW_MS)])
  if (emailFailures >= MAX_FAILURES_PER_EMAIL || ipFailures >= MAX_FAILURES_PER_IP) {
    throw new HttpError(429, 'Too many sign-in attempts. Please wait a few minutes and try again.')
  }

  const admin = await c.adminUsers.findOne({ email: input.email })
  const valid = admin ? await verifyPassword(input.password, admin.passwordHash) : (await burnPasswordCheck(input.password), false)
  if (!admin || !valid) {
    await Promise.all([rateLimitHit(c.db, emailKey, WINDOW_MS), rateLimitHit(c.db, ipKey, WINDOW_MS)])
    // One message for unknown email and wrong password.
    throw new HttpError(401, 'Incorrect email or password.')
  }

  await c.adminUsers.updateOne({ _id: admin._id }, { $set: { lastLoginAt: new Date() } })
  const session = await createSession(c, admin._id)
  return { ...session, admin: { id: admin._id.toHexString(), email: admin.email, name: admin.name } }
}
