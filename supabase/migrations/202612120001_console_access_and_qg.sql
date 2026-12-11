-- Console du site : accès des co-gérants et QG de l'OWNER (décision OWNER du 2026-12-12).
-- console_access : identifiants Discord autorisés à ouvrir la console en plus de l'OWNER
-- (PND_OWNER_DISCORD_ID reste le seul OWNER ; un co-gérant n'accède ni au QG ni à AUTHORITY).
-- Retirer une ligne coupe la session du co-gérant à la requête suivante.
-- owner_tasks : liste de tâches personnelle de l'OWNER, affichée dans le QG.
create table if not exists public.console_access (
  discord_id text primary key check (discord_id ~ '^[0-9]{5,25}$'),
  label text not null default '' check (char_length(label) <= 40),
  added_at timestamptz not null default now(),
  last_login_at timestamptz
);

create table if not exists public.owner_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 200),
  done boolean not null default false,
  created_at timestamptz not null default now(),
  done_at timestamptz
);

alter table public.console_access enable row level security;
alter table public.owner_tasks enable row level security;
-- Server only: owner-gated console reads and writes go through service_role.
revoke all on public.console_access from anon, authenticated;
revoke all on public.owner_tasks from anon, authenticated;
grant select, insert, update, delete on public.console_access to service_role;
grant select, insert, update, delete on public.owner_tasks to service_role;
drop policy if exists "server only" on public.console_access;
create policy "server only" on public.console_access
  as restrictive for all to anon, authenticated using (false) with check (false);
drop policy if exists "server only" on public.owner_tasks;
create policy "server only" on public.owner_tasks
  as restrictive for all to anon, authenticated using (false) with check (false);
