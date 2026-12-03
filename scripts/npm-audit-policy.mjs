const ALLOWED_ESBUILD_SOURCE = 1102341;
const ALLOWED_ESBUILD_URL = "https://github.com/advisories/GHSA-67mh-4wv8-2f99";
const ALLOWED_TRANSITIVE_PARENTS = Object.freeze({
  "@esbuild-kit/core-utils": "esbuild",
  "@esbuild-kit/esm-loader": "@esbuild-kit/core-utils",
  "drizzle-kit": "@esbuild-kit/esm-loader",
});

/**
 * Permit only the documented moderate esbuild advisory and its exact
 * transitive dependency chain. Missing/partial reports fail closed.
 */
export function inspectNpmAuditReport(report) {
  const vulnerabilities = report?.vulnerabilities;
  const totals = report?.metadata?.vulnerabilities;
  if (!vulnerabilities || typeof vulnerabilities !== "object" || !totals || typeof totals !== "object") {
    return { allowed: false, reason: "npm audit report is incomplete", unexpected: [] };
  }

  const unexpected = [];
  for (const [name, item] of Object.entries(vulnerabilities)) {
    const via = Array.isArray(item?.via) ? item.via : [];
    if (item?.severity !== "moderate") {
      unexpected.push({ name, reason: `unexpected severity: ${item?.severity ?? "unknown"}` });
      continue;
    }

    if (name === "esbuild") {
      const exactAdvisory = via.length === 1
        && typeof via[0] === "object"
        && via[0]?.source === ALLOWED_ESBUILD_SOURCE
        && via[0]?.url === ALLOWED_ESBUILD_URL;
      if (!exactAdvisory) unexpected.push({ name, reason: "esbuild advisory differs from the allowlisted GHSA" });
      continue;
    }

    const expectedParent = ALLOWED_TRANSITIVE_PARENTS[name];
    const exactChain = Boolean(expectedParent)
      && via.length === 1
      && via[0] === expectedParent
      && Object.prototype.hasOwnProperty.call(vulnerabilities, expectedParent);
    if (!exactChain) unexpected.push({ name, reason: "dependency is outside the allowlisted esbuild chain" });
  }

  const high = Number(totals.high ?? 0);
  const critical = Number(totals.critical ?? 0);
  if (high > 0) unexpected.push({ name: "audit-summary", reason: `${high} high vulnerability(ies)` });
  if (critical > 0) unexpected.push({ name: "audit-summary", reason: `${critical} critical vulnerability(ies)` });

  return {
    allowed: unexpected.length === 0,
    totals,
    remaining: Object.keys(vulnerabilities).sort(),
    unexpected,
  };
}
