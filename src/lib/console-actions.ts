import { z } from "zod";
import type { BotProfileId } from "./bot-profiles";

// Ordres de la console vers les bots (décision 184) : liste fermée, partagée par la route, le serveur et les tests.
// Le bot revérifie tout (auteur sur le serveur, droits Discord) : cette liste dit seulement QUI exécute.

const memberRef = z.string().regex(/^[A-Za-z0-9_-]{22}$/);
const snowflake = z.string().regex(/^\d{17,20}$/);

export const CONSOLE_ACTIONS = {
  "security.lockdown": { profile: "guard", label: (p: Params) => (p.on ? "Verrouiller le serveur" : "Rouvrir le serveur"), params: z.object({ on: z.boolean() }).strict() },
  "security.raid": { profile: "guard", label: (p: Params) => (p.on ? "Activer le mode raid" : "Couper le mode raid"), params: z.object({ on: z.boolean() }).strict() },
  "security.panic": { profile: "guard", label: () => "Verrouillage d'urgence", params: z.object({}).strict() },
  "security.antinuke": { profile: "guard", label: (p: Params) => (p.on ? "Activer l'anti-nuke" : "Couper l'anti-nuke"), params: z.object({ on: z.boolean() }).strict() },
  "admin.refresh": { profile: "fwu", label: () => "Actualiser les sections", params: z.object({}).strict() },
  // Lot 2 (décision 185) : un membre visé par sa référence opaque (jamais un identifiant Discord).
  "member.blr-lift": { profile: "suckme", label: (p: Params) => (p.restore ? "Lever un BLR (rôles rendus)" : "Lever un BLR"), params: z.object({ ref: memberRef, restore: z.boolean() }).strict() },
  "member.tempban-lift": { profile: "guard", label: () => "Lever un ban temporaire", params: z.object({ ref: memberRef }).strict() },
  "member.unmenotte": { profile: "suckme", label: () => "Retirer des menottes", params: z.object({ ref: memberRef }).strict() },
  "member.undog": { profile: "suckme", label: () => "Retirer une laisse", params: z.object({ ref: memberRef }).strict() },
  // Modération et rôles du tableau de bord : le bot FWU les exécute et revérifie
  // hiérarchie, palier 0, BLR et rôles protégés (mêmes fonctions que les commandes).
  "guild.moderate": { profile: "fwu", label: (p: Params) => `Modération (${p.action ?? "membre"})`, params: z.object({ userId: snowflake, action: z.enum(["kick", "ban", "unban", "timeout", "untimeout"]), minutes: z.number().int().min(1).max(40320).optional(), reason: z.string().max(400).optional() }).strict() },
  "guild.member-role": { profile: "fwu", label: (p: Params) => (p.add ? "Donner un rôle" : "Retirer un rôle"), params: z.object({ userId: snowflake, roleId: snowflake, add: z.boolean() }).strict() },
  "guild.delete-role": { profile: "fwu", label: () => "Supprimer un rôle", params: z.object({ roleId: snowflake }).strict() },
} as const satisfies Record<string, { profile: BotProfileId; label: (p: Params) => string; params: z.ZodType }>;

type Params = { on?: boolean; ref?: string; restore?: boolean; userId?: string; roleId?: string; add?: boolean; action?: string; minutes?: number; reason?: string };
export type ConsoleActionName = keyof typeof CONSOLE_ACTIONS;
export const CONSOLE_ACTION_NAMES = Object.keys(CONSOLE_ACTIONS) as ConsoleActionName[];

/** Un ordre jamais lu (bot hors ligne) expire : il ne doit pas s'exécuter au hasard plus tard. */
export const ACTION_TTL_MS = 2 * 60_000;
/** Un ordre lu mais sans résultat au bout de ce délai est marqué en échec. */
export const ACTION_RESULT_TIMEOUT_MS = 3 * 60_000;
export const MAX_ACTIONS_PER_MINUTE = 12;

export const consoleActionInputSchema = z.object({
  action: z.enum(CONSOLE_ACTION_NAMES as [ConsoleActionName, ...ConsoleActionName[]]),
  guildId: z.string().regex(/^\d{5,25}$/),
  params: z.record(z.string(), z.unknown()).default({}),
}).strict();

/** Pur : valide l'action et ses paramètres. Renvoie null si invalide. */
export function parseConsoleAction(input: unknown) {
  const base = consoleActionInputSchema.safeParse(input);
  if (!base.success) return null;
  const spec = CONSOLE_ACTIONS[base.data.action];
  const params = spec.params.safeParse(base.data.params);
  if (!params.success) return null;
  return { action: base.data.action, guildId: base.data.guildId, params: params.data as Params, profile: spec.profile as BotProfileId };
}

export const actionLabel = (action: string, params: unknown) => {
  const spec = (CONSOLE_ACTIONS as Record<string, { label: (p: Params) => string }>)[action];
  return spec ? spec.label((params ?? {}) as Params) : action;
};

export const botResultSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(["done", "refused", "failed"]),
  result: z.string().max(300),
}).strict();
export const botRoundSchema = z.object({ want: z.boolean(), results: z.array(botResultSchema).max(20).default([]) }).strict();

export type ConsoleActionView = {
  id: string; action: string; label: string; status: string; result: string | null;
  requestedAt: string; doneAt: string | null; byOwner: boolean;
};
