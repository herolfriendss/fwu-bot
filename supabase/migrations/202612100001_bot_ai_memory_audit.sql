-- Décision 146 : journal des effacements de mémoire IA reçus par bot-sync, y compris quand
-- FWU PRIME ou GUARD relaient SUCK ME. Ajout seul, réservé au serveur ; aucun contenu de
-- conversation, seulement les identifiants Discord, le profil émetteur, le mode et le résultat.
-- Non appliquée : à appliquer avec l'accord de l'OWNER. Tant qu'elle ne l'est pas, un
-- effacement en relais est refusé (journal obligatoire) ; le mode normal continue sans journal.
create table if not exists public.bot_ai_memory_audit (
  id bigint generated always as identity primary key,
  guild_id text not null,
  user_id text not null,
  actor_id text not null,
  profile text not null,
  mode text not null check (mode in ('normal', 'relay')),
  proof_kind text check (proof_kind in ('interaction', 'message')),
  outcome text not null check (outcome in ('requested', 'deleted', 'failed', 'refused')),
  reason text,
  created_at timestamptz not null default now()
);
create index if not exists bot_ai_memory_audit_guild_created_idx
  on public.bot_ai_memory_audit (guild_id, created_at desc);
alter table public.bot_ai_memory_audit enable row level security;
drop policy if exists "server only" on public.bot_ai_memory_audit;
create policy "server only" on public.bot_ai_memory_audit as restrictive for all to anon, authenticated using (false) with check (false);
revoke all on public.bot_ai_memory_audit from anon, authenticated, service_role;
grant insert on public.bot_ai_memory_audit to service_role;
grant usage, select on sequence public.bot_ai_memory_audit_id_seq to service_role;
