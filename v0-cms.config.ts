import { z } from 'zod'
import { defineCollection, defineConfig, defaultSchema, fields } from 'v0-cms/config'

export default defineConfig({
  collections: {
    products: defineCollection({
      label: 'Shop pieces',
      schema: defaultSchema.extend({
        image: fields.image().optional(),
        imageAlt: z.string().min(1),
        priceInCents: z.number().int().positive(),
        currency: z.enum(['usd']).default('usd'),
        category: z.enum(['Little gifts', 'Wear & carry', 'Home & flowers']),
        featured: z.boolean().default(false),
        // Optional detail fields. Leave any of them out and the product page simply
        // does not show that row, so nothing is ever invented.
        gallery: z.array(z.string()).optional(),
        colors: z.array(z.string().min(1)).optional(),
        options: z.array(z.object({ name: z.string().min(1), values: z.array(z.string().min(1)).min(1) })).optional(),
        availability: z.enum(['made-to-order', 'in-stock', 'sold-out']).optional(),
        productionTime: z.string().optional(),
        materials: z.array(z.string()).optional(),
        dimensions: z.string().optional(),
        care: z.array(z.string()).optional(),
      }),
    }),
  },
})
