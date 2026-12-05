// FWU — quotas par action (outils SYS+ / rôle 6+) : complément du moteur de quotas de modération
// (shared/quotas.js), même base, même table d'usages, même verrou consultatif.
//
// Règles : une limite (max_uses / fenêtre glissante) par action et par portée :
//   • membre (user)  : prioritaire sur tout le reste ;
//   • rôle (role)    : si le membre porte plusieurs rôles limités, la règle la plus stricte s'applique ;
//   • serveur (guild): valeur par défaut pour tout le monde.
// Aucune règle = aucune limite supplémentaire (les gardes existantes de chaque commande restent :
// SYS+ requis, salons autorisés, cooldown, protections Tier 0…). Un quota ne donne jamais un droit.
// OWNER et exemptés (/quota exemption) : non limités. Base configurée mais injoignable : refus.
import { isConnectionError, sharedDbAvailable, sharedDbInitialized, sharedQuery, sharedTransaction } from "./db.js";
import { ownerId as configuredOwnerId } from "./tiers.js";

/** Actions limitables (commandes SYS+ existantes). Ajouter ici une action = la rendre réglable. */
// « mv » n'en fait pas partie : il est déjà limité par les quotas de modération (shared/quotas.js).
export const ACTION_QUOTA_ACTIONS = Object.freeze(["wakeup", "dog", "waouf", "lockname", "tipeu"]);
export const ACTION_QUOTA_LABELS = Object.freeze({
  wakeup: "WAKEUP (réveil vocal)",
  dog: "DOG (laisse)",
  waouf: "WAOUF",
  lockname: "LOCKNAME (pseudo verrouillé)",
  tipeu: "TIPEU (pseudo « z » verrouillé)",
});

export function isActionQuotaAction(action) {
  return ACTION_QUOTA_ACTIONS.includes(String(action));
}

export const usageKey = (action) => `act:${action}`;

/**
 * Pur : règle applicable parmi `rules` ([{ scope, scopeId, maxUses, windowSeconds }]).
 * Membre > rôle (la plus stricte : moins d'usages, puis fenêtre la plus longue) > serveur.
 */
export function pickActionRule(rules, { userId, roleIds = [] }) {
  const user = rules.find((rule) => rule.scope === "user" && rule.scopeId === userId);
  if (user) return user;
  const roles = new Set(roleIds);
  const roleRules = rules.filter((rule) => rule.scope === "role" && roles.has(rule.scopeId));
  if (roleRules.length) {
    return [...roleRules].sort((a, b) => a.maxUses - b.maxUses || b.windowSeconds - a.windowSeconds)[0];
  }
  return rules.find((rule) => rule.scope === "guild") ?? null;
}

const toRule = (row) => ({ scope: row.scope, scopeId: row.scope_id, maxUses: Number(row.max_uses), windowSeconds: Number(row.window_seconds) });

async function loadRules(client, guildId, action) {
  const { rows } = await client.query(
    "SELECT scope, scope_id, max_uses, window_seconds FROM action_quotas WHERE guild_id = $1 AND action = $2",
    [guildId, action],
  );
  return rows.map(toRule);
}

/**
 * Consomme un usage AVANT l'action. { allowed, usageId? } ou { allowed:false, reason, rule, retryAfterSeconds }.
 * À appeler après les contrôles de droits de la commande (le quota n'en remplace aucun).
 */
