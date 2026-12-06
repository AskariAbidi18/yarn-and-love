import type { ReactNode } from 'react'
import type { FulfillmentStatus, PaymentStatus } from '@/lib/db/types'
import { FULFILLMENT_LABELS, PAYMENT_LABELS } from '@/lib/orders/lifecycle'

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ')

export const inputClass =
  'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:bg-stone-100'
export const labelClass = 'mb-1 block text-xs font-medium text-stone-600'
const base = 'inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50'
export const buttonClass = {
  primary: `${base} bg-primary text-primary-foreground hover:opacity-90`,
  secondary: `${base} border border-stone-300 bg-white text-stone-800 hover:bg-stone-50`,
  danger: `${base} border border-red-300 bg-white text-red-700 hover:bg-red-50`,
}

export function Card({ title, children, actions, className }: { title?: string; children: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <section className={cx('rounded-xl border border-stone-200 bg-white p-5 shadow-sm', className)}>
      {(title || actions) && (
        <div className="mb-4 flex items-center justify-between gap-3">
          {title && <h2 className="text-sm font-semibold uppercase tracking-wide text-stone-500">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  )
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold text-stone-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-stone-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

const tones = {
  gray: 'bg-stone-100 text-stone-700',
  amber: 'bg-amber-100 text-amber-800',
  blue: 'bg-sky-100 text-sky-800',
  green: 'bg-emerald-100 text-emerald-800',
  red: 'bg-red-100 text-red-800',
  purple: 'bg-fuchsia-100 text-fuchsia-800',
}
export function Badge({ tone = 'gray', children }: { tone?: keyof typeof tones; children: ReactNode }) {
  return <span className={cx('inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium', tones[tone])}>{children}</span>
}

const fulfillmentTone: Record<FulfillmentStatus, keyof typeof tones> = {
  pending_payment: 'amber', confirmed: 'blue', making: 'purple', ready_to_ship: 'purple', shipped: 'blue', delivered: 'green', cancelled: 'gray', refunded: 'red',
}
const paymentTone: Record<PaymentStatus, keyof typeof tones> = {
  unpaid: 'amber', paid: 'green', failed: 'red', expired: 'gray', partially_refunded: 'amber', refunded: 'red',
}
export const FulfillmentBadge = ({ status }: { status: FulfillmentStatus }) => <Badge tone={fulfillmentTone[status]}>{FULFILLMENT_LABELS[status]}</Badge>
export const PaymentBadge = ({ status }: { status: PaymentStatus }) => <Badge tone={paymentTone[status]}>{PAYMENT_LABELS[status]}</Badge>
