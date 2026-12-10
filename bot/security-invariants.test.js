// Invariants de sécurité communs aux six bots (mission globale, T4). Tous les bots exécutent le même
// code source : un audit du source couvre donc la flotte entière.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));

function sources(dir = ROOT) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (["node_modules", "data", "fixtures"].includes(entry.name)) return [];
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return entry.name.endsWith(".js") && !entry.name.endsWith(".test.js") ? [full] : [];
  });
}

// Fichiers qui donnent un rôle Discord sans passer par role-grant-guard.js, chacun revu (10/12/2026).
const REVIEWED_WITHOUT_GUARD = {
  "dog-commands.js": "rôle marqueur « En laisse » créé par le bot, sans permission (DOG)",
  "manual-role-guard.js": "restauration de rôles retirés à tort, pas une attribution",
  "tier0-shield.js": "restauration du rôle palier 0 retiré, pas une attribution",
  "rankall-runner.js": "garde appliqué par role-commands.js (assertRoleGrantable automatic) à l'aperçu et à l'exécution",
  "systems/sysplus/commands.js": "/sysp membre add : réservé au PND_OWNER_DISCORD_ID",
  "systems/sysplus/double-validation.js": "demande SYS+ créée seulement par l'OWNER, validée par un second SYS+",
  "systems/sysplus/whitelist-commands.js": "/wl : réservé au PND_OWNER_DISCORD_ID (canManageWhitelist, décision 150)",
  "systems/sysplus/member-roles.js": "rôle perso créé à l'instant avec permissions: [] ",
};

test("every bot path that gives a Discord role goes through role-grant-guard or a reviewed exemption", () => {
  const granting = sources()
    .map((file) => [path.relative(ROOT, file).split(path.sep).join("/"), fs.readFileSync(file, "utf8")])
    .filter(([, text]) => /\.roles\.add\(/.test(text));
  const unguarded = granting.filter(([, text]) => !text.includes("role-grant-guard")).map(([file]) => file).sort();
  assert.deepEqual(unguarded, Object.keys(REVIEWED_WITHOUT_GUARD).sort(), "nouveau chemin d'attribution sans garde : passe par role-grant-guard.js ou fais-le revoir");
  assert.ok(granting.length >= 25, "audit vide : le motif de recherche ne trouve plus les attributions");
});

test("reviewed owner-only grant paths check the real PND_OWNER_DISCORD_ID, never guild ownership alone", () => {
  for (const file of ["systems/sysplus/commands.js", "systems/sysplus/whitelist-policy.js"]) {
    const text = fs.readFileSync(path.join(ROOT, file), "utf8");
    assert.match(text, /PND_OWNER_DISCORD_ID|parsePndOwnerId|isPndOwner|ownerId\(\)/, file);
  }
  const rankall = fs.readFileSync(path.join(ROOT, "role-commands.js"), "utf8");
  assert.equal((rankall.match(/assertRoleGrantable\(\w+(?:\.guild)?, role, \{ automatic: true, settings \}\)/g) ?? []).length, 2, "rankall : garde à l'aperçu et à l'exécution");
  const member = fs.readFileSync(path.join(ROOT, "systems/sysplus/member-roles.js"), "utf8");
  assert.match(member, /guild\.roles\.create\(\{[\s\S]{0,300}permissions: \[\]/);
  const dog = fs.readFileSync(path.join(ROOT, "dog-commands.js"), "utf8");
  assert.doesNotMatch(dog, /permissions: \[[^\]]/, "le rôle de laisse ne porte aucune permission");
});

test("no bot source infers a tier, power or protection from a role name", () => {
  const offenders = sources()
    .map((file) => [path.relative(ROOT, file), fs.readFileSync(file, "utf8")])
    .filter(([, text]) => /roles\.cache\.(?:find|some)\(\s*\(?\w+\)?\s*=>\s*\w+\.name\s*(?:===|\.includes|\.startsWith|\.toLowerCase)[^)]*(?:sys|admin|whitelist|0 ?%|owner)/i.test(text))
    .map(([file]) => file);
  assert.deepEqual(offenders, []);
});
