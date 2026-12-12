// Rapport hebdomadaire de l'OWNER (MP, bot principal uniquement).
//
// Aucun nouveau moteur de statistiques : il assemble ce qui existe déjà.
//   • état actuel des bots      → fleetStates() du bot principal (fleet-watch.js)
//   • incidents et alertes      → codes d'événements FIXES passés à record(), comptés par semaine
//   • sanctions importantes     → sanctionSummary() (comptes par action sur 7 jours, jamais de cible)
//   • sauvegardes               → sauvegarde-status.json (backup-status.js)
//   • activité générale         → nombre de membres par serveur source
// Jamais de contenu de message, de nom de membre, d'identifiant ni de secret : seulement des
// codes et des nombres. Un compteur manquant reste « indisponible », jamais 0 inventé.
// Envoi : une fois par semaine (lundi à partir de 8 h UTC), semaine retenue en SQLite pour ne
// jamais l'envoyer deux fois après un redémarrage. Désactivable : PND_WEEKLY_OWNER_REPORT=off.
import { db as defaultDb } from "./database.js";

export const WEEKLY_REPORT_HOUR_UTC = 8;
const MAX_CODES_PER_WEEK = 200;
const CODE_RE = /^[a-z0-9_]{1,60}$/;
const FIELD_MAX = 1024;

// Alertes de sécurité : codes fixes qui méritent l'attention de l'OWNER.
export const SECURITY_CODES = Object.freeze([
  "banword_join_unverified", "tier0_degraded_snapshot", "tier0_reverted", "tier0_kick_detected", "tier0_loop_stopped",
  "antinuke_triggered", "guild_guard_raid", "blr_reverted", "shared_db_down", "fleet_bot_stopped", "fleet_bot_down",
]);
const STATE_LABEL = Object.freeze({ online: "🟢 en ligne", down: "🔴 hors ligne", stopped: "⛔ arrêté (définitif)", waiting: "🟠 en attente de connexion", not_started: "⚪ jamais démarré", absent: "⚫ non installé" });
const SANCTION_LABEL = Object.freeze({ ban: "bannissements", kick: "expulsions", tempmute: "mises en sourdine", blacklist: "blacklists", warn: "avertissements" });

function tables(database) {
  database.exec(`CREATE TABLE IF NOT EXISTS weekly_owner_report_events (
    week TEXT NOT NULL, code TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (week, code));
  CREATE TABLE IF NOT EXISTS weekly_owner_report_sent (week TEXT PRIMARY KEY, sent_at INTEGER NOT NULL);`);
  return database;
}
let store = null;
const storeDb = () => store ?? (store = tables(defaultDb));
/** Tests : base SQLite (null = base du bot). */
export function setWeeklyReportDbForTests(database) { store = database ? tables(database) : null; }

