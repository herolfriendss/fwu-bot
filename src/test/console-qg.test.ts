import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkCoAdminAdd, MAX_CO_ADMINS, qgActionSchema, type CoAdmin } from "@/lib/console-qg";

const OWNER = "111111111111111111";
const CO = "222222222222222222";

const mocks = vi.hoisted(() => ({ data: {} as Record<string, unknown>, coAdmins: new Set<string>(), updates: [] as unknown[] }));
vi.mock("@/lib/owner-session.server", () => ({
  useOwnerSession: async () => ({
    get data() { return mocks.data; },
    update: async (patch: Record<string, unknown>) => { mocks.updates.push(patch); mocks.data = { ...mocks.data, ...patch }; },
    clear: async () => { mocks.data = {}; },
  }),
}));
vi.mock("@/lib/console-access.server", () => ({ isCoAdmin: async (id: string) => mocks.coAdmins.has(id) }));

const { consoleViewer, hasConsoleAccess, isOwner, rememberOAuthAttempt, consumeOAuthState } = await import("@/lib/discord.server");

beforeEach(() => {
  process.env["PND_OWNER_DISCORD_ID"] = OWNER;
  process.env["SESSION_SECRET"] = "s".repeat(40);
  mocks.data = {};
  mocks.coAdmins = new Set([CO]);
  mocks.updates = [];
});

describe("console roles", () => {
  it("recognises the OWNER", async () => {
    mocks.data = { ownerDiscordId: OWNER };
    expect(await consoleViewer()).toEqual({ id: OWNER, role: "owner" });
    expect(await isOwner()).toBe(true);
  });

  it("lets an authorised co-admin in, but never as OWNER", async () => {
    mocks.data = { consoleDiscordId: CO };
    expect(await consoleViewer()).toEqual({ id: CO, role: "coadmin" });
    expect(await hasConsoleAccess()).toBe(true);
    expect(await isOwner()).toBe(false);
  });

  it("cuts a co-admin off as soon as the OWNER removes the identifier", async () => {
    mocks.data = { consoleDiscordId: CO };
    mocks.coAdmins.delete(CO);
    expect(await consoleViewer()).toBeNull();
    expect(await hasConsoleAccess()).toBe(false);
  });

  it("refuses empty, forged and malformed sessions", async () => {
    for (const data of [{}, { ownerDiscordId: CO }, { consoleDiscordId: "abc" }, { consoleDiscordId: OWNER }]) {
      mocks.data = data;
      expect(await consoleViewer()).toBeNull();
    }
  });

  it("opens a co-admin session only for a listed identifier, and never mixes it with the OWNER field", async () => {
    await rememberOAuthAttempt({ state: "st", verifier: "v", expiresAt: Date.now() + 60_000 });
    const attempt = await consumeOAuthState("st");
    await expect(attempt!.establish("333333333333333333", "coadmin")).rejects.toThrow();
    await expect(attempt!.establish(OWNER, "coadmin")).rejects.toThrow();
    await attempt!.establish(CO, "coadmin");
    expect(mocks.data).toMatchObject({ consoleDiscordId: CO });
    expect(mocks.data["ownerDiscordId"]).toBeUndefined();
  });
});

describe("QG input", () => {
  const co = (id: string): CoAdmin => ({ discordId: id, label: "", addedAt: "2026-12-12T00:00:00Z", lastLoginAt: null });

  it("refuses the OWNER, duplicates and too many co-admins", () => {
    expect(checkCoAdminAdd(OWNER, [OWNER], [])).toMatch(/OWNER/);
    expect(checkCoAdminAdd(CO, [OWNER], [co(CO)])).toMatch(/déjà/);
    const full = Array.from({ length: MAX_CO_ADMINS }, (_, i) => co(String(300000000000000000 + i)));
    expect(checkCoAdminAdd(CO, [OWNER], full)).toMatch(/Limite/);
    expect(checkCoAdminAdd(CO, [OWNER], [])).toBeNull();
  });

  it("validates every action and cleans labels", () => {
    expect(qgActionSchema.safeParse({ action: "access-add", discordId: "12ab" }).success).toBe(false);
    const ok = qgActionSchema.parse({ action: "access-add", discordId: ` ${CO} `, label: "<b>Nox</b>" });
    expect(ok).toEqual({ action: "access-add", discordId: CO, label: "bNox/b" });
    expect(qgActionSchema.safeParse({ action: "task-add", title: "   " }).success).toBe(false);
    expect(qgActionSchema.safeParse({ action: "task-add", title: "x".repeat(201) }).success).toBe(false);
    expect(qgActionSchema.safeParse({ action: "task-toggle", id: "not-a-uuid", done: true }).success).toBe(false);
    expect(qgActionSchema.safeParse({ action: "drop-table" }).success).toBe(false);
  });
});
