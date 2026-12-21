import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  DndContext, DragOverlay, KeyboardSensor, PointerSensor, TouchSensor,
  useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent,
} from '@dnd-kit/core'
import { ArrowLeft, ArrowRight, Check, Columns3, ListChecks, MoreHorizontal, Pencil, Plus, Trash2, UserPlus } from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import { useData } from '@/hooks/useData'
import { useProjects } from '@/hooks/useProjects'
import { useDragScroll } from '@/hooks/useDragScroll'
import { PRIORITIES, TASK_STATUSES, canAssignTask } from '@/lib/projects'
import type { Project, Task, TaskColumn, TaskStatus } from '@/lib/types'
import { cn, followUpLabel, todayISO } from '@/lib/utils'
import { Avatar, Button, Dialog, EmptyState, Field, Input, Select } from '../ui'
import { Menu, MenuItem } from '../ui/Menu'
import { Segmented } from './bits'
import { TaskDialog } from './TaskDialog'

type TaskFilter = 'all' | 'mine' | 'unassigned' | 'created'

const KIND_HINT: Record<TaskStatus, string> = {
  todo: 'Not started',
  doing: 'Being worked on',
  done: 'Finished: counts as done for progress and goals',
}

export function TaskBoard({ project, tasks, canEditBoard, openTaskId, onTaskOpened }: {
  project: Project; tasks: Task[]; canEditBoard: boolean; openTaskId?: string | null; onTaskOpened?: () => void
}) {
  const { session } = useAuth()
  const me = session!.user.id
  const { columns: allColumns, updateTask } = useProjects()
  const panRef = useDragScroll<HTMLDivElement>()
  const [filter, setFilter] = useState<TaskFilter>('all')
  const [open, setOpen] = useState<Task | { new: true; columnId?: string } | null>(null)
  const [columnDialog, setColumnDialog] = useState<TaskColumn | 'new' | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)

  const columns = useMemo(
    () => allColumns.filter(c => c.project_id === project.id).sort((a, b) => a.position - b.position),
    [allColumns, project.id],
  )

  // A notification for a task asked us to open it.
  useEffect(() => {
    if (!openTaskId) return
    const t = tasks.find(x => x.id === openTaskId)
    if (t) setOpen(t)
    onTaskOpened?.()
  }, [openTaskId])

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space'] } }),
  )

  const shown = tasks.filter(t =>
    filter === 'mine' ? t.assignee_id === me : filter === 'unassigned' ? !t.assignee_id : filter === 'created' ? t.created_by === me : true)

  // Tasks whose column was removed elsewhere fall into the first column of their kind.
  const columnOf = (t: Task) =>
    columns.find(c => c.id === t.column_id)?.id ?? columns.find(c => c.kind === t.status)?.id ?? columns[0]?.id

  const onDragEnd = (e: DragEndEvent) => {
    setDragId(null)
    if (!e.over) return
    const task = tasks.find(t => t.id === e.active.id)
    const col = columns.find(c => c.id === e.over!.id)
    if (task && col && columnOf(task) !== col.id) updateTask(task.id, { column_id: col.id, status: col.kind })
  }

  const liveOpen = open && 'id' in open ? tasks.find(t => t.id === open.id) ?? null : null
  const dragging = dragId ? tasks.find(t => t.id === dragId) : null

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented value={filter} onChange={setFilter} options={[
          { id: 'all', label: 'All', count: tasks.length },
          { id: 'mine', label: 'Assigned to me', count: tasks.filter(t => t.assignee_id === me).length },
          { id: 'unassigned', label: 'Unassigned', count: tasks.filter(t => !t.assignee_id).length },
          { id: 'created', label: 'Created by me', count: tasks.filter(t => t.created_by === me).length },
        ]} />
        <div className="ml-auto flex gap-2">
          {canEditBoard && <Button onClick={() => setColumnDialog('new')}><Columns3 className="size-4" />Add column</Button>}
          <Button variant="primary" onClick={() => setOpen({ new: true })}><Plus className="size-4" />New task</Button>
        </div>
      </div>

      {!columns.length ? (
        <div className="rounded-2xl border border-dashed border-line bg-surface">
          <EmptyState icon={ListChecks} title="No columns yet" className="py-10">
            {canEditBoard ? <Button variant="primary" onClick={() => setColumnDialog('new')}><Plus className="size-4" />Add the first column</Button> : 'Ask a project member to set up the board.'}
          </EmptyState>
        </div>
      ) : (
        <DndContext sensors={sensors} onDragStart={e => setDragId(String(e.active.id))} onDragEnd={onDragEnd} onDragCancel={() => setDragId(null)}
          accessibility={{ screenReaderInstructions: { draggable: 'Press space to pick up a task, arrow keys to move between columns, space to drop.' } }}>
          <div ref={panRef} className="pan-board scroll-thin -mx-4 flex min-h-[55dvh] flex-1 gap-3 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6">
            {columns.map((col, i) => {
              const list = shown.filter(t => columnOf(t) === col.id)
                .sort((a, b) => a.priority - b.priority || (a.due_on ?? '9').localeCompare(b.due_on ?? '9') || a.created_at.localeCompare(b.created_at))
              return (
                <BoardColumn key={col.id} column={col} project={project} tasks={list} total={tasks.filter(t => columnOf(t) === col.id).length}
                  first={i === 0} last={i === columns.length - 1} canEdit={canEditBoard} dragging={!!dragId}
                  onOpen={t => setOpen(t)} onEdit={() => setColumnDialog(col)} />
              )
            })}
            {canEditBoard && (
              <button type="button" onClick={() => setColumnDialog('new')}
                className="flex w-56 shrink-0 items-center justify-center gap-2 rounded-2xl border border-dashed border-line text-sm text-muted transition-colors hover:border-line-strong hover:text-fg">
                <Plus className="size-4" />Add column
              </button>
            )}
          </div>
          <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }}>
            {dragging ? <TaskCard task={dragging} project={project} overlay /> : null}
          </DragOverlay>
        </DndContext>
      )}

      {!tasks.length && columns.length > 0 && (
        <p className="text-center text-xs text-muted">
          Anyone can add tasks. The project lead, project creator or task creator assigns them, and the assignee is notified.
        </p>
      )}

      <TaskDialog open={!!open} project={project} task={open && 'id' in open ? liveOpen : null}
        defaultColumnId={open && 'new' in open ? open.columnId : undefined} onClose={() => setOpen(null)} />
      <ColumnDialog open={!!columnDialog} project={project} column={columnDialog === 'new' ? null : columnDialog}
        columns={columns} taskCount={columnDialog && columnDialog !== 'new' ? tasks.filter(t => columnOf(t) === columnDialog.id).length : 0}
        onClose={() => setColumnDialog(null)} />
    </div>
  )
}

