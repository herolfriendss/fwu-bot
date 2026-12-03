import { beforeEach, describe, expect, it } from "vitest";
import { parseActorProof, resetConsumedActorProofs, snowflakeTime, verifyActorProof } from "@/lib/actor-proof.server";

const DISCORD_EPOCH = 1_420_070_400_000;
const snowflakeAt = (ms: number) => ((BigInt(ms - DISCORD_EPOCH) << 22n) | 1n).toString();
const NOW = Date.UTC(2026, 11, 3, 12, 0, 0);
const OWNER = "100000000000000001";
const GUILD = "200000000000000002";
const APP = "300000000000000003";
const env = { DISCORD_CLIENT_ID: APP };
const token = "a".repeat(80);

function original(body: unknown, ok = true) {
  const calls: string[] = [];
  const fetchImpl = (async (url: string) => {
    calls.push(String(url));
    return { ok, json: async () => body } as Response;
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

const interactionProof = (interactionId: string, applicationId = APP) => ({ kind: "interaction", applicationId, interactionId, token });

describe("actor proof (bot-sync OWNER mutations)", () => {
  beforeEach(() => resetConsumedActorProofs());

  it("parses only well-formed proofs", () => {
    expect(parseActorProof(null)).toBeNull();
    expect(parseActorProof({ kind: "interaction", applicationId: APP, interactionId: "1", token })).toBeNull();
    expect(parseActorProof({ kind: "message", channelId: GUILD, messageId: "x" })).toBeNull();
    expect(snowflakeTime(snowflakeAt(NOW))).toBe(NOW);
  });

  it("accepts a fresh interaction whose original response names the actor, once", async () => {
    const id = snowflakeAt(NOW - 30_000);
    const { fetchImpl, calls } = original({ application_id: APP, interaction_metadata: { id, user: { id: OWNER } } });
    const deps = { fetchImpl, env, now: () => NOW };
    expect(await verifyActorProof({ profile: "fwu", proof: interactionProof(id), actorId: OWNER, guildId: GUILD }, deps)).toBe(true);
    expect(calls[0]).toContain(`/webhooks/${APP}/`);
    // Rejeu de la même interaction refusé.
    expect(await verifyActorProof({ profile: "fwu", proof: interactionProof(id), actorId: OWNER, guildId: GUILD }, deps)).toBe(false);
  });

  it("refuses a claimed OWNER id that Discord attributes to someone else", async () => {
    const id = snowflakeAt(NOW - 1_000);
    const { fetchImpl } = original({ interaction_metadata: { id, user: { id: "999999999999999999" } } });
    expect(await verifyActorProof({ profile: "fwu", proof: interactionProof(id), actorId: OWNER, guildId: GUILD }, { fetchImpl, env, now: () => NOW })).toBe(false);
  });

  it("refuses a foreign application, an unpinned profile, stale or missing proofs", async () => {
    const id = snowflakeAt(NOW - 1_000);
    const { fetchImpl } = original({ interaction_metadata: { id, user: { id: OWNER } } });
    const deps = { fetchImpl, env, now: () => NOW };
    expect(await verifyActorProof({ profile: "fwu", proof: interactionProof(id, "400000000000000004"), actorId: OWNER, guildId: GUILD }, deps)).toBe(false);
    expect(await verifyActorProof({ profile: "fwu", proof: interactionProof(id), actorId: OWNER, guildId: GUILD }, { ...deps, env: {} })).toBe(false);
    const old = snowflakeAt(NOW - 20 * 60_000);
    expect(await verifyActorProof({ profile: "fwu", proof: interactionProof(old), actorId: OWNER, guildId: GUILD }, deps)).toBe(false);
    expect(await verifyActorProof({ profile: "fwu", proof: undefined, actorId: OWNER, guildId: GUILD }, deps)).toBe(false);
    const failing = original({}, false);
    expect(await verifyActorProof({ profile: "fwu", proof: interactionProof(id), actorId: OWNER, guildId: GUILD }, { ...deps, fetchImpl: failing.fetchImpl })).toBe(false);
  });

  it("checks prefix-command messages: author, guild, freshness, single use", async () => {
    const messageId = snowflakeAt(NOW - 10_000);
    const read = (author: string, guild = GUILD, extra: Record<string, unknown> = {}) => (async (path: string) =>
      (path.includes("/messages/") ? { author: { id: author }, ...extra } : { guild_id: guild })) as <T>(path: string) => Promise<T>;
    const proof = { kind: "message", channelId: "500000000000000005", messageId };
    const base = { profile: "fwu" as const, proof, actorId: OWNER, guildId: GUILD };
    expect(await verifyActorProof(base, { discordBot: read("999999999999999999"), now: () => NOW })).toBe(false);
    expect(await verifyActorProof(base, { discordBot: read(OWNER, "600000000000000006"), now: () => NOW })).toBe(false);
    expect(await verifyActorProof(base, { discordBot: read(OWNER, GUILD, { webhook_id: "1" }), now: () => NOW })).toBe(false);
    expect(await verifyActorProof(base, { discordBot: read(OWNER), now: () => NOW + 10 * 60_000 })).toBe(false);
    expect(await verifyActorProof(base, { discordBot: read(OWNER), now: () => NOW })).toBe(true);
    expect(await verifyActorProof(base, { discordBot: read(OWNER), now: () => NOW })).toBe(false);
  });
});
