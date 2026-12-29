import { HTMLRewriter } from '@worker-tools/html-rewriter/base64'
globalThis.HTMLRewriter ??= HTMLRewriter
import { createClient } from '@libsql/client/web'
import { waitUntil, ipAddress } from '@vercel/functions'
import { database, sessions, files } from '../server/storage.mjs'
import { main, content } from '../server/workers.mjs'

let db
export default {
  async fetch(req) {
    const { APP_URL, CONTENT_URL, TURSO_DATABASE_URL, TURSO_AUTH_TOKEN, CRON_SECRET } = process.env
    const { origin, pathname } = new URL(req.url)
    if (!APP_URL || !CONTENT_URL || APP_URL === CONTENT_URL || ![APP_URL, CONTENT_URL].includes(origin))
      return new Response('Unknown origin', { status: 404 })
    db ??= createClient({ url: TURSO_DATABASE_URL, authToken: TURSO_AUTH_TOKEN })
    const env = { ...process.env, GLANCE_DB: database(db), GLANCE_SESSIONS: sessions(db), GLANCE_FILES: files }
    const ctx = { waitUntil }
    const headers = new Headers(req.headers)
    headers.set('CF-Connecting-IP', ipAddress(req) ?? 'unknown')
    if (origin === CONTENT_URL) {
      headers.delete('cookie')
      headers.delete('authorization')
      return content.fetch(new Request(req, { headers }), env, ctx)
    }
    if (pathname === '/api/cron/hourly' || pathname === '/api/cron/daily') {
      if (!CRON_SECRET || headers.get('authorization') !== `Bearer ${CRON_SECRET}`)
        return new Response(null, { status: 401 })
      if (pathname.endsWith('daily')) await db.execute('DELETE FROM glance_kv WHERE expires <= unixepoch()')
      await main.scheduled({ cron: pathname.endsWith('daily') ? '0 3 * * *' : '0 * * * *' }, env, ctx)
      return new Response(null, { status: 204 })
    }
    return main.fetch(new Request(req, { headers }), env, ctx)
  },
}
