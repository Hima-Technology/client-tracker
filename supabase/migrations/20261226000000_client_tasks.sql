-- Tasks on clients ("Record intro video" for Ali), automatic tasks when a client enters a
-- Pipeline column, and the plumbing for a "My tasks" page.
-- Run after 20261225000000_pipeline_stages.sql.

-- ── Tasks can belong to a project, a client, or both ──
alter table public.tasks alter column project_id drop not null;
alter table public.tasks add column client_id uuid references public.clients (id) on delete cascade;
alter table public.tasks add constraint tasks_has_parent check (project_id is not null or client_id is not null);
create index tasks_client_idx on public.tasks (client_id) where client_id is not null;
create index tasks_due_idx on public.tasks (assignee_id, due_on) where status <> 'done';

-- Notifications can point at a client.
alter table public.notifications add column client_id uuid;

-- Client history gets task events (with a snapshot, so deleted tasks stay on record).
alter table public.activities drop constraint activities_kind_check;
alter table public.activities add constraint activities_kind_check check (kind in ('created', 'status', 'updated', 'note', 'task'));
alter table public.activities add column data jsonb;

-- ── Who may assign: the task's creator, the project's creator/lead, or the client's owner ──
create or replace function public.tasks_before_write()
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
    new.client_id := old.client_id;
    new.created_at := old.created_at;
    new.updated_at := now();
  end if;
  task_creator := new.created_by;

  if (tg_op = 'INSERT' and new.assignee_id is not null)
     or (tg_op = 'UPDATE' and new.assignee_id is distinct from old.assignee_id) then
    if auth.uid() is not null
       and task_creator is distinct from auth.uid()
       and not (new.project_id is not null and public.can_manage_project(new.project_id))
       and not (new.client_id is not null and exists (
         select 1 from public.clients where id = new.client_id and owner_id = auth.uid())) then
      raise exception 'Only whoever created this task (or the project lead / client owner) can assign it'
        using errcode = '42501';
    end if;
  end if;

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

