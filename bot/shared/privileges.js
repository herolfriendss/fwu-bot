// FWU — matrice des privilèges PostgreSQL de la base centrale (Phase 3, 05/12/2026).
//
// Source unique de vérité : le script SQL (`bot/scripts/pg-privileges.mjs`), le script VPS
// (`deploy/oracle/install-profile-db-roles.sh`) et les tests de refus en dérivent.
//
// Principe : PRIME reste propriétaire du schéma (il applique les migrations). Chaque bot
// spécialisé reçoit un rôle de connexion dédié qui n'hérite que de groupes NOLOGIN aux
// droits minimaux, établis à partir des requêtes réellement exécutées par son processus :
//   - gate       : tous les bots (contrôle des quotas, paliers, gel, journal des commandes) ;
//   - moderation : bots dont les commandes enregistrent une sanction (GUARD : kick, ban, unban,
//                  blacklist ; contrainte `sanctions_action_check`) et lancent le contrôle d'abus
//                  du staff. Le `mv` de FDPDLAVOC consomme un quota mais n'écrit aucune sanction ;
//   - autofreeze : GUARD seul (gel automatique du staff après une attaque anti-nuke).
// Aucun bot spécialisé ne peut modifier la configuration SYS+ (quotas, paliers, types de
// sanctions, exemptions, whitelist, seuils), supprimer une preuve ni exécuter de DDL.
// Le fichier ne contient aucun secret : les mots de passe se règlent hors du dépôt.

export const DEFAULT_ROLE_PREFIX = "fwu_";

/** Tables créées par les migrations versionnées (contrôlé par les tests). */
export const SHARED_TABLES = Object.freeze([
  "schema_migrations",
  "screening_config", "screening_acceptances",
  "role_tiers", "sanction_types", "sanctions", "quotas", "quota_usage", "quota_exemptions",
  "bot_whitelist", "command_usage", "quota_violations", "config_changes", "embeds", "rules_drafts",
  "guild_bootstrap", "staff_freeze", "action_quotas", "staff_abuse_thresholds", "staff_abuse_alerts",
]);

/**
 * Privilèges par groupe. `update` liste des colonnes (privilège de colonne) ou `true` pour la table.
 * Les séquences des tables insérées reçoivent USAGE automatiquement.
 */
export const PRIVILEGE_GROUPS = Object.freeze({
  gate: Object.freeze({
    purpose: "Quotas, paliers, gel, exemptions, journal des commandes et alertes d'abus des outils 6+ (tous les bots).",
    tables: Object.freeze({
      role_tiers: { select: true },
      quotas: { select: true },
      quota_exemptions: { select: true },
      bot_whitelist: { select: true },
      action_quotas: { select: true },
      staff_freeze: { select: true },
      quota_usage: { select: true, insert: true, update: Object.freeze(["refunded"]) },
      command_usage: { insert: true },
      quota_violations: { insert: true },
      // Alerte d'abus étendue aux outils 6+ (décision 112) : seuils lus, alertes ajoutées.
      staff_abuse_thresholds: { select: true },
      staff_abuse_alerts: { select: true, insert: true },
    }),
  }),
  moderation: Object.freeze({
    purpose: "Sanctions des commandes à quota, historique /casier et contrôle d'abus du staff.",
    tables: Object.freeze({
      sanctions: { select: true, insert: true },
      sanction_types: { select: true },
      staff_abuse_thresholds: { select: true },
      staff_abuse_alerts: { select: true, insert: true },
    }),
  }),
  autofreeze: Object.freeze({
    purpose: "Gel automatique du staff après une attaque repoussée (GUARD, anti-nuke).",
    tables: Object.freeze({
      staff_freeze: { insert: true, update: true },
      config_changes: { insert: true },
    }),
  }),
});

/** Groupes de chaque profil spécialisé. PRIME (fwu) est propriétaire du schéma : absent ici. */
export const PROFILE_PRIVILEGES = Object.freeze({
  guard: Object.freeze(["gate", "moderation", "autofreeze"]),
  fdpdlavoc: Object.freeze(["gate"]),
  suckme: Object.freeze(["gate"]),
  fisc: Object.freeze(["gate"]),
  investplus: Object.freeze(["gate"]),
  social: Object.freeze(["gate"]),
  event: Object.freeze(["gate"]),
  dispatch: Object.freeze(["gate"]),
  arcade: Object.freeze(["gate"]),
  authority: Object.freeze(["gate"]),
});

