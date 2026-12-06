// Display helpers shared by admin pages. Dates are always UTC so server and browser agree.
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  return `${new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })} UTC`
}
