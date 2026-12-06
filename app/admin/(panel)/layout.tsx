import Link from 'next/link'
import { LogoutButton } from '@/components/admin/logout-button'
import { requireAdmin } from '@/lib/auth/page-guard'

export const dynamic = 'force-dynamic'

const links = [
  { href: '/admin', label: 'Dashboard' },
  { href: '/admin/orders', label: 'Orders' },
  { href: '/admin/products', label: 'Products' },
  { href: '/admin/custom-requests', label: 'Custom requests' },
  { href: '/admin/settings', label: 'Settings' },
]

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin()
  return (
    <>
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <nav className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm" aria-label="Admin">
            <span className="font-semibold">Yarn &amp; Love</span>
            {links.map((link) => <Link key={link.href} href={link.href} className="text-stone-600 hover:text-primary">{link.label}</Link>)}
            <Link href="/" target="_blank" className="text-stone-400 hover:text-primary">View shop ↗</Link>
          </nav>
          <div className="flex items-center gap-4 text-sm text-stone-500"><span>{admin.email}</span><LogoutButton /></div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>
    </>
  )
}
