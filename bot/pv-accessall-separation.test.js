// Audit de finalisation (10/12, §11) : /pv (vocal privé, salle d'attente, demandes, co-hôtes) et
// =accessall / /accessall (accès individuel aux membres présents, annulable) restent deux chemins
// distincts. Ce test échoue si l'un se met à lire ou écrire l'état de l'autre.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const src = (file) => readFileSync(new URL(file, import.meta.url), "utf8");
const PV_FILES = ["voice-commands.js", "voice-access-requests.js", "private-voice-access.js", "voice-private-reset.js"];
const PV_TABLES = ["voice_private_channels", "voice_private_cohosts", "voice_access_requests", "voice_access_blocks", "voice_access_expiries"];
const ACCESSALL_STATE = ["voice_accessall_snapshots", "restoreAccessAll", "recordAccessAllGrants", "voice-move.js"];

test("/pv n'utilise ni l'instantané ni le code de =accessall", () => {
  for (const file of PV_FILES) {
    const code = src(file);
    for (const marker of ACCESSALL_STATE) assert.equal(code.includes(marker), false, `${file} référence ${marker}`);
  }
});

test("=accessall ne lit ni n'écrit l'état du vocal privé (/pv)", () => {
  const code = src("voice-move.js");
  for (const table of PV_TABLES) assert.equal(code.includes(table), false, `voice-move.js touche ${table}`);
  assert.equal(/from\s+"\.\/(voice-commands|voice-access-requests|private-voice-access)\.js"/.test(code), false);
});

test("=accessall n'ouvre jamais @everyone : seuls les membres présents reçoivent un accès individuel", () => {
  const code = src("voice-move.js");
  assert.match(code, /permissionOverwrites\.edit\(member, \{ ViewChannel: true, Connect: true \}/);
  assert.equal(/permissionOverwrites\.edit\([^,]*(everyone|guild\.id|roles\.everyone)/.test(code), false);
});
