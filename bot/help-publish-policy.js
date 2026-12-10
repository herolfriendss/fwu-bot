// /aide-publier : qui peut publier le panneau d'aide central, et dans quel salon (pur, testé).
// Extrait de bot/index.js sans changement de comportement (mission 05).
import { PermissionFlagsBits } from "discord.js";

/**
 * Renvoie le message de refus, ou null si la publication est permise.
 * `memberPermissions` et `botPermissions` sont des objets PermissionsBitField (ou { has }).
 */
export function helpPublishRefusal({ isFwu, guild, userId, configuredOwnerId, memberPermissions, channel, botPermissions }) {
  if (!isFwu) return "⛔ La publication du panneau central est réservée au bot principal.";
  if (!guild) return "Cette commande doit être utilisée sur un serveur.";
  const isConfiguredOwner = Boolean(configuredOwnerId && userId === configuredOwnerId);
  const hasGuildAdmin = Boolean(memberPermissions?.has(PermissionFlagsBits.Administrator)
    || memberPermissions?.has(PermissionFlagsBits.ManageGuild)
    || userId === guild.ownerId);
  if (!isConfiguredOwner && !hasGuildAdmin) return "⛔ Il faut être l'OWNER technique, propriétaire du serveur ou disposer de « Gérer le serveur » pour publier l'aide.";
  if (!channel?.isTextBased?.() || typeof channel.send !== "function" || !channel.permissionsFor) return "Choisis un salon textuel classique ou d'annonces.";
  if (!botPermissions?.has(PermissionFlagsBits.ViewChannel)
    || !botPermissions.has(PermissionFlagsBits.SendMessages)
    || !botPermissions.has(PermissionFlagsBits.EmbedLinks)) return "Je dois avoir Voir le salon, Envoyer des messages et Intégrer des liens dans ce salon.";
  return null;
}
