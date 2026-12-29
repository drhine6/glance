import { and, eq, isNull, or } from 'drizzle-orm'
import type { DrizzleD1Database } from 'drizzle-orm/d1'
import { guestAccess, users } from '../db/schema'
import type { Bindings, SessionUser } from '../types'

// Employee IDs are UUIDs. A guest identity always stays in its own namespace,
// even if its grant expires, is removed, or hasn't loaded yet.
export const isGuest = (id: string) => id.startsWith('guest-')
export type GuestAccess = typeof guestAccess.$inferSelect

export async function activeGuest(db: DrizzleD1Database, id: string) {
  const [grant] = await db.select().from(guestAccess).where(eq(guestAccess.userId, id))
  return grant && !grant.revokedAt && (!grant.expiresAt || Date.parse(grant.expiresAt) > Date.now()) ? grant : null
}

export async function guestSignIn(
  db: DrizzleD1Database,
  env: Bindings,
  claims: { email: string; email_verified: boolean; sub: string; hd?: string; name?: string },
): Promise<SessionUser | null> {
  const email = claims.email?.toLowerCase()
  if (!email || claims.email_verified !== true || !claims.sub || env.ALLOWED_HD === '*') return null
  const domain = email.split('@')[1]
  // Only Google-hosted mailboxes prove current control of the invited address.
  if (
    !domain ||
    domain === env.ALLOWED_HD.toLowerCase() ||
    (domain !== 'gmail.com' && domain !== 'googlemail.com' && claims.hd?.toLowerCase() !== domain)
  )
    return null
  const [row] = await db.select().from(users).where(eq(users.email, email))
  if (!row || !isGuest(row.id) || row.role !== 'member' || (row.googleId && row.googleId !== claims.sub)) return null
  const grant = await activeGuest(db, row.id)
  if (!grant) return null
  const [subject] = await db.select({ id: users.id }).from(users).where(eq(users.googleId, claims.sub))
  if (subject && subject.id !== row.id) return null
  const [updated] = await db
    .update(users)
    .set({ googleId: claims.sub, name: claims.name ?? null })
    .where(and(eq(users.id, row.id), or(isNull(users.googleId), eq(users.googleId, claims.sub))))
    .returning({ id: users.id })
  if (!updated) return null
  return { id: row.id, email, name: claims.name ?? null, role: 'member', guestRevision: grant.revision }
}

// Default deny. Content and comments additionally check the specific site.
export function guestRoute(method: string, path: string, publish: boolean) {
  if (method === 'GET' && ['/api/auth/me', '/api/guest'].includes(path)) return true
  if (method === 'POST' && publish && /^\/api\/upload\/[a-z0-9-]+\/[a-z0-9-]+$/.test(path)) return true
  const route = path.match(/^\/api\/sites\/[a-z0-9-]+\/[a-z0-9-]+\/comments(.*)$/)
  if (!route) return false
  const rest = route[1] ?? ''
  if (method === 'GET') return !rest || /^\/audio\/[\w-]+$/.test(rest)
  if (method === 'POST') return !rest || /^\/[\w-]+\/replies$/.test(rest)
  if (method === 'PATCH' || method === 'DELETE') return /^\/[\w-]+\/messages\/[\w-]+$/.test(rest)
  return false
}
