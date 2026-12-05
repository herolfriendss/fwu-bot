// FWU — slow-server safety net for slash commands.
//
// Discord drops a command that is not acknowledged within 3 seconds ("L'application ne
// répond plus" / Unknown interaction). On a busy VPS a handler can miss that window.
// If nothing has answered after `delayMs`, the watchdog acknowledges the command
// (private "thinking…"); a later reply() is then delivered as editReply() automatically.
//
// Cycle de vie (correctif du 05/12, « réfléchit… » infini dans le serveur de logs) :
// le dispatcher appelle `settle()` quand il a fini de traiter l'interaction.
//  - Avant le délai, s'il reste sans réponse, le minuteur ne diffère plus : il répond
//    directement par un message d'indisponibilité (jamais de deferReply après la fin).
//  - Si l'accusé automatique est déjà parti et que personne n'a remplacé le chargement
//    au bout de `settleGraceMs`, le chargement est remplacé par ce même message.
// La fonction renvoyée annule le minuteur (compatibilité) et porte `settle`.

export const UNHANDLED_INTERACTION_TEXT = "⚠️ Cette commande n'a pas pu être traitée ici. Vérifie que tu es sur le bon serveur, ou ouvre `/menu`.";

export function armSlowCommandWatchdog(interaction, {
  delayMs = 2200,
  settleGraceMs = 10_000,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  fallbackText = UNHANDLED_INTERACTION_TEXT,
} = {}) {
  const noop = () => {};
  noop.settle = noop;
  if (!interaction?.isChatInputCommand?.()) return noop;
  const original = {
    reply: interaction.reply?.bind(interaction),
    deferReply: interaction.deferReply?.bind(interaction),
    editReply: interaction.editReply?.bind(interaction),
    followUp: interaction.followUp?.bind(interaction),
    deleteReply: interaction.deleteReply?.bind(interaction),
    showModal: interaction.showModal?.bind(interaction),
  };
  if (!original.reply || !original.deferReply) return noop;
  let acked = false;
  let settled = false;
  let finalized = false;
  let autoDefer = null;
  const answered = () => acked || interaction.deferred || interaction.replied;
  const timer = setTimer(() => {
    if (answered()) return;
    if (settled) {
      // Traitement terminé sans réponse : refus explicite, pas de chargement sans fin.
      acked = true; finalized = true;
      void original.reply({ content: fallbackText, ephemeral: true, allowedMentions: { parse: [] } }).catch(() => {});
      return;
    }
    autoDefer = original.deferReply({ ephemeral: true }).catch(() => {});
  }, delayMs);
  timer?.unref?.();
  const ack = () => { acked = true; clearTimer(timer); };
  const finalize = () => { finalized = true; };

  interaction.reply = async (payload, ...rest) => {
    if (autoDefer) {
      await autoDefer;
      const body = typeof payload === "string" ? { content: payload } : { ...payload };
      delete body.ephemeral; delete body.flags; delete body.fetchReply; delete body.withResponse;
      return interaction.editReply(body);
    }
    ack(); finalize();
    return original.reply(payload, ...rest);
  };
  interaction.deferReply = async (...args) => {
    if (autoDefer) { await autoDefer; return undefined; }
    ack();
    return original.deferReply(...args);
  };
  // Remplacer le chargement (édition, suite, suppression) clôt la réponse.
  if (original.editReply) interaction.editReply = async (...args) => { finalize(); return original.editReply(...args); };
  if (original.followUp) interaction.followUp = async (...args) => { finalize(); return original.followUp(...args); };
  if (original.deleteReply) interaction.deleteReply = async (...args) => { finalize(); return original.deleteReply(...args); };
  if (original.showModal) {
    interaction.showModal = async (...args) => { ack(); finalize(); return original.showModal(...args); };
  }

  const cancel = () => clearTimer(timer);
  cancel.settle = () => {
    if (settled) return;
    settled = true;
    if (!autoDefer || finalized) return;
    const grace = setTimer(async () => {
      if (finalized) return;
      await autoDefer;
      if (finalized) return;
      finalized = true;
      await original.editReply?.({ content: fallbackText, allowedMentions: { parse: [] } })?.catch?.(() => {});
    }, settleGraceMs);
    grace?.unref?.();
  };
  return cancel;
}
