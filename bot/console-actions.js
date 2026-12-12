// Ordres de la console du site (décision 184) : le site dépose un ordre, le bot concerné le lit
// (POST /api/public/console-actions, porteur du profil) et l'exécute AU NOM de la personne qui a
// cliqué, avec les mêmes contrôles de droits que la commande Discord. Le site n'est jamais cru sur
// parole : il ne fournit que l'auteur, le serveur et une action d'une liste fermée.
//
// Une manche : on envoie les résultats en attente et on demande les nouveaux ordres ; chaque ordre
// est exécuté une seule fois (ensemble `seen`) puis son résultat repart aussitôt.
import { parsePndOwnerId } from "./pnd-owner-policy.js";

export const CONSOLE_ACTION_PROFILES = Object.freeze({
  "security.lockdown": "guard",
  "security.raid": "guard",
  "security.panic": "guard",
  "security.antinuke": "guard",
  "admin.refresh": "fwu",
  // Lot 2 (décision 185) : actions sur un membre, visé par une référence opaque.
  "member.blr-lift": "suckme",
  "member.tempban-lift": "guard",
  "member.unmenotte": "suckme",
  "member.undog": "suckme",
  "guild.moderate": "fwu",
  "guild.member-role": "fwu",
  "guild.delete-role": "fwu",
});

/** Action → type de référence (console-refs.js) et commande Discord rejouée au nom de l'auteur. */
export const MEMBER_ACTIONS = Object.freeze({
  "member.blr-lift": { kind: "blr", handler: "blr", content: (id, p) => `=blr lever <@${id}> ${p.restore ? "oui" : "non"}`, mention: true },
  "member.tempban-lift": { kind: "tempban", handler: "guard", content: (id) => `=unban ${id} Levée depuis la console du site`, mention: false },
  "member.unmenotte": { kind: "menotte", handler: "voice", content: (id) => `=unmenotte <@${id}>`, mention: true },
  "member.undog": { kind: "leash", handler: "dog", content: (id) => `=undog <@${id}>`, mention: true },
});

const SNOWFLAKE = /^\d{17,20}$/;
const short = (text) => String(text ?? "").replace(/\s+/g, " ").trim().slice(0, 280);
const CONSOLE_REASON = "depuis la console du site";

/** Pur : garde seulement les ordres bien formés destinés à ce profil et à un serveur servi. */
export function acceptableActions(actions, { profile, guildIds, seen = new Set() }) {
  const served = new Set((guildIds ?? []).map(String));
  const out = [];
  for (const a of Array.isArray(actions) ? actions : []) {
    if (!a || typeof a.id !== "string" || !/^[0-9a-f-]{36}$/i.test(a.id) || seen.has(a.id)) continue;
    if (CONSOLE_ACTION_PROFILES[a.action] !== profile) continue;
    if (!served.has(String(a.guildId)) || !SNOWFLAKE.test(String(a.requestedBy))) continue;
    out.push({ id: a.id, guildId: String(a.guildId), action: a.action, params: a.params && typeof a.params === "object" ? a.params : {}, requestedBy: String(a.requestedBy) });
  }
  return out.slice(0, 10);
}

const isOwnerOrGuildOwner = (member, env) => member.id === parsePndOwnerId(env.PND_OWNER_DISCORD_ID) || member.id === member.guild?.ownerId;

/**
 * Exécutants. `ctx` = { guild, member, params, settings, env, guard, reportAdmin, client }.
 * `guard` regroupe les fonctions de GUARD (injectées : testables sans discord.js).
 * Retour : { status: "done" | "refused" | "failed", result }.
 */
