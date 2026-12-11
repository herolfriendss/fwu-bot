// Familles de commandes (décision OWNER Q7, 157) : une racine courte avec des sous-commandes simples
// (`/dog add · all · remove · removeall · info`) au lieu de plusieurs commandes racines.
//
// Seul l'enregistrement sur Discord change. À l'arrivée, l'interaction est présentée aux handlers sous
// son nom historique (`/dog all` → `dogall`) : permissions, rangs, quotas, capacités SYS+, journaux et
// commandes préfixées restent exactement les mêmes, car ils sont tous indexés par ce nom.
// Une famille ne regroupe que des commandes sans sous-commandes, portées par le même bot.

// Extension (décision 173, mission 02) : un membre peut aussi reprendre une SOUS-COMMANDE d'une commande
// existante (`legacySub`), et se ranger dans un groupe (`group`) : `/role temp add` → `/roletemp donner`.
// Une ancienne racine à sous-commandes n'est retirée que si chacune de ses sous-commandes est reprise ou
// déclarée en doublon (`duplicates`) : aucune possibilité ne disparaît sans le dire.

const m = (sub, legacy, extra = {}) => Object.freeze({ sub, legacy, legacySub: null, group: null, ...extra });

export const COMMAND_FAMILIES = Object.freeze([
  Object.freeze({
    root: "dog",
    description: "Laisses DOG : mettre, retirer, tout un salon, informations",
    members: Object.freeze([m("add", "dog"), m("all", "dogall"), m("remove", "undog"), m("removeall", "undogall"), m("info", "doginfo")]),
  }),
  Object.freeze({
    root: "menotte",
    description: "Menottes vocales : poser, retirer, informations",
    members: Object.freeze([m("add", "menotte"), m("remove", "unmenotte"), m("info", "menotteinfo")]),
  }),
  Object.freeze({
    root: "bl",
    description: "Blacklist : bannir et rebannir un compte, retirer, liste, vérifier",
    members: Object.freeze([m("add", "bl"), m("remove", "unbl"), m("list", "blacklist", { legacySub: "list" }), m("check", "blacklist", { legacySub: "check" })]),
    // `/blacklist remove` et `/unbl` appellent la même action (`runBlacklistAction`, action "remove").
    duplicates: Object.freeze([{ legacy: "blacklist", legacySub: "remove", by: "remove" }]),
  }),
  Object.freeze({
    root: "tipeu",
    description: "Tipeu : renommer « z » et verrouiller, ou rendre l'ancien pseudo",
    members: Object.freeze([m("add", "tipeu"), m("remove", "untipeu")]),
  }),
  Object.freeze({
    root: "warn",
    description: "Avertissements : avertir un membre, voir ses avertissements",
    members: Object.freeze([m("add", "warn"), m("remove", "unwarn"), m("list", "warnings")]),
  }),
  Object.freeze({
    root: "access",
    description: "Accès à ton vocal privé : donner, retirer, présents, liste, tout retirer",
    members: Object.freeze([m("add", "access"), m("remove", "unaccess"), m("all", "accessall"), m("list", "accesliste"), m("reset", "accesreset")]),
  }),
  Object.freeze({
    root: "wet",
    description: "Registre WET : ajouter, lever, vérifier, lier, liste, rôles autorisés",
    members: Object.freeze([
      m("add", "wet", { legacySub: "ajouter" }), m("remove", "unwet"), m("check", "wet", { legacySub: "verifier" }),
      m("link", "wet", { legacySub: "lier" }), m("list", "wet", { legacySub: "liste" }), m("roles", "wet", { legacySub: "roles" }),
    ]),
  }),
  Object.freeze({
    root: "sanction",
    description: "Sanctions : appliquer, lever, historique, sanctions prédéfinies",
    members: Object.freeze([
      m("add", "tempmute"), m("remove", "unmute"), m("history", "sanction"),
      m("list", "sanction-type", { group: "type", legacySub: "liste" }), m("add", "sanction-type", { group: "type", legacySub: "ajouter" }),
      m("edit", "sanction-type", { group: "type", legacySub: "modifier" }), m("remove", "sanction-type", { group: "type", legacySub: "supprimer" }),
    ]),
  }),
  Object.freeze({
    root: "role",
    description: "Rôles décoratifs : donner, retirer, voir, historique, à tous, temporaires, autorisations",
    members: Object.freeze([
      m("add", "roleadd"), m("remove", "removerole"), m("list", "rolelist"), m("history", "rolehistory"), m("all", "rankall"),
      m("add", "roletemp", { group: "temp", legacySub: "donner" }), m("remove", "roletemp", { group: "temp", legacySub: "retirer" }), m("list", "roletemp", { group: "temp", legacySub: "liste" }),
      m("add", "rankacces", { group: "access", legacySub: "donner" }), m("remove", "rankacces", { group: "access", legacySub: "retirer" }), m("list", "rankacces", { group: "access", legacySub: "liste" }),
    ]),
  }),
]);

