import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createClient } from '@libsql/client'
import { HTMLRewriter } from '@worker-tools/html-rewriter/base64'
import { database, sessions } from './storage.mjs'
import { main, content } from './workers.mjs'

test('Google guests are limited to active grants, including previously issued links', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'glance-guests-'))
  const url = `file:${join(dir, 'test.db')}`
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  execFileSync(process.execPath, ['server/migrate.mjs'], {
    env: { ...process.env, TURSO_DATABASE_URL: url, TURSO_AUTH_TOKEN: '' },
  })
  const db = createClient({ url })
  t.after(() => db.close())
  const objects = new Map()
  const env = {
    APP_URL: 'https://app.example',
    CONTENT_URL: 'https://content.example',
    ALLOWED_HD: 'example.com',
    SUPERADMIN_EMAIL: 'admin@example.com',
    SESSION_SECRET: crypto.randomUUID(),
    BOOTSTRAP_TOKEN: crypto.randomUUID(),
    CONTENT_TOKEN_SECRET: crypto.randomUUID(),
    GOOGLE_CLIENT_ID: 'test',
    GOOGLE_CLIENT_SECRET: 'test',
    GLANCE_DB: database(db),
    GLANCE_SESSIONS: sessions(db),
    GLANCE_FILES: {
      async put(key, stream) {
        objects.set(key, await new Response(stream).text())
        return { httpEtag: '"test"' }
      },
      async get(key) {
        return { body: new Response(objects.get(key)).body, httpEtag: '"test"' }
      },
      async delete() {},
    },
  }
  const call = (cookie, path, method = 'GET', body) =>
    main.fetch(
      new Request(`${env.APP_URL}/api/${path}`, {
        headers: { cookie, origin: env.APP_URL },
        method,
        body: body instanceof FormData ? body : JSON.stringify(body),
      }),
      env,
    )
  const session = (r) =>
    r.headers
      .getSetCookie()
      .find((v) => v.startsWith('__Host-glance_session='))
      ?.split(';')[0]
  const admin = session(await call('', 'auth/bootstrap', 'POST', { token: env.BOOTSTRAP_TOKEN }))
  assert.ok(admin)
  const project = await (await call(admin, 'spaces', 'POST', { slug: 'project', name: 'Project' })).json()
  assert.ok(project.id)
  const personal = (await (await call(admin, 'spaces/mine')).json()).find((p) => p.type === 'personal')
  const email = 'partner@gmail.com'
  const invite = { email, spaceIds: [project.id] }
  const grant = (body) => call(admin, 'admin/guests', 'POST', body)
  assert.equal((await grant({ ...invite, spaceIds: [personal.id] })).status, 400)
  assert.equal((await grant({ ...invite, email: 'staff@example.com' })).status, 400)
  assert.equal((await grant({ ...invite, expiresAt: '2020-01-01' })).status, 400)
  const { userId } = await (await grant(invite)).json()
  assert.ok(userId)
  assert.equal((await (await call(admin, 'admin/guests')).json()).entries[0].accepted, false)
  assert.ok((await (await call(admin, 'users')).json()).some((u) => u.id === userId))
  const claims = { email, email_verified: true, sub: 'external-user' }
  t.mock.method(globalThis, 'fetch', async (req) => {
    assert.equal(req.url, 'https://oauth2.googleapis.com/token')
    return Response.json({
      access_token: 'test',
      token_type: 'Bearer',
      expires_in: 3600,
      id_token: `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.test`,
    })
  })
  globalThis.HTMLRewriter = HTMLRewriter
  async function login(extra = {}) {
    Object.assign(claims, { email, email_verified: true, sub: 'external-user', hd: undefined }, extra)
    const r = await call('', 'auth/google')
    const auth = new URL(r.headers.get('location'))
    assert.equal(auth.searchParams.has('hd'), false)
    const res = await call(
      r.headers.get('set-cookie').split(';')[0],
      `auth/callback?code=test&state=${auth.searchParams.get('state')}`,
    )
    return session(res)
  }
  const staff = await login({ email: 'staff@example.com', hd: 'example.com', sub: 'employee' })
  assert.ok(staff)
  assert.equal((await call(staff, 'sites/team')).status, 200)
  assert.ok(!(await login({ email: 'other@gmail.com' })))
  assert.ok(!(await login({ email_verified: false })))
  let guest = await login()
  assert.ok(guest)
  assert.ok(!(await login({ sub: 'different-subject' })))
  assert.equal((await call(guest, 'auth/me')).status, 200)
  for (const path of [
    'users',
    'sites/team',
    'sites/search',
    'admin/guests',
    'spaces/mine',
    'notifications',
    'api-keys',
    'comments',
  ]) {
    const r = await call(guest, path)
    assert.ok([403, 404].includes(r.status), `${path} ${r.status}`)
  }
  const upload = (cookie, path, visibility = 'members', filename = 'readme.md') => {
    const form = new FormData()
    form.set('visibility', visibility)
    form.append('files', new Blob(['# Review notes']), filename)
    return call(cookie, `upload/${path}`, 'POST', form)
  }
  const outside = `${personal.slug}/internal`
  for (const [path, v] of [
    ['project/review', 'members'],
    ['project/secret', 'private'],
    [outside, 'team'],
  ])
    assert.equal((await upload(admin, path, v)).status, 200)
  const pages = async () => (await (await call(guest, 'guest')).json()).pages.map((p) => p.slug).sort()
  assert.deepEqual(await pages(), ['review'])
  assert.equal((await call(guest, `sites/${outside}`)).status, 404)
  assert.equal((await call(guest, 'sites/project/secret/comments')).status, 404)
  assert.equal(
    (
      await call(guest, 'sites/project/review/comments', 'POST', {
        filePath: 'readme.md',
        body: 'Looks good',
        anchorType: 'page',
      })
    ).status,
    201,
  )
  assert.equal((await upload(guest, 'project/new-page')).status, 403)
  const view = async () => (await (await call(guest, 'sites/project/review')).json()).contentUrl
  const read = (link) => content.fetch(new Request(link), env)
  const oldLink = await view()
  assert.equal((await read(oldLink)).status, 200)
  const share = (role) => call(admin, 'sites/project/secret/shares', 'PUT', { users: [{ id: userId, role }] })
  assert.equal((await share('editor')).status, 400)
  assert.equal((await share('viewer')).status, 200)
  assert.deepEqual(await pages(), ['review', 'secret'])
  assert.equal((await call(guest, 'sites/project/secret')).status, 200)
  assert.equal((await grant({ ...invite, userId, publish: true })).status, 200)
  assert.equal((await call(guest, 'guest')).status, 401)
  assert.equal((await read(oldLink)).status, 403)
  guest = await login()
  assert.equal((await upload(guest, 'project/new-page', 'team', 'index.html')).status, 400)
  assert.equal((await upload(guest, `${personal.slug}/new-page`)).status, 403)
  assert.equal((await upload(guest, 'project/new-page', 'team')).status, 200)
  assert.equal((await call(guest, 'sites/project/new-page').then((r) => r.json())).visibility, 'members')
  const link = await view()
  assert.equal((await call(admin, `admin/guests/${userId}`, 'DELETE')).status, 200)
  assert.ok(!(await (await call(admin, 'users')).json()).some((u) => u.id === userId))
  assert.equal((await call(guest, 'auth/me')).status, 401)
  assert.equal((await call(guest, 'sites/project/review')).status, 404)
  assert.notEqual((await read(link)).status, 200)
  assert.ok(!(await login()))
  assert.equal((await grant({ ...invite, userId })).status, 200)
  guest = await login()
  assert.deepEqual(await pages(), ['new-page', 'review'])
  await db.execute("UPDATE guest_access SET expiresAt='2020-01-01T00:00:00Z'")
  assert.equal((await call(guest, 'guest')).status, 401)
  assert.ok(!(await login()))
})
