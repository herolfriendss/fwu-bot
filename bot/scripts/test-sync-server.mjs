#!/usr/bin/env node
// Simulateur local du site pour la RECETTE uniquement (jamais en production).
//
// Le bot exige SITE_URL et BOT_SYNC_SECRET : il lit ses réglages sur /api/public/bot-sync et y
// enregistre quelques réglages faits depuis Discord (rôle SYS+, rôle WHITELIST, modules de /setup).
// Ce serveur remplace le site sur la machine de test :
// - n'écoute que 127.0.0.1 ;
// - exige le même secret que le bot (Authorization: Bearer <profil>.<secret>) ;
// - garde les réglages dans un fichier JSON local (TEST_SYNC_FILE) ;
// - ne valide pas les réglages comme le site et ne relit pas Discord : les refus de droits
//   testés sont ceux du bot ; rôle SYS+ et WHITELIST restent réservés à l'OWNER configuré ;
// - n'a pas d'IA : les actions IA répondent 503, les commandes personnalisées « introuvable ».
import { createServer } from "node:http";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createHash, timingSafeEqual } from "node:crypto";

const SNOWFLAKE = /^\d{5,25}$/;
const MODULES = new Set(["spam", "guildGuard", "moderation", "verification", "tickets", "tempVoice", "automation", "dog", "wakeup", "liveAlerts"]);
const REPORTS = new Set(["/api/public/bot-status", "/api/public/activity-snapshot", "/api/public/economy-snapshot", "/api/public/authority-sync"]);
const MAX_BODY = 200_000;

function sameSecret(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

export function createTestSyncServer({ secret, ownerId, file, allowedGuilds = [] }) {
  if (!/^[A-Za-z0-9_-]{32,256}$/.test(String(secret ?? ""))) throw new Error("BOT_SYNC_SECRET : 32 à 256 caractères [A-Za-z0-9_-].");
  if (!SNOWFLAKE.test(String(ownerId ?? ""))) throw new Error("PND_OWNER_DISCORD_ID manquant.");
  if (!allowedGuilds.length || !allowedGuilds.every((id) => SNOWFLAKE.test(id))) throw new Error("V4_ALLOWED_GUILD_IDS : le seul serveur de test.");

  // Réglages par serveur dans une Map : aucun nom de propriété ne vient d'une requête.
  const load = () => {
    if (!existsSync(file)) return new Map();
    try {
      const data = JSON.parse(readFileSync(file, "utf8"));
      return new Map(Object.entries(data && typeof data === "object" ? data : {}).filter(([id]) => allowedGuilds.includes(id)));
    } catch { return new Map(); }
  };
  const save = (data) => {
    writeFileSync(`${file}.tmp`, JSON.stringify(Object.fromEntries(data), null, 2), { mode: 0o600 });
    renameSync(`${file}.tmp`, file);
  };
  const reply = (res, status, body, headers = {}) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers });
    res.end(body === undefined ? "" : JSON.stringify(body));
  };
  const profileOf = (req) => {
    const match = /^Bearer\s+([a-z]+)\.([A-Za-z0-9_-]{32,256})$/i.exec(String(req.headers.authorization ?? ""));
    return match && sameSecret(match[2], secret) ? match[1].toLowerCase() : null;
  };

  return createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const profile = profileOf(req);
    if (!profile) return reply(res, 401, { error: "unauthorized" });

    if (req.method === "GET" && url.pathname === "/api/public/bot-sync") {
      const all = load();
      const guilds = Object.fromEntries(allowedGuilds.map((id) => [id, all.get(id) ?? {}]));
      const body = JSON.stringify({ guilds, profile });
      const etag = `"${createHash("sha256").update(body).digest("base64url").slice(0, 32)}"`;
      if (req.headers["if-none-match"] === etag) { res.writeHead(304, { ETag: etag }); return res.end(); }
      res.writeHead(200, { "Content-Type": "application/json", ETag: etag, "Cache-Control": "no-store" });
      return res.end(body);
    }
    if (req.method !== "POST") return reply(res, 404, { error: "not_found" });

    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) { reply(res, 413, { error: "request body too large" }); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (res.writableEnded) return;
      if (REPORTS.has(url.pathname)) return reply(res, 200, { ok: true });
      if (url.pathname !== "/api/public/bot-sync") return reply(res, 404, { error: "not_found" });
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return reply(res, 400, { error: "invalid json" }); }
      const action = String(body?.action ?? "");
      const guildId = String(body?.guildId ?? "");
      if (guildId && !allowedGuilds.includes(guildId)) return reply(res, 403, { error: "guild_forbidden_for_profile" });
      const all = load();
      const current = all.get(guildId) ?? {};

      if (action === "set-sysplus-role" || action === "set-whitelist-role") {
        const roleId = String(body.roleId ?? "");
        const actorId = String(body.actorId ?? "");
        if (![guildId, roleId, actorId].every((id) => SNOWFLAKE.test(id))) return reply(res, 400, { error: "invalid identifiers" });
        if (actorId !== ownerId) return reply(res, 403, { error: "forbidden" });
        const key = action === "set-sysplus-role" ? "roleId" : "whitelistRoleId";
        all.set(guildId, { ...current, sysPlus: { ...(current.sysPlus ?? {}), [key]: roleId } });
        save(all);
        return reply(res, 200, { ok: true, auditRecorded: false });
      }
      if (action === "module-settings") {
        const module = String(body.module ?? "");
        if (!MODULES.has(module) || !SNOWFLAKE.test(guildId) || !SNOWFLAKE.test(String(body.actorId ?? ""))) return reply(res, 400, { error: "invalid module or actor" });
        const next = body.changes && typeof body.changes === "object"
          ? { ...current, [module]: { ...(current[module] ?? {}), ...body.changes } }
          : { ...current, [module]: body.settings ?? {} };
        all.set(guildId, next);
        save(all);
        return reply(res, 200, { ok: true, settings: next });
      }
      if (action === "custom-command") return reply(res, 200, { found: false });
      if (action.startsWith("ai-") || action === "set-sysplus-intelligence") return reply(res, 503, { error: "unavailable_in_test_sync" });
      return reply(res, 400, { error: "unknown_action_in_test_sync" });
    });
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.TEST_SYNC_PORT ?? 8787);
  const server = createTestSyncServer({
    secret: process.env.BOT_SYNC_SECRET,
    ownerId: process.env.PND_OWNER_DISCORD_ID,
    file: process.env.TEST_SYNC_FILE ?? "test-sync-settings.json",
    allowedGuilds: String(process.env.V4_ALLOWED_GUILD_IDS ?? "").split(",").map((id) => id.trim()).filter(Boolean),
  });
  server.listen(port, "127.0.0.1", () => console.log(`Simulateur de recette : http://127.0.0.1:${port} (réglages : ${process.env.TEST_SYNC_FILE ?? "test-sync-settings.json"})`));
}
