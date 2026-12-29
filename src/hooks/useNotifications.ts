import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import type { AppNotification } from '@/lib/types'

/** The signed-in person's notifications, live. New ones pop a toast (and a desktop notification if allowed). */
export function useNotifications(userId: string, onOpen: (n: AppNotification) => void) {
  const [items, setItems] = useState<AppNotification[]>([])
  const onOpenRef = useRef(onOpen)
  onOpenRef.current = onOpen

  useEffect(() => {
    let alive = true
    supabase.from('notifications').select('*').eq('user_id', userId)
      .order('created_at', { ascending: false }).limit(50)
      .then(({ data }) => { if (alive) setItems((data as AppNotification[]) ?? []) })

    const channel = supabase
      .channel(`notifications-${userId}-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` }, payload => {
        if (payload.eventType === 'INSERT') {
          const n = payload.new as AppNotification
          setItems(list => (list.some(x => x.id === n.id) ? list : [n, ...list].slice(0, 50)))
          toast(n.title, { description: n.body, action: n.project_id || n.client_id || n.goal_id ? { label: 'Open', onClick: () => onOpenRef.current(n) } : undefined })
          if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
            const desktop = new Notification(n.title, { body: n.body, tag: n.id })
            desktop.onclick = () => { window.focus(); onOpenRef.current(n) }
          }
        } else if (payload.eventType === 'UPDATE') {
          const n = payload.new as AppNotification
          setItems(list => list.map(x => (x.id === n.id ? n : x)))
        } else if (payload.eventType === 'DELETE') {
          const id = (payload.old as { id?: string }).id
          setItems(list => list.filter(x => x.id !== id))
        }
      })
      .subscribe()
    return () => { alive = false; supabase.removeChannel(channel) }
  }, [userId])

  const markRead = useCallback(async (ids: string[]) => {
    if (!ids.length) return
    const now = new Date().toISOString()
    setItems(list => list.map(x => (ids.includes(x.id) && !x.read_at ? { ...x, read_at: now } : x)))
    await supabase.from('notifications').update({ read_at: now }).in('id', ids).is('read_at', null)
  }, [])

  const clearAll = useCallback(async () => {
    setItems([])
    await supabase.from('notifications').delete().eq('user_id', userId)
  }, [userId])

  return { items, unread: items.filter(n => !n.read_at).length, markRead, clearAll }
}
