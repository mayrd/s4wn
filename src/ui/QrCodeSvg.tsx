/**
 * S4WN v3 — Zero-Dependency Inline QR Code SVG (Version 3-L / 4-L Byte Mode)
 *
 * Lets couch friends point their phone camera at the host's screen to join
 * a 2–4P room directly via `?room=XXXX` with zero external API calls.
 */

import { h } from 'preact';

// GF(256) with primitive polynomial 0x11d (QR standard)
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];
}

function rsEncode(data: Uint8Array, ecCount: number): Uint8Array {
  let gen = new Uint8Array([1]);
  for (let i = 0; i < ecCount; i++) {
    const next = new Uint8Array(gen.length + 1);
    const root = EXP[i];
    for (let j = 0; j < gen.length; j++) {
      next[j] ^= gen[j];
      next[j + 1] ^= gfMul(gen[j], root);
    }
    gen = next;
  }
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    for (let j = 0; j < ecCount - 1; j++) rem[j] = rem[j + 1];
    rem[ecCount - 1] = 0;
    for (let j = 0; j < ecCount; j++) {
      rem[j] ^= gfMul(gen[j + 1], factor);
    }
  }
  return rem;
}

/** Generate a valid QR Version 4-L (33x33, up to 78 UTF-8 bytes) boolean matrix. */
export function encodeQrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text.slice(0, 76));
  const size = 33; // Version 4
  const totalDataCodewords = 80;
  const ecCount = 20;

  // 1. Build bit stream (0100 byte mode + 8-bit length + payload + terminator + pad)
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };
  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);
  pushBits(0, Math.min(4, totalDataCodewords * 8 - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);

  const data = new Uint8Array(totalDataCodewords);
  for (let i = 0; i < bits.length / 8; i++) {
    let v = 0;
    for (let b = 0; b < 8; b++) v = (v << 1) | bits[i * 8 + b];
    data[i] = v;
  }
  const padBytes = [0xec, 0x11];
  for (let i = bits.length / 8; i < totalDataCodewords; i++) {
    data[i] = padBytes[(i - bits.length / 8) & 1];
  }

  const ec = rsEncode(data, ecCount);
  const codewords = new Uint8Array(totalDataCodewords + ecCount);
  codewords.set(data, 0);
  codewords.set(ec, totalDataCodewords);

  // 2. Place function patterns on 33x33 grid
  const mod: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const reserved: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));

  const setFn = (r: number, c: number, dark: boolean) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    mod[r][c] = dark;
    reserved[r][c] = true;
  };

  const drawFinder = (r0: number, c0: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const inside = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const border = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const core = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFn(r0 + dr, c0 + dc, inside && (border || core));
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Alignment pattern at (26, 26) for Version 4
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
      setFn(26 + dr, 26 + dc, dark);
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFn(6, i, i % 2 === 0);
    setFn(i, 6, i % 2 === 0);
  }
  // Dark module
  setFn(size - 8, 8, true);

  // Reserve format info strips (ECC Level L = 01, Mask 0 = 000 -> format bits 0x77c4)
  const formatBits = 0x77c4;
  for (let i = 0; i < 15; i++) {
    const bit = ((formatBits >> (14 - i)) & 1) === 1;
    // Around top-left
    if (i < 6) setFn(8, i, bit);
    else if (i === 6) setFn(8, 7, bit);
    else if (i === 7) setFn(8, 8, bit);
    else if (i === 8) setFn(7, 8, bit);
    else setFn(14 - i, 8, bit);
    // Bottom-left & top-right
    if (i < 7) setFn(size - 1 - i, 8, bit);
    else setFn(8, size - 15 + i, bit);
  }

  // 3. Place data & ECC bits in standard upward/downward zigzag with Mask 0 ((r+c)%2===0)
  let bitIdx = 0;
  let upward = true;
  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < size; step++) {
      const row = upward ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (reserved[row][c]) continue;
        const cw = codewords[bitIdx >> 3] ?? 0;
        const bit = ((cw >> (7 - (bitIdx & 7))) & 1) === 1;
        mod[row][c] = (row + c) % 2 === 0 ? !bit : bit;
        bitIdx++;
      }
    }
    upward = !upward;
  }
  return mod;
}

export function QrCodeSvg({ value, size = 148 }: { value: string; size?: number }) {
  const matrix = encodeQrMatrix(value);
  const n = matrix.length;
  const quiet = 2;
  const vb = n + quiet * 2;
  const rects: h.JSX.Element[] = [];

  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (matrix[r][c]) {
        rects.push(h('rect', { key: `${r}-${c}`, x: c + quiet, y: r + quiet, width: 1, height: 1, fill: '#15202b' }));
      }
    }
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${vb} ${vb}`}
      class="qr-svg"
      role="img"
      aria-label="Room Join QR Code"
    >
      <rect x="0" y="0" width={vb} height={vb} rx="2" fill="#faf6ec" />
      {rects}
    </svg>
  );
}
