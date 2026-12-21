import { useEffect, useState, type FormEvent } from 'react'
import { Lock, Trash2 } from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import { useData } from '@/hooks/useData'
import { useProjects } from '@/hooks/useProjects'
import { PRIORITIES, TASK_STATUSES, canAssignTask } from '@/lib/projects'
import type { Client, Project, Task, TaskInput, TaskStatus } from '@/lib/types'
import { cn, displayName, formatDate, timeAgo, todayISO } from '@/lib/utils'
import { Button, ConfirmDialog, Dialog, Field, Input, Select, Textarea } from '../ui'

const EMPTY: TaskInput = { title: '', description: '', status: 'todo', priority: 2, assignee_id: null, due_on: null }

const QUICK_DUE = [
  { label: 'Today', days: 0 },
  { label: 'Tomorrow', days: 1 },
  { label: 'In 3 days', days: 3 },
  { label: 'Next week', days: 7 },
]

/**
 * Create or edit a task in a project or on a client.
 * Anyone can create; assigning is for the task's creator, the project lead/creator, or the client's owner.
 */
export function TaskDialog({ open, project, client, task, defaultColumnId, onClose }: {
  open: boolean; project?: Project | null; client?: Client | null; task?: Task | null; defaultColumnId?: string; onClose: () => void
}) {
  const { session } = useAuth()
  const me = session!.user.id
  const { profiles } = useData()
  const { members, columns: allColumns, createTask, createClientTask, updateTask, deleteTask } = useProjects()
  const columns = project ? allColumns.filter(c => c.project_id === project.id).sort((a, b) => a.position - b.position) : []
  const [form, setForm] = useState<TaskInput>(EMPTY)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)

  useEffect(() => {
    if (!open) return
    const firstCol = defaultColumnId ?? columns[0]?.id
    setForm(task
      ? { title: task.title, description: task.description, status: task.status, priority: task.priority, assignee_id: task.assignee_id, due_on: task.due_on, column_id: task.column_id }
      : { ...EMPTY, column_id: firstCol ?? null, status: columns.find(c => c.id === firstCol)?.kind ?? 'todo' })
  }, [open, task?.id])

  const set = <K extends keyof TaskInput>(k: K, v: TaskInput[K]) => setForm(f => ({ ...f, [k]: v }))
  const mayAssign = project
    ? canAssignTask(project, task ?? null, me)
    : !task || task.created_by === me || client?.owner_id === me

  // The people closest to the work first, then everyone else on the team.
  const close = new Set(project
    ? [project.lead_id, project.created_by, ...members.filter(m => m.project_id === project.id).map(m => m.user_id)]
    : [client?.owner_id])
  const people = [...profiles.values()]
    .filter(p => p.is_active || p.id === form.assignee_id)
    .sort((a, b) => Number(close.has(b.id)) - Number(close.has(a.id)))

  async function submit(e?: FormEvent) {
    e?.preventDefault()
    if (!form.title.trim()) return
    setBusy(true)
    const data = { ...form, title: form.title.trim(), description: form.description.trim() }
    if (task) {
      const changed = Object.fromEntries(Object.entries(data).filter(([k, v]) => task[k as keyof TaskInput] !== v)) as Partial<TaskInput>
      if (!Object.keys(changed).length || await updateTask(task.id, changed)) onClose()
    } else if (project ? await createTask(project.id, data) : client ? await createClientTask(client.id, data) : null) {
      onClose()
    }
    setBusy(false)
  }

  const assigneeName = form.assignee_id ? displayName(profiles.get(form.assignee_id)) : 'Unassigned'
  const where = project?.name ?? client?.name ?? ''

  return (
    <Dialog open={open} onClose={onClose} title={task ? 'Task' : 'New task'} className="max-w-lg"
      description={task ? (
        <>{where} · created by {displayName(task.created_by ? profiles.get(task.created_by) : null)} {timeAgo(task.created_at)}
          {task.completed_at && <> · done {formatDate(task.completed_at)}</>}</>
      ) : where}
      footer={<>
        {task && (
          <Button variant="ghost" className="mr-auto hover:bg-rose-500/10 hover:text-rose-600" onClick={() => setConfirm(true)}>
            <Trash2 className="size-4" /> Delete
          </Button>
        )}
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" loading={busy} disabled={!form.title.trim()} onClick={() => submit()}>{task ? 'Save' : 'Add task'}</Button>
      </>}>
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Task *" htmlFor="t-title" className="sm:col-span-2">
          <Input id="t-title" autoFocus value={form.title} onChange={e => set('title', e.target.value)}
            placeholder={client && !project ? 'e.g. Record an intro video for them' : 'e.g. Contact 20 NGOs in Stone Town'} />
        </Field>
        <Field label="Details" htmlFor="t-desc" className="sm:col-span-2">
          <Textarea id="t-desc" value={form.description} onChange={e => set('description', e.target.value)} placeholder="What done looks like, links, notes…" />
        </Field>

        <Field label="Assigned to" htmlFor="t-assignee"
          hint={mayAssign ? 'They get a notification.' : (
            <span className="flex items-center gap-1"><Lock className="size-3" />
              {project ? 'Only the project lead, project creator or task creator can assign.' : 'Only the task creator or the client’s owner can assign.'}
            </span>
          )}>
          {mayAssign ? (
            <Select id="t-assignee" value={form.assignee_id ?? ''} onChange={e => set('assignee_id', e.target.value || null)}>
              <option value="">Unassigned</option>
              {people.map(p => (
                <option key={p.id} value={p.id}>
                  {displayName(p)}{p.id === me ? ' (you)' : ''}{project && !close.has(p.id) ? ' · not on project' : ''}{!project && p.id === client?.owner_id ? ' · owner' : ''}
                </option>
              ))}
            </Select>
          ) : <Input id="t-assignee" value={assigneeName} disabled />}
        </Field>
        <Field label="Due" htmlFor="t-due">
          <Input id="t-due" type="date" value={form.due_on ?? ''} onChange={e => set('due_on', e.target.value || null)} />
        </Field>
        <div className="-mt-2 flex flex-wrap gap-1.5 sm:col-span-2 sm:justify-end">
          {QUICK_DUE.map(q => {
            const d = todayISO(q.days)
            return (
              <button key={q.days} type="button" onClick={() => set('due_on', d)}
                className={cn('rounded-md border px-2 py-1 text-xs transition-colors',
                  form.due_on === d ? 'border-accent bg-accent-soft text-accent' : 'border-line text-muted hover:border-line-strong hover:text-fg')}>
                {q.label}
              </button>
            )
          })}
        </div>

        {project ? (
          <Field label="Column" htmlFor="t-column">
            <Select id="t-column" value={form.column_id ?? ''} onChange={e => {
              const col = columns.find(c => c.id === e.target.value)
              setForm(f => ({ ...f, column_id: col?.id ?? null, status: col?.kind ?? f.status }))
            }}>
              {columns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
        ) : (
          <Field label="Status" htmlFor="t-status">
            <Select id="t-status" value={form.status} onChange={e => set('status', e.target.value as TaskStatus)}>
              {TASK_STATUSES.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
            </Select>
          </Field>
        )}
        <Field label="Priority" htmlFor="t-prio">
          <Select id="t-prio" value={form.priority} onChange={e => set('priority', Number(e.target.value) as TaskInput['priority'])}>
            {PRIORITIES.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
          </Select>
        </Field>
      </form>

      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)}
        onConfirm={async () => { if (task && await deleteTask(task.id)) onClose() }}
        title={`Delete “${task?.title}”?`}
        description={`It disappears from the task list, but a full copy stays in the ${project ? 'project log' : 'client’s history'} (who deleted it and when).`} />
    </Dialog>
  )
}
