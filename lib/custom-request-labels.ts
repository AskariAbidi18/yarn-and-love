import type { CustomRequestStatus } from '@/lib/db/types'

// Pure (no server imports) so client components can use it.
export const CUSTOM_STATUS_LABELS: Record<CustomRequestStatus, string> = {
  new: 'New',
  reviewing: 'Reviewing',
  quoted: 'Quote sent',
  accepted: 'Accepted',
  declined: 'Declined',
  completed: 'Completed',
  closed: 'Closed',
}

