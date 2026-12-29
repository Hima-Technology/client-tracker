import { useMemo, useState, type FormEvent } from 'react'
import { Check, ChevronDown, ClipboardList, FolderKanban, ListChecks, Plus, UserRound } from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import { useData } from '@/hooks/useData'
import { useProjects } from '@/hooks/useProjects'
import type { Client, Task, TaskInput } from '@/lib/types'
import { cn, displayName, followUpLabel, todayISO } from '@/lib/utils'
import { Avatar, Button, EmptyState, Input, Select } from '../ui'
import { Segmented } from '../projects/bits'
import { TaskDialog } from '../projects/TaskDialog'
import { MyWeek } from '../projects/MyWeek'

const byUrgency = (a: Task, b: Task) =>
  (a.due_on ?? '9999').localeCompare(b.due_on ?? '9999') || a.priority - b.priority || a.created_at.localeCompare(b.created_at)

/** One task as a row: tick it off, see who has it and when it's due. */
export function TaskItem({ task: t, onOpen, showContext, onOpenContext }: {
  task: Task; onOpen: () => void; showContext?: boolean; onOpenContext?: (t: Task) => void
}) {
  const { session } = useAuth()
  const me = session!.user.id
  const { profiles, clients } = useData()
  const { projects, updateTask } = useProjects()
  const assignee = t.assignee_id ? profiles.get(t.assignee_id) : null
  const today = todayISO()
  const overdue = t.status !== 'done' && t.due_on && t.due_on < today
  const context = t.project_id ? projects.find(p => p.id === t.project_id)?.name : clients.find(c => c.id === t.client_id)?.name
  const CtxIcon = t.project_id ? FolderKanban : UserRound

  return (
    <li className={cn('group flex items-start gap-3 rounded-xl border border-line bg-surface px-3 py-2.5 shadow-card transition hover:border-line-strong',
      t.assignee_id === me && t.status !== 'done' && 'border-l-[3px] border-l-accent')}>
      <button type="button" onClick={() => updateTask(t.id, { status: t.status === 'done' ? 'todo' : 'done' })}
        aria-label={t.status === 'done' ? 'Mark as not done' : 'Mark as done'}
        className={cn('mt-0.5 flex size-4.5 shrink-0 items-center justify-center rounded-full border transition-colors',
          t.status === 'done' ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-line-strong hover:border-emerald-500')}>
        {t.status === 'done' && <Check className="size-3" strokeWidth={3} />}
      </button>
      <div className="min-w-0 flex-1">
        <button type="button" onClick={onOpen} className="block w-full text-left">
          <span className={cn('block text-sm leading-snug', t.status === 'done' && 'text-muted line-through')}>{t.title}</span>
        </button>
        <span className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-subtle">
          {showContext && context && (
            <button type="button" onClick={() => onOpenContext?.(t)} className="flex items-center gap-1 font-medium text-muted hover:text-accent hover:underline">
              <CtxIcon className="size-3" />{context}
            </button>
          )}
          {t.due_on && (
            <span className={cn(overdue && 'font-medium text-rose-600 dark:text-rose-400', t.due_on === today && t.status !== 'done' && 'font-medium text-amber-600 dark:text-amber-400')}>
              {overdue ? 'Overdue · ' : 'Due '}{followUpLabel(t.due_on)}
            </span>
          )}
          {t.status === 'doing' && <span className="text-sky-600 dark:text-sky-400">In progress</span>}
          {t.priority === 1 && <span className="text-rose-600 dark:text-rose-400">● High</span>}
          {t.created_by && t.created_by !== t.assignee_id && (
            <span>from {t.created_by === me ? 'you' : displayName(profiles.get(t.created_by))}</span>
          )}
        </span>
      </div>
      {assignee ? <Avatar profile={assignee} size="sm" className="ring-0" /> : (
        <span title="Unassigned" className="flex size-6 shrink-0 items-center justify-center rounded-full border border-dashed border-line-strong text-subtle">
          <UserRound className="size-3" />
        </span>
      )}
    </li>
  )
}

/** The "Tasks" tab of a client: hand work to teammates ("Record a video for them"). */
export function ClientTasks({ client }: { client: Client }) {
  const { session } = useAuth()
  const me = session!.user.id
  const { profiles } = useData()
  const { tasks, createClientTask } = useProjects()
  const [title, setTitle] = useState('')
  const [assignee, setAssignee] = useState('')
  const [due, setDue] = useState('')
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState<Task | 'new' | null>(null)
  const [showDone, setShowDone] = useState(false)

  const mine = useMemo(() => tasks.filter(t => t.client_id === client.id), [tasks, client.id])
  const openTasks = mine.filter(t => t.status !== 'done').sort(byUrgency)
  const done = mine.filter(t => t.status === 'done').sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? ''))
  const people = [...profiles.values()].filter(p => p.is_active)
  const live = open && open !== 'new' ? mine.find(t => t.id === open.id) ?? null : null

  async function add(e: FormEvent) {
    e.preventDefault()
    if (!title.trim()) return
    setBusy(true)
    const input: TaskInput = { title: title.trim(), description: '', status: 'todo', priority: 2, assignee_id: assignee || null, due_on: due || null }
    if (await createClientTask(client.id, input)) { setTitle(''); setDue('') }
    setBusy(false)
  }

  return (
    <div className="space-y-4">
      <form onSubmit={add} className="rounded-xl border border-line bg-surface p-3 focus-within:border-accent focus-within:ring-3 focus-within:ring-accent/15">
        <Input value={title} onChange={e => setTitle(e.target.value)} aria-label="New task"
          placeholder="What needs doing? e.g. Record an intro video for them" className="border-0 px-1 shadow-none focus:ring-0" />
        <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-line pt-2.5">
          <Select value={assignee} onChange={e => setAssignee(e.target.value)} aria-label="Assign to" className="h-8 w-auto min-w-40 text-xs">
            <option value="">Assign to…</option>
            {people.map(p => (
              <option key={p.id} value={p.id}>{displayName(p)}{p.id === me ? ' (you)' : ''}{p.id === client.owner_id ? ' · owner' : ''}</option>
            ))}
          </Select>
          <Input type="date" value={due} onChange={e => setDue(e.target.value)} aria-label="Due date" className="h-8 w-auto text-xs" />
          <span className="ml-auto flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => setOpen('new')}>More options</Button>
            <Button type="submit" size="sm" variant="primary" loading={busy} disabled={!title.trim()}><Plus className="size-3.5" />Add task</Button>
          </span>
        </div>
      </form>

      {!mine.length ? (
        <EmptyState icon={ClipboardList} title="No tasks for this client" className="py-8">
          Hand off the next step to someone, e.g. “Record a video”, “Prepare a proposal”, “Visit their office”. They get notified.
        </EmptyState>
      ) : (
        <>
          <ul className="space-y-2">
            {openTasks.map(t => <TaskItem key={t.id} task={t} onOpen={() => setOpen(t)} />)}
            {!openTasks.length && <li className="text-sm text-muted">All tasks done 🎉</li>}
          </ul>
          {done.length > 0 && (
            <div>
              <button type="button" onClick={() => setShowDone(s => !s)} className="flex items-center gap-1 text-xs font-medium text-muted hover:text-fg">
                <ChevronDown className={cn('size-3.5 transition-transform', !showDone && '-rotate-90')} />Done ({done.length})
              </button>
              {showDone && <ul className="mt-2 space-y-2">{done.map(t => <TaskItem key={t.id} task={t} onOpen={() => setOpen(t)} />)}</ul>}
            </div>
          )}
        </>
      )}

      <TaskDialog open={!!open} client={client} task={open === 'new' ? null : live} onClose={() => setOpen(null)} />
    </div>
  )
}

