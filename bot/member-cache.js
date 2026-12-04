// Chargement complet des membres d'un serveur, partagé et mis en cache.
//
// Avec l'intent GuildMembers et sans purge du cache, discord.js garde la liste à jour
// (arrivées, départs, rôles) une fois chargée. Recharger tout le serveur à chaque commande
// coûtait plusieurs secondes et consommait la limite Discord des demandes de membres.
// Ici : un chargement par serveur au plus toutes les 30 min, les appels simultanés
// partagent la même demande. En cas d'échec l'erreur remonte comme avant.
// Indexé par l'objet serveur (un seul par serveur dans discord.js) : rien ne fuit entre objets.
const fetchedAt = new WeakMap();
const inflight = new WeakMap();
export const MEMBER_CACHE_MAX_AGE_MS = 30 * 60_000;

export async function fetchAllMembers(guild, { maxAgeMs = MEMBER_CACHE_MAX_AGE_MS, now = Date.now } = {}) {
  const at = fetchedAt.get(guild);
  if (at !== undefined && now() - at < maxAgeMs) return guild.members.cache;
  if (inflight.has(guild)) return inflight.get(guild);
  const request = guild.members.fetch()
    .then((members) => { fetchedAt.set(guild, now()); return members; })
    .finally(() => inflight.delete(guild));
  inflight.set(guild, request);
  return request;
}

/** Force le prochain chargement complet de ce serveur. */
export function forgetMemberCache(guild) {
  fetchedAt.delete(guild);
}
