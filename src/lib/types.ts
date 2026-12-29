export type Status = 'new' | 'audited' | 'dm_sent' | 'replied' | 'closed' | 'lost'

export interface Profile {
  id: string
  email: string | null
  full_name: string | null
  is_active: boolean
  /** 'admin' = super admin (sets team goals, manages roles). Missing before the team-goals migration. */
  role?: 'admin' | 'member'
}

export interface Client {
  id: string
  legacy_id: string | null
  name: string
  handle: string
  channel: string
  url: string
  contact: string
  status: Status
  /** Pipeline column; the database keeps `status` in step with the column's kind. */
  stage_id: string | null
  score: number
  weakness: string
  notes: string
  swot_s: string
  swot_w: string
  swot_o: string
  swot_t: string
  follow_up_on: string | null
  owner_id: string | null
  project_id: string | null
  created_by: string | null
  updated_by: string | null
  status_changed_at: string
  created_at: string
  updated_at: string
}

/** Fields the user edits directly. */
export type ClientInput = Pick<
  Client,
  | 'name' | 'handle' | 'channel' | 'url' | 'contact' | 'status' | 'score'
  | 'weakness' | 'notes' | 'swot_s' | 'swot_w' | 'swot_o' | 'swot_t'
  | 'follow_up_on' | 'owner_id' | 'project_id'
> & { stage_id?: string | null }

/** "When a client enters this column, create this task." */
export interface PipelineAutomation {
  id: string
  stage_id: string
  title: string
  description: string
  assign_mode: 'owner' | 'mover' | 'user' | 'none'
  assignee_id: string | null
  due_days: number | null
  priority: 1 | 2 | 3
  created_by: string | null
  created_at: string
}

/** A column on the Pipeline board. `kind` is which built-in stage it counts as in stats and goals. */
export interface PipelineStage {
  id: string
  name: string
  kind: Status
  color: string
  position: number
  created_by: string | null
  created_at: string
}

export type ActivityKind = 'created' | 'status' | 'updated' | 'note' | 'task'

export interface Activity {
  id: string
  client_id: string
  actor_id: string | null
  kind: ActivityKind
  body: string
  from_status: Status | null
  to_status: Status | null
  /** Column names at the time (newer entries only). */
  from_stage: string | null
  to_stage: string | null
  /** For task events: { event, task_id, …snapshot } */
  data?: Record<string, unknown> | null
  created_at: string
}

/** Built-in views, or a custom tab (`tab:<id>`). */
export type View = 'board' | 'table' | 'dashboard' | 'tasks' | `tab:${string}`

export interface Tab {
  id: string
  name: string
  icon: string
  position: number
  created_by: string | null
  created_at: string
}

export type ProjectStatus = 'planning' | 'active' | 'paused' | 'completed'

export interface Project {
  id: string
  tab_id: string
  name: string
  description: string
  status: ProjectStatus
  color: string
  lead_id: string | null
  start_on: string | null
  due_on: string | null
  /** Column on the tab's board. */
  stage_id: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

export type ProjectInput = Pick<Project, 'tab_id' | 'name' | 'description' | 'status' | 'color' | 'lead_id' | 'start_on' | 'due_on' | 'stage_id'>

/** A column on a tab's project board ("Idea", "In progress", "Launched"…). */
export interface TabStage {
  id: string
  tab_id: string
  name: string
  color: string
  position: number
  created_by: string | null
  created_at: string
}

export interface ProjectMember {
  id: string
  project_id: string
  user_id: string
  added_by: string | null
  created_at: string
}

export type TaskStatus = 'todo' | 'doing' | 'done'

export interface Task {
  id: string
  /** A task lives in a project, on a client, or both. */
  project_id: string | null
  client_id: string | null
  title: string
  description: string
  status: TaskStatus
  priority: 1 | 2 | 3
  assignee_id: string | null
  due_on: string | null
  /** Board column; the database keeps `status` in step with the column's kind. */
  column_id: string | null
  completed_at: string | null
  completed_by: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

export type TaskInput = Pick<Task, 'title' | 'description' | 'status' | 'priority' | 'assignee_id' | 'due_on'> & { column_id?: string | null }

/** A project's own board column ("To do", "In progress", "Review"…). */
export interface TaskColumn {
  id: string
  project_id: string
  name: string
  /** What landing here means: not started, in progress, or finished. */
  kind: TaskStatus
  position: number
  created_by: string | null
  created_at: string
}

export type GoalMetric = 'clients_added' | 'clients_contacted' | 'clients_in_talks' | 'clients_won' | 'tasks_done'

export interface Goal {
  id: string
  /** null = a team goal for the whole company, set by a super admin. */
  project_id: string | null
  title: string
  metric: GoalMetric
  /** person: everyone on the project must hit the target; team: the total must. */
  scope: 'person' | 'team'
  /** project: only clients/tasks linked to this project; all: the whole pipeline. */
  counts: 'project' | 'all'
  target: number
  /** Optional stretch: a range like "1–6 a week". */
  max_target: number | null
  created_by: string | null
  created_at: string
}

export type GoalInput = Pick<Goal, 'title' | 'metric' | 'scope' | 'counts' | 'target' | 'max_target'>

export type ProjectLogKind =
  | 'project_created' | 'project_updated' | 'project_deleted' | 'member_added' | 'member_removed'
  | 'task_created' | 'task_updated' | 'task_status' | 'task_assigned' | 'task_deleted'
  | 'goal_created' | 'goal_updated' | 'goal_deleted'
  | 'column_created' | 'column_updated' | 'column_deleted'

export interface ProjectLog {
  id: string
  project_id: string
  task_id: string | null
  actor_id: string | null
  kind: ProjectLogKind
  summary: string
  data: Record<string, unknown> | null
  created_at: string
}

export interface AppNotification {
  id: string
  user_id: string
  actor_id: string | null
  kind: 'task_assigned' | 'task_unassigned' | 'task_done' | 'task_deleted' | 'project_member' | 'project_lead' | 'goal_reminder' | 'goal_met'
  project_id: string | null
  /** Set on goal reminders and congratulations. */
  goal_id?: string | null
  client_id: string | null
  task_id: string | null
  title: string
  body: string
  read_at: string | null
  created_at: string
}

export interface GoalStatRow {
  week: string
  user_id: string | null
  metric: GoalMetric
  n: number
}

/** One Claude analysis or draft for a client, kept as a record (table ai_runs). */
export interface AiAnalysis {
  /** What changed or was found since the previous analysis (missing on older runs). */
  whats_new?: string[]
  summary: string
  score: 1 | 2 | 3 | 4 | 5
  score_reason: string
  weakness: string
  swot: { strengths: string; weaknesses: string; opportunities: string; threats: string }
  offer: { service: 'website' | 'website_redesign' | 'system' | 'hosting' | 'social_media' | 'other'; pitch: string }
  talking_points: string[]
  next_steps: string[]
  missing_info: string[]
  sources: string[]
}
export interface AiDraft { subject: string; message: string; tip: string }
export type DraftInput = {
  format: 'email' | 'dm'; channel?: string; language: 'en' | 'sw'
  purpose: 'first_contact' | 'follow_up' | 'proposal' | 'thank_you'; instructions?: string
}
export type AiRun = {
  id: string | null
  client_id: string
  model: string
  created_by: string | null
  created_at: string
} & (
  | { kind: 'analysis'; input: { research: boolean }; output: AiAnalysis }
  | { kind: 'draft'; input: DraftInput; output: AiDraft }
)
