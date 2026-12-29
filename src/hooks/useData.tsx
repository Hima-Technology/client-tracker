import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import type { Client, ClientInput, PipelineStage, Profile } from '@/lib/types'
import { upsertById } from '@/lib/utils'
import { STAGES } from '@/lib/constants'
import { useLiveTable } from './useLiveTable'
import type { parseImport } from '@/lib/importExport'

interface DataState {
  clients: Client[]
  profiles: Map<string, Profile>
  /** The signed-in person is a super admin. */
  isAdmin: boolean
  setRole: (userId: string, role: 'admin' | 'member') => Promise<boolean>
  /** Super admin: remove someone from the team (keeps their history) or let them back in. */
  setActive: (userId: string, active: boolean) => Promise<boolean>
  loading: boolean
  error: string | null
  reload: () => Promise<void>
  create: (input: ClientInput) => Promise<Client | null>
  update: (id: string, patch: Partial<ClientInput>) => Promise<boolean>
  /** Pipeline columns, in board order. */
  stages: PipelineStage[]
  /** False until the pipeline columns migration has been run; the board then shows the six built-in columns. */
  pipelineReady: boolean
  /** The column a client is in (falls back to the first column of its status). */
  stageOf: (c: Pick<Client, 'stage_id' | 'status'>) => PipelineStage | undefined
  move: (id: string, stageId: string) => Promise<void>
  createStage: (input: Pick<PipelineStage, 'name' | 'kind' | 'color'>) => Promise<boolean>
  updateStage: (id: string, patch: Partial<Pick<PipelineStage, 'name' | 'kind' | 'color'>>) => Promise<boolean>
  moveStage: (id: string, dir: -1 | 1) => Promise<void>
  /** Moves the column's clients to `moveTo` first, so nobody is lost. */
  deleteStage: (id: string, moveTo: string | null) => Promise<boolean>
  remove: (id: string) => Promise<void>
  importRows: (rows: ReturnType<typeof parseImport>) => Promise<number>
}

const DataContext = createContext<DataState | null>(null)

/** Ids of the stand-in columns shown before the pipeline migration has run. */
const BUILTIN = 'builtin:'
const SETUP = 'In Supabase → SQL Editor, run supabase/migrations/20261225000000_pipeline_stages.sql, then reload.'

const upsertLocal = (list: Client[], c: Client) => {
  const i = list.findIndex(x => x.id === c.id)
  if (i === -1) return [...list, c]
  const next = list.slice()
  next[i] = c
  return next
}

