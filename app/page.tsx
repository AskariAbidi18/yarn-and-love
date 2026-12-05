import { Storefront } from '@/components/storefront'
import { getCatalog } from '@/lib/catalog'

export const dynamic = 'force-dynamic'

export default async function Page() {
  const products = await getCatalog()
  return <Storefront products={products} />
}