export const EXECUTORS = Object.freeze({
  async "security.lockdown"({ guild, member, params, env, guard }) {
    if (!guard.isGuardAdmin(member, env)) return { status: "refused", result: "Refusé : il faut être administrateur Discord, propriétaire du serveur ou OWNER." };
    if (params.on === true) {
      if (guard.lockdownState(guild.id)) return { status: "done", result: "Le serveur était déjà verrouillé." };
      const count = await guard.startLockdown(guild, { reason: `GUARD : verrouillage ${CONSOLE_REASON}`, startedBy: member.id });
      guard.recordIncident?.({ guildId: guild.id, actorId: member.id, kind: "lockdown", detail: `par ${member.id} ${CONSOLE_REASON}, ${count} salon(s) fermés` });
      return { status: "done", result: `Serveur verrouillé : ${count} salon(s) fermés à l'écriture.` };
    }
    if (params.on === false) {
      if (!guard.lockdownState(guild.id)) return { status: "done", result: "Le serveur n'était pas verrouillé." };
      const count = await guard.liftLockdown(guild, { reason: `GUARD : déverrouillage ${CONSOLE_REASON}` });
      guard.resolveIncident?.({ guildId: guild.id, actorId: member.id, reopenedChannels: count });
      return { status: "done", result: `Serveur rouvert : ${count} salon(s) rouverts.` };
    }
    return { status: "failed", result: "Paramètre manquant." };
  },
  async "security.raid"({ guild, member, params, settings, guard }) {
    if (typeof params.on !== "boolean") return { status: "failed", result: "Paramètre manquant." };
    const reply = await guard.runRaidCommand({ guild, member, sub: params.on ? "raid on" : "raid off", settings, reason: CONSOLE_REASON });
    return verdict(reply?.content, params.on ? "Mode raid activé." : "Mode raid coupé.");
  },
  async "security.panic"({ guild, member, settings, guard }) {
    const reply = await guard.runRaidCommand({ guild, member, sub: "panic", settings, reason: `Verrouillage d'urgence ${CONSOLE_REASON}` });
    return verdict(reply?.content, "Verrouillage d'urgence lancé.");
  },
  async "security.antinuke"({ guild, member, params, env, guard }) {
    if (!isOwnerOrGuildOwner(member, env)) return { status: "refused", result: "Refusé : seuls l'OWNER et le propriétaire du serveur règlent l'anti-nuke." };
    if (typeof params.on !== "boolean") return { status: "failed", result: "Paramètre manquant." };
    guard.saveAntiNukeConfig(guild.id, { enabled: params.on }, member.id);
    return { status: "done", result: params.on ? "Anti-nuke activé." : "Anti-nuke coupé." };
  },
  ...Object.fromEntries(Object.entries(MEMBER_ACTIONS).map(([name, spec]) => [name, (ctx) => runMemberAction(spec, ctx)])),
  async "admin.refresh"({ reportAdmin }) {
    await reportAdmin();
    return { status: "done", result: "Instantané renvoyé au site." };
  },
  "guild.moderate": (ctx) => runGuildModerate(ctx),
  "guild.member-role": (ctx) => runGuildMemberRole(ctx),
  "guild.delete-role": (ctx) => runGuildDeleteRole(ctx),
});

const refused = (text) => ({ status: "refused", result: short(String(text ?? "").replace(/^⛔\s*/, "Refusé : ")) });
const unavailable = { status: "failed", result: "Contrôles indisponibles." };

/** Kick, ban, unban, timeout : hiérarchie (palier 0, position, OWNER) puis action Discord. */
async function runGuildModerate({ guild, member, params, powers }) {
  if (!powers?.hierarchy || !powers?.moderate) return unavailable;
  if (!/^\d{17,20}$/.test(String(params.userId ?? ""))) return { status: "failed", result: "Membre invalide." };
  // Unban vise souvent un absent : même exception que /ban. Kick et timeout exigent un membre présent.
  const path = params.action === "ban" || params.action === "unban" ? "ban" : "kick";
  const hierarchy = await powers.hierarchy(guild, member.id, params.userId, { path });
  if (hierarchy) return refused(hierarchy);
  return powers.moderate({ guild, member, params });
}