export function DataProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const [clients, setClients] = useState<Client[]>([])
  const [profiles, setProfiles] = useState<Map<string, Profile>>(new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const clientsRef = useRef(clients)
  clientsRef.current = clients

  const reload = useCallback(async () => {
    const [c, p] = await Promise.all([
      supabase.from('clients').select('*').order('created_at', { ascending: false }),
      supabase.from('profiles').select('*'),
    ])
    if (c.error || p.error) {
      setError((c.error ?? p.error)!.message)
    } else {
      setError(null)
      setClients(c.data as Client[])
      setProfiles(new Map((p.data as Profile[]).map(x => [x.id, x])))
    }
    setLoading(false)
  }, [])

  const isAdmin = profiles.get(userId)?.role === 'admin'

  const setRole = useCallback(async (id: string, role: 'admin' | 'member') => {
    const { error } = await supabase.rpc('set_member_role', { p_user: id, p_role: role })
    if (error) {
      toast.error('Could not change role', {
        description: /set_member_role|schema cache/i.test(error.message)
          ? 'Run the team goals script (20261229000000_team_goals.sql) in Supabase first.' : error.message,
      })
      return false
    }
    setProfiles(m => {
      const next = new Map(m)
      const p = next.get(id)
      if (p) next.set(id, { ...p, role })
      return next
    })
    return true
  }, [])

  const setActive = useCallback(async (id: string, active: boolean) => {
    const { error } = await supabase.rpc('set_member_active', { p_user: id, p_active: active })
    if (error) {
      toast.error(active ? 'Could not restore access' : 'Could not remove', {
        description: /set_member_active|schema cache/i.test(error.message)
          ? 'Run the reminders script (20261230000000_goal_reminders.sql) in Supabase first.' : error.message,
      })
      return false
    }
    setProfiles(m => {
      const next = new Map(m)
      const p = next.get(id)
      if (p) next.set(id, { ...p, is_active: active, role: active ? p.role : 'member' })
      return next
    })
    return true
  }, [])

  useEffect(() => {
    reload()
    const channel = supabase
      .channel('clients-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'clients' }, payload => {
        if (payload.eventType === 'DELETE') {
          const id = (payload.old as { id?: string }).id
          setClients(list => list.filter(c => c.id !== id))
        } else {
          setClients(list => upsertLocal(list, payload.new as Client))
        }
      })
      .subscribe()
    return () => {
      supabase.removeChannel(channel)
    }
  }, [reload, userId])

  const create = useCallback(async (input: ClientInput) => {
    const { data, error } = await supabase.from('clients').insert(input).select().single()
    if (error) {
      toast.error('Could not add client', { description: error.message })
      return null
    }
    setClients(list => upsertLocal(list, data as Client))
    toast.success(`${input.name} added`)
    return data as Client
  }, [])

  const update = useCallback(async (id: string, patch: Partial<ClientInput>) => {
    const prev = clientsRef.current.find(c => c.id === id)
    if (!prev) return false
    setClients(list => upsertLocal(list, { ...prev, ...patch }))
    const { data, error } = await supabase.from('clients').update(patch).eq('id', id).select().single()
    if (error) {
      setClients(list => upsertLocal(list, prev))
      toast.error('Could not save changes', { description: error.message })
      return false
    }
    setClients(list => upsertLocal(list, data as Client))
    return true
  }, [])

  const stagesT = useLiveTable<PipelineStage>('pipeline_stages', 'position')
  const pipelineReady = stagesT.rows.length > 0
  const stages = useMemo(() => (pipelineReady
    ? stagesT.rows.slice().sort((a, b) => a.position - b.position)
    : STAGES.map((s, position): PipelineStage => ({
      id: BUILTIN + s.id, name: s.label, kind: s.id, color: s.hex, position, created_by: null, created_at: '',
    }))), [stagesT.rows, pipelineReady])
  const stageOf = useCallback(
    (c: Pick<Client, 'stage_id' | 'status'>) => stages.find(s => s.id === c.stage_id) ?? stages.find(s => s.kind === c.status),
    [stages],
  )

  const move = useCallback(async (id: string, stageId: string) => {
    const prev = clientsRef.current.find(c => c.id === id)
    const to = stages.find(s => s.id === stageId)
    if (!prev || !to || stageOf(prev)?.id === stageId) return
    const target = (s: PipelineStage) => (pipelineReady ? { stage_id: s.id, status: s.kind } : { status: s.kind })
    const ok = await update(id, target(to))
    if (ok) {
      const back = stageOf(prev)
      toast(`Moved to ${to.name}`, {
        description: prev.name,
        action: back ? { label: 'Undo', onClick: () => update(id, target(back)) } : undefined,
      })
    }
  }, [update, stages, stageOf, pipelineReady])

  const friendlyStage = (msg: string) =>
    /pipeline_stages_name_unique/.test(msg) ? 'A column with that name already exists.'
      : /schema cache|does not exist/i.test(msg) ? 'Run the pipeline columns migration in Supabase → SQL Editor first.'
        : msg

  const createStage = useCallback(async (input: Pick<PipelineStage, 'name' | 'kind' | 'color'>) => {
    if (!pipelineReady) { toast.error('One-time database update needed', { description: SETUP }); return false }
    const position = Math.max(-1, ...stagesT.rows.map(s => s.position)) + 1
    const { data, error } = await supabase.from('pipeline_stages').insert({ ...input, name: input.name.trim(), position }).select().single()
    if (error) { toast.error('Could not add column', { description: friendlyStage(error.message) }); return false }
    stagesT.setRows(l => upsertById(l, data as PipelineStage))
    return true
  }, [stagesT.rows, stagesT.setRows, pipelineReady])

  const updateStage = useCallback(async (id: string, patch: Partial<Pick<PipelineStage, 'name' | 'kind' | 'color'>>) => {
    if (id.startsWith(BUILTIN)) { toast.error('One-time database update needed', { description: SETUP }); return false }
    const prev = stagesT.rows.find(s => s.id === id)
    if (!prev) return false
    stagesT.setRows(l => upsertById(l, { ...prev, ...patch }))
    const { data, error } = await supabase.from('pipeline_stages').update(patch).eq('id', id).select().single()
    if (error) {
      stagesT.setRows(l => upsertById(l, prev))
      toast.error('Could not update column', { description: friendlyStage(error.message) })
      return false
    }
    stagesT.setRows(l => upsertById(l, data as PipelineStage))
    if (patch.kind) setClients(list => list.map(c => (c.stage_id === id ? { ...c, status: patch.kind! } : c)))
    return true
  }, [stagesT.rows, stagesT.setRows])

  const moveStage = useCallback(async (id: string, dir: -1 | 1) => {
    if (id.startsWith(BUILTIN)) { toast.error('One-time database update needed', { description: SETUP }); return }
    const i = stages.findIndex(s => s.id === id)
    if (i === -1 || !stages[i + dir]) return
    const order = stages.slice()
    ;[order[i], order[i + dir]] = [order[i + dir], order[i]]
    const changed = order.map((s, position) => ({ ...s, position })).filter(s => s.position !== stages.find(x => x.id === s.id)!.position)
    stagesT.setRows(l => changed.reduce(upsertById, l))
    const results = await Promise.all(changed.map(s => supabase.from('pipeline_stages').update({ position: s.position }).eq('id', s.id)))
    const failed = results.find(r => r.error)
    if (failed) { toast.error('Could not reorder columns', { description: failed.error!.message }); stagesT.reload() }
  }, [stages, stagesT.setRows, stagesT.reload])

  const deleteStage = useCallback(async (id: string, moveTo: string | null) => {
    if (id.startsWith(BUILTIN)) { toast.error('One-time database update needed', { description: SETUP }); return false }
    const target = stages.find(s => s.id === moveTo)
    const inIt = clientsRef.current.filter(c => stageOf(c)?.id === id)
    if (inIt.length) {
      if (!target) return false
      const { error } = await supabase.from('clients').update({ stage_id: target.id }).in('id', inIt.map(c => c.id))
      if (error) { toast.error('Could not move the clients', { description: error.message }); return false }
      setClients(list => list.map(c => (inIt.some(x => x.id === c.id) ? { ...c, stage_id: target.id, status: target.kind } : c)))
    }
    const { error, count } = await supabase.from('pipeline_stages').delete({ count: 'exact' }).eq('id', id)
    if (error || !count) {
      toast.error('Could not delete column', { description: error ? friendlyStage(error.message) : undefined })
      return false
    }
    stagesT.setRows(l => l.filter(s => s.id !== id))
    return true
  }, [stages, stageOf, stagesT.setRows])

  const remove = useCallback(async (id: string) => {
    const prev = clientsRef.current.find(c => c.id === id)
    if (!prev) return
    setClients(list => list.filter(c => c.id !== id))
    const { error } = await supabase.from('clients').delete().eq('id', id)
    if (error) {
      setClients(list => upsertLocal(list, prev))
      toast.error('Could not delete client', { description: error.message })
    } else {
      toast(`${prev.name} deleted`)
    }
  }, [])

  const importRows = useCallback(async (rows: ReturnType<typeof parseImport>) => {
    // Rows with a legacy_id are skipped if already imported, so re-importing is safe.
    const withId = rows.filter(r => r.legacy_id)
    const withoutId = rows.filter(r => !r.legacy_id)
    let count = 0
    if (withId.length) {
      const { data, error } = await supabase
        .from('clients')
        .upsert(withId, { onConflict: 'legacy_id', ignoreDuplicates: true })
        .select('id')
      if (error) throw error
      count += data?.length ?? 0
    }
    if (withoutId.length) {
      const { data, error } = await supabase.from('clients').insert(withoutId).select('id')
      if (error) throw error
      count += data?.length ?? 0
    }
    await reload()
    return count
  }, [reload])

  const value = useMemo(
    () => ({
      clients, profiles, isAdmin, setRole, setActive, loading, error, reload, create, update, move, remove, importRows,
      stages, pipelineReady, stageOf, createStage, updateStage, moveStage, deleteStage,
    }),
    [clients, profiles, isAdmin, setRole, setActive, loading, error, reload, create, update, move, remove, importRows,
      stages, pipelineReady, stageOf, createStage, updateStage, moveStage, deleteStage],
  )

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>
}

export function useData() {
  const ctx = useContext(DataContext)
  if (!ctx) throw new Error('useData must be used inside DataProvider')
  return ctx
}
