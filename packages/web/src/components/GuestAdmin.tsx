import { useState } from 'react'
import { useRevalidator } from 'react-router'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent } from '@/components/ui/card'

type Invitation = {
  email: string
  userId?: string
  spaceIds: string[]
  publish: boolean
  expiresAt: string | null
  revokedAt?: string | null
  accepted?: boolean
}
export type GuestsData = { projects: { id: string; name: string; slug: string }[]; entries: Invitation[] }
const empty: Invitation = { email: '', spaceIds: [], publish: false, expiresAt: null }
export function GuestAdmin({ data }: { data: GuestsData }) {
  const [draft, setDraft] = useState<Invitation | null>(null)
  const [busy, setBusy] = useState(false)
  const { revalidate } = useRevalidator()
  const link = `${window.location.origin}/api/auth/google?guest=1`
  async function save(g: Invitation, revoke = false) {
    if (revoke && !window.confirm(`Revoke access for ${g.email} and remove all direct page shares?`)) return
    setBusy(true)
    try {
      if (revoke) await api.delete(`/api/admin/guests/${g.userId}`)
      else await api.post('/api/admin/guests', g)
      setDraft(null)
      await revalidate()
      toast.success(
        revoke
          ? 'Guest access revoked'
          : g.userId
            ? 'Access updated. Ask the guest to sign in again.'
            : 'Invitation saved. Copy the sign-in link to share it.',
      )
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save changes')
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">External guests</h2>
          <p className="text-sm text-muted-foreground">
            Only invited Google accounts can use this link. Send it yourself after saving.
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link)
                toast.success('Guest sign-in link copied')
              } catch {
                window.prompt('Copy guest sign-in link', link)
              }
            }}
          >
            Copy sign-in link
          </Button>
          <Button disabled={busy} onClick={() => setDraft(empty)}>
            Invite guest
          </Button>
        </div>
      </div>
      {draft && (
        <Card>
          <CardContent>
            <form
              className="space-y-5"
              onSubmit={(e) => {
                e.preventDefault()
                void save(draft)
              }}
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <label htmlFor="guest-email" className="space-y-2 text-sm">
                  Google Workspace or Gmail address
                  <Input
                    id="guest-email"
                    required
                    type="email"
                    disabled={!!draft.userId}
                    value={draft.email}
                    onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                  />
                </label>
                <label htmlFor="guest-expiry" className="space-y-2 text-sm">
                  Expires at the end of this date (UTC, optional)
                  <Input
                    id="guest-expiry"
                    type="date"
                    min={new Date().toISOString().slice(0, 10)}
                    value={draft.expiresAt?.slice(0, 10) ?? ''}
                    onChange={(e) =>
                      setDraft({ ...draft, expiresAt: e.target.value ? `${e.target.value}T23:59:59.999Z` : null })
                    }
                  />
                </label>
              </div>
              <fieldset className="space-y-2">
                <legend className="font-medium">Project spaces</legend>
                <p className="text-sm text-muted-foreground">
                  Guests can review and comment on team and members pages in selected spaces. Leave all unchecked for
                  direct page shares only.
                </p>
                {!data.projects.length && (
                  <p className="text-sm">Create a group space first to share an entire project.</p>
                )}
                {data.projects.map((p) => (
                  <label className="flex items-center gap-2 text-sm" key={p.id}>
                    <input
                      type="checkbox"
                      checked={draft.spaceIds.includes(p.id)}
                      onChange={(e) => {
                        const spaceIds = e.target.checked
                          ? [...draft.spaceIds, p.id]
                          : draft.spaceIds.filter((id) => id !== p.id)
                        setDraft({ ...draft, spaceIds, publish: spaceIds.length > 0 && draft.publish })
                      }}
                    />
                    {p.name} <span className="text-muted-foreground">/{p.slug}</span>
                  </label>
                ))}
              </fieldset>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  disabled={!draft.spaceIds.length}
                  checked={draft.publish}
                  onChange={(e) => setDraft({ ...draft, publish: e.target.checked })}
                />
                Allow publishing Markdown to selected spaces
              </label>
              <div className="flex gap-2">
                <Button disabled={busy} type="submit">
                  {draft.revokedAt ? 'Restore access' : draft.userId ? 'Save changes' : 'Save invitation'}
                </Button>
                <Button disabled={busy} type="button" variant="outline" onClick={() => setDraft(null)}>
                  Cancel
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}
      {!data.entries.length && !draft && (
        <p className="rounded border border-dashed p-8 text-center text-muted-foreground">No guests invited yet.</p>
      )}
      {data.entries.map((g) => {
        const status = g.revokedAt
          ? 'Revoked'
          : g.expiresAt && Date.parse(g.expiresAt) <= Date.now()
            ? 'Expired'
            : g.accepted
              ? 'Active'
              : 'Invited'
        return (
          <div key={g.userId} className="flex flex-wrap items-center justify-between gap-3 border-t py-4">
            <div>
              <p className="font-medium">
                {g.email} <span className="ml-2 text-sm text-muted-foreground">{status}</span>
              </p>
              <p className="text-sm text-muted-foreground">
                {data.projects
                  .filter((p) => g.spaceIds.includes(p.id))
                  .map((p) => p.name)
                  .join(', ') || 'Direct shares only'}{' '}
                · {g.publish ? 'Publish & review' : 'Review'} {g.expiresAt ? ` · Ends ${g.expiresAt.slice(0, 10)}` : ''}
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                disabled={busy}
                variant="outline"
                onClick={() => {
                  setDraft({ ...g, spaceIds: g.spaceIds.filter((id) => data.projects.some((p) => p.id === id)) })
                  window.scrollTo(0, 0)
                }}
              >
                {g.revokedAt ? 'Restore' : 'Edit'}
              </Button>
              {!g.revokedAt && (
                <Button disabled={busy} variant="destructive" onClick={() => save(g, true)}>
                  Revoke
                </Button>
              )}
            </div>
          </div>
        )
      })}
    </section>
  )
}
