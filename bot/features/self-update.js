// SUCK ME — /maj : the VPS updates itself from GitHub (OWNER only), so no computer is needed.
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { chmodSync, closeSync, constants, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { parsePndOwnerId } from "../pnd-owner-policy.js";

export const SELF_UPDATE_COMMANDS = new Set(["maj"]);
const UPDATE_SCRIPT_PATH = "/home/opc/fwu-auto-update.sh";

const DATA = () => "/home/opc/fwu-data";
const STALE_MS = 90 * 60_000;

export function readUpdateStatus(dir = DATA()) {
  try { return JSON.parse(readFileSync(`${dir}/maj-status.json`, "utf8")); } catch { return null; }
}

/** Last log lines, with anything token-like masked (defence in depth: the script never logs it). */
export function readUpdateLog(dir = DATA(), lines = 15) {
  let text = "";
  try { text = readFileSync(`${dir}/maj.log`, "utf8"); } catch { return ""; }
  return text.split("\n").filter(Boolean).slice(-lines).join("\n")
    .replace(/\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, "[masqué]").slice(-1800);
}

/** Pure: may a new update start now? */
export function canStartUpdate(status, now = Date.now()) {
  if (status?.state !== "running") return true;
  return now - Number(status.at ?? 0) * 1000 > STALE_MS;
}

/** Version numérotée (« v1.2.0 » ou « 1.2.0 »), ou null si le texte n'en est pas une. */
export function parseVersionTag(value) {
  const text = String(value ?? "").trim();
  const match = /^v?(\d{1,4}\.\d{1,4}\.\d{1,4})$/.exec(text);
  return match ? `v${match[1]}` : null;
}

export function readInstalledVersion(dir = DATA()) {
  try { return readFileSync(`${dir}/version-installee`, "utf8").trim() || null; } catch { return null; }
}

/**
 * The updater runs under Bash and then restarts several PM2 processes. Never inherit
 * the bot process environment: variables such as BASH_ENV, PATH, LD_PRELOAD,
 * NODE_OPTIONS or GIT_SSH_COMMAND can change what the updater executes.
 * Its installation paths are fixed on the Oracle host; the one-use nonce is added
 * separately by launchUpdate after the OWNER check.
 */
export function cleanUpdateEnv() {
  return {
    HOME: "/home/opc",
    PATH: "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
    GIT_TERMINAL_PROMPT: "0",
  };
}

/** Detached launch: the script survives the PM2 restarts it triggers (reparented to init). */
export const MANUAL_UPDATE_APPROVAL_TTL_MS = 5 * 60_000;

export function writeManualUpdateApproval({ dir = DATA(), version = null, now = Date.now(), nonce = randomBytes(32).toString("hex") } = {}) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const directory = lstatSync(dir);
  const uid = typeof process.getuid === "function" ? process.getuid() : null;
  if (!directory.isDirectory() || directory.isSymbolicLink() || (uid !== null && directory.uid !== uid)) {
    throw new Error("Répertoire d'autorisation OWNER non fiable.");
  }
  chmodSync(dir, 0o700);
  const file = `${dir}/maj-manual-approval.json`;
  const temporary = `${file}.${process.pid}.${randomBytes(8).toString("hex")}.tmp`;
  let descriptor;
  try {
    const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0);
    descriptor = openSync(temporary, flags, 0o600);
    writeFileSync(descriptor, JSON.stringify({ nonce, expiresAt: now + MANUAL_UPDATE_APPROVAL_TTL_MS, version }));
    fsyncSync(descriptor);
    closeSync(descriptor);
    descriptor = undefined;
    renameSync(temporary, file);
    const approval = lstatSync(file);
    if (!approval.isFile() || approval.isSymbolicLink()
      || (uid !== null && approval.uid !== uid) || (approval.mode & 0o077) !== 0) {
      unlinkSync(file);
      throw new Error("Fichier d'autorisation OWNER non sécurisé.");
    }
    return nonce;
  } catch (error) {
    if (descriptor !== undefined) {
      try { closeSync(descriptor); } catch {}
    }
    try { unlinkSync(temporary); } catch {}
    throw error;
  }
}

