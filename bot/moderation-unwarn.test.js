import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PermissionFlagsBits as P } from "discord.js";
import { pickWarningToRemove } from "./moderation-policy.js";

const OWNER = "100000000000000001";
const guild = { id: "200000000000000001", ownerId: "100000000000000009", members: { me: { roles: { highest: { position: 30 } } } } };
const target = { id: "300000000000000001", guild, roles: { highest: { position: 20 } } };
const perms = (...bits) => ({ has: (bit) => bits.includes(bit) });

test("/warn remove (décision 174) : le plus récent actif, ou le numéro demandé s'il est actif", () => {
  const now = 10_000;
  const rows = [
    { id: 1, expires_at: null },
    { id: 3, expires_at: 5_000 },
    { id: 2, expires_at: 20_000 },
  ];
  assert.equal(pickWarningToRemove(rows, null, now).id, 2);
  assert.equal(pickWarningToRemove(rows, 1, now).id, 1);
  assert.equal(pickWarningToRemove(rows, 3, now), null, "un avertissement expiré ne se retire pas");
  assert.equal(pickWarningToRemove(rows, 99, now), null);
  assert.equal(pickWarningToRemove([], null, now), null);
});

test("/warn remove : permission « Exclure temporairement », hiérarchie et propriétaires protégés", async () => {
  const { assertWarnRemovalAllowed, ModerationRefusal } = await import("./moderation-actions.js");
  const base = { guild, targetId: target.id, targetMember: target, pndOwnerId: OWNER };
  await assert.rejects(
    assertWarnRemovalAllowed({ ...base, actor: { id: "400000000000000001", permissions: perms(), roles: { highest: { position: 25 } } } }),
    (error) => error instanceof ModerationRefusal && /Exclure temporairement/.test(error.message),
  );
  await assert.rejects(
    assertWarnRemovalAllowed({ ...base, actor: { id: "400000000000000001", permissions: perms(P.ModerateMembers), roles: { highest: { position: 10 } } } }),
    (error) => error instanceof ModerationRefusal && /inférieur/.test(error.message),
    "un modérateur sous la cible est refusé",
  );
  await assert.rejects(
    assertWarnRemovalAllowed({ ...base, targetId: OWNER, targetMember: null, actor: { id: "400000000000000001", permissions: perms(P.ModerateMembers), roles: { highest: { position: 25 } } } }),
    (error) => error instanceof ModerationRefusal && /protégée/.test(error.message),
  );
  await assert.doesNotReject(assertWarnRemovalAllowed({ ...base, actor: { id: OWNER, permissions: perms(), roles: { highest: { position: 1 } } } }));
});

test("/warn remove : trace gardée (expiration, jamais DELETE), journal central, aucun quota consommé", () => {
  const src = readFileSync(new URL("./moderation.js", import.meta.url), "utf8");
  const block = src.slice(src.indexOf('if (command === "unwarn")'), src.indexOf('if (command === "purge")'));
  assert.match(block, /assertWarnRemovalAllowed\(/);
  assert.match(block, /UPDATE moderation_warnings SET expires_at=\? WHERE id=\? AND guild_id=\? AND user_id=\?/);
  assert.doesNotMatch(block, /DELETE FROM moderation_warnings/);
  assert.match(block, /sendCentralLog\(/);
  assert.doesNotMatch(block, /runModerationAction|openModerationGate/);
});
