'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { adminApi } from '@/lib/admin/api-client'
import { Card, buttonClass, inputClass, labelClass } from '@/components/admin/ui'
import { SUPPORTED_CURRENCIES } from '@/lib/settings-defaults'
import type { SettingsDoc } from '@/lib/db/types'

type Initial = Omit<SettingsDoc, 'updatedAt' | 'updatedBy' | '_id'>

export function SettingsForm({ initial }: { initial: Initial }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [mode, setMode] = useState(initial.shipping.mode)

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const f = new FormData(event.currentTarget)
    const get = (k: string) => String(f.get(k) ?? '').trim()
    const dollars = (k: string) => Math.round(Number(get(k).replace(',', '.') || 0) * 100)
    const freeOver = get('freeOver')
    const body = {
      currency: get('currency'),
      contactEmail: get('contactEmail'),
      whatsappNumber: get('whatsappNumber'),
      location: get('location'),
      announcement: { enabled: f.get('announcementEnabled') === 'on', text: get('announcementText') },
      store: { open: f.get('storeOpen') === 'on', closedMessage: get('closedMessage') },
      shipping: {
        mode,
        flatRateCents: dollars('flatRate'),
        freeOverCents: freeOver ? dollars('freeOver') : null,
        allowedCountries: get('countries').split(/[\s,]+/).filter(Boolean),
        note: get('shippingNote'),
      },
      customOrders: { open: f.get('customOpen') === 'on', note: get('customNote') },
      productionEstimate: get('productionEstimate'),
      social: { instagram: get('instagram'), facebook: get('facebook'), tiktok: get('tiktok'), pinterest: get('pinterest'), youtube: get('youtube') },
      categories: get('categories').split('\n').map((c) => c.trim()).filter(Boolean),
    }
    setBusy(true)
    setMessage(null)
    try {
      await adminApi('/api/admin/settings', { method: 'PUT', body })
      setMessage({ ok: true, text: 'Settings saved. The shop is using them now.' })
      router.refresh()
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : 'Could not save.' })
    } finally {
      setBusy(false)
    }
  }

  const field = (id: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div><label className={labelClass} htmlFor={id}>{label}</label><input id={id} name={id} className={inputClass} {...props} /></div>
  )

  return (
    <form onSubmit={submit} className="space-y-6">
      <Card title="Store">
        <div className="grid gap-4 md:grid-cols-2">
          <label className="flex items-center gap-2 text-sm md:col-span-2"><input type="checkbox" name="storeOpen" defaultChecked={initial.store.open} /> The shop is open for orders</label>
          {field('closedMessage', 'Message shown while closed', { defaultValue: initial.store.closedMessage, maxLength: 300 })}
          <div><label className={labelClass} htmlFor="currency">Currency</label>
            <select id="currency" name="currency" defaultValue={initial.currency} className={inputClass}>{SUPPORTED_CURRENCIES.map((c) => <option key={c} value={c}>{c.toUpperCase()}</option>)}</select>
            <p className="mt-1 text-xs text-amber-700">Changing this does not convert existing prices. Re-save each product afterwards.</p></div>
          {field('productionEstimate', 'Default production estimate (shown on pieces without their own)', { defaultValue: initial.productionEstimate, maxLength: 160 })}
        </div>
      </Card>

      <Card title="Contact & location">
        <div className="grid gap-4 md:grid-cols-3">
          {field('contactEmail', 'Contact email', { type: 'email', defaultValue: initial.contactEmail })}
          {field('whatsappNumber', 'WhatsApp number (digits with country code)', { defaultValue: initial.whatsappNumber, inputMode: 'numeric' })}
          {field('location', 'Location shown in the announcement bar (optional)', { defaultValue: initial.location, maxLength: 80 })}
        </div>
      </Card>

      <Card title="Announcement bar">
        <div className="grid gap-4">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="announcementEnabled" defaultChecked={initial.announcement.enabled} /> Show a custom announcement (otherwise the default line is shown)</label>
          {field('announcementText', 'Announcement text', { defaultValue: initial.announcement.text, maxLength: 200 })}
        </div>
      </Card>

      <Card title="Shipping">
        <div className="grid gap-4 md:grid-cols-2">
          <div><label className={labelClass} htmlFor="mode">How shipping is charged</label>
            <select id="mode" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)} className={inputClass}>
              <option value="arrange">Not charged online, arranged with the customer afterwards</option><option value="flat">Flat rate added at checkout</option><option value="free">Free shipping</option></select></div>
          {mode === 'flat' && field('flatRate', `Flat rate (${initial.currency.toUpperCase()})`, { inputMode: 'decimal', defaultValue: (initial.shipping.flatRateCents / 100).toFixed(2) })}
          {mode === 'flat' && field('freeOver', 'Free shipping over (optional)', { inputMode: 'decimal', defaultValue: initial.shipping.freeOverCents ? (initial.shipping.freeOverCents / 100).toFixed(2) : '' })}
          <div className="md:col-span-2"><label className={labelClass} htmlFor="countries">Countries you ship to: two-letter codes, separated by spaces or commas (required: checkout stays off until at least one is set)</label>
            <input id="countries" name="countries" defaultValue={initial.shipping.allowedCountries.join(', ')} placeholder="e.g. GB, US, DE" className={inputClass} /></div>
          {field('shippingNote', 'Note shown in the bag', { defaultValue: initial.shipping.note, maxLength: 300 })}
        </div>
      </Card>

      <Card title="Custom orders">
        <div className="grid gap-4">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="customOpen" defaultChecked={initial.customOrders.open} /> Accepting custom order requests</label>
          {field('customNote', 'Note shown on the custom order page', { defaultValue: initial.customOrders.note, maxLength: 300 })}
        </div>
      </Card>

      <Card title="Categories">
        <label className={labelClass} htmlFor="categories">One per line. Renaming a category here does not rename it on existing products.</label>
        <textarea id="categories" name="categories" rows={5} defaultValue={initial.categories.join('\n')} className={inputClass} />
      </Card>

      <Card title="Social links (full https:// addresses; leave empty to hide)">
        <div className="grid gap-4 md:grid-cols-2">
          {(['instagram', 'facebook', 'tiktok', 'pinterest', 'youtube'] as const).map((key) => field(key, key[0].toUpperCase() + key.slice(1), { type: 'url', defaultValue: initial.social[key] }))}
        </div>
      </Card>

      {message && <p role="status" className={`rounded-lg px-3 py-2 text-sm ${message.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{message.text}</p>}
      <button type="submit" className={buttonClass.primary} disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</button>
    </form>
  )
}