const BY_ROOT = new Map(COMMAND_FAMILIES.map((family) => [family.root, family]));
const ALL_MEMBERS = COMMAND_FAMILIES.flatMap((family) => family.members.map((member) => ({ family, member })));
const pathOf = (family, member) => `/${family.root}${member.group ? ` ${member.group}` : ""} ${member.sub}`;

/** Vrai si `/racine mot` est déjà un chemin de famille (sous-commande ou groupe) : rien à traduire. */
export function isFamilyPath(root, word) {
  const family = BY_ROOT.get(String(root));
  return Boolean(family && word && family.members.some((member) => member.sub === word || member.group === word));
}

/** Membre d'une famille pour `/racine [groupe] sous-commande`, ou null. */
export function familyMember(root, sub, group = null) {
  return BY_ROOT.get(String(root))?.members.find((member) => member.sub === sub && (member.group ?? null) === (group ?? null)) ?? null;
}

/** Nom historique d'un chemin `/racine [groupe] sous-commande`, ou null si ce n'est pas une famille. */
export function familyLegacyName(root, sub, group = null) {
  return familyMember(root, sub, group)?.legacy ?? null;
}

/** Chemin à taper pour une commande historique : `dogall` → `/dog all`, `roletemp donner` → `/role temp add` ; null hors famille. */
export function familySlashPath(legacy, legacySub = null) {
  const entry = ALL_MEMBERS.find(({ member }) => member.legacy === String(legacy) && (member.legacySub ?? null) === (legacySub ?? null));
  return entry ? pathOf(entry.family, entry.member) : null;
}

/**
 * Chemin à afficher dans l'aide pour une commande historique : son chemin exact (`dogall` → `/dog all`),
 * ou la racine (et le groupe) où ses sous-commandes ont été rangées (`roletemp` → `/role temp`).
 */
export function familyHelpPath(legacy) {
  const exact = familySlashPath(legacy);
  if (exact) return exact;
  const entries = ALL_MEMBERS.filter(({ member }) => member.legacy === String(legacy));
  if (!entries.length) return null;
  const prefixes = new Set(entries.map(({ family, member }) => `/${family.root}${member.group ? ` ${member.group}` : ""}`));
  return prefixes.size === 1 ? [...prefixes][0] : null;
}

export function familyMemberNames() {
  return new Set(ALL_MEMBERS.filter(({ member }) => !member.legacySub).map(({ member }) => member.legacy));
}

const isSub = (option) => option.type === 1 || option.type === 2;

