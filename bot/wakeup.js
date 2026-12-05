import { ChannelType, PermissionFlagsBits } from "discord.js";

/**
 * WAKEUP: walk a connected member through every eligible public voice channel.
 *
 * This module holds the pure/testable parts (channel selection, message
 * sanitising, cooldown/locks, the move loop). Authorisation and Discord
 * response handling stay in voice-commands.js.
 */

export const WAKEUP_MAX_CHANNELS = 50;
export const WAKEUP_MESSAGE_MAX = 300;
const DEFAULT_STEP_DELAY_MS = 1500;
const DEFAULT_COOLDOWN_MS = 60_000;

const clampMs = (raw, fallback, max) => {
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? Math.min(value, max) : fallback;
};
export const wakeupStepDelayMs = () =>
  clampMs(process.env.PND_WAKEUP_STEP_DELAY_MS, DEFAULT_STEP_DELAY_MS, 10_000);
export const wakeupCooldownMs = () =>
  clampMs(process.env.PND_WAKEUP_COOLDOWN_MS, DEFAULT_COOLDOWN_MS, 3_600_000);

/**
 * Intensité : nombre de salons du parcours et rythme. « forte » (tous les salons) est le choix par défaut ;
 * le délai de base (PND_WAKEUP_STEP_DELAY_MS) est multiplié par le facteur.
 */
export const WAKEUP_INTENSITIES = Object.freeze({
  douce: Object.freeze({ label: "douce", maxChannels: 3, delayFactor: 2 }),
  normale: Object.freeze({ label: "normale", maxChannels: 8, delayFactor: 1 }),
  forte: Object.freeze({ label: "forte", maxChannels: WAKEUP_MAX_CHANNELS, delayFactor: 0.6 }),
});
// Par défaut (décision OWNER du 05/12) : tous les salons vocaux, du haut vers le bas.
export const DEFAULT_WAKEUP_INTENSITY = "forte";

/** Nom d'intensité reconnu (sans accent ni casse) ou null. */
export function parseWakeupIntensity(value) {
  const key = String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
  return Object.hasOwn(WAKEUP_INTENSITIES, key) ? key : null;
}

/** Réglage complet d'une intensité (valeur inconnue = normale). */
export function wakeupIntensity(value) {
  const key = parseWakeupIntensity(value) ?? DEFAULT_WAKEUP_INTENSITY;
  const preset = WAKEUP_INTENSITIES[key];
  return { ...preset, stepDelayMs: Math.round(wakeupStepDelayMs() * preset.delayFactor) };
}

const SNOWFLAKE = /^\d{5,25}$/;

/** Configured channel ids (preferred) from the guild settings; invalid values are ignored. */
export function normalizeWakeupConfig(settings) {
  const raw = settings?.wakeup ?? {};
  const id = (value) =>
    typeof value === "string" && SNOWFLAKE.test(value.trim())
      ? value.trim()
      : null;
  return {
    // Salon « rejoindre pour créer » des vocaux temporaires : jamais dans le parcours.
    hubChannelId: id(settings?.tempVoice?.hubChannelId),
    ownerChannelId: id(raw.ownerChannelId),
    waitingChannelId: id(raw.waitingChannelId),
    excludedChannelIds: new Set(
      (Array.isArray(raw.excludedChannelIds) ? raw.excludedChannelIds : [])
        .map(id)
        .filter(Boolean),
    ),
    // "Public" also means open to the ordinary members' role(s): servers that hide
    // channels from @everyone until verification give access through these roles.
    publicRoleIds: [...new Set([
      id(settings?.verification?.roleId),
      ...(Array.isArray(settings?.automation?.autoRoleIds) ? settings.automation.autoRoleIds.map(id) : []),
    ].filter(Boolean))],
  };
}

