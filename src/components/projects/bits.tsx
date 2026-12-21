import type { Profile, ProjectStatus } from '@/lib/types'
import { PROJECT_STATUS } from '@/lib/projects'
import { cn } from '@/lib/utils'
import { Avatar } from '../ui'

export function ProjectStatusBadge({ status, className }: { status: ProjectStatus; className?: string }) {
  const s = PROJECT_STATUS[status]
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset', s.cls, className)}>
      <s.icon className="size-3" strokeWidth={2.25} />
      {s.label}
    </span>
  )
}

/** Bar with an optional marker (e.g. the minimum of a "1–6" range goal). */
export function ProgressBar({ value, max, marker, tone = 'accent', className }: {
  value: number; max: number; marker?: number; tone?: 'accent' | 'emerald' | 'amber' | 'rose'; className?: string
}) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0
  const fill = { accent: 'bg-accent', emerald: 'bg-emerald-500', amber: 'bg-amber-500', rose: 'bg-rose-500' }[tone]
  return (
    <div className={cn('relative h-2 overflow-hidden rounded-full bg-surface-2', className)}
      role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max}>
      <div className={cn('h-full rounded-full transition-[width] duration-500', fill)} style={{ width: `${pct}%` }} />
      {marker != null && max > 0 && marker < max && (
        <span className="absolute inset-y-0 w-0.5 bg-fg/40" style={{ left: `${(marker / max) * 100}%` }} />
      )}
    </div>
  )
}

export function AvatarStack({ people, max = 4 }: { people: (Profile | undefined)[]; max?: number }) {
  const shown = people.filter(Boolean).slice(0, max) as Profile[]
  const extra = people.filter(Boolean).length - shown.length
  return (
    <span className="flex -space-x-1.5">
      {shown.map(p => <Avatar key={p.id} profile={p} size="sm" />)}
      {extra > 0 && (
        <span className="inline-flex size-6 items-center justify-center rounded-full bg-surface-2 text-[10px] font-semibold text-muted ring-2 ring-surface">
          +{extra}
        </span>
      )}
    </span>
  )
}

export function Segmented<T extends string>({ value, onChange, options, className }: {
  value: T; onChange: (v: T) => void; options: { id: T; label: string; count?: number }[]; className?: string
}) {
  return (
    <div className={cn('inline-flex items-center gap-0.5 rounded-lg border border-line bg-surface-2 p-0.5', className)}>
      {options.map(o => (
        <button key={o.id} type="button" onClick={() => onChange(o.id)} aria-pressed={o.id === value}
          className={cn('flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-all',
            o.id === value ? 'bg-surface text-fg shadow-card ring-1 ring-line' : 'text-muted hover:text-fg')}>
          {o.label}
          {o.count != null && <span className="font-mono text-[10px] text-subtle">{o.count}</span>}
        </button>
      ))}
    </div>
  )
}