/** Donner ou retirer un rôle : roleGrantRefusal (BLR, paliers, SYS+/ADMIN+) puis hiérarchie. */
async function runGuildMemberRole({ guild, member, params, settings, powers }) {
  if (!powers?.hierarchy || !powers?.roleGrant || !powers?.fetchRole || !powers?.setRole) return unavailable;
  const role = await powers.fetchRole(guild, params.roleId);
  if (!role) return { status: "failed", result: "Rôle introuvable." };
  const grant = await powers.roleGrant(guild, role, {
    actorId: member.id, actorRoleIds: powers.roleIds?.(member) ?? [], settings, removal: params.add !== true, targetId: params.userId,
  });
  if (grant) return { status: "refused", result: short(grant) };
  const hierarchy = await powers.hierarchy(guild, member.id, params.userId, { path: params.add ? "roleadd" : "removerole" });
  if (hierarchy) return refused(hierarchy);
  return powers.setRole({ guild, member, role, params });
}

/** Supprimer un rôle : mêmes rôles protégés qu'un retrait (paliers, SYS+, ADMIN+, WHITELIST). */
async function runGuildDeleteRole({ guild, member, params, settings, powers }) {
  if (!powers?.roleGrant || !powers?.fetchRole || !powers?.deleteRole) return unavailable;
  const role = await powers.fetchRole(guild, params.roleId);
  if (!role) return { status: "failed", result: "Rôle introuvable." };
  const grant = await powers.roleGrant(guild, role, {
    actorId: member.id, actorRoleIds: powers.roleIds?.(member) ?? [], settings, removal: true,
  });
  if (grant) return { status: "refused", result: short(grant) };
  return powers.deleteRole({ guild, member, role, params });
}

class Mentions extends Map {
  first() { return this.values().next().value; }
}
const replyText = (payload) => {
  if (typeof payload === "string") return payload;
  const embed = payload?.embeds?.[0];
  const data = embed?.data ?? embed ?? {};
  return [payload?.content, data.title, data.description].filter(Boolean).join("\n");
};

/**
 * Rejoue la commande Discord existante (=blr lever, =unban, =unmenotte, =undog) au nom de l'auteur :
 * mêmes paliers, quotas, gardes de hiérarchie et journaux que s'il l'avait tapée. La réponse du bot
 * devient le résultat. `ctx.memberTools` = { candidates(kind, guildId), resolve(guildId, kind, ref, ids),
 * handlers: { blr, guard, voice, dog }(message, settings), runAs(actorId, fn) }.
 */
async function runMemberAction(spec, { guild, member, params, settings, memberTools, client }) {
  if (!memberTools) return { status: "failed", result: "Ce bot ne porte pas cette action." };
  const ids = await memberTools.candidates(spec.kind, guild.id);
  const targetId = memberTools.resolve(guild.id, spec.kind, params.ref, ids);
  if (!targetId) return { status: "failed", result: "Ligne introuvable : elle a déjà changé. Actualise la page." };
  const target = spec.mention ? await guild.members.fetch({ user: targetId, force: true }).catch(() => null) : null;
  const replies = [];
  const collect = async (payload) => { replies.push(replyText(payload)); return { edit: collect, delete: async () => {} }; };
  const users = new Mentions(target?.user ? [[target.id, target.user]] : []);
  const members = new Mentions(target ? [[target.id, target]] : []);
  const message = {
    id: `console-${Date.now()}`, guild, member, author: member.user ?? { id: member.id, send: collect }, client,
    content: spec.content(targetId, params),
    channel: { id: null, send: collect, sendTyping: async () => {}, isTextBased: () => false },
    mentions: { users, members, roles: new Mentions(), channels: new Mentions(), everyone: false, has: (id) => users.has(id) },
    reply: collect, react: async () => {}, delete: async () => {}, fromConsole: true,
  };
  const handler = memberTools.handlers[spec.handler];
  const handled = await memberTools.runAs(member.id, () => handler(message, settings));
  if (!handled) return { status: "failed", result: "Le bot n'a pas reconnu la commande." };
  return verdict(replies.find(Boolean) ?? "", "Fait.");
}

