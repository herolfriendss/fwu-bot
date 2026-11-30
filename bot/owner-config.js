import { parsePndOwnerId } from "./pnd-owner-policy.js";

/**
 * Validate the OWNER-related environment before the bot connects to Discord.
 *
 * FWU has exactly one technical OWNER (PND_OWNER_DISCORD_ID). Cofounder
 * privileges are disabled; any non-empty PND_COFOUNDER_DISCORD_IDS is rejected.
 * Contradictory configuration fails closed before the bot connects.
 *
 * Returns { ok, errors, warnings }. Never includes the raw ID values in messages.
 */
export function validateOwnerConfig(env = process.env) {
  const errors = [];
  const warnings = [];
  const rawOwner =
    typeof env.PND_OWNER_DISCORD_ID === "string"
      ? env.PND_OWNER_DISCORD_ID.trim()
      : "";

  if (
    typeof env.PND_OWNER_DISCORD_IDS === "string" &&
    env.PND_OWNER_DISCORD_IDS.trim()
  ) {
    errors.push(
      "PND_OWNER_DISCORD_IDS (pluriel) est interdit : FWU n'a qu'un seul OWNER, utilise PND_OWNER_DISCORD_ID.",
    );
  }

  let owner = null;
  if (!rawOwner) {
    warnings.push(
      "PND_OWNER_DISCORD_ID absent : aucune commande réservée à l'OWNER ne sera autorisée.",
    );
  } else {
    owner = parsePndOwnerId(rawOwner);
    if (!owner)
      errors.push(
        "PND_OWNER_DISCORD_ID doit contenir exactement un identifiant Discord (pas de liste, pas de séparateur).",
      );
  }

  const rawCofounders =
    typeof env.PND_COFOUNDER_DISCORD_IDS === "string"
      ? env.PND_COFOUNDER_DISCORD_IDS.trim()
      : "";
  if (rawCofounders) {
    errors.push(
      "PND_COFOUNDER_DISCORD_IDS est désactivé : retire tous les identifiants de cofondateurs.",
    );
  }

  // Legacy MZ switch must never restore the former cofounder permission path.
  const legacyMzFlag = String(env.PND_MZ_ENABLED ?? "").trim().toLowerCase();
  if (legacyMzFlag && !["false", "0"].includes(legacyMzFlag)) {
    errors.push(
      "PND_MZ_ENABLED est désactivé : aucune permission historique MZ ou cofondateur n'est autorisée.",
    );
  }

  return { ok: errors.length === 0, errors, warnings };
}

/** Throws (fail closed) when the owner configuration is contradictory. */
export function assertOwnerConfig(env = process.env, log = console) {
  const result = validateOwnerConfig(env);
  for (const warning of result.warnings) log.warn?.(`⚠️ ${warning}`);
  if (!result.ok) {
    for (const error of result.errors)
      log.error?.(`❌ Configuration OWNER invalide : ${error}`);
    throw new Error("Configuration OWNER contradictoire : démarrage refusé.");
  }
  return result;
}
