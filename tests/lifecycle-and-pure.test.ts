import { describe, expect, it } from 'vitest'
import type { FulfillmentStatus, PaymentStatus } from '@/lib/db/types'
import { allowedNextStatuses, canTransition } from '@/lib/orders/lifecycle'
import { moneyCell, safeCell, toCsv } from '@/lib/orders/csv'
import { computeShipping } from '@/lib/orders/pricing'
import { buildOrderQuery, parseOrderFilters } from '@/lib/orders/service'
import { checkPasswordStrength, hashPassword, verifyPassword } from '@/lib/auth/password'
import { sniffImage } from '@/lib/media'
import { slugify } from '@/lib/products'
import { getContactLink } from '@/lib/site-config'

const o = (fulfillmentStatus: FulfillmentStatus, paymentStatus: PaymentStatus) => ({ fulfillmentStatus, paymentStatus })

describe('order lifecycle', () => {
  it('walks the happy path one step at a time', () => {
    expect(canTransition(o('confirmed', 'paid'), 'making', 'admin')).toBe(true)
    expect(canTransition(o('making', 'paid'), 'ready_to_ship', 'admin')).toBe(true)
    expect(canTransition(o('ready_to_ship', 'paid'), 'shipped', 'admin')).toBe(true)
    expect(canTransition(o('shipped', 'paid'), 'delivered', 'admin')).toBe(true)
  })
  it('blocks skipping steps and moving backwards from shipped', () => {
    expect(canTransition(o('confirmed', 'paid'), 'shipped', 'admin')).toBe(false)
    expect(canTransition(o('confirmed', 'paid'), 'delivered', 'admin')).toBe(false)
    expect(canTransition(o('shipped', 'paid'), 'making', 'admin')).toBe(false)
    expect(canTransition(o('shipped', 'paid'), 'cancelled', 'admin')).toBe(false)
  })
  it('lets an admin correct ready_to_ship back to making', () => {
    expect(canTransition(o('ready_to_ship', 'paid'), 'making', 'admin')).toBe(true)
  })
  it('treats cancelled, delivered and refunded as final for admins', () => {
    for (const s of ['cancelled', 'delivered', 'refunded'] as FulfillmentStatus[]) expect(allowedNextStatuses(o(s, 'paid'), 'admin')).toEqual([])
  })
  it('never lets an admin confirm an unpaid order, but lets them cancel it', () => {
    expect(canTransition(o('pending_payment', 'unpaid'), 'confirmed', 'admin')).toBe(false)
    expect(canTransition(o('pending_payment', 'unpaid'), 'making', 'admin')).toBe(false)
    expect(canTransition(o('pending_payment', 'unpaid'), 'cancelled', 'admin')).toBe(true)
  })
  it('lets an admin confirm an order whose payment is already recorded as paid (review case)', () => {
    expect(canTransition(o('pending_payment', 'paid'), 'confirmed', 'admin')).toBe(true)
  })
  it('reserves "refunded" for the Stripe-driven system actor', () => {
    expect(canTransition(o('confirmed', 'paid'), 'refunded', 'admin')).toBe(false)
    expect(canTransition(o('shipped', 'paid'), 'refunded', 'system')).toBe(true)
    expect(canTransition(o('cancelled', 'paid'), 'refunded', 'system')).toBe(true)
    expect(canTransition(o('pending_payment', 'unpaid'), 'confirmed', 'system')).toBe(true)
  })
})

describe('csv', () => {
  it('neutralises spreadsheet formulas', () => {
    expect(safeCell('=HYPERLINK("http://evil")')).toBe(`"'=HYPERLINK(""http://evil"")"`)
    expect(safeCell('+1 555')).toBe("'+1 555")
    expect(safeCell('-2+3')).toBe("'-2+3")
    expect(safeCell('@SUM(A1)')).toBe("'@SUM(A1)")
    expect(safeCell('\tcmd')).toBe("'\tcmd")
  })
  it('quotes commas, quotes and newlines', () => {
    expect(safeCell('a,b')).toBe('"a,b"')
    expect(safeCell('say "hi"')).toBe('"say ""hi"""')
    expect(safeCell('two\nlines')).toBe('"two\nlines"')
    expect(safeCell(null)).toBe('')
  })
  it('builds a BOM-prefixed CRLF document and formats cents', () => {
    const csv = toCsv(['a', 'b'], [[1, 'x']])
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv).toContain('a,b\r\n1,x\r\n')
    expect(moneyCell(1234)).toBe('12.34')
    expect(moneyCell(5)).toBe('0.05')
  })
})

