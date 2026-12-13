#!/usr/bin/env node
/**
 * Build-time Asset Validator (S4WN v3 Isometric Edition)
 *
 * Verifies every static asset referenced in:
 * - src/app/AssetManifest.ts
 * - src/ui/styles.css
 * - index.html
 * exists under assets/, checks JSON atlas manifests and enforces mobile size budgets.
 */

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const ASSETS_DIR = path.join(ROOT, 'assets');

const FILES_TO_SCAN = [
  'src/app/AssetManifest.ts',
  'src/ui/styles.css',
  'index.html',
];

const URL_REGEX = /['"(](\/(?:sprites|ui|nations|audio)\/[^'")\s]+)['")]/g;

const referenced = new Map();

for (const rel of FILES_TO_SCAN) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) {
    console.error(`❌ Missing source file: ${rel}`);
    process.exit(1);
  }
  const content = fs.readFileSync(full, 'utf8');
  let match;
  while ((match = URL_REGEX.exec(content)) !== null) {
    const assetUrl = match[1];
    if (!referenced.has(assetUrl)) {
      referenced.set(assetUrl, []);
    }
    referenced.get(assetUrl).push(rel);
  }
}

const MAX_ATLAS_BYTES = 1536 * 1024; // 1.5 MB per sprite sheet budget for fast mobile load
const MAX_MUSIC_BYTES = 1536 * 1024; // 1.5 MB per Vorbis music soundtrack
const MAX_AMBIENCE_BYTES = 320 * 1024; // 320 KB per stereo biome loop / bird call
const MAX_SFX_BYTES = 128 * 1024; // 128 KB per UI / Foley cue

let missing = 0;
let invalid = 0;
let totalSpriteBytes = 0;
let totalAudioBytes = 0;

for (const [assetUrl, sources] of referenced.entries()) {
  const diskPath = path.join(ASSETS_DIR, assetUrl.slice(1));
  if (!fs.existsSync(diskPath)) {
    console.error(`❌ Missing asset: ${assetUrl} (referenced in ${sources.join(', ')})`);
    missing++;
    continue;
  }

  if (assetUrl.startsWith('/sprites/') && assetUrl.endsWith('.webp')) {
    const stat = fs.statSync(diskPath);
    totalSpriteBytes += stat.size;
    if (stat.size > MAX_ATLAS_BYTES) {
      console.error(`❌ Sprite sheet exceeds 1.5 MB mobile budget (${(stat.size / 1024).toFixed(1)} KB): ${assetUrl}`);
      invalid++;
    }
    const header = Buffer.alloc(12);
    const fd = fs.openSync(diskPath, 'r');
    fs.readSync(fd, header, 0, 12, 0);
    fs.closeSync(fd);
    if (header.toString('ascii', 0, 4) !== 'RIFF' || header.toString('ascii', 8, 12) !== 'WEBP') {
      console.error(`❌ Invalid WebP header in ${assetUrl}`);
      invalid++;
    }
  }

  if (assetUrl.startsWith('/audio/') && assetUrl.endsWith('.ogg')) {
    const stat = fs.statSync(diskPath);
    totalAudioBytes += stat.size;
    let maxBytes = MAX_SFX_BYTES;
    if (assetUrl.startsWith('/audio/music/')) maxBytes = MAX_MUSIC_BYTES;
    else if (assetUrl.startsWith('/audio/ambience/')) maxBytes = MAX_AMBIENCE_BYTES;
    if (stat.size > maxBytes) {
      console.error(
        `❌ Audio asset exceeds ${(maxBytes / 1024).toFixed(0)} KB budget (${(stat.size / 1024).toFixed(1)} KB): ${assetUrl}`,
      );
      invalid++;
    }
    const header = Buffer.alloc(4);
    const fd = fs.openSync(diskPath, 'r');
    fs.readSync(fd, header, 0, 4, 0);
    fs.closeSync(fd);
    if (header.toString('ascii', 0, 4) !== 'OggS') {
      console.error(`❌ Invalid OggS header in ${assetUrl}`);
      invalid++;
    }
  }

  if (assetUrl.startsWith('/sprites/') && assetUrl.endsWith('.json')) {
    try {
      const parsed = JSON.parse(fs.readFileSync(diskPath, 'utf8'));
      if (!parsed.frames || typeof parsed.frames !== 'object' || Object.keys(parsed.frames).length === 0) {
        console.error(`❌ Sprite atlas JSON has no frames: ${assetUrl}`);
        invalid++;
      }
      if (!parsed.meta?.image) {
        console.error(`❌ Sprite atlas JSON missing meta.image: ${assetUrl}`);
        invalid++;
      }
    } catch (err) {
      console.error(`❌ Invalid JSON in ${assetUrl}:`, err);
      invalid++;
    }
  }
}

if (missing > 0 || invalid > 0) {
  console.error(`\nAsset validation failed: ${missing} missing, ${invalid} invalid.`);
  process.exit(1);
}

console.log(
  `✅ Asset validation passed: all ${referenced.size} referenced asset(s) exist and pass WebP/JSON/OGG budgets (${(totalSpriteBytes / 1024).toFixed(1)} KB sprites, ${(totalAudioBytes / 1024).toFixed(1)} KB audio).`,
);
