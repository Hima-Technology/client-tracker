import { useMemo, useState, type KeyboardEvent } from 'react'
import {
  DndContext, DragOverlay, KeyboardSensor, PointerSensor, TouchSensor,
  useDraggable, useDroppable, useSensor, useSensors,
  type DragEndEvent, type DragStartEvent,
} from '@dnd-kit/core'
import { ArrowLeft, ArrowRight, Inbox, MoreHorizontal, Pencil, Plus, Upload, Zap } from 'lucide-react'
import { useData } from '@/hooks/useData'
import { useDragScroll } from '@/hooks/useDragScroll'
import { STAGE } from '@/lib/constants'
import type { Client, PipelineStage } from '@/lib/types'
import { cn, followUpState } from '@/lib/utils'
import { ClientCard } from './ClientCard'
import { Button, EmptyState } from './ui'
import { ImportDialog } from './ImportDialog'
import { Menu, MenuItem } from './ui/Menu'
import { PipelineStageDialog } from './PipelineStageDialog'

const urgency = (c: Client) => {
  const f = followUpState(c)
  return f === 'overdue' ? 0 : f === 'today' ? 1 : 2
}

// Overdue first, then priority, then most recently touched.
const byPriority = (a: Client, b: Client) =>
  urgency(a) - urgency(b) || b.score - a.score || b.updated_at.localeCompare(a.updated_at)

export function Board({ clients, onOpen, onNew, isEmpty }: {
  clients: Client[]
  onOpen: (c: Client) => void
  onNew: () => void
  isEmpty: boolean
}) {
  const { move, stages, stageOf } = useData()
  const panRef = useDragScroll<HTMLDivElement>()
  const [activeId, setActiveId] = useState<string | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [editing, setEditing] = useState<PipelineStage | 'new' | null>(null)

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    // Space picks up / drops; Enter is left free to open the card.
    useSensor(KeyboardSensor, { keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space'] } }),
  )

  const columns = useMemo(() => {
    const map = new Map<string, Client[]>(stages.map(s => [s.id, []]))
    for (const c of clients) {
      const s = stageOf(c)
      if (s) map.get(s.id)?.push(c)
    }
    for (const list of map.values()) list.sort(byPriority)
    return map
  }, [clients, stages, stageOf])
  const newColumn = stages.find(s => s.kind === 'new')?.id

  const active = activeId ? clients.find(c => c.id === activeId) : null

  const onDragStart = (e: DragStartEvent) => setActiveId(String(e.active.id))
  const onDragEnd = (e: DragEndEvent) => {
    setActiveId(null)
    if (e.over) move(String(e.active.id), String(e.over.id))
  }

  if (isEmpty) {
    return (
      <>
        <EmptyState icon={Inbox} title="No clients yet" className="flex-1">
          <p>Add your first prospect, or import the existing <code className="font-mono">clients.json</code>.</p>
          <div className="mt-4 flex justify-center gap-2">
            <Button onClick={() => setImportOpen(true)}><Upload className="size-4" /> Import JSON</Button>
            <Button variant="primary" onClick={onNew}><Plus className="size-4" /> Add client</Button>
          </div>
        </EmptyState>
        <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} />
      </>
    )
  }

  return (
    <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setActiveId(null)}
      accessibility={{
        screenReaderInstructions: { draggable: 'Press space to pick up a client, use arrow keys to move between stages, space again to drop. Press enter to open.' },
      }}>
      <div ref={panRef} className="pan-board scroll-thin flex min-h-0 flex-1 gap-3 overflow-x-auto px-4 pb-4 sm:px-6">
        {stages.map((stage, i) => (
          <Column key={stage.id} stage={stage} clients={columns.get(stage.id) ?? []} onOpen={onOpen}
            onNew={stage.id === newColumn ? onNew : undefined} dragging={!!activeId}
            first={i === 0} last={i === stages.length - 1} onEdit={() => setEditing(stage)} />
        ))}
        <button type="button" onClick={() => setEditing('new')}
          className="flex w-56 shrink-0 items-center justify-center gap-2 self-stretch rounded-2xl border border-dashed border-line text-sm text-muted transition-colors hover:border-line-strong hover:bg-surface-2/40 hover:text-fg">
          <Plus className="size-4" />Add column
        </button>
      </div>
      <PipelineStageDialog open={!!editing} stage={editing === 'new' ? null : editing}
        count={editing && editing !== 'new' ? (columns.get(editing.id)?.length ?? 0) : 0} onClose={() => setEditing(null)} />
      <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }}>
        {active ? <ClientCard client={active} overlay className="w-[272px]" /> : null}
      </DragOverlay>
    </DndContext>
  )
}

