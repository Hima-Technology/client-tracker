-- Custom task columns per project ("To do", "In progress", "Review", "Blocked", "Done"…).
-- Each column has a kind (todo / doing / done) so progress, completion stamps and
-- the "tasks completed" goal keep working whatever the columns are called.
-- Run after 20261221000000_projects.sql.

create table public.task_columns (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  name       text not null check (length(trim(name)) between 1 and 40),
  kind       public.task_status not null default 'doing',
  position   integer not null default 0,
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

create index task_columns_project_idx on public.task_columns (project_id, position);

-- A column's tasks must be moved before the column is deleted (the app does this).
-- "no action" (checked at statement end) still lets a whole project cascade away.
alter table public.tasks add column column_id uuid references public.task_columns (id);
create index tasks_column_idx on public.tasks (column_id);

-- Default columns for every project, existing and new.
create function public.seed_task_columns(p uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.task_columns (project_id, name, kind, position, created_by)
  values (p, 'To do', 'todo', 0, auth.uid()), (p, 'In progress', 'doing', 1, auth.uid()), (p, 'Done', 'done', 2, auth.uid());
$$;
revoke execute on function public.seed_task_columns(uuid) from anon, authenticated, public;

select public.seed_task_columns(id) from public.projects p
where not exists (select 1 from public.task_columns c where c.project_id = p.id);

update public.tasks t set column_id = c.id
from public.task_columns c
where t.column_id is null and c.project_id = t.project_id and c.kind = t.status;

create function public.projects_seed_columns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.seed_task_columns(new.id);
  return null;
end;
$$;
revoke execute on function public.projects_seed_columns() from anon, authenticated, public;

create trigger projects_seed_columns
  after insert on public.projects
  for each row execute function public.projects_seed_columns();

-- Keep column and status in step. Picking a column sets the status from its kind;
-- changing only the status (e.g. ticking the checkbox) moves the task to the first column of that kind.
create function public.tasks_sync_column()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  col public.task_columns;
begin
  if new.column_id is not null
     and (tg_op = 'INSERT' or new.column_id is distinct from old.column_id) then
    select * into col from public.task_columns where id = new.column_id;
    if col.id is null or col.project_id <> new.project_id then
      raise exception 'That column belongs to another project' using errcode = '23514';
    end if;
    new.status := col.kind;
  elsif new.column_id is null
     or (tg_op = 'UPDATE' and new.status is distinct from old.status
         and (select kind from public.task_columns where id = new.column_id) is distinct from new.status) then
    select id into new.column_id from public.task_columns
    where project_id = new.project_id and kind = new.status
    order by position limit 1;
  end if;
  return new;
end;
$$;
revoke execute on function public.tasks_sync_column() from anon, authenticated, public;

-- Runs before tasks_before_write (alphabetical), so completion stamps see the final status.
create trigger tasks_a_sync_column
  before insert or update on public.tasks
  for each row execute function public.tasks_sync_column();

-- Log column moves ("In progress → Review"), not just status changes.
alter table public.project_logs drop constraint project_logs_kind_check;
alter table public.project_logs add constraint project_logs_kind_check check (kind in (
  'project_created', 'project_updated', 'project_deleted', 'member_added', 'member_removed',
  'task_created', 'task_updated', 'task_status', 'task_assigned', 'task_deleted',
  'goal_created', 'goal_updated', 'goal_deleted',
  'column_created', 'column_updated', 'column_deleted'));

create or replace function public.tasks_after_change()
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
    insert into public.project_logs (project_id, task_id, actor_id, kind, summary, data)
    values (old.project_id, old.id, auth.uid(), 'task_deleted', old.title,
      to_jsonb(old) || jsonb_build_object('column_name', (select name from public.task_columns where id = old.column_id)));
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

  -- A status change without a column move comes from a column changing kind; that is logged as column_updated.
  if new.column_id is distinct from old.column_id
     or (new.status is distinct from old.status and new.column_id is null) then
    insert into public.project_logs (project_id, task_id, actor_id, kind, summary, data)
    values (new.project_id, new.id, auth.uid(), 'task_status', new.title,
      jsonb_build_object('from', old.status, 'to', new.status,
        'from_col', (select name from public.task_columns where id = old.column_id),
        'to_col', (select name from public.task_columns where id = new.column_id)));
  end if;
  if new.status = 'done' and old.status is distinct from 'done' then
    perform public.notify(new.created_by, 'task_done', new.project_id, new.id, new.title, 'A task you created was completed');
  end if;

  if (new.title, new.description, new.priority, new.due_on) is distinct from (old.title, old.description, old.priority, old.due_on) then
    insert into public.project_logs (project_id, task_id, actor_id, kind, summary, data)
    values (new.project_id, new.id, auth.uid(), 'task_updated', new.title,
      jsonb_build_object('before', to_jsonb(old), 'after', to_jsonb(new)));
  end if;
  return null;
end;
$$;

create function public.task_columns_after_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- New projects seed their own columns: don't log those three.
  if tg_op = 'INSERT' and exists (select 1 from public.project_logs where project_id = new.project_id and kind = 'project_created' and created_at = now()) then
    return null;
  end if;
  if tg_op = 'INSERT' then
    insert into public.project_logs (project_id, actor_id, kind, summary, data)
    values (new.project_id, auth.uid(), 'column_created', new.name, to_jsonb(new));
  elsif tg_op = 'UPDATE' then
    if (new.name, new.kind) is distinct from (old.name, old.kind) then
      insert into public.project_logs (project_id, actor_id, kind, summary, data)
      values (new.project_id, auth.uid(), 'column_updated', new.name, jsonb_build_object('before', to_jsonb(old), 'after', to_jsonb(new)));
    end if;
  elsif exists (select 1 from public.projects where id = old.project_id) then
    insert into public.project_logs (project_id, actor_id, kind, summary, data)
    values (old.project_id, auth.uid(), 'column_deleted', old.name, to_jsonb(old));
  end if;
  return null;
end;
$$;
revoke execute on function public.task_columns_after_change() from anon, authenticated, public;

create trigger task_columns_after_change
  after insert or update or delete on public.task_columns
  for each row execute function public.task_columns_after_change();

-- When a column's kind changes, its tasks follow (e.g. "Review" turned into a done column).
create function public.task_columns_kind_cascade()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind is distinct from old.kind then
    update public.tasks set column_id = column_id, status = new.kind where column_id = new.id;
  end if;
  return null;
end;
$$;
revoke execute on function public.task_columns_kind_cascade() from anon, authenticated, public;

create trigger task_columns_kind_cascade
  after update on public.task_columns
  for each row execute function public.task_columns_kind_cascade();

-- ── Privileges + RLS: project members (and the lead/creator) shape the board ──
revoke all on public.task_columns from anon, authenticated;
grant select, insert, delete on public.task_columns to authenticated;
grant update (name, kind, position) on public.task_columns to authenticated;

alter table public.task_columns enable row level security;

create policy "team reads columns" on public.task_columns
  for select to authenticated using ((select public.is_team_member()));
create policy "members add columns" on public.task_columns
  for insert to authenticated with check (public.is_project_member(project_id) and created_by = (select auth.uid()));
create policy "members edit columns" on public.task_columns
  for update to authenticated using (public.is_project_member(project_id)) with check (public.is_project_member(project_id));
create policy "members delete columns" on public.task_columns
  for delete to authenticated using (public.is_project_member(project_id));

alter publication supabase_realtime add table public.task_columns;
