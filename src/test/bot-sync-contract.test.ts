// Mission 04, B-13 (décision 144) : contrat bot-sync. Chaque action envoyée par le bot est
// une action que le site accepte, depuis le profil qui l'envoie réellement (le bot
// propriétaire de la commande qui la déclenche, ou celui qui l'héberge hors ligne).
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { FLEET_HOSTS, slashCommandOwner, type BotProfileId } from "@/lib/bot-profiles";
import {
  BOT_SYNC_ACTIONS,
  canProfileInvokeBotSyncAction,
  canProfileWriteModuleSettings,
} from "@/lib/bot-sync-authorization";

const root = fileURLToPath(String(import.meta.url)).replace(/\/src\/test\/[^/]+$/, "/");
const read = (path: string) => readFileSync(root + path, "utf8");

function botSources(dir = "bot"): string[] {
  return readdirSync(root + dir).flatMap((name) => {
    const path = `${dir}/${name}`;
    if (name === "node_modules" || name === "data" || name.startsWith(".")) return [];
    if (statSync(root + path).isDirectory()) return botSources(path);
    return name.endsWith(".js") && !name.endsWith(".test.js") ? [path] : [];
  });
}

// Les actions bot-sync sont les seules actions à tiret envoyées par le bot ; les autres
// (« ban », « claimed »…) sont des libellés internes d'un seul mot.
const SENT = new Map<string, string[]>();
for (const path of botSources()) {
  for (const match of read(path).matchAll(/\baction: "([a-z]+(?:-[a-z]+)+)"/g)) {
    SENT.set(match[1]!, [...(SENT.get(match[1]!) ?? []), path]);
  }
}

/** Qui envoie chaque action : la commande qui la déclenche (son propriétaire) ou le domaine servi. */
const SENDERS: Record<string, { file: string; command?: string; commandFile?: string; profile?: BotProfileId; anyProfile?: true }> = {
  "set-sysplus-role": { file: "bot/systems/sysplus/commands.js", command: "sysp" },
  "set-sysplus-intelligence": { file: "bot/systems/sysplus/commands.js", command: "sysp" },
  "set-whitelist-role": { file: "bot/systems/sysplus/commands.js", command: "sysp" }, // /sysp config whitelist-role
  "module-settings": { file: "bot/module-settings.js", anyProfile: true },
  "ai-memory-clear": { file: "bot/index.js", command: "ia" },
  "ai-help-answer": { file: "bot/help-assistant.js", command: "ia" },
  "ai-rules": { file: "bot/rules-ai.js", command: "reglement", commandFile: "bot/embeds.js" },
  "ai-summary": { file: "bot/features/fwu-plus.js", command: "resume-salon" },
  "ai-reply": { file: "bot/routers/message-router.js", profile: "fwu" }, // messages libres, serves("fwu")
  "ai-translate": { file: "bot/features/flag-translate.js", profile: "suckme" }, // réactions drapeau, serves("suckme")
  "ai-action-plan": { file: "bot/pnd-intelligence.js", profile: "suckme" }, // préfixe =, runCmd("suckme")
  "custom-command": { file: "bot/routers/slash-layer.js", anyProfile: true },
};

/** Modules enregistrés depuis une commande d'un bot dédié (updateModuleSettings). */
const MODULE_SENDERS: Array<{ file: string; module: string; command: string }> = [
  { file: "bot/guild-guard-commands.js", module: "guildGuard", command: "guildguard" },
  { file: "bot/moderation.js", module: "verification", command: "verify" },
  { file: "bot/automation.js", module: "automation", command: "automation" },
  { file: "bot/live-commands.js", module: "liveAlerts", command: "live" },
];

const hostOf = (profile: BotProfileId) => FLEET_HOSTS[profile];

describe("bot-sync contract", () => {
  it("the bot sends exactly the actions the site accepts", () => {
    expect([...SENT.keys()].sort()).toEqual([...BOT_SYNC_ACTIONS].sort());
    expect(Object.keys(SENDERS).sort()).toEqual([...BOT_SYNC_ACTIONS].sort());
  });

  it("each action is accepted from the bot that sends it, and from its host while it is offline", () => {
    for (const [action, sender] of Object.entries(SENDERS)) {
      expect(SENT.get(action), action).toContain(sender.file);
      if (sender.anyProfile) continue;
      const profile = sender.command ? slashCommandOwner(sender.command) : sender.profile!;
      expect(profile, `${action}: owner`).not.toBeNull();
      expect(canProfileInvokeBotSyncAction(profile, action), `${action} from ${profile}`).toBe(true);
      const host = hostOf(profile!);
      if (host) expect(canProfileInvokeBotSyncAction(host, action), `${action} from host ${host}`).toBe(true);
      if (sender.command) expect(read(sender.commandFile ?? sender.file), `${action}: ${sender.command}`).toContain(`"${sender.command}"`);
    }
  });

  it("a module saved from a dedicated bot's command is writable by that bot and its host", () => {
    const callers = botSources().filter((path) => path !== "bot/module-settings.js" && read(path).includes("updateModuleSettings("));
    const literal = new Set(callers.flatMap((path) => [...read(path).matchAll(/\bmodule: "([a-zA-Z]+)"/g)].map((match) => `${path}:${match[1]}`)));
    expect([...literal].sort()).toEqual(MODULE_SENDERS.map(({ file, module }) => `${file}:${module}`).sort());
    for (const { file, module, command } of MODULE_SENDERS) {
      expect(read(file)).toContain(`"${command}"`);
      const owner = slashCommandOwner(command);
      expect(owner, command).not.toBeNull();
      expect(canProfileWriteModuleSettings(owner, module), `${module} from ${owner}`).toBe(true);
      expect(canProfileInvokeBotSyncAction(owner, "module-settings")).toBe(true);
      const host = hostOf(owner!);
      if (host) expect(canProfileWriteModuleSettings(host, module), `${module} from host ${host}`).toBe(true);
    }
    // /setup (FWU PRIME) enregistre n'importe quel module.
    expect(slashCommandOwner("setup")).toBe("fwu");
  });
});
