import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

// scrypt from Node's standard library: memory-hard, no native dependency.
const N = 32768
const R = 8
const P = 1
const KEY_LENGTH = 64
const MAX_MEMORY = 128 * N * R * 2

function derive(password: string, salt: Buffer, n: number, r: number, p: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize('NFKC'), salt, KEY_LENGTH, { N: n, r, p, maxmem: MAX_MEMORY }, (error, key) => (error ? reject(error) : resolve(key)))
  })
}

export const MIN_PASSWORD_LENGTH = 12

/** Returns an error message, or null when the password is acceptable. */
export function checkPasswordStrength(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`
  if (password.length > 200) return 'Use 200 characters or fewer.'
  if (/^(.)\1+$/.test(password)) return 'That password is too repetitive.'
  return null
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const hash = await derive(password, salt, N, R, P)
  return ['scrypt', N, R, P, salt.toString('base64'), hash.toString('base64')].join('$')
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, n, r, p, salt, hash] = stored.split('$')
  if (scheme !== 'scrypt' || !salt || !hash) return false
  const expected = Buffer.from(hash, 'base64')
  const actual = await derive(password, Buffer.from(salt, 'base64'), Number(n), Number(r), Number(p))
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

let dummyHash: Promise<string> | null = null

/** Spends the same time as a real check, so unknown emails cannot be told apart by response time. */
export async function burnPasswordCheck(password: string) {
  dummyHash ??= hashPassword('not-a-real-account-password')
  await verifyPassword(password, await dummyHash)
}
