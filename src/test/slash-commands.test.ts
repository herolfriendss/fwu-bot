import { describe, expect, it } from "vitest";
import { EXTRA_SLASH_COMMANDS, SLASH_COMMANDS, slashCommandsByCategory, toDiscordCommand } from "@/lib/slash-commands";
import { BOT_PROFILE_IDS, isBridgedPrefixCommand, slashCommandNamesForProfile } from "@/lib/bot-profiles";

// Leaf subcommand names of a command, looking inside Discord subcommand groups too.
function leafNames(options: SlashOptionLike[] | undefined): string[] {
  return (options ?? []).flatMap((option) => (option.type === 2 ? leafNames(option.options) : [option.name]));
}
type PayloadOption = { name: string; type?: number; options?: PayloadOption[] };
type CommandPayload = { options?: PayloadOption[]; default_member_permissions?: string; dm_permission?: boolean };
type SlashOptionLike = { type: number; name: string; options?: SlashOptionLike[] };

describe("V4 slash commands", () => {
  it("enforces Discord's 100-root-command limit per application, not across the shared catalogue", () => {
    for (const profile of BOT_PROFILE_IDS) {
      const names = slashCommandNamesForProfile(profile);
      expect(new Set(names).size).toBe(names.length);
      expect(names.length).toBeLessThanOrEqual(100);
    }
  });

  it("keeps low-priority greeting and server-info shortcuts out of the root catalogue", () => {
    const names = SLASH_COMMANDS.map((command) => command.name);
    expect(names).not.toContain("salut");
    expect(names).not.toContain("info-serveur");
    expect(names).toContain("music");
    expect(names).toContain("voice");
    // /access et /unaccess rétablies le 06/12 (demande de l'OWNER), sur FDPDLAVOC.
    expect(names).toContain("access");
    expect(names).toContain("unaccess");
    expect(names).not.toContain("play");
    expect(names).not.toContain("musicpanel");
    // /pv et /unpv rétablies le 27/11 (demande de l'owner), sur FDPDLAVOC.
    expect(names).toContain("pv");
    expect(names).toContain("unpv");
    expect(names).toContain("sysp");
  });

  it("keeps every top-level command name unique and Discord-compatible", () => {
    const names = SLASH_COMMANDS.map((command) => command.name);
    expect(new Set(names).size).toBe(names.length);
    for (const command of SLASH_COMMANDS) {
      expect(command.name).toMatch(/^[a-z0-9_-]{1,32}$/);
      expect(command.description.length).toBeGreaterThan(0);
      expect(command.description.length).toBeLessThanOrEqual(100);
    }
  });

  it("keeps every command and nested option within Discord catalogue limits", () => {
    for (const command of SLASH_COMMANDS) {
      expect(command.options?.length ?? 0).toBeLessThanOrEqual(25);
      for (const option of command.options ?? []) {
        expect(option.name.length).toBeLessThanOrEqual(32);
        expect(option.description.length).toBeLessThanOrEqual(100);
        expect(option.options?.length ?? 0).toBeLessThanOrEqual(25);
      }
    }
  });

  it("registers economy, DOG, voice, music and radio commands", () => {
    const names = SLASH_COMMANDS.map((command) => command.name);
    expect(names).toEqual(expect.arrayContaining([
      "balance", "daily", "pay", "shop", "roulette", "blackjack",
      "dog", "undog", "menotte", "unmenotte", "menotteinfo", "voice", "panel", "music", "radio", "pnd", "lockname", "wouaf",
    ]));
    for (const name of ["dog", "undog", "doginfo"]) {
      expect(SLASH_COMMANDS.find((command) => command.name === name)?.defaultMemberPermissions).toBeUndefined();
    }
  });

  it("keeps one canonical /music player route for playback controls", () => {
    const music = SLASH_COMMANDS.find((command) => command.name === "music");
    expect(music?.requiresBotProcess).toBe(true);
    expect(music?.options).toHaveLength(1);
    expect(music?.options?.[0]).toMatchObject({ type: 2, name: "player" });
    expect(leafNames(music?.options as SlashOptionLike[] | undefined)).toEqual([
      "play", "recherche", "pause", "resume", "skip", "stop", "queue", "nowplaying", "volume",
      "loop", "shuffle", "clearqueue", "remove", "join", "leave", "panel",
    ]);
    const names = SLASH_COMMANDS.map((command) => command.name);
    expect(names).not.toContain("play");
    expect(names).not.toContain("musicpanel");
  });

  it("groups vocal access and private-salon controls under /voice", () => {
    const voice = SLASH_COMMANDS.find((command) => command.name === "voice");
    expect(voice?.requiresBotProcess).toBe(true);
    expect(voice?.options?.map((option) => option.name)).toEqual(["access", "private"]);
    expect(leafNames(voice?.options as SlashOptionLike[] | undefined)).toEqual([
      "grant", "revoke", "activer", "liste", "retirer", "mode", "cohote", "revoquer", "historique",
    ]);
  });

  it("uses /wouaf as the public WOUAF command name", () => {
    const names = SLASH_COMMANDS.map((command) => command.name);
    expect(names).toContain("wouaf");
    expect(names).not.toContain("waouf");
  });

  it("registers WET and UNWET on GUARD with owner-controlled durable sanctions", () => {
    const wet = EXTRA_SLASH_COMMANDS.find((command) => command.name === "wet");
    const unwet = EXTRA_SLASH_COMMANDS.find((command) => command.name === "unwet");
    expect(wet?.requiresBotProcess).toBe(true);
    expect(wet?.prefixEnabled).toBe(false);
    expect(wet?.dmPermission).toBe(false);
    expect(wet?.options?.map((option) => option.name)).toEqual(["ajouter", "lier", "verifier", "liste", "roles"]);
    expect(wet?.options?.find((option) => option.name === "ajouter")?.options?.map((option) => option.name)).toEqual(["raison", "membre", "id", "preuve", "fichier"]);
    // Décision OWNER du 05/12 : la preuve est facultative, le motif reste obligatoire.
    expect(wet?.options?.find((option) => option.name === "ajouter")?.options?.filter((option) => option.required).map((option) => option.name)).toEqual(["raison"]);
    expect(wet?.options?.find((option) => option.name === "lier")?.options?.map((option) => option.name)).toEqual(["source", "compte", "raison", "preuve", "fichier"]);
    expect(unwet?.requiresBotProcess).toBe(true);
    expect(unwet?.options?.map((option) => option.name)).toEqual(["id", "raison"]);
    expect(slashCommandNamesForProfile("guard")).toEqual(expect.arrayContaining(["wet", "unwet"]));
    expect(isBridgedPrefixCommand("guard", "wet")).toBe(false);
    expect(isBridgedPrefixCommand("guard", "unwet")).toBe(false);
    expect(slashCommandNamesForProfile("fwu")).not.toContain("wet");
    expect(slashCommandNamesForProfile("fwu")).not.toContain("unwet");
    expect([...SLASH_COMMANDS, ...EXTRA_SLASH_COMMANDS].some((command) => command.name === "whois")).toBe(false);
  });

  it("exposes member help and public panel publishing only on FWU PRIME", () => {
    const publish = SLASH_COMMANDS.find((command) => command.name === "aide-publier");
    const personal = SLASH_COMMANDS.find((command) => command.name === "aide-perm");
    expect(publish).toMatchObject({ requiresBotProcess: true, dmPermission: false });
    expect(publish?.options?.map((option) => option.name)).toEqual(["salon", "lecture_seule"]);
    expect(publish?.options?.[0]).toMatchObject({ type: 7, required: true, channel_types: [0, 5] });
    expect(personal).toMatchObject({ requiresBotProcess: true, dmPermission: false });
    expect(slashCommandNamesForProfile("fwu")).toEqual(expect.arrayContaining(["aide-publier", "aide-perm"]));
    for (const profile of BOT_PROFILE_IDS.filter((id) => id !== "fwu")) {
      expect(slashCommandNamesForProfile(profile)).not.toContain("aide-publier");
      expect(slashCommandNamesForProfile(profile)).not.toContain("aide-perm");
    }
  });

  it("registers WHITELIST as /wl on the main bot only (decision 109)", () => {
    const sysp = SLASH_COMMANDS.find((command) => command.name === "sysp");
    const names = leafNames(sysp?.options as SlashOptionLike[] | undefined);
    expect(names).toContain("whitelist-role");
    expect(names).not.toEqual(expect.arrayContaining(["whitelist-add"]));
    expect(sysp?.requiresBotProcess && sysp.dmPermission === false).toBe(true);
    const wl = [...SLASH_COMMANDS, ...EXTRA_SLASH_COMMANDS].find((command) => command.name === "wl");
    expect(wl?.options?.map((option) => option.name)).toEqual(["add", "temp", "remove", "list"]);
    expect(wl?.requiresBotProcess && wl.dmPermission === false).toBe(true);
    expect(slashCommandNamesForProfile("fwu")).toContain("wl");
    expect(slashCommandNamesForProfile("suckme")).not.toContain("wl");
    expect(slashCommandNamesForProfile("fwu")).toContain("sysp");
    expect(slashCommandNamesForProfile("suckme")).not.toContain("sysp");
  });

  it("registers LOCKNAME protection actions on the bot process", () => {
    const command = SLASH_COMMANDS.find((item) => item.name === "lockname");
    expect(command?.options?.map((option) => option.name)).toEqual(["proteger", "retirer", "liste"]);
    expect(command?.requiresBotProcess).toBe(true);
  });

  it("exposes MENOTTE duration bounds and bot-backed release/status commands", () => {
    const menotte = SLASH_COMMANDS.find((command) => command.name === "menotte");
    const duration = menotte?.options?.find((option) => option.name === "duree_minutes");
    expect(duration).toMatchObject({ min_value: 1, max_value: 43_200 });
    for (const name of ["menotte", "unmenotte", "menotteinfo"]) {
      expect(SLASH_COMMANDS.find((command) => command.name === name)?.requiresBotProcess).toBe(true);
    }
  });

  it("exposes the themed Webhook animation switch to runtime-authorized staff", () => {
    const webhook = SLASH_COMMANDS.find((command) => command.name === "webhook");
    expect(webhook).toBeDefined();
    expect(webhook?.defaultMemberPermissions).toBeUndefined();
    expect(webhook?.options?.map((option) => option.name)).toContain("animation");
    const animation = webhook?.options?.find((option) => option.name === "animation");
    expect(animation?.options?.map((option) => option.name)).toEqual(["etat", "id"]);
    expect(animation?.options?.find((option) => option.name === "etat")?.choices).toEqual([
      { name: "Activer", value: "on" },
      { name: "Désactiver", value: "off" },
    ]);
  });

  it("marks commands that need the 24/7 gateway process", () => {
    const economy = SLASH_COMMANDS.find((command) => command.name === "balance");
    const core = SLASH_COMMANDS.find((command) => command.name === "aide");
    expect(economy?.requiresBotProcess).toBe(true);
    expect(core?.requiresBotProcess).toBeUndefined();
  });

  it("exposes the Discord First panel and setup while retaining the vocal panel under /voc", () => {
    const commands = new Map(SLASH_COMMANDS.map((command) => [command.name, command]));
    expect(commands.get("panel")?.description).toContain("centre de contrôle");
    expect(commands.get("setup")?.requiresBotProcess).toBe(true);
    // /vocal-panel was folded into /voc to stay under Discord's 100 root commands.
    expect(commands.has("vocal-panel")).toBe(false);
    const voc = commands.get("voc");
    expect(voc?.options?.some((option) => option.name === "vocal-panel")).toBe(true);
  });

  it("registers ADMIN+ permission controls with a finite module choice list", () => {
    const sysp = SLASH_COMMANDS.find((command) => command.name === "sysp");
    const config = sysp?.options?.find((option) => option.name === "config");
    const permissions = config?.options?.find((option) => option.name === "permissions");
    const edit = config?.options?.find((option) => option.name === "permissions-edit");
    const moduleChoices = edit?.options?.find((option) => option.name === "module")?.choices;
    expect(permissions).toBeDefined();
    expect(moduleChoices?.map((choice) => choice.value)).toEqual(["roles", "voice", "lockname", "tickets"]);
  });

  it("registers the profession subcommands and fixed profession choices", () => {
    const job = SLASH_COMMANDS.find((command) => command.name === "job");
    const commands = job?.options?.find((option) => option.name === "commandes");
    const choose = commands?.options?.find((option) => option.name === "choose");
    const mission = job?.options?.find((option) => option.name === "mission");
    const contract = job?.options?.find((option) => option.name === "contract");
    expect(commands?.options?.map((option) => option.name)).toEqual(["list", "status", "choose"]);
    expect(choose?.options?.[0]?.choices?.map((choice) => choice.value)).toEqual([
      "artisan", "explorer", "host", "mechanic", "courier",
    ]);
    expect(mission).toMatchObject({
      type: 2,
      options: [{ name: "status" }, { name: "claim" }],
    });
    const payload = toDiscordCommand(job!);
    expect(payload.options?.find((option) => option["name"] === "mission")).toMatchObject({
      type: 2,
      name: "mission",
      options: [{ type: 1, name: "status" }, { type: 1, name: "claim" }],
    });
    expect(contract?.options?.map((option) => option.name)).toEqual([
      "create", "list", "claim", "submit", "approve", "cancel",
    ]);
    expect((payload as unknown as CommandPayload).options?.find((option) => option.name === "contract")?.options?.map((option) => option.name)).toEqual([
      "create", "list", "claim", "submit", "approve", "cancel",
    ]);
  });

  it("keeps staff supervisor management under the existing /sysp root command", () => {
    const sysp = SLASH_COMMANDS.find((command) => command.name === "sysp");
    const names = leafNames(sysp?.options as SlashOptionLike[] | undefined);
    expect(names).toContain("supervisor-set");
    expect(names).toContain("supervisor-remove");
    expect(names).toContain("supervisor-list");
    expect(names).toContain("blueprint");
    expect(names).toContain("incident");
  });

  it("keeps the PND market under shop to avoid unnecessary root commands", () => {
    const shop = SLASH_COMMANDS.find((command) => command.name === "shop");
    const market = shop?.options?.find((option) => option.name === "market");
    const auction = shop?.options?.find((option) => option.name === "auction");
    expect(market?.type).toBe(2);
    expect(market?.options?.map((option) => option.name)).toEqual(["list", "sell", "buy", "cancel"]);
    expect(auction?.type).toBe(2);
    expect(auction?.options?.map((option) => option.name)).toEqual(["list", "create", "bid", "cancel"]);
  });

  it("converts nested subcommands and restricts admin-only commands", () => {
    const shop = SLASH_COMMANDS.find((command) => command.name === "shop");
    const payload = toDiscordCommand(shop!);
    expect(payload["name"]).toBe("shop");
    expect(payload.options?.map((option) => option["name"])).toEqual(["market", "auction", "commandes"]);
    // Discord interdit de mélanger sous-commandes directes et groupes : les directes passent sous « commandes ».
    const direct = payload.options?.find((option) => option["name"] === "commandes") as { options?: Array<Record<string, unknown>> } | undefined;
    expect(direct?.options?.map((option) => option["name"])).toEqual(["voir", "ajouter", "retirer"]);

    const pnd = toDiscordCommand(SLASH_COMMANDS.find((command) => command.name === "pnd")!);
    expect((pnd as unknown as CommandPayload).default_member_permissions).toBeUndefined();
    expect((pnd as unknown as CommandPayload).dm_permission).toBe(false);
    expect((pnd as unknown as CommandPayload).options?.map((option) => option.name)).toEqual(expect.arrayContaining(["ajouter", "retirer", "definir", "historique", "audit"]));

    const roulette = toDiscordCommand(SLASH_COMMANDS.find((command) => command.name === "roulette")!);
    expect(roulette.options?.find((option) => option["name"] === "choix")?.["choices"]).toHaveLength(3);
  });

  it("groups commands for /aide without losing any", () => {
    const grouped = slashCommandsByCategory().flatMap((group) => group.commands);
    expect(grouped).toHaveLength(SLASH_COMMANDS.length);
    expect(slashCommandsByCategory().map((group) => group.category)).toContain("Économie PND");
  });

  it("keeps help categories within Discord embed limits", () => {
    const groups = slashCommandsByCategory();
    const descriptions = groups.map((group) => group.commands.map((c) => `**/${c.name}** — ${c.description}`).join("\n"));
    expect(groups.length).toBeLessThanOrEqual(10);
    for (const description of descriptions) expect(description.length).toBeLessThanOrEqual(4096);
    // /aide is a per-bot paginated panel; the 6,000-character aggregate limit only applied to the retired all-in-one embed.
  });

  it("exposes Guardian human-review tools under the existing GuildGuard command", () => {
    const command = SLASH_COMMANDS.find((item) => item.name === "guildguard");
    expect(command?.options?.map((option) => option.name)).toContain("review");
    expect(command?.options?.map((option) => option.name)).toContain("resolve");
  });

  it("exposes PND V5 business, investment, casino and community services in slash", () => {
    const byName = new Map(SLASH_COMMANDS.map((command) => [command.name, command]));
    for (const name of ["business", "invest", "casino", "pndevent", "academy", "award", "story", "radar", "wrapped", "candidature", "vocalpresence", "staffhistory"]) {
      expect(byName.get(name)?.requiresBotProcess).toBe(true);
      expect(byName.get(name)?.dmPermission).toBe(false);
    }
    expect(byName.get("business")?.options?.map((option) => option.name)).toEqual(expect.arrayContaining(["create", "hire", "salary", "withdraw", "payroll"]));
    expect(byName.get("business")?.options?.find((option) => option.name === "create")?.options?.find((option) => option.name === "nom")?.max_length).toBe(40);
    expect(byName.get("invest")?.options?.map((option) => option.name)).toContain("policy");
    expect(byName.get("invest")?.options?.find((option) => option.name === "create")?.options?.find((option) => option.name === "risque")?.max_value).toBe(1000);
    expect(byName.get("invest")?.options?.find((option) => option.name === "policy")?.options?.every((option) => option.max_value === 1000)).toBe(true);
    expect(byName.get("casino")?.options?.map((option) => option.name)).toEqual(expect.arrayContaining(["roulette", "slots", "coinflip", "dice", "historique", "stats", "limites", "limite", "limite-off", "pause"]));
    expect(byName.get("casino")?.options?.find((option) => option.name === "pause")?.options?.[0]?.choices?.map((choice) => choice.value)).toEqual(["24h", "7j", "30j", "permanent"]);
    expect(byName.get("pndevent")?.options?.map((option) => option.name)).toEqual(["liste", "creer", "join", "leave", "cancel"]);
    expect(byName.get("academy")?.options?.map((option) => option.name)).toEqual(["liste", "creer", "show", "complete", "progress", "quiz"]);
    expect(byName.get("academy")?.options?.find((option) => option.name === "show")?.options?.[1]?.required).toBeUndefined();
    expect(byName.get("academy")?.options?.find((option) => option.name === "quiz")?.options?.[2]?.max_length).toBe(900);
    expect(byName.get("award")?.options?.map((option) => option.name)).toEqual(["liste", "creer", "vote", "close"]);
    expect(byName.get("story")?.options?.map((option) => option.name)).toEqual(["liste", "creer", "approve", "publish"]);
    expect(byName.has("candidatures")).toBe(false);
    expect(byName.get("candidature")?.options?.map((option) => option.name)).toEqual(["deposer", "liste", "questions", "voir", "review", "assign", "entretien", "entretiens", "evaluation", "annuler-entretien"]);
    expect(byName.get("candidature")?.options?.find((option) => option.name === "deposer")?.options?.[0]).toMatchObject({ name: "reponses", required: true, max_length: 1000 });
    expect(SLASH_COMMANDS.some((command) => command.name === "addrole")).toBe(false);
  });
});


