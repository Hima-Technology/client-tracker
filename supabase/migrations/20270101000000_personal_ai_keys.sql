-- Everyone uses their own Claude: each person stores their own Anthropic API key.
-- The key is encrypted in Supabase Vault. The browser can only see a hint (last 4 characters);
-- only the ai-assist Edge Function (service role) can read the key, to call Claude for that person.
-- Run after 20261231000000_ai_assist.sql.

create extension if not exists supabase_vault;

create table public.ai_keys (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  secret_id  uuid not null,
  hint       text not null,
  updated_at timestamptz not null default now()
);

revoke all on public.ai_keys from anon, authenticated;
grant select (user_id, hint, updated_at) on public.ai_keys to authenticated;
alter table public.ai_keys enable row level security;
create policy "people see their own key hint" on public.ai_keys
  for select to authenticated using (user_id = (select auth.uid()));

-- Save or replace your own key. The ai-assist function checks it with Anthropic before calling this.
create function public.set_my_ai_key(p_key text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  k text := trim(p_key);
  existing uuid;
  v_hint text;
begin
  if not public.is_team_member() then
    raise exception 'Only team members can add a key' using errcode = '42501';
  end if;
  if k !~ '^sk-ant-[A-Za-z0-9_-]{20,}$' then
    raise exception 'That does not look like an Anthropic API key (it starts with sk-ant-)' using errcode = '22023';
  end if;
  v_hint := 'sk-ant-…' || right(k, 4);
  select secret_id into existing from public.ai_keys where user_id = auth.uid();
  if existing is not null then
    perform vault.update_secret(existing, k);
    update public.ai_keys set hint = v_hint, updated_at = now() where user_id = auth.uid();
  else
    insert into public.ai_keys (user_id, secret_id, hint)
    values (auth.uid(), vault.create_secret(k, 'anthropic_key_' || auth.uid(), 'Anthropic API key for one CRM user'), v_hint);
  end if;
  return v_hint;
end;
$$;
revoke execute on function public.set_my_ai_key(text) from anon, public;
grant execute on function public.set_my_ai_key(text) to authenticated;

-- Remove your own key.
create function public.remove_my_ai_key()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s uuid;
begin
  delete from public.ai_keys where user_id = auth.uid() returning secret_id into s;
  if s is not null then
    delete from vault.secrets where id = s;
  end if;
end;
$$;
revoke execute on function public.remove_my_ai_key() from anon, public;
grant execute on function public.remove_my_ai_key() to authenticated;

-- For the Edge Function only (service role): the decrypted key of one person.
create function public.get_ai_key(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select d.decrypted_secret
  from public.ai_keys k
  join vault.decrypted_secrets d on d.id = k.secret_id
  join public.profiles p on p.id = k.user_id and p.is_active
  where k.user_id = p_user;
$$;
revoke execute on function public.get_ai_key(uuid) from anon, authenticated, public;
grant execute on function public.get_ai_key(uuid) to service_role;
