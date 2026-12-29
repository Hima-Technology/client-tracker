import { useState } from 'react'
import { Check, ClipboardList, Copy, ExternalLink, Mail, MessageCircle, PenLine, UserPlus, UserRoundPen, Wand2, X } from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import { useData } from '@/hooks/useData'
import { useProjects } from '@/hooks/useProjects'
import type { CardDecision, ChatBlock } from '@/hooks/useClaudeChat'
import { CHANNELS } from '@/lib/constants'
import type { AiAnalysis, Client, ClientInput } from '@/lib/types'
import { cn, displayName, formatDate } from '@/lib/utils'
import { Button, Input, Select, Stars, Textarea } from '../ui'
import { AnalysisView, emailOf, phoneOf } from '../ClaudePanel'
import { EMPTY_CLIENT } from '../ClientSheet'

type Card = ChatBlock & { id: string; name: string; input: Record<string, unknown> }
interface CardProps {
  card: Card
  decision?: CardDecision
  onDecide: (d: Omit<CardDecision, 'reported'>) => void
  onOpenClient: (id: string) => void
}

const FIELD_LABEL: Record<string, string> = {
  name: 'Name', handle: 'Handle', channel: 'Channel', url: 'Link', contact: 'Contact', score: 'Score',
  weakness: 'Main gap', notes: 'Notes', swot_s: 'Strengths', swot_w: 'Weaknesses', swot_o: 'Opportunities',
  swot_t: 'Threats', follow_up_on: 'Follow up on',
}
const EDITABLE = Object.keys(FIELD_LABEL) as (keyof ClientInput)[]

/** Keep only fields the client record has, with the right types. */
function cleanFields(raw: unknown): Partial<ClientInput> {
  const out: Record<string, unknown> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!EDITABLE.includes(k as keyof ClientInput)) continue
    if (k === 'score') { const n = Number(v); if (n >= 1 && n <= 5) out.score = Math.round(n) }
    else if (k === 'follow_up_on') { if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) out.follow_up_on = v }
    else if (typeof v === 'string') out[k] = v
  }
  return out as Partial<ClientInput>
}

