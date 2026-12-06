import 'server-only'
import type { Collection, Db } from 'mongodb'
import { getDb } from '@/lib/mongodb'
import type {
  AdminSessionDoc,
  AdminUserDoc,
  CustomRequestDoc,
  OrderDoc,
  ProductDoc,
  SettingsDoc,
  StripeEventDoc,
} from '@/lib/db/types'

export type Collections = {
  db: Db
  products: Collection<ProductDoc>
  orders: Collection<OrderDoc>
  customRequests: Collection<CustomRequestDoc>
  settings: Collection<SettingsDoc>
  adminUsers: Collection<AdminUserDoc>
  adminSessions: Collection<AdminSessionDoc>
  stripeEvents: Collection<StripeEventDoc>
}

export function collectionsFor(db: Db): Collections {
  return {
    db,
    products: db.collection<ProductDoc>('products'),
    orders: db.collection<OrderDoc>('orders'),
    customRequests: db.collection<CustomRequestDoc>('custom_requests'),
    settings: db.collection<SettingsDoc>('settings'),
    adminUsers: db.collection<AdminUserDoc>('admin_users'),
    adminSessions: db.collection<AdminSessionDoc>('admin_sessions'),
    stripeEvents: db.collection<StripeEventDoc>('stripe_events'),
  }
}

export async function getCollections(): Promise<Collections> {
  return collectionsFor(await getDb())
}