-- ── Logging and notifying, wherever the task lives ──
create function public.log_task_event(t public.tasks, p_kind text, p_data jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if t.project_id is not null then
    insert into public.project_logs (project_id, task_id, actor_id, kind, summary, data)
    values (t.project_id, t.id, auth.uid(), p_kind, t.title, p_data);
  end if;
  -- Skipped when the client itself is being deleted.
  if t.client_id is not null and exists (select 1 from public.clients where id = t.client_id) then
    insert into public.activities (client_id, actor_id, kind, body, data)
    values (t.client_id, auth.uid(), 'task', t.title,
      jsonb_build_object('event', p_kind, 'task_id', t.id) || coalesce(p_data, '{}'::jsonb));
  end if;
end;
$$;
revoke execute on function public.log_task_event(public.tasks, text, jsonb) from anon, authenticated, public;

create function public.notify_task(p_user uuid, p_kind text, t public.tasks, p_body text, p_link_task boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user is null or p_user is not distinct from auth.uid() then return; end if;
  insert into public.notifications (user_id, actor_id, kind, project_id, client_id, task_id, title, body)
  values (p_user, auth.uid(), p_kind, t.project_id, t.client_id, case when p_link_task then t.id end, t.title, p_body);
end;
$$;
revoke execute on function public.notify_task(uuid, text, public.tasks, text, boolean) from anon, authenticated, public;

create or replace function public.tasks_after_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tasks;
  ctx text;
begin
  t := case when tg_op = 'DELETE' then old else new end;
  -- Where the task lives, for notification text ("Hima AI", "SUZA").
  ctx := coalesce((select name from public.projects where id = t.project_id),
                  (select name from public.clients where id = t.client_id));

  if tg_op = 'INSERT' then
    perform public.log_task_event(new, 'task_created', to_jsonb(new));
    perform public.notify_task(new.assignee_id, 'task_assigned', new, 'Assigned to you · ' || coalesce(ctx, ''));
    return null;
  end if;

  if tg_op = 'DELETE' then
    perform public.log_task_event(old, 'task_deleted',
      to_jsonb(old) || jsonb_build_object('column_name', (select name from public.task_columns where id = old.column_id)));
    if ctx is not null then
      perform public.notify_task(old.assignee_id, 'task_deleted', old, 'A task assigned to you was deleted · ' || ctx, false);
    end if;
    return null;
  end if;

  if new.assignee_id is distinct from old.assignee_id then
    perform public.log_task_event(new, 'task_assigned', jsonb_build_object('from', old.assignee_id, 'to', new.assignee_id));
    perform public.notify_task(new.assignee_id, 'task_assigned', new, 'Assigned to you · ' || coalesce(ctx, ''));
    perform public.notify_task(old.assignee_id, 'task_unassigned', new, 'No longer assigned to you');
  end if;

  if new.column_id is distinct from old.column_id
     or (new.status is distinct from old.status and new.column_id is null) then
    perform public.log_task_event(new, 'task_status', jsonb_build_object('from', old.status, 'to', new.status,
      'from_col', (select name from public.task_columns where id = old.column_id),
      'to_col', (select name from public.task_columns where id = new.column_id)));
  end if;
  if new.status = 'done' and old.status is distinct from 'done' then
    perform public.notify_task(new.created_by, 'task_done', new, 'Completed · ' || coalesce(ctx, ''));
  end if;

  if (new.title, new.description, new.priority, new.due_on) is distinct from (old.title, old.description, old.priority, old.due_on) then
    perform public.log_task_event(new, 'task_updated', jsonb_build_object('before', to_jsonb(old), 'after', to_jsonb(new)));
  end if;
  return null;
end;
$$;

-- ── Automatic tasks when a client enters a Pipeline column ──
create table public.pipeline_automations (
  id          uuid primary key default gen_random_uuid(),
  stage_id    uuid not null references public.pipeline_stages (id) on delete cascade,
  title       text not null check (length(trim(title)) between 1 and 200),
  description text not null default '',
  -- owner: the client's owner · mover: whoever moved the client · user: a fixed person · none: unassigned
  assign_mode text not null default 'owner' check (assign_mode in ('owner', 'mover', 'user', 'none')),
  assignee_id uuid references public.profiles (id) on delete set null,
  due_days    integer check (due_days between 0 and 365),
  priority    smallint not null default 2 check (priority between 1 and 3),
  created_by  uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create index pipeline_automations_stage_idx on public.pipeline_automations (stage_id);

create function public.clients_run_automations()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.stage_id is null or (tg_op = 'UPDATE' and new.stage_id is not distinct from old.stage_id) then
    return null;
  end if;
  insert into public.tasks (client_id, title, description, priority, assignee_id, due_on, created_by)
  select new.id, a.title, a.description, a.priority,
         case a.assign_mode when 'owner' then new.owner_id when 'mover' then auth.uid() when 'user' then a.assignee_id end,
         case when a.due_days is not null then current_date + a.due_days end,
         coalesce(auth.uid(), new.updated_by)
  from public.pipeline_automations a
  where a.stage_id = new.stage_id
    -- Moving a client back and forth doesn't pile up copies of the same open task.
    and not exists (select 1 from public.tasks t
                    where t.client_id = new.id and t.status <> 'done' and lower(trim(t.title)) = lower(trim(a.title)));
  return null;
end;
$$;
revoke execute on function public.clients_run_automations() from anon, authenticated, public;

create trigger clients_run_automations
  after insert or update on public.clients
  for each row execute function public.clients_run_automations();

revoke all on public.pipeline_automations from anon, authenticated;
grant select, insert, update, delete on public.pipeline_automations to authenticated;
alter table public.pipeline_automations enable row level security;

create policy "team reads automations" on public.pipeline_automations
  for select to authenticated using ((select public.is_team_member()));
create policy "team adds automations" on public.pipeline_automations
  for insert to authenticated with check ((select public.is_team_member()) and created_by = (select auth.uid()));
create policy "team edits automations" on public.pipeline_automations
  for update to authenticated using ((select public.is_team_member())) with check ((select public.is_team_member()));
create policy "team deletes automations" on public.pipeline_automations
  for delete to authenticated using ((select public.is_team_member()));

alter publication supabase_realtime add table public.pipeline_automations;
