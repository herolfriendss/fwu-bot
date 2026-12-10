// GUARD — simulateur de permissions (mission 09, B-26) : `/quota simuler`.
// Explique, sans rien consommer ni modifier, si un membre pourrait lancer une commande à quota et
// pourquoi : palier explicite, gel du staff, quota restant, hiérarchie face à une cible.
// Le verdict suit l'ordre réel des contrôles ; le premier refus l'emporte. Aucun palier n'est
// jamais déduit d'un nom de rôle (seules les associations explicites comptent).
import { formatDurationFr } from "./shared/quotas.js";

/**
 * Pur. facts : {
 *   command, tierLabel, tier (null = aucun palier), isOwnerTier (palier 0),
 *   frozenUntil (ms ou null), quota: { exempt } | { maxUses, windowSeconds, used, retryAfterSeconds } | null,
 *   quotaUnavailable (base injoignable), hasTarget, hierarchyRefusal (texte ou null)
 * }
 */
export function simulationVerdict(facts) {
  const steps = [];
  const add = (ok, label, detail) => steps.push({ ok, label, detail });
  if (facts.isOwnerTier) {
    add(true, "Palier", "0 % (owner) : aucune limite");
  } else if (facts.tier == null) {
    add(false, "Palier", "aucun rôle associé à un palier (`/quota palier`)");
  } else if (!facts.canModerate) {
    add(false, "Palier", `${facts.tierLabel} : pas un palier de modération`);
  } else {
    add(true, "Palier", facts.tierLabel);
  }
  if (!facts.isOwnerTier) {
    if (facts.frozenUntil) add(false, "Gel du staff", `actif jusqu'à <t:${Math.floor(facts.frozenUntil / 1000)}:t>`);
    else add(true, "Gel du staff", "aucun");
  }
  if (!facts.isOwnerTier) {
    const q = facts.quota;
    if (facts.quotaUnavailable) add(false, "Quota", "base centrale injoignable : l'action serait refusée");
    else if (q?.exempt) add(true, "Quota", "exemption de quota");
    else if (!q || q.maxUses === 0) add(false, "Quota", `\`${facts.command}\` non autorisée à ce palier`);
    else if (q.maxUses == null) add(true, "Quota", "illimité");
    else {
      const left = Math.max(0, q.maxUses - q.used);
      add(left > 0, "Quota", left > 0
        ? `${left} restant(s) sur ${q.maxUses} / ${formatDurationFr(q.windowSeconds)}`
        : `épuisé (${q.used}/${q.maxUses}), prochain dans ${formatDurationFr(q.retryAfterSeconds)}`);
    }
  }
  if (facts.hasTarget) {
    if (facts.hierarchyRefusal) add(false, "Hiérarchie", String(facts.hierarchyRefusal).replace(/^[⛔❌]\s*/u, ""));
    else add(true, "Hiérarchie", "la cible est en dessous");
  }
  return { allowed: steps.every((step) => step.ok), steps };
}

/** Pur : texte de la réponse (éphémère). */
export function formatSimulation({ memberId, targetId, command }, verdict) {
  const head = `🧪 **Simulation** : <@${memberId}> → \`${command}\`${targetId ? ` sur <@${targetId}>` : ""}`;
  const lines = verdict.steps.map((step) => `${step.ok ? "✅" : "⛔"} **${step.label}** : ${step.detail}`);
  const result = verdict.allowed ? "➡️ **Autorisé** (sous réserve des permissions Discord du bot)." : "➡️ **Refusé** au premier ⛔ ci-dessus.";
  return [head, ...lines, result, "_Lecture seule : rien n'a été consommé ni modifié._"].join("\n");
}
