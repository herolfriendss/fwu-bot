// Relais conditionnel des actions IA de SUCK ME (décision 146, question 9 de l'OWNER).
//
// Quatre actions bot-sync sont réservées à SUCK ME. Quand SUCK ME n'est pas en service
// (bot hors ligne ou mode monobot : aucun SUCK ME vivant), FWU PRIME peut les envoyer ;
// quand ni SUCK ME ni FWU PRIME ne sont en service, GUARD, bot de secours désigné de
// SUCK ME, peut les envoyer. Rien d'autre ne change :
//   - l'identité du bot vient du secret de son profil (authenticateBotProfile), jamais du corps ;
//   - l'état de la flotte vient des rapports authentifiés que le site a lui-même horodatés
//     (bot_runtime_status.last_seen), jamais d'une déclaration du bot (aucun drapeau « relais »
//     ou « monobot » n'est lu dans la requête) ;
//   - dès que SUCK ME a de nouveau un rapport vivant, le relais est refusé : retour automatique ;
//   - un état illisible refuse le relais (jamais d'autorisation par défaut) ;
//   - aucun autre bot et aucune autre action ne sont concernés.
import type { BotProfileId } from "./bot-profiles";
import { canProfileInvokeBotSyncAction } from "./bot-sync-authorization";
import { connectionState, type RuntimeStatus } from "./bot-status";

/** Les quatre actions IA réservées à SUCK ME que le relais peut porter. */
export const SUCKME_RELAY_ACTIONS: ReadonlySet<string> = new Set([
  "ai-translate",
  "ai-help-answer",
  "ai-action-plan",
  "ai-memory-clear",
]);

/** Secours des domaines de sécurité, identique à BACKUP_FOR de bot/bot-runtime.js (test de contrat). */
export const SECURITY_BACKUP_FOR: Readonly<Partial<Record<BotProfileId, BotProfileId>>> = Object.freeze({
  guard: "suckme",
  suckme: "guard",
});

/** En service = dernier rapport authentifié de moins de 70 s et connecté à Discord ; null = état illisible. */
export type FleetPresence = { suckme: boolean; fwu: boolean } | null;

export function fleetPresenceFrom(
  statuses: Partial<Record<BotProfileId, RuntimeStatus | null>>,
  now = Date.now(),
): { suckme: boolean; fwu: boolean } {
  return {
    suckme: connectionState(statuses.suckme ?? null, now) === "online",
    fwu: connectionState(statuses.fwu ?? null, now) === "online",
  };
}

export type RelayDecision =
  | { allowed: true; mode: "relay"; reason: "suckme_offline" | "suckme_and_fwu_offline" }
  | { allowed: false; reason: "not_relay_action" | "profile_not_relay" | "suckme_online" | "fwu_online" | "fleet_state_unavailable" };

/** Profils qui peuvent relayer, avant toute lecture de l'état (évite une lecture inutile). */
export function isRelayCandidate(profile: unknown, action: unknown): boolean {
  return typeof action === "string" && SUCKME_RELAY_ACTIONS.has(action)
    && (profile === "fwu" || profile === SECURITY_BACKUP_FOR.suckme);
}

/**
 * Décision de relais pour un profil authentifié. Appelée seulement quand la matrice
 * statique (canProfileInvokeBotSyncAction) a refusé : SUCK ME lui-même n'en a pas besoin.
 */
export function relayAuthorization(profile: BotProfileId, action: string, presence: FleetPresence): RelayDecision {
  if (!SUCKME_RELAY_ACTIONS.has(action)) return { allowed: false, reason: "not_relay_action" };
  if (!isRelayCandidate(profile, action)) return { allowed: false, reason: "profile_not_relay" };
  if (!presence) return { allowed: false, reason: "fleet_state_unavailable" };
  if (presence.suckme) return { allowed: false, reason: "suckme_online" };
  if (profile === "fwu") return { allowed: true, mode: "relay", reason: "suckme_offline" };
  // Secours de second rang : seulement si FWU PRIME ne couvre pas SUCK ME.
  if (presence.fwu) return { allowed: false, reason: "fwu_online" };
  return { allowed: true, mode: "relay", reason: "suckme_and_fwu_offline" };
}

export type BotSyncAccess =
  | { ok: true; relay: null }
  | { ok: true; relay: Extract<RelayDecision, { allowed: true }> }
  | { ok: false; status: 403 | 503; error: "profile_forbidden" | "guild_forbidden_for_profile" | "fleet_state_unavailable"; reason?: RelayDecision["reason"] };

/**
 * Autorisation d'une action bot-sync pour un profil déjà authentifié et un serveur déjà
 * contrôlé pour ce profil. La matrice statique décide d'abord ; le relais n'est examiné
 * que pour les quatre actions de SUCK ME et pour FWU PRIME ou GUARD. En relais, le serveur
 * doit aussi appartenir au périmètre de SUCK ME : le relais n'étend jamais ce périmètre.
 */
export async function authorizeBotSyncAction({
  profile,
  action,
  guildId,
  readPresence,
  canAccessGuild,
  now = Date.now(),
}: {
  profile: BotProfileId;
  action: string;
  guildId: string;
  readPresence: (now: number) => Promise<FleetPresence>;
  canAccessGuild: (profile: BotProfileId, guildId: string) => boolean;
  now?: number;
}): Promise<BotSyncAccess> {
  if (canProfileInvokeBotSyncAction(profile, action)) return { ok: true, relay: null };
  if (!isRelayCandidate(profile, action)) return { ok: false, status: 403, error: "profile_forbidden" };
  const presence: FleetPresence = await readPresence(now).catch(() => null);
  const decision = relayAuthorization(profile, action, presence);
  if (!decision.allowed) {
    return decision.reason === "fleet_state_unavailable"
      ? { ok: false, status: 503, error: "fleet_state_unavailable", reason: decision.reason }
      : { ok: false, status: 403, error: "profile_forbidden", reason: decision.reason };
  }
  if (!canAccessGuild("suckme", guildId)) return { ok: false, status: 403, error: "guild_forbidden_for_profile", reason: decision.reason };
  return { ok: true, relay: decision };
}
