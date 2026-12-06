/**
 * Creates (or resets the password of) an admin account. There is no public sign-up:
 * this script, run by someone with access to the database credentials, is the only way in.
 *
 *   ADMIN_EMAIL=you@example.com ADMIN_NAME="Your Name" pnpm admin:create
 *   (you will be asked for the password; it is not echoed and never stored in a file)
 *
 * Non-interactive (CI / provisioning tools): also set ADMIN_PASSWORD.
 * To change the password of an existing admin add --reset (this also signs them out everywhere).
 */
import { createInterface } from 'node:readline'
import { z } from 'zod'
import { checkPasswordStrength, hashPassword } from '@/lib/auth/password'
import { connect } from './_db'

function askHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true })
    const write = (rl as unknown as { _writeToOutput: (text: string) => void })._writeToOutput.bind(rl)
    ;(rl as unknown as { _writeToOutput: (text: string) => void })._writeToOutput = (text) => {
      if (text.includes(question)) write(text)
      else if (text === '\r\n' || text === '\n') write(text)
    }
    rl.question(question, (answer) => {
      rl.close()
      resolve(answer)
    })
  })
}

async function main() {
  const reset = process.argv.includes('--reset')
  const email = z.email().safeParse((process.env.ADMIN_EMAIL ?? '').trim().toLowerCase())
  if (!email.success) {
    console.error('Set ADMIN_EMAIL to a valid email address.')
    process.exit(1)
  }
  const name = (process.env.ADMIN_NAME ?? '').trim() || email.data.split('@')[0]

  let password = process.env.ADMIN_PASSWORD ?? ''
  if (!password) {
    if (!process.stdin.isTTY) {
      console.error('No terminal available: set ADMIN_PASSWORD for non-interactive use.')
      process.exit(1)
    }
    password = await askHidden('New admin password (min 12 characters): ')
    const again = await askHidden('Repeat password: ')
    if (password !== again) {
      console.error('Passwords did not match.')
      process.exit(1)
    }
  }
  const weakness = checkPasswordStrength(password)
  if (weakness) {
    console.error(weakness)
    process.exit(1)
  }

  const { client, db } = await connect()
  try {
    const users = db.collection('admin_users')
    const existing = await users.findOne({ email: email.data })
    const passwordHash = await hashPassword(password)
    const now = new Date()
    if (existing) {
      if (!reset) {
        console.error(`An admin with ${email.data} already exists. Re-run with --reset to change the password.`)
        process.exit(1)
      }
      await users.updateOne({ _id: existing._id }, { $set: { passwordHash, updatedAt: now } })
      const { deletedCount } = await db.collection('admin_sessions').deleteMany({ adminId: existing._id })
      console.log(`Password updated for ${email.data}. Signed out ${deletedCount} existing session(s).`)
    } else {
      await users.insertOne({ email: email.data, name, passwordHash, createdAt: now, updatedAt: now, lastLoginAt: null })
      console.log(`Admin created: ${email.data}. Sign in at /admin.`)
    }
  } finally {
    await client.close()
  }
}

main().catch((error) => {
  console.error('Failed:', error instanceof Error ? error.message : error)
  process.exit(1)
})
