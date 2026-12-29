import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'

/** A content block as the Messages API returns it; kept unchanged so the conversation can be sent back as-is. */
export interface ChatBlock {
  type: string
  text?: string
  id?: string
  name?: string
  input?: Record<string, unknown>
  tool_use_id?: string
  content?: unknown
  [k: string]: unknown
}
export interface ChatMessage { role: 'user' | 'assistant'; content: string | ChatBlock[] }

/** What the person did with a card: reported to Claude with their next message. */
export interface CardDecision { status: 'applied' | 'dismissed'; summary: string; reported?: boolean }

interface Stored { messages: ChatMessage[]; decisions: Record<string, CardDecision> }

const key = (userId: string) => `ct-claude-chat-${userId}`
const load = (userId: string): Stored => {
  try { return JSON.parse(localStorage.getItem(key(userId)) ?? '') as Stored } catch { return { messages: [], decisions: {} } }
}

export const CARD_TOOLS = ['propose_client_update', 'propose_new_client', 'show_analysis', 'propose_task', 'show_draft'] as const
export type CardTool = typeof CARD_TOOLS[number]
export const isCard = (b: ChatBlock): b is ChatBlock & { id: string; name: CardTool; input: Record<string, unknown> } =>
  b.type === 'tool_use' && CARD_TOOLS.includes(b.name as CardTool)

/** The chat with Claude, kept in this browser per person. The conversation is append-only. */
export function useClaudeChat(userId: string) {
  const [state, setState] = useState<Stored>(() => load(userId))
  const [busy, setBusy] = useState(false)
  const stateRef = useRef(state)
  stateRef.current = state

  useEffect(() => {
    try { localStorage.setItem(key(userId), JSON.stringify(state)) } catch { /* storage full: keep in memory */ }
  }, [userId, state])

  const decide = useCallback((cardId: string, d: Omit<CardDecision, 'reported'>) =>
    setState(s => ({ ...s, decisions: { ...s.decisions, [cardId]: d } })), [])

  const send = useCallback(async (text: string, opts: { contextClientId?: string | null; research?: boolean } = {}) => {
    const t = text.trim()
    if (!t || busy) return
    const { messages, decisions } = stateRef.current
    const pending = Object.entries(decisions).filter(([, d]) => !d.reported)
    const content: ChatBlock[] = []
    if (pending.length) {
      content.push({ type: 'text', text: `[What I did with your cards]\n${pending.map(([, d]) => `- ${d.status}: ${d.summary}`).join('\n')}` })
    }
    content.push({ type: 'text', text: t })
    const userMsg: ChatMessage = { role: 'user', content }
    const next = [...messages, userMsg]
    const reportedDecisions = Object.fromEntries(Object.entries(decisions).map(([k, d]) => [k, { ...d, reported: true }]))
    setState({ messages: next, decisions: reportedDecisions })
    setBusy(true)

    const { data, error } = await supabase.functions.invoke('ai-assist', {
      body: { action: 'chat', messages: next, context_client_id: opts.contextClientId ?? null, research: opts.research ?? true },
    })
    setBusy(false)
    if (error) {
      let msg = error.message
      const ctx = (error as { context?: Response }).context
      if (ctx && typeof ctx.json === 'function') {
        try { msg = (await ctx.json()).error ?? msg } catch { /* keep the generic message */ }
      }
      if (/Failed to send a request|Requested function was not found/i.test(msg)) {
        msg = 'The ai-assist function is not deployed on Supabase yet. A super admin deploys it under Edge Functions (see README).'
      }
      toast.error('Claude could not answer', { description: msg })
      // Take the message back out so the conversation stays valid; keep the text for retrying.
      setState({ messages, decisions })
      return t
    }
    const added = (data as { messages: ChatMessage[] }).messages ?? []
    setState(s => ({ ...s, messages: [...s.messages, ...added] }))
    return null
  }, [busy])

  const reset = useCallback(() => setState({ messages: [], decisions: {} }), [])

  return { messages: state.messages, decisions: state.decisions, busy, send, decide, reset }
}