/** Detached launch. A short-lived, one-use OWNER nonce is required by the VPS script. */
export function launchUpdate(spawnFn = spawn, version = null, { dataDir = DATA() } = {}) {
  const safeVersion = version == null ? null : parseVersionTag(version);
  if (version != null && !safeVersion) throw new Error("Version de mise à jour refusée.");
  const nonce = writeManualUpdateApproval({ dir: dataDir, version: safeVersion });
  // Commande et chemin fixes : aucun argument ou chemin du script ne provient de la requête.
  const args = safeVersion ? [UPDATE_SCRIPT_PATH, safeVersion] : [UPDATE_SCRIPT_PATH];
  const env = { ...cleanUpdateEnv(), FWU_MANUAL_UPDATE_NONCE: nonce };
  // Tout ce que le script écrit avant d'ouvrir son propre journal (refus, verrou, erreur
  // Bash) va dans maj.log, lu par /maj etat : un arrêt n'est plus jamais silencieux.
  let output = null;
  try { output = openSync(`${dataDir}/maj.log`, constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND | (constants.O_NOFOLLOW ?? 0), 0o600); } catch { output = null; }
  try {
    const stdio = output === null ? "ignore" : ["ignore", output, output];
    const child = spawnFn("/usr/bin/bash", args, { detached: true, stdio, env });
    child.unref?.();
  } finally {
    if (output !== null) { try { closeSync(output); } catch {} }
  }
}

export const LAUNCH_CHECK_MS = 45_000;

/**
 * Pur : le script a-t-il donné signe de vie depuis le lancement ? Il écrit son état
 * (en cours, échec, terminé) dès qu'il démarre vraiment ; un état plus ancien veut dire
 * qu'il s'est arrêté avant.
 */
export function updateStartedSince(status, launchedAtMs) {
  return Boolean(status) && Number(status.at ?? 0) * 1000 >= Math.floor(launchedAtMs / 1000) * 1000;
}

function statusText(status) {
  if (!status) return "Aucune mise à jour lancée pour l'instant.";
  const when = `<t:${status.at}:R>`;
  return { running: `⏳ En cours : **${status.step}** (${when})`, done: `✅ ${status.step} (${when})`, failed: `❌ Échec : ${status.step} (${when})` }[status.state] ?? `État : ${status.state}`;
}

