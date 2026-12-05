// FWU CORE — registre d'état unique des applications (backlog P1-01).
// Six niveaux distincts, jamais déduits l'un de l'autre :
//   declared   : profil déclaré dans le code (src/lib/bot-profiles.ts) ;
//   process    : processus vivant (dernier rapport authentifié de moins de 70 s) ;
//   gateway    : connecté à Discord d'après ce rapport ;
//   installed  : présent sur au moins un serveur (ou sur le serveur demandé) ;
//   configured : aucune alerte de configuration récente (base centrale absente ou injoignable) ;
//   verified   : vérifié en conditions réelles — jamais calculé : fourni par une recette archivée.
// Valeur null = inconnu (pas de rapport, ou rien qui permette de conclure), jamais « faux » par défaut.
import { ACTIVE_BOT_PROFILE_IDS, BOT_PROFILES, type BotProfileId } from "./bot-profiles";
import { connectionState, type RuntimeStatus } from "./bot-status";

export const REGISTRY_LEVELS = ["declared", "process", "gateway", "installed", "configured", "verified"] as const;
export type RegistryLevel = (typeof REGISTRY_LEVELS)[number];
export type RegistryEntry = { profile: BotProfileId; label: string } & Record<RegistryLevel, boolean | null>;

const PROCESS_FRESH_MS = 70_000;
/** Événements qui prouvent une configuration de production incomplète. */
export const CONFIGURATION_ALERTS = Object.freeze(["shared_db_not_configured", "shared_db_down", "bot_permission_lost"] as const);
/** Événements qui lèvent l'alerte correspondante (plus récents qu'elle). */
const CONFIGURATION_RECOVERIES: Record<string, string> = { shared_db_down: "shared_db_up" };

function configured(status: RuntimeStatus): boolean {
  const events = [...status.events].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  for (const alert of CONFIGURATION_ALERTS) {
    const at = events.find((event) => event.code === alert)?.at;
    if (!at) continue;
    const recovery = CONFIGURATION_RECOVERIES[alert];
    const recoveredAt = recovery ? events.find((event) => event.code === recovery)?.at : undefined;
    if (!recoveredAt || Date.parse(recoveredAt) < Date.parse(at)) return false;
  }
  return true;
}

export function buildFleetRegistry({
  statuses,
  guildId = null,
  verified = {},
  now = Date.now(),
}: {
  statuses: Partial<Record<BotProfileId, RuntimeStatus | null>>;
  guildId?: string | null;
  verified?: Partial<Record<BotProfileId, boolean>>;
  now?: number;
}): RegistryEntry[] {
  return ACTIVE_BOT_PROFILE_IDS.map((profile) => {
    const status = statuses[profile] ?? null;
    const fresh = status ? now - Date.parse(status.lastSeen) <= PROCESS_FRESH_MS : null;
    const live = status ? connectionState(status, now) === "online" : null;
    const installed = status && live ? (guildId ? status.guilds.some((guild) => guild.id === guildId) : status.guilds.length > 0) : null;
    return {
      profile,
      label: BOT_PROFILES[profile].label,
      declared: true,
      process: fresh,
      gateway: status ? live : null,
      installed,
      configured: status && fresh ? configured(status) : null,
      verified: verified[profile] ?? null,
    };
  });
}

/** Niveau le plus élevé atteint sans trou (ex. « installed » si tout est vrai jusqu'à installed). */
export function highestLevel(entry: RegistryEntry): RegistryLevel {
  let reached: RegistryLevel = "declared";
  for (const level of REGISTRY_LEVELS) {
    if (entry[level] !== true) break;
    reached = level;
  }
  return reached;
}