/**
 * Pur : catalogue enregistré. Les membres présents d'une famille sont remplacés, à la place du
 * premier, par la racine de la famille ; `retired` liste les anciennes racines à retirer de Discord.
 * Refuse : un membre simple qui a déjà des sous-commandes (Discord limite à trois niveaux), une
 * sous-commande reprise introuvable, et une ancienne racine retirée dont une sous-commande serait perdue.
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
    const options = [];
    const groups = new Map();
    for (const member of members) {
      const definition = present.get(member.legacy);
      let source = definition;
      if (member.legacySub) {
        source = (definition.options ?? []).find((option) => option.type === 1 && option.name === member.legacySub);
        if (!source) throw new Error(`/${member.legacy} ${member.legacySub} introuvable : impossible de la ranger dans /${family.root}.`);
      } else if ((definition.options ?? []).some(isSub)) {
        throw new Error(`/${member.legacy} a déjà des sous-commandes : impossible de la ranger dans /${family.root}.`);
      }
      const sub = { type: 1, name: member.sub, description: source.description, ...(source.options?.length ? { options: source.options } : {}) };
      if (!member.group) options.push(sub);
      else {
        if (!groups.has(member.group)) {
          const group = { type: 2, name: member.group, description: `${definition.description}`.slice(0, 100), options: [] };
          groups.set(member.group, group);
          options.push(group);
        }
        groups.get(member.group).options.push(sub);
      }
    }
    roots.set(members[0].legacy, {
      name: family.root,
      description: family.description,
      usage: `/${family.root} ${options.map((option) => option.name).join(" · ")}`,
      category: first.category,
      dmPermission: false,
      requiresBotProcess: true,
      options,
    });
    for (const member of members) replaced.add(member.legacy);
    for (const legacy of new Set(members.map((member) => member.legacy))) {
      if (legacy === family.root && !members.some((member) => member.legacy === legacy && member.legacySub)) continue;
      const definition = present.get(legacy);
      const subs = (definition.options ?? []).filter(isSub).map((option) => option.name);
      const covered = new Set([
        ...members.filter((member) => member.legacy === legacy && member.legacySub).map((member) => member.legacySub),
        ...(family.duplicates ?? []).filter((item) => item.legacy === legacy).map((item) => item.legacySub),
      ]);
      const lost = subs.filter((name) => !covered.has(name));
      if (lost.length) throw new Error(`/${legacy} ${lost.join(", ")} ne serait plus accessible : ajoute-la à /${family.root} ou déclare le doublon.`);
      if (legacy !== family.root) retired.push(legacy);
    }
    // Comme avant : quand la famille est enregistrée, toutes ses anciennes racines sont retirées.
    for (const member of family.members) if (member.legacy !== family.root && !retired.includes(member.legacy)) retired.push(member.legacy);
  }
  const out = [];
  for (const command of commands) {
    if (roots.has(command.name)) out.push(roots.get(command.name));
    else if (!replaced.has(command.name)) out.push(command);
  }
  return { commands: out, retired };
}

/**
 * Présente `/dog all` aux handlers comme la commande historique `dogall`, sans sous-commande, et
 * `/role temp add` comme `/roletemp donner`. Les options (membre, durée…) restent celles de Discord.
 * Sans famille, l'interaction est rendue telle quelle.
 */
export function familyInteractionFacade(interaction) {
  if (!(interaction?.isChatInputCommand?.() || interaction?.isAutocomplete?.())) return interaction;
  const family = BY_ROOT.get(String(interaction.commandName ?? ""));
  if (!family) return interaction;
  let sub = null;
  let group = null;
  try { sub = interaction.options?.getSubcommand?.(false) ?? null; } catch { sub = null; }
  try { group = interaction.options?.getSubcommandGroup?.(false) ?? null; } catch { group = null; }
  const member = familyMember(family.root, sub, group);
  if (!member) return interaction;
  const legacy = member.legacy;
  const legacySub = member.legacySub;
  const original = interaction.options;
  const options = new Proxy(original, {
    get(target, property) {
      if (property === "getSubcommandGroup") return () => null;
      if (property === "getSubcommand") {
        return (required = false) => {
          if (legacySub) return legacySub;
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
      if (property === "familyPath") return pathOf(family, member);
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
