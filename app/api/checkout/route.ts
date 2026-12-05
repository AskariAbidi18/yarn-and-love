import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getCatalog } from '@/lib/catalog'
import { getOrdersCollection } from '@/lib/mongodb'
import { stripe } from '@/lib/stripe'
import { lineKey, selectionLabel, validateSelections, type Selections } from '@/lib/store'

export const runtime = 'nodejs'

const checkoutSchema = z.object({
  items: z.array(z.object({
    productId: z.string().min(1).max(120),
    quantity: z.number().int().min(1).max(10),
    selections: z.record(z.string().max(60), z.string().max(80)).optional().default({}),
  })).min(1).max(20),
})

export async function POST(request: Request) {
  try {
    const input = checkoutSchema.safeParse(await request.json())
    if (!input.success) return NextResponse.json({ error: 'Please check the items in your bag and try again.' }, { status: 400 })

    const catalog = await getCatalog()
    // One line per piece + chosen options; the same line added twice is merged.
    const lines = new Map<string, { productId: string; selections: Selections; quantity: number }>()
    for (const item of input.data.items) {
      const product = catalog.find((entry) => entry.id === item.productId)
      if (!product || product.availability === 'sold-out' || !Number.isSafeInteger(product.priceInCents) || product.priceInCents <= 0) {
        return NextResponse.json({ error: 'One of those pieces is no longer available. Please refresh the shop.' }, { status: 400 })
      }
      const selections = validateSelections(product, item.selections)
      if (!selections) {
        return NextResponse.json({ error: 'Please check the options chosen for the pieces in your bag.' }, { status: 400 })
      }
      const key = lineKey(product.id, selections)
      const existing = lines.get(key)
      lines.set(key, { productId: product.id, selections, quantity: (existing?.quantity ?? 0) + item.quantity })
    }
    if ([...lines.values()].some((line) => line.quantity > 10)) {
      return NextResponse.json({ error: 'Please keep each little treasure to 10 or fewer.' }, { status: 400 })
    }

    // Names, prices and currency always come from the catalog, never from the browser.
    const products = [...lines.values()].map((line) => {
      const product = catalog.find((entry) => entry.id === line.productId)!
      return {
        productId: product.id,
        name: product.name,
        description: product.description || product.name,
        selections: line.selections,
        unitAmount: product.priceInCents,
        currency: product.currency,
        quantity: line.quantity,
      }
    })

    const orderCollection = await getOrdersCollection()
    const { ObjectId } = await import('mongodb')
    const orderId = new ObjectId()
    const orderItems = products
    const amountTotal = orderItems.reduce((sum, item) => sum + item.unitAmount * item.quantity, 0)
    const currency = orderItems[0].currency
    if (orderItems.some((item) => item.currency !== currency)) {
      return NextResponse.json({ error: 'Your bag contains different currencies. Please check out one currency at a time.' }, { status: 400 })
    }

    await orderCollection.insertOne({
      _id: orderId,
      items: orderItems,
      currency,
      amountTotal,
      status: 'pending',
      createdAt: new Date(),
      updatedAt: new Date(),
    })

    try {
      const origin = new URL(request.url).origin
      const session = await stripe.checkout.sessions.create({
        ui_mode: 'hosted_page',
        mode: 'payment',
        line_items: orderItems.map((item) => ({
          price_data: {
            currency: item.currency,
            product_data: {
              name: item.name,
              description: Object.keys(item.selections).length ? `${selectionLabel(item.selections)} · ${item.description}` : item.description,
            },
            unit_amount: item.unitAmount,
          },
          quantity: item.quantity,
        })),
        phone_number_collection: { enabled: true },
        success_url: `${origin}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${origin}/?checkout=cancelled#shop`,
        metadata: { orderId: orderId.toHexString() },
      })
      await orderCollection.updateOne({ _id: orderId }, { $set: { checkoutSessionId: session.id, updatedAt: new Date() } })
      if (!session.url) throw new Error('Stripe did not return a hosted checkout URL')
      return NextResponse.json({ url: session.url })
    } catch (error) {
      await orderCollection.updateOne({ _id: orderId }, { $set: { status: 'checkout_failed', updatedAt: new Date() } })
      throw error
    }
  } catch (error) {
    console.error('[v0] Checkout setup failed:', error instanceof Error ? error.message : 'Unknown error')
    return NextResponse.json({ error: 'Checkout is having a little trouble. Please try again in a moment.' }, { status: 503 })
  }
}
