import assert from "node:assert/strict";
import test from "node:test";
import { backupHealthy, computeSecurityScore, formatSecurityScore } from "./security-score.js";

const all = { aclFindings: [], sysPlusRoleId: "1", adminPlusRoleId: "2", tier0Enabled: true, nativeQuotaEnabled: true, sharedDb: true, backup: true };

test("tous les contrôles verts : 100", () => {
  assert.equal(computeSecurityScore(all).score, 100);
});

test("une permission critique coûte 30 points ; un risque élevé 10", () => {
  assert.equal(computeSecurityScore({ ...all, aclFindings: [{ severity: "critical" }] }).score, 70);
  assert.equal(computeSecurityScore({ ...all, aclFindings: [{ severity: "high" }] }).score, 90);
});

test("un contrôle inconnu est exclu du total, jamais compté comme réussi", () => {
  const result = computeSecurityScore({ ...all, aclFindings: null, sharedDb: false });
  assert.equal(result.evaluated, 60);
  assert.equal(result.score, 75);
  assert.match(formatSecurityScore(result), /⚪ Aucune permission critique/);
});

test("sauvegarde : récente, chiffrée et hors VPS, sinon rouge", () => {
  const now = 1_000_000;
  assert.equal(backupHealthy({ ok: true, at: now - 3600, offsite: true, encrypted: true }, now), true);
  assert.equal(backupHealthy({ ok: true, at: now - 3600, offsite: false, encrypted: true }, now), false);
  assert.equal(backupHealthy(null, now), false);
});

test("le texte n'affiche aucun identifiant", () => {
  assert.doesNotMatch(formatSecurityScore(computeSecurityScore(all)), /\d{15,}/);
});
