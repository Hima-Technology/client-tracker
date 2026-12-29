import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Bot, Globe, Loader2, RotateCcw, Search, SendHorizonal, Users, X } from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import { useData } from '@/hooks/useData'
import { useAiKey } from '@/hooks/useAiKey'
import { NeedsClaudeKey } from '../NeedsClaudeKey'
import { isCard, useClaudeChat, type ChatBlock, type ChatMessage } from '@/hooks/useClaudeChat'
import { cn } from '@/lib/utils'
import { Button, Sheet, Textarea } from '../ui'
import { ChatCard } from './ChatCards'

const READ_LABEL: Record<string, (i: Record<string, unknown>) => string> = {
  search_clients: i => (i.query ? `Searched clients for “${String(i.query)}”` : 'Looked through the clients'),
  get_client: () => 'Read a client record',
  list_team: () => 'Checked the team',
  pipeline_overview: () => 'Checked the pipeline and weekly goals',
}

const blocks = (m: ChatMessage): ChatBlock[] => (typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content)

function Step({ icon: Icon, children }: { icon: typeof Search; children: React.ReactNode }) {
  return <p className="flex items-center gap-1.5 text-xs text-subtle"><Icon className="size-3" />{children}</p>
}

/**
 * Chat with Claude that answers with cards: fill in or change a client, add a client, show an analysis,
 * propose a task or write a message. Claude never changes data itself; the person applies each card.
 */
export function AssistantSheet({ open, onClose, contextClientId, onOpenClient }: {
  open: boolean; onClose: () => void; contextClientId: string | null; onOpenClient: (id: string) => void
}) {
  const { session } = useAuth()
  const { clients } = useData()
  const { messages, decisions, busy, send, decide, reset } = useClaudeChat(session!.user.id)
  const { hasKey, loading: keyLoading, reload: reloadKey } = useAiKey(session!.user.id)
  useEffect(() => { if (open) reloadKey() }, [open, reloadKey])
  const [text, setText] = useState('')
  const [research, setResearch] = useState(true)
  const end = useRef<HTMLDivElement>(null)
  const ctx = contextClientId ? clients.find(c => c.id === contextClientId) : undefined

  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }) }, [messages.length, busy, open])

  async function submit(e?: FormEvent, preset?: string) {
    e?.preventDefault()
    const t = preset ?? text
    if (!t.trim()) return
    setText('')
    const failed = await send(t, { contextClientId, research })
    if (failed) setText(failed)
  }

  const suggestions = ctx ? [
    `Analyse ${ctx.name} and fill in anything missing`,
    `Write a WhatsApp follow-up to ${ctx.name} in Kiswahili`,
    `What should we do next with ${ctx.name}? Suggest tasks`,
  ] : [
    'Who should I follow up with this week?',
    'How is the team doing on this week’s goals?',
    'Add a new client from this: ',
  ]

  return (
    <Sheet open={open} onClose={onClose} label="Claude assistant" className="max-w-3xl">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <span className="flex size-8 items-center justify-center rounded-lg bg-accent-soft text-accent"><Bot className="size-4" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">Claude</p>
          <p className="truncate text-xs text-muted">{ctx ? <>About <b>{ctx.name}</b> · </> : null}Reads the CRM and the web; you apply every change.</p>
        </div>
        {messages.length > 0 && <Button size="sm" variant="ghost" onClick={reset} disabled={busy}><RotateCcw className="size-3.5" />New chat</Button>}
        <Button size="icon-sm" variant="ghost" aria-label="Close" onClick={onClose}><X className="size-4" /></Button>
      </div>

      <div className="scroll-thin flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {!keyLoading && !hasKey && <NeedsClaudeKey />}
        {!messages.length && hasKey && (
          <div className="mx-auto max-w-md py-8 text-center">
            <Bot className="mx-auto mb-3 size-8 text-accent" />
            <p className="mb-1 font-medium">Ask Claude to fill in details, analyse, plan or write.</p>
            <p className="mb-4 text-sm text-muted">Paste an Instagram bio or a link and it fills a new client card. Ask for an analysis and it shows the SWOT ready to save. Nothing changes until you press Apply.</p>
            <div className="grid gap-2">
              {suggestions.map(s => (
                <button key={s} type="button" onClick={() => (s.endsWith(': ') ? setText(s) : submit(undefined, s))}
                  className="rounded-xl border border-line px-3 py-2 text-left text-sm hover:border-line-strong hover:bg-surface-2">{s}</button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m, mi) => {
          const bs = blocks(m)
          if (m.role === 'user') {
            const texts = bs.filter(b => b.type === 'text' && b.text && !b.text.startsWith('[What I did with your cards]'))
            if (!texts.length) return null
            return (
              <div key={mi} className="flex justify-end">
                <p className="max-w-[85%] whitespace-pre-line rounded-2xl rounded-br-md bg-accent px-3 py-2 text-sm text-white">{texts.map(b => b.text).join('\n')}</p>
              </div>
            )
          }
          return (
            <div key={mi} className="space-y-2">
              {bs.map((b, bi) => {
                if (b.type === 'text' && b.text?.trim()) {
                  return <p key={bi} className="max-w-[90%] whitespace-pre-line text-sm leading-relaxed">{b.text}</p>
                }
                if (isCard(b)) {
                  return <ChatCard key={b.id} card={b} decision={decisions[b.id]} onDecide={d => decide(b.id, d)} onOpenClient={onOpenClient} />
                }
                if (b.type === 'tool_use' && b.name && READ_LABEL[b.name]) {
                  return <Step key={bi} icon={b.name === 'list_team' ? Users : Search}>{READ_LABEL[b.name](b.input ?? {})}</Step>
                }
                if (b.type === 'server_tool_use' && b.name === 'web_search') {
                  return <Step key={bi} icon={Globe}>Searched the web for “{String(b.input?.query ?? '')}”</Step>
                }
                if (b.type === 'server_tool_use' && b.name === 'web_fetch') {
                  return <Step key={bi} icon={Globe}>Read {String(b.input?.url ?? 'a page').replace(/^https?:\/\//, '').slice(0, 60)}</Step>
                }
                return null
              })}
            </div>
          )
        })}

        {busy && <p className="flex items-center gap-2 text-sm text-muted"><Loader2 className="size-4 animate-spin" />Claude is working… research can take a minute.</p>}
        <div ref={end} />
      </div>

      <form onSubmit={submit} className="border-t border-line bg-surface px-4 py-3">
        <div className="flex items-end gap-2">
          <Textarea value={text} onChange={e => setText(e.target.value)} rows={2} disabled={busy}
            placeholder={ctx ? `Ask about ${ctx.name}, or paste details to fill in…` : 'Ask, or paste details about a business…'}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit() } }}
            className="min-h-11 flex-1 resize-none" />
          <Button type="submit" variant="primary" size="icon" aria-label="Send" disabled={busy || !text.trim()}><SendHorizonal className="size-4" /></Button>
        </div>
        <label className={cn('mt-2 flex items-center gap-1.5 text-xs text-muted')}>
          <input type="checkbox" checked={research} onChange={e => setResearch(e.target.checked)} className="size-3.5 accent-[var(--color-accent)]" />
          <Globe className="size-3" />Allow web research · Enter to send, Shift + Enter for a new line
        </label>
      </form>
    </Sheet>
  )
}
