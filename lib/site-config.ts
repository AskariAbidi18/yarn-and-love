// Contact helpers. Business details (WhatsApp, email, location, social links) are managed in the
// admin Settings page and stored in MongoDB; nothing about the shop is hardcoded here.
// Client-safe: only a type is imported from the server settings module.
import type { PublicSettings } from '@/lib/settings'

export const SITE_NAME = 'Yarn & Love'

export type ContactLink = { href: string; channel: 'whatsapp' | 'email'; external: boolean }
type ContactSource = Pick<PublicSettings, 'whatsappNumber' | 'contactEmail'>

/** Returns the configured way to reach the maker, or null when none is configured. */
export function getContactLink(settings: ContactSource, message?: string): ContactLink | null {
  if (settings.whatsappNumber) {
    const text = message ? `?text=${encodeURIComponent(message)}` : ''
    return { href: `https://wa.me/${settings.whatsappNumber}${text}`, channel: 'whatsapp', external: true }
  }
  if (settings.contactEmail) {
    const subject = message ? `?subject=${encodeURIComponent(message)}` : ''
    return { href: `mailto:${settings.contactEmail}${subject}`, channel: 'email', external: false }
  }
  return null
}

/** Reads naturally after a verb: "Say hello on WhatsApp" / "Say hello by email". */
export function contactChannelLabel(link: ContactLink | null) {
  if (!link) return ''
  return link.channel === 'whatsapp' ? 'on WhatsApp' : 'by email'
}
