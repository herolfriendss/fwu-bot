-- Atomic rolling-window AI quotas shared by all FWU web instances.
-- Only the server-side service_role may execute the SECURITY DEFINER function.
create table if not exists public.bot_ai_request_slots (
  id bigint generated always as identity primary key,
  task text not null check (task in ('help', 'help-guild', 'action', 'reply', 'rules', 'summary', 'translate')),
  guild_id text not null check (guild_id ~ '^\d{5,25}$'),
  user_id text not null check (user_id ~ '^\d{5,25}$'),
  requested_at timestamptz not null default now()
);

create index if not exists bot_ai_request_slots_window_idx
  on public.bot_ai_request_slots (task, guild_id, user_id, requested_at desc);

alter table public.bot_ai_request_slots enable row level security;
revoke all on public.bot_ai_request_slots from public, anon, authenticated, service_role;
revoke all on sequence public.bot_ai_request_slots_id_seq from public, anon, authenticated, service_role;

create or replace function public.consume_bot_ai_request_slot(
  p_task text,
  p_guild_id text,
  p_user_id text,
  p_limit integer
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count integer;
  v_max_limit integer;
  v_now timestamptz := clock_timestamp();
begin
  if p_task is null or p_task not in ('help', 'help-guild', 'action', 'reply', 'rules', 'summary', 'translate')
    or p_guild_id is null or p_guild_id !~ '^\d{5,25}$'
    or p_user_id is null or p_user_id !~ '^\d{5,25}$' then
    return false;
  end if;

  -- The database is the upper bound: application code may tighten a quota, never loosen it.
  v_max_limit := case p_task
    when 'help' then 3
    when 'help-guild' then 20
    when 'action' then 3
    when 'reply' then 8
    when 'rules' then 2
    when 'summary' then 3
    when 'translate' then 6
    else 0
  end;
  if p_limit is null or p_limit < 1 or p_limit > v_max_limit then
    return false;
  end if;

  -- Serialize requests for the same task/guild/user, including across app instances.
  perform pg_advisory_xact_lock(hashtextextended(p_task || ':' || p_guild_id || ':' || p_user_id, 0));

  delete from public.bot_ai_request_slots
    where task = p_task and guild_id = p_guild_id and user_id = p_user_id
      and requested_at <= v_now - interval '60 seconds';

  select count(*) into v_count
    from public.bot_ai_request_slots
    where task = p_task and guild_id = p_guild_id and user_id = p_user_id
      and requested_at > v_now - interval '60 seconds';

  if v_count >= p_limit then
    return false;
  end if;

  insert into public.bot_ai_request_slots(task, guild_id, user_id, requested_at)
    values (p_task, p_guild_id, p_user_id, v_now);

  -- Bounded opportunistic cleanup prevents stale keys accumulating forever.
  delete from public.bot_ai_request_slots
    where id in (
      select id from public.bot_ai_request_slots
      where requested_at <= v_now - interval '10 minutes'
      order by requested_at
      limit 500
    );

  return true;
end;
$$;

revoke all on function public.consume_bot_ai_request_slot(text, text, text, integer) from public, anon, authenticated;
grant execute on function public.consume_bot_ai_request_slot(text, text, text, integer) to service_role;
