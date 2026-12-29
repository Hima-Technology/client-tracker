import { Target } from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import { useData } from '@/hooks/useData'
import { useProjects } from '@/hooks/useProjects'
import { useGoalStats } from '@/hooks/useProjectInsights'
import { METRICS } from '@/lib/projects'
import { cn } from '@/lib/utils'
import { ProgressBar } from './bits'

/** "Your week": your own progress on the company's per-person team goals, e.g. 7/10 contacted. */
export function MyWeek() {
  const { session } = useAuth()
  const me = session!.user.id
  const { clients } = useData()
  const { goals, tasks } = useProjects()
  const personal = goals.filter(g => g.project_id === null && g.scope === 'person')
  const stats = useGoalStats(null, 1, [clients, tasks])
  if (!personal.length) return null

  const week = stats.weeks[0]
  const daysLeft = 7 - ((new Date().getDay() + 6) % 7) - 1

  return (
    <section className="rounded-2xl border border-line bg-surface p-4 shadow-card">
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
        <Target className="size-4 text-muted" />Your week
        <span className="text-xs font-normal text-muted">· {daysLeft ? `${daysLeft} day${daysLeft === 1 ? '' : 's'} left after today` : 'last day'}</span>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
        {personal.map(g => {
          const n = stats.get(week, g.metric, 'all').get(me) ?? 0
          const done = n >= g.target
          return (
            <div key={g.id}>
              <div className="mb-1.5 flex items-baseline justify-between gap-2 text-sm">
                <span className="truncate">{g.title}</span>
                <span className={cn('shrink-0 tabular-nums', done ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted')}>
                  <b className="text-fg">{n}</b>/{g.target} {METRICS[g.metric].unit}{done && ' ✓'}
                </span>
              </div>
              <ProgressBar value={n} max={g.max_target ?? g.target} tone={done ? 'emerald' : 'accent'} />
              {!done && <p className="mt-1 text-xs text-muted">{g.target - n} to go</p>}
            </div>
          )
        })}
      </div>
    </section>
  )
}
