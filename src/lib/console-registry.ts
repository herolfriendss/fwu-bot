// Registre de commandes intégré à public/console/index.html pour le mode démonstration (aperçu hors du site).
// Fonctions pures : la page reste un fichier statique, mais ses commandes et catégories suivent le code des bots.
import { ACTIVE_BOT_PROFILE_IDS, BRIDGED_PREFIX_COMMANDS, DEFAULT_PREFIXES, PREFIX_COMMAND_OWNERS, type ActiveBotProfileId } from "./bot-profiles";
import { commandCatalog } from "./console-state";

/** Identifiants courts utilisés par la page (voir API_ID dans index.html). */
export const CONSOLE_UI_IDS: Record<ActiveBotProfileId, string> = {
  fwu: "fwu", guard: "guard", fdpdlavoc: "fdp", suckme: "suck", fisc: "fisc", investplus: "inv",
  social: "social", event: "event", dispatch: "dispatch", arcade: "arcade", authority: "authority",
};

export function consoleRegistry(): Record<string, { s: [string, string, string][]; p: string[] }> {
  const out: Record<string, { s: [string, string, string][]; p: string[] }> = {};
  for (const id of ACTIVE_BOT_PROFILE_IDS) {
    const p = DEFAULT_PREFIXES[id] === null ? [] : [...new Set([...PREFIX_COMMAND_OWNERS[id], ...BRIDGED_PREFIX_COMMANDS[id]])];
    out[CONSOLE_UI_IDS[id]] = { s: commandCatalog(id).map((c) => [c.name, c.description, c.category]), p };
  }
  return out;
}

export function consoleRegistryLine(): string {
  return `const REG=${JSON.stringify(consoleRegistry())};`;
}

const LINE = /^const REG=.*;$/m;
export function replaceRegistryLine(html: string, line: string): string {
  if (!LINE.test(html)) throw new Error("ligne « const REG= » introuvable dans la console");
  return html.replace(LINE, () => line);
}

/** Préfixes réels, pour vérifier ceux affichés par la page. */
export function consolePrefixes(): Record<string, string> {
  return Object.fromEntries(ACTIVE_BOT_PROFILE_IDS.map((id) => [CONSOLE_UI_IDS[id], DEFAULT_PREFIXES[id] ?? ""]));
}