describe('shipping', () => {
  const base = { mode: 'flat' as const, flatRateCents: 500, freeOverCents: null }
  it('charges only in flat mode, with an optional free threshold', () => {
    expect(computeShipping(base, 1000)).toBe(500)
    expect(computeShipping({ ...base, freeOverCents: 5000 }, 4999)).toBe(500)
    expect(computeShipping({ ...base, freeOverCents: 5000 }, 5000)).toBe(0)
    expect(computeShipping({ ...base, mode: 'arrange' as const }, 1000)).toBe(0)
    expect(computeShipping({ ...base, mode: 'free' as const }, 1000)).toBe(0)
  })
})

describe('order search filters', () => {
  it('drops invalid values instead of trusting them', () => {
    const f = parseOrderFilters({ status: 'hacked', payment: 'paid', from: 'yesterday', q: ' bob ', page: '0', sort: 'newest' })
    expect(f).toEqual({ payment: 'paid', q: 'bob', sort: 'newest' })
  })
  it('escapes search text so it cannot become a regex', () => {
    const query = JSON.stringify(buildOrderQuery({ q: '.*(' }), (_k, v) => (v instanceof RegExp ? v.source : v))
    expect(query).toContain('\\\\.\\\\*\\\\(')
  })
  it('shows only paid orders by default, and everything for unpaid views', () => {
    expect(JSON.stringify(buildOrderQuery({}))).toContain('paidAt')
    expect(JSON.stringify(buildOrderQuery({ status: 'pending_payment' }))).not.toContain('paidAt')
    expect(JSON.stringify(buildOrderQuery({ scope: 'all' }))).not.toContain('paidAt')
  })
})

describe('passwords', () => {
  it('hashes with a random salt and verifies', async () => {
    const a = await hashPassword('correct horse battery')
    const b = await hashPassword('correct horse battery')
    expect(a).not.toBe(b)
    expect(a.startsWith('scrypt$')).toBe(true)
    expect(await verifyPassword('correct horse battery', a)).toBe(true)
    expect(await verifyPassword('wrong horse battery', a)).toBe(false)
    expect(await verifyPassword('x', 'garbage')).toBe(false)
  })
  it('enforces a minimum length', () => {
    expect(checkPasswordStrength('short')).toMatch(/12/)
    expect(checkPasswordStrength('aaaaaaaaaaaaaaaa')).toMatch(/repetitive/)
    expect(checkPasswordStrength('correct horse battery')).toBeNull()
  })
})

describe('upload sniffing', () => {
  it('trusts bytes, not names, and rejects SVG and scripts', () => {
    expect(sniffImage(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(8)]))?.type).toBe('image/png')
    expect(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))?.type).toBe('image/jpeg')
    expect(sniffImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))).toBeNull()
    expect(sniffImage(Buffer.from('<?php echo 1; ?>'))).toBeNull()
  })
})

describe('misc helpers', () => {
  it('slugifies names', () => {
    expect(slugify('Daisy Granny Square Bag!')).toBe('daisy-granny-square-bag')
    expect(slugify('Café & Crème')).toBe('cafe-and-creme')
    expect(slugify('***')).toBe('')
  })
  it('builds contact links only from configured details', () => {
    expect(getContactLink({ whatsappNumber: '', contactEmail: '' })).toBeNull()
    expect(getContactLink({ whatsappNumber: '15551234567', contactEmail: 'a@b.c' })?.href).toBe('https://wa.me/15551234567')
    expect(getContactLink({ whatsappNumber: '', contactEmail: 'a@b.c' }, 'Hi there')?.href).toBe('mailto:a@b.c?subject=Hi%20there')
  })
})
