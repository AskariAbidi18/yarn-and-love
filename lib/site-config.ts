// Business-specific details live here and are driven by environment variables,
// so nothing about the shop's location or contact channel is hardcoded.
// All values are optional; the UI degrades gracefully when they are empty.
//
//   NEXT_PUBLIC_WHATSAPP_NUMBER   digits with country code, e.g. 15551234567
//   NEXT_PUBLIC_CONTACT_EMAIL     e.g. hello@example.com
//   NEXT_PUBLIC_BUSINESS_LOCATION shown in the announcement bar, e.g. "Beirut"
//   NEXT_PUBLIC_SHIPPING_NOTE     replaces the default note shown in the bag

const read = (value: string | undefined) => (value ?? '').trim()

export const siteConfig = {
  name: 'Yarn & Love',
  location: read(process.env.NEXT_PUBLIC_BUSINESS_LOCATION),
  whatsappNumber: read(process.env.NEXT_PUBLIC_WHATSAPP_NUMBER).replace(/[^\d]/g, ''),
  contactEmail: read(process.env.NEXT_PUBLIC_CONTACT_EMAIL),
  shippingNote:
    read(process.env.NEXT_PUBLIC_SHIPPING_NOTE) || "We'll arrange delivery details with you after checkout.",
}

export type ContactLink = { href: string; channel: 'whatsapp' | 'email'; external: boolean }

/** Returns the configured way to reach the maker, or null when none is configured. */
export function getContactLink(message?: string): ContactLink | null {
  if (siteConfig.whatsappNumber) {
    const text = message ? `?text=${encodeURIComponent(message)}` : ''
    return { href: `https://wa.me/${siteConfig.whatsappNumber}${text}`, channel: 'whatsapp', external: true }
  }
  if (siteConfig.contactEmail) {
    const subject = message ? `?subject=${encodeURIComponent(message)}` : ''
    return { href: `mailto:${siteConfig.contactEmail}${subject}`, channel: 'email', external: false }
  }
  return null
}

/** Reads naturally after a verb: "Say hello on WhatsApp" / "Say hello by email". */
export function contactChannelLabel(link: ContactLink | null) {
  if (!link) return ''
  return link.channel === 'whatsapp' ? 'on WhatsApp' : 'by email'
}
