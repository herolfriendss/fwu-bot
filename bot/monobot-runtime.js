// FWU V2 — mode monobot : une application Discord, un processus, tous les domaines.
//
// Activé seulement par FWU_MONOBOT=1 sur le profil historique `fwu` (désactivé par
// défaut : la bascule enregistre une autre surface slash, c'est une décision OWNER).
//
// - Enregistrement : la projection de src/lib/monobot-slash.ts (≤ 100 racines) ;
//   seules les anciennes racines first-party absentes de la projection sont
//   retirées, jamais les commandes personnalisées du dashboard.
// - Routage : chaque chemin enregistré est résolu exactement, puis présenté aux
//   handlers sous sa forme historique (/moderation ban run → /ban). Un chemin
//   inconnu sous une racine monobot échoue fermé.
// - Permissions : une commande regroupée sous une racine de catégorie perd le
//   filtre natif `default_member_permissions` de Discord ; il est réappliqué ici
//   à l'exécution, avant tout handler.

export function isMonobotEnabled(env = process.env, profile = "fwu") {
  const raw = String(env.FWU_MONOBOT ?? "").trim().toLowerCase();
  return profile === "fwu" && (raw === "1" || raw === "true" || raw === "on");
}

/** Pur : quoi enregistrer et quelles anciennes racines first-party retirer. */
export function monobotRegistrationPlan({ monobotCommands, legacyCommands, retired = [], maxRoot = 100 }) {
  const register = [...monobotCommands];
  const names = new Set(register.map((command) => command.name));
  const skipped = register.length > maxRoot ? register.slice(maxRoot).map((command) => command.name) : [];
  const retire = [...new Set([...legacyCommands.map((command) => command.name), ...retired])].filter((name) => !names.has(name));
  return { register: skipped.length ? [] : register, retire: skipped.length ? [] : retire, skipped };
}

/** Pur : true si le membre possède toutes les permissions du bitfield requis. */
export function hasRequiredPermissions(required, memberPermissions) {
  if (!required) return true;
  let need;
  let have;
  try {
    need = BigInt(required);
    have = BigInt(memberPermissions ?? 0);
  } catch {
    return false;
  }
  const ADMINISTRATOR = 8n;
  if ((have & ADMINISTRATOR) === ADMINISTRATOR) return true;
  return (have & need) === need;
}

function memberPermissionBits(interaction) {
  const perms = interaction?.memberPermissions ?? interaction?.member?.permissions ?? null;
  if (perms == null) return null;
  if (typeof perms === "bigint" || typeof perms === "string" || typeof perms === "number") return perms;
  return perms.bitfield ?? null;
}

/**
 * Retourne { interaction, refusal }. `interaction` est la façade historique (ou
 * l'objet d'origine si ce n'est pas un chemin monobot) ; `refusal` est un texte
 * à renvoyer au membre quand l'accès est refusé.
 */
export function routeMonobotInteraction(interaction, { routes, rootNames, resolve, facade }) {
  const name = String(interaction?.commandName ?? "");
  if (!rootNames.has(name)) return { interaction, refusal: null };
  const route = resolve(interaction, routes);
  if (!route) return { interaction, refusal: "⛔ Chemin de commande inconnu : mets à jour les commandes du bot." };
  if (route.grouped && route.command?.defaultMemberPermissions) {
    const bits = memberPermissionBits(interaction);
    if (bits == null || !hasRequiredPermissions(route.command.defaultMemberPermissions, bits)) {
      return { interaction, refusal: "⛔ Tu n'as pas les permissions Discord requises pour cette commande." };
    }
  }
  return { interaction: facade(interaction, route), refusal: null };
}

/** Pur : nom historique → chemin slash à taper en mode monobot (seulement pour les commandes regroupées). */
export function monobotSlashPaths(routes) {
  const paths = new Map();
  for (const route of routes.values()) {
    if (!route.grouped || paths.has(route.canonicalName)) continue;
    paths.set(route.canonicalName, `/${route.registeredName} ${route.groupName}${route.hasLegacySubcommands ? "" : " run"}`);
  }
  return paths;
}

/**
 * Pur : à quel domaine appartient une commande préfixée pour CE processus.
 * Retourne null si le processus ne doit pas y répondre. En monobot, le domaine
 * reste celui du préfixe tapé (« g » → GUARD) : les handlers d'un domaine ne
 * s'exécutent jamais sur le préfixe d'un autre.
 */
export function prefixCommandDomain({ monobot, profile, prefixedOwner, hosted = [] }) {
  if (!prefixedOwner) return null;
  if (monobot) return prefixedOwner;
  if (hosted.includes(prefixedOwner)) return prefixedOwner; // flotte : bot pas encore en ligne
  return prefixedOwner === profile ? profile : null;
}
