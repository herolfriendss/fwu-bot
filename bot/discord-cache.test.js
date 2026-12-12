import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Client, GatewayIntentBits, Options } from "discord.js";
import { GHOST } from "./guard/ghost-ping.js";
import { SNIPE } from "./features/snipe.js";
import {
  MESSAGE_CACHE_LIMIT,
  MESSAGE_SWEEP_LIFETIME_SECONDS,
  discordCacheOptions,
} from "./discord-cache.js";

function cacheFor(name) {
  const manager = { name };
  return discordCacheOptions().makeCache(manager, null, manager);
}

test("messages stay cached long enough for /snipe and ghost-ping; members are not capped", () => {
  assert.equal(MESSAGE_CACHE_LIMIT, Options.DefaultMakeCacheSettings.MessageManager);
  assert.ok(MESSAGE_SWEEP_LIFETIME_SECONDS * 1000 >= SNIPE.ttlMs, "sweeper shorter than the snipe store");
  assert.ok(MESSAGE_SWEEP_LIFETIME_SECONDS * 1000 >= GHOST.windowMs, "sweeper shorter than ghost-ping");

  const messages = cacheFor("MessageManager");
  assert.equal(messages.maxSize, MESSAGE_CACHE_LIMIT);
  const members = cacheFor("GuildMemberManager");
  assert.equal(members.maxSize, undefined, "members stay an unlimited Collection");
  const users = cacheFor("UserManager");
  assert.equal(users.maxSize, undefined);
  const voice = cacheFor("VoiceStateManager");
  assert.equal(voice.maxSize, undefined);
  const emojis = cacheFor("GuildEmojiManager");
  assert.equal(emojis.maxSize, undefined, "emoji theme reads the emoji cache by name");

  // Le tribunal MALUS compte message.reactions.cache après un fetch : ce cache doit garder les réactions.
  const reactions = cacheFor("ReactionManager");
  reactions.set("✅", { count: 3 });
  assert.equal(reactions.size, 1, "tribunal votes need the message reaction cache");
  const reactionUsers = cacheFor("ReactionUserManager");
  assert.equal(reactionUsers.maxSize, 0);
  const presences = cacheFor("PresenceManager");
  assert.equal(presences.maxSize, 0);
  const bans = cacheFor("GuildBanManager");
  assert.equal(bans.maxSize, 0);

  const { sweepers } = discordCacheOptions();
  assert.equal(sweepers.messages.lifetime, MESSAGE_SWEEP_LIFETIME_SECONDS);
  assert.equal(sweepers.threads.interval, Options.DefaultSweeperSettings.threads.interval);
  assert.equal(sweepers.threads.lifetime, Options.DefaultSweeperSettings.threads.lifetime);
  assert.equal(sweepers.guildMembers, undefined);
  assert.equal(sweepers.users, undefined);
  assert.equal(sweepers.emojis, undefined);
});

test("the client keeps these limits and does not drop the intents /snipe needs", () => {
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.GuildMembers],
    ...discordCacheOptions(),
  });
  assert.equal(client.options.sweepers.messages.lifetime, MESSAGE_SWEEP_LIFETIME_SECONDS);
  assert.equal(client.options.sweepers.threads.lifetime, Options.DefaultSweeperSettings.threads.lifetime);
  assert.equal(client.options.makeCache({ name: "MessageManager" }, null, { name: "MessageManager" }).maxSize, MESSAGE_CACHE_LIMIT);
  assert.equal(client.users.cache.maxSize, undefined);
  client.destroy();

  const index = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.match(index, /discordCacheOptions\(\)/);
  assert.match(index, /GatewayIntentBits\.GuildMessages/);
  assert.match(index, /GatewayIntentBits\.MessageContent/);
  assert.match(index, /GatewayIntentBits\.GuildMembers/);
  assert.match(index, /Partials\.Message/);
  assert.doesNotMatch(index, /GuildPresences/);
});
