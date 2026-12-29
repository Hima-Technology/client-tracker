-- Claude assistant: every analysis and draft is kept, so the team can see what was suggested and by whom.
-- The analysis itself runs in the `ai-assist` Edge Function (supabase/functions/ai-assist).
-- Run after 20261230000000_goal_reminders.sql.

create table public.ai_runs (
  id         uuid primary key default gen_random_uuid(),
  client_id  uuid not null references public.clients (id) on delete cascade,
  kind       text not null check (kind in ('analysis', 'draft')),
  input      jsonb not null default '{}',
  output     jsonb not null,
  model      text not null default '',
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

create index ai_runs_client_idx on public.ai_runs (client_id, created_at desc);
create index ai_runs_created_by_idx on public.ai_runs (created_by);

revoke all on public.ai_runs from anon, authenticated;
grant select, insert on public.ai_runs to authenticated;

alter table public.ai_runs enable row level security;

create policy "team reads ai runs" on public.ai_runs
  for select to authenticated using ((select public.is_team_member()));
create policy "members save own ai runs" on public.ai_runs
  for insert to authenticated with check ((select public.is_team_member()) and created_by = (select auth.uid()));
