// Surveillance externe : un POST JSON signé, depuis le processus qui publie les journaux
// (PRIME), vers un webhook configuré uniquement par l'environnement.
// Sans URL ou sans secret, le module ne fait rien : le bot continue normalement.
// Aucun battement de cœur : chaque POST réveille une automatisation.
// Un échec réseau ne remonte jamais dans le journal (pas de boucle d'erreur).
import { createHash, createHmac, randomBytes } from "node:crypto";

const BOT_TOKEN = /\b[MNO][A-Za-z\d_-]{23,25}\.[A-Za-z\d_-]{6}\.[A-Za-z\d_-]{27,38}\b/;
const BLOCKED_CATEGORIES = new Set(["economy", "casino", "games", "music", "ai", "tickets", "recruitment", "social", "events"]);
const URGENT_BOTS = new Set(["guard", "fwu", "primary", "suckme"]);
const SNOWFLAKE = /^\d{17,20}$/;
const GUILD_ID = /^\d{5,25}$/;

export const URGENT_WINDOW_MS = 60_000;
export const IMPORTANT_WINDOW_MS = 10 * 60_000;
export const MAX_SENDS_PER_MINUTE = 30;
export const QUEUE_MAX = 500;
export const REQUEST_TIMEOUT_MS = 5_000;
/** Premier essai immédiat, puis deux relances. Au-delà, l'événement est abandonné. */
export const RETRY_DELAYS_MS = Object.freeze([2_000, 10_000]);

const FLEET_LABELS = Object.freeze({
  GUARD: "guard",
  FDPDLAVOC: "fdpdlavoc",
  "SUCK ME": "suckme",
  "LE FISC": "fisc",
  "Invest +": "investplus",
  "Bot principal": "fwu",
});

/**
 * Gravité Vigie de départ. `info` n'est pas envoyé seul : un seuil peut le promouvoir
 * (phishing, modifications de rôle ou de salon). Absent de cette table = pas envoyé.
 */
const BASE_SEVERITY = Object.freeze({
  antinuke: "urgent",
  antinuke_strip: "urgent",
  raid_on: "urgent",
  raid: "urgent",
  guild_guard_raid: "urgent",
  tier0_loop_stopped: "urgent",
  tier0_revert_failed: "urgent",
  tier0_kick: "urgent",
  owner_shield_blocked: "urgent",
  permission_drift: "urgent",
  bot_added: "urgent",
  token_leak: "urgent",
  blr_grant_attempt: "urgent",
  guild_owner_changed: "urgent",
  guild_mfa_disabled: "urgent",
  guild_verification_lowered: "urgent",
  relay_takeover: "urgent",
  fleet_bot_stopped: "urgent",
  shared_db_down: "urgent",
  protection_down: "urgent",
  manual_role_suspended: "urgent",
  trap_caught: "important",
  tier0_reverted: "important",
  manual_role_reverted: "important",
  manual_role_revert_failed: "important",
  webhook_created: "important",
  integration_changed: "important",
  fleet_bot_waiting: "important",
  fleet_bot_not_started: "important",
  fleet_bot_down: "important",
  flow_joins_abnormal: "important",
  flow_leaves_abnormal: "important",
  ban_evader_suspected: "important",
  alt_suspect: "important",
  staff_abuse: "important",
  vps_health_warning: "important",
  central_log_error: "important",
  logs_hub_incomplete: "important",
  log_relay_error: "important",
  repeated_errors: "important",
  mfa_not_required: "important",
  guild_not_allowed: "important",
  guild_blocked: "important",
  blr_blocked: "important",
  hierarchy_refused: "important",
  relay_released: "important",
  dangerous_permission: "important",
  acl_risky_overwrite: "important",
  phishing_quarantine: "info",
  role_updated: "info",
  channel_overwrite: "info",
});

const SOURCE_SEVERITY = Object.freeze({
  urgent: "critical",
  important: "warning",
  info: "info",
});

export function payloadLeaks(text) {
  const value = String(text ?? "");
  return BOT_TOKEN.test(value) || /\/api\/webhooks\//i.test(value);
}

function textContains(haystack, needle) {
  return Boolean(needle) && String(haystack).split(String(needle)).length > 1;
}

export function signBody(secret, rawBody) {
  return `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`;
}

