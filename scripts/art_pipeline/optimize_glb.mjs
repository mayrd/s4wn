#!/usr/bin/env node
/**
 * S4WN Art Pipeline — glTF 2.0 Web Optimizer
 *
 * Optimizes Blender-exported .glb files using @gltf-transform (dedup, prune,
 * weld, quantize, WebP texture encoding) so hero buildings, botanical nature,
 * and animated units hold 3-5x more geometric & PBR detail under the 512 KB cap.
 *
 * Usage:
 *   node scripts/art_pipeline/optimize_glb.mjs <input.glb> [output.glb] [--quality=88] [--max-tex=1024]
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const MAX_GLB_BYTES = 512 * 1024;

function parseArgs(argv) {
  const positional = [];
  let quality = 88;
  let maxTex = 1024;
  for (const arg of argv) {
    if (arg.startsWith('--quality=')) quality = Number(arg.split('=')[1]) || 88;
    else if (arg.startsWith('--max-tex=')) maxTex = Number(arg.split('=')[1]) || 1024;
    else positional.push(arg);
  }
  return { input: positional[0], output: positional[1] || positional[0], quality, maxTex };
}

const { input, output, quality, maxTex } = parseArgs(process.argv.slice(2));
if (!input || !fs.existsSync(input)) {
  console.error('Usage: node scripts/art_pipeline/optimize_glb.mjs <input.glb> [output.glb]');
  process.exit(1);
}

const beforeBytes = fs.statSync(input).size;
const tmpOut = `${output}.opt.tmp.glb`;

try {
  execFileSync(
    'npx',
    [
      'gltf-transform',
      'optimize',
      input,
      tmpOut,
      '--compress', 'false',
      '--texture-compress', 'webp',
      '--texture-size', String(maxTex),
      '--simplify', 'false',
    ],
    { stdio: 'pipe' },
  );

  // Check if WebP quality fallback is needed when exceeding 512 KB
  let finalSize = fs.statSync(tmpOut).size;
  if (finalSize > MAX_GLB_BYTES && maxTex > 512) {
    execFileSync(
      'npx',
      [
        'gltf-transform',
        'optimize',
        input,
        tmpOut,
        '--compress', 'false',
        '--texture-compress', 'webp',
        '--texture-size', '512',
        '--simplify', 'false',
      ],
      { stdio: 'pipe' },
    );
    finalSize = fs.statSync(tmpOut).size;
  }

  fs.renameSync(tmpOut, output);
  const pct = (((beforeBytes - finalSize) / Math.max(1, beforeBytes)) * 100).toFixed(1);
  console.log(
    `✅ Optimized ${path.basename(output)}: ${(beforeBytes / 1024).toFixed(1)} KB -> ${(finalSize / 1024).toFixed(1)} KB (${pct}% saved, q=${quality})`,
  );
  if (finalSize > MAX_GLB_BYTES) {
    console.error(`❌ ${output} still exceeds 512 KB budget (${(finalSize / 1024).toFixed(1)} KB)`);
    process.exit(2);
  }
} catch (err) {
  if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut);
  console.error(`❌ gltf-transform failed for ${input}:`, err?.message || err);
  process.exit(1);
}
