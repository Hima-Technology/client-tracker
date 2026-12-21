-- ClientTrack v3: custom tabs, internal projects, tasks with assignment + notifications,
-- an append-only project log (deleted tasks stay on record), and weekly goals tracked automatically.
-- Run after 20260927000000_init.sql (SQL Editor, or `supabase db push`).

-- ── Tabs (team-wide sections in the header, e.g. "Innovative Projects") ──
create table public.tabs (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) between 1 and 40),
  icon       text not null default 'folder',
  position   integer not null default 0,
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

-- ── Projects ─────────────────────────────────────────
create type public.project_status as enum ('planning', 'active', 'paused', 'completed');

create table public.projects (
  id          uuid primary key default gen_random_uuid(),
  tab_id      uuid not null references public.tabs (id) on delete restrict,
  name        text not null check (length(trim(name)) > 0),
  description text not null default '',
  status      public.project_status not null default 'active',
  color       text not null default '#6d4aff',
  lead_id     uuid references public.profiles (id) on delete set null,
  start_on    date,
  due_on      date,
  created_by  uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index projects_tab_idx  on public.projects (tab_id);
create index projects_lead_idx on public.projects (lead_id);
create index projects_created_by_idx on public.projects (created_by);

create table public.project_members (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  added_by   uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (project_id, user_id)
);

create index project_members_user_idx on public.project_members (user_id);

-- Clients can belong to one project ("how many clients did this project bring in").
alter table public.clients add column project_id uuid references public.projects (id) on delete set null;
create index clients_project_idx on public.clients (project_id);

-- ── Tasks ────────────────────────────────────────────
create type public.task_status as enum ('todo', 'doing', 'done');

create table public.tasks (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null references public.projects (id) on delete cascade,
  title        text not null check (length(trim(title)) > 0),
  description  text not null default '',
  status       public.task_status not null default 'todo',
  priority     smallint not null default 2 check (priority between 1 and 3),
  assignee_id  uuid references public.profiles (id) on delete set null,
  due_on       date,
  completed_at timestamptz,
  completed_by uuid references public.profiles (id) on delete set null,
  created_by   uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index tasks_project_idx  on public.tasks (project_id, status);
create index tasks_assignee_idx on public.tasks (assignee_id);
create index tasks_created_by_idx on public.tasks (created_by);
create index tasks_completed_idx on public.tasks (project_id, completed_at) where completed_at is not null;

-- ── Goals (what the team writes; progress is computed) ──
create table public.project_goals (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  title      text not null check (length(trim(title)) > 0),
  metric     text not null check (metric in ('clients_added', 'clients_contacted', 'clients_in_talks', 'clients_won', 'tasks_done')),
  scope      text not null default 'person' check (scope in ('person', 'team')),
  counts     text not null default 'project' check (counts in ('project', 'all')),
  target     integer not null check (target > 0),
  max_target integer check (max_target is null or max_target >= target),
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

create index project_goals_project_idx on public.project_goals (project_id);

-- ── Project log: append-only, survives deletion of the task (and project) it describes ──
create table public.project_logs (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null,            -- no FK on purpose: records outlive what they describe
  task_id    uuid,
  actor_id   uuid references public.profiles (id) on delete set null,
  kind       text not null check (kind in (
    'project_created', 'project_updated', 'project_deleted', 'member_added', 'member_removed',
    'task_created', 'task_updated', 'task_status', 'task_assigned', 'task_deleted',
    'goal_created', 'goal_updated', 'goal_deleted')),
  summary    text not null default '',
  data       jsonb,                    -- snapshot of the row (full copy for deletions)
  created_at timestamptz not null default now()
);

create index project_logs_project_idx on public.project_logs (project_id, created_at desc);
create index project_logs_actor_idx   on public.project_logs (actor_id);

-- ── Notifications ────────────────────────────────────
create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  actor_id   uuid references public.profiles (id) on delete set null,
  kind       text not null check (kind in ('task_assigned', 'task_unassigned', 'task_done', 'task_deleted', 'project_member', 'project_lead')),
  project_id uuid,
  task_id    uuid,
  title      text not null default '',
  body       text not null default '',
  read_at    timestamptz,
  created_at timestamptz not null default now()
);

create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_actor_idx on public.notifications (actor_id);

-- ── Helpers ──────────────────────────────────────────
-- Creator or lead of a project: may edit it, manage members, and assign any of its tasks.
create function public.can_manage_project(p uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.projects
    where id = p and (created_by = auth.uid() or lead_id = auth.uid())
  ) and public.is_team_member();
$$;

-- Manager or member: may write the project's goals.
create function public.is_project_member(p uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.can_manage_project(p) or exists (
    select 1 from public.project_members where project_id = p and user_id = auth.uid()
  );
$$;

revoke execute on function public.can_manage_project(uuid) from anon, public;
revoke execute on function public.is_project_member(uuid) from anon, public;
grant execute on function public.can_manage_project(uuid) to authenticated;
grant execute on function public.is_project_member(uuid) to authenticated;

create function public.notify(p_user uuid, p_kind text, p_project uuid, p_task uuid, p_title text, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Never notify people about their own actions.
  if p_user is null or p_user is not distinct from auth.uid() then return; end if;
  insert into public.notifications (user_id, actor_id, kind, project_id, task_id, title, body)
  values (p_user, auth.uid(), p_kind, p_project, p_task, p_title, p_body);
end;
$$;

revoke execute on function public.notify(uuid, text, uuid, uuid, text, text) from anon, authenticated, public;

-- ── Project triggers ─────────────────────────────────
create function public.projects_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.created_by := old.created_by;
  return new;
end;
$$;

create trigger projects_before_update
  before update on public.projects
  for each row execute function public.projects_before_update();

create function public.projects_after_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.project_logs (project_id, actor_id, kind, summary, data)
    values (new.id, auth.uid(), 'project_created', new.name, to_jsonb(new));
    perform public.notify(new.lead_id, 'project_lead', new.id, null, new.name, 'You are the lead of this project');
    return null;
  elsif tg_op = 'DELETE' then
    insert into public.project_logs (project_id, actor_id, kind, summary, data)
    values (old.id, auth.uid(), 'project_deleted', old.name, to_jsonb(old));
    return null;
  end if;

  if (new.name, new.description, new.status, new.color, new.lead_id, new.start_on, new.due_on, new.tab_id)
     is distinct from
     (old.name, old.description, old.status, old.color, old.lead_id, old.start_on, old.due_on, old.tab_id) then
    insert into public.project_logs (project_id, actor_id, kind, summary, data)
    values (new.id, auth.uid(), 'project_updated',
      case
        when new.status is distinct from old.status then 'status: ' || old.status || ' → ' || new.status
        when new.lead_id is distinct from old.lead_id then 'lead changed'
        else 'details edited'
      end,
      jsonb_build_object('before', to_jsonb(old), 'after', to_jsonb(new)));
  end if;
  if new.lead_id is distinct from old.lead_id then
    perform public.notify(new.lead_id, 'project_lead', new.id, null, new.name, 'You are now the lead of this project');
  end if;
  return null;
end;
$$;

create trigger projects_after_change
  after insert or update or delete on public.projects
  for each row execute function public.projects_after_change();

create function public.project_members_after_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  pname text;
begin
  if tg_op = 'INSERT' then
    select name into pname from public.projects where id = new.project_id;
    insert into public.project_logs (project_id, actor_id, kind, summary, data)
    values (new.project_id, auth.uid(), 'member_added', '', jsonb_build_object('user_id', new.user_id));
    perform public.notify(new.user_id, 'project_member', new.project_id, null, coalesce(pname, 'Project'), 'You were added to this project');
    return null;
  end if;
  -- Skip the noise when the whole project is being deleted.
  if exists (select 1 from public.projects where id = old.project_id) then
    insert into public.project_logs (project_id, actor_id, kind, summary, data)
    values (old.project_id, auth.uid(), 'member_removed', '', jsonb_build_object('user_id', old.user_id));
  end if;
  return null;
end;
$$;

create trigger project_members_after_change
  after insert or delete on public.project_members
  for each row execute function public.project_members_after_change();

-- ── Task triggers ────────────────────────────────────
create function public.tasks_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  task_creator uuid;
begin
  if tg_op = 'UPDATE' then
    new.created_by := old.created_by;
    new.project_id := old.project_id;
    new.created_at := old.created_at;
    new.updated_at := now();
  end if;
  task_creator := new.created_by;

  -- Assignment rule: only the project's creator/lead or the task's creator may (re)assign.
  if (tg_op = 'INSERT' and new.assignee_id is not null)
     or (tg_op = 'UPDATE' and new.assignee_id is distinct from old.assignee_id) then
    if auth.uid() is not null
       and task_creator is distinct from auth.uid()
       and not public.can_manage_project(new.project_id) then
      raise exception 'Only the project lead, the project creator or whoever created this task can assign it'
        using errcode = '42501';
    end if;
  end if;

  -- Completion stamps, used for "tasks done this week".
  if new.status = 'done' and (tg_op = 'INSERT' or old.status is distinct from 'done') then
    new.completed_at := now();
    new.completed_by := auth.uid();
  elsif new.status <> 'done' then
    new.completed_at := null;
    new.completed_by := null;
  elsif tg_op = 'UPDATE' then
    new.completed_at := old.completed_at;
    new.completed_by := old.completed_by;
  end if;
  return new;
end;
$$;

create trigger tasks_before_write
  before insert or update on public.tasks
  for each row execute function public.tasks_before_write();

create function public.tasks_after_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  pname text;
begin
  if tg_op = 'INSERT' then
    select name into pname from public.projects where id = new.project_id;
    insert into public.project_logs (project_id, task_id, actor_id, kind, summary, data)
    values (new.project_id, new.id, auth.uid(), 'task_created', new.title, to_jsonb(new));
    if new.assignee_id is not null then
      perform public.notify(new.assignee_id, 'task_assigned', new.project_id, new.id, new.title, 'Assigned to you in ' || coalesce(pname, 'a project'));
    end if;
    return null;
  end if;

  if tg_op = 'DELETE' then
    select name into pname from public.projects where id = old.project_id;
    -- Deleted tasks leave a full snapshot behind, so the record (and a restore) is always possible.
    insert into public.project_logs (project_id, task_id, actor_id, kind, summary, data)
    values (old.project_id, old.id, auth.uid(), 'task_deleted', old.title, to_jsonb(old));
    if pname is not null then
      perform public.notify(old.assignee_id, 'task_deleted', old.project_id, null, old.title, 'A task assigned to you was deleted from ' || pname);
    end if;
    return null;
  end if;

  select name into pname from public.projects where id = new.project_id;

  if new.assignee_id is distinct from old.assignee_id then
    insert into public.project_logs (project_id, task_id, actor_id, kind, summary, data)
    values (new.project_id, new.id, auth.uid(), 'task_assigned', new.title,
      jsonb_build_object('from', old.assignee_id, 'to', new.assignee_id));
    perform public.notify(new.assignee_id, 'task_assigned', new.project_id, new.id, new.title, 'Assigned to you in ' || coalesce(pname, 'a project'));
    perform public.notify(old.assignee_id, 'task_unassigned', new.project_id, new.id, new.title, 'No longer assigned to you');
  end if;

  if new.status is distinct from old.status then
    insert into public.project_logs (project_id, task_id, actor_id, kind, summary, data)
    values (new.project_id, new.id, auth.uid(), 'task_status', new.title,
      jsonb_build_object('from', old.status, 'to', new.status));
    if new.status = 'done' then
      perform public.notify(new.created_by, 'task_done', new.project_id, new.id, new.title, 'A task you created was completed');
    end if;
  end if;

  if (new.title, new.description, new.priority, new.due_on) is distinct from (old.title, old.description, old.priority, old.due_on) then
    insert into public.project_logs (project_id, task_id, actor_id, kind, summary, data)
    values (new.project_id, new.id, auth.uid(), 'task_updated', new.title,
      jsonb_build_object('before', to_jsonb(old), 'after', to_jsonb(new)));
  end if;
  return null;
end;
$$;

create trigger tasks_after_change
  after insert or update or delete on public.tasks
  for each row execute function public.tasks_after_change();

-- ── Goal triggers ────────────────────────────────────
create function public.project_goals_after_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.project_logs (project_id, actor_id, kind, summary, data)
    values (new.project_id, auth.uid(), 'goal_created', new.title, to_jsonb(new));
  elsif tg_op = 'UPDATE' then
    insert into public.project_logs (project_id, actor_id, kind, summary, data)
    values (new.project_id, auth.uid(), 'goal_updated', new.title, jsonb_build_object('before', to_jsonb(old), 'after', to_jsonb(new)));
  elsif exists (select 1 from public.projects where id = old.project_id) then
    insert into public.project_logs (project_id, actor_id, kind, summary, data)
    values (old.project_id, auth.uid(), 'goal_deleted', old.title, to_jsonb(old));
  end if;
  return null;
end;
$$;

create trigger project_goals_after_change
  after insert or update or delete on public.project_goals
  for each row execute function public.project_goals_after_change();

revoke execute on function public.projects_after_change() from anon, authenticated, public;
revoke execute on function public.project_members_after_change() from anon, authenticated, public;
revoke execute on function public.tasks_before_write() from anon, authenticated, public;
revoke execute on function public.tasks_after_change() from anon, authenticated, public;
revoke execute on function public.project_goals_after_change() from anon, authenticated, public;

-- Log moving a client between projects as an edit too.
create or replace function public.clients_log_activity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.activities (client_id, actor_id, kind, to_status, created_at)
    values (new.id, coalesce(auth.uid(), new.created_by), 'created', new.status, new.created_at);
  elsif new.status is distinct from old.status then
    insert into public.activities (client_id, actor_id, kind, from_status, to_status)
    values (new.id, coalesce(auth.uid(), new.updated_by), 'status', old.status, new.status);
  elsif (new.name, new.handle, new.channel, new.url, new.contact, new.score, new.weakness, new.notes,
         new.swot_s, new.swot_w, new.swot_o, new.swot_t, new.follow_up_on, new.owner_id, new.project_id)
        is distinct from
        (old.name, old.handle, old.channel, old.url, old.contact, old.score, old.weakness, old.notes,
         old.swot_s, old.swot_w, old.swot_o, old.swot_t, old.follow_up_on, old.owner_id, old.project_id) then
    insert into public.activities (client_id, actor_id, kind)
    values (new.id, coalesce(auth.uid(), new.updated_by), 'updated');
  end if;
  return null;
end;
$$;

-- ── Goal stats: weekly counts per person, computed from the activity history ──
-- p_project null = count across all clients/tasks. Weeks start Monday in p_tz.
create function public.goal_stats(p_project uuid, p_from timestamptz, p_to timestamptz, p_tz text default 'UTC')
returns table (week date, user_id uuid, metric text, n integer)
language sql
stable
set search_path = ''
as $$
  select date_trunc('week', a.created_at at time zone p_tz)::date, a.actor_id, m.metric, count(distinct a.client_id)::integer
  from public.activities a
  join public.clients c on c.id = a.client_id
  cross join lateral (values
    (case when a.kind = 'created' then 'clients_added' end),
    (case when a.to_status = 'dm_sent' then 'clients_contacted' end),
    (case when a.to_status = 'replied' then 'clients_in_talks' end),
    (case when a.to_status = 'closed' then 'clients_won' end)
  ) as m (metric)
  where m.metric is not null
    and a.kind in ('created', 'status')
    and a.created_at >= p_from and a.created_at < p_to
    and (p_project is null or c.project_id = p_project)
  group by 1, 2, 3
  union all
  select date_trunc('week', t.completed_at at time zone p_tz)::date, coalesce(t.assignee_id, t.completed_by), 'tasks_done', count(*)::integer
  from public.tasks t
  where t.status = 'done'
    and t.completed_at >= p_from and t.completed_at < p_to
    and (p_project is null or t.project_id = p_project)
  group by 1, 2;
$$;

revoke execute on function public.goal_stats(uuid, timestamptz, timestamptz, text) from anon, public;
grant execute on function public.goal_stats(uuid, timestamptz, timestamptz, text) to authenticated;

-- ── Privileges ───────────────────────────────────────
revoke all on public.tabs, public.projects, public.project_members, public.tasks,
  public.project_goals, public.project_logs, public.notifications from anon, authenticated;

grant select, insert, delete         on public.tabs            to authenticated;
grant update (name, icon, position)  on public.tabs            to authenticated;
grant select, insert, update, delete on public.projects        to authenticated;
grant select, insert, delete         on public.project_members to authenticated;
grant select, insert, update, delete on public.tasks           to authenticated;
grant select, insert, update, delete on public.project_goals   to authenticated;
grant select                         on public.project_logs    to authenticated;  -- written only by triggers
grant select, delete                 on public.notifications   to authenticated;
grant update (read_at)               on public.notifications   to authenticated;

-- ── Row Level Security ───────────────────────────────
alter table public.tabs            enable row level security;
alter table public.projects        enable row level security;
alter table public.project_members enable row level security;
alter table public.tasks           enable row level security;
alter table public.project_goals   enable row level security;
alter table public.project_logs    enable row level security;
alter table public.notifications   enable row level security;

create policy "team reads tabs" on public.tabs
  for select to authenticated using ((select public.is_team_member()));
create policy "team creates tabs" on public.tabs
  for insert to authenticated with check ((select public.is_team_member()) and created_by = (select auth.uid()));
create policy "team renames tabs" on public.tabs
  for update to authenticated
  using ((select public.is_team_member()))
  with check ((select public.is_team_member()));
-- Tabs that still hold projects can't be deleted (FK restrict).
create policy "creators delete tabs" on public.tabs
  for delete to authenticated
  using ((select public.is_team_member()) and (created_by is null or created_by = (select auth.uid())));

create policy "team reads projects" on public.projects
  for select to authenticated using ((select public.is_team_member()));
create policy "team creates projects" on public.projects
  for insert to authenticated with check ((select public.is_team_member()) and created_by = (select auth.uid()));
create policy "managers edit projects" on public.projects
  for update to authenticated using (public.can_manage_project(id)) with check ((select public.is_team_member()));
create policy "creators delete projects" on public.projects
  for delete to authenticated using ((select public.is_team_member()) and created_by = (select auth.uid()));

create policy "team reads members" on public.project_members
  for select to authenticated using ((select public.is_team_member()));
create policy "managers add members" on public.project_members
  for insert to authenticated with check (public.can_manage_project(project_id));
create policy "managers remove members, members leave" on public.project_members
  for delete to authenticated
  using (public.can_manage_project(project_id) or ((select public.is_team_member()) and user_id = (select auth.uid())));

create policy "team reads tasks" on public.tasks
  for select to authenticated using ((select public.is_team_member()));
create policy "team creates tasks" on public.tasks
  for insert to authenticated with check ((select public.is_team_member()) and created_by = (select auth.uid()));
create policy "team updates tasks" on public.tasks
  for update to authenticated using ((select public.is_team_member())) with check ((select public.is_team_member()));
create policy "team deletes tasks" on public.tasks
  for delete to authenticated using ((select public.is_team_member()));

create policy "team reads goals" on public.project_goals
  for select to authenticated using ((select public.is_team_member()));
create policy "members create goals" on public.project_goals
  for insert to authenticated with check (public.is_project_member(project_id) and created_by = (select auth.uid()));
create policy "members edit goals" on public.project_goals
  for update to authenticated using (public.is_project_member(project_id)) with check (public.is_project_member(project_id));
create policy "members delete goals" on public.project_goals
  for delete to authenticated using (public.is_project_member(project_id));

create policy "team reads project logs" on public.project_logs
  for select to authenticated using ((select public.is_team_member()));

create policy "people read own notifications" on public.notifications
  for select to authenticated using (user_id = (select auth.uid()));
create policy "people mark own notifications" on public.notifications
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "people clear own notifications" on public.notifications
  for delete to authenticated using (user_id = (select auth.uid()));

-- ── Realtime ─────────────────────────────────────────
alter publication supabase_realtime add table
  public.tabs, public.projects, public.project_members, public.tasks,
  public.project_goals, public.project_logs, public.notifications;

-- Starter tab so the feature is discoverable.
insert into public.tabs (name, icon, position, created_by)
select 'Innovative Projects', 'lightbulb', 0, (select id from public.profiles order by created_at limit 1)
where not exists (select 1 from public.tabs);
