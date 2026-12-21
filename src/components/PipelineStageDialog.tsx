import { useEffect, useState, type FormEvent } from 'react'
import { Check, Trash2 } from 'lucide-react'
import { useData } from '@/hooks/useData'
import { STAGES } from '@/lib/constants'
import type { PipelineStage, Status } from '@/lib/types'
import { cn } from '@/lib/utils'
import { Button, Dialog, Field, Input, Select } from './ui'
import { StageChip } from './StageChip'
import { StageAutomations } from './StageAutomations'

const COLORS = ['#94a3b8', '#0ea5e9', '#8b5cf6', '#6366f1', '#f59e0b', '#ec4899', '#14b8a6', '#10b981', '#f43f5e']

const KIND_HELP: Record<Status, string> = {
  new: 'Not looked at yet',
  audited: 'Researched, not contacted',
  dm_sent: 'We reached out: counts as “contacted” in Insights and goals',
  replied: 'They answered: counts as “in talks”',
  closed: 'Became a customer: counts as “won”',
  lost: 'Not going ahead: follow-ups stop',
}

/** Add, edit or delete a Pipeline column. */
export function PipelineStageDialog({ open, stage, count, onClose }: {
  open: boolean; stage: PipelineStage | null; count: number; onClose: () => void
}) {
  const { stages, createStage, updateStage, deleteStage, pipelineReady } = useData()
  const [name, setName] = useState('')
  const [kind, setKind] = useState<Status>('dm_sent')
  const [color, setColor] = useState(COLORS[3])
  const [deleting, setDeleting] = useState(false)
  const [moveTo, setMoveTo] = useState('')
  const [busy, setBusy] = useState(false)
  const others = stages.filter(s => s.id !== stage?.id)
  const taken = stages.some(s => s.id !== stage?.id && s.name.trim().toLowerCase() === name.trim().toLowerCase())

  useEffect(() => {
    if (!open) return
    setName(stage?.name ?? '')
    setKind(stage?.kind ?? 'dm_sent')
    setColor(stage?.color ?? COLORS[3])
    setDeleting(false)
    // Default destination: another column of the same type, else the first one.
    setMoveTo((others.find(s => s.kind === stage?.kind) ?? others[0])?.id ?? '')
  }, [open, stage?.id])

  async function save(e?: FormEvent) {
    e?.preventDefault()
    if (!name.trim() || taken) return
    setBusy(true)
    const ok = stage ? await updateStage(stage.id, { name: name.trim(), kind, color }) : await createStage({ name, kind, color })
    setBusy(false)
    if (ok) onClose()
  }

  async function remove() {
    if (!stage) return
    setBusy(true)
    const ok = await deleteStage(stage.id, count ? moveTo : null)
    setBusy(false)
    if (ok) onClose()
  }

  if (deleting && stage) {
    return (
      <Dialog open={open} onClose={onClose} title={`Delete the “${stage.name}” column?`}
        footer={<>
          <Button onClick={() => setDeleting(false)}>Back</Button>
          <Button variant="danger" loading={busy} disabled={!!count && !moveTo} onClick={remove}>Delete column</Button>
        </>}>
        {count ? (
          <Field label={`Move its ${count} client${count > 1 ? 's' : ''} to`} htmlFor="ps-move" hint="Their history is kept.">
            <Select id="ps-move" value={moveTo} onChange={e => setMoveTo(e.target.value)}>
              {others.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
        ) : <p className="text-sm text-muted">The column is empty.</p>}
      </Dialog>
    )
  }

  return (
    <Dialog open={open} onClose={onClose} title={stage ? 'Edit column' : 'New Pipeline column'} className="max-w-lg"
      description={stage ? undefined : 'Add a step to your pipeline, e.g. “Proposal sent”, “Meeting booked”, “Follow-up 2”.'}
      footer={<>
        {stage && others.length > 0 && (
          <Button variant="ghost" className="mr-auto hover:bg-rose-500/10 hover:text-rose-600" onClick={() => setDeleting(true)}>
            <Trash2 className="size-4" />Delete
          </Button>
        )}
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" loading={busy} disabled={!name.trim() || taken} onClick={() => save()}>{stage ? 'Save' : 'Add column'}</Button>
      </>}>
      <form onSubmit={save} className="space-y-4">
        <Field label="Name" htmlFor="ps-name"
          hint={taken ? <span className="text-rose-600 dark:text-rose-400">There's already a column called “{name.trim()}”.</span> : undefined}>
          <Input id="ps-name" autoFocus maxLength={40} value={name} onChange={e => setName(e.target.value)} placeholder="Proposal sent" />
        </Field>
        <Field label="Counts as" htmlFor="ps-kind" hint={KIND_HELP[kind]}>
          <Select id="ps-kind" value={kind} onChange={e => setKind(e.target.value as Status)}>
            {STAGES.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
          </Select>
        </Field>
        <Field label="Colour">
          <div className="flex flex-wrap items-center gap-2">
            {COLORS.map(c => (
              <button key={c} type="button" onClick={() => setColor(c)} aria-label={`Colour ${c}`} aria-pressed={color === c}
                className={cn('flex size-7 items-center justify-center rounded-full ring-offset-2 ring-offset-surface transition', color === c && 'ring-2 ring-fg/40')}
                style={{ background: c }}>
                {color === c && <Check className="size-3.5 text-white" />}
              </button>
            ))}
            {name.trim() && <StageChip name={name.trim()} color={color} kind={kind} className="ml-auto" />}
          </div>
        </Field>
      </form>
      {stage && pipelineReady && <div className="scroll-thin mt-4 max-h-[40dvh] overflow-y-auto"><StageAutomations stage={stage} /></div>}
      {!stage && <p className="mt-4 text-xs text-muted">Tip: after adding it, open the column’s ⋯ menu to set up automatic tasks (e.g. “Record a video” when a client lands here).</p>}
    </Dialog>
  )
}
