import { useOwnerSession, type SessionCookieConfig } from "./owner-session.server";
import { redirect } from "@tanstack/react-router";
import { timingSafeEqual } from "node:crypto";
import { isCoAdmin } from "./console-access.server";
import { CONSOLE_ALLOWLIST_MISSING, consoleAllowlistConfigured, isConsoleGuildAllowed } from "./console-discord-guard";
import type { ConsoleRole, ConsoleViewer } from "./console-qg";

export type GateSession = {
  ownerDiscordId?: string | undefined;
  /** Co-gérant autorisé dans le QG (table console_access), revérifié à chaque requête. */
  consoleDiscordId?: string | undefined;
  oauth?: { state: string; verifier: string; expiresAt: number };
};

export const sessionConfig = (): SessionCookieConfig => {
  const password = process.env["SESSION_SECRET"];
  if (!password || password.length < 32) {
    throw new Error("SESSION_SECRET must contain at least 32 characters");
  }
  return {
    password,
    name: "pnd-owner-session",
    maxAge: 60 * 60 * 24 * 7,
    cookie: {
      httpOnly: true,
      secure: true,
      sameSite: "lax" as const,
      path: "/",
    },
  };
};

export function configuredPndOwners(): string[] {
  const ownerId = process.env["PND_OWNER_DISCORD_ID"]?.trim() ?? "";
  return /^\d{5,25}$/.test(ownerId) ? [ownerId] : [];
}

function constantTimeTextEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** OWNER seul (PND_OWNER_DISCORD_ID) : QG, accès des co-gérants, AUTHORITY. */
export async function isOwner() {
  const session = await useOwnerSession<GateSession>(sessionConfig());
  const actorId = session.data.ownerDiscordId;
  return typeof actorId === "string" && configuredPndOwners().includes(actorId);
}

export async function requireOwner() {
  if (!(await isOwner())) throw redirect({ to: "/connexion" });
}

/**
 * Qui consulte la console : l'OWNER, ou un co-gérant encore présent dans console_access.
 * Le co-gérant est revérifié à chaque requête (cache de 10 s, vidé à chaque retrait).
 */
export async function consoleViewer(): Promise<ConsoleViewer | null> {
  const session = await useOwnerSession<GateSession>(sessionConfig());
  const owners = configuredPndOwners();
  const ownerId = session.data.ownerDiscordId;
  if (typeof ownerId === "string" && owners.includes(ownerId)) return { id: ownerId, role: "owner" };
  const coId = session.data.consoleDiscordId;
  if (typeof coId === "string" && /^\d{5,25}$/.test(coId) && !owners.includes(coId) && (await isCoAdmin(coId))) {
    return { id: coId, role: "coadmin" };
  }
  return null;
}

/** OWNER ou co-gérant : tout le site sauf le QG et AUTHORITY. */
export async function hasConsoleAccess() {
  return (await consoleViewer()) !== null;
}

export async function requireConsoleAccess() {
  if (!(await hasConsoleAccess())) throw redirect({ to: "/connexion" });
}

const consumedOAuthStates = new Map<string, number>();

export async function consumeOAuthState(provided: string) {
  const now = Date.now();
  for (const [state, expiry] of consumedOAuthStates) {
    if (expiry <= now) consumedOAuthStates.delete(state);
  }
  if (consumedOAuthStates.has(provided)) return null;
  const session = await useOwnerSession<GateSession>(sessionConfig());
  const pending = session.data.oauth;
  if (!pending || pending.expiresAt < now || !constantTimeTextEqual(pending.state, provided)) {
    return null;
  }
  consumedOAuthStates.set(provided, pending.expiresAt);
  while (consumedOAuthStates.size > 2_000) {
    const oldest = consumedOAuthStates.keys().next().value;
    if (oldest === undefined) break;
    consumedOAuthStates.delete(oldest);
  }
  // Consume the browser's pending state before contacting Discord. A failed
  // exchange must not leave a reusable authorization attempt in the cookie.
  const verifier = pending.verifier;
  await session.clear();
  return {
    verifier,
    establish: async (discordId: string, role: ConsoleRole = "owner") => {
      const owners = configuredPndOwners();
      if (role === "owner") {
        if (!owners.includes(discordId)) throw new Error("Not an authorized PND owner");
        await session.update({ ownerDiscordId: discordId, consoleDiscordId: undefined });
        return;
      }
      if (owners.includes(discordId) || !(await isCoAdmin(discordId))) throw new Error("Not an authorized console co-admin");
      await session.update({ consoleDiscordId: discordId, ownerDiscordId: undefined });
    },
    clear: async () => session.clear(),
  };
}

