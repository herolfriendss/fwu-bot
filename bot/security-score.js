// SECURITY SCORE (backlog P1-06) : un score lisible calculé UNIQUEMENT à partir des contrôles
// existants, en lecture seule. Il ne change rien, ne sanctionne personne et ne lit aucun secret.
// Chaque contrôle a un poids ; un contrôle impossible à évaluer (null) est exclu du total et listé.

export const SECURITY_CHECKS = Object.freeze([
  { id: "acl_critical", weight: 30, label: "Aucune permission critique dangereuse (diagnostic ACL)" },
  { id: "acl_high", weight: 10, label: "Aucun risque ACL élevé" },
  { id: "roles_configured", weight: 10, label: "Rôles SYS+ et ADMIN+ configurés par ID" },
  { id: "tier0_shield", weight: 10, label: "Bouclier palier 0 actif" },
  { id: "native_quota", weight: 10, label: "Clic droit soumis à la hiérarchie et aux quotas" },
  { id: "shared_db", weight: 15, label: "Base centrale (quotas, paliers, sanctions) joignable" },
  { id: "backup", weight: 15, label: "Sauvegarde récente, chiffrée, copiée hors du VPS" },
]);

const BACKUP_MAX_AGE_S = 36 * 3600;

/** Résultat d'un contrôle de sauvegarde : true, false ou null (jamais installée = false). */
export function backupHealthy(status, nowS = Math.floor(Date.now() / 1000)) {
  if (!status) return false;
  return Boolean(status.ok && status.at && nowS - Number(status.at) <= BACKUP_MAX_AGE_S && status.offsite && status.encrypted);
}

/**
 * inputs : { aclFindings: [{severity}] | null, sysPlusRoleId, adminPlusRoleId, tier0Enabled,
 *            nativeQuotaEnabled, sharedDb: true|false|null, backup: true|false|null }
 */
export function computeSecurityScore(inputs) {
  const acl = Array.isArray(inputs.aclFindings) ? inputs.aclFindings : null;
  const values = {
    acl_critical: acl ? !acl.some((f) => f.severity === "critical") : null,
    acl_high: acl ? !acl.some((f) => f.severity === "high") : null,
    roles_configured: Boolean(inputs.sysPlusRoleId && inputs.adminPlusRoleId),
    tier0_shield: inputs.tier0Enabled ?? null,
    native_quota: inputs.nativeQuotaEnabled ?? null,
    shared_db: inputs.sharedDb ?? null,
    backup: inputs.backup ?? null,
  };
  let earned = 0;
  let possible = 0;
  const checks = SECURITY_CHECKS.map((check) => {
    const ok = values[check.id];
    if (ok !== null && ok !== undefined) {
      possible += check.weight;
      if (ok) earned += check.weight;
    }
    return { ...check, ok: ok ?? null };
  });
  const score = possible ? Math.round((earned / possible) * 100) : null;
  return { score, checks, evaluated: possible };
}

export function formatSecurityScore({ score, checks }) {
  const head = score == null ? "**Score de sécurité** : non calculable" : `**Score de sécurité : ${score}/100**`;
  const lines = checks.map((c) => `${c.ok === null ? "⚪" : c.ok ? "🟢" : "🔴"} ${c.label}`);
  return [head, ...lines].join("\n");
}
