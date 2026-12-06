import type { Metadata } from 'next'
import { CustomOrderForm } from '@/components/custom-order-form'
import { SiteFooter, SiteHeader } from '@/components/site-chrome'
import { getSettings } from '@/lib/settings'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Custom orders — Yarn & Love', description: 'Tell us about a custom crochet piece you have in mind.' }

export default async function CustomOrderPage() {
  const settings = await getSettings()
  const open = settings.customOrders.open
  return (
    <div className="storefront">
      <SiteHeader />
      <main id="main" className="pdp-page custom-page">
        <span className="eyebrow">Have a little idea?</span>
        <h1 className="font-serif">Let&apos;s make it <em>yours.</em></h1>
        {open ? (
          <>
            <p className="custom-intro">Tell us what you&apos;re imagining. We&apos;ll look at every request and reply, though because each piece is made by hand we can&apos;t promise to take on every one.</p>
            {settings.customOrders.note && <p className="custom-intro">{settings.customOrders.note}</p>}
            <CustomOrderForm />
          </>
        ) : (
          <p className="custom-intro">{settings.customOrders.note || 'Custom orders are paused for now. Please check back soon.'}</p>
        )}
      </main>
      <SiteFooter />
    </div>
  )
}
