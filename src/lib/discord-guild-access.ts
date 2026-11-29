/** HTTP interactions are limited to explicitly configured FWU guilds (fail closed). */
export function isAllowedDiscordGuild(
  guildId: unknown,
  configured = process.env["FWU_ALLOWED_GUILD_IDS"] ?? process.env["V4_ALLOWED_GUILD_IDS"],
): boolean {
  if (typeof guildId !== "string" || !/^\\d{5,25}$/.test(guildId) || typeof configured !== "string") return false;
  const allowed = configured.split(/[\\s,;]+/).map((id) => id.trim()).filter((id) => /^\\d{5,25}$/.test(id));
  return allowed.includes(guildId);
}
