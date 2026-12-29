import { useEffect, useState } from 'react'
import { Check, Copy, ExternalLink, Globe, Mail, MessageCircle, PenLine, Sparkles, Wand2 } from 'lucide-react'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import { useData } from '@/hooks/useData'
import { useAuth } from '@/hooks/useAuth'
import { useAiKey } from '@/hooks/useAiKey'
import { NeedsClaudeKey } from './NeedsClaudeKey'
import { CHANNELS, SWOT } from '@/lib/constants'
import type { AiAnalysis, AiDraft, AiRun, Client, ClientInput, DraftInput } from '@/lib/types'
import { cn, displayName, formatDate, timeAgo } from '@/lib/utils'
import { Button, Field, Select, Stars, Textarea } from './ui'
import { Segmented } from './projects/bits'

export const OFFER: Record<AiAnalysis['offer']['service'], string> = {
  website: 'New website', website_redesign: 'Website redesign', system: 'Business system',
  hosting: 'Hosting', social_media: 'Social media', other: 'Other',
}
const PURPOSES: { id: DraftInput['purpose']; label: string }[] = [
  { id: 'first_contact', label: 'First contact' },
  { id: 'follow_up', label: 'Follow-up' },
  { id: 'proposal', label: 'Proposal / offer' },
  { id: 'thank_you', label: 'Thank you' },
]
export const SETUP_HINT = 'Set up the Claude assistant first: run 20261231000000_ai_assist.sql and 20270101000000_personal_ai_keys.sql, and deploy the ai-assist Edge Function (see README).'

/** Call the ai-assist Edge Function; the API key stays on the server. */
async function callClaude(body: Record<string, unknown>): Promise<AiRun | null> {
  const { data, error } = await supabase.functions.invoke('ai-assist', { body })
  if (error) {
    let msg = error.message
    const ctx = (error as { context?: Response }).context
    if (ctx && typeof ctx.json === 'function') {
      try { msg = (await ctx.json()).error ?? msg } catch { /* keep the generic message */ }
    }
    if (/Failed to send a request|Requested function was not found/i.test(msg)) msg = SETUP_HINT
    toast.error('Claude could not help', { description: msg })
    return null
  }
  return (data as { run: AiRun }).run
}

export const phoneOf = (s: string) => {
  const digits = s.replace(/[^\d+]/g, '')
  return digits.replace(/\D/g, '').length >= 9 ? digits.replace(/^\+/, '').replace(/^0/, '255') : null
}
export const emailOf = (s: string) => s.match(/[^\s@]+@[^\s@]+\.[^\s@]+/)?.[0] ?? null

/**
 * The client's Claude tab: analyse them (SWOT, score, offer, next steps) and draft emails / DMs.
 * "Use in client" fills the form so the person reviews and saves it.
 */
