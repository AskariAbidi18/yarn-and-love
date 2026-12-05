import 'server-only'
import { MongoClient } from 'mongodb'

const uri = process.env.MONGODB_URI
if (!uri) throw new Error('MONGODB_URI is not configured')

const globalForMongo = globalThis as typeof globalThis & { yarnLoveMongo?: Promise<MongoClient> }
export const mongoClient = globalForMongo.yarnLoveMongo ?? new MongoClient(uri).connect()
if (process.env.NODE_ENV !== 'production') globalForMongo.yarnLoveMongo = mongoClient

export function getOrdersCollection() {
  const database = process.env.MONGODB_DB || 'yarnandlove'
  return mongoClient.then((client) => client.db(database).collection('orders'))
}
