import { useEffect, useState, type FormEvent } from 'react'
import {
  DndContext, DragOverlay, KeyboardSensor, PointerSensor, TouchSensor,
  useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent,
} from '@dnd-kit/core'
import { ArrowLeft, ArrowRight, CalendarDays, Check, Inbox, ListChecks, MoreHorizontal, Pencil, Plus, Trash2, Users } from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import { useData } from '@/hooks/useData'
import { useProjects } from '@/hooks/useProjects'
import { useDragScroll } from '@/hooks/useDragScroll'
import { PROJECT_COLORS, projectProgress } from '@/lib/projects'
import type { Project, Tab, TabStage } from '@/lib/types'
import { cn, formatDate, todayISO } from '@/lib/utils'
import { Avatar, Button, Dialog, Field, Input } from '../ui'
import { Menu, MenuItem } from '../ui/Menu'
import { ProgressBar } from './bits'

const NONE = '__none__'
const STAGE_COLORS = ['#94a3b8', ...PROJECT_COLORS]

/** A tab's projects as a Kanban board, with columns the team defines. */
export function ProjectBoard({ tab, projects, onOpen }: { tab: Tab; projects: Project[]; onOpen: (p: Project) => void }) {
  const { session } = useAuth()
  const me = session!.user.id
  const { stages: allStages, moveProjectToStage, createProject } = useProjects()
  const panRef = useDragScroll<HTMLDivElement>()
  const [dragId, setDragId] = useState<string | null>(null)
  const [editing, setEditing] = useState<TabStage | 'new' | null>(null)

  const stages = allStages.filter(s => s.tab_id === tab.id).sort((a, b) => a.position - b.position)
  const stageOf = (p: Project) => (p.stage_id && stages.some(s => s.id === p.stage_id) ? p.stage_id : NONE)
  const unsorted = projects.filter(p => stageOf(p) === NONE)

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space'] } }),
  )

  const onDragEnd = (e: DragEndEvent) => {
    setDragId(null)
    if (!e.over) return
    const p = projects.find(x => x.id === e.active.id)
    const target = String(e.over.id)
    if (p && stageOf(p) !== target) moveProjectToStage(p.id, target === NONE ? null : target)
  }

  const quickAdd = (stageId: string | null, name: string) => createProject({
    tab_id: tab.id, name, description: '', status: 'active', color: PROJECT_COLORS[0],
    lead_id: me, start_on: null, due_on: null, stage_id: stageId,
  }, [])

  const dragging = dragId ? projects.find(p => p.id === dragId) : null
  // "No column" only appears when it has something in it (or while dragging, as a drop target).
  const showNone = unsorted.length > 0 || (!!dragId && dragging?.stage_id != null)

  return (
    <DndContext sensors={sensors} onDragStart={e => setDragId(String(e.active.id))} onDragEnd={onDragEnd} onDragCancel={() => setDragId(null)}
      accessibility={{ screenReaderInstructions: { draggable: 'Press space to pick up a project, arrow keys to move between columns, space to drop. Enter opens it.' } }}>
      <div ref={panRef} className="pan-board scroll-thin -mx-4 flex min-h-[60dvh] flex-1 gap-3 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6">
        {showNone && (
          <StageColumn id={NONE} name="No column" color="#94a3b8" projects={unsorted} dragging={!!dragId} onOpen={onOpen} />
        )}
        {stages.map((s, i) => (
          <StageColumn key={s.id} id={s.id} stage={s} name={s.name} color={s.color} first={i === 0} last={i === stages.length - 1}
            projects={projects.filter(p => stageOf(p) === s.id)} dragging={!!dragId} onOpen={onOpen}
            onAdd={name => quickAdd(s.id, name)} onEdit={() => setEditing(s)} />
        ))}
        <button type="button" onClick={() => setEditing('new')}
          className="flex w-64 shrink-0 items-center justify-center gap-2 self-stretch rounded-2xl border border-dashed border-line text-sm text-muted transition-colors hover:border-line-strong hover:text-fg">
          <Plus className="size-4" />Add column
        </button>
      </div>
      <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }}>
        {dragging ? <ProjectCard project={dragging} overlay /> : null}
      </DragOverlay>

      <StageDialog open={!!editing} tab={tab} stage={editing === 'new' ? null : editing}
        count={editing && editing !== 'new' ? projects.filter(p => p.stage_id === editing.id).length : 0}
        onClose={() => setEditing(null)} />
    </DndContext>
  )
}

