import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  DndContext, PointerSensor, TouchSensor, closestCenter, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent,
} from '@dnd-kit/core'
import { Bot, ChartColumn, ListChecks, LogOut, Moon, Plus, ShieldCheck, SquareKanban, Sun, Table2, UserRoundCog, Users } from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import { useData } from '@/hooks/useData'
import { useProjects } from '@/hooks/useProjects'
import { tabIcon } from '@/lib/projects'
import type { IconType } from '@/lib/constants'
import { useTheme } from '@/hooks/useTheme'
import type { AppNotification, View } from '@/lib/types'
import { cn, displayName, todayISO } from '@/lib/utils'
import { Avatar, Button } from './ui'
import { Menu, MenuItem } from './ui/Menu'
import { Logo } from './Logo'
import { ProfileDialog } from './ProfileDialog'
import { NotificationBell } from './NotificationBell'
import { TabDialog } from './projects/TabDialog'
import { TeamDialog } from './TeamDialog'

const VIEWS: { id: View; label: string; icon: typeof Table2; key: string }[] = [
  { id: 'board', label: 'Pipeline', icon: SquareKanban, key: '1' },
  { id: 'table', label: 'Table', icon: Table2, key: '2' },
  { id: 'dashboard', label: 'Insights', icon: ChartColumn, key: '3' },
  { id: 'tasks', label: 'My tasks', icon: ListChecks, key: 't' },
]

export function Header({ view, onView, onNotification, onAssistant }: {
  view: View; onView: (v: View) => void; onNotification: (n: AppNotification) => void; onAssistant: () => void
}) {
  const { session, signOut } = useAuth()
  const { profiles, isAdmin } = useData()
  const { tabs, tasks } = useProjects()
  const [teamOpen, setTeamOpen] = useState(false)
  useEffect(() => {
    const open = () => setProfileOpen(true)
    window.addEventListener('ct-open-profile', open)
    return () => window.removeEventListener('ct-open-profile', open)
  }, [])
  const me_ = session?.user.id
  const myOpen = tasks.filter(t => t.assignee_id === me_ && t.status !== 'done')
  const myOverdue = myOpen.some(t => t.due_on && t.due_on < todayISO())
  const [newTab, setNewTab] = useState(false)
  const { dark, toggle } = useTheme()
  const [profileOpen, setProfileOpen] = useState(false)
  const me = session ? profiles.get(session.user.id) : undefined

  const navItems: NavItem[] = [
    ...VIEWS.map(v => ({
      id: v.id, label: v.label, icon: v.icon, title: `${v.label} (${v.key})`,
      badge: v.id === 'tasks' && myOpen.length > 0 ? (
        <span className={cn('rounded-full px-1.5 text-[10px] leading-4 font-bold text-white', myOverdue ? 'bg-rose-500' : 'bg-accent')}
          title={myOverdue ? 'You have overdue tasks' : `${myOpen.length} open`}>
          {myOpen.length}
        </span>
      ) : undefined,
    })),
    ...tabs.map((t, i) => ({
      id: `tab:${t.id}` as const, label: t.name, icon: tabIcon(t.icon), title: i < 6 ? `${t.name} (${i + 4})` : t.name,
    })),
  ]

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface/80 backdrop-blur-xl">
      <div className="flex h-14 items-center gap-3 px-4 sm:px-6">
        <div className="flex items-center gap-2.5">
          <Logo />
          <div className="hidden leading-tight sm:block">
            <div className="text-sm font-semibold tracking-tight">ClientTrack</div>
            <div className="text-[11px] text-muted">Hima Tech · Zanzibar</div>
          </div>
        </div>

        <nav aria-label="Views" className="scroll-thin mx-auto flex min-w-0 items-center gap-0.5 overflow-x-auto rounded-xl border border-line bg-surface-2 p-0.5 sm:ml-6 sm:mr-0">
          <ViewTabs view={view} onView={onView} items={navItems} />
          <button type="button" onClick={() => setNewTab(true)} aria-label="Add a tab" title="Add a tab"
            className="flex h-8 shrink-0 items-center rounded-[10px] px-2 text-muted transition-colors hover:bg-surface hover:text-fg">
            <Plus className="size-4" />
          </button>
        </nav>

        <div className="flex shrink-0 items-center gap-1 sm:ml-auto">
          <Button variant="ghost" size="sm" onClick={onAssistant} title="Chat with Claude (press c)" className="gap-1.5">
            <Bot className="size-4" /><span className="hidden sm:inline">Claude</span>
          </Button>
          {session && <NotificationBell userId={session.user.id} onOpen={onNotification} />}
          <Button variant="ghost" size="icon" onClick={toggle} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}>
            {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </Button>
          <Menu trigger={({ toggle: t, open }) => (
            <button type="button" onClick={t} aria-expanded={open} aria-label="Account menu"
              className="flex items-center rounded-full p-0.5 transition hover:ring-2 hover:ring-line">
              <Avatar profile={me} size="md" className="ring-0" />
            </button>
          )}>
            {close => (
              <>
                <div className="border-b border-line px-2.5 pt-1.5 pb-2.5 mb-1">
                  <p className="truncate text-sm font-medium">{displayName(me)}</p>
                  <p className="truncate text-xs text-muted">{session?.user.email}</p>
                  {isAdmin && <p className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-accent"><ShieldCheck className="size-3" />Super admin</p>}
                </div>
                <MenuItem icon={UserRoundCog} onClick={() => { close(); setProfileOpen(true) }}>Profile & password</MenuItem>
                <MenuItem icon={Users} onClick={() => { close(); setTeamOpen(true) }}>Team & roles</MenuItem>
                <MenuItem icon={LogOut} danger onClick={() => { close(); signOut() }}>Sign out</MenuItem>
              </>
            )}
          </Menu>
        </div>
      </div>
      <ProfileDialog open={profileOpen} onClose={() => setProfileOpen(false)} />
      <TeamDialog open={teamOpen} onClose={() => setTeamOpen(false)} />
      <TabDialog open={newTab} onClose={() => setNewTab(false)} onCreated={t => onView(`tab:${t.id}`)} />
    </header>
  )
}

