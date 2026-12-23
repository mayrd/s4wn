/**
 * S4WN v3 — Pure Isometric Territory Border Stone (Grenzstein) Placement
 *
 * Strictly free of PixiJS/DOM dependencies so perimeter geometry, acute-corner
 * collapsing, rival-border separation, and deterministic sprite variety stay
 * 100% unit-testable in Node/Jest.
 */

export interface BorderStonePlacement {
  /** World tile coordinate (fractional, tucked slightly inside the owned tile). */
  wx: number;
  wy: number;
  /** Deterministic hand-painted stone shape variant (0..2). */
  variant: 0 | 1 | 2;
  /** Always false so 2:1 isometric perspective and NW sunlight stay consistent across borders. */
  flipX: boolean;
  /** World scale factor (compact waist-high medieval Grenzstein). */
  scale: number;
  /** Subtle deterministic screen-space jitter in logical px. */
  jitterX: number;
  jitterY: number;
}

export const BORDER_STONE_VARIANTS = 3;
export const BORDER_STONE_PLAYERS = 4;

/** Inward edge offset from tile center (0.5 = tile boundary; 0.33 leaves clean rival separation). */
const EDGE_INSET = 0.33;
/** Inward corner offset for acute East/West merged diamond tips. */
const CORNER_INSET = 0.30;

function stoneHash(tx: number, ty: number, slot: number): number {
  let h = (Math.imul(tx, 374761393) + Math.imul(ty, 668265263) + Math.imul(slot, 1274126177)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function makePlacement(tx: number, ty: number, offX: number, offY: number, slot: number): BorderStonePlacement {
  const h = stoneHash(tx, ty, slot);
  const variant = (h % BORDER_STONE_VARIANTS) as 0 | 1 | 2;
  const flipX = false;
  const scaleT = ((h >>> 5) & 31) / 31; // 0..1
  const jxT = (((h >>> 10) & 31) / 31) * 2 - 1; // -1..+1
  const jyT = (((h >>> 15) & 31) / 31) * 2 - 1; // -1..+1
  return {
    wx: tx + offX,
    wy: ty + offY,
    variant,
    flipX,
    scale: 0.78 + scaleT * 0.11, // 0.78..0.89 -> ~13-16 logical px tall
    jitterX: jxT * 1.15,
    jitterY: jyT * 0.75,
  };
}

/**
 * Compute natural, evenly spaced Settlers-IV-style Grenzstein placements for an owned tile.
 *
 * - Merges acute East (`hasN && hasE`) and West (`hasS && hasW`) isometric tips into a single
 *   corner stone so vertical perimeter edges never double-stack.
 * - Keeps obtuse North (`hasN && hasW`) and South (`hasS && hasE`) caps as two cleanly spaced
 *   edge stones (~21-43 px apart) so horizontal borders stay continuous without gaps.
 * - Pulls stones slightly inward (`EDGE_INSET = 0.33`) so neighboring rival territories display
 *   distinct parallel rows of differently colored Grenzsteine facing each other.
 */
export function computeTileBorderStones(
  tx: number,
  ty: number,
  hasN: boolean,
  hasE: boolean,
  hasS: boolean,
  hasW: boolean,
): BorderStonePlacement[] {
  if (!hasN && !hasE && !hasS && !hasW) return [];

  const out: BorderStonePlacement[] = [];
  const mergeEastTip = hasN && hasE;
  const mergeWestTip = hasS && hasW;

  if (mergeEastTip) {
    out.push(makePlacement(tx, ty, CORNER_INSET, -CORNER_INSET, 1));
  } else {
    if (hasN) out.push(makePlacement(tx, ty, 0, -EDGE_INSET, 2));
    if (hasE) out.push(makePlacement(tx, ty, EDGE_INSET, 0, 3));
  }

  if (mergeWestTip) {
    out.push(makePlacement(tx, ty, -CORNER_INSET, CORNER_INSET, 4));
  } else {
    if (hasS) out.push(makePlacement(tx, ty, 0, EDGE_INSET, 5));
    if (hasW) out.push(makePlacement(tx, ty, -EDGE_INSET, 0, 6));
  }

  return out;
}

/** Resolve the nature_atlas frame key for a player's painted border stone variant. */
export function borderStoneSpriteKey(ownerId: number, variant: number): string {
  const pid = (((Math.max(1, Math.floor(ownerId)) - 1) % BORDER_STONE_PLAYERS) + BORDER_STONE_PLAYERS) % BORDER_STONE_PLAYERS + 1;
  const v = ((Math.floor(variant) % BORDER_STONE_VARIANTS) + BORDER_STONE_VARIANTS) % BORDER_STONE_VARIANTS;
  return `border_stone_p${pid}_${v}`;
}
