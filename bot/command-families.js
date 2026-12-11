// Familles de commandes (décision OWNER Q7, 157) : une racine courte avec des sous-commandes simples
// (`/dog add · all · remove · removeall · info`) au lieu de plusieurs commandes racines.
//
// Seul l'enregistrement sur Discord change. À l'arrivée, l'interaction est présentée aux handlers sous
// son nom historique (`/dog all` → `dogall`) : permissions, rangs, quotas, capacités SYS+, journaux et
// commandes préfixées restent exactement les mêmes, car ils sont tous indexés par ce nom.
// Une famille ne regroupe que des commandes sans sous-commandes, portées par le même bot.

export const COMMAND_FAMILIES = Object.freeze([
  Object.freeze({
    root: "dog",
    description: "Laisses DOG : mettre, retirer, tout un salon, informations",
    members: Object.freeze([
      { sub: "add", legacy: "dog" },
      { sub: "all", legacy: "dogall" },
      { sub: "remove", legacy: "undog" },
      { sub: "removeall", legacy: "undogall" },
      { sub: "info", legacy: "doginfo" },
    ]),
  }),
  Object.freeze({
    root: "menotte",
    description: "Menottes vocales : poser, retirer, informations",
    members: Object.freeze([
      { sub: "add", legacy: "menotte" },
      { sub: "remove", legacy: "unmenotte" },
      { sub: "info", legacy: "menotteinfo" },
    ]),
  }),
]);

const BY_ROOT = new Map(COMMAND_FAMILIES.map((family) => [family.root, family]));
const BY_LEGACY = new Map(COMMAND_FAMILIES.flatMap((family) => family.members.map((member) => [member.legacy, { family, member }])));

/** Nom historique d'un chemin `/racine sous-commande`, ou null si ce n'est pas une famille. */
export function familyLegacyName(root, sub) {
  return BY_ROOT.get(String(root))?.members.find((member) => member.sub === sub)?.legacy ?? null;
}

/** Chemin à taper pour une commande historique : `dogall` → `/dog all` ; null hors famille. */
export function familySlashPath(legacy) {
  const entry = BY_LEGACY.get(String(legacy));
  return entry ? `/${entry.family.root} ${entry.member.sub}` : null;
}

export function familyMemberNames() {
  return new Set(BY_LEGACY.keys());
}

/**
 * Pur : catalogue enregistré. Les membres présents d'une famille sont remplacés, à la place du
 * premier, par la racine de la famille ; `retired` liste les anciennes racines à retirer de Discord.
 * Refuse une famille dont un membre a déjà des sous-commandes (Discord limite à trois niveaux).
 */
export function applyCommandFamilies(commands) {
  const present = new Map(commands.map((command) => [command.name, command]));
  const replaced = new Set();
  const roots = new Map();
  const retired = [];
  for (const family of COMMAND_FAMILIES) {
    const members = family.members.filter((member) => present.has(member.legacy));
    if (!members.length) continue;
    const first = present.get(members[0].legacy);
    const options = members.map((member) => {
      const definition = present.get(member.legacy);
      if ((definition.options ?? []).some((option) => option.type === 1 || option.type === 2)) {
        throw new Error(`/${member.legacy} a déjà des sous-commandes : impossible de la ranger dans /${family.root}.`);
      }
      return { type: 1, name: member.sub, description: definition.description, ...(definition.options?.length ? { options: definition.options } : {}) };
    });
    roots.set(members[0].legacy, {
      name: family.root,
      description: family.description,
      usage: `/${family.root} ${members.map((member) => member.sub).join(" · ")}`,
      category: first.category,
      dmPermission: false,
      requiresBotProcess: true,
      options,
    });
    for (const member of members) replaced.add(member.legacy);
    for (const member of family.members) if (member.legacy !== family.root) retired.push(member.legacy);
  }
  const out = [];
  for (const command of commands) {
    if (roots.has(command.name)) out.push(roots.get(command.name));
    else if (!replaced.has(command.name)) out.push(command);
  }
  return { commands: out, retired };
}

/**
 * Présente `/dog all` aux handlers comme la commande historique `dogall`, sans sous-commande.
 * Les options (membre, durée…) restent celles de Discord. Sans famille, l'interaction est rendue telle quelle.
 */
export function familyInteractionFacade(interaction) {
  if (!(interaction?.isChatInputCommand?.() || interaction?.isAutocomplete?.())) return interaction;
  const family = BY_ROOT.get(String(interaction.commandName ?? ""));
  if (!family) return interaction;
  let sub = null;
  try { sub = interaction.options?.getSubcommand?.(false) ?? null; } catch { sub = null; }
  const legacy = familyLegacyName(family.root, sub);
  if (!legacy) return interaction;
  const original = interaction.options;
  const options = new Proxy(original, {
    get(target, property) {
      if (property === "getSubcommand" || property === "getSubcommandGroup") {
        return (required = false) => {
          if (required) throw new Error(`/${legacy} n'a pas de sous-commande.`);
          return null;
        };
      }
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return new Proxy(interaction, {
    get(target, property) {
      if (property === "commandName") return legacy;
      if (property === "options") return options;
      if (property === "familyPath") return `/${family.root} ${sub}`;
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
