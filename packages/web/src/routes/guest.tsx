import { Link, redirect, useLoaderData } from 'react-router'
import { useState } from 'react'
import { api, ApiError } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

type Home = {
  email: string
  projects: { slug: string; name: string }[]
  pages: { space: string; slug: string; title: string | null }[]
  publish: boolean
  expiresAt: string | null
}
export async function loader() {
  try {
    return await api.get<Home>('/api/guest')
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) throw redirect('/login')
    if (e instanceof ApiError && e.status === 403) throw redirect('/dashboard')
    throw e
  }
}
export function Component() {
  const home = useLoaderData() as Home
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <main className="mx-auto max-w-3xl space-y-8 px-6 py-12">
      <header className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">Glance · Guest workspace</p>
          <p>{home.email}</p>
        </div>
        <Button
          variant="outline"
          onClick={async () => {
            await api.post('/api/auth/logout')
            window.location.assign('/login')
          }}
        >
          Sign out
        </Button>
      </header>
      <div>
        <h1 className="text-3xl font-semibold">Shared with you</h1>
        <p className="mt-2 text-muted-foreground">
          Open a page to review it and leave comments.
          {home.expiresAt ? ` Access expires ${new Date(home.expiresAt).toLocaleString()}.` : ''}
        </p>
      </div>
      <div>
        {home.pages.map((p) => (
          <Link
            key={`${p.space}/${p.slug}`}
            to={`/${p.space}/${p.slug}`}
            className="block border-t py-4 hover:underline"
          >
            <strong>{p.title || p.slug}</strong>
            <div className="text-sm text-muted-foreground">
              {p.space}/{p.slug}
            </div>
          </Link>
        ))}
        {!home.pages.length && <p className="rounded border border-dashed p-8 text-center">No pages shared yet.</p>}
      </div>
      {home.publish && home.projects.length > 0 && (
        <form
          className="space-y-4 rounded-lg border p-5"
          onSubmit={async (e) => {
            e.preventDefault()
            const data = new FormData(e.currentTarget)
            const space = data.get('space')
            const slug = data.get('slug')
            setBusy(true)
            setError('')
            try {
              await api.postForm(`/api/upload/${space}/${slug}`, data)
              window.location.assign(`/${space}/${slug}`)
            } catch (e) {
              setError(e instanceof Error ? e.message : 'Publishing failed')
              setBusy(false)
            }
          }}
        >
          <h2 className="font-semibold">Publish a Markdown page</h2>
          <label className="block text-sm">
            Project
            <select className="ml-3 rounded border bg-background p-2" name="space">
              {home.projects.map((p) => (
                <option value={p.slug} key={p.slug}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label htmlFor="guest-slug" className="block text-sm">
            Page slug
            <Input
              id="guest-slug"
              required
              name="slug"
              placeholder="project-notes"
              pattern="[a-z0-9][a-z0-9\-]{1,38}[a-z0-9]"
            />
          </label>
          <Input type="file" name="files" required accept=".md,.markdown" aria-label="Markdown file" />
          <p className="text-sm text-muted-foreground">
            Visible to project members. Use a filename with letters, numbers, underscores or hyphens.
          </p>
          {error && <p role="alert">{error}</p>}
          <Button disabled={busy}>Publish</Button>
        </form>
      )}
    </main>
  )
}
