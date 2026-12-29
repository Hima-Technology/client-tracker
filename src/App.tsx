import { useEffect, useMemo, useRef, useState } from 'react'
import { Toaster } from 'sonner'
import { AlertTriangle, Loader2 } from 'lucide-react'
import { AuthProvider, useAuth } from '@/hooks/useAuth'
import { DataProvider, useData } from '@/hooks/useData'
import { ProjectsProvider, useProjects } from '@/hooks/useProjects'
import { useTheme } from '@/hooks/useTheme'
import { isConfigured } from '@/lib/supabase'
import type { AppNotification, Client, View } from '@/lib/types'
import { followUpState } from '@/lib/utils'
import { AuthScreen, SetupScreen } from '@/components/AuthScreen'
import { Header } from '@/components/Header'
import { Toolbar, type Filters } from '@/components/Toolbar'
import { Board } from '@/components/Board'
import { TableView } from '@/components/TableView'
import { Dashboard } from '@/components/Dashboard'
import { ClientSheet, type ClientSheetTab } from '@/components/ClientSheet'
import { ProjectsPage } from '@/components/projects/ProjectsPage'
import { ProjectView } from '@/components/projects/ProjectView'
import { MyTasksPage } from '@/components/tasks/TaskList'
import { AssistantSheet } from '@/components/assistant/AssistantSheet'
import { Button, EmptyState, Sheet, hasOpenOverlay } from '@/components/ui'

export default function App() {
  const { dark } = useTheme()
  return (
    <>
      {isConfigured ? (
        <AuthProvider>
          <Gate />
        </AuthProvider>
      ) : <SetupScreen />}
      <Toaster position="bottom-right" theme={dark ? 'dark' : 'light'} richColors closeButton
        toastOptions={{ className: '!font-sans !rounded-xl' }} />
    </>
  )
}

function Gate() {
  const { session, loading } = useAuth()
  if (loading) return <FullscreenSpinner />
  if (!session) return <AuthScreen />
  return (
    <DataProvider userId={session.user.id}>
      <ProjectsProvider>
        <Workspace userId={session.user.id} />
      </ProjectsProvider>
    </DataProvider>
  )
}

function FullscreenSpinner() {
  return (
    <div className="flex min-h-dvh items-center justify-center text-muted">
      <Loader2 className="size-5 animate-spin" />
    </div>
  )
}

const readView = (): View => {
  try {
    const v = localStorage.getItem('ct-view')
    return v === 'table' || v === 'dashboard' || v === 'tasks' || v?.startsWith('tab:') ? (v as View) : 'board'
  } catch { return 'board' }
}

/** Open sheet: an existing client's id, or 'new'. */
type SheetTarget = { id: string; tab?: ClientSheetTab } | { new: true; projectId?: string } | null

