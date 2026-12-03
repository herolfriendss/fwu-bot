// Preuve d'acteur jointe aux mutations OWNER envoyées à bot-sync.
// Le site relit cette trace auprès de Discord : l'ID déclaré seul ne suffit jamais.
// Le jeton d'interaction n'est envoyé qu'au site (HTTPS) et n'est jamais journalisé.
// Une preuve d'interaction exige que la réponse ait déjà été envoyée ou différée.

export function interactionActorProof(interaction) {
  if (!interaction?.id || !interaction?.token || !interaction?.applicationId) return null;
  if (!interaction.deferred && !interaction.replied) return null;
  return { kind: "interaction", applicationId: interaction.applicationId, interactionId: interaction.id, token: interaction.token };
}

export function messageActorProof(message) {
  if (!message?.id || !message?.channelId) return null;
  return { kind: "message", channelId: message.channelId, messageId: message.id };
}
