-- FWU: latest administration snapshot per guild (moderation, BLR, roles, voice, security, embeds),
-- sent every 15 minutes by the bot process serving the fwu domain (POST /api/public/admin-snapshot)
-- and shown read-only in /console/. Display mirror only: the VPS databases stay the source of truth.
-- No Discord identifiers except guild_id, no sanction reasons, no embed text.
create table if not exists public.bot_admin_snapshots (
  guild_id text primary key,
  snapshot jsonb not null,
  captured_at timestamptz not null,
  updated_at timestamptz not null default now()
);

alter table public.bot_admin_snapshots enable row level security;
-- Server only: owner-gated console reads and BOT_SYNC_SECRET writes go through service_role.
revoke all on public.bot_admin_snapshots from anon, authenticated;
grant select, insert, update, delete on public.bot_admin_snapshots to service_role;
drop policy if exists "server only" on public.bot_admin_snapshots;
create policy "server only" on public.bot_admin_snapshots
  as restrictive for all to anon, authenticated using (false) with check (false);
