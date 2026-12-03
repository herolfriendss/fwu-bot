import { describe, expect, it } from "vitest";
import { openSession, sealSession, unsealSession, type CookieIO, type SessionCookieConfig } from "@/lib/owner-session.server";

const SECRET = "x".repeat(40);
const NOW = Date.UTC(2026, 11, 3, 12);
const config: SessionCookieConfig = { password: SECRET, name: "pnd-owner-session", maxAge: 600, cookie: { httpOnly: true, secure: true, sameSite: "lax", path: "/" } };

function jar(initial?: string) {
  const writes: { op: "set" | "remove"; value?: string; options: Record<string, unknown> }[] = [];
  const request = {};
  const io: CookieIO = {
    get: () => initial,
    set: (_n, value, options) => writes.push({ op: "set", value, options }),
    remove: (_n, options) => writes.push({ op: "remove", options }),
    requestKey: () => request,
  };
  return { io, writes };
}

describe("owner session cookie", () => {
  it("round-trips and expires inside the sealed payload", () => {
    const sealed = sealSession({ ownerDiscordId: "223456789012345678" }, SECRET, 600, NOW);
    expect(sealed.startsWith("v2.")).toBe(true);
    expect(sealed).not.toContain("223456789012345678");
    expect(unsealSession(sealed, SECRET, NOW + 1000)).toEqual({ ownerDiscordId: "223456789012345678" });
    expect(unsealSession(sealed, SECRET, NOW + 601_000)).toBeNull();
  });

  it("rejects another key, tampering, old formats and garbage", () => {
    const sealed = sealSession({ ownerDiscordId: "223456789012345678" }, SECRET, 600, NOW);
    expect(unsealSession(sealed, "y".repeat(40), NOW)).toBeNull();
    const raw = Buffer.from(sealed.slice(3), "base64url");
    raw[20] = (raw[20] ?? 0) ^ 1;
    expect(unsealSession(`v2.${raw.toString("base64url")}`, SECRET, NOW)).toBeNull();
    expect(unsealSession("Fe26.2**abc", SECRET, NOW)).toBeNull();
    expect(unsealSession("v2.", SECRET, NOW)).toBeNull();
    expect(unsealSession(undefined, SECRET, NOW)).toBeNull();
  });

  it("makes writes visible to later reads of the same request and sets secure attributes", async () => {
    const { io, writes } = jar(sealSession({ oauth: { state: "s", verifier: "v", expiresAt: NOW + 1 } }, SECRET, 600));
    const first = openSession<{ ownerDiscordId?: string; oauth?: unknown }>(config, io);
    expect(first.data.oauth).toBeTruthy();
    await first.clear();
    await first.update({ ownerDiscordId: "223456789012345678" });
    expect(openSession<{ ownerDiscordId?: string; oauth?: unknown }>(config, io).data).toEqual({ ownerDiscordId: "223456789012345678" });
    expect(writes.map((w) => w.op)).toEqual(["remove", "set"]);
    expect(writes[1]?.options).toMatchObject({ httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 600 });
  });
});
