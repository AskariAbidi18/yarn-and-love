# Phase 1 notes

## Product detail fields (CMS)
Each file in `.v0-cms/products/` may now include these optional front-matter fields. Anything you omit is simply not shown on the product page.

```yaml
gallery: [/images/extra-1.png]
colors: [Blush, Lilac]            # customer must pick one
options:                          # each group is required, e.g. size
  - name: Size
    values: [Small, Large]
availability: made-to-order       # or in-stock | sold-out (default: made-to-order)
productionTime: "..."
materials: ["..."]
dimensions: "..."
care: ["..."]
```
Selected colour/options are validated again on the server in `/api/checkout`, shown in Stripe line items, and stored on the order item as `selections`. Prices never change with options.

## Cart
`components/cart-provider.tsx`. localStorage key `yarnlove.cart.v1` holds only `{productId, quantity, selections}`; names/prices come from the catalog. The bag is cleared after a confirmed payment.

## Yarn animation
`components/yarn-trail.tsx` + `lib/yarn-path.ts`. Pure SVG, no dependencies. Measures the existing sections, so it adapts to layout changes without markup changes.
