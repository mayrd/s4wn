#!/usr/bin/env node
/**
 * Build-time Asset Existence Validator
 *
 * Verifies every static asset referenced in:
 * - src/app/AssetManifest.ts
 * - src/ui/styles.css
 * - index.html
 * actually exists under assets/ so broken 404 URLs fail CI immediately.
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

const URL_REGEX = /['"(](\/(?:terrain|ui|textures|models|nations|decorations)\/[^'")\s]+)['")]/g;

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

const MAX_GLB_BYTES = 512 * 1024; // 512 KB budget per web-optimized .glb

let missing = 0;
let invalid = 0;
for (const [assetUrl, sources] of referenced.entries()) {
  const diskPath = path.join(ASSETS_DIR, assetUrl.slice(1));
  if (!fs.existsSync(diskPath)) {
    console.error(`❌ Missing asset: ${assetUrl} (referenced in ${sources.join(', ')})`);
    missing++;
    continue;
  }

  if (assetUrl.endsWith('.glb')) {
    const stat = fs.statSync(diskPath);
    if (stat.size > MAX_GLB_BYTES) {
      console.error(`❌ GLB exceeds 512 KB budget (${(stat.size / 1024).toFixed(1)} KB): ${assetUrl}`);
      invalid++;
    }
    const header = Buffer.alloc(4);
    const fd = fs.openSync(diskPath, 'r');
    fs.readSync(fd, header, 0, 4, 0);
    fs.closeSync(fd);
    if (header.toString('ascii') !== 'glTF') {
      console.error(`❌ Invalid glTF binary header in ${assetUrl}`);
      invalid++;
    }
  }
}

if (missing > 0 || invalid > 0) {
  console.error(`\nAsset validation failed: ${missing} missing, ${invalid} invalid.`);
  process.exit(1);
}

console.log(`✅ Asset validation passed: all ${referenced.size} referenced asset(s) exist on disk and pass GLB header/size budgets.`);
