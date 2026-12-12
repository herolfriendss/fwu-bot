// Journal typé ajouté à côté des journaux bruts. N'influence aucune décision
// (rôle, permission, palier 0, hiérarchie) : un échec est ignoré.
import { logEvent } from "./log-events.js";

export async function logSecurityEvent(guild, settings, event) {
  try {
    if (!guild?.id || !event?.action) return;
    await logEvent(guild, settings ?? null, event);
  } catch { /* le journal ne change pas la décision déjà prise */ }
}

/** Cible utilisateur d'une interaction, pour le journal seulement. */
export function interactionTargetId(interaction) {
  const walk = (options) => {
    for (const option of options ?? []) {
      const value = option?.user?.id ?? ((option?.type === 6 || option?.type === "USER") ? option?.value : null);
      if (typeof value === "string" && /^\d{17,20}$/.test(value)) return value;
      const nested = walk(option?.options);
      if (nested) return nested;
    }
    return null;
  };
  try {
    return walk(interaction?.options?.data);
  } catch {
    return null;
  }
}
