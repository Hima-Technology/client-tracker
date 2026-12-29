import {
  Briefcase, CircleCheckBig, CircleDashed, CirclePause, Flag, FlaskConical, Folder, Handshake, Lightbulb,
  ListChecks, MessagesSquare, Rocket, Send, Sparkles, Target, Trophy, UserPlus, Users, Zap, CircleDot,
} from 'lucide-react'
import type { IconType } from './constants'
import type { GoalInput, GoalMetric, Project, ProjectStatus, Task, TaskStatus } from './types'

export const TAB_ICONS: Record<string, IconType> = {
  folder: Folder,
  lightbulb: Lightbulb,
  rocket: Rocket,
  briefcase: Briefcase,
  target: Target,
  flask: FlaskConical,
  sparkles: Sparkles,
  users: Users,
  zap: Zap,
  flag: Flag,
}
export const tabIcon = (id: string): IconType => TAB_ICONS[id] ?? Folder

export const PROJECT_COLORS = ['#6d4aff', '#0ea5e9', '#10b981', '#f59e0b', '#f43f5e', '#14b8a6', '#6366f1', '#ec4899']

export const PROJECT_STATUSES: { id: ProjectStatus; label: string; icon: IconType; cls: string }[] = [
  { id: 'planning',  label: 'Planning',  icon: CircleDashed,   cls: 'bg-slate-500/10 text-slate-600 ring-slate-500/25 dark:text-slate-300' },
  { id: 'active',    label: 'Active',    icon: CircleDot,      cls: 'bg-sky-500/10 text-sky-700 ring-sky-500/25 dark:text-sky-300' },
  { id: 'paused',    label: 'Paused',    icon: CirclePause,    cls: 'bg-amber-500/10 text-amber-700 ring-amber-500/25 dark:text-amber-300' },
  { id: 'completed', label: 'Completed', icon: CircleCheckBig, cls: 'bg-emerald-500/10 text-emerald-700 ring-emerald-500/25 dark:text-emerald-300' },
]
export const PROJECT_STATUS = Object.fromEntries(PROJECT_STATUSES.map(s => [s.id, s])) as Record<ProjectStatus, (typeof PROJECT_STATUSES)[number]>

export const TASK_STATUSES: { id: TaskStatus; label: string; dot: string }[] = [
  { id: 'todo',  label: 'To do',       dot: 'bg-slate-400' },
  { id: 'doing', label: 'In progress', dot: 'bg-sky-500' },
  { id: 'done',  label: 'Done',        dot: 'bg-emerald-500' },
]

export const PRIORITIES: { id: 1 | 2 | 3; label: string; cls: string }[] = [
  { id: 1, label: 'High',   cls: 'text-rose-600 dark:text-rose-400' },
  { id: 2, label: 'Normal', cls: 'text-muted' },
  { id: 3, label: 'Low',    cls: 'text-subtle' },
]

export const METRICS: Record<GoalMetric, { label: string; unit: string; icon: IconType; hint: string }> = {
  clients_contacted: { label: 'Potential clients contacted', unit: 'contacted', icon: Send,           hint: 'Clients moved to “Contacted”, credited to whoever moved them' },
  clients_added:     { label: 'New prospects added',         unit: 'added',     icon: UserPlus,       hint: 'Clients added to the pipeline, credited to whoever added them' },
  clients_in_talks:  { label: 'Conversations started',       unit: 'in talks',  icon: MessagesSquare, hint: 'Clients moved to “In talks”' },
  clients_won:       { label: 'Customers won',               unit: 'won',       icon: Trophy,         hint: 'Clients moved to “Won”' },
  tasks_done:        { label: 'Tasks completed',             unit: 'tasks',     icon: ListChecks,     hint: 'Project tasks marked done, credited to the assignee' },
}

/** One-click starting points matching how the team already talks about targets. */
/** Company-wide goals from the 2027 plan: 30 client messages a week across three people. */
export const TEAM_GOAL_PRESETS: (GoalInput & { icon: IconType })[] = [
  { title: 'Team: 30 potential clients contacted every week', metric: 'clients_contacted', scope: 'team', counts: 'all', target: 30, max_target: null, icon: Users },
  { title: '10 potential clients contacted each, every week', metric: 'clients_contacted', scope: 'person', counts: 'all', target: 10, max_target: null, icon: Send },
  { title: '1 new customer won every week', metric: 'clients_won', scope: 'team', counts: 'all', target: 1, max_target: null, icon: Handshake },
]

export const GOAL_PRESETS: (GoalInput & { icon: IconType })[] = [
  { title: '20 potential clients contacted each, per week', metric: 'clients_contacted', scope: 'person', counts: 'all', target: 20, max_target: null, icon: Send },
  { title: 'Team: 60 potential clients contacted per week', metric: 'clients_contacted', scope: 'team', counts: 'all', target: 60, max_target: null, icon: Users },
  { title: '1–6 new customers per week', metric: 'clients_won', scope: 'team', counts: 'all', target: 1, max_target: 6, icon: Handshake },
]

// ── Permissions (mirrors the database rules, so the UI only offers what will succeed) ──
export const canManageProject = (p: Project | undefined, me: string) =>
  !!p && (p.created_by === me || p.lead_id === me)

export const canAssignTask = (p: Project | undefined, task: Pick<Task, 'created_by'> | null, me: string) =>
  canManageProject(p, me) || !task || task.created_by === me

export function projectProgress(tasks: Task[]): { done: number; total: number; pct: number } {
  const total = tasks.length
  const done = tasks.filter(t => t.status === 'done').length
  return { done, total, pct: total ? Math.round((done / total) * 100) : 0 }
}
