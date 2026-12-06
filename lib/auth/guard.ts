import 'server-only'
import { getCollections } from '@/lib/db/collections'
import { HttpError } from '@/lib/http'
import { parseCookie, resolveSession, sessionCookieName, type AdminIdentity } from '@/lib/auth/session'

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * CSRF defence for cookie-authenticated mutations: the browser always sends Origin on
 * cross-site and same-site POST/PUT/DELETE fetches, so a missing or foreign Origin is rejected.
 * Combined with SameSite=Lax cookies this blocks forged requests from other sites.
 */
export function assertSameOrigin(request: Request) {
  const origin = request.headers.get('origin')
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
  if (!origin || !host) throw new HttpError(403, 'Cross-site request blocked.')
  let originHost: string
  try {
    originHost = new URL(origin).host
  } catch {
    throw new HttpError(403, 'Cross-site request blocked.')
  }
  if (originHost !== host) throw new HttpError(403, 'Cross-site request blocked.')
}

/** Server-side authorization for every admin API route. Throws 401/403; never trusts the client. */
export async function requireAdminApi(request: Request): Promise<AdminIdentity> {
  if (!SAFE_METHODS.has(request.method.toUpperCase())) assertSameOrigin(request)
  const token = parseCookie(request.headers.get('cookie'), sessionCookieName())
  const admin = token ? await resolveSession(await getCollections(), token) : null
  if (!admin) throw new HttpError(401, 'Please sign in.')
  return admin
}