export function ClaudePanel({ client, onApply }: { client: Client; onApply: (patch: Partial<ClientInput>) => void }) {
  const { profiles } = useData()
  const { session } = useAuth()
  const { hasKey, loading: keyLoading } = useAiKey(session?.user.id)
  const [runs, setRuns] = useState<AiRun[]>([])
  const [shown, setShown] = useState<{ analysis: AiRun | null; draft: AiRun | null }>({ analysis: null, draft: null })

  useEffect(() => {
    let alive = true
    supabase.from('ai_runs').select('*').eq('client_id', client.id).order('created_at', { ascending: false }).limit(30)
      .then(({ data }) => {
        if (!alive || !data) return
        const list = data as AiRun[]
        setRuns(list)
        setShown({ analysis: list.find(r => r.kind === 'analysis') ?? null, draft: list.find(r => r.kind === 'draft') ?? null })
      })
    return () => { alive = false }
  }, [client.id])

  const add = (r: AiRun) => {
    setRuns(l => [r, ...l])
    setShown(s => ({ ...s, [r.kind]: r }))
  }

  return (
    <div className="space-y-5">
      <p className="flex items-start gap-2 rounded-xl bg-accent-soft px-3 py-2 text-xs text-muted">
        <Sparkles className="mt-0.5 size-3.5 shrink-0 text-accent" />
        <span>Claude reads this client's details and history (and, if you allow it, their website) to help. It can be wrong, so check before you use it. Every result is kept below for the team.</span>
      </p>
      {!keyLoading && !hasKey && <NeedsClaudeKey />}
      <AnalyseCard client={client} run={shown.analysis} onRun={add} onApply={onApply}
        previous={shown.analysis ? runs.filter(r => r.kind === 'analysis' && r.created_at < shown.analysis!.created_at)[0] ?? null : null} />
      <DraftCard client={client} run={shown.draft} onRun={add} />

      {runs.length > 0 && (
        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-subtle">History</h3>
          <ul className="divide-y divide-line rounded-xl border border-line">
            {runs.map((r, i) => {
              const active = shown[r.kind] === r
              return (
                <li key={r.id ?? i}>
                  <button type="button" onClick={() => setShown(s => ({ ...s, [r.kind]: r }))}
                    className={cn('flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-surface-2', active && 'bg-surface-2')}>
                    {r.kind === 'analysis' ? <Wand2 className="size-3.5 text-muted" /> : <PenLine className="size-3.5 text-muted" />}
                    <span className="min-w-0 flex-1 truncate">
                      {r.kind === 'analysis' ? 'Analysis' : `${r.input.format === 'email' ? 'Email' : `${r.input.channel || 'DM'}`} · ${PURPOSES.find(p => p.id === r.input.purpose)?.label ?? ''} · ${r.input.language === 'sw' ? 'Kiswahili' : 'English'}`}
                    </span>
                    <span className="shrink-0 text-xs text-subtle">{displayName(profiles.get(r.created_by ?? ''))} · {timeAgo(r.created_at)}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </div>
  )
}

function Card({ icon: Icon, title, children, action }: { icon: typeof Sparkles; title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-surface p-4 shadow-card">
      <div className="mb-3 flex items-center gap-2">
        <span className="flex size-7 items-center justify-center rounded-lg bg-accent-soft text-accent"><Icon className="size-3.5" /></span>
        <h3 className="mr-auto text-sm font-semibold">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  )
}

function List({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null
  return (
    <div>
      <p className="mb-1 text-xs font-semibold text-muted">{title}</p>
      <ul className="list-disc space-y-0.5 pl-5 text-sm">{items.map((t, i) => <li key={i}>{t}</li>)}</ul>
    </div>
  )
}

/** The analysis itself: what's new, summary, score, gap, offer, SWOT, lists and sources. */
export function AnalysisView({ a, since }: { a: AiAnalysis; since?: string }) {
  return (
    <>
    {!!a.whats_new?.length && (
      <div className="rounded-xl border border-accent/30 bg-accent-soft p-3">
        <List title={`What's new${since ? ` since ${formatDate(since)}` : ''}`} items={a.whats_new} />
      </div>
    )}
    <p className="text-sm">{a.summary}</p>
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
      <span className="flex items-center gap-1.5"><Stars value={a.score} /> <span className="text-muted">{a.score_reason}</span></span>
    </div>
    <div className="rounded-xl bg-surface-2 p-3 text-sm">
      <p><b>Main gap:</b> {a.weakness}</p>
      <p className="mt-1"><b>Offer:</b> {OFFER[a.offer.service]} — {a.offer.pitch}</p>
    </div>
    <div className="grid gap-2 sm:grid-cols-2">
      {SWOT.map(s => {
        const text = { swot_s: a.swot.strengths, swot_w: a.swot.weaknesses, swot_o: a.swot.opportunities, swot_t: a.swot.threats }[s.key]
        return (
          <div key={s.key} className={cn('rounded-xl border p-3', s.bg, s.border)}>
            <p className={cn('mb-1 text-xs font-semibold', s.text)}>{s.label}</p>
            <p className="whitespace-pre-line text-[13px]">{text}</p>
          </div>
        )
      })}
    </div>
    <List title="Talking points" items={a.talking_points} />
    <List title="Next steps" items={a.next_steps} />
    <List title="Missing from the record" items={a.missing_info} />
    {a.sources.length > 0 && (
      <div>
        <p className="mb-1 text-xs font-semibold text-muted">Looked at</p>
        <ul className="space-y-0.5 text-xs">
          {a.sources.map(u => (
            <li key={u}><a href={u} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-accent hover:underline">
              <ExternalLink className="size-3" />{u.replace(/^https?:\/\//, '').slice(0, 70)}</a></li>
          ))}
        </ul>
      </div>
    )}
    </>
  )
}

function AnalyseCard({ client, run, previous, onRun, onApply }: {
  client: Client; run: AiRun | null; previous: AiRun | null; onRun: (r: AiRun) => void; onApply: (patch: Partial<ClientInput>) => void
}) {
  const [research, setResearch] = useState(true)
  const [busy, setBusy] = useState(false)
  const a = run?.kind === 'analysis' ? run.output : null

  async function analyse() {
    setBusy(true)
    const r = await callClaude({ action: 'analyse', client_id: client.id, research })
    setBusy(false)
    if (r) onRun(r)
  }

  function useIt() {
    if (!a) return
    onApply({
      swot_s: a.swot.strengths, swot_w: a.swot.weaknesses, swot_o: a.swot.opportunities, swot_t: a.swot.threats,
      weakness: a.weakness, score: a.score,
    })
    toast.success('Filled in from Claude', { description: 'Check the SWOT tab, then press Save changes.' })
  }

  function addSteps() {
    if (!a) return
    const block = `Next steps (Claude):\n${a.next_steps.map(s => `- ${s}`).join('\n')}`
    onApply({ notes: client.notes.trim() ? `${client.notes.trim()}\n\n${block}` : block })
    toast.success('Added to notes', { description: 'Check the Details tab, then press Save changes.' })
  }

  return (
    <Card icon={Wand2} title="Analyse this client"
      action={<Button size="sm" variant="primary" loading={busy} onClick={analyse}><Sparkles className="size-3.5" />{a ? 'Analyse again' : 'Analyse'}</Button>}>
      <label className="mb-3 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={research} onChange={e => setResearch(e.target.checked)} className="size-4 accent-[var(--color-accent)]" />
        <Globe className="size-3.5 text-muted" />Look at their website and online presence first
      </label>
      {busy && <p className="text-sm text-muted">{research ? 'Claude is looking them up and writing the analysis… this can take a minute.' : 'Claude is writing the analysis…'}</p>}
      {!busy && !a && <p className="text-sm text-muted">Get a SWOT, a 1–5 prospect score, the best offer, talking points and next steps. Analyse again any time: Claude compares with the last analysis and shows what's new.</p>}
      {!busy && a && (
        <div className="space-y-4">
          <AnalysisView a={a} since={previous?.created_at} />
          <div className="flex flex-wrap gap-2 border-t border-line pt-3">
            <Button size="sm" variant="primary" onClick={useIt}><Check className="size-3.5" />Use SWOT, score & gap</Button>
            {a.next_steps.length > 0 && <Button size="sm" onClick={addSteps}>Add next steps to notes</Button>}
          </div>
        </div>
      )}
    </Card>
  )
}

function DraftCard({ client, run, onRun }: { client: Client; run: AiRun | null; onRun: (r: AiRun) => void }) {
  const defaultDm = CHANNELS.some(c => c.id === client.channel) && !['Email', 'Website', 'Phone', 'Referral'].includes(client.channel)
    ? client.channel : 'WhatsApp'
  const [form, setForm] = useState<DraftInput>({
    format: client.channel === 'Email' ? 'email' : 'dm', channel: defaultDm, language: 'en',
    purpose: client.status === 'new' || client.status === 'audited' ? 'first_contact' : 'follow_up', instructions: '',
  })
  const [busy, setBusy] = useState(false)
  const d: AiDraft | null = run?.kind === 'draft' ? run.output : null
  const [text, setText] = useState('')
  const [copied, setCopied] = useState(false)
  useEffect(() => { setText(d?.message ?? '') }, [run])

  async function draft() {
    setBusy(true)
    const r = await callClaude({ action: 'draft', client_id: client.id, ...form, channel: form.format === 'dm' ? form.channel : undefined })
    setBusy(false)
    if (r) onRun(r)
  }

  async function copy() {
    const full = d?.subject ? `Subject: ${d.subject}\n\n${text}` : text
    await navigator.clipboard.writeText(full)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  const phone = phoneOf(client.contact)
  const email = emailOf(client.contact)
  const isEmail = run?.kind === 'draft' && run.input.format === 'email'

  return (
    <Card icon={PenLine} title="Draft an email or DM">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Type">
          <Segmented value={form.format} onChange={v => setForm(f => ({ ...f, format: v }))}
            options={[{ id: 'dm', label: 'DM' }, { id: 'email', label: 'Email' }]} />
        </Field>
        <Field label="Language">
          <Segmented value={form.language} onChange={v => setForm(f => ({ ...f, language: v }))}
            options={[{ id: 'en', label: 'English' }, { id: 'sw', label: 'Kiswahili' }]} />
        </Field>
        {form.format === 'dm' && (
          <Field label="Where" htmlFor="ai-channel">
            <Select id="ai-channel" value={form.channel} onChange={e => setForm(f => ({ ...f, channel: e.target.value }))}>
              {['WhatsApp', 'Instagram', 'Facebook', 'LinkedIn', 'Twitter/X'].map(c => <option key={c}>{c}</option>)}
            </Select>
          </Field>
        )}
        <Field label="Purpose" htmlFor="ai-purpose">
          <Select id="ai-purpose" value={form.purpose} onChange={e => setForm(f => ({ ...f, purpose: e.target.value as DraftInput['purpose'] }))}>
            {PURPOSES.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
          </Select>
        </Field>
        <Field label="Anything to include (optional)" htmlFor="ai-extra" className="sm:col-span-2">
          <Textarea id="ai-extra" value={form.instructions} onChange={e => setForm(f => ({ ...f, instructions: e.target.value }))}
            placeholder="e.g. Offer a free website check this week; mention our TAMWA project" className="min-h-16" />
        </Field>
      </div>
      <div className="mt-3 flex justify-end">
        <Button size="sm" variant="primary" loading={busy} onClick={draft}><Sparkles className="size-3.5" />{d ? 'Write another' : 'Write draft'}</Button>
      </div>

      {d && !busy && (
        <div className="mt-4 space-y-2 border-t border-line pt-4">
          {d.subject && <p className="text-sm"><span className="text-muted">Subject:</span> <b>{d.subject}</b></p>}
          <Textarea value={text} onChange={e => setText(e.target.value)} className="min-h-40 text-[13px]" aria-label="Draft message" />
          {d.tip && <p className="text-xs text-muted">💡 {d.tip}</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={copy}>{copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}{copied ? 'Copied' : 'Copy'}</Button>
            {!isEmail && phone && (
              <a href={`https://wa.me/${phone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer noopener">
                <Button size="sm"><MessageCircle className="size-3.5" />Open in WhatsApp</Button>
              </a>
            )}
            {isEmail && email && (
              <a href={`mailto:${email}?subject=${encodeURIComponent(d.subject)}&body=${encodeURIComponent(text)}`}>
                <Button size="sm"><Mail className="size-3.5" />Open in email</Button>
              </a>
            )}
          </div>
          <p className="text-[11px] text-subtle">Nothing is sent automatically. After you send it, move the client to <b>Contacted</b> so it counts toward your weekly goal.</p>
        </div>
      )}
    </Card>
  )
}
