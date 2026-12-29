import { createContext, useCallback, useContext, useMemo, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import type { Goal, GoalInput, Project, ProjectInput, ProjectMember, Tab, TabStage, Task, TaskColumn, TaskInput, TaskStatus } from '@/lib/types'
import { upsertById } from '@/lib/utils'
import { useLiveTable } from './useLiveTable'

interface ProjectsState {
  tabs: Tab[]
  projects: Project[]
  members: ProjectMember[]
  tasks: Task[]
  goals: Goal[]
  columns: TaskColumn[]
  stages: TabStage[]
  loading: boolean
  error: string | null
  /** The projects migrations haven't been run on this database yet. */
  needsSetup: boolean
  reload: () => Promise<void>

  createTab: (name: string, icon: string) => Promise<Tab | null>
  updateTab: (id: string, patch: Partial<Pick<Tab, 'name' | 'icon' | 'position'>>) => Promise<boolean>
  deleteTab: (id: string) => Promise<boolean>

  createStage: (tabId: string, name: string, color: string) => Promise<TabStage | null>
  updateStage: (id: string, patch: Partial<Pick<TabStage, 'name' | 'color'>>) => Promise<boolean>
  moveStage: (id: string, dir: -1 | 1) => Promise<void>
  /** Its projects move to "No column"; nothing is deleted. */
  deleteStage: (id: string) => Promise<boolean>
  /** Any teammate may move a project card between columns. */
  moveProjectToStage: (projectId: string, stageId: string | null) => Promise<boolean>

  createProject: (input: ProjectInput, memberIds: string[]) => Promise<Project | null>
  updateProject: (id: string, patch: Partial<ProjectInput>, memberIds?: string[]) => Promise<boolean>
  deleteProject: (id: string) => Promise<boolean>

  createTask: (projectId: string, input: TaskInput) => Promise<Task | null>
  createClientTask: (clientId: string, input: TaskInput) => Promise<Task | null>
  updateTask: (id: string, patch: Partial<TaskInput>) => Promise<boolean>
  deleteTask: (id: string) => Promise<boolean>

  createColumn: (projectId: string, name: string, kind: TaskStatus) => Promise<TaskColumn | null>
  updateColumn: (id: string, patch: Partial<Pick<TaskColumn, 'name' | 'kind'>>) => Promise<boolean>
  /** Swap with the neighbour to the left (-1) or right (+1). */
  moveColumn: (id: string, dir: -1 | 1) => Promise<void>
  /** Moves the column's tasks to `moveTo` first, so nothing is lost. */
  deleteColumn: (id: string, moveTo: string | null) => Promise<boolean>

  /** projectId null = a team goal (super admins only). */
  createGoal: (projectId: string | null, input: GoalInput) => Promise<boolean>
  updateGoal: (id: string, patch: Partial<GoalInput>) => Promise<boolean>
  deleteGoal: (id: string) => Promise<boolean>
}

const ProjectsContext = createContext<ProjectsState | null>(null)

/** Turn Postgres errors into something a teammate can act on. */
export const SETUP_MESSAGE = 'The database needs updating first: run the projects migrations in Supabase → SQL Editor.'
const isMissingTable = (msg: string | null) => !!msg && /schema cache|does not exist|PGRST205/i.test(msg)

const friendly = (msg: string) =>
  isMissingTable(msg) ? SETUP_MESSAGE
  : /tabs_name_unique/i.test(msg) ? 'A tab with that name already exists.'
  : /foreign key/i.test(msg) && /projects_tab_id/i.test(msg) ? 'This tab still has projects. Move or delete them first.'
    : /tasks_has_parent|null value in column "project_id"/i.test(msg) ? 'Client tasks need the latest database update (20261226000000_client_tasks.sql).'
  : /row-level security|permission denied|\(or no\) rows/i.test(msg) ? "You don't have permission to do that."
      : msg

async function optimistic<T extends { id: string }>(
  setRows: Dispatch<SetStateAction<T[]>>, rows: T[], id: string, patch: Partial<T>,
  run: () => PromiseLike<{ data: unknown; error: { message: string } | null }>, failMsg: string,
) {
  const prev = rows.find(r => r.id === id)
  if (!prev) return false
  setRows(list => upsertById(list, { ...prev, ...patch }))
  const { data, error } = await run()
  if (error) {
    setRows(list => upsertById(list, prev))
    toast.error(failMsg, { description: friendly(error.message) })
    return false
  }
  if (data) setRows(list => upsertById(list, data as T))
  return true
}

export function ProjectsProvider({ children }: { children: ReactNode }) {
  const tabsT = useLiveTable<Tab>('tabs', 'position')
  const projectsT = useLiveTable<Project>('projects')
  const membersT = useLiveTable<ProjectMember>('project_members')
  const tasksT = useLiveTable<Task>('tasks')
  const goalsT = useLiveTable<Goal>('project_goals')
  const columnsT = useLiveTable<TaskColumn>('task_columns', 'position')
  const stagesT = useLiveTable<TabStage>('tab_stages', 'position')
  const all = [tabsT, projectsT, membersT, tasksT, goalsT, columnsT, stagesT]
  const loading = all.some(t => t.loading)
  const error = all.find(t => t.error)?.error ?? null
  const needsSetup = all.some(t => isMissingTable(t.error))

  const reload = useCallback(async () => {
    await Promise.all([tabsT.reload(), projectsT.reload(), membersT.reload(), tasksT.reload(), goalsT.reload(), columnsT.reload(), stagesT.reload()])
  }, [tabsT.reload, projectsT.reload, membersT.reload, tasksT.reload, goalsT.reload, columnsT.reload, stagesT.reload])

  // ── Tabs ──
  const createTab = useCallback(async (name: string, icon: string) => {
    const position = Math.max(-1, ...tabsT.rows.map(t => t.position)) + 1
    const { data, error } = await supabase.from('tabs').insert({ name: name.trim(), icon, position }).select().single()
    if (error) { toast.error('Could not add tab', { description: friendly(error.message) }); return null }
    tabsT.setRows(l => upsertById(l, data as Tab))
    stagesT.reload() // the database seeds the starter columns
    return data as Tab
  }, [tabsT.rows, tabsT.setRows, stagesT.reload])

  const updateTab = useCallback((id: string, patch: Partial<Pick<Tab, 'name' | 'icon' | 'position'>>) =>
    optimistic(tabsT.setRows, tabsT.rows, id, patch,
      () => supabase.from('tabs').update(patch).eq('id', id).select().single(), 'Could not update tab'),
  [tabsT.rows, tabsT.setRows])

  const deleteTab = useCallback(async (id: string) => {
    if (projectsT.rows.some(p => p.tab_id === id)) {
      toast.error('This tab still has projects', { description: 'Move or delete them first.' })
      return false
    }
    const { error, count } = await supabase.from('tabs').delete({ count: 'exact' }).eq('id', id)
    if (error || !count) {
      toast.error('Could not delete tab', { description: error ? friendly(error.message) : 'Only the person who created it can delete it.' })
      return false
    }
    tabsT.setRows(l => l.filter(t => t.id !== id))
    return true
  }, [projectsT.rows, tabsT.setRows])

  // ── Tab board columns ──
  const createStage = useCallback(async (tabId: string, name: string, color: string) => {
    const position = Math.max(-1, ...stagesT.rows.filter(c => c.tab_id === tabId).map(c => c.position)) + 1
    const { data, error } = await supabase.from('tab_stages').insert({ tab_id: tabId, name: name.trim(), color, position }).select().single()
    if (error) { toast.error('Could not add column', { description: friendly(error.message) }); return null }
    stagesT.setRows(l => upsertById(l, data as TabStage))
    return data as TabStage
  }, [stagesT.rows, stagesT.setRows])

  const updateStage = useCallback((id: string, patch: Partial<Pick<TabStage, 'name' | 'color'>>) =>
    optimistic(stagesT.setRows, stagesT.rows, id, patch,
      () => supabase.from('tab_stages').update(patch).eq('id', id).select().single(), 'Could not update column'),
  [stagesT.rows, stagesT.setRows])

  const moveStage = useCallback(async (id: string, dir: -1 | 1) => {
    const col = stagesT.rows.find(c => c.id === id)
    if (!col) return
    const siblings = stagesT.rows.filter(c => c.tab_id === col.tab_id).sort((a, b) => a.position - b.position)
    const i = siblings.findIndex(c => c.id === id)
    if (!siblings[i + dir]) return
    const order = siblings.slice()
    order[i] = siblings[i + dir]
    order[i + dir] = col
    const changed = order.map((c, position) => ({ ...c, position })).filter(c => c.position !== siblings.find(x => x.id === c.id)!.position)
    stagesT.setRows(l => changed.reduce(upsertById, l))
    const results = await Promise.all(changed.map(c => supabase.from('tab_stages').update({ position: c.position }).eq('id', c.id)))
    const failed = results.find(r => r.error)
    if (failed) { toast.error('Could not reorder columns', { description: friendly(failed.error!.message) }); stagesT.reload() }
  }, [stagesT.rows, stagesT.setRows, stagesT.reload])

  const deleteStage = useCallback(async (id: string) => {
    const { error, count } = await supabase.from('tab_stages').delete({ count: 'exact' }).eq('id', id)
    if (error || !count) {
      toast.error('Could not delete column', { description: error ? friendly(error.message) : undefined })
      return false
    }
    stagesT.setRows(l => l.filter(c => c.id !== id))
    projectsT.setRows(l => l.map(p => (p.stage_id === id ? { ...p, stage_id: null } : p)))
    return true
  }, [stagesT.setRows, projectsT.setRows])

  const moveProjectToStage = useCallback(async (projectId: string, stageId: string | null) => {
    const prev = projectsT.rows.find(p => p.id === projectId)
    if (!prev || prev.stage_id === stageId) return true
    projectsT.setRows(l => upsertById(l, { ...prev, stage_id: stageId }))
    const { error } = await supabase.rpc('move_project_stage', { p_project: projectId, p_stage: stageId })
    if (error) {
      projectsT.setRows(l => upsertById(l, prev))
      toast.error('Could not move project', { description: friendly(error.message) })
      return false
    }
    return true
  }, [projectsT.rows, projectsT.setRows])

  // ── Members ──
  const syncMembers = useCallback(async (projectId: string, wanted: string[]) => {
    const current = membersT.rows.filter(m => m.project_id === projectId)
    const toAdd = wanted.filter(u => !current.some(m => m.user_id === u))
    const toRemove = current.filter(m => !wanted.includes(m.user_id))
    if (toAdd.length) {
      const { data, error } = await supabase.from('project_members')
        .insert(toAdd.map(user_id => ({ project_id: projectId, user_id }))).select()
      if (error) toast.error('Could not add members', { description: friendly(error.message) })
      else membersT.setRows(l => (data as ProjectMember[]).reduce(upsertById, l))
    }
    if (toRemove.length) {
      const { error } = await supabase.from('project_members').delete().in('id', toRemove.map(m => m.id))
      if (error) toast.error('Could not remove members', { description: friendly(error.message) })
      else membersT.setRows(l => l.filter(m => !toRemove.some(r => r.id === m.id)))
    }
  }, [membersT.rows, membersT.setRows])

  // ── Projects ──
  const createProject = useCallback(async (input: ProjectInput, memberIds: string[]) => {
    const { data, error } = await supabase.from('projects').insert(input).select().single()
    if (error) { toast.error('Could not create project', { description: friendly(error.message) }); return null }
    projectsT.setRows(l => upsertById(l, data as Project))
    if (memberIds.length) await syncMembers(data.id, memberIds)
    columnsT.reload() // the database seeds the default columns
    toast.success(`${input.name} created`)
    return data as Project
  }, [projectsT.setRows, syncMembers])

  const updateProject = useCallback(async (id: string, patch: Partial<ProjectInput>, memberIds?: string[]) => {
    const ok = Object.keys(patch).length === 0 || await optimistic(projectsT.setRows, projectsT.rows, id, patch,
      () => supabase.from('projects').update(patch).eq('id', id).select().single(), 'Could not save project')
    if (ok && memberIds) await syncMembers(id, memberIds)
    return ok
  }, [projectsT.rows, projectsT.setRows, syncMembers])

  const deleteProject = useCallback(async (id: string) => {
    const prev = projectsT.rows.find(p => p.id === id)
    const { error, count } = await supabase.from('projects').delete({ count: 'exact' }).eq('id', id)
    if (error || !count) {
      toast.error('Could not delete project', { description: error ? friendly(error.message) : 'Only the person who created it can delete it.' })
      return false
    }
    projectsT.setRows(l => l.filter(p => p.id !== id))
    tasksT.setRows(l => l.filter(t => t.project_id !== id))
    toast(`${prev?.name ?? 'Project'} deleted`, { description: 'Its history is kept in the project log.' })
    return true
  }, [projectsT.rows, projectsT.setRows, tasksT.setRows])

  // ── Tasks ──
  const createTask = useCallback(async (projectId: string, input: TaskInput) => {
    const { data, error } = await supabase.from('tasks').insert({ ...input, project_id: projectId }).select().single()
    if (error) { toast.error('Could not add task', { description: friendly(error.message) }); return null }
    tasksT.setRows(l => upsertById(l, data as Task))
    return data as Task
  }, [tasksT.setRows])

  const createClientTask = useCallback(async (clientId: string, input: TaskInput) => {
    const { column_id: _ignored, ...rest } = input
    const { data, error } = await supabase.from('tasks').insert({ ...rest, client_id: clientId }).select().single()
    if (error) { toast.error('Could not add task', { description: friendly(error.message) }); return null }
    tasksT.setRows(l => upsertById(l, data as Task))
    return data as Task
  }, [tasksT.setRows])

  const updateTask = useCallback((id: string, patch: Partial<TaskInput>) =>
    optimistic(tasksT.setRows, tasksT.rows, id, patch,
      () => supabase.from('tasks').update(patch).eq('id', id).select().single(), 'Could not update task'),
  [tasksT.rows, tasksT.setRows])

  const deleteTask = useCallback(async (id: string) => {
    const prev = tasksT.rows.find(t => t.id === id)
    if (!prev) return false
    tasksT.setRows(l => l.filter(t => t.id !== id))
    const { error } = await supabase.from('tasks').delete().eq('id', id)
    if (error) {
      tasksT.setRows(l => upsertById(l, prev))
      toast.error('Could not delete task', { description: friendly(error.message) })
      return false
    }
    toast(`“${prev.title}” deleted`, { description: prev.project_id ? 'A copy is kept in the project log, where it can be restored.' : 'A copy is kept in the client’s history.' })
    return true
  }, [tasksT.rows, tasksT.setRows])

  // ── Board columns ──
  const createColumn = useCallback(async (projectId: string, name: string, kind: TaskStatus) => {
    const position = Math.max(-1, ...columnsT.rows.filter(c => c.project_id === projectId).map(c => c.position)) + 1
    const { data, error } = await supabase.from('task_columns')
      .insert({ project_id: projectId, name: name.trim(), kind, position }).select().single()
    if (error) { toast.error('Could not add column', { description: friendly(error.message) }); return null }
    columnsT.setRows(l => upsertById(l, data as TaskColumn))
    return data as TaskColumn
  }, [columnsT.rows, columnsT.setRows])

  const updateColumn = useCallback(async (id: string, patch: Partial<Pick<TaskColumn, 'name' | 'kind'>>) => {
    const ok = await optimistic(columnsT.setRows, columnsT.rows, id, patch,
      () => supabase.from('task_columns').update(patch).eq('id', id).select().single(), 'Could not update column')
    if (ok && patch.kind) {
      // Tasks in the column change status with it.
      tasksT.setRows(l => l.map(t => (t.column_id === id ? { ...t, status: patch.kind! } : t)))
    }
    return ok
  }, [columnsT.rows, columnsT.setRows, tasksT.setRows])

  const moveColumn = useCallback(async (id: string, dir: -1 | 1) => {
    const col = columnsT.rows.find(c => c.id === id)
    if (!col) return
    const siblings = columnsT.rows.filter(c => c.project_id === col.project_id).sort((a, b) => a.position - b.position)
    const i = siblings.findIndex(c => c.id === id)
    const other = siblings[i + dir]
    if (!other) return
    // Renumber so equal positions can't stall a swap.
    const order = siblings.slice()
    order[i] = other
    order[i + dir] = col
    const changed = order.map((c, position) => ({ ...c, position })).filter(c => c.position !== siblings.find(s => s.id === c.id)!.position)
    columnsT.setRows(l => changed.reduce(upsertById, l))
    const results = await Promise.all(changed.map(c => supabase.from('task_columns').update({ position: c.position }).eq('id', c.id)))
    const failed = results.find(r => r.error)
    if (failed) { toast.error('Could not reorder columns', { description: friendly(failed.error!.message) }); columnsT.reload() }
  }, [columnsT.rows, columnsT.setRows, columnsT.reload])

  const deleteColumn = useCallback(async (id: string, moveTo: string | null) => {
    const inIt = tasksT.rows.filter(t => t.column_id === id)
    if (inIt.length) {
      if (!moveTo) return false
      const { error } = await supabase.from('tasks').update({ column_id: moveTo }).eq('column_id', id)
      if (error) { toast.error('Could not move the tasks', { description: friendly(error.message) }); return false }
      const target = columnsT.rows.find(c => c.id === moveTo)
      tasksT.setRows(l => l.map(t => (t.column_id === id ? { ...t, column_id: moveTo, status: target?.kind ?? t.status } : t)))
    }
    const { error, count } = await supabase.from('task_columns').delete({ count: 'exact' }).eq('id', id)
    if (error || !count) {
      toast.error('Could not delete column', { description: error ? friendly(error.message) : 'Only project members can change the board.' })
      return false
    }
    columnsT.setRows(l => l.filter(c => c.id !== id))
    return true
  }, [tasksT.rows, tasksT.setRows, columnsT.rows, columnsT.setRows])

  // ── Goals ──
  const createGoal = useCallback(async (projectId: string | null, input: GoalInput) => {
    const { data, error } = await supabase.from('project_goals').insert({ ...input, project_id: projectId }).select().single()
    if (error) { toast.error('Could not add goal', { description: friendly(error.message) }); return false }
    goalsT.setRows(l => upsertById(l, data as Goal))
    return true
  }, [goalsT.setRows])

  const updateGoal = useCallback((id: string, patch: Partial<GoalInput>) =>
    optimistic(goalsT.setRows, goalsT.rows, id, patch,
      () => supabase.from('project_goals').update(patch).eq('id', id).select().single(), 'Could not save goal'),
  [goalsT.rows, goalsT.setRows])

  const deleteGoal = useCallback(async (id: string) => {
    const { error, count } = await supabase.from('project_goals').delete({ count: 'exact' }).eq('id', id)
    if (error || !count) {
      toast.error('Could not delete goal', { description: error ? friendly(error.message) : 'Only project members (or a super admin, for team goals) can change goals.' })
      return false
    }
    goalsT.setRows(l => l.filter(g => g.id !== id))
    return true
  }, [goalsT.setRows])

  const value = useMemo<ProjectsState>(() => ({
    tabs: tabsT.rows, projects: projectsT.rows, members: membersT.rows, tasks: tasksT.rows, goals: goalsT.rows,
    columns: columnsT.rows, stages: stagesT.rows, loading, error, needsSetup, reload,
    createStage, updateStage, moveStage, deleteStage, moveProjectToStage,
    createTab, updateTab, deleteTab,
    createProject, updateProject, deleteProject,
    createTask, createClientTask, updateTask, deleteTask,
    createColumn, updateColumn, moveColumn, deleteColumn,
    createGoal, updateGoal, deleteGoal,
  }), [tabsT.rows, projectsT.rows, membersT.rows, tasksT.rows, goalsT.rows, columnsT.rows, stagesT.rows, loading, error, needsSetup, reload,
    createStage, updateStage, moveStage, deleteStage, moveProjectToStage,
    createColumn, updateColumn, moveColumn, deleteColumn,
    createTab, updateTab, deleteTab, createProject, updateProject, deleteProject,
    createTask, createClientTask, updateTask, deleteTask, createGoal, updateGoal, deleteGoal])

  return <ProjectsContext.Provider value={value}>{children}</ProjectsContext.Provider>
}

export function useProjects() {
  const ctx = useContext(ProjectsContext)
  if (!ctx) throw new Error('useProjects must be used inside ProjectsProvider')
  return ctx
}
