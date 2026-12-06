import 'server-only'
import { cache } from 'react'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { getCollections } from '@/lib/db/collections'
import { resolveSession, sessionCookieName, type AdminIdentity } from '@/lib/auth/session'

export const getAdmin = cache(async (): Promise<AdminIdentity | null> => {
  const token = (await cookies()).get(sessionCookieName())?.value
  return token ? resolveSession(await getCollections(), token) : null
})

/**
 * Call at the top of every admin page. Layouts are not re-run on every navigation,
 * so authorization is checked per page as well as in the layout.
 */
export async function requireAdmin(): Promise<AdminIdentity> {
  const admin = await getAdmin()
  if (!admin) redirect('/admin/login')
  return admin
}
