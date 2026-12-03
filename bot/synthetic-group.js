// Discord refuse qu'une commande racine mélange sous-commandes directes et groupes :
// le catalogue range alors les sous-commandes directes sous le groupe réservé
// « commandes » (SYNTHETIC_DIRECT_SUBCOMMAND_GROUP dans src/lib/slash-commands.ts).
// Les handlers historiques attendent l'ancienne forme (`/staff dispo`) : on retire
// ce groupe synthétique une seule fois, à l'entrée de chaque interaction.

export const SYNTHETIC_GROUP = "commandes";

/** Pur : le groupe à exposer aux handlers (null si c'est le groupe synthétique). */
export function visibleGroup(group) {
  return group === SYNTHETIC_GROUP ? null : group ?? null;
}

/** Remplace getSubcommandGroup sur l'interaction (slash ou autocomplétion). Idempotent. */
export function unwrapSyntheticGroup(interaction) {
  const options = interaction?.options;
  if (!options || typeof options.getSubcommandGroup !== "function" || options.__fwuGroupUnwrapped) return interaction;
  let raw;
  try { raw = options.getSubcommandGroup(false); } catch { return interaction; }
  if (raw !== SYNTHETIC_GROUP) return interaction;
  options.getSubcommandGroup = () => null;
  Object.defineProperty(options, "__fwuGroupUnwrapped", { value: true });
  return interaction;
}
