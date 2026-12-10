import { describe, expect, it } from "vitest";
import { siteVersion } from "@/lib/site-version";

const sha = "0123456789abcdef0123456789abcdef01234567";

describe("site version", () => {
  it("returns Render's deployed commit and host only", () => {
    expect(siteVersion({ RENDER: "true", RENDER_GIT_COMMIT: sha, SESSION_SECRET: "x", SUPABASE_SERVICE_ROLE_KEY: "y" })).toEqual({ commit: sha, host: "render" });
  });
  it("accepts the VPS commit and refuses anything that is not a full SHA", () => {
    expect(siteVersion({ FWU_SITE_COMMIT: sha.toUpperCase() })).toEqual({ commit: sha, host: "self-hosted" });
    expect(siteVersion({ RENDER_GIT_COMMIT: "main; rm -rf /" }).commit).toBeNull();
    expect(siteVersion({}).commit).toBeNull();
  });
});
