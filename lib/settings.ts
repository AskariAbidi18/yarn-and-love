import 'server-only'
import { cache } from 'react'
import { z } from 'zod'
import { getCollections, type Collections } from '@/lib/db/collections'
import type { SettingsDoc } from '@/lib/db/types'

import { DEFAULT_CATEGORIES, SUPPORTED_CURRENCIES, defaultSettings } from '@/lib/settings-defaults'

export { DEFAULT_CATEGORIES, SUPPORTED_CURRENCIES, defaultSettings }

const url = z
  .string()
  .trim()
  .max(300)
  .refine((value) => value === '' || /^https:\/\/[^\s]+$/i.test(value), 'Must start with https://')

export const settingsInputSchema = z.object({
  currency: z.enum(SUPPORTED_CURRENCIES),
  contactEmail: z.string().trim().max(200).refine((v) => v === '' || z.email().safeParse(v).success, 'Enter a valid email address'),
  whatsappNumber: z.string().trim().max(30).transform((v) => v.replace(/[^\d]/g, '')).refine((v) => v === '' || (v.length >= 7 && v.length <= 15), 'Use 7–15 digits including the country code'),
  location: z.string().trim().max(80),
  announcement: z.object({ enabled: z.boolean(), text: z.string().trim().max(200) }),
  store: z.object({ open: z.boolean(), closedMessage: z.string().trim().max(300) }),
  shipping: z.object({
    mode: z.enum(['arrange', 'flat', 'free']),
    flatRateCents: z.number().int().min(0).max(1_000_000),
    freeOverCents: z.number().int().min(1).max(100_000_000).nullable(),
    allowedCountries: z.array(z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, 'Use two-letter country codes')).max(250),
    note: z.string().trim().max(300),
  }),
  customOrders: z.object({ open: z.boolean(), note: z.string().trim().max(300) }),
  productionEstimate: z.string().trim().max(160),
  social: z.object({ instagram: url, facebook: url, tiktok: url, pinterest: url, youtube: url }),
  categories: z.array(z.string().trim().min(1).max(40)).min(1).max(20),
})
export type SettingsInput = z.infer<typeof settingsInputSchema>

/** Reads the settings document, merged over defaults so new fields never break old documents. */
export async function loadSettings(c: Collections): Promise<SettingsDoc> {
  const defaults = defaultSettings()
  const stored = await c.settings.findOne({ _id: 'store' })
  if (!stored) return { ...defaults, updatedAt: new Date(0), updatedBy: null }
  return {
    ...defaults,
    ...stored,
    announcement: { ...defaults.announcement, ...stored.announcement },
    store: { ...defaults.store, ...stored.store },
    shipping: { ...defaults.shipping, ...stored.shipping },
    customOrders: { ...defaults.customOrders, ...stored.customOrders },
    social: { ...defaults.social, ...stored.social },
    categories: stored.categories?.length ? stored.categories : defaults.categories,
  }
}

export const getSettings = cache(async (): Promise<SettingsDoc> => loadSettings(await getCollections()))

export async function saveSettings(c: Collections, input: SettingsInput, adminEmail: string): Promise<SettingsDoc> {
  const doc = { ...input, shipping: { ...input.shipping, allowedCountries: [...new Set(input.shipping.allowedCountries)] }, categories: [...new Set(input.categories)] }
  await c.settings.updateOne({ _id: 'store' }, { $set: { ...doc, updatedAt: new Date(), updatedBy: adminEmail } }, { upsert: true })
  return loadSettings(c)
}

/** The slice of settings that is safe to send to the browser. */
export type PublicSettings = {
  currency: string
  contactEmail: string
  whatsappNumber: string
  location: string
  announcement: { enabled: boolean; text: string }
  storeOpen: boolean
  storeClosedMessage: string
  shippingNote: string
  customOrdersOpen: boolean
  customOrderNote: string
  productionEstimate: string
  social: { label: string; href: string }[]
  categories: string[]
}

export function toPublicSettings(settings: SettingsDoc): PublicSettings {
  const labels: Record<keyof SettingsDoc['social'], string> = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', pinterest: 'Pinterest', youtube: 'YouTube' }
  return {
    currency: settings.currency,
    contactEmail: settings.contactEmail,
    whatsappNumber: settings.whatsappNumber,
    location: settings.location,
    announcement: settings.announcement,
    storeOpen: settings.store.open,
    storeClosedMessage: settings.store.closedMessage,
    shippingNote: settings.shipping.note,
    customOrdersOpen: settings.customOrders.open,
    customOrderNote: settings.customOrders.note,
    productionEstimate: settings.productionEstimate,
    social: (Object.keys(labels) as (keyof typeof labels)[]).flatMap((key) => (settings.social[key] ? [{ label: labels[key], href: settings.social[key] }] : [])),
    categories: settings.categories,
  }
}

export async function getPublicSettings(): Promise<PublicSettings> {
  return toPublicSettings(await getSettings())
}
