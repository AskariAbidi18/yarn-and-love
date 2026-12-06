import type { Metadata } from 'next'

// Admin pages are never indexed. Authorization happens per page and in every API route,
// not here: layouts are not re-run on every client navigation.
export const metadata: Metadata = { title: 'Yarn & Love · Admin', robots: { index: false, follow: false } }

export default function AdminRootLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen bg-stone-50 text-stone-900">{children}</div>
}
