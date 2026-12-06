import { NextResponse } from 'next/server'
import { getCollections } from '@/lib/db/collections'
import { assertSameOrigin } from '@/lib/auth/guard'
import { destroySession, parseCookie, sessionCookieName, sessionCookieOptions } from '@/lib/auth/session'
import { handle } from '@/lib/http'

export const runtime = 'nodejs'

export const POST = handle(async (request) => {
  assertSameOrigin(request)
  const token = parseCookie(request.headers.get('cookie'), sessionCookieName())
  // Delete the server-side session so a stolen cookie stops working immediately.
  if (token) await destroySession(await getCollections(), token)
  const response = NextResponse.json({ ok: true })
  response.cookies.set(sessionCookieName(), '', { ...sessionCookieOptions(new Date(0)), maxAge: 0 })
  return response
})