function StageColumn({ id, stage, name, color, projects, first, last, dragging, onOpen, onAdd, onEdit }: {
  id: string; stage?: TabStage; name: string; color: string; projects: Project[]; first?: boolean; last?: boolean
  dragging: boolean; onOpen: (p: Project) => void; onAdd?: (name: string) => Promise<unknown>; onEdit?: () => void
}) {
  const { moveStage } = useProjects()
  const { setNodeRef, isOver } = useDroppable({ id })
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)

  async function add(e: FormEvent) {
    e.preventDefault()
    if (!title.trim() || !onAdd) return
    setBusy(true)
    const ok = await onAdd(title.trim())
    setBusy(false)
    if (ok) setTitle('')
  }

  return (
    <section ref={setNodeRef} aria-label={`${name} column`}
      className={cn('flex max-h-full w-[288px] shrink-0 flex-col rounded-2xl border bg-surface-2/40 transition-colors',
        isOver ? 'border-accent bg-accent-soft' : dragging ? 'border-dashed border-line-strong' : 'border-line')}>
      <header className="flex items-center gap-2 px-3 pt-3 pb-2">
        <span className="flex size-6 items-center justify-center rounded-lg" style={{ background: `${color}26`, color }}>
          {stage ? <span className="size-2.5 rounded-full" style={{ background: color }} /> : <Inbox className="size-3.5" />}
        </span>
        <h3 className="min-w-0 flex-1 truncate text-sm font-semibold">{name}</h3>
        <span className="rounded-md bg-surface px-1.5 font-mono text-[11px] text-muted ring-1 ring-line">{projects.length}</span>
        {stage && (
          <Menu trigger={({ toggle, open }) => (
            <Button size="icon-sm" variant="ghost" onClick={toggle} aria-expanded={open} aria-label={`${name} column options`}>
              <MoreHorizontal className="size-3.5" />
            </Button>
          )}>
            {close => (
              <>
                <MenuItem icon={Pencil} onClick={() => { close(); onEdit?.() }}>Rename / colour</MenuItem>
                {!first && <MenuItem icon={ArrowLeft} onClick={() => { close(); moveStage(stage.id, -1) }}>Move left</MenuItem>}
                {!last && <MenuItem icon={ArrowRight} onClick={() => { close(); moveStage(stage.id, 1) }}>Move right</MenuItem>}
              </>
            )}
          </Menu>
        )}
      </header>

      <ul className="scroll-thin flex min-h-16 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">
        {projects.map(p => <DraggableProject key={p.id} project={p} onOpen={() => onOpen(p)} />)}
        {!projects.length && !adding && (
          <li className="rounded-xl border border-dashed border-line px-3 py-5 text-center text-xs text-subtle">
            {dragging ? 'Drop here' : 'No projects'}
          </li>
        )}
      </ul>

      {onAdd && (adding ? (
        <form onSubmit={add} className="space-y-1.5 px-2 pb-2">
          <Input autoFocus value={title} onChange={e => setTitle(e.target.value)} placeholder="Project name, then Enter"
            onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setAdding(false); setTitle('') } }} />
          <div className="flex gap-1.5">
            <Button type="submit" size="sm" variant="primary" loading={busy} disabled={!title.trim()}>Add</Button>
            <Button size="sm" variant="ghost" onClick={() => { setAdding(false); setTitle('') }}>Done</Button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => setAdding(true)}
          className="mx-2 mb-2 flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-muted transition-colors hover:bg-surface hover:text-fg">
          <Plus className="size-3.5" />Add project
        </button>
      ))}
    </section>
  )
}

function DraggableProject({ project, onOpen }: { project: Project; onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: project.id })
  return (
    <li ref={setNodeRef} {...attributes} {...listeners}
      onKeyDown={e => { listeners?.onKeyDown?.(e); if (e.key === 'Enter') onOpen() }}
      onClick={onOpen}
      className={cn('touch-manipulation rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-accent', isDragging && 'opacity-40')}>
      <ProjectCard project={project} />
    </li>
  )
}

