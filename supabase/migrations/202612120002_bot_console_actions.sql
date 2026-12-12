-- Ordres de la console du site vers les bots (décision 184).
-- Le site dépose un ordre d'une liste fermée (OWNER ou co-gérant connecté) ; le bot du profil visé le lit
-- par POST /api/public/console-actions (porteur du profil) et l'exécute au nom de l'auteur, avec les mêmes
-- contrôles de droits que sur Discord, puis renvoie le résultat. Aucun contenu de message ni secret ici.
create table if not exists public.bot_console_actions (
  id uuid primary key default gen_random_uuid(),
  profile text not null check (profile ~ '^[a-z]{2,20}$'),
  guild_id text not null check (guild_id ~ '^[0-9]{5,25}$'),
  action text not null check (action ~ '^[a-z]+(\.[a-z-]+)+$' and char_length(action) <= 60),
  params jsonb not null default '{}'::jsonb check (pg_column_size(params) <= 2000),
  requested_by text not null check (requested_by ~ '^[0-9]{5,25}$'),
  requested_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending', 'delivered', 'done', 'refused', 'failed', 'expired')),
  delivered_at timestamptz,
  done_at timestamptz,
  result text check (char_length(result) <= 300)
);
create index if not exists bot_console_actions_pending on public.bot_console_actions (profile, status, requested_at);
create index if not exists bot_console_actions_recent on public.bot_console_actions (requested_at desc);

alter table public.bot_console_actions enable row level security;
-- Server only: console writes after the session check, bot reads after the per-profile bearer check.
revoke all on public.bot_console_actions from anon, authenticated;
grant select, insert, update, delete on public.bot_console_actions to service_role;
drop policy if exists "server only" on public.bot_console_actions;
create policy "server only" on public.bot_console_actions
  as restrictive for all to anon, authenticated using (false) with check (false);
