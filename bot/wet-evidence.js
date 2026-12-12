// WET — preuves envoyées en fichier (demande OWNER du 05/12, décision 111).
// Un lien de pièce jointe Discord expire au bout de quelques heures : le fichier est donc
// copié sur le serveur du bot (dossier de données, accès 600) et renvoyé, en privé, par
// `/wet verifier`. Taille et types bornés ; seul le CDN Discord est téléchargé.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { db } from "./database.js";
import { dataPath } from "./data-dir.js";

export const WET_EVIDENCE_LIMITS = Object.freeze({ maxBytes: 10 * 1024 * 1024, maxFilesPerCase: 10 });
const ALLOWED_TYPES = /^(image\/(png|jpeg|gif|webp)|video\/(mp4|webm|quicktime)|audio\/(mpeg|ogg|wav|mp4)|application\/pdf|text\/plain)(;.*)?$/i;
const DISCORD_CDN = new Set(["cdn.discordapp.com", "media.discordapp.net"]);

db.exec(`CREATE TABLE IF NOT EXISTS wet_evidence_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id TEXT NOT NULL, file_name TEXT NOT NULL, stored_name TEXT NOT NULL,
  content_type TEXT NOT NULL, size INTEGER NOT NULL, added_by TEXT NOT NULL, added_at INTEGER NOT NULL
)`);

/** Pur : nom stocké en base, sans séparateur ni remontée de dossier. */
export function safeStoredEvidenceName(name) {
  const value = String(name ?? "");
  if (value === "." || value === ".." || !/^[\w.-]{1,120}$/.test(value)) return null;
  return value;
}

function evidenceFilePath(caseId, storedName) {
  const safe = safeStoredEvidenceName(storedName);
  if (!safe) return null;
  const dir = resolve(caseDir(caseId));
  const path = resolve(dir, safe);
  const fromDir = relative(dir, path);
  if (!fromDir || fromDir.startsWith("..") || fromDir.includes("/") || fromDir.includes("\\")) return null;
  return path;
}

/** Pur : nom de fichier sûr (pas de chemin, caractères simples, 80 max). */
export function safeEvidenceName(name) {
  const base = String(name ?? "").split(/[\\/]/).pop().replace(/[^\w.\-]+/g, "_").replace(/^\.+/, "").slice(0, 80);
  return base || "preuve";
}

/** Pur : refus clair si la pièce jointe ne peut pas servir de preuve. */
export function evidenceRefusal(attachment) {
  if (!attachment) return null;
  if (!Number.isFinite(attachment.size) || attachment.size <= 0) return "Fichier de preuve vide.";
  if (attachment.size > WET_EVIDENCE_LIMITS.maxBytes) return "Fichier de preuve trop lourd (10 Mo au plus).";
  if (!ALLOWED_TYPES.test(String(attachment.contentType ?? ""))) return "Type de fichier refusé : image, vidéo, audio, PDF ou texte uniquement.";
  let url;
  try { url = new URL(attachment.url); } catch { return "Pièce jointe invalide."; }
  if (url.protocol !== "https:" || !DISCORD_CDN.has(url.hostname)) return "Pièce jointe invalide.";
  return null;
}

const caseDir = (caseId) => dataPath(join("wet-evidence", String(caseId).replace(/[^\w-]/g, "")));

/** Télécharge la pièce jointe et l'enregistre pour le dossier. Renvoie { id, fileName }. */
export async function saveWetEvidence({ caseId, attachment, actorId, fetchImpl = fetch, now = Date.now() }) {
  const refusal = evidenceRefusal(attachment);
  if (refusal) throw new Error(refusal);
  const count = db.prepare("SELECT COUNT(*) AS n FROM wet_evidence_files WHERE case_id=?").get(caseId).n;
  if (count >= WET_EVIDENCE_LIMITS.maxFilesPerCase) throw new Error("Ce dossier a déjà 10 fichiers de preuve.");
  const response = await fetchImpl(attachment.url, { redirect: "error", signal: AbortSignal.timeout(30_000) }).catch(() => null);
  if (!response?.ok) throw new Error("Impossible de récupérer le fichier de preuve. Réessaie.");
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > WET_EVIDENCE_LIMITS.maxBytes) throw new Error("Fichier de preuve trop lourd (10 Mo au plus).");
  const fileName = safeEvidenceName(attachment.name);
  const storedName = `${now}-${fileName}`;
  const dir = caseDir(caseId);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(join(dir, storedName), bytes, { mode: 0o600 });
  const info = db.prepare("INSERT INTO wet_evidence_files(case_id,file_name,stored_name,content_type,size,added_by,added_at) VALUES(?,?,?,?,?,?,?)")
    .run(caseId, fileName, storedName, String(attachment.contentType).slice(0, 100), bytes.length, actorId, now);
  return { id: Number(info.lastInsertRowid), fileName };
}

export function listWetEvidence(caseId) {
  return db.prepare("SELECT id, file_name, stored_name, content_type, size, added_by, added_at FROM wet_evidence_files WHERE case_id=? ORDER BY added_at DESC").all(caseId);
}

/** Fichiers à joindre à une réponse privée (les plus récents, 25 Mo au total au plus). */
export function wetEvidenceAttachments(caseId, { max = 5, maxTotalBytes = 25 * 1024 * 1024 } = {}) {
  const files = [];
  let total = 0;
  for (const row of listWetEvidence(caseId).slice(0, max)) {
    const path = evidenceFilePath(caseId, row.stored_name);
    if (!path || !existsSync(path) || total + row.size > maxTotalBytes) continue;
    files.push({ attachment: readFileSync(path), name: row.file_name });
    total += row.size;
  }
  return files;
}
