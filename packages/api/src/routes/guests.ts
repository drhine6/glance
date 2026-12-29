import { and, eq, inArray, or, desc } from 'drizzle-orm'
import { Hono } from 'hono'
import { guestAccess, users, spaces, sites, siteUserShares } from '../db/schema'
import { isGuest } from '../lib/guests'
import { requireAuth, requireSuperAdmin, requireControlGrant } from '../middleware/auth'
import type { AppEnv } from '../types'

export const guests = new Hono<AppEnv>()
guests.use('*', requireAuth, requireSuperAdmin, requireControlGrant)
guests.get('/', async (c) => {
  const db = c.get('db')
  const projects = await db
    .select({ id: spaces.id, name: spaces.name, slug: spaces.slug })
    .from(spaces)
    .where(eq(spaces.type, 'group'))
    .orderBy(spaces.name)
  const entries = await db
    .select({
      userId: users.id,
      email: users.email,
      accepted: users.googleId,
      spaceIds: guestAccess.spaceIds,
      publish: guestAccess.publish,
      expiresAt: guestAccess.expiresAt,
      revokedAt: guestAccess.revokedAt,
    })
    .from(guestAccess)
    .innerJoin(users, eq(users.id, guestAccess.userId))
    .orderBy(users.email)
  return c.json({ projects, entries: entries.map((g) => ({ ...g, accepted: Boolean(g.accepted) })) })
})
guests.post('/', async (c) => {
  const body = await c.req.json().catch(() => null)
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
  if (
    !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ||
    email.length > 254 ||
    email.endsWith(`@${c.env.ALLOWED_HD.toLowerCase()}`) ||
    c.env.ALLOWED_HD === '*'
  )
    return c.json({ error: 'Enter an external Google email address' }, 400)
  if (
    !Array.isArray(body.spaceIds) ||
    body.spaceIds.length > 100 ||
    !body.spaceIds.every((s: unknown) => typeof s === 'string')
  )
    return c.json({ error: 'Invalid projects' }, 400)
  const spaceIds = [...new Set<string>(body.spaceIds)]
  const db = c.get('db')
  if (spaceIds.length) {
    const valid = await db
      .select({ id: spaces.id })
      .from(spaces)
      .where(and(eq(spaces.type, 'group'), inArray(spaces.id, spaceIds)))
    if (valid.length !== spaceIds.length) return c.json({ error: 'Select group spaces only' }, 400)
  }
  const expiresAt = body.expiresAt ?? null
  if (expiresAt !== null && (typeof expiresAt !== 'string' || !(Date.parse(expiresAt) > Date.now())))
    return c.json({ error: 'Choose a future expiration' }, 400)
  const [existing] = await db.select().from(users).where(eq(users.email, email))
  if (existing && !isGuest(existing.id)) return c.json({ error: 'Already an employee' }, 409)
  if (existing && existing.id !== body.userId)
    return c.json({ error: 'Guest already exists. Edit the existing invitation.' }, 409)
  if (!existing && body.userId) return c.json({ error: 'Guest not found' }, 404)
  const userId = existing?.id ?? `guest-${crypto.randomUUID()}`
  const values = {
    spaceIds,
    publish: spaceIds.length > 0 && body.publish === true,
    expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
    revokedAt: null,
    revision: crypto.randomUUID(),
  }
  if (existing) await db.update(guestAccess).set(values).where(eq(guestAccess.userId, userId))
  else
    await db.batch([
      db.insert(users).values({ id: userId, email, role: 'member' }),
      db.insert(guestAccess).values({ userId, ...values }),
    ])
  return c.json({ userId })
})
guests.delete('/:id', async (c) => {
  const id = c.req.param('id')
  if (!isGuest(id)) return c.notFound()
  const db = c.get('db')
  await db.batch([
    db
      .update(guestAccess)
      .set({ revokedAt: new Date().toISOString(), revision: crypto.randomUUID(), spaceIds: [], publish: false })
      .where(eq(guestAccess.userId, id)),
    db.delete(siteUserShares).where(eq(siteUserShares.userId, id)),
  ])
  return c.json({ ok: true })
})

export const guestHome = new Hono<AppEnv>()
guestHome.get('/', requireAuth, async (c) => {
  const grant = c.get('guest')
  if (!grant) return c.json({ error: 'Guest access required' }, 403)
  const db = c.get('db')
  const projects = grant.spaceIds.length
    ? await db
        .select({ id: spaces.id, name: spaces.name, slug: spaces.slug })
        .from(spaces)
        .where(and(eq(spaces.type, 'group'), inArray(spaces.id, grant.spaceIds)))
    : []
  const ids = projects.map((p) => p.id)
  const shared = db
    .select({ id: siteUserShares.siteId })
    .from(siteUserShares)
    .where(eq(siteUserShares.userId, grant.userId))
  const pages = await db
    .select({ title: sites.title, space: spaces.slug, slug: sites.slug, expiresAt: sites.expiresAt })
    .from(sites)
    .innerJoin(spaces, eq(spaces.id, sites.spaceId))
    .where(
      and(
        eq(sites.status, 'active'),
        or(inArray(sites.id, shared), and(inArray(sites.spaceId, ids), inArray(sites.visibility, ['members', 'team']))),
      ),
    )
    .orderBy(desc(sites.updatedAt))
  return c.json({
    email: c.get('user').email,
    projects,
    publish: grant.publish,
    expiresAt: grant.expiresAt,
    pages: pages.filter((p) => !p.expiresAt || Date.parse(p.expiresAt) > Date.now()),
  })
})