interface NavItem { id: View; label: string; icon: IconType; title: string; badge?: ReactNode }

const ORDER_KEY = 'ct-nav-order'
const readOrder = (): string[] => {
  try { return JSON.parse(localStorage.getItem(ORDER_KEY) ?? '[]') as string[] } catch { return [] }
}

/** Header tabs you can drag into your own order (saved per person, on this device). */
function ViewTabs({ view, onView, items }: { view: View; onView: (v: View) => void; items: NavItem[] }) {
  const [order, setOrder] = useState<string[]>(readOrder)
  const [dragging, setDragging] = useState<string | null>(null)
  const droppedAt = useRef(0)
  const sensors = useSensors(
    // A small move (or a short hold on touch) starts a drag; a plain click still opens the tab.
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
  )

  // Saved order first; anything new (e.g. a tab just added) goes at the end.
  const rank = (id: string) => { const i = order.indexOf(id); return i === -1 ? Infinity : i }
  const sorted = items
    .map((it, i) => ({ it, i }))
    .sort((a, b) => rank(a.it.id) - rank(b.it.id) || a.i - b.i)
    .map(x => x.it)

  const onDragEnd = (e: DragEndEvent) => {
    setDragging(null)
    droppedAt.current = Date.now()
    if (!e.over || e.over.id === e.active.id) return
    const ids = sorted.map(x => x.id as string)
    const from = ids.indexOf(String(e.active.id))
    const to = ids.indexOf(String(e.over.id))
    if (from === -1 || to === -1) return
    ids.splice(to, 0, ids.splice(from, 1)[0])
    setOrder(ids)
    try { localStorage.setItem(ORDER_KEY, JSON.stringify(ids)) } catch { /* private mode */ }
  }

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter}
      onDragStart={e => setDragging(String(e.active.id))} onDragEnd={onDragEnd} onDragCancel={() => setDragging(null)}>
      {sorted.map(it => (
        <ViewTab key={it.id} item={it} active={it.id === view} dragging={dragging} onClick={() => { if (Date.now() - droppedAt.current > 250) onView(it.id) }} />
      ))}
    </DndContext>
  )
}

function ViewTab({ item, active, dragging, onClick }: { item: NavItem; active: boolean; dragging: string | null; onClick: () => void }) {
  const drag = useDraggable({ id: item.id })
  const drop = useDroppable({ id: item.id })
  const isDragged = dragging === item.id
  const Icon = item.icon
  return (
    <button type="button" onClick={onClick} aria-current={active ? 'page' : undefined} title={`${item.title} · drag to reorder`}
      ref={node => { drag.setNodeRef(node); drop.setNodeRef(node) }}
      {...drag.attributes} {...drag.listeners}
      style={drag.transform ? { transform: `translate3d(${drag.transform.x}px, 0, 0)` } : undefined}
      className={cn(
        'relative flex h-8 shrink-0 touch-manipulation items-center gap-1.5 rounded-[10px] px-3 text-sm font-medium transition-[color,background,box-shadow]',
        active ? 'bg-surface text-fg shadow-card ring-1 ring-line' : 'text-muted hover:text-fg',
        isDragged && 'z-10 cursor-grabbing bg-surface text-fg shadow-pop ring-1 ring-accent',
        dragging && !isDragged && drop.isOver && 'ring-2 ring-accent/60',
      )}>
      <Icon className="size-4" />
      <span className="hidden max-w-36 truncate md:inline">{item.label}</span>
      {item.badge}
    </button>
  )
}
