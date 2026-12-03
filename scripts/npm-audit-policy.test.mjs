import assert from "node:assert/strict";
import test from "node:test";
import { inspectNpmAuditReport } from "./npm-audit-policy.mjs";

const advisory = {
  source: 1102341,
  url: "https://github.com/advisories/GHSA-67mh-4wv8-2f99",
  name: "esbuild",
  severity: "moderate",
};

function knownChain() {
  return {
    metadata: { vulnerabilities: { info: 0, low: 0, moderate: 4, high: 0, critical: 0, total: 4 } },
    vulnerabilities: {
      esbuild: { severity: "moderate", via: [{ ...advisory }] },
      "@esbuild-kit/core-utils": { severity: "moderate", via: ["esbuild"] },
      "@esbuild-kit/esm-loader": { severity: "moderate", via: ["@esbuild-kit/core-utils"] },
      "drizzle-kit": { severity: "moderate", via: ["@esbuild-kit/esm-loader"] },
    },
  };
}

test("allows only the documented moderate esbuild advisory and its exact transitive chain", () => {
  const result = inspectNpmAuditReport(knownChain());
  assert.equal(result.allowed, true);
  assert.deepEqual(result.remaining, ["@esbuild-kit/core-utils", "@esbuild-kit/esm-loader", "drizzle-kit", "esbuild"]);
  assert.deepEqual(result.unexpected, []);
});

test("allows a clean audit report", () => {
  const result = inspectNpmAuditReport({
    metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0 } },
    vulnerabilities: {},
  });
  assert.equal(result.allowed, true);
});

test("rejects a different or additional esbuild advisory", () => {
  const report = knownChain();
  report.vulnerabilities.esbuild.via[0].source = 123456;
  assert.equal(inspectNpmAuditReport(report).allowed, false);
});

test("rejects an unrelated moderate vulnerability", () => {
  const report = knownChain();
  report.vulnerabilities.minimatch = { severity: "moderate", via: [{ source: 99 }] };
  const result = inspectNpmAuditReport(report);
  assert.equal(result.allowed, false);
  assert.ok(result.unexpected.some((item) => item.name === "minimatch"));
});

test("rejects a broken transitive chain", () => {
  const report = knownChain();
  report.vulnerabilities["drizzle-kit"].via = ["esbuild"];
  assert.equal(inspectNpmAuditReport(report).allowed, false);
});

test("rejects high or critical findings even when the remaining chain is allowlisted", () => {
  const report = knownChain();
  report.metadata.vulnerabilities.high = 1;
  assert.equal(inspectNpmAuditReport(report).allowed, false);
});

test("fails closed when npm returns an incomplete report", () => {
  assert.equal(inspectNpmAuditReport({ error: { code: "ECONNRESET" } }).allowed, false);
});
