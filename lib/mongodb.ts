import 'server-only'
import { MongoClient, type Db } from 'mongodb'
import { ensureIndexes } from '@/lib/db/indexes'

// One pooled client per server process. The connection is created lazily so that
// importing this module (for example during `next build`) never needs a database.
const globalForMongo = globalThis as typeof globalThis & { yarnLoveMongo?: Promise<MongoClient> }

export function getMongoClient(): Promise<MongoClient> {
  const uri = process.env.MONGODB_URI
  if (!uri) throw new Error('MONGODB_URI is not configured')
  if (!globalForMongo.yarnLoveMongo) {
    globalForMongo.yarnLoveMongo = new MongoClient(uri, { maxPoolSize: 10, serverSelectionTimeoutMS: 8000 })
      .connect()
      .catch((error) => {
        globalForMongo.yarnLoveMongo = undefined
        throw error
      })
  }
  return globalForMongo.yarnLoveMongo
}

/** The application database, with indexes and validators ensured once per process. */
export async function getDb(): Promise<Db> {
  const client = await getMongoClient()
  const db = client.db(process.env.MONGODB_DB || 'yarnandlove')
  await ensureIndexes(db)
  return db
}

/** Kept for backwards compatibility with Phase 1 imports. */
export async function getOrdersCollection() {
  return (await getDb()).collection('orders')
}
