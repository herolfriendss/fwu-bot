import { z } from "zod";

// QG de l'OWNER et accès des co-gérants : validation pure (sans accès réseau), partagée par la route et les tests.

export const MAX_CO_ADMINS = 5;
export const MAX_OPEN_TASKS = 200;

const discordId = z.string().trim().regex(/^\d{5,25}$/, "Identifiant Discord invalide (5 à 25 chiffres).");
const label = z.string().trim().max(40, "Nom trop long (40 caractères au plus).").transform((v) => [...v].filter((c) => c >= " " && c !== "<" && c !== ">").join(""));
const taskId = z.string().uuid();

export const qgActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("access-add"), discordId, label: label.default("") }),
  z.object({ action: z.literal("access-remove"), discordId }),
  z.object({ action: z.literal("task-add"), title: z.string().trim().min(1, "Écris la tâche.").max(200, "Tâche trop longue (200 caractères au plus).") }),
  z.object({ action: z.literal("task-toggle"), id: taskId, done: z.boolean() }),
  z.object({ action: z.literal("task-delete"), id: taskId }),
]);
export type QgAction = z.infer<typeof qgActionSchema>;

export type ConsoleRole = "owner" | "coadmin";
export type ConsoleViewer = { id: string; role: ConsoleRole };

export type CoAdmin = { discordId: string; label: string; addedAt: string; lastLoginAt: string | null };
export type OwnerTask = { id: string; title: string; done: boolean; createdAt: string; doneAt: string | null };

/** Refuse what must never become a co-gérant: the OWNER itself, duplicates, and more than MAX_CO_ADMINS. */
export function checkCoAdminAdd(id: string, owners: readonly string[], current: readonly CoAdmin[]): string | null {
  if (owners.includes(id)) return "C'est ton propre identifiant : tu es déjà OWNER.";
  if (current.some((c) => c.discordId === id)) return "Cet identifiant est déjà autorisé.";
  if (current.length >= MAX_CO_ADMINS) return `Limite atteinte : ${MAX_CO_ADMINS} co-gérants au plus. Retire d'abord un ancien identifiant.`;
  return null;
}