function normalizedName(name) {
  return String(name ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Controlled name fallback, used only for a slot whose id is NOT configured:
 * a channel named "Owner" (the staff room) or a waiting room ("attente", "waiting").
 */
export function isReservedByName(channel, config) {
  const name = normalizedName(channel?.name);
  if (!config.ownerChannelId && /\bowner\b/.test(name)) return true;
  if (!config.waitingChannelId && /\b(attente|waiting)\b/.test(name))
    return true;
  // Salons « rejoindre pour créer » d'autres bots (le nôtre est exclu par son id).
  if (/\b(join (2|to) create|rejoindre pour creer|creer (un|ton|ta|son) (vocal|salon|voc))\b/.test(name)) return true;
  return false;
}

function hasAll(permissions, flags) {
  return Boolean(permissions) && flags.every((flag) => permissions.has(flag));
}

/** Ordre affiché par Discord : salons hors catégorie en haut, puis catégorie par catégorie, de haut en bas. */
function displayOrder(guild, channel) {
  const position = (item) => item?.rawPosition ?? item?.position ?? 0;
  const parent = channel.parentId ? guild.channels?.cache?.get?.(channel.parentId) ?? null : null;
  return [channel.parentId ? 1 : 0, parent ? position(parent) : 0, String(channel.parentId ?? ""), position(channel)];
}

function compareDisplayOrder(guild) {
  return (a, b) => {
    const left = displayOrder(guild, a);
    const right = displayOrder(guild, b);
    for (let i = 0; i < left.length; i += 1) {
      if (left[i] < right[i]) return -1;
      if (left[i] > right[i]) return 1;
    }
    return String(a.id).localeCompare(String(b.id));
  };
}

/**
 * Parcours = tous les salons vocaux du serveur, du haut vers le bas, que la cible peut voir et
 * rejoindre et où le bot peut déplacer des membres. Exclus : salon de départ, « rejoindre pour
 * créer », vocaux temporaires (skipChannelIds), salons privatisés en cours, AFK, Owner, attente
 * et salons exclus dans la configuration.
 */
export function eligibleWakeupChannels({ guild, target, bot, config, maxChannels = WAKEUP_MAX_CHANNELS, skipChannelIds = [] }) {
  const reserved = new Set(
    [
      config.hubChannelId,
      config.ownerChannelId,
      config.waitingChannelId,
      guild.afkChannelId,
      target?.voice?.channelId,
      ...config.excludedChannelIds,
      ...skipChannelIds,
    ].filter(Boolean),
  );
  const channels = [...(guild.channels?.cache?.values?.() ?? [])]
    .filter((channel) => channel?.type === ChannelType.GuildVoice)
    .filter((channel) => !reserved.has(channel.id))
    .filter((channel) => !isReservedByName(channel, config))
    .filter((channel) =>
      hasAll(channel.permissionsFor?.(target), [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.Connect,
      ]),
    )
    .filter((channel) =>
      hasAll(channel.permissionsFor?.(bot), [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.Connect,
        PermissionFlagsBits.MoveMembers,
      ]),
    );
  channels.sort(compareDisplayOrder(guild));
  const limit = Math.max(1, Math.min(WAKEUP_MAX_CHANNELS, Math.floor(Number(maxChannels) || WAKEUP_MAX_CHANNELS)));
  return channels.slice(0, limit);
}

/** The optional custom message can never ping anyone: mass mentions and user/role mentions are neutralised. */
export function sanitizeWakeupMessage(value) {
  return String(value ?? "")
    .replace(/<@[!&]?\d+>/g, "")
    .replace(/<#\d+>/g, "")
    .replace(/@(everyone|here)/gi, "@​$1")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, WAKEUP_MESSAGE_MAX);
}

export function buildWakeupDirectMessage(actorId, targetId, announcement) {
  const base = `Réveille-toi, <@${targetId}> ! C'est <@${actorId}> qui te cherche.`;
  return announcement ? `${base}\n> ${announcement}` : base;
}

// --- cooldown and concurrency -------------------------------------------------

const lastFinishedAt = new Map();
const activeKeys = new Set();

export function resetWakeupState() {
  lastFinishedAt.clear();
  activeKeys.clear();
}

/**
 * Claims the right to run one sequence. Refuses while the same actor or the same
 * target is already being processed, and during the actor's cooldown.
 * Call release() exactly once when the sequence ends (success or failure).
 */
export function claimWakeup(guildId, actorId, targetId, now = Date.now()) {
  const actorKey = `${guildId}:actor:${actorId}`;
  const targetKey = `${guildId}:target:${targetId}`;
  if (activeKeys.has(actorKey))
    return {
      ok: false,
      reason: "Un WAKEUP est déjà en cours de ta part. Attends sa fin.",
    };
  if (activeKeys.has(targetKey))
    return {
      ok: false,
      reason: "Un WAKEUP est déjà en cours sur cette personne.",
    };
  const cooldown = wakeupCooldownMs();
  const last = lastFinishedAt.get(actorKey);
  if (last !== undefined && now - last < cooldown) {
    const seconds = Math.max(1, Math.ceil((cooldown - (now - last)) / 1000));
    return {
      ok: false,
      reason: `WAKEUP est en recharge : réessaie dans ${seconds} s.`,
    };
  }
  activeKeys.add(actorKey);
  activeKeys.add(targetKey);
  let released = false;
  return {
    ok: true,
    release(finishedAt = Date.now()) {
      if (released) return;
      released = true;
      activeKeys.delete(actorKey);
      activeKeys.delete(targetKey);
      lastFinishedAt.set(actorKey, finishedAt);
    },
  };
}

// --- the sequence -------------------------------------------------------------

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Moves the target through each channel once, in order. A failed move or a
 * closed DM never stops the sequence.
 * V2 : a single DM at the start (no longer one per channel), then the member is
 * brought back to the channel they were in; `dryRun` (=wakeup test) only lists the
 * route, without moving or messaging anyone.
 *
 * @returns {{ total:number, visited:number, failures:{channel:string, reason:string}[], dmFailed:number, stopped:string|null, returned:boolean, route:string[], dryRun:boolean }}
 */
export async function runWakeupSequence({
  target,
  actorId,
  channels,
  announcement = "",
  reason = "WAKEUP",
  sleep = defaultSleep,
  stepDelayMs = wakeupStepDelayMs(),
  dryRun = false,
  intensity = null,
}) {
  const summary = {
    intensity,
    total: channels.length,
    visited: 0,
    failures: [],
    dmFailed: 0,
    stopped: null,
    returned: false,
    route: channels.map((channel) => channel.name),
    dryRun,
  };
  if (dryRun) return summary;
  const origin = target.voice?.channel ?? target.voice?.channelId ?? null;
  const originId = typeof origin === "string" ? origin : origin?.id ?? null;
  try {
    await target.send({
      content: buildWakeupDirectMessage(actorId, target.id, announcement),
      allowedMentions: { parse: [] },
    });
  } catch {
    summary.dmFailed += 1;
  }
  for (const [index, channel] of channels.entries()) {
    if (!target.voice?.channelId) {
      summary.stopped = "la personne a quitté le vocal";
      break;
    }
    try {
      await target.voice.setChannel(
        channel,
        `${reason} (${index + 1}/${channels.length})`,
      );
    } catch (error) {
      summary.failures.push({
        channel: channel.name,
        reason:
          error instanceof Error
            ? error.message.slice(0, 120)
            : "déplacement refusé",
      });
      continue;
    }
    summary.visited += 1;
    if (stepDelayMs > 0 && index < channels.length - 1)
      await sleep(stepDelayMs);
  }
  // Retour au salon d'origine (si la personne est encore connectée et pas déjà dedans).
  if (origin && target.voice?.channelId && target.voice.channelId !== originId) {
    try {
      await target.voice.setChannel(origin, `${reason} : retour au salon d'origine`);
      summary.returned = true;
    } catch {
      summary.returned = false;
    }
  } else if (origin && target.voice?.channelId === originId) {
    summary.returned = true;
  }
  return summary;
}

/** Final text used to edit the original reply: counts only, no status message under the panel. */
export function formatWakeupSummary(targetId, summary) {
  if (summary.dryRun) {
    return `🧪 **WAKEUP — Simulation** pour <@${targetId}> (personne n'est déplacé)${summary.intensity ? `, intensité ${summary.intensity}` : ""} : ${summary.total} salon(s)\n${summary.route.slice(0, 25).map((name, i) => `${i + 1}. ${name}`).join("\n")}\nPuis retour au salon d'origine.`;
  }
  const lines = [
    `⏰ **WAKEUP** terminé pour <@${targetId}> : **${summary.visited}/${summary.total}** salon(s) visité(s)${summary.intensity ? ` (intensité ${summary.intensity})` : ""}.`,
  ];
  if (summary.failures.length) {
    const shown = summary.failures
      .slice(0, 5)
      .map((failure) => `• ${failure.channel} — ${failure.reason}`);
    lines.push(
      `⚠️ ${summary.failures.length} déplacement(s) en échec :\n${shown.join("\n")}${summary.failures.length > 5 ? `\n• … et ${summary.failures.length - 5} autre(s)` : ""}`,
    );
  }
  if (summary.dmFailed)
    lines.push("✉️ MP non reçu (messages privés fermés).");
  if (summary.returned) lines.push("↩️ Retour au salon d'origine effectué.");
  if (summary.stopped)
    lines.push(`⏹️ Séquence interrompue : ${summary.stopped}.`);
  return lines.join("\n");
}
