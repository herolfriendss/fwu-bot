-- Même règle explicite que 202611270004 / 202611280002 pour la table des quotas IA : réservée au
-- serveur (fonction SECURITY DEFINER appelée avec service_role), tout accès refusé à anon et authenticated.
-- Ne change rien au fonctionnement (aucun droit n'est accordé à ces rôles), rend l'intention lisible.
drop policy if exists "server only" on public.bot_ai_request_slots;
create policy "server only" on public.bot_ai_request_slots as restrictive for all to anon, authenticated using (false) with check (false);
