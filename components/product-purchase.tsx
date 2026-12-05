'use client'

import Image from 'next/image'
import { useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import { useCart } from '@/components/cart-provider'
import { MAX_LINE_QUANTITY, optionGroups, validateSelections, type Selections, type StoreProduct } from '@/lib/store'

/** Image gallery: the main image plus optional thumbnails when the CMS provides more than one. */
export function ProductGallery({ product }: { product: Pick<StoreProduct, 'image' | 'imageAlt' | 'gallery' | 'name'> }) {
  const images = [product.image, ...product.gallery]
  const [index, setIndex] = useState(0)
  return (
    <div className="pdp-gallery">
      <div className="pdp-image-frame">
        <Image src={images[index]} alt={index === 0 ? product.imageAlt : `${product.name}, photo ${index + 1}`} width={760} height={900} priority />
      </div>
      {images.length > 1 && (
        <div className="pdp-thumbs" role="group" aria-label="Product photos">
          {images.map((src, i) => (
            <button key={`${src}-${i}`} type="button" className={i === index ? 'pdp-thumb active' : 'pdp-thumb'} onClick={() => setIndex(i)} aria-label={`Show photo ${i + 1}`} aria-pressed={i === index}>
              <Image src={src} alt="" width={96} height={96} />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** Option pickers, quantity and add-to-bag for one product. */
export function ProductPurchase({ product }: { product: StoreProduct }) {
  const cart = useCart()
  const groups = optionGroups(product)
  const [selections, setSelections] = useState<Selections>({})
  const [quantity, setQuantity] = useState(1)
  const [error, setError] = useState('')
  const soldOut = product.availability === 'sold-out'

  function choose(name: string, value: string) {
    setSelections((current) => ({ ...current, [name]: value }))
    setError('')
  }

  function submit() {
    const valid = validateSelections(product, selections)
    if (!valid) {
      const missing = groups.find((group) => !selections[group.name])
      setError(`Please choose a ${(missing?.name ?? 'option').toLowerCase()} first.`)
      return
    }
    cart.add(product, valid, quantity)
  }

  return (
    <div className="pdp-purchase">
      {groups.map((group) => (
        <fieldset className="option-group" key={group.name}>
          <legend>{group.name}{selections[group.name] ? <span>: {selections[group.name]}</span> : null}</legend>
          <div className="option-chips">
            {group.values.map((value) => (
              <button
                type="button"
                key={value}
                className={selections[group.name] === value ? 'option-chip active' : 'option-chip'}
                aria-pressed={selections[group.name] === value}
                onClick={() => choose(group.name, value)}
                disabled={soldOut}
              >
                {value}
              </button>
            ))}
          </div>
        </fieldset>
      ))}

      <div className="pdp-buy-row">
        <div className="quantity-control quantity-control-large" role="group" aria-label="Quantity">
          <button type="button" onClick={() => setQuantity((q) => Math.max(1, q - 1))} disabled={quantity <= 1 || soldOut} aria-label="Decrease quantity"><Minus size={14} /></button>
          <span aria-live="polite">{quantity}</span>
          <button type="button" onClick={() => setQuantity((q) => Math.min(MAX_LINE_QUANTITY, q + 1))} disabled={quantity >= MAX_LINE_QUANTITY || soldOut} aria-label="Increase quantity"><Plus size={14} /></button>
        </div>
        <button type="button" className="button button-primary pdp-add" onClick={submit} disabled={soldOut}>
          {soldOut ? 'Currently unavailable' : 'Add to bag'}
        </button>
      </div>
      {error && <p className="pdp-error" role="alert">{error}</p>}
    </div>
  )
}
