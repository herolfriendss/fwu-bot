import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync(new URL("../supabase/migrations/202612120003_vigie_outage_forward.sql", import.meta.url), "utf8");

test("la migration lit l'URL et le secret dans la config, sans les écrire en dur", () => {
  assert.match(sql, /vigie_url/);
  assert.match(sql, /vigie_secret/);
  assert.match(sql, /vigie_signature_header/);
  assert.match(sql, /vigie_auth_mode/);
  assert.match(sql, /X-Hub-Signature-256/);
  assert.match(sql, /'signature', 'bearer'/);
  assert.match(sql, /\^https:\/\//);
  assert.doesNotMatch(sql, /https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\/\d+/);
  assert.doesNotMatch(sql, /vigie_url\s*=\s*'https:/);
  assert.doesNotMatch(sql, /vigie_secret\s*=\s*'[^']+'/);
});

test("le second POST est signé et couvre les trois types de panne", () => {
  assert.match(sql, /extensions\.hmac/);
  assert.match(sql, /sha256=/);
  assert.match(sql, /Bearer /);
  assert.match(sql, /post_vigie_webhook/);
  for (const type of ["bot_down", "bot_up", "protection_down"]) {
    assert.equal(sql.includes(`'${type}'`) || sql.includes(`"${type}"`) || sql.includes(type), true, type);
  }
  assert.match(sql, /'schema', 1/);
  assert.match(sql, /cfg\.webhook_url/);
  assert.equal(sql.includes("heartbeat"), false);
});

test("le secret reste inaccessible aux rôles anon et authenticated", () => {
  assert.match(sql, /revoke all on public\.ops_alert_settings from anon, authenticated/);
  assert.match(sql, /revoke all on function public\.post_vigie_webhook/);
  assert.match(sql, /revoke all on function public\.check_bot_outages\(\)/);
  assert.match(sql, /security definer/);
  assert.match(sql, /set search_path = ''/);
});
