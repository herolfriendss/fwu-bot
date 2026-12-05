#!/usr/bin/env node
// Affiche le SQL des rôles PostgreSQL à privilèges minimaux (aucun secret, aucune connexion).
//   node scripts/pg-privileges.mjs [--schema public] [--profiles guard,fisc]
//   node scripts/pg-privileges.mjs --audit-sql guard        → requête de contrôle (lecture seule)
//   psql … | node scripts/pg-privileges.mjs --check guard    → compare le JSON lu sur l'entrée
// Application (OWNER, sur le VPS) : deploy/oracle/install-profile-db-roles.sh.
import { readFileSync } from "node:fs";
import { buildPrivilegeSql, compareAudit, loginRoleName, privilegeAuditSql, PROFILE_PRIVILEGES } from "../shared/privileges.js";

const args = process.argv.slice(2);
const value = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};
const schema = value("--schema") ?? "public";
const profiles = (value("--profiles") ?? Object.keys(PROFILE_PRIVILEGES).join(","))
  .split(",").map((p) => p.trim().toLowerCase()).filter(Boolean);
try {
  const auditProfile = value("--audit-sql");
  const checkProfile = value("--check");
  if (auditProfile) {
    if (!PROFILE_PRIVILEGES[auditProfile]) throw new Error(`Profil inconnu : ${auditProfile}`);
    const sql = privilegeAuditSql({ schema }).replaceAll("$1", `'${loginRoleName(auditProfile)}'`);
    process.stdout.write(`SELECT coalesce(json_agg(t), '[]') FROM (${sql}) t;\n`);
  } else if (checkProfile) {
    const rows = JSON.parse(readFileSync(0, "utf8").trim() || "[]");
    const problems = compareAudit(checkProfile, rows);
    if (!rows.length) problems.push("aucune table trouvée (schéma ou base incorrects ?)");
    for (const problem of problems) console.log(`✖ ${problem}`);
    if (problems.length) process.exit(2);
    console.log(`✔ ${checkProfile} : privilèges conformes à la matrice (${rows.length} tables).`);
  } else {
    process.stdout.write(buildPrivilegeSql({ schema, profiles }));
  }
} catch (error) {
  console.error(`❌ ${error.message}`);
  process.exit(1);
}