/** Pur : traduit la réponse texte d'une commande GUARD (⛔ = refus, ❌ = échec). */
export function verdict(content, fallback) {
  const text = short(String(content ?? "").split("\n")[0].replace(/<[@#][!&]?\d+>/g, "").replace(/`/g, ""));
  if (text.startsWith("⛔")) return { status: "refused", result: text.replace(/^⛔\s*/, "Refusé : ") };
  if (text.startsWith("❌") || text.startsWith("⚠️") || text.startsWith("ℹ️")) return { status: "failed", result: text.replace(/^(❌|⚠️|ℹ️)\s*/, "") };
  return { status: "done", result: short(text.replace(/^\S*\s*/, "")) || fallback };
}

/** Exécute un ordre. Ne lève jamais : un résultat part toujours vers le site. */
export async function executeAction(action, { client, getSettings = () => ({}), env = process.env, guard = {}, reportAdmin = async () => {}, audit = () => {}, memberTools = null, powers = null }) {
  const run = EXECUTORS[action.action];
  if (!run) return { id: action.id, status: "failed", result: "Action inconnue de ce bot." };
  try {
    const guild = client.guilds.cache.get(action.guildId);
    if (!guild) return { id: action.id, status: "failed", result: "Ce bot n'est pas sur ce serveur." };
    const member = action.action === "admin.refresh" ? null : await guild.members.fetch(action.requestedBy).catch(() => null);
    if (action.action !== "admin.refresh" && !member) return { id: action.id, status: "refused", result: "Refusé : ton compte Discord n'est pas sur ce serveur." };
    const out = await run({ guild, member, params: action.params, settings: getSettings(guild.id), env, guard, reportAdmin, client, memberTools, powers });
    // Trace dans les journaux Discord : qui a agi depuis le site, et ce qui s'est passé.
    if (action.action !== "admin.refresh") { try { audit(guild, action, out); } catch { /* journal facultatif */ } }
    return { id: action.id, status: out.status, result: short(out.result) };
  } catch (error) {
    return { id: action.id, status: "failed", result: short(error?.message ?? "Action impossible.") || "Action impossible." };
  }
}

async function post(url, credential, body, fetchImpl) {
  const response = await fetchImpl(url, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${credential}` },
    body: JSON.stringify(body), signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) return { ok: false, status: response.status };
  return { ok: true, data: await response.json().catch(() => ({})) };
}

/**
 * Une manche. `state` = { pending: résultats pas encore remis, seen: Set des ordres déjà exécutés }.
 * Ne lève jamais : si le site est injoignable, les résultats restent dans `state.pending`.
 */
export async function runConsoleActions({ apiUrl, credential, profile, guildIds, state, fetchImpl = globalThis.fetch, ...deps }) {
  if (!apiUrl || !credential || !guildIds?.length) return { executed: 0 };
  const url = `${apiUrl.replace(/\/$/, "")}/api/public/console-actions`;
  try {
    const first = await post(url, credential, { want: true, results: state.pending.slice(0, 20) }, fetchImpl);
    if (!first.ok) return { executed: 0, error: first.status === 404 ? "site_outdated" : `HTTP ${first.status}` };
    state.pending = state.pending.slice(20);
    const actions = acceptableActions(first.data?.actions, { profile, guildIds, seen: state.seen });
    if (!actions.length) return { executed: 0 };
    const results = [];
    for (const action of actions) {
      state.seen.add(action.id);
      results.push(await executeAction(action, deps));
    }
    while (state.seen.size > 500) state.seen.delete(state.seen.values().next().value);
    const second = await post(url, credential, { want: false, results }, fetchImpl).catch(() => ({ ok: false }));
    if (!second.ok) state.pending.push(...results);
    return { executed: results.length };
  } catch {
    return { executed: 0, error: "unreachable" };
  }
}
