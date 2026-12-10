// Effacement de la mémoire IA d'un membre via bot-sync (décision 146).
//
// Règles communes : identifiants Discord valides ; effacement de sa propre mémoire seulement
// (l'acteur est le membre visé) ; une preuve d'acteur fournie est toujours relue auprès de
// Discord et refusée si elle ne tient pas.
// Protection renforcée en relais (FWU PRIME ou GUARD à la place de SUCK ME) :
//   - preuve d'acteur obligatoire (interaction ou message relus par le site) ;
//   - journal obligatoire : la demande est inscrite avant tout effacement ; si le journal
//     est indisponible, rien n'est effacé.
// Journal complet (les deux modes) : une ligne « requested » puis une ligne de résultat
// (« deleted », « failed » ou « refused » avec le motif). Aucun contenu de conversation.
import { canClearAiMemory } from "./bot-sync-authorization";
import type { BotProfileId } from "./bot-profiles";

const SNOWFLAKE = /^\d{5,25}$/;

export type AiMemoryAuditEntry = {
  guildId: string;
  userId: string;
  actorId: string;
  profile: BotProfileId;
  mode: "normal" | "relay";
  proofKind: "interaction" | "message" | null;
  outcome: "requested" | "deleted" | "failed" | "refused";
  reason: string | null;
};

export type AiMemoryClearDeps = {
  verifyProof: (proof: unknown) => Promise<boolean>;
  /** Retourne false si l'écriture du journal a échoué. Ne lève pas. */
  audit: (entry: AiMemoryAuditEntry) => Promise<boolean>;
  /** Retourne false si l'effacement a échoué. Ne lève pas. */
  deleteMemory: (guildId: string, userId: string) => Promise<boolean>;
};

export type AiMemoryClearResult = { status: 200 | 400 | 403 | 503; body: Record<string, unknown> };

function proofKindOf(proof: unknown): "interaction" | "message" | null {
  const kind = proof && typeof proof === "object" ? (proof as { kind?: unknown }).kind : null;
  return kind === "interaction" || kind === "message" ? kind : null;
}

export async function clearAiMemoryRequest(
  {
    profile,
    relay,
    guildId,
    userId,
    actorId,
    proof,
  }: { profile: BotProfileId; relay: boolean; guildId: string; userId: string; actorId: string; proof: unknown },
  deps: AiMemoryClearDeps,
): Promise<AiMemoryClearResult> {
  if (!SNOWFLAKE.test(guildId) || !SNOWFLAKE.test(userId) || !SNOWFLAKE.test(actorId)) {
    return { status: 400, body: { error: "invalid AI conversation identifiers" } };
  }
  const mode = relay ? "relay" : "normal";
  const proofKind = proofKindOf(proof);
  const entry = (outcome: AiMemoryAuditEntry["outcome"], reason: string | null = null): AiMemoryAuditEntry => ({
    guildId, userId, actorId, profile, mode, proofKind, outcome, reason,
  });
  const refuse = async (status: 403 | 503, error: string) => {
    await deps.audit(entry("refused", error));
    return { status, body: { error } };
  };
  // Effacement de sa propre mémoire uniquement, dans tous les modes.
  if (!canClearAiMemory(actorId, userId)) return refuse(403, "forbidden");
  const proofProvided = proof !== undefined && proof !== null;
  if (relay && !proofProvided) return refuse(403, "actor_proof_required");
  if (proofProvided && !(await deps.verifyProof(proof))) return refuse(403, "actor_proof_required");
  const requested = await deps.audit(entry("requested"));
  if (relay && !requested) return { status: 503, body: { error: "audit_unavailable" } };
  const deleted = await deps.deleteMemory(guildId, userId);
  const recorded = await deps.audit(entry(deleted ? "deleted" : "failed"));
  if (!deleted) return { status: 503, body: { error: "ai memory clear failed" } };
  return { status: 200, body: { ok: true, auditRecorded: requested && recorded } };
}
