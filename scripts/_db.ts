import { MongoClient, type Db } from 'mongodb'
import { ensureIndexes } from '@/lib/db/indexes'

/** Connects using MONGODB_URI / MONGODB_DB and makes sure indexes and validators exist. */
export async function connect(): Promise<{ client: MongoClient; db: Db }> {
  const uri = process.env.MONGODB_URI
  if (!uri) {
    console.error('MONGODB_URI is not set. Put it in .env.local or export it before running this script.')
    process.exit(1)
  }
  const client = await new MongoClient(uri, { serverSelectionTimeoutMS: 8000 }).connect()
  const db = client.db(process.env.MONGODB_DB || 'yarnandlove')
  await ensureIndexes(db)
  return { client, db }
}
