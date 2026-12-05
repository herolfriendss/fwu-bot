// Ajoute les emojis de public/emojis/<pack>/<nom>.<png|gif> à un serveur, avec le bot principal.
// À lancer par l'OWNER sur le VPS, depuis le dossier bot :
//   node --env-file=.env scripts/import-emojis.mjs                          (liste les serveurs du bot)
//   node --env-file=.env scripts/import-emojis.mjs --guild <id>             (simulation : rien n'est envoyé)
//   node --env-file=.env scripts/import-emojis.mjs --guild <id> --confirm   (ajoute)
//   ... --pack fleches,reseaux                                              (seulement certains packs)
// Idempotent : un emoji dont le nom existe déjà sur le serveur est ignoré, rien n'est supprimé
// ni remplacé. Les places libres (selon le niveau de boost) sont vérifiées avant l'envoi.
// Le bot doit avoir la permission « Gérer les expressions ». Le token n'est jamais affiché.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const EMOJI_MAX_BYTES = 256 * 1024;
const SLOTS_BY_TIER = [50, 100, 150, 250];

/** Pur : nombre d'emplacements par type (statique / animé) selon le niveau de boost. */
export function emojiSlots(premiumTier) {
  return SLOTS_BY_TIER[Math.max(0, Math.min(3, Number(premiumTier) || 0))];
}

/** Pur : un GIF compte comme animé (Discord le range dans les emplacements animés). */
export function isAnimatedFile(name) {
  return extname(name).toLowerCase() === ".gif";
}

/**
 * Pur : ce qui sera créé ou ignoré.
 * files : [{ pack, name, file, bytes }] · existing : [{ name, animated }] · premiumTier : 0..3
 */
export function planEmojiImport(files, existing, premiumTier) {
  const names = new Set(existing.map((emoji) => emoji.name));
  const limit = emojiSlots(premiumTier);
  const used = {
    static: existing.filter((emoji) => !emoji.animated).length,
    animated: existing.filter((emoji) => emoji.animated).length,
  };
  const plan = [];
  for (const entry of files) {
    const kind = isAnimatedFile(entry.file) ? "animated" : "static";
    let action = "create";
    if (!/^[A-Za-z0-9_]{2,32}$/.test(entry.name)) action = "invalid_name";
    else if (names.has(entry.name)) action = "exists";
    else if (entry.bytes > EMOJI_MAX_BYTES) action = "too_large";
    else if (used[kind] >= limit) action = "full";
    if (action === "create") { used[kind]++; names.add(entry.name); }
    plan.push({ ...entry, kind, action });
  }
  return { plan, limit, used };
}

export function listEmojiFiles(root, packs = null) {
  if (!existsSync(root)) return [];
  const out = [];
  for (const pack of readdirSync(root).sort()) {
    if (packs && !packs.has(pack)) continue;
    const dir = join(root, pack);
    if (!statSync(dir).isDirectory()) continue;
    for (const file of readdirSync(dir).sort()) {
      if (!/\.(png|gif)$/i.test(file)) continue;
      out.push({ pack, name: file.replace(/\.[^.]+$/, ""), file: join(dir, file), bytes: statSync(join(dir, file)).size });
    }
  }
  return out;
}

const ACTION_TEXT = {
  create: "à ajouter", exists: "déjà présent, ignoré", too_large: "fichier trop lourd (> 256 Ko), ignoré",
  full: "plus de place sur le serveur, ignoré", invalid_name: "nom invalide, ignoré",
};

async function discord(token, method, path, body, retry = true) {
  const response = await fetch(`https://discord.com/api/v10${path}`, {
    method,
    headers: {
      Authorization: `Bot ${token}`,
      ...(body ? { "Content-Type": "application/json", "X-Audit-Log-Reason": encodeURIComponent("Import d'emojis demandé par l'OWNER") } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 429 && retry) {
    const wait = Math.min(Number((await response.json().catch(() => ({}))).retry_after ?? 5), 600);
    await new Promise((resolve) => setTimeout(resolve, wait * 1000 + 300));
    return discord(token, method, path, body, false);
  }
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw new Error(`HTTP ${response.status}${detail?.message ? ` (${String(detail.message).slice(0, 120)})` : ""}`);
  }
  return response.json();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const valueOf = (flag) => { const index = args.indexOf(flag); return index >= 0 ? String(args[index + 1] ?? "") : null; };
  const confirm = args.includes("--confirm");
  const guildId = valueOf("--guild");
  const packArg = valueOf("--pack");
  const packs = packArg ? new Set(packArg.split(",").filter(Boolean)) : null;
  const token = String(process.env.DISCORD_TOKEN ?? "").trim();
  if (!token) { console.log("DISCORD_TOKEN absent de .env : lance le script depuis le dossier du bot principal."); process.exit(1); }

  if (!guildId) {
    const guilds = await discord(token, "GET", "/users/@me/guilds");
    console.log("Serveurs du bot principal (relance avec --guild <id>) :");
    for (const guild of guilds) console.log(`- ${guild.id}  ${guild.name}`);
    process.exit(0);
  }
  if (!/^\d{17,20}$/.test(guildId)) { console.log("--guild attend un identifiant Discord."); process.exit(1); }

  const files = listEmojiFiles(fileURLToPath(new URL("../../public/emojis/", import.meta.url)), packs);
  if (!files.length) { console.log("Aucun emoji trouvé dans public/emojis."); process.exit(1); }
  const guild = await discord(token, "GET", `/guilds/${guildId}`);
  const existing = await discord(token, "GET", `/guilds/${guildId}/emojis`);
  const { plan, limit } = planEmojiImport(files, existing, guild.premium_tier);
  console.log(`${guild.name} : ${limit} emplacements statiques et ${limit} animés (boost niveau ${guild.premium_tier ?? 0}).`);
  for (const entry of plan) console.log(`${entry.action === "create" ? "+" : "-"} ${entry.pack}/${entry.name} (${entry.kind === "animated" ? "animé" : "statique"}) : ${ACTION_TEXT[entry.action]}`);
  const todo = plan.filter((entry) => entry.action === "create");
  if (!confirm) { console.log(`\n${todo.length} emoji(s) à ajouter. Simulation : ajoute --confirm pour envoyer.`); process.exit(0); }

  let failures = 0;
  for (const entry of todo) {
    const mime = entry.kind === "animated" ? "image/gif" : "image/png";
    try {
      await discord(token, "POST", `/guilds/${guildId}/emojis`, { name: entry.name, image: `data:${mime};base64,${readFileSync(entry.file).toString("base64")}` });
      console.log(`✓ ${entry.name}`);
    } catch (error) {
      failures++;
      console.log(`✗ ${entry.name} : ${error instanceof Error ? error.message : "échec"}`);
    }
  }
  console.log(`\n${todo.length - failures} ajouté(s), ${failures} échec(s).`);
  process.exitCode = failures ? 1 : 0;
}
