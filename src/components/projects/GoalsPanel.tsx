import { useMemo, useState } from 'react'
import { BellRing, ChevronLeft, ChevronRight, Pencil, Plus, Target } from 'lucide-react'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import { useData } from '@/hooks/useData'
import { useProjects } from '@/hooks/useProjects'
import { useGoalStats } from '@/hooks/useProjectInsights'
import { METRICS } from '@/lib/projects'
import type { Goal, Project } from '@/lib/types'
import { addDays, cn, displayName, formatDate, weekStart } from '@/lib/utils'
import { Avatar, Button, EmptyState } from '../ui'
import { GoalDialog } from './GoalDialog'
import { ProgressBar } from './bits'

const WEEKS = 8

type Verdict = 'met' | 'stretch' | 'on_track' | 'behind' | 'missed'
const VERDICT: Record<Verdict, { label: string; cls: string; tone: 'emerald' | 'accent' | 'amber' | 'rose' }> = {
  stretch:  { label: 'Stretch hit', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300', tone: 'emerald' },
  met:      { label: 'Met',         cls: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300', tone: 'emerald' },
  on_track: { label: 'On track',    cls: 'bg-sky-500/10 text-sky-700 dark:text-sky-300',             tone: 'accent' },
  behind:   { label: 'Behind',      cls: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',       tone: 'amber' },
  missed:   { label: 'Missed',      cls: 'bg-rose-500/10 text-rose-700 dark:text-rose-300',          tone: 'rose' },
}

/** How far through the week we are (1 for past weeks). */
const weekElapsed = (offset: number) => {
  if (offset < 0) return 1
  const start = weekStart(0).getTime()
  return Math.min(1, Math.max(0.05, (Date.now() - start) / (7 * 86400e3)))
}

function verdict(n: number, g: Goal, elapsed: number): Verdict {
  if (g.max_target && n >= g.max_target) return 'stretch'
  if (n >= g.target) return 'met'
  if (elapsed >= 1) return 'missed'
  return n >= Math.floor(g.target * elapsed) ? 'on_track' : 'behind'
}

/** The project's people: lead, creator-if-member, and members. */
export function useProjectPeople(project: Project | undefined) {
  const { members } = useProjects()
  return useMemo(() => {
    if (!project) return []
    const ids = members.filter(m => m.project_id === project.id).map(m => m.user_id)
    if (project.lead_id && !ids.includes(project.lead_id)) ids.unshift(project.lead_id)
    return ids
  }, [members, project?.id, project?.lead_id])
}

/** Everyone active on the team, for company-wide goals. */
function useTeamPeople() {
  const { profiles } = useData()
  return useMemo(() => [...profiles.values()].filter(p => p.is_active).map(p => p.id), [profiles])
}

/**
 * Weekly goals that repeat every week. With a project: that project's goals.
 * Without one: the company's team goals, which only a super admin can change.
 */
export function GoalsPanel({ project, canEdit }: { project?: Project; canEdit: boolean }) {
  const { clients, profiles } = useData()
  const { goals, tasks } = useProjects()
  const projectPeople = useProjectPeople(project)
  const teamPeople = useTeamPeople()
  const people = project ? projectPeople : teamPeople
  const mine = goals.filter(g => g.project_id === (project?.id ?? null))
  const stats = useGoalStats(project?.id ?? null, WEEKS, [clients, tasks])
  const [offset, setOffset] = useState(0)
  const [editing, setEditing] = useState<Goal | 'new' | null>(null)

  const week = stats.weeks[WEEKS - 1 + offset]
  const elapsed = weekElapsed(offset)
  const ws = weekStart(offset)

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Target className="size-4 text-muted" />{project ? 'Weekly goals' : 'Team goals'}
          {!project && <span className="text-xs font-normal text-muted">· repeat every week, Monday to Sunday</span>}
        </h3>
        <div className="ml-auto flex items-center gap-1">
          <Button size="icon-sm" variant="ghost" aria-label="Previous week" disabled={offset <= -(WEEKS - 1)} onClick={() => setOffset(o => o - 1)}>
            <ChevronLeft className="size-4" />
          </Button>
          <span className="min-w-36 text-center text-xs font-medium text-muted tabular-nums">
            {offset === 0 ? 'This week' : offset === -1 ? 'Last week' : 'Week of'} · {formatDate(ws.toISOString())} – {formatDate(addDays(ws, 6).toISOString())}
          </span>
          <Button size="icon-sm" variant="ghost" aria-label="Next week" disabled={offset >= 0} onClick={() => setOffset(o => o + 1)}>
            <ChevronRight className="size-4" />
          </Button>
          {canEdit && !project && mine.some(g => g.scope === 'person') && <RemindButton />}
          {canEdit && <Button size="sm" variant="primary" className="ml-2" onClick={() => setEditing('new')}><Plus className="size-3.5" />Goal</Button>}
        </div>
      </div>

      {!mine.length ? (
        <div className="rounded-2xl border border-dashed border-line bg-surface">
          <EmptyState icon={Target} title={project ? 'No goals yet' : 'No team goals yet'} className="py-8">
            {project
              ? <>Write what the team should achieve each week, e.g. <em>20 potential clients contacted each</em>, <em>60 as a team</em>, or <em>1–6 customers won</em>. Progress is tracked automatically.</>
              : canEdit
                ? <>Set targets for the whole company, e.g. <em>30 potential clients contacted as a team</em> and <em>10 each</em>. They repeat every week and are counted automatically.</>
                : <>A super admin hasn't set team goals yet.</>}
            {canEdit && <div className="mt-3"><Button variant="primary" size="sm" onClick={() => setEditing('new')}><Plus className="size-3.5" />Add a goal</Button></div>}
          </EmptyState>
        </div>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
          {mine.map(g => {
            const counts = (w: string) => stats.get(w, g.metric, g.counts)
            const c = counts(week)
            const ceiling = g.max_target ?? g.target
            const m = METRICS[g.metric]
            const total = [...c.values()].reduce((a, b) => a + b, 0)

            // Per-person goals: everyone on the project; team goals: the sum.
            const rows = g.scope === 'person'
              ? people.map(id => ({ id, n: c.get(id) ?? 0 }))
              : []
            const hitPeople = rows.filter(r => r.n >= g.target).length
            const headline = g.scope === 'team' ? verdict(total, g, elapsed)
              : !rows.length ? null
                : hitPeople === rows.length ? 'met' as const
                  : verdict(Math.min(...rows.map(r => r.n)), g, elapsed)

            const history = stats.weeks.map(w => {
              const cc = counts(w)
              if (g.scope === 'team') {
                const t = [...cc.values()].reduce((a, b) => a + b, 0)
                return { w, value: t, hit: t >= g.target, max: ceiling }
              }
              const hits = people.filter(id => (cc.get(id) ?? 0) >= g.target).length
              return { w, value: hits, hit: !!people.length && hits === people.length, max: Math.max(1, people.length) }
            })

            return (
              <article key={g.id} className="rounded-2xl border border-line bg-surface p-4 shadow-card">
                <header className="mb-3 flex items-start gap-3">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent"><m.icon className="size-4" /></span>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium leading-snug">{g.title}</p>
                    <p className="text-xs text-muted">
                      {m.label} · {g.scope === 'person' ? 'each person' : 'whole team'}{project ? ` · ${g.counts === 'project' ? 'this project' : 'whole pipeline'}` : ' · every week'}
                    </p>
                  </div>
                  {headline && <span className={cn('rounded-md px-1.5 py-0.5 text-[11px] font-semibold', VERDICT[headline].cls)}>{VERDICT[headline].label}</span>}
                  {canEdit && (
                    <Button size="icon-sm" variant="ghost" aria-label="Edit goal" onClick={() => setEditing(g)}><Pencil className="size-3.5" /></Button>
                  )}
                </header>

                {g.scope === 'team' ? (
                  <div>
                    <div className="mb-1.5 flex items-baseline justify-between">
                      <span className="text-2xl font-semibold tabular-nums">{total}</span>
                      <span className="text-xs text-muted">target {g.target}{g.max_target ? `–${g.max_target}` : ''} {m.unit}</span>
                    </div>
                    <ProgressBar value={total} max={ceiling} marker={g.max_target ? g.target : undefined} tone={headline ? VERDICT[headline].tone : 'accent'} />
                  </div>
                ) : rows.length ? (
                  <ul className="space-y-2">
                    {rows.sort((a, b) => b.n - a.n).map(r => {
                      const v = verdict(r.n, g, elapsed)
                      return (
                        <li key={r.id} className="grid grid-cols-[minmax(0,7rem)_1fr_auto] items-center gap-2.5 text-sm">
                          <span className="flex min-w-0 items-center gap-1.5">
                            <Avatar profile={profiles.get(r.id)} size="xs" className="ring-0" />
                            <span className="truncate">{displayName(profiles.get(r.id))}</span>
                          </span>
                          <ProgressBar value={r.n} max={ceiling} marker={g.max_target ? g.target : undefined} tone={VERDICT[v].tone} />
                          <span className="w-12 text-right text-xs tabular-nums"><b className="text-fg">{r.n}</b><span className="text-subtle">/{g.target}</span></span>
                        </li>
                      )
                    })}
                    <li className="pt-1 text-xs text-muted">{hitPeople} of {rows.length} hit the target · team total {total}</li>
                  </ul>
                ) : (
                  <p className="text-sm text-muted">{project ? 'Add a lead or members to the project to track this per person.' : 'No active team members yet.'}</p>
                )}

                <div className="mt-4 flex items-end gap-1" aria-label="Last 8 weeks">
                  {history.map((h, i) => (
                    <div key={h.w} className="flex flex-1 flex-col items-center gap-1" title={`Week of ${formatDate(h.w)}: ${h.value}${g.scope === 'person' ? ' people hit it' : ''}`}>
                      <div className="flex h-8 w-full items-end overflow-hidden rounded bg-surface-2">
                        <div className={cn('w-full rounded transition-[height]', h.hit ? 'bg-emerald-500/80' : 'bg-line-strong',
                          i === WEEKS - 1 + offset && 'ring-2 ring-accent ring-inset')}
                          style={{ height: `${Math.max(h.value ? 12 : 0, Math.min(100, (h.value / h.max) * 100))}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
                <p className="mt-1 text-[10px] text-subtle">Last {WEEKS} weeks · green = goal met</p>
              </article>
            )
          })}
        </div>
      )}

      <GoalDialog open={!!editing} projectId={project?.id ?? null} goal={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
    </section>
  )
}

/** Super admin: remind everyone below their weekly target now (also sent automatically Mon, Wed and Fri). */
function RemindButton() {
  const [busy, setBusy] = useState(false)
  async function remind() {
    setBusy(true)
    const { data, error } = await supabase.rpc('remind_team_now')
    setBusy(false)
    if (error) {
      toast.error('Could not send reminders', {
        description: /remind_team_now|schema cache/i.test(error.message)
          ? 'Run the reminders script (20261230000000_goal_reminders.sql) in Supabase first.' : error.message,
      })
      return
    }
    const n = data as number
    toast.success(n ? `Reminded ${n} ${n === 1 ? 'person' : 'people'}` : 'Nobody to remind',
      { description: n ? 'Everyone below target got a notification.' : 'Everyone has hit the target, or was already reminded today.' })
  }
  return (
    <Button size="sm" className="ml-2" loading={busy} onClick={remind} title="Also sent automatically on Monday, Wednesday and Friday morning">
      <BellRing className="size-3.5" />Remind everyone
    </Button>
  )
}