/** null = module muet. Rien n'est lu dans le dépôt. */
export function readVigieConfig(env = process.env) {
  const url = String(env.VIGIE_WEBHOOK_URL ?? "").trim();
  const secret = String(env.VIGIE_WEBHOOK_SECRET ?? "").trim();
  if (!url || !secret || !/^https:\/\/\S+$/i.test(url)) return null;
  const auth = String(env.VIGIE_WEBHOOK_AUTH ?? "signature").trim().toLowerCase();
  const header = String(env.VIGIE_WEBHOOK_SIGNATURE_HEADER ?? "").trim();
  return {
    url,
    secret,
    mode: auth === "bearer" ? "bearer" : "signature",
    signatureHeader: /^[A-Za-z0-9-]{1,64}$/.test(header) ? header : "X-Hub-Signature-256",
  };
}

function embedText(embed) {
  return [embed?.title, embed?.description, ...(embed?.fields ?? []).map((field) => `${field?.name ?? ""} ${field?.value ?? ""}`), embed?.footer?.text]
    .filter(Boolean)
    .join("\n");
}

function snowflake(value) {
  const match = String(value ?? "").match(/<@!?(\d{17,20})>/);
  if (match) return match[1];
  return SNOWFLAKE.test(String(value ?? "")) ? String(value) : null;
}

function fieldValue(embed, name) {
  return (embed?.fields ?? []).find((field) => field?.name === name)?.value ?? "";
}

function actorIdOf(embed) {
  const fromField = snowflake(fieldValue(embed, "Acteur"));
  if (fromField && !/automatique/i.test(fieldValue(embed, "Acteur"))) return fromField;
  const text = embedText(embed);
  return text.match(/Auteur\s*:\s*<@!?(\d{17,20})>/i)?.[1]
    ?? text.match(/\bpar\s+<@!?(\d{17,20})>/i)?.[1]
    ?? fromField;
}

function targetIdOf(embed) {
  const fromField = snowflake(fieldValue(embed, "Cible"));
  if (fromField) return fromField;
  const text = String(embed?.description ?? "");
  return text.match(/Membre protégé(?: expulsé)?\s*:\s*<@!?(\d{17,20})>/i)?.[1]
    ?? text.match(/\b(?:Cible|Membre)\s*:\s*<@!?(\d{17,20})>/i)?.[1]
    ?? null;
}

function caseNumberOf(embed) {
  const match = `${fieldValue(embed, "Dossier")}\n${embed?.description ?? ""}`.match(/#(\d{1,8})\b/);
  return match ? Number(match[1]) : null;
}

function discordLink(embed) {
  const match = embedText(embed).match(/https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/[^\s)<]+/);
  return match ? match[0].slice(0, 300) : null;
}

function sanitizeSummary(text) {
  return String(text ?? "")
    .replace(/\*\*([^*]+)\*\*/g, (full, inner) => (/[A-Za-zÀ-ÿ]/.test(inner) && !/^\d+$/.test(inner) ? "" : full))
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "")
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}

function firstSummary(embed) {
  const line = String(embed?.description ?? "")
    .split("\n")
    .map((item) => item.trim())
    .find((item) => item && !/^Serveur source\s*:/i.test(item));
  return sanitizeSummary(line ?? "");
}

function typedAction(embed) {
  const match = String(embed?.footer?.text ?? "").match(/Journal typé • ([a-z0-9_]+) • ([a-z][a-z0-9_]{1,40})/);
  return match ? { category: match[1], action: match[2] } : null;
}

function fleetBot(label) {
  return FLEET_LABELS[String(label ?? "").trim()] ?? null;
}