const IDENT = /^[a-z_][a-z0-9_]{0,62}$/;

function ident(value, label) {
  const text = String(value ?? "");
  if (!IDENT.test(text)) throw new Error(`${label} invalide : ${text}`);
  return text;
}

export function groupRoleName(group, prefix = DEFAULT_ROLE_PREFIX) {
  return ident(`${prefix}rt_${group}`, "rôle de groupe");
}

export function loginRoleName(profile, prefix = DEFAULT_ROLE_PREFIX) {
  return ident(`${prefix}bot_${profile}`, "rôle de connexion");
}

/** Union des privilèges d'un profil : { table: { select, insert, delete, update: true|cols[] } }. */
export function effectivePrivileges(profile) {
  const groups = PROFILE_PRIVILEGES[profile];
  if (!groups) throw new Error(`Profil sans matrice de privilèges : ${profile}`);
  const result = {};
  for (const group of groups) {
    for (const [table, grant] of Object.entries(PRIVILEGE_GROUPS[group].tables)) {
      const current = result[table] ?? {};
      const merged = { ...current };
      for (const key of ["select", "insert", "delete"]) if (grant[key]) merged[key] = true;
      if (grant.update === true || current.update === true) merged.update = true;
      else if (grant.update || current.update) merged.update = [...new Set([...(current.update ?? []), ...(grant.update ?? [])])].sort();
      result[table] = merged;
    }
  }
  return result;
}

function tableGrants(table, grant) {
  const parts = [];
  for (const key of ["select", "insert", "delete"]) if (grant[key]) parts.push(key.toUpperCase());
  if (grant.update === true) parts.push("UPDATE");
  const lines = [];
  if (parts.length) lines.push(parts.join(", "));
  if (Array.isArray(grant.update) && grant.update.length) lines.push(`UPDATE (${grant.update.map((c) => ident(c, "colonne")).join(", ")})`);
  return lines;
}

/**
 * SQL idempotent à exécuter en superutilisateur (ou propriétaire du schéma) APRÈS les migrations.
 * Rejouable : il retire d'abord tout privilège de table aux groupes, puis réapplique la matrice ;
 * il ne change jamais un mot de passe et ne supprime aucun rôle.
 */
