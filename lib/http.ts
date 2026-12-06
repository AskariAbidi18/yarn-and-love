import { NextResponse } from 'next/server'
import { ZodError } from 'zod'

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message)
  }
}

export function json(data: unknown, init?: ResponseInit) {
  return NextResponse.json(data, init)
}

/** First readable validation message, never internals. */
export function describeZodError(error: ZodError): string {
  const issue = error.issues[0]
  if (!issue) return 'Invalid input.'
  const path = issue.path.length ? `${issue.path.join('.')}: ` : ''
  return `${path}${issue.message}`
}

type Handler<C> = (request: Request, context: C) => Promise<Response>

/** Wraps a route handler so errors become clean JSON responses and nothing sensitive leaks. */
export function handle<C = unknown>(fn: Handler<C>): Handler<C> {
  return async (request, context) => {
    try {
      return await fn(request, context)
    } catch (error) {
      if (error instanceof HttpError) {
        return NextResponse.json({ error: error.message, ...(error.code ? { code: error.code } : {}) }, { status: error.status })
      }
      if (error instanceof ZodError) {
        return NextResponse.json({ error: describeZodError(error) }, { status: 400 })
      }
      console.error('[api] Unhandled error:', error instanceof Error ? error.message : 'Unknown error')
      return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 })
    }
  }
}

/** Reads a JSON body with a size cap. */
export async function readJson(request: Request, maxBytes = 100_000): Promise<unknown> {
  const declared = Number(request.headers.get('content-length') ?? 0)
  if (declared > maxBytes) throw new HttpError(413, 'Request body is too large.')
  const text = await request.text()
  if (text.length > maxBytes) throw new HttpError(413, 'Request body is too large.')
  try {
    return JSON.parse(text)
  } catch {
    throw new HttpError(400, 'Request body must be valid JSON.')
  }
}

/** Best-effort client IP. On Vercel `x-forwarded-for` is set by the platform; elsewhere put a trusted proxy in front. */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for')
  return (forwarded?.split(',')[0] ?? request.headers.get('x-real-ip') ?? 'unknown').trim().slice(0, 64) || 'unknown'
}

/** The public origin used for Stripe redirect URLs. SITE_URL wins so a forged Host header cannot redirect customers elsewhere. */
export function siteOrigin(request: Request): string {
  const configured = process.env.SITE_URL?.trim()
  if (configured) return new URL(configured).origin
  return new URL(request.url).origin
}

/** Escapes user input for use inside a RegExp. */
export function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function isObjectIdString(value: string) {
  return /^[a-f0-9]{24}$/i.test(value)
}