export async function handleSelfUpdateInteraction(interaction, { spawnFn = spawn, dataDir = DATA(), scriptExists = existsSync, launchCheckMs = LAUNCH_CHECK_MS } = {}) {
  if (!interaction.isChatInputCommand?.() || !SELF_UPDATE_COMMANDS.has(interaction.commandName)) return false;
  const ownerId = parsePndOwnerId(process.env.PND_OWNER_DISCORD_ID);
  if (!ownerId || interaction.user.id !== ownerId) {
    await interaction.reply({ content: "⛔ Seul l'OWNER peut mettre les bots à jour.", ephemeral: true });
    return true;
  }
  const sub = interaction.options.getSubcommand();
  const status = readUpdateStatus(dataDir);
  if (sub === "etat") {
    const log = readUpdateLog(dataDir);
    const installed = readInstalledVersion(dataDir);
    await interaction.reply({ content: `Version installée : **${installed ?? "inconnue"}**\n${statusText(status)}${log ? `\n\`\`\`\n${log.replace(/`/g, "'")}\n\`\`\`` : ""}`.slice(0, 1990), ephemeral: true, allowedMentions: { parse: [] } });
    return true;
  }
  if (!scriptExists(UPDATE_SCRIPT_PATH)) {
    await interaction.reply({ content: "❌ Le script de mise à jour n'est pas encore installé sur le VPS. Fais une dernière mise à jour depuis un ordinateur (script de mise à jour complète) et colle le jeton GitHub quand il est demandé.", ephemeral: true });
    return true;
  }
  if (!canStartUpdate(status)) {
    await interaction.reply({ content: `⏳ Une mise à jour est déjà en cours : ${status.step}. Suis-la avec \`/maj etat\`.`, ephemeral: true });
    return true;
  }
  const rawVersion = interaction.options.getString?.("version") ?? null;
  const version = rawVersion ? parseVersionTag(rawVersion) : null;
  if (rawVersion && !version) {
    await interaction.reply({ content: "❌ Version illisible. Exemple : `v1.2.0`. Laisse vide pour la dernière version publiée.", ephemeral: true });
    return true;
  }
  const launchedAt = Date.now();
  launchUpdate(spawnFn, version, { dataDir });
  const target = version ? `la version **${version}**` : "la dernière version publiée (ou main s'il n'y en a pas encore)";
  await interaction.reply({ content: `🚀 Mise à jour lancée vers ${target} : le bot principal et le site, puis les 4 autres bots (10 à 30 min). Les bots vont redémarrer chacun leur tour : c'est normal.\nSuis l'avancement avec \`/maj etat\`. Je t'enverrai le résultat en message privé.`, ephemeral: true });
  const check = async () => {
    const after = readUpdateStatus(dataDir);
    if (updateStartedSince(after, launchedAt) && after.state !== "failed") return;
    const log = readUpdateLog(dataDir, 8);
    const reason = updateStartedSince(after, launchedAt) ? `❌ La mise à jour s'est arrêtée : ${after.step}` : "⚠️ Le script de mise à jour n'a pas démarré (aucun état écrit).";
    if (typeof interaction.followUp !== "function") return;
    await interaction.followUp({ content: `${reason}${log ? `\n\`\`\`\n${log.replace(/`/g, "'")}\n\`\`\`` : ""}`.slice(0, 1990), ephemeral: true, allowedMentions: { parse: [] } }).catch(() => {});
  };
  const timer = setTimeout(() => { void check(); }, launchCheckMs);
  timer.unref?.();
  return true;
}

/** At startup: DM the OWNER once with the result of the last finished update. */
export async function announceUpdateResult(client, dir = DATA()) {
  const status = readUpdateStatus(dir);
  if (!status || status.state === "running" || status.announced) return false;
  const ownerId = parsePndOwnerId(process.env.PND_OWNER_DISCORD_ID);
  if (!ownerId) return false;
  try { writeFileSync(`${dir}/maj-status.json`, JSON.stringify({ ...status, announced: true })); } catch { return false; }
  const user = await client.users.fetch(ownerId).catch(() => null);
  await user?.send(status.state === "done" ? `✅ Mise à jour terminée : ${status.step}. Ferme et rouvre Discord pour voir les nouvelles commandes.` : `❌ Mise à jour échouée : ${status.step}\nDétails : \`/maj etat\`.`).catch(() => {});
  return true;
}

/**
 * Planificateur historique conservé pour compatibilité/test, mais désactivé par défaut.
 * Le runtime ne le démarre plus : les mises à jour automatiques quotidiennes sont interdites.
 * La commande /maj reste la seule voie de mise à jour et exige l'identité OWNER.
 * Pour des tests isolés uniquement, FWU_AUTO_UPDATE=on permet d'exercer le calcul d'échéance.
 */
export const AUTO_UPDATE_DEFAULT_HOUR = 8;
export const AUTO_UPDATE_CATCH_UP_HOURS = 4;

/** Heure configurée, ou 8 si la valeur n'est pas un entier 0..23 écrit en chiffres (« 8abc » refusé). */
export function parseAutoUpdateHour(value) {
  const text = String(value ?? "").trim();
  if (!/^\d{1,2}$/.test(text)) return AUTO_UPDATE_DEFAULT_HOUR;
  const hour = Number(text);
  return hour <= 23 ? hour : AUTO_UPDATE_DEFAULT_HOUR;
}

function parisParts(date) {
  const parts = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const get = (type) => parts.find((p) => p.type === type)?.value;
  return { day: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) };
}

/** Automatic deployments are disabled. Only an explicit OWNER /maj action may launch an update. */
export function autoUpdateDue() {
  return false;
}

/** Legacy compatibility shim: the scheduler is deliberately inert, even if FWU_AUTO_UPDATE=on. */
export function startAutoUpdate() {
  return { tick: () => false, stop: () => {} };
}
