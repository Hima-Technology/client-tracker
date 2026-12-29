-- Reminders for the weekly team goals (e.g. "10 potential clients contacted each").
-- Everyone below target is reminded on Monday, Wednesday and Friday morning (Zanzibar time),
-- a super admin can remind everyone right away, and people are congratulated when they hit it.
-- Run after 20261229000000_team_goals.sql.

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'task_assigned', 'task_unassigned', 'task_done', 'task_deleted', 'project_member', 'project_lead',
  'goal_reminder', 'goal_met'));
alter table public.notifications add column goal_id uuid;

-- One person's count this week for one team goal.
create function public.goal_count_this_week(p_goal public.project_goals, p_user uuid, p_tz text)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(s.n), 0)::integer
  from public.goal_stats(null,
    date_trunc('week', now() at time zone p_tz) at time zone p_tz,
    (date_trunc('week', now() at time zone p_tz) + interval '7 days') at time zone p_tz,
    p_tz) s
  where s.metric = p_goal.metric and s.user_id = p_user;
$$;
revoke execute on function public.goal_count_this_week(public.project_goals, uuid, text) from anon, authenticated, public;

-- Remind every active person who is below a per-person team goal. At most one reminder per goal
-- per person per day, so running it twice (schedule + button) doesn't spam anyone.
create function public.send_goal_reminders(p_tz text default 'Africa/Dar_es_Salaam')
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  g public.project_goals;
  p public.profiles;
  n integer;
  sent integer := 0;
  local_now timestamp := now() at time zone p_tz;
  days_left integer := 7 - extract(isodow from local_now)::integer;
  today_start timestamptz := date_trunc('day', local_now) at time zone p_tz;
  unit text;
begin
  for g in select * from public.project_goals where project_id is null and scope = 'person' loop
    unit := case g.metric
      when 'clients_added' then 'clients added'
      when 'clients_contacted' then 'potential clients contacted'
      when 'clients_in_talks' then 'clients in talks'
      when 'clients_won' then 'customers won'
      else 'tasks done' end;
    for p in select * from public.profiles where is_active loop
      n := public.goal_count_this_week(g, p.id, p_tz);
      continue when n >= g.target;
      continue when exists (select 1 from public.notifications
        where user_id = p.id and goal_id = g.id and kind = 'goal_reminder' and created_at >= today_start);
      insert into public.notifications (user_id, actor_id, kind, goal_id, title, body)
      values (p.id, null, 'goal_reminder', g.id,
        case when n = 0 and extract(isodow from local_now) = 1
          then format('New week: reach %s %s', g.target, unit)
          else format('%s/%s %s this week', n, g.target, unit) end,
        format('%s more to reach your weekly goal · %s', g.target - n,
          case days_left when 0 then 'today is the last day'
                         when 1 then '1 day left after today'
                         else days_left || ' days left after today' end));
      sent := sent + 1;
    end loop;
  end loop;
  return sent;
end;
$$;
revoke execute on function public.send_goal_reminders(text) from anon, authenticated, public;

-- The "Remind everyone now" button: super admins only.
create function public.remind_team_now()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only a super admin can send reminders' using errcode = '42501';
  end if;
  return public.send_goal_reminders();
end;
$$;
revoke execute on function public.remind_team_now() from anon, public;
grant execute on function public.remind_team_now() to authenticated;

-- Congratulate someone the moment a pipeline move takes them to their weekly target (once per week).
create function public.activities_check_goal_met()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  g public.project_goals;
  tz constant text := 'Africa/Dar_es_Salaam';
  week_start timestamptz := date_trunc('week', now() at time zone tz) at time zone tz;
begin
  if new.actor_id is null then return null; end if;
  for g in select * from public.project_goals
           where project_id is null and scope = 'person' and metric <> 'tasks_done' loop
    continue when exists (select 1 from public.notifications
      where user_id = new.actor_id and goal_id = g.id and kind = 'goal_met' and created_at >= week_start);
    if public.goal_count_this_week(g, new.actor_id, tz) >= g.target then
      insert into public.notifications (user_id, actor_id, kind, goal_id, title, body)
      values (new.actor_id, null, 'goal_met', g.id, 'Weekly goal reached 🎉',
              format('You hit "%s" this week.', g.title));
    end if;
  end loop;
  return null;
end;
$$;
revoke execute on function public.activities_check_goal_met() from anon, authenticated, public;

create trigger activities_check_goal_met
  after insert on public.activities
  for each row when (new.kind in ('created', 'status'))
  execute function public.activities_check_goal_met();

-- ── Schedule: Mon 08:00, Wed 12:00, Fri 10:00 in Zanzibar (UTC+3) ──
-- Uses Supabase's pg_cron. If it isn't available, reminders still work from the button.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('goal-reminders-mon', '0 5 * * 1', 'select public.send_goal_reminders()');
    perform cron.schedule('goal-reminders-wed', '0 9 * * 3', 'select public.send_goal_reminders()');
    perform cron.schedule('goal-reminders-fri', '0 7 * * 5', 'select public.send_goal_reminders()');
  else
    raise notice 'pg_cron is not available: enable it under Database → Extensions, then run just this last block again.';
  end if;
end;
$$;

-- ── Super admin: remove someone from the team (e.g. a duplicate account) or let them back in ──
-- Removing turns off their access but keeps their history, so clients and logs still show who did what.
create function public.set_member_active(p_user uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only a super admin can remove people' using errcode = '42501';
  end if;
  if not p_active and p_user = auth.uid() then
    raise exception 'You cannot remove yourself' using errcode = '23514';
  end if;
  update public.profiles set is_active = p_active,
    role = case when p_active then role else 'member' end
  where id = p_user;
end;
$$;
revoke execute on function public.set_member_active(uuid, boolean) from anon, public;
grant execute on function public.set_member_active(uuid, boolean) to authenticated;
