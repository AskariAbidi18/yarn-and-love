'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { adminApi } from '@/lib/admin/api-client'
import { Card, buttonClass, inputClass, labelClass } from '@/components/admin/ui'
import { CUSTOM_REQUEST_STATUSES, type CustomRequestStatus } from '@/lib/db/types'
import { CUSTOM_STATUS_LABELS } from '@/lib/custom-request-labels'

export function CustomRequestActions({ id, status }: { id: string; status: CustomRequestStatus }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  async function run(action: () => Promise<unknown>, success: string, reset?: () => void) {
    setBusy(true)
    setMessage(null)
    try {
      await action()
      setMessage({ ok: true, text: success })
      reset?.()
      router.refresh()
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : 'Something went wrong.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      {message && <p role="status" className={`rounded-lg px-3 py-2 text-sm ${message.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{message.text}</p>}
      <Card title="Status">
        <label className={labelClass} htmlFor="status">Changing the status does not contact the customer.</label>
        <select id="status" defaultValue={status} disabled={busy} className={inputClass} onChange={(e) => void run(() => adminApi(`/api/admin/custom-requests/${id}/status`, { method: 'POST', body: { status: e.target.value } }), 'Status updated.')}>
          {CUSTOM_REQUEST_STATUSES.map((s) => <option key={s} value={s}>{CUSTOM_STATUS_LABELS[s]}</option>)}
        </select>
      </Card>
      <Card title="Add internal note">
        <form onSubmit={(event) => { event.preventDefault(); const form = event.currentTarget; const text = String(new FormData(form).get('text') ?? ''); void run(() => adminApi(`/api/admin/custom-requests/${id}/notes`, { method: 'POST', body: { text } }), 'Note added.', () => form.reset()) }}>
          <textarea name="text" rows={3} required maxLength={2000} aria-label="Internal note" className={inputClass} />
          <button className={`${buttonClass.primary} mt-3`} disabled={busy} type="submit">Add note</button>
        </form>
      </Card>
    </div>
  )
}
