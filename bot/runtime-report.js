// Contrat bot → site (mission 04, B-13) : corps du rapport de statut POST /api/public/bot-status.
// Pur et sans dépendance : le site le valide avec `runtimeReportSchema` (src/lib/bot-status.ts,
// schéma strict). Le test src/test/runtime-report-contract.test.ts vérifie que ce que le bot
// construit est accepté, pour qu'un écart casse la CI au lieu de faire paraître le bot hors ligne.

/** guilds : [{ id, name, icon }] ; quotas et sanctions : tableaux parallèles de résumés (ou null) si inclus. */
export function buildRuntimeReport({ isFwu, profile, connected, startedAt, lastSync, events, guilds, quotas = null, sanctions = null }) {
  return {
    ...(isFwu ? {} : { profile }),
    connected: Boolean(connected),
    startedAt,
    lastSync: lastSync ?? null,
    events,
    guilds: guilds.map((guild, index) => ({
      id: guild.id,
      name: guild.name,
      icon: guild.icon ?? null,
      ...(quotas?.[index] ? { quotas: quotas[index] } : {}),
      ...(sanctions?.[index] ? { sanctions: sanctions[index] } : {}),
    })),
  };
}
