// Preuves WET en fichier et en texte libre (décision 111).
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.PND_DATA_DIR = mkdtempSync(join(tmpdir(), "fwu-wet-evidence-"));
const { evidenceRefusal, listWetEvidence, safeEvidenceName, safeStoredEvidenceName, saveWetEvidence, wetEvidenceAttachments, WET_EVIDENCE_LIMITS } = await import("./wet-evidence.js");
const { cleanEvidence } = await import("./wet.js");

const CASE = "12345678-aaaa-bbbb-cccc-123456789012";
const png = (extra = {}) => ({ name: "capture écran.png", size: 4, contentType: "image/png", url: "https://cdn.discordapp.com/attachments/1/2/capture.png?ex=1", ...extra });
const okFetch = async () => ({ ok: true, arrayBuffer: async () => new Uint8Array([137, 80, 78, 71]).buffer });

test("la preuve texte accepte une description libre ; un lien doit être HTTPS", () => {
  assert.equal(cleanEvidence(""), "");
  assert.equal(cleanEvidence("Captures envoyées en MP au staff\nle 04/12"), "Captures envoyées en MP au staff le 04/12");
  assert.equal(cleanEvidence("https://example.com/p"), "https://example.com/p");
  assert.throws(() => cleanEvidence("http://example.com/p"), /HTTPS/);
  assert.throws(() => cleanEvidence("https://user:pw@example.com/p"), /HTTPS/);
});

test("pièce jointe refusée : trop lourde, mauvais type ou hors CDN Discord", () => {
  assert.equal(evidenceRefusal(null), null);
  assert.equal(evidenceRefusal(png()), null);
  assert.match(evidenceRefusal(png({ size: WET_EVIDENCE_LIMITS.maxBytes + 1 })), /10 Mo/);
  assert.match(evidenceRefusal(png({ contentType: "application/x-msdownload" })), /Type de fichier refusé/);
  assert.match(evidenceRefusal(png({ url: "https://evil.example/capture.png" })), /invalide/);
  assert.match(evidenceRefusal(png({ url: "http://cdn.discordapp.com/x.png" })), /invalide/);
  assert.equal(safeEvidenceName("../../etc/passwd"), "passwd");
  assert.equal(safeEvidenceName("capture écran.png"), "capture_cran.png");
  assert.equal(safeStoredEvidenceName("../etc/passwd"), null);
  assert.equal(safeStoredEvidenceName(".."), null);
  assert.equal(safeStoredEvidenceName("1000-capture_cran.png"), "1000-capture_cran.png");
});

test("le fichier est copié en privé et rejoint par /wet verifier", async () => {
  const saved = await saveWetEvidence({ caseId: CASE, attachment: png(), actorId: "1", fetchImpl: okFetch, now: 1000 });
  assert.equal(saved.fileName, "capture_cran.png");
  const dir = join(process.env.PND_DATA_DIR, "wet-evidence", CASE);
  const [stored] = readdirSync(dir);
  assert.equal(statSync(join(dir, stored)).mode & 0o777, 0o600);
  assert.equal(listWetEvidence(CASE).length, 1);
  const files = wetEvidenceAttachments(CASE);
  assert.equal(files.length, 1);
  assert.equal(files[0].name, "capture_cran.png");
  assert.equal(files[0].attachment.length, 4);
});

test("un nom stocké qui sort du dossier n'est pas relu", async () => {
  const { db } = await import("./database.js");
  db.prepare("INSERT INTO wet_evidence_files(case_id,file_name,stored_name,content_type,size,added_by,added_at) VALUES(?,?,?,?,?,?,?)")
    .run("case-traverse", "passwd", "../../etc/passwd", "text/plain", 4, "1", 1);
  assert.equal(wetEvidenceAttachments("case-traverse").length, 0);
});

test("un téléchargement raté ou un fichier qui dépasse la limite n'enregistre rien", async () => {
  await assert.rejects(saveWetEvidence({ caseId: "case-2", attachment: png(), actorId: "1", fetchImpl: async () => ({ ok: false }) }), /Impossible de récupérer/);
  const huge = async () => ({ ok: true, arrayBuffer: async () => new Uint8Array(WET_EVIDENCE_LIMITS.maxBytes + 1).buffer });
  await assert.rejects(saveWetEvidence({ caseId: "case-2", attachment: png(), actorId: "1", fetchImpl: huge }), /10 Mo/);
  assert.equal(listWetEvidence("case-2").length, 0);
});
