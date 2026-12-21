import { useEffect, useState, type FormEvent } from 'react'
import { Check } from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import { useData } from '@/hooks/useData'
import { useProjects } from '@/hooks/useProjects'
import { PROJECT_COLORS, PROJECT_STATUSES } from '@/lib/projects'
import type { Project, ProjectInput } from '@/lib/types'
import { cn, displayName } from '@/lib/utils'
import { Avatar, Button, Dialog, Field, Input, Select, Textarea } from '../ui'

/** Create a project in a tab, or edit one (details, lead, members). */
export function ProjectDialog({ open, tabId, project, defaultStageId, onClose, onCreated }: {
  open: boolean; tabId: string; project?: Project | null; defaultStageId?: string | null
  onClose: () => void; onCreated?: (p: Project) => void
}) {
  const { session } = useAuth()
  const me = session!.user.id
  const { profiles } = useData()
  const { tabs, stages, members, createProject, updateProject } = useProjects()
  const [form, setForm] = useState<ProjectInput>(blank(tabId, me))
  const [team, setTeam] = useState<string[]>([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    if (project) {
      const { tab_id, name, description, status, color, lead_id, start_on, due_on, stage_id } = project
      setForm({ tab_id, name, description, status, color, lead_id, start_on, due_on, stage_id })
      setTeam(members.filter(m => m.project_id === project.id).map(m => m.user_id))
    } else {
      setForm({ ...blank(tabId, me), stage_id: defaultStageId ?? null })
      setTeam([])
    }
    // Only when opening, so live updates don't overwrite what is being typed.
  }, [open, project?.id])

  const set = <K extends keyof ProjectInput>(k: K, v: ProjectInput[K]) => setForm(f => ({ ...f, [k]: v }))
  const people = [...profiles.values()].filter(p => p.is_active || team.includes(p.id) || p.id === form.lead_id)

  async function submit(e?: FormEvent) {
    e?.preventDefault()
    if (!form.name.trim()) return
    setBusy(true)
    const data = { ...form, name: form.name.trim(), description: form.description.trim() }
    if (project) {
      const changed = Object.fromEntries(
        Object.entries(data).filter(([k, v]) => project[k as keyof ProjectInput] !== v),
      ) as Partial<ProjectInput>
      if (await updateProject(project.id, changed, team)) onClose()
    } else {
      const p = await createProject(data, team)
      if (p) { onCreated?.(p); onClose() }
    }
    setBusy(false)
  }

  return (
    <Dialog open={open} onClose={onClose} title={project ? 'Edit project' : 'New project'} className="max-w-lg"
      footer={<>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" loading={busy} disabled={!form.name.trim()} onClick={() => submit()}>
          {project ? 'Save' : 'Create project'}
        </Button>
      </>}>
      <form onSubmit={submit} className="scroll-thin -mx-1 grid max-h-[65dvh] gap-4 overflow-y-auto px-1 sm:grid-cols-2">
        <Field label="Project name *" htmlFor="p-name" className="sm:col-span-2">
          <Input id="p-name" autoFocus value={form.name} onChange={e => set('name', e.target.value)} placeholder="e.g. Hima AI chatbot for NGOs" />
        </Field>
        <Field label="What is it? (goal, scope)" htmlFor="p-desc" className="sm:col-span-2">
          <Textarea id="p-desc" value={form.description} onChange={e => set('description', e.target.value)}
            placeholder="What we're building, who it's for, what success looks like…" />
        </Field>

        <Field label="Responsible (lead)" htmlFor="p-lead" hint="The lead and the creator can assign anyone's tasks.">
          <Select id="p-lead" value={form.lead_id ?? ''} onChange={e => set('lead_id', e.target.value || null)}>
            <option value="">No lead</option>
            {people.map(p => <option key={p.id} value={p.id}>{displayName(p)}{p.id === me ? ' (you)' : ''}</option>)}
          </Select>
        </Field>
        <Field label="Status" htmlFor="p-status">
          <Select id="p-status" value={form.status} onChange={e => set('status', e.target.value as ProjectInput['status'])}>
            {PROJECT_STATUSES.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
          </Select>
        </Field>

        <Field label="Start" htmlFor="p-start">
          <Input id="p-start" type="date" value={form.start_on ?? ''} onChange={e => set('start_on', e.target.value || null)} />
        </Field>
        <Field label="Target date" htmlFor="p-due">
          <Input id="p-due" type="date" value={form.due_on ?? ''} onChange={e => set('due_on', e.target.value || null)} />
        </Field>

        <Field label="Board column" htmlFor="p-stage" className={project && tabs.length > 1 ? '' : 'sm:col-span-2'}>
          <Select id="p-stage" value={form.stage_id ?? ''} onChange={e => set('stage_id', e.target.value || null)}>
            <option value="">No column</option>
            {stages.filter(s => s.tab_id === form.tab_id).sort((a, b) => a.position - b.position)
              .map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </Field>
        {project && tabs.length > 1 && (
          <Field label="Tab" htmlFor="p-tab">
            <Select id="p-tab" value={form.tab_id} onChange={e => setForm(f => ({ ...f, tab_id: e.target.value, stage_id: null }))}>
              {tabs.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </Select>
          </Field>
        )}

        <Field label="Colour" className="sm:col-span-2">
          <div className="flex flex-wrap gap-2">
            {PROJECT_COLORS.map(c => (
              <button key={c} type="button" onClick={() => set('color', c)} aria-label={`Colour ${c}`} aria-pressed={form.color === c}
                className={cn('flex size-7 items-center justify-center rounded-full ring-offset-2 ring-offset-surface transition', form.color === c && 'ring-2 ring-fg/40')}
                style={{ background: c }}>
                {form.color === c && <Check className="size-3.5 text-white" />}
              </button>
            ))}
          </div>
        </Field>

        <Field label={`Team members (${team.length})`} className="sm:col-span-2" hint="Members are counted in per-person goals and can edit goals.">
          <div className="flex flex-wrap gap-1.5">
            {people.map(p => {
              const on = team.includes(p.id)
              return (
                <button key={p.id} type="button" aria-pressed={on}
                  onClick={() => setTeam(t => (on ? t.filter(x => x !== p.id) : [...t, p.id]))}
                  className={cn('flex items-center gap-1.5 rounded-full border py-0.5 pr-2.5 pl-0.5 text-xs transition-colors',
                    on ? 'border-accent bg-accent-soft text-fg' : 'border-line text-muted hover:border-line-strong hover:text-fg')}>
                  <Avatar profile={p} size="xs" className="ring-0" />
                  {displayName(p)}
                  {on && <Check className="size-3 text-accent" />}
                </button>
              )
            })}
          </div>
        </Field>
      </form>
    </Dialog>
  )
}

const blank = (tabId: string, me: string): ProjectInput => ({
  tab_id: tabId, name: '', description: '', status: 'active', color: PROJECT_COLORS[0], lead_id: me, start_on: null, due_on: null, stage_id: null,
})
