// Menus clic droit (décision OWNER du 04/12). Chaque entrée ouvre le menu guidé de
// l'action correspondante, cible déjà remplie, puis le résumé « Exécuter » : un clic droit
// n'agit jamais sans confirmation et repasse par le chemin normal des commandes.
// Limite Discord : 5 menus « membre » et 5 menus « message » par application.
export const CONTEXT_USER = 2;
export const CONTEXT_MESSAGE = 3;

export const CONTEXT_MENUS = Object.freeze([
  { profile: "guard", name: "Casier", type: CONTEXT_USER, command: "casier", sub: "voir", option: "membre" },
  { profile: "guard", name: "Expulser", type: CONTEXT_USER, command: "kick", option: "membre" },
  { profile: "guard", name: "Bannir", type: CONTEXT_USER, command: "ban", option: "membre" },
  { profile: "guard", name: "Quarantaine", type: CONTEXT_USER, command: "quarantaine", sub: "ajouter", option: "membre" },
  { profile: "fwu", name: "Avertir", type: CONTEXT_USER, command: "warn", option: "membre" },
  { profile: "fwu", name: "Sanctions", type: CONTEXT_USER, command: "sanction", option: "membre" },
  { profile: "fwu", name: "Fiche membre", type: CONTEXT_USER, command: "ui", option: "membre" },
  { profile: "fwu", name: "Citer", type: CONTEXT_MESSAGE, command: "citation", option: "lien" },
  { profile: "suckme", name: "Mettre en laisse", type: CONTEXT_USER, command: "dog", option: "membre" },
  { profile: "suckme", name: "Infos laisse", type: CONTEXT_USER, command: "doginfo", option: "membre" },
]);

/** Menus portés par ce bot (et par les bots qu'il héberge). */
export function contextMenusFor(profile, hosted = []) {
  const profiles = new Set([profile, ...hosted]);
  return CONTEXT_MENUS.filter((menu) => profiles.has(menu.profile));
}

export function contextMenuByName(name, type, profile, hosted = []) {
  return contextMenusFor(profile, hosted).find((menu) => menu.name === name && menu.type === type) ?? null;
}

/** Corps d'enregistrement : mêmes permissions par défaut que la commande d'origine. */
export function contextMenuBody(menu, memberPermissions) {
  return { name: menu.name, type: menu.type, dm_permission: false, ...(memberPermissions ? { default_member_permissions: memberPermissions } : {}) };
}

/** Valeur de l'option pré-remplie : identifiant du membre ou lien du message. */
export function contextMenuValue(menu, interaction) {
  if (menu.type === CONTEXT_USER) return interaction.targetUser?.id ?? interaction.targetId ?? null;
  const message = interaction.targetMessage;
  if (!message || !interaction.guildId) return null;
  return `https://discord.com/channels/${interaction.guildId}/${message.channelId ?? interaction.channelId}/${message.id}`;
}
