import type { SettingsDoc } from '@/lib/db/types'

// No server-only import here: the seed/migration scripts share these defaults.

// Two-decimal currencies only: the storefront formats and charges amounts as cents.
export const SUPPORTED_CURRENCIES = ['usd', 'eur', 'gbp', 'cad', 'aud', 'nzd', 'chf', 'sek', 'nok', 'dkk', 'inr', 'aed', 'sgd', 'hkd', 'zar', 'mxn', 'brl'] as const

export const DEFAULT_CATEGORIES = ['Little gifts', 'Wear & carry', 'Home & flowers']

const read = (value: string | undefined) => (value ?? '').trim()

/**
 * Defaults used until an admin saves settings. Contact details fall back to the Phase 1
 * environment variables so existing deployments keep working; nothing is invented.
 */
export function defaultSettings(): Omit<SettingsDoc, 'updatedAt' | 'updatedBy'> {
  return {
    _id: 'store',
    currency: 'usd',
    contactEmail: read(process.env.NEXT_PUBLIC_CONTACT_EMAIL),
    whatsappNumber: read(process.env.NEXT_PUBLIC_WHATSAPP_NUMBER).replace(/[^\d]/g, ''),
    location: read(process.env.NEXT_PUBLIC_BUSINESS_LOCATION),
    announcement: { enabled: false, text: '' },
    store: { open: true, closedMessage: '' },
    shipping: {
      mode: 'arrange',
      flatRateCents: 0,
      freeOverCents: null,
      // Stripe needs an explicit country list to collect addresses. It is deliberately empty
      // until the owner sets it, because the countries the shop ships to are a business decision.
      allowedCountries: [],
      note: read(process.env.NEXT_PUBLIC_SHIPPING_NOTE) || "We'll arrange delivery details with you after checkout.",
    },
    customOrders: { open: true, note: '' },
    productionEstimate: '',
    social: { instagram: '', facebook: '', tiktok: '', pinterest: '', youtube: '' },
    categories: DEFAULT_CATEGORIES,
  }
}

