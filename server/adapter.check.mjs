import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createClient } from '@libsql/client'
import { database, sessions } from './storage.mjs'
import { main } from './workers.mjs'

test('migrate twice, bootstrap once, then use the signed session', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'glance-'))
  const url = `file:${join(dir, 'test.db')}`
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (let i = 0; i < 2; i++)
    execFileSync(process.execPath, ['server/migrate.mjs'], {
      env: { ...process.env, TURSO_DATABASE_URL: url, TURSO_AUTH_TOKEN: '' },
    })
  const db = createClient({ url })
  t.after(() => db.close())
  const env = {
    APP_URL: 'https://app.example',
    CONTENT_URL: 'https://content.example',
    SUPERADMIN_EMAIL: 'admin@example.com',
    SESSION_SECRET: crypto.randomUUID(),
    BOOTSTRAP_TOKEN: crypto.randomUUID(),
    GLANCE_DB: database(db),
    GLANCE_SESSIONS: sessions(db),
  }
  const call = (path, init) => main.fetch(new Request(`${env.APP_URL}/api/${path}`, init), env)
  const bootstrap = () =>
    call('auth/bootstrap', {
      method: 'POST',
      headers: { origin: env.APP_URL },
      body: JSON.stringify({ token: env.BOOTSTRAP_TOKEN }),
    })
  const first = await bootstrap()
  assert.equal(first.status, 200)
  const cookie = first.headers.get('set-cookie').split(';')[0]
  assert.equal((await bootstrap()).status, 410)
  assert.equal((await call('auth/me')).status, 401)
  const me = await call('auth/me', { headers: { cookie } })
  assert.equal(me.status, 200)
  assert.match(await me.text(), /admin@example.com/)
  const spaces = await call('spaces/mine', { headers: { cookie } })
  assert.equal((await spaces.json()).length, 1)
})
