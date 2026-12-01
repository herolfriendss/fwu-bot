import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { BANNER_CATEGORIES, BANNER_ASSET_DIRECTORY, bannerUrl } from "./banners.js";

function gifInfo(bytes) {
  assert.ok(["GIF87a", "GIF89a"].includes(bytes.subarray(0, 6).toString("ascii")), "GIF signature");
  const width = bytes.readUInt16LE(6);
  const height = bytes.readUInt16LE(8);
  let offset = 13;
  const palettes = [];
  const transparentIndexes = new Set();
  const screenFlags = bytes[10];
  let transparentIndex = null;

  function readPalette(flags) {
    const colors = 1 << ((flags & 7) + 1);
    const table = [];
    for (let i = 0; i < colors; i += 1) {
      table.push([bytes[offset], bytes[offset + 1], bytes[offset + 2]]);
      offset += 3;
    }
    palettes.push(table);
  }

  function skipSubBlocks() {
    while (offset < bytes.length) {
      const size = bytes[offset++];
      if (size === 0) return;
      offset += size;
    }
    assert.fail("truncated GIF sub-block");
  }

  if (screenFlags & 0x80) readPalette(screenFlags);
  let frames = 0;
  while (offset < bytes.length) {
    const marker = bytes[offset++];
    if (marker === 0x3b) break;
    if (marker === 0x21) {
      const label = bytes[offset++];
      if (label === 0xf9 && bytes[offset] === 4) {
        const flags = bytes[offset + 1];
        transparentIndex = flags & 1 ? bytes[offset + 4] : null;
        if (transparentIndex !== null) transparentIndexes.add(transparentIndex);
      }
      skipSubBlocks();
      continue;
    }
    assert.equal(marker, 0x2c, "expected an image descriptor");
    offset += 8; // image rectangle
    const imageFlags = bytes[offset++];
    if (imageFlags & 0x80) readPalette(imageFlags);
    offset += 1; // LZW minimum code size
    skipSubBlocks();
    frames += 1;
  }
  assert.equal(bytes.at(-1), 0x3b, "GIF trailer");
  for (const table of palettes) {
    for (let index = 0; index < table.length; index += 1) {
      if (transparentIndexes.has(index)) continue;
      const [red, green, blue] = table[index];
      assert.equal(red, green, "red channel must equal green");
      assert.equal(green, blue, "green channel must equal blue");
    }
  }
  return { width, height, frames, palette: palettes.flat() };
}

test("Discord banners resolve through the stable monochrome asset library", () => {
  const previous = process.env.SITE_URL;
  process.env.SITE_URL = "https://dashboard.example.test/base/";
  assert.equal(BANNER_ASSET_DIRECTORY, "monochrome");
  assert.equal(bannerUrl("fwu"), "https://dashboard.example.test/banners/monochrome/fwu.gif");
  assert.equal(bannerUrl("unknown"), null);
  if (previous === undefined) delete process.env.SITE_URL;
  else process.env.SITE_URL = previous;
});

test("every Discord banner is animated, grayscale, and sized for embeds", () => {
  for (const category of BANNER_CATEGORIES) {
    const path = new URL(`../public/banners/monochrome/${category}.gif`, import.meta.url);
    const { width, height, frames, palette } = gifInfo(readFileSync(path));
    assert.equal(width, 768, `${category} width`);
    assert.equal(height, 144, `${category} height`);
    assert.ok(frames >= 2, `${category} must animate`);
    assert.ok(palette.length > 0, `${category} must have a color table`);
  }
});
