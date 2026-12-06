'use client'

import { adminApi } from '@/lib/admin/api-client'

export function LogoutButton() {
  return (
    <button
      type="button"
      className="text-sm text-stone-600 hover:text-stone-900"
      onClick={async () => {
        try { await adminApi('/api/admin/logout', { method: 'POST' }) } finally {
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination
          window.location.assign('/admin/login')
        }
      }}
    >
      Sign out
    </button>
  )
}