function Workspace({ userId }: { userId: string }) {
  const { clients, loading, error, reload } = useData()
  const projectsData = useProjects()
  const { tabs, projects } = projectsData
  const [view, setViewRaw] = useState<View>(readView)
  const [projectId, setProjectId] = useState<string | null>(() => {
    try { return localStorage.getItem('ct-project') } catch { return null }
  })
  const [openTaskId, setOpenTaskId] = useState<string | null>(null)
  const tabsRef = useRef(tabs)
  tabsRef.current = tabs

  // Switching views from the header leaves any open project.
  const setView = (v: View) => { setViewRaw(v); setProjectId(null) }
  const [filters, setFilters] = useState<Filters>({ q: '', owner: 'all', channel: '', dueOnly: false })
  const [sheet, setSheet] = useState<SheetTarget>(null)
  const [assistant, setAssistant] = useState<{ open: boolean; clientId: string | null }>({ open: false, clientId: null })
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    try {
      localStorage.setItem('ct-view', view)
      if (projectId) localStorage.setItem('ct-project', projectId)
      else localStorage.removeItem('ct-project')
    } catch { /* private mode */ }
  }, [view, projectId])

  const activeTab = view.startsWith('tab:') ? tabs.find(t => `tab:${t.id}` === view) ?? null : null
  const activeProject = projectId ? projects.find(p => p.id === projectId) ?? null : null

  // A tab or project that no longer exists (deleted by a teammate) falls back gracefully.
  useEffect(() => {
    if (projectsData.loading) return
    if (view.startsWith('tab:') && !activeTab) setView('board')
    // The project drawer closes if its project was deleted (here or by a teammate).
    if (projectId && !activeProject) setProjectId(null)
  }, [projectsData.loading, view, activeTab, projectId, activeProject])

  const openProject = (id: string, taskId?: string | null) => {
    const p = projects.find(x => x.id === id)
    if (!p) return
    // Opens as a drawer over whatever page you're on, like a client.
    setProjectId(id)
    setOpenTaskId(taskId ?? null)
  }
  const onNotification = (n: AppNotification) => {
    if (n.project_id) openProject(n.project_id, n.task_id)
    else if (n.client_id && clients.some(c => c.id === n.client_id)) setSheet({ id: n.client_id, tab: 'tasks' })
    else if (n.goal_id) setView('tasks') // My tasks shows "Your week"
  }

  // Keyboard shortcuts: "/" search, "n" new client, 1/2/3 switch views.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (e.metaKey || e.ctrlKey || e.altKey || hasOpenOverlay()) return
      if (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return
      if (e.key === '/') { e.preventDefault(); searchRef.current?.focus() }
      else if (e.key === 'n') { e.preventDefault(); setSheet({ new: true }) }
      else if (e.key === 'c') { e.preventDefault(); setAssistant({ open: true, clientId: null }) }
      else if (e.key === '1') setView('board')
      else if (e.key === '2') setView('table')
      else if (e.key === '3') setView('dashboard')
      else if (e.key === 't') setView('tasks')
      else if (/^[4-9]$/.test(e.key)) {
        const t = tabsRef.current[Number(e.key) - 4]
        if (t) setView(`tab:${t.id}`)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const filtered = useMemo(() => {
    const q = filters.q.trim().toLowerCase()
    return clients.filter(c => {
      if (filters.owner === 'mine' && c.owner_id !== userId) return false
      if (filters.owner === 'unassigned' && c.owner_id) return false
      if (filters.channel && c.channel !== filters.channel) return false
      if (filters.dueOnly) {
        const f = followUpState(c)
        if (f !== 'overdue' && f !== 'today') return false
      }
      if (!q) return true
      return [c.name, c.handle, c.contact, c.url, c.notes, c.weakness, c.swot_s, c.swot_w, c.swot_o, c.swot_t]
        .some(v => v.toLowerCase().includes(q))
    })
  }, [clients, filters, userId])

  const openClient = (c: Client) => setSheet({ id: c.id })
  const sheetClient = sheet && 'id' in sheet ? clients.find(c => c.id === sheet.id) ?? null : null

  // Close the sheet if its client was deleted (locally or by a teammate).
  useEffect(() => {
    if (sheet && 'id' in sheet && !loading && !sheetClient) setSheet(null)
  }, [sheet, sheetClient, loading])

  return (
    <div className="flex h-dvh flex-col">
      <Header view={view} onView={setView} onNotification={onNotification} onAssistant={() => setAssistant({ open: true, clientId: null })} />
      {(view === 'board' || view === 'table') && (
        <Toolbar filters={filters} onFilters={setFilters} searchRef={searchRef}
          count={filtered.length} total={clients.length} onNew={() => setSheet({ new: true })} />
      )}
      <main className="scroll-thin flex min-h-0 flex-1 flex-col overflow-y-auto">
        {loading ? (
          <FullscreenSpinner />
        ) : error ? (
          <EmptyState icon={AlertTriangle} title="Couldn't load clients" className="flex-1">
            <p className="mb-3">{error}</p>
            <Button onClick={reload}>Try again</Button>
          </EmptyState>
        ) : view === 'board' ? (
          <Board clients={filtered} onOpen={openClient} onNew={() => setSheet({ new: true })} isEmpty={!clients.length} />
        ) : view === 'table' ? (
          <TableView clients={filtered} onOpen={openClient} />
        ) : view === 'tasks' ? (
          <MyTasksPage onOpenClient={id => setSheet({ id, tab: 'tasks' })} onOpenProject={id => openProject(id)} />
        ) : view.startsWith('tab:') ? (
          projectsData.loading ? <FullscreenSpinner /> : projectsData.error ? (
            <EmptyState icon={AlertTriangle} title="Couldn't load projects" className="flex-1">
              <p className="mb-3">{projectsData.error}</p>
              <p className="mb-3 text-xs">If this is a new setup, run <code>20261221000000_projects.sql</code> and then <code>20261222000000_task_columns.sql</code> <code>20261223000000_unique_tab_names.sql</code> and <code>20261224000000_tab_stages.sql</code>, <code>20261225000000_pipeline_stages.sql</code>, <code>20261226000000_client_tasks.sql</code>, <code>20261229000000_team_goals.sql</code>, <code>20261230000000_goal_reminders.sql</code>, <code>20261231000000_ai_assist.sql</code>, <code>20270101000000_personal_ai_keys.sql</code> in Supabase → SQL Editor.</p>
              <Button onClick={projectsData.reload}>Try again</Button>
            </EmptyState>
          ) : activeTab ? (
            <ProjectsPage key={activeTab.id} tab={activeTab} onOpenProject={p => openProject(p.id)} onTabDeleted={() => setView('board')} />
          ) : null
        ) : (
          <Dashboard onOpen={openClient} onOpenId={id => setSheet({ id })} />
        )}
      </main>

      <Sheet open={!!activeProject} onClose={() => setProjectId(null)} label={activeProject?.name ?? 'Project'} className="max-w-5xl">
        {activeProject && (
          <ProjectView key={activeProject.id} project={activeProject} onBack={() => setProjectId(null)}
            onOpenClient={openClient} onNewClient={pid => setSheet({ new: true, projectId: pid })}
            openTaskId={openTaskId} onTaskOpened={() => setOpenTaskId(null)} />
        )}
      </Sheet>

      <ClientSheet
        key={sheet ? ('id' in sheet ? `${sheet.id}:${sheet.tab ?? ''}` : 'new') : 'closed'}
        initialTab={sheet && 'id' in sheet ? sheet.tab : undefined}
        open={!!sheet && (!('id' in sheet) || !!sheetClient)}
        client={sheetClient}
        defaultProjectId={sheet && 'new' in sheet ? sheet.projectId ?? null : null}
        onClose={() => setSheet(null)}
        onCreated={c => setSheet({ id: c.id })}
        onAskClaude={id => setAssistant({ open: true, clientId: id })}
      />
      <AssistantSheet open={assistant.open} contextClientId={assistant.clientId}
        onClose={() => setAssistant(a => ({ ...a, open: false }))}
        onOpenClient={id => setSheet({ id })} />
    </div>
  )
}