describe("PND Voice Access slash entry", () => {
  it("exposes channel-picker and hidden-channel-ID request paths under /voc", () => {
    const command = SLASH_COMMANDS.find((item) => item.name === "voc");
    const requestById = command?.options?.find((option) => option.name === "demander-id");
    expect(command?.options?.some((option) => option.name === "demander")).toBe(true);
    expect(requestById?.options?.[0]).toMatchObject({
      type: 3,
      name: "id",
      required: true,
      min_length: 5,
      max_length: 25,
    });
    expect(command?.options?.some((option) => option.name === "debloquer")).toBe(true);
  });
});

describe("PND command additions", () => {
  it("exposes individual and mass role assignment without bypassing existing role controls", () => {
    const rank = SLASH_COMMANDS.find((item) => item.name === "rank");
    const rankAll = SLASH_COMMANDS.find((item) => item.name === "rankall");
    expect(rank?.options?.map((option) => option.name)).toEqual(["membre", "role"]);
    expect(rank?.requiresBotProcess).toBe(true);
    expect(rankAll?.options?.map((option) => option.name)).toEqual(["role"]);
  });

  it("exposes WAKEUP without a destination: the bot walks the member through public voice channels", () => {
    const wakeup = SLASH_COMMANDS.find((item) => item.name === "wakeup");
    expect(wakeup?.options?.map((option) => option.name)).toEqual(["membre", "intensite", "message", "test"]);
    expect(wakeup?.options?.some((option) => option.channel_types)).toBe(false);
    expect(wakeup?.requiresBotProcess).toBe(true);
  });
});
