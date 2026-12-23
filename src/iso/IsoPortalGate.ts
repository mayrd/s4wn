/**
 * S4WN v3 — Pure Settlers-II-Style Ancient Portal Gate Layout & Animation Math
 *
 * Strictly free of PixiJS / DOM imports so state transitions, frame cycling,
 * fog-of-war dimming, particle motes, and hit-test bounds stay unit-testable.
 */

export type PortalGateVisualState = 'neutral' | 'enemy' | 'captured';

export const PORTAL_GATE_SPRITE = 'portal_gate';
export const PORTAL_VORTEX_FRAMES = 8;
export const PORTAL_RUNE_FRAMES = 4;
export const PORTAL_FLAME_FRAMES = 4;
export const PORTAL_ANCHOR_Y = 0.78;

export interface PortalOffset {
  readonly x: number;
  readonly y: number;
}

export interface PortalGateHitBounds {
  readonly halfW: number;
  readonly topY: number;
  readonly bottomY: number;
}

/**
 * Exact logical (@1x) coordinates relative to the gate sprite anchor (132, 199.68)
 * inside the 264×256 @2x painted `portal_gate` frame in `buildings_atlas.webp`.
 */
export const PORTAL_GATE_LAYOUT: {
  readonly vortexOffset: PortalOffset;
  readonly runeOffset: PortalOffset;
  readonly brazierOffsets: readonly [PortalOffset, PortalOffset];
  readonly keystoneOffset: PortalOffset;
  readonly pedimentOffset: PortalOffset;
  readonly hitBounds: PortalGateHitBounds;
} = {
  vortexOffset: { x: -1.5, y: -36.8 },
  runeOffset: { x: 6.0, y: -47.8 },
  brazierOffsets: [
    { x: -32.0, y: -18.8 },
    { x: 3.0, y: -3.3 },
  ],
  keystoneOffset: { x: -2.5, y: -59.3 },
  pedimentOffset: { x: -1.0, y: -77.8 },
  hitBounds: { halfW: 42, topY: -92, bottomY: 14 },
};

export interface PortalMote {
  readonly dx: number;
  readonly dy: number;
  readonly radius: number;
  readonly alpha: number;
}

export interface PortalGateAnimFrame {
  readonly state: PortalGateVisualState;
  readonly vortexKey: string;
  readonly vortexNextKey: string;
  readonly vortexBlend: number;
  readonly vortexInnerKey: string;
  readonly vortexInnerNextKey: string;
  readonly runeKey: string;
  readonly runeNextKey: string;
  readonly runeBlend: number;
  readonly flameKeyLeft: string;
  readonly flameNextKeyLeft: string;
  readonly flameKeyRight: string;
  readonly flameNextKeyRight: string;
  readonly flameBlend: number;
  readonly outerColor: number;
  readonly coreColor: number;
  readonly vortexAlpha: number;
  readonly vortexInnerAlpha: number;
  readonly vortexPulseScale: number;
  readonly runeAlpha: number;
  readonly flameScale: number;
  readonly brazierGlowAlpha: number;
  readonly glowFrame: number;
  readonly haloAlpha: number;
  readonly beamAlpha: number;
  readonly dimAlpha: number;
  readonly motes: readonly PortalMote[];
}

export function resolvePortalGateState(
  ownerId: number,
  captured: boolean,
  localPlayerId: number,
): PortalGateVisualState {
  if (captured || (localPlayerId > 0 && ownerId === localPlayerId)) {
    return 'captured';
  }
  if (ownerId !== 0) {
    return 'enemy';
  }
  return 'neutral';
}

const STATE_PALETTE: Record<
  PortalGateVisualState,
  { outer: number; core: number; baseHalo: number; baseRune: number }
> = {
  neutral: { outer: 0x38d9f5, core: 0x9ef2ff, baseHalo: 0.34, baseRune: 0.66 },
  enemy: { outer: 0xff5a4a, core: 0xffb454, baseHalo: 0.38, baseRune: 0.72 },
  captured: { outer: 0xffd859, core: 0xfff5b8, baseHalo: 0.48, baseRune: 0.84 },
};

function smooth01(x: number): number {
  const c = Math.max(0, Math.min(1, x));
  return c * c * (3 - 2 * c);
}

