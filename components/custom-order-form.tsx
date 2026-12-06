'use client'

import { useState } from 'react'

/** Public custom order inquiry form. Validation is repeated on the server; this only helps the shopper. */
export function CustomOrderForm() {
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [error, setError] = useState('')

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const file = data.get('referenceImage')
    if (file instanceof File && file.size > 4 * 1024 * 1024) {
      setError('That image is over 4 MB. Please choose a smaller one.')
      return
    }
    if (file instanceof File && file.size === 0) data.delete('referenceImage')
    setState('sending')
    setError('')
    try {
      const response = await fetch('/api/custom-requests', { method: 'POST', body: data })
      const result = (await response.json().catch(() => ({}))) as { error?: string }
      if (!response.ok) throw new Error(result.error || 'We could not send that. Please try again.')
      form.reset()
      setState('sent')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'We could not send that. Please try again.')
      setState('idle')
    }
  }

  if (state === 'sent') {
    return (
      <div className="custom-form-done" role="status">
        <h2 className="font-serif">Thank you, we&apos;ve got your idea.</h2>
        <p>We&apos;ll read it properly and get back to you. Every piece is made by hand, so we can&apos;t promise every request will be possible, but we will always reply and let you know.</p>
      </div>
    )
  }

  return (
    <form className="custom-form" onSubmit={submit} noValidate={false}>
      <div className="custom-form-row">
        <label>Your name<input name="name" required maxLength={100} autoComplete="name" /></label>
        <label>Email<input name="email" type="email" maxLength={200} autoComplete="email" /></label>
        <label>Phone or WhatsApp<input name="phone" type="tel" maxLength={40} autoComplete="tel" /></label>
      </div>
      <p className="custom-form-hint">Please give us at least an email or a phone number.</p>
      <label>What would you like us to make?<textarea name="description" required minLength={10} maxLength={3000} rows={5} /></label>
      <div className="custom-form-row">
        <label>Preferred colours<input name="preferredColors" maxLength={300} /></label>
        <label>Size<input name="size" maxLength={200} /></label>
        <label>Occasion<input name="occasion" maxLength={200} /></label>
      </div>
      <label>Reference photo (optional)<input name="referenceImage" type="file" accept="image/png,image/jpeg,image/webp" /></label>
      <label>Anything else?<textarea name="notes" maxLength={2000} rows={3} /></label>
      {/* Honeypot: hidden from people, tempting to bots. */}
      <div className="custom-form-trap" aria-hidden="true"><label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
      {error && <p className="custom-form-error" role="alert">{error}</p>}
      <button className="button button-primary" type="submit" disabled={state === 'sending'}>{state === 'sending' ? 'Sending…' : 'Send my idea'}</button>
    </form>
  )
}
