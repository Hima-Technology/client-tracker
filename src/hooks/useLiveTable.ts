import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { upsertById } from '@/lib/utils'

/** A table kept in sync with Postgres through Realtime. */
export function useLiveTable<T extends { id: string }>(table: string, orderBy = 'created_at') {
  const [rows, setRows] = useState<T[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    const { data, error } = await supabase.from(table).select('*').order(orderBy, { ascending: true })
    if (error) setError(error.message)
    else { setError(null); setRows(data as T[]) }
    setLoading(false)
  }, [table, orderBy])

  useEffect(() => {
    reload()
    const channel = supabase
      .channel(`${table}-sync-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table }, payload => {
        if (payload.eventType === 'DELETE') {
          const id = (payload.old as { id?: string }).id
          setRows(list => list.filter(r => r.id !== id))
        } else {
          setRows(list => upsertById(list, payload.new as T))
        }
      })
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [reload, table])

  return { rows, setRows, loading, error, reload }
}
