import Link from 'next/link'
import { notFound } from 'next/navigation'
import { CustomRequestActions } from '@/components/admin/custom-request-actions'
import { Card, PageHeader } from '@/components/admin/ui'
import { getCollections } from '@/lib/db/collections'
import { requireAdmin } from '@/lib/auth/page-guard'
import { formatDate } from '@/lib/admin/format'
import { getCustomRequest } from '@/lib/custom-requests'
import { loadSettings } from '@/lib/settings'

export const dynamic = 'force-dynamic'

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><dt className="text-xs uppercase tracking-wide text-stone-500">{label}</dt><dd className="mt-0.5 whitespace-pre-wrap break-words text-sm">{children || '—'}</dd></div>
}

export default async function CustomRequestPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin()
  const c = await getCollections()
  const r = await getCustomRequest(c, (await params).id)
  if (!r) notFound()
  const settings = await loadSettings(c)
  const subject = encodeURIComponent('Your custom order idea — Yarn & Love')
  const whatsappDigits = (r.phone ?? '').replace(/[^\d]/g, '')
  return (
    <>
      <PageHeader title={r.name} subtitle={`Received ${formatDate(r.createdAt)}`} actions={<Link href="/admin/custom-requests" className="text-sm text-primary hover:underline">← All requests</Link>} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Request">
            <dl className="grid gap-4 md:grid-cols-2">
              <div className="md:col-span-2"><Field label="Description">{r.description}</Field></div>
              <Field label="Preferred colours">{r.preferredColors}</Field>
              <Field label="Size">{r.size}</Field>
              <Field label="Occasion">{r.occasion}</Field>
              <div className="md:col-span-2"><Field label="Additional notes">{r.notes}</Field></div>
            </dl>
            {r.referenceImageId && (
              <div className="mt-4"><p className="mb-1 text-xs uppercase tracking-wide text-stone-500">Reference photo</p>
                <a href={`/api/admin/media/${r.referenceImageId}`} target="_blank" rel="noreferrer">
                  {/* Private upload behind admin auth: next/image optimisation does not apply. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/admin/media/${r.referenceImageId}`} alt="Customer reference" className="max-h-72 rounded-lg border border-stone-200" />
                </a></div>
            )}
          </Card>
          <Card title="Contact the customer">
            <dl className="grid gap-3 md:grid-cols-2"><Field label="Email">{r.email}</Field><Field label="Phone">{r.phone}</Field></dl>
            <div className="mt-3 flex flex-wrap gap-3 text-sm">
              {r.email && <a className="text-primary hover:underline" href={`mailto:${r.email}?subject=${subject}`}>Email {r.name.split(' ')[0]}</a>}
              {r.phone && <a className="text-primary hover:underline" href={`tel:${r.phone}`}>Call</a>}
              {whatsappDigits.length >= 7 && <a className="text-primary hover:underline" href={`https://wa.me/${whatsappDigits}`} target="_blank" rel="noreferrer">WhatsApp (if this number uses it)</a>}
            </div>
            <p className="mt-3 text-xs text-stone-400">Replies are sent from your own email or phone; nothing is sent automatically{settings.contactEmail ? ` (your public contact is ${settings.contactEmail})` : ''}.</p>
          </Card>
          <Card title="History"><ol className="space-y-3">{[...r.history].reverse().map((h, i) => <li key={i} className="border-l-2 border-stone-200 pl-3 text-sm"><div>{h.message}</div><div className="text-xs text-stone-500">{formatDate(h.at)} · {h.actor.type === 'admin' ? h.actor.email : h.actor.type}</div></li>)}</ol></Card>
        </div>
        <div className="space-y-6">
          <CustomRequestActions id={r.id} status={r.status} />
          <Card title="Internal notes">{r.internalNotes.length === 0 ? <p className="text-sm text-stone-500">No notes yet.</p> : <ul className="space-y-3">{[...r.internalNotes].reverse().map((n) => <li key={n.id} className="rounded-lg bg-stone-50 p-3 text-sm"><p className="whitespace-pre-wrap">{n.text}</p><p className="mt-1 text-xs text-stone-500">{n.by} · {formatDate(n.at)}</p></li>)}</ul>}</Card>
        </div>
      </div>
    </>
  )
}
