import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import type { GoalStatRow, ProjectLog } from '@/lib/types'
import { addDays, isoDate, weekStart } from '@/lib/utils'

/** The project's append-only log (includes deleted tasks), live. */
export function useProjectLogs(projectId: string, limit = 200) {
  const [items, setItems] = useState<ProjectLog[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    supabase.from('project_logs').select('*').eq('project_id', projectId)
      .order('created_at', { ascending: false }).limit(limit)
      .then(({ data }) => {
        if (!alive) return
        setItems((data as ProjectLog[]) ?? [])
        setLoading(false)
      })
    const channel = supabase
      .channel(`project-logs-${projectId}-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'project_logs', filter: `project_id=eq.${projectId}` }, payload => {
        const l = payload.new as ProjectLog
        setItems(list => (list.some(x => x.id === l.id) ? list : [l, ...list].slice(0, limit)))
      })
      .subscribe()
    return () => { alive = false; supabase.removeChannel(channel) }
  }, [projectId, limit])

  return { items, loading }
}

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

export interface WeekStats {
  /** week (YYYY-MM-DD Monday) → metric → user id ('' if unknown) → count */
  get: (week: string, metric: string, scope: 'project' | 'all') => Map<string, number>
  weeks: string[]
  loading: boolean
}

/**
 * Weekly goal counts for the last `weeks` weeks, for this project's clients and for the whole pipeline.
 * `refreshKey` should change whenever clients or tasks change so the numbers stay current.
 */
export function useGoalStats(projectId: string | null, weeks: number, refreshKey: unknown): WeekStats {
  const [rows, setRows] = useState<{ project: GoalStatRow[]; all: GoalStatRow[] }>({ project: [], all: [] })
  const [loading, setLoading] = useState(true)
  const from = weekStart(-(weeks - 1))
  const to = addDays(weekStart(0), 7)
  const fromISO = from.toISOString()
  const toISO = to.toISOString()

  useEffect(() => {
    let alive = true
    const t = setTimeout(async () => {
      const args = { p_from: fromISO, p_to: toISO, p_tz: TZ }
      // Team goals (no project) only need the whole-pipeline counts.
      const [p, a] = await Promise.all([
        projectId ? supabase.rpc('goal_stats', { ...args, p_project: projectId }) : Promise.resolve({ data: [] }),
        supabase.rpc('goal_stats', { ...args, p_project: null }),
      ])
      if (!alive) return
      setRows({ project: (p.data as GoalStatRow[]) ?? [], all: (a.data as GoalStatRow[]) ?? [] })
      setLoading(false)
    }, 300)
    return () => { alive = false; clearTimeout(t) }
  }, [projectId, fromISO, toISO, refreshKey])

  const weekList = Array.from({ length: weeks }, (_, i) => isoDate(weekStart(-(weeks - 1) + i)))

  const get = (week: string, metric: string, scope: 'project' | 'all') => {
    const m = new Map<string, number>()
    for (const r of rows[scope]) {
      if (r.week !== week || r.metric !== metric) continue
      const k = r.user_id ?? ''
      m.set(k, (m.get(k) ?? 0) + r.n)
    }
    return m
  }

  return { get, weeks: weekList, loading }
}
