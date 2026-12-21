import { useEffect, useMemo, useState, type ComponentType, type ReactNode } from 'react'
import {
  ArrowLeft, CalendarDays, CircleUserRound, History, LayoutDashboard, Link2, ListChecks, Pencil, Plus,
  RotateCcw, Trash2, Unlink, Users,
} from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import { useData } from '@/hooks/useData'
import { useProjects } from '@/hooks/useProjects'
import { useProjectLogs } from '@/hooks/useProjectInsights'
import { TASK_STATUSES, canManageProject, projectProgress } from '@/lib/projects'
import type { Client, Project, ProjectLog, Task, TaskStatus } from '@/lib/types'
import { cn, displayName, formatDate, timeAgo, todayISO } from '@/lib/utils'
import { Avatar, Button, ConfirmDialog, EmptyState, Select } from '../ui'
import { ClientStageBadge } from '../StageChip'
import { AvatarStack, ProgressBar, ProjectStatusBadge, Segmented } from './bits'
import { GoalsPanel, useProjectPeople } from './GoalsPanel'
import { ProjectDialog } from './ProjectDialog'
import { TaskBoard } from './TaskBoard'

type Section = 'overview' | 'tasks' | 'clients' | 'log'

export function ProjectView({ project, onBack, onOpenClient, onNewClient, openTaskId, onTaskOpened }: {
  project: Project
  onBack: () => void
  onOpenClient: (c: Client) => void
  onNewClient: (projectId: string) => void
  /** Set by a notification click: open this task once. */
  openTaskId?: string | null
  onTaskOpened?: () => void
}) {
  const { session } = useAuth()
  const me = session!.user.id
  const { clients, profiles } = useData()
  const { tasks, members, deleteProject } = useProjects()
  const [section, setSection] = useState<Section>(openTaskId ? 'tasks' : 'overview')
  const [editing, setEditing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => { if (openTaskId) setSection('tasks') }, [openTaskId])

  const projectTasks = useMemo(() => tasks.filter(t => t.project_id === project.id), [tasks, project.id])
  const projectClients = useMemo(() => clients.filter(c => c.project_id === project.id), [clients, project.id])
  const people = useProjectPeople(project)
  const progress = projectProgress(projectTasks)
  const manage = canManageProject(project, me)
  const isMember = manage || members.some(m => m.project_id === project.id && m.user_id === me)
  const won = projectClients.filter(c => c.status === 'closed').length
  const overdue = projectTasks.filter(t => t.status !== 'done' && t.due_on && t.due_on < todayISO()).length
  const lead = project.lead_id ? profiles.get(project.lead_id) : null

  const sections: { id: Section; label: string; icon: ComponentType<{ className?: string }>; count?: number }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'tasks', label: 'Tasks', icon: ListChecks, count: projectTasks.filter(t => t.status !== 'done').length },
    { id: 'clients', label: 'Clients', icon: Users, count: projectClients.length },
    { id: 'log', label: 'Log', icon: History },
  ]

  return (
    <div className={cn('w-full px-4 py-5 sm:px-6', section === 'tasks' && 'flex min-h-0 flex-1 flex-col')}>
      <button type="button" onClick={onBack} className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg">
        <ArrowLeft className="size-4" /> All projects
      </button>

      <header className="mb-4 rounded-2xl border border-line bg-surface p-4 shadow-card sm:p-5">
        <div className="flex flex-wrap items-start gap-3">
          <span className="mt-1 size-3 shrink-0 rounded-full" style={{ background: project.color }} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight">{project.name}</h1>
              <ProjectStatusBadge status={project.status} />
            </div>
            {project.description && <p className="mt-1 max-w-3xl text-sm whitespace-pre-wrap text-muted">{project.description}</p>}
            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted">
              <span className="flex items-center gap-1.5">
                <CircleUserRound className="size-3.5" /> Responsible:
                {lead ? <><Avatar profile={lead} size="xs" className="ring-0" /><b className="font-medium text-fg">{displayName(lead)}</b></> : <i>no lead</i>}
              </span>
              {people.length > 0 && <span className="flex items-center gap-1.5"><Users className="size-3.5" /><AvatarStack people={people.map(id => profiles.get(id))} max={6} /></span>}
              {(project.start_on || project.due_on) && (
                <span className="flex items-center gap-1.5">
                  <CalendarDays className="size-3.5" />
                  {project.start_on ? formatDate(project.start_on) : '…'} → {project.due_on ? formatDate(project.due_on) : '…'}
                </span>
              )}
            </div>
          </div>
          {manage && (
            <div className="flex gap-1">
              <Button size="sm" onClick={() => setEditing(true)}><Pencil className="size-3.5" />Edit</Button>
              {project.created_by === me && (
                <Button size="icon" variant="ghost" aria-label="Delete project" className="hover:bg-rose-500/10 hover:text-rose-600" onClick={() => setConfirmDelete(true)}>
                  <Trash2 className="size-4" />
                </Button>
              )}
            </div>
          )}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Progress" value={`${progress.pct}%`} sub={`${progress.done}/${progress.total} tasks done`}>
            <ProgressBar value={progress.done} max={Math.max(1, progress.total)} tone={progress.pct === 100 ? 'emerald' : 'accent'} className="mt-2 h-1.5" />
          </Stat>
          <Stat label="Clients" value={projectClients.length} sub={`${won} won`} />
          <Stat label="Open tasks" value={progress.total - progress.done} sub={overdue ? `${overdue} overdue` : 'none overdue'} warn={overdue > 0} />
          <Stat label="Team" value={people.length} sub={people.length === 1 ? 'person' : 'people'} />
        </div>

        <nav className="mt-4 -mb-px flex gap-1 overflow-x-auto border-b border-line" role="tablist">
          {sections.map(s => (
            <button key={s.id} type="button" role="tab" aria-selected={section === s.id} onClick={() => setSection(s.id)}
              className={cn('flex shrink-0 items-center gap-1.5 border-b-2 px-3 pt-1.5 pb-2.5 text-sm font-medium transition-colors',
                section === s.id ? 'border-accent text-fg' : 'border-transparent text-muted hover:text-fg')}>
              <s.icon className="size-4" />{s.label}
              {s.count != null && <span className="rounded bg-surface-2 px-1 font-mono text-[10px] text-muted">{s.count}</span>}
            </button>
          ))}
        </nav>
      </header>

      {section === 'overview' && (
        <div className="space-y-6">
          <GoalsPanel project={project} canEdit={isMember} />
          <TeamWorkload project={project} tasks={projectTasks} people={people} />
        </div>
      )}
      {section === 'tasks' && <TaskBoard project={project} tasks={projectTasks} canEditBoard={isMember} openTaskId={openTaskId} onTaskOpened={onTaskOpened} />}
      {section === 'clients' && <ClientsSection project={project} clients={projectClients} onOpen={onOpenClient} onNew={() => onNewClient(project.id)} />}
      {section === 'log' && <LogSection project={project} />}

      <ProjectDialog open={editing} tabId={project.tab_id} project={project} onClose={() => setEditing(false)} />
      <ConfirmDialog open={confirmDelete} onClose={() => setConfirmDelete(false)}
        onConfirm={async () => { if (await deleteProject(project.id)) onBack() }}
        title={`Delete ${project.name}?`}
        description="Its tasks and goals are removed and its clients are unlinked (not deleted). The project log is kept for the record." />
    </div>
  )
}

