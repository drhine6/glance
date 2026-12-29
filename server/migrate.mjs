import { createClient } from '@libsql/client'
import { readdirSync, readFileSync } from 'node:fs'
const db = createClient({ url: process.env.TURSO_DATABASE_URL, authToken: process.env.TURSO_AUTH_TOKEN })
await db.execute('CREATE TABLE IF NOT EXISTS glance_migrations (name TEXT PRIMARY KEY)')
const done = new Set((await db.execute('SELECT name FROM glance_migrations')).rows.map((r) => r.name))
for (const name of readdirSync('packages/api/drizzle')
  .filter((n) => n.endsWith('.sql'))
  .sort()) {
  if (done.has(name)) continue
  const sql = readFileSync(`packages/api/drizzle/${name}`, 'utf8')
  const statements = sql
    .split('--> statement-breakpoint')
    .map((s) => s.replace(/^\s*--.*$/gm, '').trim())
    .filter(Boolean)
  await db.migrate([...statements, { sql: 'INSERT INTO glance_migrations VALUES (?)', args: [name] }])
  console.log(name)
}
await db.execute('CREATE TABLE IF NOT EXISTS glance_kv (key TEXT PRIMARY KEY,value TEXT NOT NULL,expires INTEGER)')
db.close()
