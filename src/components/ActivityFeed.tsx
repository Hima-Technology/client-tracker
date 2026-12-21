import { useState, type FormEvent } from 'react'
import { ArrowRight, ListChecks, MessageSquareText, PencilLine, Sparkles, Trash2 } from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import { useData } from '@/hooks/useData'
import { useActivities } from '@/hooks/useActivities'
import type { Activity } from '@/lib/types'
import { displayName, timeAgo } from '@/lib/utils'
import { Avatar, Button, Textarea } from './ui'
import { StageChip } from './StageChip'
import { STAGE } from '@/lib/constants'
import type { Status } from '@/lib/types'
import type { ReactNode } from 'react'

export function ActivityItem({ activity: a, showClient, onOpenClient, onDelete }: {
  activity: Activity
  showClient?: boolean
  onOpenClient?: (id: string) => void
  onDelete?: (id: string) => void
}) {
  const { profiles, clients, stages } = useData()
  // Prefer the column name recorded at the time; fall back to the built-in stage name for older entries.
  const chip = (status: Status, name: string | null, faded?: boolean) => {
    const col = name ? stages.find(s => s.name === name) : null
    return <StageChip name={name ?? STAGE[status].label} color={col?.color ?? STAGE[status].hex} kind={col?.kind ?? status} className={faded ? 'opacity-70' : undefined} />
  }
  const actor = a.actor_id ? profiles.get(a.actor_id) : null
  const client = showClient ? clients.find(c => c.id === a.client_id) : null
  const who = <span className="font-medium text-fg">{displayName(actor)}</span>
  const what = client ? (
    <button type="button" onClick={() => onOpenClient?.(client.id)} className="font-medium text-fg hover:text-accent hover:underline">
      {client.name}
    </button>
  ) : null

  const Icon = a.kind === 'task' ? ListChecks : a.kind === 'note' ? MessageSquareText : a.kind === 'status' ? ArrowRight : a.kind === 'created' ? Sparkles : PencilLine

  return (
    <li className="group flex gap-3">
      <div className="relative h-fit shrink-0">
        <Avatar profile={actor} size="sm" className="ring-0" />
        <span className="absolute -right-1 -bottom-1 flex size-3.5 items-center justify-center rounded-full bg-surface ring-1 ring-line">
          <Icon className="size-2.5 text-muted" />
        </span>
      </div>
      <div className="min-w-0 flex-1 text-sm text-muted">
        <p className="leading-6">
          {a.kind === 'created' && <>{who} added {what ?? 'this client'}{a.to_status && a.to_status !== 'new' && <> in {chip(a.to_status, a.to_stage)}</>}</>}
          {a.kind === 'status' && a.to_status && (
            <>{who} moved {what ?? ''} {a.from_status && <>{chip(a.from_status, a.from_stage, true)} <ArrowRight className="inline size-3" /> </>}{chip(a.to_status, a.to_stage)}</>
          )}
          {a.kind === 'updated' && <>{who} edited {what ?? 'details'}</>}
          {a.kind === 'note' && <>{who} left a note{what && <> on {what}</>}</>}
          {a.kind === 'task' && <TaskEvent activity={a} who={who} what={what} />}
          <span className="ml-1.5 text-xs text-subtle" title={new Date(a.created_at).toLocaleString()}>· {timeAgo(a.created_at)}</span>
        </p>
        {a.kind === 'note' && (
          <div className="relative mt-1.5 rounded-xl rounded-tl-sm border border-line bg-surface-2/60 px-3 py-2 text-fg whitespace-pre-wrap">
            {a.body}
            {onDelete && (
              <button type="button" onClick={() => onDelete(a.id)} aria-label="Delete note"
                className="absolute top-1.5 right-1.5 rounded p-1 text-subtle opacity-0 transition hover:bg-rose-500/10 hover:text-rose-500 group-hover:opacity-100 focus:opacity-100">
                <Trash2 className="size-3.5" />
              </button>
            )}
          </div>
        )}
      </div>
    </li>
  )
}

export function ActivityFeed({ clientId }: { clientId: string }) {
  const { session } = useAuth()
  const { items, loading, addNote, deleteNote } = useActivities(clientId)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e?: FormEvent) {
    e?.preventDefault()
    const body = note.trim()
    if (!body) return
    setBusy(true)
    if (await addNote(body)) setNote('')
    setBusy(false)
  }

  return (
    <div className="space-y-5">
      <form onSubmit={submit} className="rounded-xl border border-line bg-surface focus-within:border-accent focus-within:ring-3 focus-within:ring-accent/15">
        <Textarea
          value={note}
          onChange={e => setNote(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.stopPropagation(); submit() } }}
          placeholder="Log a call, a reply, what you promised them…"
          className="min-h-16 resize-none border-0 bg-transparent shadow-none hover:border-0 focus:ring-0"
        />
        <div className="flex items-center justify-between border-t border-line px-3 py-2">
          <span className="text-xs text-subtle">Ctrl + Enter to post</span>
          <Button type="submit" size="sm" variant="primary" disabled={!note.trim()} loading={busy}>Add note</Button>
        </div>
      </form>

      {loading ? (
        <p className="text-sm text-muted">Loading history…</p>
      ) : items.length ? (
        <ul className="space-y-4">
          {items.map(a => (
            <ActivityItem key={a.id} activity={a}
              onDelete={a.kind === 'note' && a.actor_id === session?.user.id ? deleteNote : undefined} />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">No activity yet.</p>
      )}
    </div>
  )
}

/** "Usama gave “Record video” to Asha", "Asha completed “Record video”", deletions with a snapshot. */
function TaskEvent({ activity: a, who, what }: { activity: Activity; who: ReactNode; what: ReactNode }) {
  const { profiles } = useData()
  const d = (a.data ?? {}) as Record<string, unknown>
  const person = (id: unknown) => <b className="font-medium text-fg">{typeof id === 'string' ? displayName(profiles.get(id)) : 'nobody'}</b>
  const t = <b className="font-medium text-fg">“{a.body}”</b>
  const on = what ? <> on {what}</> : null
  switch (d.event) {
    case 'task_created':
      return <>{who} added task {t}{d.assignee_id ? <> for {person(d.assignee_id)}</> : null}{on}</>
    case 'task_assigned':
      return <>{who} gave {t} to {person(d.to)}{on}</>
    case 'task_status':
      return d.to === 'done' ? <>{who} <span className="text-emerald-600 dark:text-emerald-400">completed</span> {t}{on}</>
        : <>{who} reopened {t}{on}</>
    case 'task_deleted':
      return <>{who} <span className="text-rose-600 dark:text-rose-400">deleted</span> task {t}{d.assignee_id ? <> (was {person(d.assignee_id)}'s)</> : null}{on}</>
    default:
      return <>{who} edited task {t}{on}</>
  }
}