function Column({ stage, clients, onOpen, onNew, dragging, first, last, onEdit }: {
  stage: PipelineStage
  clients: Client[]
  onOpen: (c: Client) => void
  onNew?: () => void
  dragging: boolean
  first: boolean
  last: boolean
  onEdit: () => void
}) {
  const { moveStage } = useData()
  const { setNodeRef, isOver } = useDroppable({ id: stage.id })
  const Icon = STAGE[stage.kind].icon

  return (
    <section
      ref={setNodeRef}
      aria-label={`${stage.name}: ${clients.length} clients`}
      className={cn(
        'flex max-h-full w-[288px] shrink-0 flex-col rounded-2xl border bg-surface-2/60 transition-colors',
        isOver ? 'border-accent/60 bg-accent-soft' : 'border-transparent',
        stage.kind === 'lost' && !isOver && 'opacity-80',
      )}
    >
      <header className="flex items-center gap-2 px-3 pt-3 pb-2">
        <span className="flex size-6 shrink-0 items-center justify-center rounded-md" style={{ background: `${stage.color}1f`, color: stage.color }}>
          <Icon className="size-3.5" strokeWidth={2.25} />
        </span>
        <h2 className="min-w-0 truncate text-sm font-semibold">{stage.name}</h2>
        <span className="rounded-full bg-surface px-2 py-px text-xs font-medium text-muted tabular-nums ring-1 ring-line">
          {clients.length}
        </span>
        <span className="ml-auto flex items-center">
          {onNew && (
            <Button variant="ghost" size="icon-sm" onClick={onNew} aria-label="Add client">
              <Plus className="size-4" />
            </Button>
          )}
          <Menu trigger={({ toggle, open }) => (
            <Button variant="ghost" size="icon-sm" onClick={toggle} aria-expanded={open} aria-label={`${stage.name} column options`}>
              <MoreHorizontal className="size-4" />
            </Button>
          )}>
            {close => (
              <>
                <MenuItem icon={Pencil} onClick={() => { close(); onEdit() }}>Edit column</MenuItem>
                <MenuItem icon={Zap} onClick={() => { close(); onEdit() }}>Automatic tasks…</MenuItem>
                {!first && <MenuItem icon={ArrowLeft} onClick={() => { close(); moveStage(stage.id, -1) }}>Move left</MenuItem>}
                {!last && <MenuItem icon={ArrowRight} onClick={() => { close(); moveStage(stage.id, 1) }}>Move right</MenuItem>}
              </>
            )}
          </Menu>
        </span>
      </header>

      <div className="scroll-thin flex min-h-24 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">
        {clients.map(c => <DraggableCard key={c.id} client={c} onOpen={onOpen} />)}
        {!clients.length && (
          <div className={cn(
            'flex flex-1 items-center justify-center rounded-xl border border-dashed px-3 py-6 text-center text-xs text-subtle transition-colors',
            dragging ? 'border-accent/40 text-accent' : 'border-line',
          )}>
            {dragging ? 'Drop here' : 'No clients'}
          </div>
        )}
      </div>
    </section>
  )
}

function DraggableCard({ client, onOpen }: { client: Client; onOpen: (c: Client) => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: client.id })

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    listeners?.onKeyDown?.(e)
    if (e.key === 'Enter' && !e.defaultPrevented) onOpen(client)
  }

  return (
    <ClientCard
      ref={setNodeRef}
      client={client}
      dragging={isDragging}
      {...attributes}
      {...listeners}
      role="button"
      aria-label={`${client.name}. Open details`}
      onKeyDown={onKeyDown}
      onClick={() => onOpen(client)}
      className="cursor-grab active:cursor-grabbing"
    />
  )
}
