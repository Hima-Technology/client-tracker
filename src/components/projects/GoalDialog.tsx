import { useEffect, useState, type FormEvent } from 'react'
import { Trash2 } from 'lucide-react'
import { useProjects } from '@/hooks/useProjects'
import { GOAL_PRESETS, METRICS, TEAM_GOAL_PRESETS } from '@/lib/projects'
import type { Goal, GoalInput, GoalMetric } from '@/lib/types'
import { cn } from '@/lib/utils'
import { Button, Dialog, Field, Input, Select } from '../ui'
import { Segmented } from './bits'

const EMPTY: GoalInput = { title: '', metric: 'clients_contacted', scope: 'person', counts: 'all', target: 20, max_target: null }

/** The team writes the goal; progress is tracked automatically from pipeline activity and tasks. */
export function GoalDialog({ open, projectId, goal, onClose }: {
  /** null = a company-wide team goal. */
  open: boolean; projectId: string | null; goal?: Goal | null; onClose: () => void
}) {
  const team = projectId === null
  const presets = team ? TEAM_GOAL_PRESETS : GOAL_PRESETS
  const { createGoal, updateGoal, deleteGoal } = useProjects()
  const [form, setForm] = useState<GoalInput>(EMPTY)
  const [range, setRange] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    const g = goal ? { title: goal.title, metric: goal.metric, scope: goal.scope, counts: goal.counts, target: goal.target, max_target: goal.max_target } : EMPTY
    setForm(g)
    setRange(g.max_target != null)
  }, [open, goal?.id])

  const set = <K extends keyof GoalInput>(k: K, v: GoalInput[K]) => setForm(f => ({ ...f, [k]: v }))
  const autoTitle = () => {
    const m = METRICS[form.metric]
    const n = range && form.max_target ? `${form.target}–${form.max_target}` : `${form.target}`
    return `${n} ${m.unit}${form.scope === 'person' ? ' each' : ' as a team'}, ${team ? 'every' : 'per'} week`
  }
  const valid = form.target > 0 && (!range || (form.max_target ?? 0) >= form.target)

  async function submit(e?: FormEvent) {
    e?.preventDefault()
    if (!valid) return
    setBusy(true)
    const data: GoalInput = { ...form, title: form.title.trim() || autoTitle(), max_target: range ? form.max_target : null,
      counts: team ? 'all' : form.counts }
    const ok = goal ? await updateGoal(goal.id, data) : await createGoal(projectId, data)
    setBusy(false)
    if (ok) onClose()
  }

  return (
    <Dialog open={open} onClose={onClose} title={goal ? (team ? 'Edit team goal' : 'Edit goal') : (team ? 'New team goal' : 'New weekly goal')} className="max-w-lg"
      description={team
        ? 'For the whole company. It repeats every week (Monday–Sunday) and is counted automatically from the pipeline.'
        : 'Write the target; progress is counted automatically every week.'}
      footer={<>
        {goal && (
          <Button variant="ghost" className="mr-auto hover:bg-rose-500/10 hover:text-rose-600"
            onClick={async () => { if (await deleteGoal(goal.id)) onClose() }}>
            <Trash2 className="size-4" /> Delete
          </Button>
        )}
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" loading={busy} disabled={!valid} onClick={() => submit()}>{goal ? 'Save' : 'Add goal'}</Button>
      </>}>
      <form onSubmit={submit} className="space-y-4">
        {!goal && (
          <div>
            <p className="mb-1.5 text-xs font-medium text-muted">Quick start</p>
            <div className="grid gap-1.5">
              {presets.map(({ icon: Icon, ...p }) => (
                <button key={p.title} type="button" onClick={() => { setForm(p); setRange(p.max_target != null) }}
                  className={cn('flex items-center gap-2.5 rounded-lg border px-3 py-2 text-left text-sm transition-colors',
                    form.title === p.title ? 'border-accent bg-accent-soft' : 'border-line hover:border-line-strong hover:bg-surface-2')}>
                  <Icon className="size-4 text-muted" />{p.title}
                </button>
              ))}
            </div>
          </div>
        )}

        <Field label="What counts" htmlFor="g-metric" hint={METRICS[form.metric].hint}>
          <Select id="g-metric" value={form.metric} onChange={e => set('metric', e.target.value as GoalMetric)}>
            {Object.entries(METRICS).map(([id, m]) => <option key={id} value={id}>{m.label}</option>)}
          </Select>
        </Field>

        <div className={cn('grid gap-4', !team && 'sm:grid-cols-2')}>
          <Field label="Who has to hit it" hint={team && form.scope === 'person' ? 'Every active team member gets this target.' : undefined}>
            <Segmented value={form.scope} onChange={v => set('scope', v)}
              options={[{ id: 'person', label: 'Each person' }, { id: 'team', label: 'Whole team' }]} />
          </Field>
          {!team && (
            <Field label="Count clients from" hint={form.metric === 'tasks_done' ? 'Tasks: this project, or all projects.' : undefined}>
              <Segmented value={form.counts} onChange={v => set('counts', v)}
                options={[{ id: 'all', label: 'Whole pipeline' }, { id: 'project', label: 'This project' }]} />
            </Field>
          )}
        </div>

        <div className="grid grid-cols-2 gap-4">
          <Field label={range ? 'At least (per week)' : 'Target per week'} htmlFor="g-target">
            <Input id="g-target" type="number" min={1} value={form.target} onChange={e => set('target', Math.max(0, Number(e.target.value)))} />
          </Field>
          <Field label="Stretch (up to)" htmlFor="g-max">
            {range ? (
              <Input id="g-max" type="number" min={form.target} value={form.max_target ?? ''}
                onChange={e => set('max_target', e.target.value ? Number(e.target.value) : null)} />
            ) : (
              <Button className="w-full" onClick={() => { setRange(true); set('max_target', Math.max(form.target * 2, form.target + 1)) }}>Add a range</Button>
            )}
          </Field>
        </div>

        <Field label="Name (optional)" htmlFor="g-title">
          <Input id="g-title" value={form.title} onChange={e => set('title', e.target.value)} placeholder={autoTitle()} />
        </Field>
      </form>
    </Dialog>
  )
}
