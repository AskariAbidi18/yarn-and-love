import 'server-only'
import type { Db } from 'mongodb'

// Fixed-window counters in MongoDB (TTL-expired), so limits hold across serverless instances.
type Bucket = { _id: string; count: number; expireAt: Date }

function bucketId(key: string, windowMs: number, now = Date.now()) {
  return { id: `${key}:${Math.floor(now / windowMs)}`, expireAt: new Date((Math.floor(now / windowMs) + 2) * windowMs) }
}

/** Current count in this window, without incrementing. */
export async function rateLimitPeek(db: Db, key: string, windowMs: number): Promise<number> {
  const { id } = bucketId(key, windowMs)
  return (await db.collection<Bucket>('rate_limits').findOne({ _id: id }))?.count ?? 0
}

/** Increments and returns the new count. */
export async function rateLimitHit(db: Db, key: string, windowMs: number): Promise<number> {
  const { id, expireAt } = bucketId(key, windowMs)
  const doc = await db
    .collection<Bucket>('rate_limits')
    .findOneAndUpdate({ _id: id }, { $inc: { count: 1 }, $setOnInsert: { expireAt } }, { upsert: true, returnDocument: 'after' })
  return doc?.count ?? 1
}