const DISCORD_API_URL = "https://discord.com/api/v10";

export const cache = new Map<string, { value: unknown; exp: number }>();

type DiscordInit = RequestInit & { discordCache?: "default" | "no-store" };

export async function discord<T>(path: string, init?: DiscordInit): Promise<T> {
  const token = process.env["DISCORD_BOT_TOKEN"];
  if (!token) throw new Error("DISCORD_BOT_TOKEN is not configured");
  const fresh = init?.discordCache === "no-store";
  const requestInit: RequestInit = { ...init };
  delete (requestInit as DiscordInit).discordCache;

  const method = requestInit.method?.toUpperCase() ?? "GET";
  const isGet = method === "GET";
  if (isGet && !fresh) {
    const hit = cache.get(path);
    if (hit && hit.exp > Date.now()) return hit.value as T;
  }

  const headers = new Headers(init?.headers);
  headers.set("Authorization", `Bot ${token}`);
  if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");

  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${DISCORD_API_URL}/${path.replace(/^\/+/, "")}`, { ...requestInit, headers });
    if (res.status === 429 && attempt < 3) {
      let wait = Number(res.headers.get("retry-after")) || 1;
      try {
        const body = (await res.json()) as { retry_after?: number };
        if (body.retry_after) wait = body.retry_after;
      } catch {
        // No JSON body: keep the Retry-After header value.
      }
      await new Promise((resolve) => setTimeout(resolve, Math.min(wait, 10) * 1000 + 100));
      continue;
    }
    if (!res.ok) {
      await res.text();
      console.error(`Discord request failed [${res.status}]`);
      throw new Error(`Discord request failed (${res.status}).`);
    }
    const text = await res.text();
    const value = text ? (JSON.parse(text) as T) : (undefined as T);
    if (isGet && !fresh) {
      const now = Date.now();
      if (cache.size >= 500) {
        for (const [key, entry] of cache) if (entry.exp <= now) cache.delete(key);
        while (cache.size >= 500) {
          const oldest = cache.keys().next().value;
          if (oldest === undefined) break;
          cache.delete(oldest);
        }
      }
      cache.set(path, { value, exp: now + 15_000 });
    }
    return value;
  }
}

export const snowflake = (v: unknown) => {
  if (typeof v !== "string" || !/^\d{5,25}$/.test(v)) throw new Error("Invalid id");
  return v;
};

/** La console ne parle qu'aux serveurs de l'allowlist (MZ reste éteint sans opt-in). */
export function assertConsoleGuild(guildId: string) {
  if (!consoleAllowlistConfigured()) throw new Error(CONSOLE_ALLOWLIST_MISSING);
  if (!isConsoleGuildAllowed(guildId)) throw new Error("Ce serveur n'est pas autorisé.");
}

/** Refuse un salon sans serveur, ou hors allowlist. Lecture Discord non mise en cache. */
export async function assertConsoleChannel(channelId: string) {
  const channel = await discord<{ guild_id?: string }>(`channels/${channelId}`, { discordCache: "no-store" });
  if (!channel?.guild_id || !isConsoleGuildAllowed(channel.guild_id)) {
    throw new Error("Ce salon n'appartient pas à un serveur autorisé.");
  }
  return channel.guild_id;
}

export async function discordWrite(path: string, method: string, body?: unknown): Promise<void> {
  await discord(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}

export const invalidateCache = (prefix: string) => {
  for (const key of [...cache.keys()]) if (key.startsWith(prefix)) cache.delete(key);
};

/** Logout: drop the owner session cookie. */
export async function clearOwnerSession() {
  const session = await useOwnerSession<GateSession>(sessionConfig());
  await session.clear();
}

/** Start of the OAuth flow: remember state and PKCE verifier for 10 minutes. */
export async function rememberOAuthAttempt(oauth: NonNullable<GateSession["oauth"]>) {
  const session = await useOwnerSession<GateSession>(sessionConfig());
  await session.update({ oauth });
}