function rawType(embed) {
  const title = String(embed?.title ?? "").trim();
  const description = String(embed?.description ?? "");
  const fleetDown = title.match(/^🔴 (.+) hors ligne$/);
  if (fleetDown) return { type: "fleet_bot_down", bot: fleetBot(fleetDown[1]) };
  const fleetWait = title.match(/^⏳ (.+) en attente de connexion$/);
  if (fleetWait) return { type: "fleet_bot_waiting", bot: fleetBot(fleetWait[1]) };
  const fleetStopped = title.match(/^⛔ (.+) arrêté définitivement$/);
  if (fleetStopped) return { type: "fleet_bot_stopped", bot: fleetBot(fleetStopped[1]) };
  const fleetIdle = title.match(/^🟠 (.+) installé mais arrêté$/);
  if (fleetIdle) return { type: "fleet_bot_not_started", bot: fleetBot(fleetIdle[1]) };
  const relayOn = title.match(/^🛟 Relais : (.+) hors ligne$/);
  if (relayOn) return { type: "relay_takeover", bot: fleetBot(relayOn[1]) };
  const relayOff = title.match(/^✅ Relais terminé : (.+) est revenu$/);
  if (relayOff) return { type: "relay_released", bot: fleetBot(relayOff[1]) };
  if (/Rôle 0 % — annulation suspendue/.test(title)) return { type: "tier0_loop_stopped" };
  if (/Rôle 0 % — .+ impossible à annuler/.test(title)) return { type: "tier0_revert_failed" };
  if (/Rôle 0 % — expulsion$/.test(title)) return { type: "tier0_kick" };
  if (/Rôle 0 % — .+ annulé$/.test(title)) return { type: "tier0_reverted" };
  if (/Rôles — annulations suspendues/.test(title)) return { type: "manual_role_suspended" };
  if (/Rôles — annulation impossible/.test(title)) return { type: "manual_role_revert_failed" };
  if (/Rôles — changement manuel annulé/.test(title)) return { type: "manual_role_reverted" };
  if (title === "🚨 Permission dangereuse accordée") return { type: "dangerous_permission" };
  if (title === "🚨 ACL risquée sur un salon") return { type: "acl_risky_overwrite" };
  if (title === "⚙️ Serveur modifié") {
    if (/Propriété transférée/.test(description)) return { type: "guild_owner_changed" };
    const mfa = description.match(/2FA modération\s*:\s*(\d+)\s*→\s*(\d+)/);
    if (mfa && Number(mfa[2]) === 0 && Number(mfa[1]) > 0) return { type: "guild_mfa_disabled" };
    const verification = description.match(/Niveau de vérification\s*:\s*(\d+)\s*→\s*(\d+)/);
    if (verification && Number(verification[2]) < Number(verification[1])) return { type: "guild_verification_lowered" };
    return null;
  }
  if (title === "🚨 Anti-nuke — attaque bloquée") return { type: "antinuke" };
  if (title === "📈 Arrivées anormales") return { type: "flow_joins_abnormal" };
  if (title === "📉 Départs anormaux") return { type: "flow_leaves_abnormal" };
  if (title === "🚩 Contournement de ban possible") return { type: "ban_evader_suspected" };
  if (title === "🎣 Phishing : auteur en quarantaine") return { type: "phishing_quarantine" };
  if (title === "🔌 Intégrations du serveur modifiées") return { type: "integration_changed" };
  if (title === "🚨 GuildGuard — rafale détectée") return { type: "guild_guard_raid" };
  if (title === "🚨 Alerte d'abus du staff") return { type: "staff_abuse" };
  if (title.startsWith("⚠️ VPS")) return { type: "vps_health_warning" };
  if (title === "✏️ Rôle modifié") return { type: "role_updated" };
  if (/^🔐 Permissions d['’]un salon modifiées$/.test(title)) return { type: "channel_overwrite" };
  if (title === "OWNER protégé : action bloquée") return { type: "owner_shield_blocked" };
  if (title.startsWith("BLR : attribution")) return { type: "blr_blocked" };
  if (title.startsWith("Hiérarchie : action refusée")) return { type: "hierarchy_refused" };
  return null;
}

function profileId(value, fallback) {
  const raw = String(value ?? fallback ?? "fwu").trim().toLowerCase();
  return /^[a-z][a-z0-9_]{0,31}$/.test(raw) ? raw : "fwu";
}

function refineSeverity(type, severity, embed, bot) {
  const text = embedText(embed);
  if (type === "fleet_bot_down" || type === "fleet_bot_stopped" || type === "fleet_bot_not_started") {
    return URGENT_BOTS.has(bot) ? "urgent" : severity;
  }
  if ((type === "dangerous_permission" || type === "acl_risky_overwrite") && (/@everyone/.test(text) || /Administrateur/.test(text))) return "urgent";
  if (type === "webhook_created" && /verrou/i.test(text)) return "urgent";
  if (type === "vps_health_warning" && /500\s*Mo/i.test(text)) return "urgent";
  return severity;
}

/**
 * null = ne pas envoyer. Liste d'autorisation : un type nouveau ne sort pas tout seul.
 * Ne copie ni contenu de message, ni secret, ni pseudonyme.
 */
export function classify(embed, meta = {}, now = Date.now()) {
  if (!embed || !GUILD_ID.test(String(meta.guildId ?? ""))) return null;
  if (payloadLeaks(embedText(embed))) return null;
  const typed = typedAction(embed);
  const raw = typed ? null : rawType(embed);
  const type = typed?.action ?? raw?.type ?? null;
  if (!type || !Object.hasOwn(BASE_SEVERITY, type)) return null;
  const category = typed?.category ?? meta.category ?? "security";
  const bot = profileId(raw?.bot ?? meta.sourceProfile, "fwu");
  const severity = refineSeverity(type, BASE_SEVERITY[type], embed, bot);
  // Une catégorie hors surveillance ne sort pas, sauf une alerte déjà classée urgente.
  if (BLOCKED_CATEGORIES.has(category) && severity !== "urgent") return null;
  const actor = actorIdOf(embed);
  const target = targetIdOf(embed);
  const summary = firstSummary(embed) || sanitizeSummary(String(embed?.title ?? type));
  const link = discordLink(embed);
  const title = sanitizeSummary(embed?.title ?? type).slice(0, 200);
  const event = {
    type,
    severity,
    source_severity: SOURCE_SEVERITY[severity] ?? null,
    category,
    bot,
    guild_id: String(meta.guildId),
    actor_id: actor,
    target_id: target,
    case_number: caseNumberOf(embed),
    title,
    summary,
    link,
    occurred_at: occurredAt(embed, now),
  };
  event.dedup_key = [type, event.guild_id, bot, actor ?? "-", target ?? "-"].join(":");
  if (payloadLeaks([title, summary, link, event.dedup_key].join("\n"))) return null;
  return event;
}

function occurredAt(embed, now) {
  const parsed = Date.parse(embed?.timestamp ?? "");
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : new Date(now).toISOString();
}

function buildPayload(event, count, now, salt) {
  const sentAt = new Date(now).toISOString();
  return {
    schema: 1,
    id: createHash("sha256").update([event.dedup_key, event.occurred_at, String(count), salt].join("|")).digest("hex").slice(0, 32),
    dedup_key: event.dedup_key,
    type: event.type,
    severity: event.severity,
    source_severity: event.source_severity,
    category: event.category,
    bot: event.bot,
    guild_id: event.guild_id,
    actor_id: event.actor_id,
    target_id: event.target_id,
    case_number: event.case_number,
    title: event.title,
    summary: event.summary,
    link: event.link,
    count,
    occurred_at: event.occurred_at,
    sent_at: sentAt,
  };
}

export function createVigieForwarder({
  env = process.env,
  fetch: fetchImpl = globalThis.fetch,
  now = () => Date.now(),
  schedule = (fn, ms) => {
    const timer = setTimeout(fn, ms);
    timer.unref?.();
    return timer;
  },
  random = () => randomBytes(4).toString("hex"),
} = {}) {
  const config = readVigieConfig(env);
  const windows = new Map();
  const history = [];
  const queue = [];
  const sentAt = [];
  let pumping = false;
  let overflow = 0;
  let overflowTimer = null;

  function remember(event) {
    history.push({ type: event.type, guild_id: event.guild_id, actor_id: event.actor_id, at: now() });
    const cutoff = now() - 30 * 60_000;
    while (history.length > 400 || (history.length && history[0].at < cutoff)) history.shift();
  }

  function countRecent(event, ms, sameActor = false) {
    const t = now();
    return history.filter((row) => row.type === event.type && row.guild_id === event.guild_id && t - row.at < ms && (!sameActor || (event.actor_id && row.actor_id === event.actor_id))).length;
  }

  function applyThresholds(event) {
    if (event.type === "phishing_quarantine" || event.type === "trap_caught" || event.type === "tier0_reverted" || event.type === "role_updated" || event.type === "channel_overwrite") remember(event);
    if (event.type === "phishing_quarantine") {
      const n = countRecent(event, 30 * 60_000);
      if (n !== 3) return null;
      return { ...event, severity: "urgent", source_severity: "critical", openingCount: n };
    }
    if (event.type === "role_updated" || event.type === "channel_overwrite") {
      const n = countRecent(event, 10 * 60_000);
      if (n !== 5) return null;
      return { ...event, severity: "important", source_severity: "warning", openingCount: n, dedup_key: `${event.type}:${event.guild_id}:${event.bot}:-:-` };
    }
    if (event.type === "trap_caught" && countRecent(event, 10 * 60_000) >= 3) {
      return { ...event, severity: "urgent", source_severity: "critical" };
    }
    if (event.type === "tier0_reverted" && countRecent(event, 5 * 60_000, true) >= 3) {
      return { ...event, severity: "urgent", source_severity: "critical" };
    }
    if (event.severity === "info") return null;
    return event;
  }

  function post(payload) {
    if (!config || !payload) return;
    if (queue.length >= QUEUE_MAX) {
      overflow += Number(payload.count) || 1;
      armOverflow();
      return;
    }
    queue.push(payload);
    pump();
  }

  function dispatch(event, count) {
    const t = now();
    while (sentAt.length && t - sentAt[0] >= 60_000) sentAt.shift();
    if (sentAt.length >= MAX_SENDS_PER_MINUTE) {
      overflow += count;
      armOverflow();
      return;
    }
    sentAt.push(t);
    post(buildPayload(event, count, t, random()));
  }

  function armOverflow() {
    if (overflowTimer) return;
    overflowTimer = schedule(() => {
      overflowTimer = null;
      const n = overflow;
      overflow = 0;
      if (n <= 0) return;
      const t = now();
      post(buildPayload({
        type: "overflow",
        severity: "important",
        source_severity: "warning",
        category: "system",
        bot: "fwu",
        guild_id: null,
        actor_id: null,
        target_id: null,
        case_number: null,
        title: "Rafale d'événements",
        summary: `${n} événements non envoyés un par un (plafond de 30 envois par minute).`.slice(0, 160),
        link: null,
        occurred_at: new Date(t).toISOString(),
        dedup_key: "overflow",
      }, n, t, random()));
    }, 5_000);
  }

  function closeWindow(key) {
    const open = windows.get(key);
    windows.delete(key);
    if (!open || open.escalated || open.seen <= 1) return;
    dispatch({ ...open.latest, severity: open.severity }, open.announced + open.seen - 1);
  }

  function openWindow(event) {
    const key = event.dedup_key;
    const windowMs = event.severity === "urgent" ? URGENT_WINDOW_MS : IMPORTANT_WINDOW_MS;
    const t = now();
    const open = windows.get(key);
    if (open && t < open.until) {
      open.seen += 1;
      open.latest = event;
      if (event.severity === "urgent" && open.severity !== "urgent" && !open.escalated) {
        open.escalated = true;
        open.severity = "urgent";
        dispatch(event, open.announced + open.seen - 1);
      }
      return;
    }
    const entry = {
      seen: 1,
      announced: event.openingCount ?? 1,
      until: t + windowMs,
      severity: event.severity,
      latest: event,
      escalated: false,
    };
    windows.set(key, entry);
    dispatch(event, entry.announced);
    schedule(() => closeWindow(key), windowMs);
  }

  function deliver(payload, attempt, done) {
    let raw = "";
    try {
      raw = JSON.stringify(payload);
    } catch {
      done();
      return;
    }
    if (!config || payloadLeaks(raw) || textContains(raw, config.secret) || textContains(raw, config.url)) {
      done();
      return;
    }
    const headers = { "Content-Type": "application/json" };
    if (config.mode === "bearer") headers.Authorization = `Bearer ${config.secret}`;
    else headers[config.signatureHeader] = signBody(config.secret, raw);
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      done();
    };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    timer.unref?.();
    const stopTimer = () => clearTimeout(timer);
    try {
      Promise.resolve(fetchImpl(config.url, {
        method: "POST",
        headers,
        body: raw,
        signal: controller.signal,
      })).then((response) => {
        if (!response || response.ok === false) throw new Error("http");
      }).catch(() => {
        const delay = RETRY_DELAYS_MS[attempt];
        if (delay == null) return;
        schedule(() => deliver(payload, attempt + 1, () => {}), delay);
      }).finally(() => {
        stopTimer();
        finish();
      });
    } catch {
      stopTimer();
      finish();
    }
  }

  function pump() {
    if (pumping) return;
    const payload = queue.shift();
    if (!payload) return;
    pumping = true;
    deliver(payload, 0, () => {
      pumping = false;
      pump();
    });
  }

  function forward(guild, embed, meta) {
    if (!config) return;
    try {
      const event = classify(embed, { ...(meta ?? {}), guildId: guild?.id ?? meta?.guildId ?? null }, now());
      if (!event) return;
      const ready = applyThresholds(event);
      if (!ready) return;
      openWindow(ready);
    } catch { /* Vigie ne bloque jamais un journal */ }
  }

  return { forward, config, classify: (embed, meta) => classify(embed, meta, now()) };
}

let singleton = null;

/** Crochet PRIME. Muet si l'environnement n'est pas configuré. Ne lance jamais d'exception. */
export function forwardToVigie(guild, embed, meta) {
  try {
    if (!singleton) singleton = createVigieForwarder();
    singleton.forward(guild, embed, meta);
  } catch { /* silencieux */ }
}