export function computePortalGateAnimation(
  elapsed: number,
  ownerId: number,
  captured: boolean,
  localPlayerId: number,
  visible: boolean,
): PortalGateAnimFrame {
  const t = Number.isFinite(elapsed) ? Math.max(0, elapsed) : 0;
  const state = resolvePortalGateState(ownerId, captured, localPlayerId);
  const pal = STATE_PALETTE[state];
  const dimAlpha = visible ? 1.0 : 0.66;

  // Smooth continuous phase + crossfade blends across the painted sprite strips
  const vortexRate = state === 'captured' ? 8.2 : 6.2;
  const vPos = t * vortexRate;
  const vortexIdx = Math.floor(vPos) % PORTAL_VORTEX_FRAMES;
  const vortexNextIdx = (vortexIdx + 1) % PORTAL_VORTEX_FRAMES;
  const vortexBlend = smooth01(vPos - Math.floor(vPos));
  const vortexInnerIdx = (vortexIdx + 3) % PORTAL_VORTEX_FRAMES;
  const vortexInnerNextIdx = (vortexInnerIdx + 1) % PORTAL_VORTEX_FRAMES;

  const rPos = t * 2.8;
  const runeIdx = Math.floor(rPos) % PORTAL_RUNE_FRAMES;
  const runeNextIdx = (runeIdx + 1) % PORTAL_RUNE_FRAMES;
  const runeBlend = smooth01(rPos - Math.floor(rPos));

  const fPos = t * 7.5;
  const flameIdxLeft = Math.floor(fPos) % PORTAL_FLAME_FRAMES;
  const flameNextIdxLeft = (flameIdxLeft + 1) % PORTAL_FLAME_FRAMES;
  const flameIdxRight = (flameIdxLeft + 2) % PORTAL_FLAME_FRAMES;
  const flameNextIdxRight = (flameIdxRight + 1) % PORTAL_FLAME_FRAMES;
  const flameBlend = smooth01(fPos - Math.floor(fPos));

  const glowFrame = Math.floor(t * 4.5) % 3;

  const pulse = Math.sin(t * 3.1);
  const flicker = Math.sin(t * 9.2) * 0.65 + Math.cos(t * 15.7) * 0.35;

  const motes: PortalMote[] = [];
  if (visible) {
    const moteCount = state === 'captured' ? 6 : 4;
    for (let i = 0; i < moteCount; i++) {
      const p = (t * 0.52 + i / moteCount) % 1;
      motes.push({
        dx: PORTAL_GATE_LAYOUT.vortexOffset.x + Math.sin(t * 2.3 + i * 2.1) * 10,
        dy: -16 - p * 48,
        radius: 2.1 - p * 0.7,
        alpha: (1 - p) * (state === 'captured' ? 0.92 : 0.76),
      });
    }
  }

  return {
    state,
    vortexKey: `portal_vortex_${vortexIdx}`,
    vortexNextKey: `portal_vortex_${vortexNextIdx}`,
    vortexBlend,
    vortexInnerKey: `portal_vortex_${vortexInnerIdx}`,
    vortexInnerNextKey: `portal_vortex_${vortexInnerNextIdx}`,
    runeKey: `portal_runes_${runeIdx}`,
    runeNextKey: `portal_runes_${runeNextIdx}`,
    runeBlend,
    flameKeyLeft: `portal_flame_${flameIdxLeft}`,
    flameNextKeyLeft: `portal_flame_${flameNextIdxLeft}`,
    flameKeyRight: `portal_flame_${flameIdxRight}`,
    flameNextKeyRight: `portal_flame_${flameNextIdxRight}`,
    flameBlend,
    outerColor: pal.outer,
    coreColor: pal.core,
    vortexAlpha: 0.92 * dimAlpha,
    vortexInnerAlpha: 0.52 * dimAlpha,
    vortexPulseScale: 1.0 + 0.03 * pulse,
    runeAlpha: (pal.baseRune + 0.14 * pulse) * dimAlpha,
    flameScale: 0.96 + 0.07 * flicker,
    brazierGlowAlpha: (0.28 + 0.08 * flicker) * dimAlpha,
    glowFrame,
    haloAlpha: (pal.baseHalo + 0.08 * pulse) * dimAlpha,
    beamAlpha: state === 'captured' ? (0.22 + 0.08 * pulse) * dimAlpha : 0,
    dimAlpha,
    motes,
  };
}