export function buildPrivilegeSql({ schema = "public", prefix = DEFAULT_ROLE_PREFIX, profiles = Object.keys(PROFILE_PRIVILEGES), connectionLimit = 10 } = {}) {
  const s = ident(schema, "schéma");
  for (const profile of profiles) if (!PROFILE_PRIVILEGES[profile]) throw new Error(`Profil inconnu : ${profile}`);
  const limit = Math.max(1, Math.min(50, Math.trunc(Number(connectionLimit) || 10)));
  const safe = "NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS";
  const out = [
    "-- Rôles PostgreSQL à privilèges minimaux (généré par bot/shared/privileges.js).",
    "-- Aucun mot de passe ici : les rôles de connexion sont créés sans mot de passe utilisable.",
    "BEGIN;",
    "SET LOCAL client_min_messages = warning;",
    `REVOKE CREATE ON SCHEMA ${s} FROM PUBLIC;`,
    `REVOKE ALL ON ALL TABLES IN SCHEMA ${s} FROM PUBLIC;`,
  ];
  const ensureRole = (name, attrs) => [
    `DO $$ BEGIN`,
    `  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '${name}') THEN CREATE ROLE ${name} ${attrs}; END IF;`,
    `END $$;`,
    `ALTER ROLE ${name} ${attrs};`,
  ];
  for (const [group, def] of Object.entries(PRIVILEGE_GROUPS)) {
    const role = groupRoleName(group, prefix);
    out.push(`-- Groupe ${group} : ${def.purpose}`);
    out.push(...ensureRole(role, `NOLOGIN ${safe}`));
    out.push(`REVOKE ALL ON ALL TABLES IN SCHEMA ${s} FROM ${role};`);
    out.push(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA ${s} FROM ${role};`);
    out.push(`GRANT USAGE ON SCHEMA ${s} TO ${role};`);
    for (const [table, grant] of Object.entries(def.tables)) {
      const t = `${s}.${ident(table, "table")}`;
      for (const privileges of tableGrants(table, grant)) out.push(`GRANT ${privileges} ON ${t} TO ${role};`);
      if (grant.insert) {
        // Séquences possédées par la table (BIGSERIAL / IDENTITY) : USAGE pour nextval().
        out.push(`DO $$ DECLARE seq regclass; BEGIN`);
        out.push(`  FOR seq IN SELECT d.objid::regclass FROM pg_depend d JOIN pg_class c ON c.oid = d.objid AND c.relkind = 'S'`);
        out.push(`    WHERE d.refobjid = '${t}'::regclass AND d.deptype IN ('a', 'i') LOOP`);
        out.push(`    EXECUTE format('GRANT USAGE ON SEQUENCE %s TO ${role}', seq);`);
        out.push(`  END LOOP;`);
        out.push(`END $$;`);
      }
    }
  }
  for (const profile of profiles) {
    const login = loginRoleName(profile, prefix);
    out.push(`-- Profil ${profile}`);
    out.push(...ensureRole(login, `LOGIN INHERIT ${safe} CONNECTION LIMIT ${limit}`));
    for (const group of Object.keys(PRIVILEGE_GROUPS)) {
      const role = groupRoleName(group, prefix);
      if (PROFILE_PRIVILEGES[profile].includes(group)) out.push(`GRANT ${role} TO ${login};`);
      else out.push(`DO $$ BEGIN IF pg_has_role('${login}', '${role}', 'MEMBER') THEN REVOKE ${role} FROM ${login}; END IF; END $$;`);
    }
    out.push(`ALTER ROLE ${login} SET search_path = ${s};`);
    out.push(`ALTER ROLE ${login} SET statement_timeout = '10s';`);
  }
  out.push("COMMIT;");
  return `${out.join("\n")}\n`;
}

/**
 * Requête de contrôle (lecture seule) : privilèges effectifs d'un rôle de connexion sur
 * chaque table, à comparer avec effectivePrivileges(). Utilisée par le script VPS et les tests.
 */
export function privilegeAuditSql({ schema = "public" } = {}) {
  const s = ident(schema, "schéma");
  return `SELECT c.relname AS table,
  has_table_privilege($1, c.oid, 'SELECT') AS select,
  has_table_privilege($1, c.oid, 'INSERT') AS insert,
  has_table_privilege($1, c.oid, 'UPDATE') AS update_table,
  has_any_column_privilege($1, c.oid, 'UPDATE') AS update_any,
  has_table_privilege($1, c.oid, 'DELETE') AS delete,
  has_table_privilege($1, c.oid, 'TRUNCATE') AS truncate
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = '${s}' AND c.relkind = 'r' ORDER BY 1`;
}

/** Compare une ligne d'audit à la matrice. Renvoie la liste des écarts (vide = conforme). */
export function compareAudit(profile, rows) {
  const expected = effectivePrivileges(profile);
  const problems = [];
  for (const row of rows) {
    const want = expected[row.table] ?? {};
    for (const key of ["select", "insert", "delete"]) {
      if (Boolean(row[key]) !== Boolean(want[key])) problems.push(`${row.table}.${key}: attendu ${Boolean(want[key])}, réel ${Boolean(row[key])}`);
    }
    if (Boolean(row.update_table) !== (want.update === true)) problems.push(`${row.table}.update(table): attendu ${want.update === true}, réel ${Boolean(row.update_table)}`);
    if (Boolean(row.update_any) !== Boolean(want.update)) problems.push(`${row.table}.update(colonnes): attendu ${Boolean(want.update)}, réel ${Boolean(row.update_any)}`);
    if (row.truncate) problems.push(`${row.table}.truncate: interdit`);
  }
  return problems;
}