function Stat({ label, value, sub, warn, children }: { label: string; value: ReactNode; sub: string; warn?: boolean; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-line bg-surface-2/50 px-3 py-2.5">
      <div className="text-xs text-muted">{label}</div>
      <div className="mt-0.5 text-lg font-semibold tabular-nums">{value}</div>
      <div className={cn('text-xs', warn ? 'text-rose-600 dark:text-rose-400' : 'text-subtle')}>{sub}</div>
      {children}
    </div>
  )
}

// ── Overview: who is doing what ──
function TeamWorkload({ project, tasks, people }: { project: Project; tasks: Task[]; people: string[] }) {
  const { profiles } = useData()
  const ids = [...new Set([...people, ...tasks.map(t => t.assignee_id).filter(Boolean) as string[]])]
  if (!ids.length && !tasks.length) return null
  const unassigned = tasks.filter(t => !t.assignee_id && t.status !== 'done').length
  return (
    <section>
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold"><Users className="size-4 text-muted" />Who is responsible for what</h3>
      <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
        <table className="w-full text-sm">
          <thead className="bg-surface-2/60 text-xs text-muted">
            <tr><th className="px-4 py-2 text-left font-medium">Person</th><th className="px-2 py-2 text-left font-medium">Role</th>
              <th className="px-2 py-2 text-right font-medium">Open</th><th className="px-2 py-2 text-right font-medium">Done</th>
              <th className="hidden px-4 py-2 text-left font-medium sm:table-cell">Progress</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {ids.map(id => {
              const mine = tasks.filter(t => t.assignee_id === id)
              const p = projectProgress(mine)
              return (
                <tr key={id}>
                  <td className="px-4 py-2"><span className="flex items-center gap-2"><Avatar profile={profiles.get(id)} size="sm" className="ring-0" />{displayName(profiles.get(id))}</span></td>
                  <td className="px-2 py-2 text-xs text-muted">{id === project.lead_id ? 'Lead' : people.includes(id) ? 'Member' : 'Helping'}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{p.total - p.done}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{p.done}</td>
                  <td className="hidden px-4 py-2 sm:table-cell">
                    <div className="flex items-center gap-2"><ProgressBar value={p.done} max={Math.max(1, p.total)} className="h-1.5 flex-1" /><span className="w-9 text-right text-xs text-muted">{p.pct}%</span></div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {unassigned > 0 && <p className="border-t border-line px-4 py-2 text-xs text-amber-700 dark:text-amber-300">{unassigned} open task{unassigned > 1 ? 's' : ''} without anyone responsible</p>}
      </div>
    </section>
  )
}

// ── Clients linked to this project ──
function ClientsSection({ project, clients, onOpen, onNew }: { project: Project; clients: Client[]; onOpen: (c: Client) => void; onNew: () => void }) {
  const { clients: all, profiles, update } = useData()
  const [pick, setPick] = useState('')
  const available = all.filter(c => c.project_id !== project.id).sort((a, b) => a.name.localeCompare(b.name))
  const byStage = (s: Client['status']) => clients.filter(c => c.status === s).length

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={pick} onChange={e => setPick(e.target.value)} className="max-w-xs" aria-label="Existing client to link">
          <option value="">Link an existing client…</option>
          {available.map(c => <option key={c.id} value={c.id}>{c.name}{c.project_id ? ' (in another project)' : ''}</option>)}
        </Select>
        <Button disabled={!pick} onClick={async () => { if (await update(pick, { project_id: project.id })) setPick('') }}>
          <Link2 className="size-4" />Link
        </Button>
        <Button variant="primary" className="ml-auto" onClick={onNew}><Plus className="size-4" />New client for this project</Button>
      </div>

      {clients.length > 0 && (
        <div className="flex flex-wrap gap-2 text-xs text-muted">
          <span>Contacted <b className="text-fg">{clients.length - byStage('new') - byStage('audited')}</b></span>·
          <span>In talks <b className="text-fg">{byStage('replied')}</b></span>·
          <span>Won <b className="text-emerald-600 dark:text-emerald-400">{byStage('closed')}</b></span>·
          <span>Lost <b className="text-fg">{byStage('lost')}</b></span>
        </div>
      )}

      {!clients.length ? (
        <div className="rounded-2xl border border-dashed border-line bg-surface">
          <EmptyState icon={Users} title="No clients linked yet" className="py-10">
            Link clients this project brought in to count them here and in “this project” goals. You can also pick the project on any client.
          </EmptyState>
        </div>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
          {clients.map(c => (
            <li key={c.id} className="flex items-center gap-3 px-4 py-2.5">
              <button type="button" onClick={() => onOpen(c)} className="min-w-0 flex-1 text-left">
                <span className="block truncate font-medium hover:text-accent">{c.name}</span>
                <span className="block truncate text-xs text-muted">{c.channel}{c.handle && ` · ${c.handle}`} · updated {timeAgo(c.updated_at)}</span>
              </button>
              <ClientStageBadge client={c} />
              {c.owner_id && <Avatar profile={profiles.get(c.owner_id)} size="sm" className="ring-0" />}
              <Button size="icon-sm" variant="ghost" aria-label={`Unlink ${c.name}`} title="Unlink from project" onClick={() => update(c.id, { project_id: null })}>
                <Unlink className="size-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ── Log (append-only; includes deleted tasks) ──
function LogSection({ project }: { project: Project }) {
  const { items, loading } = useProjectLogs(project.id)
  const [filter, setFilter] = useState<'all' | 'deleted'>('all')
  const shown = filter === 'deleted' ? items.filter(l => l.kind === 'task_deleted' || l.kind === 'goal_deleted') : items
  const deletedCount = items.filter(l => l.kind === 'task_deleted' || l.kind === 'goal_deleted').length

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented value={filter} onChange={setFilter} options={[{ id: 'all', label: 'Everything', count: items.length }, { id: 'deleted', label: 'Deleted', count: deletedCount }]} />
        <p className="text-xs text-muted">Permanent record: entries can't be edited or removed by anyone.</p>
      </div>
      {loading ? <p className="text-sm text-muted">Loading…</p> : !shown.length ? (
        <p className="text-sm text-muted">Nothing logged yet.</p>
      ) : (
        <ul className="space-y-3 rounded-2xl border border-line bg-surface p-4 shadow-card">
          {shown.map(l => <LogItem key={l.id} log={l} project={project} />)}
        </ul>
      )}
    </div>
  )
}

function LogItem({ log: l, project }: { log: ProjectLog; project: Project }) {
  const { profiles } = useData()
  const { tasks, columns, createTask } = useProjects()
  const [restoring, setRestoring] = useState(false)
  const [restored, setRestored] = useState(false)
  const who = <b className="font-medium text-fg">{displayName(l.actor_id ? profiles.get(l.actor_id) : null)}</b>
  const d = (l.data ?? {}) as Record<string, unknown>
  const person = (id: unknown) => (typeof id === 'string' ? displayName(profiles.get(id)) : 'nobody')
  const label = (s: unknown) => TASK_STATUSES.find(x => x.id === s)?.label ?? String(s)
  const t = <b className="font-medium text-fg">“{l.summary}”</b>

  const text: ReactNode = {
    project_created: <>{who} created the project</>,
    project_updated: <>{who} updated the project · {l.summary}</>,
    project_deleted: <>{who} deleted the project</>,
    member_added: <>{who} added {person(d.user_id)} to the team</>,
    member_removed: <>{who} removed {person(d.user_id)} from the team</>,
    task_created: <>{who} created task {t}{d.assignee_id ? <> for {person(d.assignee_id)}</> : null}</>,
    task_updated: <>{who} edited task {t}</>,
    task_status: <>{who} moved {t} {String(d.from_col ?? label(d.from))} → <b className="font-medium text-fg">{String(d.to_col ?? label(d.to))}</b></>,
    task_assigned: <>{who} assigned {t} to <b className="font-medium text-fg">{person(d.to)}</b>{d.from ? <> (was {person(d.from)})</> : null}</>,
    task_deleted: <>{who} <span className="text-rose-600 dark:text-rose-400">deleted</span> task {t}</>,
    goal_created: <>{who} set goal {t}</>,
    goal_updated: <>{who} changed goal {t}</>,
    goal_deleted: <>{who} <span className="text-rose-600 dark:text-rose-400">removed</span> goal {t}</>,
    column_created: <>{who} added the board column {t}</>,
    column_updated: <>{who} changed the board column {t}</>,
    column_deleted: <>{who} <span className="text-rose-600 dark:text-rose-400">removed</span> the board column {t}</>,
  }[l.kind]

  const restorable = !restored && l.kind === 'task_deleted' && typeof d.title === 'string' && !tasks.some(x => x.id === l.task_id)

  async function restore() {
    setRestoring(true)
    await createTask(project.id, {
      title: d.title as string, description: (d.description as string) ?? '',
      status: (d.status as TaskStatus) ?? 'todo', priority: (d.priority as 1 | 2 | 3) ?? 2,
      assignee_id: (d.assignee_id as string) ?? null, due_on: (d.due_on as string) ?? null,
      column_id: columns.some(c => c.id === d.column_id) ? (d.column_id as string) : null,
    }).then(t => { if (t) setRestored(true) })
    setRestoring(false)
  }

  return (
    <li className="flex gap-3 text-sm text-muted">
      <Avatar profile={l.actor_id ? profiles.get(l.actor_id) : null} size="sm" className="mt-0.5 ring-0" />
      <div className="min-w-0 flex-1">
        <p className="leading-6">{text}<span className="ml-1.5 text-xs text-subtle" title={new Date(l.created_at).toLocaleString()}>· {timeAgo(l.created_at)}</span></p>
        {l.kind === 'task_deleted' && (
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-rose-500/25 bg-rose-500/5 px-3 py-2 text-xs">
            <span>Was in: {String(d.column_name ?? label(d.status))} · assigned to {person(d.assignee_id)} · created by {person(d.created_by)} {typeof d.created_at === 'string' && formatDate(d.created_at)}</span>
            {typeof d.description === 'string' && d.description && <span className="w-full text-fg/80 whitespace-pre-wrap">{d.description}</span>}
            {restorable && <Button size="sm" className="ml-auto" loading={restoring} onClick={restore}><RotateCcw className="size-3.5" />Restore</Button>}
          </div>
        )}
      </div>
    </li>
  )
}