/** Card styled like the pipeline's client cards, but for one of our projects. */
function ProjectCard({ project: p, overlay }: { project: Project; overlay?: boolean }) {
  const { clients, profiles } = useData()
  const { tasks } = useProjects()
  const ts = tasks.filter(t => t.project_id === p.id)
  const prog = projectProgress(ts)
  const clientCount = clients.filter(c => c.project_id === p.id).length
  const lead = p.lead_id ? profiles.get(p.lead_id) : null
  const late = p.due_on && p.status !== 'completed' && p.due_on < todayISO()

  return (
    <article className={cn('relative cursor-grab overflow-hidden rounded-xl border border-line bg-surface p-3 pl-3.5 shadow-card transition hover:border-line-strong active:cursor-grabbing',
      overlay && 'w-[272px] rotate-1 shadow-pop')}>
      <span className="absolute inset-y-0 left-0 w-1" style={{ background: p.color }} />
      <div className="flex items-start gap-2">
        <h4 className="min-w-0 flex-1 text-sm leading-snug font-semibold">{p.name}</h4>
        {lead && <Avatar profile={lead} size="sm" className="ring-0" />}
      </div>
      {p.description && <p className="mt-1 line-clamp-2 text-xs text-muted">{p.description}</p>}

      {prog.total > 0 && (
        <div className="mt-2.5 flex items-center gap-2">
          <ProgressBar value={prog.done} max={prog.total} tone={prog.pct === 100 ? 'emerald' : 'accent'} className="h-1.5 flex-1" />
          <span className="text-[11px] font-medium text-muted tabular-nums">{prog.pct}%</span>
        </div>
      )}

      <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-subtle">
        <span className="flex items-center gap-1" title="Tasks done">
          {prog.total > 0 && prog.done === prog.total ? <Check className="size-3 text-emerald-500" /> : <ListChecks className="size-3" />}
          {prog.done}/{prog.total}
        </span>
        {clientCount > 0 && <span className="flex items-center gap-1" title="Linked clients"><Users className="size-3" />{clientCount}</span>}
        {p.due_on && (
          <span className={cn('flex items-center gap-1', late && 'font-medium text-rose-600 dark:text-rose-400')} title="Target date">
            <CalendarDays className="size-3" />{formatDate(p.due_on)}
          </span>
        )}
      </div>
    </article>
  )
}

function StageDialog({ open, tab, stage, count, onClose }: {
  open: boolean; tab: Tab; stage: TabStage | null; count: number; onClose: () => void
}) {
  const { createStage, updateStage, deleteStage } = useProjects()
  const [name, setName] = useState('')
  const [color, setColor] = useState(STAGE_COLORS[0])
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setName(stage?.name ?? '')
    setColor(stage?.color ?? STAGE_COLORS[1])
    setConfirm(false)
  }, [open, stage?.id])

  async function save(e?: FormEvent) {
    e?.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    const ok = stage ? await updateStage(stage.id, { name: name.trim(), color }) : !!(await createStage(tab.id, name, color))
    setBusy(false)
    if (ok) onClose()
  }

  return (
    <Dialog open={open} onClose={onClose} title={confirm ? `Delete the “${stage?.name}” column?` : stage ? 'Edit column' : 'New column'}
      description={confirm
        ? (count ? `Its ${count} project${count > 1 ? 's' : ''} move to “No column”. Nothing is deleted.` : 'The column is empty.')
        : `A column on the ${tab.name} board, e.g. “Idea”, “Testing”, “Launched”.`}
      footer={confirm ? <>
        <Button onClick={() => setConfirm(false)}>Back</Button>
        <Button variant="danger" loading={busy} onClick={async () => { setBusy(true); const ok = stage && await deleteStage(stage.id); setBusy(false); if (ok) onClose() }}>
          Delete column
        </Button>
      </> : <>
        {stage && (
          <Button variant="ghost" className="mr-auto hover:bg-rose-500/10 hover:text-rose-600" onClick={() => setConfirm(true)}>
            <Trash2 className="size-4" />Delete
          </Button>
        )}
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" loading={busy} disabled={!name.trim()} onClick={() => save()}>{stage ? 'Save' : 'Add column'}</Button>
      </>}>
      {!confirm && (
        <form onSubmit={save} className="space-y-4">
          <Field label="Name" htmlFor="stage-name">
            <Input id="stage-name" autoFocus maxLength={40} value={name} onChange={e => setName(e.target.value)} placeholder="Testing" />
          </Field>
          <Field label="Colour">
            <div className="flex flex-wrap gap-2">
              {STAGE_COLORS.map(c => (
                <button key={c} type="button" onClick={() => setColor(c)} aria-label={`Colour ${c}`} aria-pressed={color === c}
                  className={cn('flex size-7 items-center justify-center rounded-full ring-offset-2 ring-offset-surface transition', color === c && 'ring-2 ring-fg/40')}
                  style={{ background: c }}>
                  {color === c && <Check className="size-3.5 text-white" />}
                </button>
              ))}
            </div>
          </Field>
        </form>
      )}
    </Dialog>
  )
}
