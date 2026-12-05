import { parsePndOwnerIds } from "./pnd-owner-policy.js";
import { isSysPlus } from "./systems/sysplus/permissions.js";

/** PND Intelligence is available only in the configured, enabled SYS+ channel. */
export function canUsePndIntelligence({ guildId, channelId, enabled, configuredChannelId, member, sysPlusRoleId, ownerIds }) {
  if (!guildId || !channelId || enabled !== true || !configuredChannelId || channelId !== configuredChannelId || !member?.id) return false;
  return isSysPlus(member, sysPlusRoleId) || parsePndOwnerIds(ownerIds).includes(member.id);
}

/**
 * Pur : raison précise d'un refus (l'ancien texte unique ne disait pas quoi corriger). Le réglage
 * fait sur le bot principal arrive sur les autres bots à leur synchronisation suivante (1 min au plus).
 */
export function pndIntelligenceRefusal({ channelId, enabled, configuredChannelId, member, sysPlusRoleId, ownerIds }) {
  const allowedMember = Boolean(member?.id) && (isSysPlus(member, sysPlusRoleId) || parsePndOwnerIds(ownerIds).includes(member.id));
  if (!allowedMember) return "⛔ PND Intelligence est réservée aux membres SYS+ et à l'OWNER.";
  if (enabled !== true || !configuredChannelId) return "⛔ PND Intelligence n'est pas encore active sur ce bot. Si tu viens de l'activer avec `/sysp config intelligence-toggle`, réessaie dans une minute (le réglage se synchronise).";
  if (channelId !== configuredChannelId) return `⛔ PND Intelligence s'utilise uniquement dans <#${configuredChannelId}>.`;
  return null;
}