function BoardColumn({ column, project, tasks, total, first, last, canEdit, dragging, onOpen, onEdit }: {
  column: TaskColumn; project: Project; tasks: Task[]; total: number; first: boolean; last: boolean
  canEdit: boolean; dragging: boolean; onOpen: (t: Task) => void; onEdit: () => void
}) {
  const { createTask, moveColumn } = useProjects()
  const { setNodeRef, isOver } = useDroppable({ id: column.id })
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const dot = TASK_STATUSES.find(s => s.id === column.kind)!.dot

  async function add(e: FormEvent) {
    e.preventDefault()
    if (!title.trim()) return
    setBusy(true)
    const ok = await createTask(project.id, {
      title: title.trim(), description: '', status: column.kind, priority: 2, assignee_id: null, due_on: null, column_id: column.id,
    })
    setBusy(false)
    if (ok) setTitle('')
  }

  return (
    <section ref={setNodeRef}
      className={cn('flex max-h-full w-72 shrink-0 flex-col rounded-2xl border bg-surface-2/40 p-2 transition-colors',
        isOver ? 'border-accent bg-accent-soft' : dragging ? 'border-dashed border-line-strong' : 'border-line')}>
      <header className="flex items-center gap-2 px-2 py-1.5">
        <span className={cn('size-2 shrink-0 rounded-full', dot)} title={KIND_HINT[column.kind]} />
        <h4 className="min-w-0 flex-1 truncate text-xs font-semibold">{column.name}</h4>
        <span className="font-mono text-[10px] text-subtle">{tasks.length === total ? total : `${tasks.length}/${total}`}</span>
        {canEdit && (
          <Menu trigger={({ toggle, open }) => (
            <Button size="icon-sm" variant="ghost" onClick={toggle} aria-expanded={open} aria-label={`${column.name} column options`}>
              <MoreHorizontal className="size-3.5" />
            </Button>
          )}>
            {close => (
              <>
                <MenuItem icon={Pencil} onClick={() => { close(); onEdit() }}>Rename / change type</MenuItem>
                {!first && <MenuItem icon={ArrowLeft} onClick={() => { close(); moveColumn(column.id, -1) }}>Move left</MenuItem>}
                {!last && <MenuItem icon={ArrowRight} onClick={() => { close(); moveColumn(column.id, 1) }}>Move right</MenuItem>}
              </>
            )}
          </Menu>
        )}
      </header>

      <ul className="scroll-thin flex min-h-12 flex-1 flex-col gap-1.5 overflow-y-auto">
        {tasks.map(t => <DraggableTask key={t.id} task={t} project={project} onOpen={() => onOpen(t)} />)}
        {!tasks.length && !adding && <li className="px-2 py-3 text-center text-xs text-subtle">{dragging ? 'Drop here' : 'Nothing here'}</li>}
      </ul>

      {adding ? (
        <form onSubmit={add} className="mt-1.5 space-y-1.5">
          <Input autoFocus value={title} onChange={e => setTitle(e.target.value)} placeholder="Task title, then Enter"
            onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setAdding(false); setTitle('') } }} />
          <div className="flex gap-1.5">
            <Button type="submit" size="sm" variant="primary" loading={busy} disabled={!title.trim()}>Add</Button>
            <Button size="sm" variant="ghost" onClick={() => { setAdding(false); setTitle('') }}>Done</Button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => setAdding(true)}
          className="mt-1.5 flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-muted transition-colors hover:bg-surface hover:text-fg">
          <Plus className="size-3.5" />Add task
        </button>
      )}
    </section>
  )
}

