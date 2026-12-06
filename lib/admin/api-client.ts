'use client'

/** Small fetch wrapper for admin forms. Throws an Error carrying the server's message. */
export async function adminApi<T = unknown>(path: string, options: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  const response = await fetch(path, {
    method: options.method ?? 'GET',
    credentials: 'same-origin',
    ...(options.form ? { body: options.form } : options.body !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(options.body) } : {}),
  })
  const data = (await response.json().catch(() => ({}))) as { error?: string }
  if (!response.ok) {
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    if (response.status === 401) window.location.assign('/admin/login')
    throw new Error(data.error || 'Something went wrong. Please try again.')
  }
  return data as T
}
