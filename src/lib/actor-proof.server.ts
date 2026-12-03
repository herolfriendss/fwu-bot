// Preuve d'acteur indépendante pour les mutations sensibles reçues via bot-sync.
//
// BOT_SYNC_SECRET authentifie un processus bot, pas la personne qu'il déclare.
// Pour une action OWNER, le serveur ne croit donc jamais `actorId` seul : il
// relit lui-même, auprès de Discord, une trace que seul l'acteur a pu produire.
//
// - interaction : réponse d'origine de l'interaction (le bot doit avoir répondu
//   ou différé sa réponse avant l'appel). Discord y indique l'auteur réel dans
//   `interaction_metadata.user.id`. L'application est épinglée sur celle du
//   profil, sinon une application tierce invoquée par l'OWNER servirait de preuve.
// - message : commande préfixée relue avec le jeton du site (auteur, serveur, fraîcheur).
//
// Chaque preuve est à usage unique et limitée dans le temps. Absence, échec réseau
// ou incohérence : refus.

import { profileCanAccessApplication } from "@/lib/bot-sync-auth.server";
import type { BotProfileId } from "@/lib/bot-profiles";

export type ActorProof =
  | { kind: "interaction"; applicationId: string; interactionId: string; token: string }
  | { kind: "message"; channelId: string; messageId: string };

const SNOWFLAKE = /^\d{5,25}$/;
const DISCORD_EPOCH = 1_420_070_400_000n;
export const INTERACTION_PROOF_MAX_AGE_MS = 14 * 60_000;
export const MESSAGE_PROOF_MAX_AGE_MS = 5 * 60_000;

export function snowflakeTime(id: string): number {
  return Number((BigInt(id) >> 22n) + DISCORD_EPOCH);
}

/** Validation de forme seulement (pur). */
export function parseActorProof(input: unknown): ActorProof | null {
  if (!input || typeof input !== "object") return null;
  const value = input as Record<string, unknown>;
  if (value["kind"] === "interaction") {
    const { applicationId, interactionId, token } = value;
    if (typeof applicationId !== "string" || !SNOWFLAKE.test(applicationId)) return null;
    if (typeof interactionId !== "string" || !SNOWFLAKE.test(interactionId)) return null;
    if (typeof token !== "string" || !/^[A-Za-z0-9._-]{20,500}$/.test(token)) return null;
    return { kind: "interaction", applicationId, interactionId, token };
  }
  if (value["kind"] === "message") {
    const { channelId, messageId } = value;
    if (typeof channelId !== "string" || !SNOWFLAKE.test(channelId)) return null;
    if (typeof messageId !== "string" || !SNOWFLAKE.test(messageId)) return null;
    return { kind: "message", channelId, messageId };
  }
  return null;
}

const consumed = new Map<string, number>();

function consume(key: string, expiresAt: number, now: number): boolean {
  for (const [k, expiry] of consumed) if (expiry <= now) consumed.delete(k);
  if (consumed.has(key)) return false;
  consumed.set(key, expiresAt);
  while (consumed.size > 5_000) {
    const oldest = consumed.keys().next().value;
    if (oldest === undefined) break;
    consumed.delete(oldest);
  }
  return true;
}

/** Réservé aux tests. */
export function resetConsumedActorProofs() {
  consumed.clear();
}

export type ActorProofDeps = {
  fetchImpl?: typeof fetch;
  now?: () => number;
  env?: Record<string, string | undefined>;
  /** Lecture Discord authentifiée par le jeton du site (bot). */
  discordBot?: <T>(path: string) => Promise<T>;
};

type OriginalResponse = { application_id?: string; interaction_metadata?: { id?: string; user?: { id?: string } } };
type ChannelMessage = { author?: { id?: string; bot?: boolean }; timestamp?: string; webhook_id?: string };

export async function verifyActorProof(
  { profile, proof, actorId, guildId }: { profile: BotProfileId; proof: unknown; actorId: string; guildId: string },
  deps: ActorProofDeps = {},
): Promise<boolean> {
  const parsed = parseActorProof(proof);
  if (!parsed || !SNOWFLAKE.test(actorId) || !SNOWFLAKE.test(guildId)) return false;
  const now = (deps.now ?? Date.now)();
  try {
    if (parsed.kind === "interaction") {
      if (!profileCanAccessApplication(profile, parsed.applicationId, deps.env ?? process.env)) return false;
      const issuedAt = snowflakeTime(parsed.interactionId);
      if (issuedAt > now + 60_000 || now - issuedAt > INTERACTION_PROOF_MAX_AGE_MS) return false;
      const response = await (deps.fetchImpl ?? fetch)(
        `https://discord.com/api/v10/webhooks/${parsed.applicationId}/${encodeURIComponent(parsed.token)}/messages/@original`,
        { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8_000) },
      );
      if (!response.ok) return false;
      const original = await response.json() as OriginalResponse;
      if (original.interaction_metadata?.id !== parsed.interactionId) return false;
      if (original.interaction_metadata?.user?.id !== actorId) return false;
      if (original.application_id && original.application_id !== parsed.applicationId) return false;
      return consume(`i:${parsed.interactionId}`, issuedAt + INTERACTION_PROOF_MAX_AGE_MS, now);
    }
    const read = deps.discordBot ?? (async <T,>(path: string) => {
      const { discord } = await import("@/lib/discord.server");
      return discord<T>(path);
    });
    const sentAt = snowflakeTime(parsed.messageId);
    if (sentAt > now + 60_000 || now - sentAt > MESSAGE_PROOF_MAX_AGE_MS) return false;
    const [channel, message] = await Promise.all([
      read<{ guild_id?: string }>(`channels/${parsed.channelId}`),
      read<ChannelMessage>(`channels/${parsed.channelId}/messages/${parsed.messageId}`),
    ]);
    if (channel?.guild_id !== guildId) return false;
    if (!message?.author || message.author.bot || message.webhook_id) return false;
    if (message.author.id !== actorId) return false;
    return consume(`m:${parsed.messageId}`, sentAt + MESSAGE_PROOF_MAX_AGE_MS, now);
  } catch {
    return false;
  }
}
