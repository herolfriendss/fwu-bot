import test from "node:test";
import assert from "node:assert/strict";
import { detectImage, downloadRoleIcon, isDiscordAttachmentUrl, validateRoleIconImage, ROLE_ICON_MAX_BYTES } from "./role-icon-image.js";

const png = (w, h, pad = 0) => {
  const b = Buffer.alloc(33 + pad);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8); b.write("IHDR", 12, "ascii"); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20);
  return b;
};
const jpeg = (w, h) => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x03, 0, 0, 0, 0, 0, 0]);
const webpX = (w, h) => {
  const b = Buffer.alloc(30); b.write("RIFF", 0, "ascii"); b.write("WEBP", 8, "ascii"); b.write("VP8X", 12, "ascii");
  b.writeUIntLE(w - 1, 24, 3); b.writeUIntLE(h - 1, 27, 3); return b;
};

const gif = (w, h, version = "89a") => { const b = Buffer.alloc(13); b.write(`GIF${version}`, 0, "ascii"); b.writeUInt16LE(w, 6); b.writeUInt16LE(h, 8); return b; };

test("type réel lu dans les octets : PNG, JPEG, WebP, GIF ; le reste refusé quel que soit le nom", () => {
  assert.deepEqual(detectImage(png(128, 96)), { type: "png", width: 128, height: 96 });
  assert.deepEqual(detectImage(jpeg(300, 200)), { type: "jpeg", width: 300, height: 200 });
  assert.deepEqual(detectImage(webpX(256, 256)), { type: "webp", width: 256, height: 256 });
  assert.deepEqual(detectImage(gif(128, 64)), { type: "gif", width: 128, height: 64 }, "GIF accepté (décision 156)");
  assert.deepEqual(detectImage(gif(96, 96, "87a")), { type: "gif", width: 96, height: 96 });
  assert.equal(detectImage(Buffer.from("GIF89a")), null, "GIF tronqué");
  assert.equal(detectImage(Buffer.from("GIF90a\x80\x00\x80\x00")), null, "fausse signature GIF");
  assert.equal(detectImage(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>")), null, "SVG refusé");
  assert.equal(detectImage(Buffer.from([0x89, 0x50, 0x4e, 0x47])), null, "PNG tronqué");
  assert.equal(detectImage(Buffer.alloc(0)), null);
});

test("taille et dimensions bornées", () => {
  assert.throws(() => validateRoleIconImage(Buffer.alloc(0)), /vide/);
  assert.throws(() => validateRoleIconImage(png(128, 128, ROLE_ICON_MAX_BYTES)), /256 Ko/);
  assert.throws(() => validateRoleIconImage(png(32, 128)), /trop petite/);
  assert.throws(() => validateRoleIconImage(png(4096, 128)), /trop grande/);
  assert.throws(() => validateRoleIconImage(Buffer.from("not an image at all")), /PNG, JPEG, WebP ou GIF/);
  assert.equal(validateRoleIconImage(gif(64, 64)).type, "gif");
  assert.equal(validateRoleIconImage(png(64, 64)).type, "png");
});

test("seules les pièces jointes du CDN Discord en HTTPS sont téléchargées", () => {
  assert.equal(isDiscordAttachmentUrl("https://cdn.discordapp.com/ephemeral-attachments/1/2/a.png?ex=1"), true);
  assert.equal(isDiscordAttachmentUrl("https://media.discordapp.net/attachments/1/2/a.png"), true);
  assert.equal(isDiscordAttachmentUrl("http://cdn.discordapp.com/a.png"), false);
  assert.equal(isDiscordAttachmentUrl("https://cdn.discordapp.com.evil.example/a.png"), false);
  assert.equal(isDiscordAttachmentUrl("https://user:pw@cdn.discordapp.com/a.png"), false);
  assert.equal(isDiscordAttachmentUrl("https://169.254.169.254/latest"), false);
  assert.equal(isDiscordAttachmentUrl(null), false);
});

test("téléchargement : coupé au-delà de 256 Ko même si la taille annoncée ment, redirections refusées", async () => {
  const url = "https://cdn.discordapp.com/attachments/1/2/a.png";
  const seen = [];
  const body = (chunks) => ({ ok: true, body: (async function* () { yield* chunks; })() });
  const ok = await downloadRoleIcon({ url, size: 40 }, { fetchImpl: async (u, opts) => { seen.push(opts.redirect); return body([png(128, 128).subarray(0, 20), png(128, 128).subarray(20)]); } });
  assert.equal(ok.type, "png"); assert.equal(ok.width, 128); assert.deepEqual(seen, ["error"]);
  await assert.rejects(downloadRoleIcon({ url, size: 10 }, { fetchImpl: async () => body([Buffer.alloc(200_000), Buffer.alloc(200_000)]) }), /256 Ko/);
  await assert.rejects(downloadRoleIcon({ url, size: ROLE_ICON_MAX_BYTES + 1 }, { fetchImpl: async () => { throw new Error("ne doit pas télécharger"); } }), /256 Ko/);
  await assert.rejects(downloadRoleIcon({ url: "https://evil.example/a.png" }, { fetchImpl: async () => { throw new Error("ne doit pas télécharger"); } }), /introuvable/);
  await assert.rejects(downloadRoleIcon(null), /introuvable/);
  await assert.rejects(downloadRoleIcon({ url, size: 1 }, { fetchImpl: async () => ({ ok: false }) }), /impossible/);
});

test("formulaire d'image : un seul fichier obligatoire", async () => {
  const { imageModal } = await import("./personal-role-panel.js");
  const json = imageModal().toJSON();
  assert.equal(json.custom_id, "prole:image-modal");
  assert.deepEqual({ ...json.components[0].component }, { type: 19, custom_id: "image", min_values: 1, max_values: 1, required: true });
});
