'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { adminApi } from '@/lib/admin/api-client'
import { Card, buttonClass, inputClass, labelClass } from '@/components/admin/ui'
import type { FulfillmentStatus } from '@/lib/db/types'
import { FULFILLMENT_LABELS } from '@/lib/orders/lifecycle'

type Props = {
  orderId: string
  /** Computed on the server from the lifecycle rules; the server re-checks on submit. */
  allowedStatuses: FulfillmentStatus[]
  canTrack: boolean
  tracking: { carrier: string | null; trackingNumber: string | null; trackingUrl: string | null } | null
}

export function OrderActions({ orderId, allowedStatuses, canTrack, tracking }: Props) {
  const router = useRouter()
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  async function run(action: () => Promise<unknown>, success: string, reset?: () => void) {
    setBusy(true)
    setMessage(null)
    try {
      await action()
      setMessage({ kind: 'ok', text: success })
      reset?.()
      router.refresh()
    } catch (error) {
      setMessage({ kind: 'error', text: error instanceof Error ? error.message : 'Something went wrong.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      {message && <p role="status" className={`rounded-lg px-3 py-2 text-sm ${message.kind === 'ok' ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{message.text}</p>}

      <Card title="Update status">
        {allowedStatuses.length === 0 ? (
          <p className="text-sm text-stone-500">No further status changes are possible for this order.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {allowedStatuses.map((status) => (
              <button
                key={status}
                type="button"
                disabled={busy}
                className={status === 'cancelled' ? buttonClass.danger : buttonClass.secondary}
                onClick={() => {
                  if (status === 'cancelled' && !window.confirm('Cancel this order? This cannot be undone.')) return
                  void run(() => adminApi(`/api/admin/orders/${orderId}/status`, { method: 'POST', body: { status } }), `Status changed to ${FULFILLMENT_LABELS[status]}.`)
                }}
              >
                Mark {FULFILLMENT_LABELS[status].toLowerCase()}
              </button>
            ))}
          </div>
        )}
      </Card>

      {canTrack && (
        <Card title="Tracking">
          <form
            className="grid gap-3 md:grid-cols-3"
            onSubmit={(event) => {
              event.preventDefault()
              const data = new FormData(event.currentTarget)
              void run(
                () => adminApi(`/api/admin/orders/${orderId}/tracking`, { method: 'PUT', body: { carrier: data.get('carrier') ?? '', trackingNumber: data.get('trackingNumber') ?? '', trackingUrl: data.get('trackingUrl') ?? '' } }),
                'Tracking saved.',
              )
            }}
          >
            <div><label className={labelClass} htmlFor="carrier">Carrier</label><input id="carrier" name="carrier" defaultValue={tracking?.carrier ?? ''} className={inputClass} /></div>
            <div><label className={labelClass} htmlFor="trackingNumber">Tracking number</label><input id="trackingNumber" name="trackingNumber" defaultValue={tracking?.trackingNumber ?? ''} className={inputClass} /></div>
            <div><label className={labelClass} htmlFor="trackingUrl">Tracking link (https)</label><input id="trackingUrl" name="trackingUrl" type="url" defaultValue={tracking?.trackingUrl ?? ''} className={inputClass} /></div>
            <div className="md:col-span-3"><button className={buttonClass.primary} disabled={busy} type="submit">Save tracking</button></div>
          </form>
        </Card>
      )}

      <Card title="Add internal note">
        <form
          onSubmit={(event) => {
            event.preventDefault()
            const form = event.currentTarget
            const text = String(new FormData(form).get('text') ?? '')
            void run(() => adminApi(`/api/admin/orders/${orderId}/notes`, { method: 'POST', body: { text } }), 'Note added.', () => form.reset())
          }}
        >
          <label className={labelClass} htmlFor="note">Only you and other admins can see this.</label>
          <textarea id="note" name="text" rows={3} required maxLength={2000} className={inputClass} />
          <button className={`${buttonClass.primary} mt-3`} disabled={busy} type="submit">Add note</button>
        </form>
      </Card>
    </div>
  )
}
