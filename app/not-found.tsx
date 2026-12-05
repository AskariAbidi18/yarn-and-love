import Link from 'next/link'
import { SiteFooter, SiteHeader } from '@/components/site-chrome'

export default function NotFound() {
  return (
    <div className="storefront">
      <SiteHeader />
      <main id="main" className="confirmation-page confirmation-inline">
        <span className="eyebrow">Yarn & Love</span>
        <h1>We couldn&apos;t find <em>that piece.</em></h1>
        <p>It may have been tucked away or the link may have changed.</p>
        <div className="confirmation-actions"><Link className="button button-primary" href="/#shop">Back to the little shop</Link></div>
      </main>
      <SiteFooter />
    </div>
  )
}
