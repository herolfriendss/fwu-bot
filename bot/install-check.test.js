import test from "node:test";
import assert from "node:assert/strict";
import { formatInstallationReport, resolveInstallationBotIds, suckMePlacementIssues, botPlacementIssues, REQUIRED_PERMISSIONS } from "./install-check.js";
import { BOT_PROFILE_IDS, BOT_PROFILES } from "./bot-runtime.js";
import { PermissionFlagsBits } from "discord.js";

test("SUCK ME : doit dominer les rôles 0 % et les laisses, juste sous le rôle de l'owner", () => {
  const roles = [
    { id: "owner", name: "Owner", position: 20, managed: false },
    { id: "staff", name: "Staff", position: 15, managed: false },
    { id: "zero", name: "Intouchable", position: 12, managed: false },
    { id: "leash", name: "En laisse (Ryan)", position: 3, managed: false },
  ];
  const issues = suckMePlacementIssues({ botTop: 10, roles, tier0RoleIds: new Set(["zero"]), ownerTop: 20 });
  assert.equal(issues.length, 2);
  assert.match(issues[0], /au-dessus de \*\*Intouchable\*\*/);
  assert.match(issues[1], /juste sous ton rôle.*2 rôle/);
  assert.deepEqual(suckMePlacementIssues({ botTop: 19, roles, tier0RoleIds: new Set(["zero"]), ownerTop: 20 }), []);
});

test("chaque bot a un catalogue minimal propre à son domaine", () => {
  const activeProfiles = BOT_PROFILE_IDS.filter((profile) => !BOT_PROFILES[profile].planned);
  const catalogues = activeProfiles.map((profile) => REQUIRED_PERMISSIONS[profile]);
  for (const permissions of catalogues) {
    assert.ok(permissions.includes("ViewChannel"));
    assert.ok(permissions.includes("SendMessages"));
    assert.ok(!permissions.includes("Administrator"));
    for (const name of permissions) assert.notEqual(PermissionFlagsBits[name], undefined, `permission Discord inconnue: ${name}`);
  }
  assert.equal(REQUIRED_PERMISSIONS.guard.includes("BanMembers"), true);
  assert.equal(REQUIRED_PERMISSIONS.fdpdlavoc.includes("Connect"), true);
  assert.equal(REQUIRED_PERMISSIONS.fdpdlavoc.includes("BanMembers"), false);
  assert.equal(REQUIRED_PERMISSIONS.suckme.includes("ManageNicknames"), true);
  assert.equal(REQUIRED_PERMISSIONS.fisc.includes("BanMembers"), false);
  assert.equal(REQUIRED_PERMISSIONS.investplus.includes("ModerateMembers"), false);
  assert.equal(new Set(catalogues.map((permissions) => JSON.stringify(permissions))).size, activeProfiles.length);
});

test("hiérarchie : chaque bot reste sous OWNER et au-dessus des rôles humains administrables", () => {
  const roles = [
    { id: "owner-role", name: "OWNER", position: 30, managed: false },
    { id: "staff", name: "Staff", position: 20, managed: false },
    { id: "member", name: "Membre", position: 5, managed: false },
    { id: "integration", name: "Bot role", position: 25, managed: true },
  ];
  assert.deepEqual(botPlacementIssues({
    botTop: 25,
    roles,
    ownerTop: 30,
    ownerRoleIds: new Set(["owner-role"]),
  }), []);
  assert.ok(botPlacementIssues({
    botTop: 15,
    roles,
    ownerTop: 30,
    ownerRoleIds: new Set(["owner-role"]),
  }).some((issue) => issue.includes("Staff")));
  assert.ok(botPlacementIssues({
    botTop: 30,
    roles,
    ownerTop: 30,
    ownerRoleIds: new Set(["owner-role"]),
  }).some((issue) => issue.includes("sous le rôle OWNER")));
});

test("rapport : les permissions excessives sont signalées, y compris Administrator", () => {
  const text = formatInstallationReport({
    bots: [
      { label: "GUARD", present: true, missing: [], excess: ["Gérer le serveur"], placement: [] },
      { label: "Invest +", present: true, missing: [], excess: ["Administrator (à retirer immédiatement)"], placement: [] },
    ],
  });
  assert.match(text, /permission excessive : Gérer le serveur/);
  assert.match(text, /Administrator.*à retirer immédiatement/);
});

test("rapport : bots principaux absents signalés, Invest + facultatif sans alarme", () => {
  const text = formatInstallationReport({
    bots: [
      { label: "FWU", present: true, missing: [], placement: [] },
      { label: "GUARD", present: true, missing: ["Bannir"], placement: [] },
      { label: "LE FISC", present: false, optional: false, missing: [], placement: [] },
      { label: "Invest +", present: false, optional: true, missing: [], placement: [] },
    ],
    extraLines: ["🟢 Base centrale : joignable."],
  });
  assert.match(text, /✅ \*\*FWU\*\*/);
  assert.match(text, /⚠️ \*\*GUARD\*\* :\n　• permission manquante : Bannir/);
  assert.match(text, /🟠 \*\*LE FISC\*\* : absent/);
  assert.match(text, /⚪ \*\*Invest \+\*\* : facultatif, non installé/);
  assert.match(text, /Paramètres du serveur → Rôles/);
  assert.ok(REQUIRED_PERMISSIONS.suckme.includes("MuteMembers"), "rôle 0 % intouchable : rendre muet requis");
});

test("les profils futurs sont signalés comme réservés, sans alarme d'installation", () => {
  const text = formatInstallationReport({
    bots: [
      { label: "SOCIAL", present: false, optional: true, planned: true, missing: [], placement: [] },
      { label: "EVENT", present: false, optional: true, planned: true, missing: [], placement: [] },
    ],
  });
  assert.match(text, /SOCIAL.*profil réservé/);
  assert.match(text, /EVENT.*profil réservé/);
  assert.doesNotMatch(text, /application principale absente/);
});

test("une application principale absente demande une réinvitation, pas une correction de rôles", () => {
  const text = formatInstallationReport({
    bots: [
      { label: "FWU", present: true, missing: [], placement: [] },
      { label: "GUARD", present: false, optional: false, missing: [], placement: [] },
      { label: "Invest +", present: false, optional: true, missing: [], placement: [] },
    ],
  });
  assert.match(text, /Réinvite ou redémarre 1 application principale absente/);
  assert.doesNotMatch(text, /Paramètres du serveur → Rôles/);
});

test("le diagnostic associe le client courant à son profil réel sans écraser FWU", () => {
  const ids = resolveInstallationBotIds(
    { fwu: "111111111111111111", guard: "222222222222222222" },
    "suckme",
    "333333333333333333",
  );
  assert.deepEqual(ids, {
    fwu: "111111111111111111",
    guard: "222222222222222222",
    suckme: "333333333333333333",
  });
});
test("le diagnostic ignore une identité bot invalide issue d’un client simulé", () => {
  const ids = resolveInstallationBotIds({ fwu: "111111111111111111" }, "fwu", {});
  assert.deepEqual(ids, { fwu: "111111111111111111" });
});
