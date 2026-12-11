// Retrait de l'alias /pndevent (décision OWNER 166).
//
//  • /pndevent et =pndevent restent utilisables 30 jours après la mise en service effective de /event ;
//  • la mise en service est datée par serveur, la première fois qu'un bot portant le domaine EVENT tourne avec ce
//    code sur un serveur autorisé (jamais avant : aucune date n'est inscrite par un test ou un autre processus) ;
//  • chaque utilisation de l'alias est comptée par jour (sans identifiant de membre) et la réponse annonce /event ;
//  • au terme, le staff du serveur reçoit une fois le bilan d'usage ; le retrait lui-même est un changement de code
//    déployé avec l'accord de l'OWNER. Les événements et inscriptions sont dans les tables communes : rien n'est perdu.
import { db } from "../database.js";

export const ALIAS_RULES = Object.freeze({ graceDays: 30 });
const GRACE_MS = ALIAS_RULES.graceDays * 86_400_000;

db.exec(`
  CREATE TABLE IF NOT EXISTS event_alias_retirement (
    guild_id TEXT PRIMARY KEY, live_at INTEGER NOT NULL, reported_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS event_alias_usage (
    guild_id TEXT NOT NULL, day TEXT NOT NULL, uses INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (guild_id, day)
  );
`);

/** Date de mise en service de /event sur ce serveur, inscrite une seule fois. */
export function markEventLive(guildId, now = Date.now()) {
  db.prepare("INSERT OR IGNORE INTO event_alias_retirement(guild_id, live_at) VALUES(?,?)").run(String(guildId), now);
  return Number(db.prepare("SELECT live_at FROM event_alias_retirement WHERE guild_id=?").get(String(guildId)).live_at);
}

export function aliasRetirementOf(guildId) {
  const row = db.prepare("SELECT live_at, reported_at FROM event_alias_retirement WHERE guild_id=?").get(String(guildId));
  return row ? { liveAt: Number(row.live_at), endsAt: Number(row.live_at) + GRACE_MS, reportedAt: row.reported_at == null ? null : Number(row.reported_at) } : null;
}

/** Compte une utilisation de l'alias (aucun identifiant de membre n'est conservé). */
export function recordAliasUse(guildId, now = Date.now()) {
  const day = new Date(now).toISOString().slice(0, 10);
  db.prepare("INSERT INTO event_alias_usage(guild_id, day, uses) VALUES(?,?,1) ON CONFLICT(guild_id, day) DO UPDATE SET uses=uses+1").run(String(guildId), day);
}

export function aliasUsesSince(guildId, since) {
  const day = new Date(since).toISOString().slice(0, 10);
  return Number(db.prepare("SELECT COALESCE(SUM(uses),0) AS n FROM event_alias_usage WHERE guild_id=? AND day>=?").get(String(guildId), day).n);
}

/** Phrase ajoutée aux réponses de l'alias. */
export function aliasNotice(guildId) {
  const state = aliasRetirementOf(guildId);
  const when = state ? ` Il sera retiré après le <t:${Math.floor(state.endsAt / 1000)}:D>.` : "";
  return `ℹ️ \`/pndevent\` est l'ancien nom de \`/event\` (mêmes événements, mêmes inscriptions).${when}`;
}

/**
 * Serveurs dont la période de 30 jours est terminée et dont le staff n'a pas encore reçu le bilan.
 * Le bilan est marqué avant l'envoi : un redémarrage ne le renvoie pas.
 */
export function claimDueAliasReports(now = Date.now(), { isAllowedGuild = () => true } = {}) {
  const out = [];
  for (const row of db.prepare("SELECT guild_id, live_at FROM event_alias_retirement WHERE reported_at IS NULL AND live_at<=?").all(now - GRACE_MS)) {
    if (!isAllowedGuild(row.guild_id)) continue;
    const claimed = db.prepare("UPDATE event_alias_retirement SET reported_at=? WHERE guild_id=? AND reported_at IS NULL").run(now, row.guild_id);
    if (!Number(claimed.changes)) continue;
    out.push({ guildId: row.guild_id, liveAt: Number(row.live_at), uses: aliasUsesSince(row.guild_id, Number(row.live_at)), lastWeek: aliasUsesSince(row.guild_id, now - 7 * 86_400_000) });
  }
  return out;
}

export function aliasReportText(report) {
  return `La période de ${ALIAS_RULES.graceDays} jours de l'ancien nom \`/pndevent\` est terminée (mise en service de \`/event\` le <t:${Math.floor(report.liveAt / 1000)}:D>). `
    + `Utilisations de l'alias : **${report.uses}** depuis, dont **${report.lastWeek}** ces 7 derniers jours. `
    + "Il sera retiré à la prochaine mise à jour validée par l'OWNER ; les événements et inscriptions restent accessibles avec `/event`.";
}