function Shell({ icon: Icon, title, sub, decision, children, footer }: {
  icon: typeof Wand2; title: string; sub?: React.ReactNode; decision?: CardDecision; children: React.ReactNode; footer?: React.ReactNode
}) {
  return (
    <div className={cn('overflow-hidden rounded-2xl border bg-surface shadow-card', decision?.status === 'dismissed' ? 'border-line opacity-60' : 'border-line')}>
      <div className="flex items-center gap-2 border-b border-line bg-surface-2/60 px-3 py-2">
        <span className="flex size-6 items-center justify-center rounded-md bg-accent-soft text-accent"><Icon className="size-3.5" /></span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{title}</p>
          {sub && <p className="truncate text-xs text-muted">{sub}</p>}
        </div>
        {decision && (
          <span className={cn('rounded-md px-1.5 py-0.5 text-[11px] font-semibold',
            decision.status === 'applied' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-surface-2 text-muted')}>
            {decision.status === 'applied' ? 'Done' : 'Dismissed'}
          </span>
        )}
      </div>
      <div className="p-3">{children}</div>
      {footer && !decision && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-3 py-2">{footer}</div>}
    </div>
  )
}

const short = (v: unknown) => {
  const s = v == null || v === '' ? '—' : String(v)
  return s.length > 160 ? `${s.slice(0, 160)}…` : s
}

function ClientLink({ client, onOpen }: { client: Client | undefined; onOpen: (id: string) => void }) {
  if (!client) return <span className="text-rose-600">client not found</span>
  return <button type="button" onClick={() => onOpen(client.id)} className="text-accent hover:underline">{client.name}</button>
}

// ── Change an existing client ──────────────────────────────
function ClientUpdateCard({ card, decision, onDecide, onOpenClient }: CardProps) {
  const { clients, update } = useData()
  const client = clients.find(c => c.id === card.input.client_id)
  const changes = cleanFields(card.input.changes)
  const keys = (Object.keys(changes) as (keyof ClientInput)[]).filter(k => !client || client[k as keyof Client] !== changes[k])
  const [picked, setPicked] = useState<Set<string>>(() => new Set(keys))
  const [busy, setBusy] = useState(false)

  async function apply() {
    if (!client) return
    const patch = Object.fromEntries(keys.filter(k => picked.has(k)).map(k => [k, changes[k]])) as Partial<ClientInput>
    setBusy(true)
    const ok = await update(client.id, patch)
    setBusy(false)
    if (ok) onDecide({ status: 'applied', summary: `updated ${client.name}: ${Object.keys(patch).map(k => FIELD_LABEL[k]).join(', ')}` })
  }

  return (
    <Shell icon={UserRoundPen} title="Update client" sub={<><ClientLink client={client} onOpen={onOpenClient} />{card.input.reason ? ` · ${String(card.input.reason)}` : ''}</>}
      decision={decision}
      footer={<>
        <Button size="sm" variant="ghost" onClick={() => onDecide({ status: 'dismissed', summary: `did not update ${client?.name ?? 'the client'}` })}><X className="size-3.5" />Dismiss</Button>
        <Button size="sm" variant="primary" loading={busy} disabled={!client || !picked.size} onClick={apply}><Check className="size-3.5" />Apply {picked.size} change{picked.size === 1 ? '' : 's'}</Button>
      </>}>
      {!keys.length ? <p className="text-sm text-muted">Nothing would change.</p> : (
        <ul className="space-y-2">
          {keys.map(k => (
            <li key={k} className="flex gap-2 text-sm">
              <input type="checkbox" disabled={!!decision} checked={picked.has(k)} aria-label={`Apply ${FIELD_LABEL[k]}`}
                onChange={e => setPicked(p => { const n = new Set(p); e.target.checked ? n.add(k) : n.delete(k); return n })}
                className="mt-1 size-4 shrink-0 accent-[var(--color-accent)]" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-muted">{FIELD_LABEL[k]}</p>
                {k === 'score' ? (
                  <p className="flex items-center gap-2"><Stars value={client?.score ?? 0} /> → <Stars value={Number(changes.score)} /></p>
                ) : (
                  <>
                    {client && client[k as keyof Client] ? <p className="whitespace-pre-line text-xs text-subtle line-through">{short(client[k as keyof Client])}</p> : null}
                    <p className="whitespace-pre-line">{k === 'follow_up_on' ? formatDate(String(changes[k])) : String(changes[k])}</p>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Shell>
  )
}

// ── Add a new client ───────────────────────────────────────
function NewClientCard({ card, decision, onDecide, onOpenClient }: CardProps) {
  const { session } = useAuth()
  const { create } = useData()
  const [f, setF] = useState<ClientInput>(() => ({ ...EMPTY_CLIENT, owner_id: session?.user.id ?? null, ...cleanFields(card.input.fields) }))
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof ClientInput>(k: K, v: ClientInput[K]) => setF(x => ({ ...x, [k]: v }))
  const hasSwot = !!(f.swot_s || f.swot_w || f.swot_o || f.swot_t)

  async function add() {
    if (!f.name.trim()) return
    setBusy(true)
    const c = await create({ ...f, name: f.name.trim() })
    setBusy(false)
    if (c) { onDecide({ status: 'applied', summary: `added the client ${c.name} (id ${c.id})` }); onOpenClient(c.id) }
  }

  return (
    <Shell icon={UserPlus} title="New client" sub={card.input.reason ? String(card.input.reason) : undefined} decision={decision}
      footer={<>
        <Button size="sm" variant="ghost" onClick={() => onDecide({ status: 'dismissed', summary: `did not add ${f.name || 'the client'}` })}><X className="size-3.5" />Dismiss</Button>
        <Button size="sm" variant="primary" loading={busy} disabled={!f.name.trim()} onClick={add}><UserPlus className="size-3.5" />Add client</Button>
      </>}>
      <div className="grid gap-2 sm:grid-cols-2">
        <Input aria-label="Name" placeholder="Name" value={f.name} onChange={e => set('name', e.target.value)} disabled={!!decision} className="sm:col-span-2 font-medium" />
        <Input aria-label="Handle" placeholder="@handle" value={f.handle} onChange={e => set('handle', e.target.value)} disabled={!!decision} />
        <Select aria-label="Channel" value={f.channel} onChange={e => set('channel', e.target.value)} disabled={!!decision}>
          <option value="">Channel…</option>
          {CHANNELS.map(c => <option key={c.id}>{c.id}</option>)}
        </Select>
        <Input aria-label="Link" placeholder="Website or link" value={f.url} onChange={e => set('url', e.target.value)} disabled={!!decision} />
        <Input aria-label="Contact" placeholder="Contact" value={f.contact} onChange={e => set('contact', e.target.value)} disabled={!!decision} />
        {(f.weakness || f.notes) && (
          <Textarea aria-label="Notes" value={[f.weakness && `Main gap: ${f.weakness}`, f.notes].filter(Boolean).join('\n\n')} disabled
            className="min-h-16 text-xs sm:col-span-2" />
        )}
      </div>
      {hasSwot && <p className="mt-2 text-xs text-muted">Includes a SWOT and a {f.score}/5 score.</p>}
    </Shell>
  )
}

// ── Analysis ───────────────────────────────────────────────
function AnalysisCard({ card, decision, onDecide, onOpenClient }: CardProps) {
  const { clients, update } = useData()
  const client = clients.find(c => c.id === card.input.client_id)
  const a = card.input.analysis as AiAnalysis | undefined
  const [busy, setBusy] = useState(false)
  if (!a?.swot) return null

  async function apply() {
    if (!client || !a) return
    setBusy(true)
    const ok = await update(client.id, {
      swot_s: a.swot.strengths, swot_w: a.swot.weaknesses, swot_o: a.swot.opportunities, swot_t: a.swot.threats,
      weakness: a.weakness, score: a.score,
    })
    setBusy(false)
    if (ok) onDecide({ status: 'applied', summary: `saved the SWOT, score and main gap to ${client.name}` })
  }

  return (
    <Shell icon={Wand2} title="Analysis" sub={<ClientLink client={client} onOpen={onOpenClient} />} decision={decision}
      footer={<>
        <Button size="sm" variant="ghost" onClick={() => onDecide({ status: 'dismissed', summary: `kept ${client?.name ?? 'the client'}'s record as it was` })}><X className="size-3.5" />Dismiss</Button>
        <Button size="sm" variant="primary" loading={busy} disabled={!client} onClick={apply}><Check className="size-3.5" />Save SWOT, score & gap</Button>
      </>}>
      <div className="space-y-3"><AnalysisView a={a} /></div>
    </Shell>
  )
}

// ── Task ───────────────────────────────────────────────────
function TaskCard({ card, decision, onDecide, onOpenClient }: CardProps) {
  const { clients, profiles } = useData()
  const { createClientTask } = useProjects()
  const client = clients.find(c => c.id === card.input.client_id)
  const [title, setTitle] = useState(String(card.input.title ?? ''))
  const [assignee, setAssignee] = useState(profiles.has(String(card.input.assignee_id)) ? String(card.input.assignee_id) : '')
  const [due, setDue] = useState(/^\d{4}-\d{2}-\d{2}$/.test(String(card.input.due_on)) ? String(card.input.due_on) : '')
  const [busy, setBusy] = useState(false)
  const people = [...profiles.values()].filter(p => p.is_active)

  async function add() {
    if (!client || !title.trim()) return
    setBusy(true)
    const t = await createClientTask(client.id, {
      title: title.trim(), description: String(card.input.description ?? ''), status: 'todo',
      priority: ([1, 2, 3].includes(Number(card.input.priority)) ? Number(card.input.priority) : 2) as 1 | 2 | 3,
      assignee_id: assignee || null, due_on: due || null,
    })
    setBusy(false)
    if (t) onDecide({ status: 'applied', summary: `added the task "${t.title}" on ${client.name}${assignee ? ` for ${displayName(profiles.get(assignee))}` : ''}` })
  }

  return (
    <Shell icon={ClipboardList} title="New task" sub={<ClientLink client={client} onOpen={onOpenClient} />} decision={decision}
      footer={<>
        <Button size="sm" variant="ghost" onClick={() => onDecide({ status: 'dismissed', summary: `did not add the task "${title}"` })}><X className="size-3.5" />Dismiss</Button>
        <Button size="sm" variant="primary" loading={busy} disabled={!client || !title.trim()} onClick={add}><Check className="size-3.5" />Add task</Button>
      </>}>
      <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
        <Input aria-label="Task" value={title} onChange={e => setTitle(e.target.value)} disabled={!!decision} />
        <Select aria-label="Assign to" value={assignee} onChange={e => setAssignee(e.target.value)} disabled={!!decision}>
          <option value="">Nobody</option>
          {people.map(p => <option key={p.id} value={p.id}>{displayName(p)}</option>)}
        </Select>
        <Input aria-label="Due" type="date" value={due} onChange={e => setDue(e.target.value)} disabled={!!decision} />
      </div>
      {!!card.input.description && <p className="mt-2 text-xs text-muted">{String(card.input.description)}</p>}
    </Shell>
  )
}

// ── Draft message ──────────────────────────────────────────
function DraftCard({ card, decision, onDecide, onOpenClient }: CardProps) {
  const { clients } = useData()
  const client = clients.find(c => c.id === card.input.client_id)
  const isEmail = card.input.format === 'email'
  const subject = String(card.input.subject ?? '')
  const [text, setText] = useState(String(card.input.message ?? ''))
  const [copied, setCopied] = useState(false)
  const phone = client ? phoneOf(client.contact) : null
  const email = client ? emailOf(client.contact) : null
  const where = isEmail ? 'Email' : String(card.input.channel || 'DM')

  async function copy() {
    await navigator.clipboard.writeText(subject ? `Subject: ${subject}\n\n${text}` : text)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
    if (!decision) onDecide({ status: 'applied', summary: `copied the ${where} draft for ${client?.name ?? 'the client'} to send` })
  }

  return (
    <Shell icon={PenLine} title={`${where} draft · ${card.input.language === 'sw' ? 'Kiswahili' : 'English'}`}
      sub={<ClientLink client={client} onOpen={onOpenClient} />} decision={decision?.status === 'dismissed' ? decision : undefined}>
      {subject && <p className="mb-2 text-sm"><span className="text-muted">Subject:</span> <b>{subject}</b></p>}
      <Textarea value={text} onChange={e => setText(e.target.value)} className="min-h-32 text-[13px]" aria-label="Draft" />
      {!!card.input.tip && <p className="mt-1 text-xs text-muted">💡 {String(card.input.tip)}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="sm" onClick={copy}>{copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}{copied ? 'Copied' : 'Copy'}</Button>
        {!isEmail && phone && (
          <a href={`https://wa.me/${phone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer noopener">
            <Button size="sm"><MessageCircle className="size-3.5" />WhatsApp</Button>
          </a>
        )}
        {isEmail && email && (
          <a href={`mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`}>
            <Button size="sm"><Mail className="size-3.5" />Email</Button>
          </a>
        )}
        {client?.url && (
          <a href={client.url} target="_blank" rel="noreferrer noopener"><Button size="sm" variant="ghost"><ExternalLink className="size-3.5" />Their link</Button></a>
        )}
      </div>
    </Shell>
  )
}

const CARDS: Record<string, (p: CardProps) => React.ReactNode> = {
  propose_client_update: ClientUpdateCard,
  propose_new_client: NewClientCard,
  show_analysis: AnalysisCard,
  propose_task: TaskCard,
  show_draft: DraftCard,
}

export function ChatCard(props: CardProps) {
  const C = CARDS[props.card.name]
  return C ? <C {...props} /> : null
}
