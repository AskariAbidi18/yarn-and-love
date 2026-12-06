'use client'

import { useState } from 'react'
import { adminApi } from '@/lib/admin/api-client'
import { buttonClass } from '@/components/admin/ui'

const LIMIT = 3.5 * 1024 * 1024

/** Shrinks big photos in the browser so they stay under the 4 MB upload limit. Small files pass through untouched. */
async function prepare(file: File): Promise<File> {
  if (file.size <= LIMIT) return file
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 2200 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
  if (!blob) throw new Error('Could not resize that image.')
  return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' })
}

/** Ordered photo list. The first photo is the main one shown on the shop. */
export function ImageManager({ images, onChange }: { images: string[]; onChange: (next: string[]) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function upload(files: FileList | null) {
    if (!files?.length) return
    setBusy(true)
    setError('')
    const added: string[] = []
    try {
      for (const original of Array.from(files)) {
        const form = new FormData()
        form.set('file', await prepare(original))
        added.push((await adminApi<{ url: string }>('/api/admin/upload', { method: 'POST', form })).url)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.')
    } finally {
      // Keep whatever did upload, even if a later file failed.
      if (added.length) onChange([...images, ...added].slice(0, 10))
      setBusy(false)
    }
  }

  const move = (from: number, to: number) => {
    if (to < 0 || to >= images.length) return
    const next = [...images]
    next.splice(to, 0, next.splice(from, 1)[0])
    onChange(next)
  }

  return (
    <div>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
        {images.map((src, index) => (
          <li key={src} className="rounded-lg border border-stone-200 p-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt="" className="aspect-square w-full rounded object-cover" />
            <p className="mt-1 text-xs text-stone-500">{index === 0 ? 'Main photo' : `Photo ${index + 1}`}</p>
            <div className="mt-1 flex gap-1">
              <button type="button" className={`${buttonClass.secondary} !px-2 !py-1 text-xs`} onClick={() => move(index, index - 1)} disabled={index === 0} aria-label="Move earlier">←</button>
              <button type="button" className={`${buttonClass.secondary} !px-2 !py-1 text-xs`} onClick={() => move(index, index + 1)} disabled={index === images.length - 1} aria-label="Move later">→</button>
              <button type="button" className={`${buttonClass.danger} !px-2 !py-1 text-xs`} onClick={() => onChange(images.filter((_, i) => i !== index))}>Remove</button>
            </div>
          </li>
        ))}
      </ul>
      <label className={`${buttonClass.secondary} mt-3 cursor-pointer ${busy ? 'pointer-events-none opacity-50' : ''}`}>
        {busy ? 'Uploading…' : 'Upload photos'}
        <input type="file" accept="image/png,image/jpeg,image/webp" multiple className="sr-only" onChange={(e) => { void upload(e.target.files); e.target.value = '' }} />
      </label>
      <p className="mt-1 text-xs text-stone-400">PNG, JPEG or WebP. Large photos are resized automatically. Up to 10.</p>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    </div>
  )
}
