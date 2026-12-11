import type { SlashCommandDef, SlashOption } from "./slash-commands.ts";
import { EXTRA_SLASH_COMMANDS, MIXED_ROOT_COMMAND_NAMES, SLASH_COMMANDS, SYNTHETIC_DIRECT_SUBCOMMAND_GROUP } from "./slash-commands.ts";
import { SHARED_SLASH_COMMANDS, slashCommandOwner } from "./bot-profiles.ts";

export type MonobotSlashRoute = {
  registeredName: string;
  groupName: string | null;
  leafName: string | null;
  canonicalName: string;
  category: string;
  owner: string | null;
  command: SlashCommandDef;
  grouped: boolean;
  hasLegacySubcommands: boolean;
  syntheticGroupName?: string;
};

export type MonobotSlashCatalog = {
  commands: SlashCommandDef[];
  routes: Map<string, MonobotSlashRoute>;
};

const CATEGORY_ROOTS: Readonly<Record<string, string>> = Object.freeze({
  "Général": "general",
  "Administration & sécurité": "admin-securite",
  "Modération": "moderation",
  "SYS+": "systeme",
  "Automatisation": "automatisation",
  "Économie PND": "economie-pnd",
  "Social & cartes": "social-cartes",
  "Jeux & événements": "jeux",
  "Vocal & DOG": "vocal",
  "Musique & radio": "musique",
  "Communauté": "communaute",
  "Social": "social",
  "Économie": "finance",
  "Administration": "admin",
  "Utilitaires": "utilitaires",
  "Invest +": "invest-plus",
  "Embeds & règlement": "embeds",
});

const routeKey = (registeredName: string, groupName: string | null, leafName: string | null) =>
  `${registeredName}\0${groupName ?? ""}\0${leafName ?? ""}`;

const description = (value: string) => String(value ?? "Commande FWU").trim().slice(0, 100) || "Commande FWU";
const isComplexRoot = (command: SlashCommandDef) => command.options?.some((option) => option.type === 2) === true;
const hasDirectSubcommands = (command: SlashCommandDef) => command.options?.some((option) => option.type === 1) === true;
const hasLegacySubcommands = (command: SlashCommandDef) => command.options?.some((option) => option.type === 1 || option.type === 2) === true;

/** Move direct leaves under a named group only in the future monobot schema. */
function monobotComplexRoot(command: SlashCommandDef): { command: SlashCommandDef; syntheticGroupName: string | null } {
  const options = command.options ?? [];
  const direct = options.filter((option) => option.type === 1);
  const groups = options.filter((option) => option.type === 2);
  if (MIXED_ROOT_COMMAND_NAMES.has(command.name)) {
    return { command, syntheticGroupName: SYNTHETIC_DIRECT_SUBCOMMAND_GROUP };
  }
  if (!direct.length || !groups.length) return { command, syntheticGroupName: null };
  if (direct.length > 25) throw new Error(`/${command.name} : trop de sous-commandes à normaliser.`);
  return {
    command: {
      ...command,
      options: [...groups, { type: 2, name: "commandes", description: "Commandes générales", options: direct }],
    },
    syntheticGroupName: "commandes",
  };
}

function commandGroup(command: SlashCommandDef): SlashOption {
  const options = hasDirectSubcommands(command)
    ? command.options ?? []
    : [{
      type: 1,
      name: "run",
      description: "Exécute cette commande",
      ...(command.options?.length ? { options: command.options } : {}),
    } satisfies SlashOption];
  return {
    type: 2,
    name: command.name,
    description: description(command.description),
    options,
  };
}

/**
 * Build a Discord-valid, <=100-root catalogue and an explicit path->legacy map.
 * Complex roots that already use a subcommand group stay at root level because
 * Discord only permits three levels (root/group/subcommand).
 */
