// Memory limits for the Discord.js client.
//
// /snipe does not read the message cache when someone runs the command: it
// copies the text into its own 10-minute map when messageDelete / messageUpdate
// fires. Those events only carry the text when the message is still cached
// (a partial is ignored). Ghost-ping has the same constraint, for 3 minutes.
// So the per-channel message cache stays at the library default (200) and
// messages are kept for a day before the sweeper drops them.
//
// Guild members stay unlimited. GuildMembers is enabled, fetchAllMembers fills
// the cache once, and hierarchy, voice, roles and the tag-role sweep read it.
// There is no member sweeper. Emojis stay cached too: replies look them up by
// name locally. Voice states stay cached: voice tools iterate them.
//
// Message reactions stay at the library default: the MALUS tribunal re-fetches its vote
// message and counts message.reactions.cache (a 0-size cache would always read 0 votes).
// Reaction users and presences are not kept. Starboard and verification already
// fetch a partial reaction. No GuildPresences intent is set, so a presence
// cache would only grow if that intent were added later. Ban lists are fetched
// into a separate bounded snapshot; the manager cache does not retain them.
import { Options } from "discord.js";

/** Last messages kept per channel. Do not lower: /snipe and ghost-ping need them non-partial. */
export const MESSAGE_CACHE_LIMIT = 200;

/** Sweep messages older than this. Covers /snipe's recent window and ghost-ping (3 min). */
export const MESSAGE_SWEEP_LIFETIME_SECONDS = 24 * 60 * 60;

/** How often the message sweeper runs. */
export const MESSAGE_SWEEP_INTERVAL_SECONDS = 10 * 60;

export function discordCacheOptions() {
  return {
    makeCache: Options.cacheWithLimits({
      ...Options.DefaultMakeCacheSettings,
      MessageManager: MESSAGE_CACHE_LIMIT,
      // DMs are not sniped (no guild). A short cache is enough for whatever DM the bot handles.
      DMMessageManager: 50,
      ReactionUserManager: 0,
      PresenceManager: 0,
      GuildBanManager: 0,
      GuildMemberManager: Infinity,
      UserManager: Infinity,
      VoiceStateManager: Infinity,
    }),
    sweepers: {
      ...Options.DefaultSweeperSettings,
      messages: {
        interval: MESSAGE_SWEEP_INTERVAL_SECONDS,
        lifetime: MESSAGE_SWEEP_LIFETIME_SECONDS,
      },
    },
  };
}
