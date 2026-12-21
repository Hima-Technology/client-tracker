-- Your own Pipeline columns. The six built-in stages become editable rows, and you can add more
-- ("Proposal sent", "Meeting booked", "Follow-up 2"…). Each column "counts as" one of the six
-- built-in kinds, so Insights, win rate, follow-ups and weekly goals keep working.
-- Run after 20261224000000_tab_stages.sql.

create table public.pipeline_stages (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) between 1 and 40),
  kind       public.client_status not null,
  color      text not null default '#94a3b8',
  position   integer not null default 0,
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

create index pipeline_stages_position_idx on public.pipeline_stages (position);
create unique index pipeline_stages_name_unique on public.pipeline_stages (lower(trim(name)));

insert into public.pipeline_stages (name, kind, color, position) values
  ('New',       'new',     '#94a3b8', 0),
  ('Audited',   'audited', '#0ea5e9', 1),
  ('Contacted', 'dm_sent', '#8b5cf6', 2),
  ('In talks',  'replied', '#f59e0b', 3),
  ('Won',       'closed',  '#10b981', 4),
  ('Lost',      'lost',    '#f43f5e', 5);

-- A column must be emptied (clients moved) before it can be deleted; the app does this.
alter table public.clients add column stage_id uuid references public.pipeline_stages (id);
create index clients_stage_idx on public.clients (stage_id);

-- Existing clients go into their built-in column, without touching "updated" times or the activity history.
alter table public.clients disable trigger clients_before_update;
alter table public.clients disable trigger clients_log_activity;
update public.clients c set stage_id = s.id from public.pipeline_stages s where s.kind = c.status and c.stage_id is null;
alter table public.clients enable trigger clients_before_update;
alter table public.clients enable trigger clients_log_activity;

-- Activity history records column names too ("Contacted → Meeting booked").
alter table public.activities add column from_stage text, add column to_stage text;

-- Keep column and status in step: a column sets the status from its kind;
-- a bare status change (e.g. an import) lands in the first column of that kind.
create function public.clients_sync_stage()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  st public.pipeline_stages;
begin
  if new.stage_id is not null and (tg_op = 'INSERT' or new.stage_id is distinct from old.stage_id) then
    select * into st from public.pipeline_stages where id = new.stage_id;
    if st.id is null then
      raise exception 'That pipeline column no longer exists' using errcode = '23503';
    end if;
    new.status := st.kind;
  elsif new.stage_id is null
     or (tg_op = 'UPDATE' and new.status is distinct from old.status
         and (select kind from public.pipeline_stages where id = new.stage_id) is distinct from new.status) then
    select id into new.stage_id from public.pipeline_stages where kind = new.status order by position limit 1;
  end if;
  return new;
end;
$$;
revoke execute on function public.clients_sync_stage() from anon, authenticated, public;

-- Name sorts before clients_before_update, so status_changed_at sees the final status.
create trigger clients_a_sync_stage
  before insert or update on public.clients
  for each row execute function public.clients_sync_stage();


-- Activity log: column moves, with names.
create or replace function public.clients_log_activity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.activities (client_id, actor_id, kind, to_status, to_stage, created_at)
    values (new.id, coalesce(auth.uid(), new.created_by), 'created', new.status,
      (select name from public.pipeline_stages where id = new.stage_id), new.created_at);
  elsif new.stage_id is distinct from old.stage_id
     or (new.status is distinct from old.status and new.stage_id is null) then
    insert into public.activities (client_id, actor_id, kind, from_status, to_status, from_stage, to_stage)
    values (new.id, coalesce(auth.uid(), new.updated_by), 'status', old.status, new.status,
      (select name from public.pipeline_stages where id = old.stage_id),
      (select name from public.pipeline_stages where id = new.stage_id));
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

-- When a column's kind changes, its clients follow (logged once as the column change, not per client).
create function public.pipeline_stages_kind_cascade()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind is distinct from old.kind then
    update public.clients set status = new.kind where stage_id = new.id;
  end if;
  return null;
end;
$$;
revoke execute on function public.pipeline_stages_kind_cascade() from anon, authenticated, public;

create trigger pipeline_stages_kind_cascade
  after update on public.pipeline_stages
  for each row execute function public.pipeline_stages_kind_cascade();

-- Goals: moving between two columns of the same kind (e.g. "Contacted" → "Follow-up 2") isn't a new contact.
create or replace function public.goal_stats(p_project uuid, p_from timestamptz, p_to timestamptz, p_tz text default 'UTC')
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
    and (a.kind = 'created' or (a.kind = 'status' and a.from_status is distinct from a.to_status))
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

-- ── Privileges + RLS: the pipeline is shared, so the whole team shapes it ──
revoke all on public.pipeline_stages from anon, authenticated;
grant select, insert, delete on public.pipeline_stages to authenticated;
grant update (name, kind, color, position) on public.pipeline_stages to authenticated;

alter table public.pipeline_stages enable row level security;

create policy "team reads pipeline stages" on public.pipeline_stages
  for select to authenticated using ((select public.is_team_member()));
create policy "team adds pipeline stages" on public.pipeline_stages
  for insert to authenticated with check ((select public.is_team_member()) and created_by = (select auth.uid()));
create policy "team edits pipeline stages" on public.pipeline_stages
  for update to authenticated using ((select public.is_team_member())) with check ((select public.is_team_member()));
create policy "team deletes pipeline stages" on public.pipeline_stages
  for delete to authenticated using ((select public.is_team_member()));

alter publication supabase_realtime add table public.pipeline_stages;
