import { NextResponse } from 'next/server'
import { getCollections } from '@/lib/db/collections'
import { assertSameOrigin } from '@/lib/auth/guard'
import { loginAdmin, loginSchema } from '@/lib/auth/login'
import { sessionCookieName, sessionCookieOptions } from '@/lib/auth/session'
import { HttpError, clientIp, handle, readJson } from '@/lib/http'

export const runtime = 'nodejs'

export const POST = handle(async (request) => {
  assertSameOrigin(request)
  const parsed = loginSchema.safeParse(await readJson(request, 5_000))
  if (!parsed.success) throw new HttpError(400, 'Enter your email and password.')
  const result = await loginAdmin(await getCollections(), { ...parsed.data, ip: clientIp(request) })
  const response = NextResponse.json({ ok: true, admin: { email: result.admin.email, name: result.admin.name } })
  response.cookies.set(sessionCookieName(), result.token, sessionCookieOptions(result.expiresAt))
  return response
})
