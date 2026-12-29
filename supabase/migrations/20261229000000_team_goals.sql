-- Super admin role, and company-wide goals that repeat every week
-- (e.g. "30 potential clients contacted per week as a team, 10 each").
-- Run after 20261226000000_client_tasks.sql.

-- ── Roles ────────────────────────────────────────────
alter table public.profiles add column role text not null default 'member' check (role in ('admin', 'member'));

-- The first person on the team becomes super admin; they can hand the role on from the app.
update public.profiles set role = 'admin'
where id = (select id from public.profiles where is_active order by created_at, id limit 1)
  and not exists (select 1 from public.profiles where role = 'admin');

create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and is_active and role = 'admin');
$$;
revoke execute on function public.is_admin() from anon, public;
grant execute on function public.is_admin() to authenticated;

-- Only an admin changes roles, and the team can never be left without one.
create function public.set_member_role(p_user uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only a super admin can change roles' using errcode = '42501';
  end if;
  if p_role not in ('admin', 'member') then
    raise exception 'Unknown role' using errcode = '22023';
  end if;
  if p_role = 'member' and not exists (
    select 1 from public.profiles where role = 'admin' and is_active and id <> p_user) then
    raise exception 'The team needs at least one super admin' using errcode = '23514';
  end if;
  update public.profiles set role = p_role where id = p_user;
end;
$$;
revoke execute on function public.set_member_role(uuid, text) from anon, public;
grant execute on function public.set_member_role(uuid, text) to authenticated;

-- A super admin can manage every project (edit, members, assigning any task).
create or replace function public.can_manage_project(p uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (public.is_admin() or exists (
    select 1 from public.projects
    where id = p and (created_by = auth.uid() or lead_id = auth.uid())
  )) and public.is_team_member();
$$;

-- ── Team goals: project_goals with no project, counted across the whole pipeline ──
alter table public.project_goals alter column project_id drop not null;
alter table public.project_goals add constraint project_goals_team_counts_all
  check (project_id is not null or counts = 'all');

create policy "admins manage all goals" on public.project_goals
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- The project log only covers project goals; team goals have no project to log into.
create or replace function public.project_goals_after_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.project_id is null then return null; end if;
    insert into public.project_logs (project_id, actor_id, kind, summary, data)
    values (new.project_id, auth.uid(), 'goal_created', new.title, to_jsonb(new));
  elsif tg_op = 'UPDATE' then
    if new.project_id is null then return null; end if;
    insert into public.project_logs (project_id, actor_id, kind, summary, data)
    values (new.project_id, auth.uid(), 'goal_updated', new.title, jsonb_build_object('before', to_jsonb(old), 'after', to_jsonb(new)));
  elsif old.project_id is not null and exists (select 1 from public.projects where id = old.project_id) then
    insert into public.project_logs (project_id, actor_id, kind, summary, data)
    values (old.project_id, auth.uid(), 'goal_deleted', old.title, to_jsonb(old));
  end if;
  return null;
end;
$$;

-- Starter team goals from the 2027 plan: 30 client messages a week across three people.
insert into public.project_goals (project_id, title, metric, scope, counts, target, created_by)
select null, g.title, 'clients_contacted', g.scope, 'all', g.target,
       (select id from public.profiles where role = 'admin' order by created_at limit 1)
from (values ('Team: 30 potential clients contacted every week', 'team', 30),
             ('10 potential clients contacted each, every week', 'person', 10)) as g (title, scope, target)
where not exists (select 1 from public.project_goals where project_id is null);