function DraggableTask({ task, project, onOpen }: { task: Task; project: Project; onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: task.id })
  return (
    <li ref={setNodeRef} {...attributes} {...listeners}
      onKeyDown={e => { listeners?.onKeyDown?.(e); if (e.key === 'Enter') onOpen() }}
      className={cn('touch-manipulation rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-accent', isDragging && 'opacity-40')}>
      <TaskCard task={task} project={project} onOpen={onOpen} />
    </li>
  )
}

function TaskCard({ task: t, project, onOpen, overlay }: { task: Task; project: Project; onOpen?: () => void; overlay?: boolean }) {
  const { session } = useAuth()
  const me = session!.user.id
  const { profiles } = useData()
  const { updateTask } = useProjects()
  const assignee = t.assignee_id ? profiles.get(t.assignee_id) : null
  const overdue = t.status !== 'done' && t.due_on && t.due_on < todayISO()
  const prio = PRIORITIES.find(p => p.id === t.priority)!

  return (
    <div className={cn('group flex cursor-grab items-start gap-2.5 rounded-xl border border-line bg-surface p-2.5 shadow-card transition hover:border-line-strong active:cursor-grabbing',
      t.assignee_id === me && t.status !== 'done' && 'border-l-[3px] border-l-accent', overlay && 'w-72 rotate-1 shadow-pop')}>
      <button type="button" onPointerDown={e => e.stopPropagation()}
        onClick={() => updateTask(t.id, { status: t.status === 'done' ? 'todo' : 'done' })}
        aria-label={t.status === 'done' ? 'Mark as not done' : 'Mark as done'}
        className={cn('mt-0.5 flex size-4.5 shrink-0 items-center justify-center rounded-full border transition-colors',
          t.status === 'done' ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-line-strong hover:border-emerald-500')}>
        {t.status === 'done' && <Check className="size-3" strokeWidth={3} />}
      </button>
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 cursor-pointer text-left" tabIndex={-1}>
        <span className={cn('block text-sm leading-snug', t.status === 'done' && 'text-muted line-through')}>{t.title}</span>
        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-subtle">
          {t.priority === 1 && <span className={prio.cls}>● High</span>}
          {t.due_on && <span className={cn(overdue && 'font-medium text-rose-600 dark:text-rose-400')}>Due {followUpLabel(t.due_on)}</span>}
          {!canAssignTask(project, t, me) && !t.assignee_id && <span>Waiting for the lead to assign</span>}
        </span>
      </button>
      {assignee ? <Avatar profile={assignee} size="sm" className="ring-0" /> : (
        <span title="Unassigned" className="flex size-6 items-center justify-center rounded-full border border-dashed border-line-strong text-subtle"><UserPlus className="size-3" /></span>
      )}
    </div>
  )
}

function ColumnDialog({ open, project, column, columns, taskCount, onClose }: {
  open: boolean; project: Project; column: TaskColumn | null; columns: TaskColumn[]; taskCount: number; onClose: () => void
}) {
  const { createColumn, updateColumn, deleteColumn } = useProjects()
  const [name, setName] = useState('')
  const [kind, setKind] = useState<TaskStatus>('doing')
  const [moveTo, setMoveTo] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [busy, setBusy] = useState(false)
  const others = columns.filter(c => c.id !== column?.id)

  useEffect(() => {
    if (!open) return
    setName(column?.name ?? '')
    setKind(column?.kind ?? 'doing')
    setMoveTo(others[0]?.id ?? '')
    setDeleting(false)
  }, [open, column?.id])

  async function save(e?: FormEvent) {
    e?.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    const ok = column ? await updateColumn(column.id, { name: name.trim(), kind }) : !!(await createColumn(project.id, name, kind))
    setBusy(false)
    if (ok) onClose()
  }

  async function remove() {
    if (!column) return
    setBusy(true)
    const ok = await deleteColumn(column.id, taskCount ? moveTo : null)
    setBusy(false)
    if (ok) onClose()
  }

  return (
    <Dialog open={open} onClose={onClose} title={deleting ? `Delete “${column?.name}”?` : column ? 'Edit column' : 'New column'}
      description={deleting ? undefined : 'Make the board fit how you work, e.g. “Review”, “Waiting on client”, “Blocked”.'}
      footer={deleting ? <>
        <Button onClick={() => setDeleting(false)}>Back</Button>
        <Button variant="danger" loading={busy} disabled={!!taskCount && !moveTo} onClick={remove}>Delete column</Button>
      </> : <>
        {column && others.length > 0 && (
          <Button variant="ghost" className="mr-auto hover:bg-rose-500/10 hover:text-rose-600" onClick={() => setDeleting(true)}>
            <Trash2 className="size-4" />Delete
          </Button>
        )}
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" loading={busy} disabled={!name.trim()} onClick={() => save()}>{column ? 'Save' : 'Add column'}</Button>
      </>}>
      {deleting ? (
        taskCount ? (
          <Field label={`Move its ${taskCount} task${taskCount > 1 ? 's' : ''} to`} htmlFor="col-move">
            <Select id="col-move" value={moveTo} onChange={e => setMoveTo(e.target.value)}>
              {others.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
        ) : <p className="text-sm text-muted">The column is empty. This is recorded in the project log.</p>
      ) : (
        <form onSubmit={save} className="space-y-4">
          <Field label="Name" htmlFor="col-name">
            <Input id="col-name" autoFocus maxLength={40} value={name} onChange={e => setName(e.target.value)} placeholder="Review" />
          </Field>
          <Field label="Tasks here are…" hint={KIND_HINT[kind]}>
            <Segmented value={kind} onChange={setKind} options={TASK_STATUSES.map(s => ({ id: s.id, label: s.label }))} />
          </Field>
        </form>
      )}
    </Dialog>
  )
}
