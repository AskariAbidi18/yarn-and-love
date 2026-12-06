'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { adminApi } from '@/lib/admin/api-client'
import { ImageManager } from '@/components/admin/image-manager'
import { Card, buttonClass, inputClass, labelClass } from '@/components/admin/ui'
import type { ProductView } from '@/lib/products'

type Props = { product?: ProductView; categories: string[]; currency: string }

const lines = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean)
const commas = (text: string) => text.split(',').map((l) => l.trim()).filter(Boolean)

export function ProductForm({ product, categories, currency }: Props) {
  const router = useRouter()
  const editing = !!product
  const [images, setImages] = useState<string[]>(product?.images ?? [])
  const [options, setOptions] = useState<{ name: string; values: string }[]>(product?.options.map((o) => ({ name: o.name, values: o.values.join(', ') })) ?? [])
  const [availability, setAvailability] = useState(product?.availability ?? 'made-to-order')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const f = new FormData(event.currentTarget)
    const get = (key: string) => String(f.get(key) ?? '')
    const price = Math.round(Number(get('price').replace(',', '.')) * 100)
    const inventory = get('inventory').trim()
    const body = {
      name: get('name'),
      ...(editing ? {} : get('slug').trim() ? { slug: get('slug') } : {}),
      description: get('description'),
      details: get('details'),
      images,
      imageAlt: get('imageAlt'),
      priceInCents: Number.isFinite(price) ? price : 0,
      category: get('category'),
      featured: f.get('featured') === 'on',
      status: get('status'),
      colors: commas(get('colors')),
      options: options.filter((o) => o.name.trim() || o.values.trim()).map((o) => ({ name: o.name, values: commas(o.values) })),
      availability,
      inventory: availability === 'in-stock' && inventory !== '' ? Number(inventory) : null,
      productionTime: get('productionTime'),
      materials: lines(get('materials')),
      dimensions: get('dimensions'),
      care: lines(get('care')),
      ...(get('sortOrder') !== '' ? { sortOrder: Number(get('sortOrder')) } : {}),
    }
    setBusy(true)
    setError('')
    setSaved(false)
    try {
      if (editing) {
        await adminApi(`/api/admin/products/${product.slug}`, { method: 'PUT', body })
        setSaved(true)
        router.refresh()
      } else {
        const result = await adminApi<{ product: ProductView }>('/api/admin/products', { method: 'POST', body })
        router.push(`/admin/products/${result.product.slug}`)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.')
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!product || !window.confirm(`Delete "${product.name}" permanently? Past orders keep their own copy of the details.`)) return
    setBusy(true)
    try {
      await adminApi(`/api/admin/products/${product.slug}`, { method: 'DELETE' })
      router.push('/admin/products')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete.')
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <Card title="Basics">
        <div className="grid gap-4 md:grid-cols-2">
          <div><label className={labelClass} htmlFor="name">Name</label><input id="name" name="name" required maxLength={120} defaultValue={product?.name} className={inputClass} /></div>
          <div><label className={labelClass} htmlFor="slug">Web address {editing ? '(fixed)' : '(optional)'}</label>
            <input id="slug" name="slug" disabled={editing} defaultValue={product?.slug} placeholder={editing ? '' : 'made from the name if left empty'} className={inputClass} /></div>
          <div><label className={labelClass} htmlFor="category">Category</label>
            <select id="category" name="category" defaultValue={product?.category ?? categories[0]} className={inputClass}>{categories.map((c) => <option key={c}>{c}</option>)}{product && !categories.includes(product.category) && <option>{product.category}</option>}</select></div>
          <div><label className={labelClass} htmlFor="price">Price ({currency.toUpperCase()})</label><input id="price" name="price" inputMode="decimal" required defaultValue={product ? (product.priceInCents / 100).toFixed(2) : ''} className={inputClass} /></div>
          <div className="md:col-span-2"><label className={labelClass} htmlFor="description">Short description (shown on cards)</label><input id="description" name="description" maxLength={300} defaultValue={product?.description} className={inputClass} /></div>
          <div className="md:col-span-2"><label className={labelClass} htmlFor="details">Full description</label><textarea id="details" name="details" rows={5} maxLength={4000} defaultValue={product?.details} className={inputClass} /></div>
        </div>
      </Card>

      <Card title="Photos">
        <ImageManager images={images} onChange={setImages} />
        <div className="mt-4"><label className={labelClass} htmlFor="imageAlt">Main photo description (for screen readers)</label><input id="imageAlt" name="imageAlt" maxLength={200} defaultValue={product?.imageAlt} className={inputClass} /></div>
      </Card>

      <Card title="Variants">
        <div className="space-y-4">
          <div><label className={labelClass} htmlFor="colors">Colours (comma separated; customers must pick one)</label><input id="colors" name="colors" defaultValue={product?.colors.join(', ')} placeholder="Blush, Lilac" className={inputClass} /></div>
          {options.map((option, index) => (
            <div key={index} className="grid gap-2 md:grid-cols-[1fr_2fr_auto]">
              <input aria-label="Option name" placeholder="Option name, e.g. Size" value={option.name} onChange={(e) => setOptions(options.map((o, i) => (i === index ? { ...o, name: e.target.value } : o)))} className={inputClass} />
              <input aria-label="Option values" placeholder="Values, comma separated: Small, Large" value={option.values} onChange={(e) => setOptions(options.map((o, i) => (i === index ? { ...o, values: e.target.value } : o)))} className={inputClass} />
              <button type="button" className={buttonClass.danger} onClick={() => setOptions(options.filter((_, i) => i !== index))}>Remove</button>
            </div>
          ))}
          {options.length < 5 && <button type="button" className={buttonClass.secondary} onClick={() => setOptions([...options, { name: '', values: '' }])}>Add an option group</button>}
          <p className="text-xs text-stone-400">Choices do not change the price. Each order records exactly what was chosen.</p>
        </div>
      </Card>

      <Card title="Availability & production">
        <div className="grid gap-4 md:grid-cols-2">
          <div><label className={labelClass} htmlFor="availability">Availability</label>
            <select id="availability" value={availability} onChange={(e) => setAvailability(e.target.value as typeof availability)} className={inputClass}>
              <option value="made-to-order">Made to order</option><option value="in-stock">In stock</option><option value="sold-out">Sold out / unavailable</option></select></div>
          <div><label className={labelClass} htmlFor="inventory">Units in stock {availability !== 'in-stock' && '(only for in-stock pieces)'}</label>
            <input id="inventory" name="inventory" type="number" min={0} disabled={availability !== 'in-stock'} defaultValue={product?.inventory ?? ''} placeholder="Leave empty to not track" className={inputClass} /></div>
          <div><label className={labelClass} htmlFor="productionTime">Production estimate (overrides the store-wide one)</label><input id="productionTime" name="productionTime" maxLength={160} defaultValue={product?.productionTime} className={inputClass} /></div>
          <div><label className={labelClass} htmlFor="sortOrder">Shelf position (lower comes first)</label><input id="sortOrder" name="sortOrder" type="number" min={0} defaultValue={product?.sortOrder} className={inputClass} /></div>
          <div><label className={labelClass} htmlFor="materials">Materials (one per line)</label><textarea id="materials" name="materials" rows={3} defaultValue={product?.materials.join('\n')} className={inputClass} /></div>
          <div><label className={labelClass} htmlFor="care">Care (one per line)</label><textarea id="care" name="care" rows={3} defaultValue={product?.care.join('\n')} className={inputClass} /></div>
          <div className="md:col-span-2"><label className={labelClass} htmlFor="dimensions">Dimensions</label><input id="dimensions" name="dimensions" maxLength={160} defaultValue={product?.dimensions} className={inputClass} /></div>
        </div>
      </Card>

      <Card title="Visibility">
        <div className="flex flex-wrap items-center gap-6">
          <div><label className={labelClass} htmlFor="status">Status</label>
            <select id="status" name="status" defaultValue={product?.status ?? 'draft'} className={inputClass}><option value="published">Published (visible on the shop)</option><option value="draft">Draft (hidden)</option></select></div>
          <label className="mt-5 flex items-center gap-2 text-sm"><input type="checkbox" name="featured" defaultChecked={product?.featured} /> Feature as “a little favourite”</label>
        </div>
      </Card>

      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {saved && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Saved. The shop is already showing your changes.</p>}
      <div className="flex flex-wrap gap-3">
        <button type="submit" className={buttonClass.primary} disabled={busy}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Create piece'}</button>
        {editing && <button type="button" className={buttonClass.danger} disabled={busy} onClick={remove}>Delete piece</button>}
      </div>
    </form>
  )
}
