import { createHash } from 'node:crypto'
import { put, get, del, head, BlobNotFoundError } from '@vercel/blob'

// Adapt libSQL to the D1 subset used by Drizzle, preserving positional rows
// (including duplicate column names) and atomic batches.
function result(r) {
  return {
    success: true,
    results: r.rows.map((row) => ({ ...row })),
    meta: { changes: r.rowsAffected, last_row_id: Number(r.lastInsertRowid ?? 0) },
  }
}
export function database(client) {
  function prepare(sql, args = []) {
    const query = { sql, args }
    const all = async () => result(await client.execute(query))
    return {
      query,
      bind: (...values) => prepare(sql, values),
      all,
      run: all,
      async first(column) {
        const row = (await all()).results[0]
        return column === undefined ? (row ?? null) : (row?.[column] ?? null)
      },
      async raw(options) {
        const r = await client.execute(query)
        const rows = r.rows.map((row) => Array.from(row))
        return options?.columnNames ? [r.columns, ...rows] : rows
      },
    }
  }
  const session = {
    prepare,
    getBookmark: () => null,
    async batch(stmts) {
      return (
        await client.batch(
          stmts.map((s) => s.query),
          'write',
        )
      ).map(result)
    },
  }
  return { ...session, withSession: () => session }
}

export function sessions(client) {
  const now = () => Math.floor(Date.now() / 1000)
  const query = (sql, ...args) => client.execute({ sql, args })
  return {
    async get(k) {
      return (
        (await query('SELECT value FROM glance_kv WHERE key=? AND (expires IS NULL OR expires>?)', k, now())).rows[0]
          ?.value ?? null
      )
    },
    async put(k, v, options) {
      await query(
        'INSERT OR REPLACE INTO glance_kv VALUES (?,?,?)',
        k,
        v,
        options?.expirationTtl ? now() + options.expirationTtl : null,
      )
    },
    async delete(k) {
      await query('DELETE FROM glance_kv WHERE key=?', k)
    },
    async list({ prefix = '', cursor = '' }) {
      const { rows } = await query(
        'SELECT key AS name FROM glance_kv WHERE substr(key,1,length(?))=? AND key>? AND (expires IS NULL OR expires>?) ORDER BY key LIMIT 501',
        prefix,
        prefix,
        cursor,
        now(),
      )
      return { keys: rows.slice(0, 500), list_complete: rows.length <= 500, cursor: rows[499]?.name }
    },
  }
}

// Hash opaque keys so special characters in uploaded filenames never affect Blob URLs.
const path = (k) => `objects/${createHash('sha256').update(k).digest('hex')}`
const metadata = (b) => ({
  size: b.size,
  httpEtag: `"${b.etag.replaceAll('"', '')}"`,
  httpMetadata: { contentType: b.contentType },
})
export const files = {
  async put(k, body, options) {
    return metadata(
      await put(path(k), body, {
        access: 'private',
        contentType: options?.httpMetadata?.contentType,
        addRandomSuffix: false,
      }),
    )
  },
  async head(k) {
    try {
      return metadata(await head(path(k)))
    } catch (e) {
      if (e instanceof BlobNotFoundError) return null
      throw e
    }
  },
  async get(k, { range } = {}) {
    const obj = await get(path(k), { access: 'private', useCache: false })
    if (!obj) return null
    const res = new Response(obj.stream)
    const body = range
      ? new Response((await res.arrayBuffer()).slice(range.offset, range.offset + range.length)).body
      : res.body
    return { ...metadata(obj.blob), body, text: () => res.text(), arrayBuffer: () => res.arrayBuffer() }
  },
  async delete(keys) {
    await del([].concat(keys).map(path))
  },
}
