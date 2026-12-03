// Cookie de session OWNER scellé (remplace `useSession`, retiré de TanStack Start 1.169).
//
// Format : "v2." + base64url(iv[12] ‖ chiffré ‖ tag[16]), AES-256-GCM.
// Clé : HKDF-SHA256(SESSION_SECRET, sel fixe, info de version). Le contenu chiffré porte
// sa propre expiration : un cookie rejoué après `maxAge` est refusé même si le
// navigateur l'a conservé. Toute anomalie (format, tag, JSON, expiration) = session vide.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

const PREFIX = "v2.";
const IV_BYTES = 12;
const TAG_BYTES = 16;
const MAX_COOKIE_CHARS = 3_800;

export type SessionCookieConfig = {
  password: string;
  name: string;
  maxAge: number; // seconds
  cookie: { httpOnly: boolean; secure: boolean; sameSite: "lax" | "strict"; path: string };
};

const keys = new Map<string, Buffer>();
function keyFor(password: string): Buffer {
  let key = keys.get(password);
  if (!key) {
    key = Buffer.from(hkdfSync("sha256", password, "pnd-owner-session", "aes-256-gcm/v2", 32));
    keys.clear();
    keys.set(password, key);
  }
  return key;
}

export function sealSession<T extends object>(data: T, password: string, maxAgeSeconds: number, now = Date.now()): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", keyFor(password), iv);
  const plain = Buffer.from(JSON.stringify({ d: data, e: now + maxAgeSeconds * 1000 }));
  const sealed = Buffer.concat([iv, cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
  return PREFIX + sealed.toString("base64url");
}

export function unsealSession<T extends object>(value: string | undefined, password: string, now = Date.now()): T | null {
  if (!value || !value.startsWith(PREFIX) || value.length > MAX_COOKIE_CHARS) return null;
  try {
    const raw = Buffer.from(value.slice(PREFIX.length), "base64url");
    if (raw.length < IV_BYTES + TAG_BYTES + 2) return null;
    const decipher = createDecipheriv("aes-256-gcm", keyFor(password), raw.subarray(0, IV_BYTES));
    decipher.setAuthTag(raw.subarray(raw.length - TAG_BYTES));
    const plain = Buffer.concat([decipher.update(raw.subarray(IV_BYTES, raw.length - TAG_BYTES)), decipher.final()]);
    const parsed = JSON.parse(plain.toString("utf8")) as { d?: unknown; e?: unknown };
    if (typeof parsed.e !== "number" || parsed.e <= now) return null;
    if (!parsed.d || typeof parsed.d !== "object" || Array.isArray(parsed.d)) return null;
    return parsed.d as T;
  } catch {
    return null;
  }
}

export type CookieIO = {
  get: (name: string) => string | undefined;
  set: (name: string, value: string, options: Record<string, unknown>) => void;
  remove: (name: string, options: Record<string, unknown>) => void;
  /** Request identity, so that a write is visible to later reads of the same request. */
  requestKey: () => object | null;
};

const perRequest = new WeakMap<object, Record<string, unknown>>();

export type OwnerSession<T> = { readonly data: T; update: (patch: Partial<T>) => Promise<void>; clear: () => Promise<void> };

export function openSession<T extends object>(config: SessionCookieConfig, io: CookieIO): OwnerSession<T> {
  const key = io.requestKey();
  const cached = key ? perRequest.get(key) : undefined;
  let data = (cached ?? unsealSession<T>(io.get(config.name), config.password) ?? {}) as T;
  const remember = () => { if (key) perRequest.set(key, data as Record<string, unknown>); };
  return {
    get data() { return data; },
    async update(patch) {
      data = { ...data, ...patch };
      remember();
      io.set(config.name, sealSession(data, config.password, config.maxAge), { ...config.cookie, maxAge: config.maxAge });
    },
    async clear() {
      data = {} as T;
      remember();
      io.remove(config.name, { ...config.cookie });
    },
  };
}

/** Session of the current request (TanStack Start server context only). */
export async function useOwnerSession<T extends object>(config: SessionCookieConfig): Promise<OwnerSession<T>> {
  const { getCookie, setCookie, deleteCookie, getRequest } = await import("@tanstack/react-start/server");
  return openSession<T>(config, {
    get: (name) => getCookie(name),
    set: (name, value, options) => setCookie(name, value, options),
    remove: (name, options) => deleteCookie(name, options),
    requestKey: () => { try { return getRequest(); } catch { return null; } },
  });
}