export async function consumeActionQuota({ guildId, userId, roleIds = [], action, bot, isOwner = false }) {
  if (!isActionQuotaAction(action)) throw new Error(`Action sans quota : ${action}`);
  if (isOwner) return { allowed: true, exempt: "owner" };
  // Processus sans base centrale : aucune règle ne peut exister pour lui (comportement historique).
  if (!sharedDbInitialized()) return { allowed: true, exempt: "no_shared_db" };
  try {
    if (!sharedDbAvailable()) return { allowed: false, reason: "unavailable" };
    const exempt = await sharedQuery("SELECT 1 FROM quota_exemptions WHERE guild_id = $1 AND user_id = $2", [guildId, userId]);
    if (exempt.rows.length) return { allowed: true, exempt: "user_exemption" };
    return await sharedTransaction(async (client) => {
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`quota:${guildId}:${userId}:${usageKey(action)}`]);
      const rule = pickActionRule(await loadRules(client, guildId, action), { userId, roleIds });
      if (!rule) {
        // Sans limite, l'usage est quand même noté : l'alerte d'abus du staff peut voir une rafale.
        const inserted = await client.query(
          "INSERT INTO quota_usage(guild_id, user_id, command, bot) VALUES ($1, $2, $3, $4) RETURNING id",
          [guildId, userId, usageKey(action), bot],
        );
        return { allowed: true, unlimited: true, usageId: String(inserted.rows[0].id) };
      }
      if (rule.maxUses === 0) return { allowed: false, reason: "forbidden", rule };
      const { rows } = await client.query(
        `SELECT EXTRACT(EPOCH FROM (used_at + make_interval(secs => $4) - now())) AS remaining
         FROM quota_usage
         WHERE guild_id = $1 AND user_id = $2 AND command = $3 AND refunded = false
           AND used_at > now() - make_interval(secs => $4)
         ORDER BY used_at DESC`,
        [guildId, userId, usageKey(action), rule.windowSeconds],
      );
      if (rows.length >= rule.maxUses) {
        const retryAfterSeconds = Math.max(1, Math.ceil(Number(rows[rule.maxUses - 1].remaining)));
        return { allowed: false, reason: "quota", rule, used: rows.length, retryAfterSeconds };
      }
      const inserted = await client.query(
        "INSERT INTO quota_usage(guild_id, user_id, command, bot) VALUES ($1, $2, $3, $4) RETURNING id",
        [guildId, userId, usageKey(action), bot],
      );
      return { allowed: true, usageId: String(inserted.rows[0].id), rule, used: rows.length + 1 };
    });
  } catch (error) {
    if (isConnectionError(error)) return { allowed: false, reason: "unavailable" };
    throw error;
  }
}

/** Texte de refus (jamais d'identifiant de rôle brut : mention). */
export function formatActionQuotaRefusal(decision, action) {
  const label = ACTION_QUOTA_LABELS[action] ?? action;
  if (decision.reason === "forbidden") return `⛔ **${label}** est désactivé pour toi sur ce serveur.`;
  if (decision.reason === "unavailable") return "🛑 La base centrale des quotas est injoignable : action refusée par sécurité. Réessaie dans un instant.";
  if (decision.reason === "quota") {
    const { maxUses, windowSeconds } = decision.rule;
    return `⏳ Limite atteinte pour **${label}** : ${maxUses} / ${formatWindow(windowSeconds)}. Prochain usage possible <t:${Math.floor(Date.now() / 1000) + decision.retryAfterSeconds}:R>.`;
  }
  return "⛔ Action refusée.";
}

export function formatWindow(seconds) {
  const s = Number(seconds);
  if (s % 86_400 === 0) return `${s / 86_400} j`;
  if (s % 3_600 === 0) return `${s / 3_600} h`;
  return `${Math.round(s / 60)} min`;
}

// ── Configuration (OWNER uniquement : vérifié par l'appelant ET ici) ─────────

function assertOwner(actorId, owner) {
  if (!owner || actorId !== owner) throw new Error("Réservé à l'OWNER.");
}

export async function setActionQuota({ guildId, action, scope, scopeId, maxUses, windowSeconds, actorId, owner, bot }) {
  assertOwner(actorId, owner);
  if (!isActionQuotaAction(action)) throw new Error("Action inconnue.");
  if (!["guild", "role", "user"].includes(scope)) throw new Error("Portée invalide.");
  if (!Number.isInteger(maxUses) || maxUses < 0 || maxUses > 1000) throw new Error("Nombre d'usages invalide (0 à 1000).");
  if (!Number.isInteger(windowSeconds) || windowSeconds < 60 || windowSeconds > 2_592_000) throw new Error("Fenêtre invalide (1 min à 30 j).");
  const id = scope === "guild" ? guildId : String(scopeId);
  return sharedTransaction(async (client) => {
    const before = (await client.query(
      "SELECT max_uses, window_seconds FROM action_quotas WHERE guild_id = $1 AND action = $2 AND scope = $3 AND scope_id = $4 FOR UPDATE",
      [guildId, action, scope, id],
    )).rows[0] ?? null;
    await client.query(
      `INSERT INTO action_quotas(guild_id, action, scope, scope_id, max_uses, window_seconds, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (guild_id, action, scope, scope_id) DO UPDATE SET max_uses = $5, window_seconds = $6, updated_by = $7, updated_at = now()`,
      [guildId, action, scope, id, maxUses, windowSeconds, actorId],
    );
    const after = { maxUses, windowSeconds };
    await client.query(
      "INSERT INTO config_changes(guild_id, actor_id, bot, entity, entity_key, before, after) VALUES ($1, $2, $3, 'action_quota', $4, $5, $6)",
      [guildId, actorId, bot, `${action}:${scope}:${id}`, before ? JSON.stringify({ maxUses: before.max_uses, windowSeconds: before.window_seconds }) : null, JSON.stringify(after)],
    );
    return { before: before ? { maxUses: Number(before.max_uses), windowSeconds: Number(before.window_seconds) } : null, after };
  });
}

