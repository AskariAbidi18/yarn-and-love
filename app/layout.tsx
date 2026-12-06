import type { Metadata, Viewport } from 'next'
import { DM_Sans, DM_Serif_Display } from 'next/font/google'
import { CartDrawer } from '@/components/cart-drawer'
import { CartProvider } from '@/components/cart-provider'
import { StorefrontAnalytics } from '@/components/analytics'
import { SettingsProvider } from '@/components/settings-provider'
import { getCatalog } from '@/lib/catalog'
import { defaultSettings, getPublicSettings, toPublicSettings, type PublicSettings } from '@/lib/settings'
import type { CartProduct } from '@/lib/store'
import './globals.css'

// Settings and catalog are read per request so admin changes show on the storefront immediately,
// including on the 404 page (which would otherwise be prerendered at build time).
export const dynamic = 'force-dynamic'

const dmSans = DM_Sans({ subsets: ['latin'], variable: '--font-dm-sans' })
const dmSerif = DM_Serif_Display({ subsets: ['latin'], weight: '400', variable: '--font-dm-serif' })

export const metadata: Metadata = {
  title: 'Yarn & Love — Handmade Crochet',
  description: 'Little crochet treasures, made one loop at a time. Shop handmade pieces or ask Mum to crochet something custom, with love.',
  generator: 'v0.app',
  icons: { icon: '/icon.svg', apple: '/apple-icon.png' },
}

export const viewport: Viewport = {
  colorScheme: 'light',
  themeColor: '#fbf7f1',
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // The bag needs current names, prices and options; only a slim projection is sent to the client.
  let cartProducts: CartProduct[] = []
  let catalogFailed = false
  try {
    const catalog = await getCatalog()
    cartProducts = catalog.map(({ id, name, image, imageAlt, priceInCents, currency, colors, options, availability }) => ({
      id, name, image, imageAlt, priceInCents, currency, colors, options, availability,
    }))
  } catch (error) {
    catalogFailed = true
    console.error('[v0] Could not load the catalog for the bag:', error instanceof Error ? error.message : 'Unknown error')
  }

  let settings: PublicSettings
  try {
    settings = await getPublicSettings()
  } catch (error) {
    console.error('[v0] Could not load store settings:', error instanceof Error ? error.message : 'Unknown error')
    settings = toPublicSettings({ ...defaultSettings(), updatedAt: new Date(0), updatedBy: null })
  }

  return (
    <html lang="en" className="bg-background">
      <body className={`${dmSans.variable} ${dmSerif.variable} antialiased font-sans`}>
        <SettingsProvider settings={settings}>
          <CartProvider products={cartProducts} catalogFailed={catalogFailed}>
            {children}
            <CartDrawer />
          </CartProvider>
        </SettingsProvider>
        {process.env.NODE_ENV === 'production' && <StorefrontAnalytics />}
      </body>
    </html>
  )
}
