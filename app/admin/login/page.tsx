import { redirect } from 'next/navigation'
import { LoginForm } from '@/components/admin/login-form'
import { getAdmin } from '@/lib/auth/page-guard'

export const dynamic = 'force-dynamic'

export default async function AdminLogin() {
  if (await getAdmin()) redirect('/admin')
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-6">
      <h1 className="mb-1 text-2xl font-semibold">Yarn &amp; Love</h1>
      <p className="mb-6 text-sm text-stone-500">Admin sign in</p>
      <div className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm"><LoginForm /></div>
      <p className="mt-4 text-xs text-stone-400">Accounts are created by the site owner. There is no public sign up.</p>
    </main>
  )
}