/** Pur : clé de la semaine ISO (lundi UTC) d'un instant, ex. « 2026-W50 ». */
export function weekKey(now = Date.now()) {
  const date = new Date(now);
  const day = (date.getUTCDay() + 6) % 7; // lundi = 0
  const thursday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - day + 3));
  const firstThursday = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((thursday - firstThursday) / 86_400_000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
  return `${thursday.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/** Compte un code d'événement pour la semaine en cours (codes fixes seulement, nombre borné). */
export function noteWeeklyEvent(code, now = Date.now()) {
  if (!CODE_RE.test(String(code))) return false;
  try {
    const database = storeDb();
    const week = weekKey(now);
    const known = database.prepare("SELECT 1 FROM weekly_owner_report_events WHERE week = ? AND code = ?").get(week, code);
    if (!known && database.prepare("SELECT count(*) AS n FROM weekly_owner_report_events WHERE week = ?").get(week).n >= MAX_CODES_PER_WEEK) return false;
    database.prepare(`INSERT INTO weekly_owner_report_events(week, code, count) VALUES (?, ?, 1)
      ON CONFLICT(week, code) DO UPDATE SET count = count + 1`).run(week, code);
    return true;
  } catch {
    return false; // le rapport ne bloque jamais le bot
  }
}

export function weeklyEventCounts(week) {
  return new Map(storeDb().prepare("SELECT code, count FROM weekly_owner_report_events WHERE week = ? ORDER BY count DESC, code").all(week).map((row) => [row.code, Number(row.count)]));
}

/** Pur : la semaine précédente est-elle à envoyer maintenant ? (lundi ≥ 8 h UTC, pas encore envoyée). */
export function reportDue(now, alreadySent) {
  const date = new Date(now);
  const monday = (date.getUTCDay() + 6) % 7 === 0;
  const previous = weekKey(now - 7 * 86_400_000);
  if (alreadySent(previous)) return null;
  if (!monday || date.getUTCHours() >= WEEKLY_REPORT_HOUR_UTC) return previous; // en retard (bot arrêté lundi) : envoyé dès que possible
  return null;
}

const list = (lines, empty) => (lines.length ? lines.join("\n") : empty).slice(0, FIELD_MAX);

/**
 * Pur. fleet : { profil: état } ou null · labels : { profil: nom Discord } · events : Map(code → nombre)
 * guilds : [{ name, members, sanctions: résumé sanctionSummary ou null }] · backupLine : texte ou null.
 */
export function buildWeeklyReport({ week, fleet = null, labels = {}, events = new Map(), guilds = [], backupLine = null }) {
  const fleetLines = fleet ? Object.entries(fleet).map(([profile, state]) => `${labels[profile] ?? profile} : ${STATE_LABEL[state] ?? state}`) : [];
  const incidents = [...events].filter(([code]) => code.endsWith("_error"));
  const security = [...events].filter(([code]) => SECURITY_CODES.includes(code));
  const sanctionLines = guilds.map((guild) => {
    if (!guild.sanctions) return `**${guild.name}** : indisponible (base centrale)`;
    const heavy = Object.entries(SANCTION_LABEL).map(([action, label]) => [label, guild.sanctions.byAction7d?.[action] ?? 0]).filter(([, n]) => n > 0);
    return `**${guild.name}** : ${guild.sanctions.total7d} au total${heavy.length ? ` · ${heavy.map(([label, n]) => `${n} ${label}`).join(", ")}` : ""}`;
  });
  const activity = guilds.map((guild) => `**${guild.name}** : ${guild.members == null ? "indisponible" : `${guild.members} membres`}`);
  const actions = [];
  if (fleet) for (const [profile, state] of Object.entries(fleet)) if (["down", "stopped", "waiting", "not_started"].includes(state)) actions.push(`Bot ${labels[profile] ?? profile} : ${STATE_LABEL[state]}`);
  if (!backupLine || /🔴|⚪|sans copie|non chiffrée/.test(backupLine)) actions.push("Sauvegardes à vérifier (voir ci-dessus)");
  if (security.some(([code]) => ["banword_join_unverified", "shared_db_down", "tier0_degraded_snapshot"].includes(code))) actions.push("Base centrale injoignable pendant la semaine : protections ou sanctions suspendues");
  if (guilds.some((guild) => !guild.sanctions)) actions.push("Sanctions illisibles : base centrale à vérifier");
  for (const [code, n] of incidents) if (n >= 20) actions.push(`Erreur répétée : \`${code}\` (${n} fois)`);
  return {
    title: `📊 Rapport hebdomadaire · ${week}`,
    color: actions.length ? 0xf59e0b : 0x22c55e,
    description: actions.length ? `**${actions.length} point(s) demandent ton attention.**` : "✅ Rien ne demande d'intervention cette semaine.",
    fields: [
      { name: "🤖 État des bots (maintenant)", value: list(fleetLines, "Surveillance des bots indisponible.") },
      { name: "🚨 Incidents (codes d'erreur)", value: list(incidents.slice(0, 15).map(([code, n]) => `\`${code}\` × ${n}`), "Aucun.") },
      { name: "🛡️ Alertes de sécurité", value: list(security.map(([code, n]) => `\`${code}\` × ${n}`), "Aucune.") },
      { name: "⚖️ Sanctions (7 derniers jours)", value: list(sanctionLines, "Aucun serveur source.") },
      { name: "👥 Activité", value: list(activity, "Aucun serveur source.") },
      { name: "💾 Sauvegardes", value: String(backupLine ?? "État des sauvegardes illisible.").slice(0, FIELD_MAX) },
      { name: "🛠️ À faire", value: list(actions.map((line) => `• ${line}`), "Rien.") },
    ],
    footer: { text: "Codes comptés par le bot principal sur la semaine (redémarrages compris) · aucune donnée de membre" },
  };
}

/** Envoie le rapport s'il est dû. sendToOwner(embed) → vrai si livré ; collect(week) → { fleet, labels, guilds, backupLine }. */
export async function runWeeklyOwnerReport({ now = Date.now(), env = process.env, sendToOwner, collect }) {
  if (String(env.PND_WEEKLY_OWNER_REPORT ?? "").trim().toLowerCase() === "off") return null;
  const database = storeDb();
  const week = reportDue(now, (key) => Boolean(database.prepare("SELECT 1 FROM weekly_owner_report_sent WHERE week = ?").get(key)));
  if (!week) return null;
  // Première mise en service : la semaine passée n'a pas été comptée, on ne l'envoie pas (pas de faux « Aucun »).
  if (!database.prepare("SELECT 1 FROM weekly_owner_report_sent LIMIT 1").get()) {
    database.prepare("INSERT OR IGNORE INTO weekly_owner_report_sent(week, sent_at) VALUES (?, ?)").run(week, now);
    return { week, sent: false, baseline: true };
  }
  const embed = buildWeeklyReport({ week, ...(await collect(week)), events: weeklyEventCounts(week) });
  const sent = await sendToOwner(embed);
  if (!sent) return { week, sent: false };
  database.prepare("INSERT OR IGNORE INTO weekly_owner_report_sent(week, sent_at) VALUES (?, ?)").run(week, now);
  database.prepare("DELETE FROM weekly_owner_report_events WHERE week < ?").run(weekKey(now - 35 * 86_400_000));
  return { week, sent: true };
}