export function buildMonobotSlashCatalog(
  catalog: readonly SlashCommandDef[] = SLASH_COMMANDS,
  extras: readonly SlashCommandDef[] = EXTRA_SLASH_COMMANDS,
  sharedNames: readonly string[] = SHARED_SLASH_COMMANDS,
): MonobotSlashCatalog {
  const all = [...catalog, ...extras];
  const shared = new Set(sharedNames);
  const roots: SlashCommandDef[] = [];
  const routes = new Map<string, MonobotSlashRoute>();
  const groupedByCategory = new Map<string, SlashCommandDef[]>();
  const rootNames = new Set<string>();

  for (const command of all) {
    if (shared.has(command.name)) {
      roots.push(command);
      rootNames.add(command.name);
      routes.set(routeKey(command.name, null, null), {
        registeredName: command.name, groupName: null, leafName: null,
        canonicalName: command.name, category: command.category,
        owner: slashCommandOwner(command.name), command, grouped: false,
        hasLegacySubcommands: hasLegacySubcommands(command),
      });
      continue;
    }
    if (isComplexRoot(command)) {
      const normalized = monobotComplexRoot(command);
      roots.push(normalized.command);
      rootNames.add(command.name);
      routes.set(routeKey(command.name, null, null), {
        registeredName: command.name, groupName: null, leafName: null,
        canonicalName: command.name, category: command.category,
        owner: slashCommandOwner(command.name), command, grouped: false,
        hasLegacySubcommands: hasDirectSubcommands(command),
        ...(normalized.syntheticGroupName ? { syntheticGroupName: normalized.syntheticGroupName } : {}),
      });
      for (const option of normalized.command.options ?? []) {
        if (option.type === 2) {
          for (const leaf of option.options ?? []) {
            if (leaf.type !== 1) continue;
            const synthetic = option.name === normalized.syntheticGroupName;
            routes.set(routeKey(command.name, option.name, leaf.name), {
              registeredName: command.name,
              groupName: option.name,
              leafName: leaf.name,
              canonicalName: command.name,
              category: command.category,
              owner: slashCommandOwner(command.name),
              command,
              grouped: false,
              hasLegacySubcommands: true,
              ...(synthetic ? { syntheticGroupName: option.name } : {}),
            });
          }
        } else if (option.type === 1) {
          routes.set(routeKey(command.name, null, option.name), {
            registeredName: command.name, groupName: null, leafName: option.name,
            canonicalName: command.name, category: command.category,
            owner: slashCommandOwner(command.name), command, grouped: false,
            hasLegacySubcommands: true,
          });
        }
      }
      continue;
    }
    const categoryCommands = groupedByCategory.get(command.category) ?? [];
    categoryCommands.push(command);
    groupedByCategory.set(command.category, categoryCommands);
  }

  // Discord accepte 25 groupes par racine : une catégorie plus grande est répartie, dans l'ordre du
  // catalogue, sur `<racine>`, `<racine>-2`, `<racine>-3`… (décision 174). Aucun chemin n'est perdu.
  const chunks: Array<[string, string, SlashCommandDef[]]> = [];
  for (const [category, all] of groupedByCategory) {
    const base = CATEGORY_ROOTS[category];
    if (!base) throw new Error(`Catégorie monobot sans racine définie : ${category}`);
    for (let index = 0; index * 25 < all.length; index += 1) {
      chunks.push([category, index ? `${base}-${index + 1}` : base, all.slice(index * 25, index * 25 + 25)]);
    }
  }
  for (const [category, registeredName, commands] of chunks) {
    if (commands.length > 25) throw new Error(`Groupe monobot ${registeredName} invalide : ${commands.length} commandes (maximum 25).`);
    if (rootNames.has(registeredName)) throw new Error(`Racine monobot dupliquée : ${registeredName}`);

    const umbrella: SlashCommandDef = {
      name: registeredName,
      description: description(`Commandes FWU — ${category}`),
      usage: `/${registeredName} <commande>`,
      category,
      dmPermission: false,
      requiresBotProcess: true,
      options: commands.map(commandGroup),
    };
    roots.push(umbrella);
    rootNames.add(registeredName);

    for (const command of commands) {
      const hasSubcommands = hasDirectSubcommands(command);
      const leaves = hasSubcommands ? command.options!.filter((option) => option.type === 1) : [{ type: 1, name: "run" } as SlashOption];
      for (const leaf of leaves) {
        const leafName = hasSubcommands ? leaf.name : "run";
        const route: MonobotSlashRoute = {
          registeredName,
          groupName: command.name,
          leafName,
          canonicalName: command.name,
          category: command.category,
          owner: slashCommandOwner(command.name),
          command,
          grouped: true,
          hasLegacySubcommands: hasSubcommands,
        };
        const key = routeKey(registeredName, command.name, leafName);
        if (routes.has(key)) throw new Error(`Chemin monobot dupliqué : ${registeredName} ${command.name} ${leafName}`);
        routes.set(key, route);
      }
    }
  }

  if (new Set(roots.map((command) => command.name)).size !== roots.length) {
    throw new Error("Catalogue monobot invalide : noms de racine dupliqués.");
  }
  if (roots.length > 100) throw new Error(`Catalogue monobot invalide : ${roots.length} racines (maximum Discord : 100).`);
  return { commands: roots, routes };
}

