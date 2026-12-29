import { useState } from 'react'
import { Bell, BellRing, CheckCheck, ListChecks, Trash2, UserCheck, UserMinus, Crown, Users, Target, Trophy } from 'lucide-react'
import { useData } from '@/hooks/useData'
import { useNotifications } from '@/hooks/useNotifications'
import type { AppNotification } from '@/lib/types'
import { cn, displayName, timeAgo } from '@/lib/utils'
import { Avatar, Button } from './ui'
import { Menu } from './ui/Menu'

const KIND_ICON: Record<AppNotification['kind'], typeof Bell> = {
  task_assigned: UserCheck,
  task_unassigned: UserMinus,
  task_done: ListChecks,
  task_deleted: Trash2,
  project_member: Users,
  project_lead: Crown,
  goal_reminder: Target,
  goal_met: Trophy,
}

export function NotificationBell({ userId, onOpen }: { userId: string; onOpen: (n: AppNotification) => void }) {
  const { profiles } = useData()
  const { items, unread, markRead, clearAll } = useNotifications(userId, onOpen)
  const [perm, setPerm] = useState(() => ('Notification' in window ? Notification.permission : 'denied'))

  return (
    <Menu className="w-[min(22rem,calc(100vw-2rem))] p-0" trigger={({ toggle, open }) => (
      <Button variant="ghost" size="icon" onClick={toggle} aria-expanded={open}
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} className="relative">
        {unread ? <BellRing className="size-4" /> : <Bell className="size-4" />}
        {unread > 0 && (
          <span className="absolute top-1 right-1 flex min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] leading-4 font-bold text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </Button>
    )}>
      {close => (
        <div>
          <div className="flex items-center gap-2 border-b border-line px-3 py-2.5">
            <span className="text-sm font-semibold">Notifications</span>
            <span className="ml-auto flex gap-1">
              {unread > 0 && (
                <Button size="sm" variant="ghost" onClick={() => markRead(items.filter(n => !n.read_at).map(n => n.id))}>
                  <CheckCheck className="size-3.5" />Mark all read
                </Button>
              )}
              {items.length > 0 && <Button size="sm" variant="ghost" onClick={clearAll}>Clear</Button>}
            </span>
          </div>

          {perm === 'default' && (
            <button type="button" onClick={() => Notification.requestPermission().then(setPerm)}
              className="flex w-full items-center gap-2 border-b border-line bg-accent-soft px-3 py-2 text-left text-xs text-accent hover:underline">
              <BellRing className="size-3.5" />Get desktop alerts when a task is assigned to you
            </button>
          )}

          <ul className="scroll-thin max-h-96 overflow-y-auto p-1">
            {!items.length && <li className="px-3 py-8 text-center text-sm text-muted">You're all caught up.</li>}
            {items.map(n => {
              const Icon = KIND_ICON[n.kind] ?? Bell
              const actor = n.actor_id ? profiles.get(n.actor_id) : null
              return (
                <li key={n.id}>
                  <button type="button"
                    onClick={() => { markRead([n.id]); close(); if (n.project_id || n.client_id || n.goal_id) onOpen(n) }}
                    className={cn('flex w-full gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-surface-2', !n.read_at && 'bg-accent-soft/60')}>
                    <span className="relative h-fit shrink-0">
                      <Avatar profile={actor} size="sm" className="ring-0" />
                      <span className="absolute -right-1 -bottom-1 flex size-3.5 items-center justify-center rounded-full bg-surface ring-1 ring-line">
                        <Icon className="size-2.5 text-muted" />
                      </span>
                    </span>
                    <span className="min-w-0 flex-1 text-sm">
                      <span className="block truncate font-medium">{n.title}</span>
                      <span className="block text-xs text-muted">{n.body}{actor && ` · by ${displayName(actor)}`}</span>
                      <span className="block text-[11px] text-subtle">{timeAgo(n.created_at)}</span>
                    </span>
                    {!n.read_at && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-accent" aria-label="Unread" />}
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </Menu>
  )
}
