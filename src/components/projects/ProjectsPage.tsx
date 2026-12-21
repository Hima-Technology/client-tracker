import { useMemo, useState } from 'react'
import { AlarmClock, FolderPlus, LayoutGrid, ListChecks, Pencil, Plus, SquareKanban, Trash2, Users } from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import { useData } from '@/hooks/useData'
import { useProjects } from '@/hooks/useProjects'
import { PROJECT_STATUSES, projectProgress, tabIcon } from '@/lib/projects'
import type { Project, ProjectStatus, Tab } from '@/lib/types'
import { cn, displayName, formatDate, todayISO } from '@/lib/utils'
import { Avatar, Button, ConfirmDialog, EmptyState } from '../ui'
import { AvatarStack, ProgressBar, ProjectStatusBadge, Segmented } from './bits'
import { ProjectBoard } from './ProjectBoard'
import { ProjectDialog } from './ProjectDialog'
import { TabDialog } from './TabDialog'

/** A custom tab: its projects as cards. */
export function ProjectsPage({ tab, onOpenProject, onTabDeleted }: {
  tab: Tab; onOpenProject: (p: Project) => void; onTabDeleted: () => void
}) {
  const { session } = useAuth()
  const me = session!.user.id
  const { clients, profiles } = useData()
  const { projects, tasks, members, deleteTab } = useProjects()
  const [creating, setCreating] = useState(false)
  const [editTab, setEditTab] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [status, setStatus] = useState<ProjectStatus | 'all' | 'mine'>('all')
  const [layout, setLayoutRaw] = useState<'board' | 'cards'>(() => {
    try { return localStorage.getItem(`ct-tab-layout-${tab.id}`) === 'cards' ? 'cards' : 'board' } catch { return 'board' }
  })
  const setLayout = (v: 'board' | 'cards') => {
    setLayoutRaw(v)
    try { localStorage.setItem(`ct-tab-layout-${tab.id}`, v) } catch { /* private mode */ }
  }

  const inTab = useMemo(() => projects.filter(p => p.tab_id === tab.id), [projects, tab.id])
  const isMine = (p: Project) => p.lead_id === me || p.created_by === me || members.some(m => m.project_id === p.id && m.user_id === me)
  const shown = inTab.filter(p => status === 'all' ? true : status === 'mine' ? isMine(p) : p.status === status)
  const Icon = tabIcon(tab.icon)
  const canDeleteTab = !tab.created_by || tab.created_by === me

  return (
    <div className={cn('w-full px-4 py-5 sm:px-6',
      layout === 'board' ? 'flex min-h-0 flex-1 flex-col gap-4' : 'space-y-4')}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex size-9 items-center justify-center rounded-xl bg-accent-soft text-accent"><Icon className="size-4.5" /></span>
        <div className="mr-auto">
          <h1 className="text-lg font-semibold tracking-tight">{tab.name}</h1>
          <p className="text-xs text-muted">{inTab.length} project{inTab.length === 1 ? '' : 's'}{tab.created_by && ` · tab by ${displayName(profiles.get(tab.created_by))}`}</p>
        </div>
        <Button variant="ghost" size="icon" aria-label="Edit tab" onClick={() => setEditTab(true)}><Pencil className="size-4" /></Button>
        {canDeleteTab && (
          <Button variant="ghost" size="icon" aria-label="Delete tab" className="hover:bg-rose-500/10 hover:text-rose-600" onClick={() => setConfirmDelete(true)}>
            <Trash2 className="size-4" />
          </Button>
        )}
        <Button variant="primary" onClick={() => setCreating(true)}><Plus className="size-4" />New project</Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex items-center gap-0.5 rounded-lg border border-line bg-surface-2 p-0.5" role="group" aria-label="Layout">
          {([['board', 'Board', SquareKanban], ['cards', 'Cards', LayoutGrid]] as const).map(([id, label, LIcon]) => (
            <button key={id} type="button" onClick={() => setLayout(id)} aria-pressed={layout === id}
              className={cn('flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-all',
                layout === id ? 'bg-surface text-fg shadow-card ring-1 ring-line' : 'text-muted hover:text-fg')}>
              <LIcon className="size-3.5" />{label}
            </button>
          ))}
        </div>
      {inTab.length > 0 && (
        <Segmented value={status} onChange={setStatus} options={[
          { id: 'all', label: 'All', count: inTab.length },
          { id: 'mine', label: 'Mine', count: inTab.filter(isMine).length },
          ...PROJECT_STATUSES.map(s => ({ id: s.id, label: s.label, count: inTab.filter(p => p.status === s.id).length })),
        ]} />
      )}
      </div>

      {layout === 'board' ? (
        <ProjectBoard tab={tab} projects={shown} onOpen={onOpenProject} />
      ) : !inTab.length ? (
        <div className="rounded-2xl border border-dashed border-line bg-surface">
          <EmptyState icon={FolderPlus} title={`No projects in ${tab.name} yet`} className="py-14">
            Create a project to track who's responsible, its tasks, linked clients and weekly goals.
            <div className="mt-3"><Button variant="primary" onClick={() => setCreating(true)}><Plus className="size-4" />New project</Button></div>
          </EmptyState>
        </div>
      ) : (
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(100%,20rem),1fr))]">
          {shown.map(p => {
            const ts = tasks.filter(t => t.project_id === p.id)
            const prog = projectProgress(ts)
            const cs = clients.filter(c => c.project_id === p.id)
            const won = cs.filter(c => c.status === 'closed').length
            const overdue = ts.filter(t => t.status !== 'done' && t.due_on && t.due_on < todayISO()).length
            const myOpen = ts.filter(t => t.assignee_id === me && t.status !== 'done').length
            const team = [...new Set([p.lead_id, ...members.filter(m => m.project_id === p.id).map(m => m.user_id)].filter(Boolean) as string[])]
            const lead = p.lead_id ? profiles.get(p.lead_id) : null
            return (
              <button key={p.id} type="button" onClick={() => onOpenProject(p)}
                className="group relative flex flex-col overflow-hidden rounded-2xl border border-line bg-surface p-4 text-left shadow-card transition hover:-translate-y-px hover:border-line-strong hover:shadow-pop">
                <span className="absolute inset-x-0 top-0 h-1" style={{ background: p.color }} />
                <div className="flex items-start gap-2">
                  <h2 className="min-w-0 flex-1 truncate font-semibold group-hover:text-accent">{p.name}</h2>
                  <ProjectStatusBadge status={p.status} />
                </div>
                <p className="mt-1 line-clamp-2 min-h-10 text-xs text-muted">{p.description || 'No description'}</p>

                <div className="mt-3 mb-1 flex items-center justify-between text-xs">
                  <span className="text-muted">Progress</span>
                  <span className="font-semibold tabular-nums">{prog.pct}%</span>
                </div>
                <ProgressBar value={prog.done} max={Math.max(1, prog.total)} tone={prog.pct === 100 ? 'emerald' : 'accent'} />

                <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                  <Mini icon={ListChecks} label="Tasks" value={`${prog.done}/${prog.total}`} />
                  <Mini icon={Users} label="Clients" value={won ? `${cs.length} · ${won} won` : `${cs.length}`} />
                  <Mini icon={AlarmClock} label="Overdue" value={`${overdue}`} warn={overdue > 0} />
                </div>

                <div className="mt-3 flex items-center gap-2 border-t border-line pt-3 text-xs text-muted">
                  {lead ? <><Avatar profile={lead} size="xs" className="ring-0" /><span className="truncate">{displayName(lead)}</span></> : <span>No lead</span>}
                  {myOpen > 0 && <span className="rounded-md bg-accent-soft px-1.5 py-0.5 font-medium text-accent">{myOpen} for you</span>}
                  <span className="ml-auto flex items-center gap-2">
                    {p.due_on && <span className={cn(p.status !== 'completed' && p.due_on < todayISO() && 'text-rose-600 dark:text-rose-400')}>{formatDate(p.due_on)}</span>}
                    <AvatarStack people={team.map(id => profiles.get(id))} />
                  </span>
                </div>
              </button>
            )
          })}
          {!shown.length && <p className="text-sm text-muted">No projects match this filter.</p>}
        </div>
      )}

      <ProjectDialog open={creating} tabId={tab.id} onClose={() => setCreating(false)} onCreated={onOpenProject} />
      <TabDialog open={editTab} tab={tab} onClose={() => setEditTab(false)} />
      <ConfirmDialog open={confirmDelete} onClose={() => setConfirmDelete(false)}
        onConfirm={async () => { if (await deleteTab(tab.id)) onTabDeleted() }}
        title={`Delete the “${tab.name}” tab?`}
        description={inTab.length ? 'This tab still has projects. Move them to another tab or delete them first.' : 'The tab is removed for the whole team.'} />
    </div>
  )
}

function Mini({ icon: Icon, label, value, warn }: { icon: typeof Users; label: string; value: string; warn?: boolean }) {
  return (
    <div className="rounded-lg bg-surface-2/60 px-2 py-1.5">
      <div className="flex items-center gap-1 text-[10px] text-subtle"><Icon className="size-3" />{label}</div>
      <div className={cn('font-semibold tabular-nums', warn && 'text-rose-600 dark:text-rose-400')}>{value}</div>
    </div>
  )
}