const DEFAULT_MONOBOT_CATALOG = buildMonobotSlashCatalog();
export const MONOBOT_SLASH_COMMANDS = DEFAULT_MONOBOT_CATALOG.commands;
export const MONOBOT_SLASH_ROUTES = DEFAULT_MONOBOT_CATALOG.routes;

/** Resolve only exact registered paths; malformed umbrellas fail closed. */
export function resolveMonobotSlashRoute(
  interaction: { commandName?: string; options?: { getSubcommandGroup?: (required?: boolean) => string | null; getSubcommand?: (required?: boolean) => string | null } },
  routes: ReadonlyMap<string, MonobotSlashRoute> = MONOBOT_SLASH_ROUTES,
): MonobotSlashRoute | null {
  const root = String(interaction.commandName ?? "");
  const groupName = interaction.options?.getSubcommandGroup?.(false) ?? null;
  const leafName = interaction.options?.getSubcommand?.(false) ?? null;
  const rootRoute = routes.get(routeKey(root, null, null));
  return routes.get(routeKey(root, groupName, leafName))
    ?? ((!groupName && !leafName && !rootRoute?.hasLegacySubcommands) ? rootRoute : null)
    ?? null;
}

/**
 * Present the historical command path to existing handlers without mutating
 * Discord.js's interaction or its resolved terminal options.
 */
export function legacyInteractionFacade<T extends { commandName?: string; options?: Record<string, unknown> }>(
  interaction: T,
  route: MonobotSlashRoute,
): T {
  if (!route.grouped && !route.syntheticGroupName) return interaction;
  const originalOptions = interaction.options ?? {};
  const options = new Proxy(originalOptions, {
    get(target, property) {
      if (property === "getSubcommandGroup" && route.syntheticGroupName) return (required = true) => {
        const getter = Reflect.get(target, property, target);
        const actual = typeof getter === "function" ? getter.call(target, false) : null;
        if (actual === route.syntheticGroupName) {
          if (!required) return null;
          throw new Error(`/${route.canonicalName} n'a pas de groupe de sous-commandes.`);
        }
        return typeof getter === "function" ? getter.call(target, required) : null;
      };
      if (property === "getSubcommandGroup") return (required = true) => {
        if (!required) return null;
        throw new Error(`/${route.canonicalName} n'a pas de groupe de sous-commandes.`);
      };
      if (property === "getSubcommand") return (required = true) => {
        if (route.hasLegacySubcommands) {
          const getter = Reflect.get(target, property, target);
          return typeof getter === "function" ? getter.call(target, required) : null;
        }
        if (!required) return null;
        throw new Error(`/${route.canonicalName} n'a pas de sous-commande.`);
      };
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return new Proxy(interaction, {
    get(target, property) {
      if (property === "commandName") return route.canonicalName;
      if (property === "options") return options;
      if (property === "monobotRoute") return route;
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