export async function removeActionQuota({ guildId, action, scope, scopeId, actorId, owner, bot }) {
  assertOwner(actorId, owner);
  const id = scope === "guild" ? guildId : String(scopeId);
  return sharedTransaction(async (client) => {
    const removed = await client.query(
      "DELETE FROM action_quotas WHERE guild_id = $1 AND action = $2 AND scope = $3 AND scope_id = $4 RETURNING max_uses, window_seconds",
      [guildId, action, scope, id],
    );
    const before = removed.rows[0] ?? null;
    if (before) {
      await client.query(
        "INSERT INTO config_changes(guild_id, actor_id, bot, entity, entity_key, before, after) VALUES ($1, $2, $3, 'action_quota', $4, $5, NULL)",
        [guildId, actorId, bot, `${action}:${scope}:${id}`, JSON.stringify({ maxUses: before.max_uses, windowSeconds: before.window_seconds })],
      );
    }
    return { changed: Boolean(before) };
  });
}

export async function listActionQuotas(guildId) {
  const { rows } = await sharedQuery(
    "SELECT action, scope, scope_id, max_uses, window_seconds FROM action_quotas WHERE guild_id = $1 ORDER BY action, scope, scope_id",
    [guildId],
  );
  return rows.map((row) => ({ action: row.action, ...toRule(row) }));
}

/** Pur : tableau lisible pour /quota action voir. */
export function formatActionQuotaTable(rules) {
  if (!rules.length) return "Aucune limite par action : seules les gardes de chaque commande s'appliquent.";
  const who = (rule) => (rule.scope === "guild" ? "Tout le serveur" : rule.scope === "role" ? `<@&${rule.scopeId}>` : `<@${rule.scopeId}>`);
  return ACTION_QUOTA_ACTIONS
    .map((action) => {
      const own = rules.filter((rule) => rule.action === action);
      if (!own.length) return null;
      const lines = own.map((rule) => `  • ${who(rule)} : ${rule.maxUses === 0 ? "interdit" : `${rule.maxUses} / ${formatWindow(rule.windowSeconds)}`}`);
      return `**${ACTION_QUOTA_LABELS[action]}**\n${lines.join("\n")}`;
    })
    .filter(Boolean)
    .join("\n");
}

/**
 * Consomme un usage, exécute `fn`, rembourse si `fn` échoue. Lève une Error au texte lisible si refusé.
 * `member` : GuildMember de l'auteur (ses rôles servent aux règles par rôle).
 */
export async function runWithActionQuota({ member, action, bot = process.env.PND_BOT_PROFILE || "fwu", ownerId = configuredOwnerId() }, fn) {
  const decision = await consumeActionQuota({
    guildId: member.guild.id,
    userId: member.id,
    roleIds: [...(member.roles?.cache?.keys?.() ?? [])],
    action,
    bot,
    isOwner: Boolean(ownerId) && member.id === ownerId,
  });
  if (!decision.allowed) throw new Error(formatActionQuotaRefusal(decision, action));
  if (decision.usageId && actionAbuseObserver) {
    const entry = { guildId: member.guild.id, moderatorId: member.id, action, bot };
    Promise.resolve().then(() => actionAbuseObserver(entry)).catch(() => {});
  }
  try {
    return await fn(decision);
  } catch (error) {
    await refundActionUsage(decision.usageId);
    throw error;
  }
}

let actionAbuseObserver = null;
/** Appelé après chaque usage d'un outil 6+ consommé (jamais pour l'owner ni les exemptés). */
export function setActionAbuseObserver(fn) { actionAbuseObserver = typeof fn === "function" ? fn : null; }

/** Rend un usage consommé (action finalement non réalisée). Sans effet si absent. */
export async function refundActionUsage(usageId) {
  if (!usageId) return false;
  try {
    const result = await sharedQuery("UPDATE quota_usage SET refunded = true WHERE id = $1 AND refunded = false", [usageId]);
    return result.rowCount === 1;
  } catch {
    return false;
  }
}
