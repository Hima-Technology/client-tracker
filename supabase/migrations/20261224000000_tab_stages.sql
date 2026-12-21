-- Board columns for a tab's projects ("Idea", "In progress", "Testing", "Launched"…), chosen by the team.
-- Run after 20261223000000_unique_tab_names.sql.

create table public.tab_stages (
  id         uuid primary key default gen_random_uuid(),
  tab_id     uuid not null references public.tabs (id) on delete cascade,
  name       text not null check (length(trim(name)) between 1 and 40),
  color      text not null default '#94a3b8',
  position   integer not null default 0,
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

create index tab_stages_tab_idx on public.tab_stages (tab_id, position);

-- Deleting a column leaves its projects in "No column" rather than deleting them.
alter table public.projects add column stage_id uuid references public.tab_stages (id) on delete set null;
create index projects_stage_idx on public.projects (stage_id);

-- Starter columns for every tab, existing and new.
create function public.seed_tab_stages(t uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.tab_stages (tab_id, name, color, position, created_by)
  values (t, 'Idea', '#94a3b8', 0, auth.uid()),
         (t, 'In progress', '#0ea5e9', 1, auth.uid()),
         (t, 'Testing', '#f59e0b', 2, auth.uid()),
         (t, 'Launched', '#10b981', 3, auth.uid());
$$;
revoke execute on function public.seed_tab_stages(uuid) from anon, authenticated, public;

select public.seed_tab_stages(id) from public.tabs t
where not exists (select 1 from public.tab_stages s where s.tab_id = t.id);

-- Put existing projects in a sensible column from their status.
update public.projects p set stage_id = s.id
from public.tab_stages s
where p.stage_id is null and s.tab_id = p.tab_id
  and s.name = case p.status when 'planning' then 'Idea' when 'completed' then 'Launched' else 'In progress' end;

create function public.tabs_seed_stages()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.seed_tab_stages(new.id);
  return null;
end;
$$;
revoke execute on function public.tabs_seed_stages() from anon, authenticated, public;

create trigger tabs_seed_stages
  after insert on public.tabs
  for each row execute function public.tabs_seed_stages();

-- A project's column must belong to its tab; moving a project to another tab clears it.
create function public.projects_check_stage()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.stage_id is not null
     and not exists (select 1 from public.tab_stages where id = new.stage_id and tab_id = new.tab_id) then
    new.stage_id := null;
  end if;
  return new;
end;
$$;
revoke execute on function public.projects_check_stage() from anon, authenticated, public;

create trigger projects_check_stage
  before insert or update on public.projects
  for each row execute function public.projects_check_stage();

-- Anyone on the team can drag a project card between columns (other edits stay with the lead/creator).
create function public.move_project_stage(p_project uuid, p_stage uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_team_member() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_stage is not null and not exists (
    select 1 from public.tab_stages s join public.projects p on p.tab_id = s.tab_id
    where s.id = p_stage and p.id = p_project) then
    raise exception 'That column belongs to another tab' using errcode = '23514';
  end if;
  update public.projects set stage_id = p_stage where id = p_project;
end;
$$;
revoke execute on function public.move_project_stage(uuid, uuid) from anon, public;
grant execute on function public.move_project_stage(uuid, uuid) to authenticated;

-- Log column moves in the project log.
create or replace function public.projects_after_change()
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

  if (new.name, new.description, new.status, new.color, new.lead_id, new.start_on, new.due_on, new.tab_id, new.stage_id)
     is distinct from
     (old.name, old.description, old.status, old.color, old.lead_id, old.start_on, old.due_on, old.tab_id, old.stage_id) then
    insert into public.project_logs (project_id, actor_id, kind, summary, data)
    values (new.id, auth.uid(), 'project_updated',
      case
        when new.stage_id is distinct from old.stage_id then
          'moved ' || coalesce((select name from public.tab_stages where id = old.stage_id), 'No column')
          || ' → ' || coalesce((select name from public.tab_stages where id = new.stage_id), 'No column')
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

-- Empty a column before it is deleted, so the log still names it ("Testing → No column").
create function public.tab_stages_before_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.projects set stage_id = null where stage_id = old.id;
  return old;
end;
$$;
revoke execute on function public.tab_stages_before_delete() from anon, authenticated, public;

create trigger tab_stages_before_delete
  before delete on public.tab_stages
  for each row execute function public.tab_stages_before_delete();

-- ── Privileges + RLS: tabs are team-wide, so is their board ──
revoke all on public.tab_stages from anon, authenticated;
grant select, insert, delete on public.tab_stages to authenticated;
grant update (name, color, position) on public.tab_stages to authenticated;

alter table public.tab_stages enable row level security;

create policy "team reads stages" on public.tab_stages
  for select to authenticated using ((select public.is_team_member()));
create policy "team adds stages" on public.tab_stages
  for insert to authenticated with check ((select public.is_team_member()) and created_by = (select auth.uid()));
create policy "team edits stages" on public.tab_stages
  for update to authenticated using ((select public.is_team_member())) with check ((select public.is_team_member()));
create policy "team deletes stages" on public.tab_stages
  for delete to authenticated using ((select public.is_team_member()));

alter publication supabase_realtime add table public.tab_stages;
