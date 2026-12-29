# ClientTrack

Outreach pipeline for Hima Tech: track prospects from first audit to won deal, as a team.

**Stack:** Vite · React 19 · TypeScript · Tailwind v4 · Supabase (Postgres, Auth, Realtime) · Lucide icons · dnd-kit

## Features

- **Pipeline board**: drag clients between stages (New → Audited → Contacted → In talks → Won / Lost), with undo. Add your own columns (e.g. *Proposal sent*), rename, recolour, reorder or delete them; each column *counts as* one of the six built-in stages so Insights and goals stay correct
- **Table view**: sortable by stage, priority, owner, follow-up, last update
- **Insights**: totals, reply and win rates, pipeline and channel breakdown, upcoming follow-ups, team activity
- **Client sheet**: details, SWOT analysis, and a full activity history with notes
- **Follow-ups**: set a next-contact date; overdue clients float to the top and get flagged
- **Team**: sign in with password or magic link, assign owners, see who changed what, live updates across everyone's screens
- **Import / export**: import the old `clients.json` (re-running is safe), export to Excel-friendly CSV or a JSON backup
- **Client tasks**: hand work to a teammate from a client's *Tasks* tab (e.g. “Record an intro video”); they're notified, and it shows in the client's history
- **Automatic tasks**: per Pipeline column, e.g. “when a client enters *Contacted*, give *Record video* to the client's owner, due in 2 days”
- **My tasks** (`t`): everything assigned to you across clients and projects (overdue, today, this week), plus what you gave to others
- **Custom tabs**: add your own sections to the header (e.g. *Innovative Projects*) with the `+` button
- **Project boards**: every tab shows its projects as a Kanban board with your own columns (starts as Idea → In progress → Testing → Launched); drag cards between columns, add a project straight into a column, or switch to the cards view
- **Projects**: lead (responsible), team members, status, dates, linked clients and automatic progress from tasks
- **Your own board columns**: each project starts with To do / In progress / Done; add, rename, reorder or delete columns (e.g. *Review*, *Blocked*) and drag tasks between them. Each column has a type (not started / in progress / done) so progress and goals keep counting correctly
- **Tasks**: anyone can add tasks; only the project lead, project creator or the task's creator can assign them, and the assignee is notified (in-app bell, toast, optional desktop alert)
- **Permanent project log**: every change is recorded by the database; deleted tasks disappear from the list but stay in the log with a full snapshot and can be restored
- **Weekly goals**: write targets like *20 contacted each*, *60 as a team* or *1–6 customers won*; progress per person and per team is counted automatically from the pipeline, with an 8-week history
- **Team goals (super admin)**: company-wide weekly targets that repeat every week, e.g. *30 potential clients contacted as a team* and *10 each*. Shown on Insights; everyone sees their own progress on My tasks. Super admins are managed under the account menu → Team & roles (the first team member starts as super admin). Everyone below a per-person target gets a reminder on Monday, Wednesday and Friday morning (via pg_cron), and a message when they reach it; super admins can also remind everyone now and remove people from the team
- **Claude assistant**: on each client, analyse them (SWOT, score, offer, next steps, what's new since last time; can read their website) and draft emails / DMs in English or Kiswahili. Results can be applied to the record and are kept for the team
- **Claude chat with cards** (header button or `c`; *Ask Claude* on a client): ask in plain words, paste a bio or link, and Claude answers with interactive cards — fill in / change client fields (old → new, tick what to apply), a pre-filled new client, an analysis with SWOT, a task to assign, a ready-to-send email or DM. Claude can read the CRM and the web but never writes; every change is applied by the person from the card
- Light / dark mode, keyboard shortcuts, mobile friendly

Shortcuts: `/` search · `n` new client · `1` `2` `3` switch views · `t` my tasks · `4`–`9` custom tabs · `Ctrl+Enter` save · `Esc` close

## Setup

### 1. Supabase project

1. Create a project at [supabase.com](https://supabase.com).
2. **SQL Editor** → paste and run `supabase/migrations/20260927000000_init.sql`, then `supabase/migrations/20261221000000_projects.sql`, then `supabase/migrations/20261222000000_task_columns.sql`, then `supabase/migrations/20261223000000_unique_tab_names.sql`, then `supabase/migrations/20261224000000_tab_stages.sql`, then `supabase/migrations/20261225000000_pipeline_stages.sql`, then `supabase/migrations/20261226000000_client_tasks.sql`, then `supabase/migrations/20261229000000_team_goals.sql`, then `supabase/migrations/20261230000000_goal_reminders.sql`, then `supabase/migrations/20261231000000_ai_assist.sql`, then `supabase/migrations/20270101000000_personal_ai_keys.sql`.
   (Or with the CLI: `supabase link --project-ref <ref> && supabase db push`.)
3. **Authentication → Sign In / Providers**: turn **off** "Allow new users to sign up". Only invited people get in.
4. **Authentication → URL Configuration**: set *Site URL* to where the app is hosted (e.g. `https://clients.himatech.co.tz`), and add `http://localhost:5173` to redirect URLs for development.
5. **Authentication → Users → Invite user** for each team member. They get an email link, and can set a password later from their profile menu.

To remove someone's access without deleting their history, run:

```sql
update public.profiles set is_active = false where email = 'person@example.com';
```

### 1b. Claude assistant (optional)

The same function also powers the **Claude chat** (header button). Each client has a **Claude** tab that analyses the client (SWOT, 1–5 score, main gap, best offer, talking points, next steps, what's new since the last analysis; optionally after looking at their website) and drafts emails / DMs in English or Kiswahili. It runs in the `ai-assist` Edge Function so the Anthropic API key stays on the server.

1. Run `supabase/migrations/20261231000000_ai_assist.sql` and then `supabase/migrations/20270101000000_personal_ai_keys.sql` (uses Supabase Vault).
2. Supabase → **Edge Functions → Deploy a new function → Via editor**, name it `ai-assist`, paste `supabase/functions/ai-assist/index.ts`, deploy.
   (Or with the CLI: `supabase functions deploy ai-assist`.)
3. **Each person adds their own Anthropic API key**: account menu → *Profile & password* → *Claude API key*. Keys are created at [platform.claude.com](https://platform.claude.com) (a Claude Console account, separate from claude.ai), and each person's use is billed to their own account. The key is checked with Anthropic, stored encrypted in Vault, and never sent back to the browser (only a hint like `sk-ant-…a1b2`). There is no shared team key.

Client details (and anything read from their website) are sent to Anthropic to produce the answer. It uses Claude Opus 5.6, which requires 30-day data retention on the Anthropic organization. Rough cost: a draft about US$0.02–0.05, an analysis about US$0.05 without web research and up to about US$0.30 with it (pages read count as input, plus web search fees of $10 per 1,000 searches, at most 4 per analysis).

### 2. Run the app

```bash
cp .env.example .env       # fill in Project URL + publishable key (Settings → API)
bun install
bun run dev                # http://localhost:5173
```

### 3. Import existing data

Sign in → **Import** → choose `clients.json`. Clients are matched by their old `id`, so importing twice won't create duplicates.

### 4. Deploy

It's a static site: `bun run build` outputs `dist/`. On Netlify / Vercel / Cloudflare Pages, set the build command to `bun run build`, the output to `dist`, and add the two `VITE_SUPABASE_*` env vars.

## Local development against a local Supabase (optional)

```bash
supabase start                      # uses the ports in supabase/config.toml (554xx)
# .env.local → VITE_SUPABASE_URL=http://127.0.0.1:55421 + the local publishable key from `supabase status`
```

## Data model

| Table        | Purpose |
|--------------|---------|
| `profiles`   | One row per team member (auto-created on invite). `is_active` gates all access. |
| `clients`    | The prospects. `status`, `score` (1–5), SWOT fields, `follow_up_on`, `owner_id`. |
| `activities` | Append-only history. Status changes and edits are logged by database triggers; notes are added by users. |
| `tabs`       | Custom header sections, shared by the team. A tab with projects in it can't be deleted. |
| `projects` / `project_members` | Internal projects: lead, members, status, dates. `clients.project_id` links clients to a project. |
| `pipeline_automations` | “When a client enters this column, create this task” rules. |
| `ai_keys` | Each person's own Anthropic API key: only a hint is readable; the key itself is in Supabase Vault and read only by the Edge Function. |
| `ai_runs` | Every Claude analysis and draft for a client (input, output, model, who ran it). Read-only once saved. |
| `pipeline_stages` | The Pipeline board's columns. `kind` (one of the six built-in stages) drives stats and goals; `clients.stage_id` places a client. |
| `tab_stages` | Columns of a tab's project board. `projects.stage_id` places a project; any teammate can move cards via `move_project_stage()`. |
| `task_columns` | Each project's board columns, with a `kind` (todo/doing/done) that sets the status of tasks inside. |
| `tasks`      | Tasks on a project and/or a client. A trigger enforces who may assign and stamps `completed_at` / `completed_by`. |
| `project_goals` | Weekly targets (per person or team, optional stretch range). Counted by the `goal_stats()` function. |
| `project_logs` | Append-only, written only by triggers, no FK so records outlive deleted tasks and projects. Nobody can edit or delete it. |
| `notifications` | Per-person inbox (assignments, completions, deletions, being added to a project). |

Row Level Security allows only active team members to read or write anything. Nobody can edit another person's notes or reactivate themselves.