type Scope = 'mine' | 'given' | 'all'

/** Everything on your plate, from clients and projects, by due date. */
export function MyTasksPage({ onOpenClient, onOpenProject }: {
  onOpenClient: (clientId: string) => void; onOpenProject: (projectId: string) => void
}) {
  const { session } = useAuth()
  const me = session!.user.id
  const { clients } = useData()
  const { tasks, projects } = useProjects()
  const [scope, setScope] = useState<Scope>('mine')
  const [open, setOpen] = useState<Task | null>(null)

  const today = todayISO()
  const weekEnd = todayISO(7)
  const inScope = tasks.filter(t => scope === 'mine' ? t.assignee_id === me
    : scope === 'given' ? t.created_by === me && t.assignee_id !== me
      : true)
  const pending = inScope.filter(t => t.status !== 'done').sort(byUrgency)
  const groups: { id: string; label: string; tone?: string; list: Task[] }[] = [
    { id: 'overdue', label: 'Overdue', tone: 'text-rose-600 dark:text-rose-400', list: pending.filter(t => t.due_on && t.due_on < today) },
    { id: 'today', label: 'Today', tone: 'text-amber-600 dark:text-amber-400', list: pending.filter(t => t.due_on === today) },
    { id: 'week', label: 'Next 7 days', list: pending.filter(t => t.due_on && t.due_on > today && t.due_on <= weekEnd) },
    { id: 'later', label: 'Later', list: pending.filter(t => t.due_on && t.due_on > weekEnd) },
    { id: 'nodate', label: 'No due date', list: pending.filter(t => !t.due_on) },
  ]
  const recentDone = inScope.filter(t => t.status === 'done' && t.completed_at && t.completed_at.slice(0, 10) >= todayISO(-7))
    .sort((a, b) => b.completed_at!.localeCompare(a.completed_at!))
  const count = (s: Scope) => tasks.filter(t => t.status !== 'done' && (s === 'mine' ? t.assignee_id === me
    : s === 'given' ? t.created_by === me && t.assignee_id !== me : true)).length

  const openContext = (t: Task) => (t.project_id ? onOpenProject(t.project_id) : t.client_id && onOpenClient(t.client_id))
  const live = open ? tasks.find(t => t.id === open.id) ?? null : null

  return (
    <div className="w-full space-y-5 px-4 py-5 sm:px-6">
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex size-9 items-center justify-center rounded-xl bg-accent-soft text-accent"><ListChecks className="size-4.5" /></span>
        <div className="mr-auto">
          <h1 className="text-lg font-semibold tracking-tight">My tasks</h1>
          <p className="text-xs text-muted">From clients and projects. Add tasks from a client's <b>Tasks</b> tab or a project's board.</p>
        </div>
        <Segmented value={scope} onChange={setScope} options={[
          { id: 'mine', label: 'Assigned to me', count: count('mine') },
          { id: 'given', label: 'I gave to others', count: count('given') },
          { id: 'all', label: 'Whole team', count: count('all') },
        ]} />
      </div>

      <MyWeek />

      {!pending.length && !recentDone.length ? (
        <div className="rounded-2xl border border-dashed border-line bg-surface">
          <EmptyState icon={ListChecks} title={scope === 'mine' ? 'Nothing on your plate' : 'No open tasks'} className="py-14">
            Open a client and use its <b>Tasks</b> tab to hand work to someone, e.g. “Record a video”.
          </EmptyState>
        </div>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-2 2xl:grid-cols-3">
          {groups.filter(g => g.list.length).map(g => (
            <section key={g.id}>
              <h2 className={cn('mb-2 flex items-center gap-2 text-xs font-semibold tracking-wide uppercase', g.tone ?? 'text-muted')}>
                {g.label}<span className="font-mono font-normal text-subtle">{g.list.length}</span>
              </h2>
              <ul className="space-y-2">
                {g.list.map(t => <TaskItem key={t.id} task={t} showContext onOpenContext={openContext} onOpen={() => setOpen(t)} />)}
              </ul>
            </section>
          ))}
          {recentDone.length > 0 && (
            <section>
              <h2 className="mb-2 text-xs font-semibold tracking-wide text-emerald-600 uppercase dark:text-emerald-400">
                Done this week <span className="font-mono font-normal text-subtle">{recentDone.length}</span>
              </h2>
              <ul className="space-y-2 opacity-80">
                {recentDone.map(t => <TaskItem key={t.id} task={t} showContext onOpenContext={openContext} onOpen={() => setOpen(t)} />)}
              </ul>
            </section>
          )}
        </div>
      )}

      <TaskDialog open={!!open} task={live}
        project={live?.project_id ? projects.find(p => p.id === live.project_id) : null}
        client={live?.client_id ? clients.find(c => c.id === live.client_id) : null}
        onClose={() => setOpen(null)} />
    </div>
  )
}
