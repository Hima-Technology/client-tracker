import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Plus, Trash2, Zap } from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import { useData } from '@/hooks/useData'
import { useLiveTable } from '@/hooks/useLiveTable'
import { supabase } from '@/lib/supabase'
import type { PipelineAutomation, PipelineStage } from '@/lib/types'
import { displayName } from '@/lib/utils'
import { Button, Input, Select } from './ui'

const MODES: { id: PipelineAutomation['assign_mode']; label: string }[] = [
  { id: 'owner', label: 'The client’s owner' },
  { id: 'mover', label: 'Whoever moved the client' },
  { id: 'user', label: 'A specific person…' },
  { id: 'none', label: 'Nobody (unassigned)' },
]

/** "When a client enters this column, create these tasks." */
export function StageAutomations({ stage }: { stage: PipelineStage }) {
  const { session } = useAuth()
  const me = session!.user.id
  const { profiles } = useData()
  const { rows, setRows, error } = useLiveTable<PipelineAutomation>('pipeline_automations')
  const rules = rows.filter(r => r.stage_id === stage.id)
  const [title, setTitle] = useState('')
  const [mode, setMode] = useState<PipelineAutomation['assign_mode']>('owner')
  const [person, setPerson] = useState('')
  const [days, setDays] = useState('2')
  const [busy, setBusy] = useState(false)
  const people = [...profiles.values()].filter(p => p.is_active)

  if (error && /schema cache|does not exist/i.test(error)) {
    return (
      <p className="rounded-lg border border-line bg-surface-2/60 px-3 py-2 text-xs text-muted">
        Automatic tasks need one more database update: run <code>20261226000000_client_tasks.sql</code> in Supabase → SQL Editor.
      </p>
    )
  }

  async function add(e?: FormEvent) {
    e?.preventDefault()
    if (!title.trim() || (mode === 'user' && !person)) return
    setBusy(true)
    const { data, error } = await supabase.from('pipeline_automations').insert({
      stage_id: stage.id, title: title.trim(), assign_mode: mode,
      assignee_id: mode === 'user' ? person : null, due_days: days === '' ? null : Number(days),
    }).select().single()
    setBusy(false)
    if (error) { toast.error('Could not add automatic task', { description: error.message }); return }
    setRows(l => [...l.filter(r => r.id !== data.id), data as PipelineAutomation])
    setTitle('')
  }

  async function remove(id: string) {
    const prev = rows
    setRows(l => l.filter(r => r.id !== id))
    const { error } = await supabase.from('pipeline_automations').delete().eq('id', id)
    if (error) { setRows(prev); toast.error('Could not remove it', { description: error.message }) }
  }

  const who = (r: PipelineAutomation) =>
    r.assign_mode === 'owner' ? 'the client’s owner' : r.assign_mode === 'mover' ? 'whoever moved it'
      : r.assign_mode === 'user' ? displayName(r.assignee_id ? profiles.get(r.assignee_id) : null) : 'nobody'

  return (
    <section className="space-y-2.5 border-t border-line pt-4">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold"><Zap className="size-4 text-amber-500" />Automatic tasks</h3>
      <p className="text-xs text-muted">When a client is moved into <b className="text-fg">{stage.name}</b>, create these tasks and notify the person.</p>

      {rules.length > 0 && (
        <ul className="space-y-1.5">
          {rules.map(r => (
            <li key={r.id} className="flex items-center gap-2 rounded-lg border border-line bg-surface-2/50 px-2.5 py-1.5 text-sm">
              <span className="min-w-0 flex-1">
                <span className="font-medium">{r.title}</span>
                <span className="block text-xs text-muted">
                  for {who(r)}{r.due_days != null && <> · due {r.due_days === 0 ? 'same day' : `in ${r.due_days} day${r.due_days > 1 ? 's' : ''}`}</>}
                </span>
              </span>
              <Button size="icon-sm" variant="ghost" aria-label={`Remove ${r.title}`} className="hover:text-rose-600" onClick={() => remove(r.id)}>
                <Trash2 className="size-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={add} className="space-y-2 rounded-lg border border-dashed border-line p-2.5">
        <Input value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Record an intro video" aria-label="Task to create" className="h-8 text-xs" />
        <div className="flex flex-wrap items-center gap-2">
          <Select value={mode} onChange={e => setMode(e.target.value as PipelineAutomation['assign_mode'])} aria-label="Assign to" className="h-8 w-auto text-xs">
            {MODES.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
          </Select>
          {mode === 'user' && (
            <Select value={person} onChange={e => setPerson(e.target.value)} aria-label="Person" className="h-8 w-auto text-xs">
              <option value="">Choose…</option>
              {people.map(p => <option key={p.id} value={p.id}>{displayName(p)}{p.id === me ? ' (you)' : ''}</option>)}
            </Select>
          )}
          <label className="flex items-center gap-1.5 text-xs text-muted">
            due in
            <Input type="number" min={0} max={365} value={days} onChange={e => setDays(e.target.value)} className="h-8 w-16 text-xs" aria-label="Days until due" />
            days
          </label>
          <Button size="sm" className="ml-auto" loading={busy} disabled={!title.trim() || (mode === 'user' && !person)} onClick={() => add()}>
            <Plus className="size-3.5" />Add
          </Button>
        </div>
      </form>
    </section>
  )
}
