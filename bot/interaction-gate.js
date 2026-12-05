// FWU — filtre central des interactions (serveur autorisé, serveur de logs).
// Pur et testé : index.js applique la décision et répond toujours, refus compris,
// pour qu'aucune interaction ne reste sans réponse (« réfléchit… » infini, 05/12).
//
// Serveur de logs : seules passent
//  - les boutons de revue d'appel et de pardon (publiés dans les salons de logs) ;
//  - /logs configurer, et seulement sur le bot qui porte la commande /logs.
//    La vérification OWNER reste dans runHubSetup (logs-commands.js).

export const LOGS_HUB_COMPONENT_PREFIXES = Object.freeze(["moderation:appeal-review:", "trap:pardon:"]);

export const LOGS_HUB_REFUSAL = "⛔ Cette commande n'est pas disponible dans le serveur de logs. Utilise-la sur le serveur que tu souhaites gérer ou protéger (ici, seule `/logs configurer` est possible, pour l'OWNER).";
export const GUILD_NOT_ALLOWED_REFUSAL = "⛔ Ce serveur n'est pas autorisé pour ce bot : aucune commande n'y est traitée.";

/** Vrai pour /logs configurer exactement (ni groupe, ni autre sous-commande). */
export function isLogsConfigureCommand(interaction) {
  if (!interaction?.isChatInputCommand?.() || interaction.commandName !== "logs") return false;
  const options = interaction.options;
  let group = null;
  let sub = null;
  try { group = options?.getSubcommandGroup?.(false) ?? null; } catch { group = null; }
  try { sub = options?.getSubcommand?.(false) ?? null; } catch { sub = null; }
  return group === null && sub === "configurer";
}

/**
 * Décision pour une interaction. Retourne `{ pass: true }` ou
 * `{ pass: false, reason, message }` (message : refus privé à envoyer).
 * `allowedGuild(id)`, `isLogsHub(id)` : prédicats ; `carriesLogsCommand` : ce bot porte /logs.
 */
export function gateInteraction(interaction, { allowedGuild, isLogsHub, carriesLogsCommand = false }) {
  const guildId = interaction?.guildId ?? null;
  if (!guildId) return { pass: true };
  if (!allowedGuild(guildId)) return { pass: false, reason: "guild_not_allowed", message: GUILD_NOT_ALLOWED_REFUSAL };
  if (!isLogsHub(guildId)) return { pass: true };
  const customId = String(interaction.customId ?? "");
  if (customId && LOGS_HUB_COMPONENT_PREFIXES.some((prefix) => customId.startsWith(prefix))) return { pass: true };
  if (carriesLogsCommand && isLogsConfigureCommand(interaction)) return { pass: true };
  return { pass: false, reason: "logs_hub_refused", message: LOGS_HUB_REFUSAL };
}

/** Envoie le refus adapté au type d'interaction ; ne lève jamais. */
export async function refuseGatedInteraction(interaction, message) {
  try {
    if (interaction?.isAutocomplete?.()) { await interaction.respond([]); return; }
    if (!interaction?.isRepliable?.() || interaction.replied) return;
    const payload = { content: message, ephemeral: true, allowedMentions: { parse: [] } };
    if (interaction.deferred) {
      await (interaction.isMessageComponent?.() || interaction.isModalSubmit?.() ? interaction.followUp(payload) : interaction.editReply({ content: message, allowedMentions: { parse: [] } }));
      return;
    }
    await interaction.reply(payload);
  } catch { /* interaction expirée : rien d'autre à faire */ }
}
