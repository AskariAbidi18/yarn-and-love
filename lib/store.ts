// Client-safe product types and pure helpers shared by the storefront,
// the cart and the checkout API. Do not import server-only modules here.

// Categories are managed in the admin (store settings), so this is a plain string.
export type Category = string
export type Availability = 'made-to-order' | 'in-stock' | 'sold-out'
export type ProductOption = { name: string; values: string[] }
export type Selections = Record<string, string>

export type StoreProduct = {
  id: string
  name: string
  description: string
  /** Longer copy from the CMS entry body, when present. */
  details: string
  image: string
  imageAlt: string
  gallery: string[]
  priceInCents: number
  currency: string
  category: Category
  featured: boolean
  /** Everything below comes straight from the CMS entry; empty means "not provided". */
  colors: string[]
  options: ProductOption[]
  availability: Availability
  productionTime: string
  materials: string[]
  dimensions: string
  care: string[]
}

export type CartProduct = Pick<
  StoreProduct,
  'id' | 'name' | 'image' | 'imageAlt' | 'priceInCents' | 'currency' | 'colors' | 'options' | 'availability'
>

export const COLOR_OPTION_NAME = 'Colour'
export const MAX_LINE_QUANTITY = 10

export function money(cents: number, currency: string) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: currency.toUpperCase(),
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(cents / 100)
}

/** Colours first, then any other option groups, as one list of required choices. */
export function optionGroups(product: Pick<StoreProduct, 'colors' | 'options'>): ProductOption[] {
  const groups: ProductOption[] = []
  if (product.colors.length) groups.push({ name: COLOR_OPTION_NAME, values: product.colors })
  for (const option of product.options) groups.push(option)
  return groups
}

/** Returns cleaned selections when every option group has a valid choice, otherwise null. */
export function validateSelections(
  product: Pick<StoreProduct, 'colors' | 'options'>,
  selections: Selections | undefined,
): Selections | null {
  const cleaned: Selections = {}
  for (const group of optionGroups(product)) {
    const value = selections?.[group.name]
    if (!value || !group.values.includes(value)) return null
    cleaned[group.name] = value
  }
  return cleaned
}

export function selectionLabel(selections: Selections) {
  return Object.entries(selections).map(([name, value]) => `${name}: ${value}`).join(' · ')
}

export function lineKey(productId: string, selections: Selections) {
  const parts = Object.keys(selections).sort().map((name) => `${name}=${selections[name]}`)
  return [productId, ...parts].join('|')
}

export const availabilityLabel: Record<Availability, string> = {
  'made-to-order': 'Made to order',
  'in-stock': 'In stock',
  'sold-out': 'Currently unavailable',
}
