/**
 * S4WN v3.1 — Lush Painterly PixiJS 8 Isometric World Renderer
 *
 * Renders a seamless, zero-grid-line classic Settlers IV world:
 * - Seamless overlapping terrain diamonds + rolling macro sunlit meadow variation
 * - 6-frame sparkling animated water + feathered sandy shores + 3-frame lapping surf foam
 * - Forest/mountain biome edge blends + ambient meadow wildflowers, ferns, reeds & bushes
 * - Y-sorted 4-frame swaying layered trees, 4-stage wheat fields & animated wildlife
 * - Rich 3-faction painterly buildings with 8-frame windmill sails, reciprocating sawmill saws,
 *   turning waterwheels, curling chimney smoke, flickering hearths & waving banners
 * - Animated decorations (4-frame fountains, glowing lanterns, blooming gardens, monuments)
 * - Expressive 4-direction (front + back) role-colored settlers carrying visible wares
 * - Workshop Wuselfaktor particle flecks, drifting sunlit cloud shadows & soft Fog of War
 */

import { Application, Container, Graphics, Sprite, Texture } from 'pixi.js';
import { GameLoop } from '../game/GameLoop';
import { BuildingType, ResourceType, buildingInputs } from '../economy/types';
import { Terrain, UnitKind, UnitState } from '../game/types';
import { MINE_FOODS, isFoodMine } from '../game/Economy';
import {
  getBuildingWorkLayout,
  getForestTreeInfo,
  type BuildingSpriteNation,
  type ForestTreeKind,
} from '../game/WorkerActivity';
import { getStoneDepositVisual, getTreeVisualScale } from '../game/WorldResources';
import { WildlifeSim } from '../game/WildlifeSim';
import { getPlayerColor, spriteNationKey } from '../app/AssetManifest';
import {
  BASE_ANIM_PACE,
  type BuildingAnimState,
  type BuildingIdlePose,
  type BuildingIdleTrack,
  CARRIED_WARE_SCALE,
  CARRY_HAND_OFFSETS_8,
  GROUND_WARE_SCALE,
  GROUND_WARE_VISUAL_CENTER_DY,
  UNIT_WORLD_SCALE,
  type UnitMotionTrack,
  type UnitVisualPose,
  WILDLIFE_BIRD_SCALE,
  WILDLIFE_BUTTERFLY_SCALE,
  WILDLIFE_GRAZER_SCALE,
  type FoliageWindKind,
  computeBuildingAnimationState,
  computeDeathMistPuffs,
  computeFallingTreePose,
  computeFoliageWindTransform,
  computeSproutSaplingScale,
  createBuildingIdleTrack,
  createUnitMotionTrack,
  getGroundWareSlotOffset,
  getSettlerRoleSpec,
  mixRgbHex,
  resolveSettlerRole,
  stepBuildingIdleTrack,
  stepUnitMotionTrack,
} from './IsoAnimationMath';
import { IsoCamera } from './IsoCamera';
import { getRoundedTerritoryBorders } from './IsoBorderStones';
import { ISO_CIRCLE_RX_PER_TILE, ISO_CIRCLE_RY_PER_TILE } from './IsoFogMath';
import { IsoFogOverlay } from './IsoFogOverlay';
import { IsoRoundedTileCache } from './IsoRoundedTileCache';
import {
  biomePrefixForTerrain,
  isFullInteriorShape,
  needsRoundedBiomeOverlay,
  needsRoundedDeepOverlay,
  needsRoundedWaterOverlay,
  resolveFlatBiomeVertexInfo,
  resolveWaterVertexInfo,
  type RoundedBiomePrefix,
} from './IsoTerrainShapes';
import { GEOLOGIST_MISSION_RADIUS, SCOUT_EXPLORE_RADIUS } from '../game/HQSpecialists';
import {
  PORTAL_ANCHOR_Y,
  PORTAL_GATE_LAYOUT,
  PORTAL_GATE_SPRITE,
  computePortalGateAnimation,
} from './IsoPortalGate';
import { ISO_HALF_H, ISO_HALF_W, isoDepth, tileToIso } from './IsoProjection';
import {
  FLAT_TERRAIN_ANCHOR_Y,
  FLAT_ZERO_SLOPE_INFO,
  SLOPE_TERRAIN_ANCHOR_Y,
  getTerrainHeightfield,
  resolveTerrainSpriteKey,
  type IsoTerrainHeightfield,
} from './IsoTerrainHeight';
import { IsoSpriteBank } from './IsoSpriteBank';
import {
  computeConstructionVisuals,
  getBuildingSilhouette,
  sampleSilhouetteSpan,
} from './BuildingSilhouettes';
import {
  scanBuildSpotsInBounds,
  getBuildingHelpSpriteKind,
  getBuildingInfluenceRadius,
  hasOutdoorWorkArea,
  isMineBuilding,
  isBuildingCompatibleWithTile,
  hasDecorationBuildingClearance,
  shouldDisplayGarrisonBanner,
} from '../game/BuildCapabilities';
import { DecorationTier } from '../game/Decorations';
import {
  FOOTPATH_VISIBLE_WEAR,
  PACKED_ROAD_WEAR_THRESHOLD,
} from '../game/RoadNetwork';
import { buildFootpathGeometry, type FootpathSample } from './IsoFootpathMath';
import { getSoldierRankSpec } from '../game/SoldierRanks';
import { getBuildingGarrisonBreakdown } from '../game/TowerWarfare';

export interface ActiveMapPing {
  x: number;
  y: number;
  ownerId: number;
  label?: string;
  intent?: 'look' | 'attack' | 'defend' | 'goods';
  age: number;
}

const PING_INTENT_COLORS: Record<string, number> = {
  attack: 0xff5a5a,
  defend: 0x4da6ff,
  goods: 0xf4c44e,
};

export interface GroundMarkerFx {
  x: number;
  y: number;
  color: number;
  age: number;
  kind: 'move' | 'attack' | 'heal' | 'spark';
}

export interface ArrowFx {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  age: number;
  duration: number;
  elevated?: boolean;
  isCrit?: boolean;
}

export interface FallingTreeFx {
  x: number;
  y: number;
  age: number;
  duration: number;
  dir: 1 | -1;
  kind?: ForestTreeKind;
}

export interface PlantedSaplingFx {
  x: number;
  y: number;
  age: number;
  duration: number;
}

export interface WorkBurstFx {
  x: number;
  y: number;
  age: number;
  duration: number;
  kind: 'wood' | 'stone' | 'grain' | 'produce';
}

export interface DeathMistFx {
  x: number;
  y: number;
  ownerId: number;
  age: number;
  duration: number;
  seed: number;
}

export interface RenderOverlayState {
  placingBuilding: BuildingType | null;
  placingDecoration: DecorationTier | 'fountain' | 'lantern' | 'flowers' | null;
  previewTile: { x: number; y: number } | null;
  selectedBuildingIndex: number | null;
  selectedUnitIds: ReadonlySet<number>;
  selectedVein?: { x: number; y: number } | null;
  selectedMountain?: { x: number; y: number } | null;
  selectedBorderStone?: { x: number; y: number; wx: number; wy: number } | null;
  settingWorkArea: boolean;
  pings: ActiveMapPing[];
  groundMarkers: GroundMarkerFx[];
  arrows: ArrowFx[];
  fallingTrees?: FallingTreeFx[];
  plantedSaplings?: PlantedSaplingFx[];
  workBursts?: WorkBurstFx[];
  deathMists?: DeathMistFx[];
}

class SpritePool {
  private pool: Sprite[] = [];
  private activeCount = 0;

  constructor(private container: Container) {}

  beginFrame(): void {
    this.activeCount = 0;
  }

  acquire(texture: Texture): Sprite {
    let sp: Sprite;
    if (this.activeCount < this.pool.length) {
      sp = this.pool[this.activeCount];
      sp.texture = texture;
      sp.visible = true;
    } else {
      sp = new Sprite(texture);
      this.pool.push(sp);
      this.container.addChild(sp);
    }
    sp.tint = 0xffffff;
    sp.alpha = 1;
    sp.scale.set(1, 1);
    sp.rotation = 0;
    sp.skew.set(0, 0);
    this.activeCount++;
    return sp;
  }

  endFrame(): void {
    for (let i = this.activeCount; i < this.pool.length; i++) {
      this.pool[i].visible = false;
    }
  }
}

class GraphicsPool {
  private pool: Graphics[] = [];
  private activeCount = 0;

  constructor(private container: Container) {}

  beginFrame(): void {
    this.activeCount = 0;
  }

  acquire(): Graphics {
    let g: Graphics;
    if (this.activeCount < this.pool.length) {
      g = this.pool[this.activeCount];
      g.clear();
      g.visible = true;
    } else {
      g = new Graphics();
      this.pool.push(g);
      this.container.addChild(g);
    }
    this.activeCount++;
    return g;
  }

  endFrame(): void {
    for (let i = this.activeCount; i < this.pool.length; i++) {
      this.pool[i].visible = false;
    }
  }
}

const TERRAIN_ANCHOR_Y = FLAT_TERRAIN_ANCHOR_Y;

/** Smooth continuous sunlit/emerald meadow warmth interpolation (zero stepped seams). */
function macroMeadowTint(tx: number, ty: number): number {
  const wave = Math.sin(tx * 0.21 + ty * 0.15) * Math.cos(tx * 0.11 - ty * 0.26);
  const r = Math.min(255, Math.max(240, Math.round(251 + wave * 4)));
  const g = Math.min(255, Math.max(242, Math.round(252 + wave * 3)));
  const b = Math.min(255, Math.max(236, Math.round(245 - wave * 6)));
  return (r << 16) | (g << 8) | b;
}

function isWater(t: Terrain | undefined): boolean {
  return t === Terrain.Water || t === Terrain.DeepWater;
}

function isMeadow(t: Terrain): boolean {
  return t === Terrain.Grass || t === Terrain.Forest;
}

export class IsoWorldRenderer {
  public readonly app: Application;
  public readonly sprites = new IsoSpriteBank();

  private worldRoot = new Container();
  private terrainLayer = new Container();
  private blendLayer = new Container();
  private roadLayer = new Container();
  private roadGfx = new Graphics();
  private borderGfx = new Graphics();
  private overlayGfx = new Graphics();
  private helpLayer = new Container();
  private worldLayer = new Container();
  private cloudGfx = new Graphics();
  private fxGfx = new Graphics();
  private fogOverlay: IsoFogOverlay | null = null;
  private roundedTiles = new IsoRoundedTileCache();

  private terrainPool: SpritePool;
  private blendPool: SpritePool;
  private roadPool: SpritePool;
  private helpPool: SpritePool;
  private worldPool: SpritePool;
  private doorPool: GraphicsPool;

  private wallElapsed = 0;
  private elapsed = 0;
  private simElapsed = 0;
  private roadPendingDirty = true;
  private lastRoadRebuildTime = -10;
  private lastRoadMapRef: unknown = null;
  private lastRoadHfRef: IsoTerrainHeightfield | null = null;
  private lastRoadBlockerCount = -1;
  private cachedBuildSpots: Array<{ x: number; y: number; kind: 'small' | 'medium' | 'large' | 'mine' }> = [];
  private cachedBuildKey = '';
  private unitMotionTracks = new Map<number, UnitMotionTrack>();
  private buildingIdleTracks = new Map<number, BuildingIdleTrack>();
  private doorVisualOpen = new Map<number, number>();
  private readonly idleSessionSalt = Math.floor(Math.random() * 0x7fffffff);
  private footDust: Array<{ x: number; y: number; age: number; maxAge: number; color: number }> = [];
  private initialized = false;
  private appInitialized = false;
  private disposed = false;
  private boundCanvas: HTMLCanvasElement | null = null;

  constructor() {
    this.app = new Application();
    this.terrainPool = new SpritePool(this.terrainLayer);
    this.blendPool = new SpritePool(this.blendLayer);
    this.roadLayer.addChild(this.roadGfx);
    this.roadPool = new SpritePool(this.roadLayer);
    this.helpPool = new SpritePool(this.helpLayer);
    this.worldPool = new SpritePool(this.worldLayer);
    this.doorPool = new GraphicsPool(this.worldLayer);
    this.terrainLayer.sortableChildren = true;
    this.blendLayer.sortableChildren = true;
    this.worldLayer.sortableChildren = true;
  }

  getUnitRenderPos(unitId: number): { x: number; y: number } | null {
    const tr = this.unitMotionTracks.get(unitId);
    return tr ? { x: tr.renderX, y: tr.renderY } : null;
  }

  /** Force an immediate PixiJS renderer resize to match the game container bounds. */
  syncViewportSize(): boolean {
    if (!this.appInitialized || this.disposed) return false;
    const target = this.boundCanvas?.parentElement ?? this.boundCanvas;
    const rect = target?.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect && rect.width > 0 ? rect.width : window.innerWidth));
    const h = Math.max(1, Math.round(rect && rect.height > 0 ? rect.height : window.innerHeight));
    if (Math.round(this.app.screen.width) !== w || Math.round(this.app.screen.height) !== h) {
      this.app.renderer.resize(w, h);
      return true;
    }
    return false;
  }

  /** Force an immediate PixiJS renderer resize after fullscreen/orientation transitions. */
  resizeNow(): void {
    this.syncViewportSize();
  }

  async init(canvas: HTMLCanvasElement): Promise<void> {
    if (this.initialized || this.disposed) return;
    this.boundCanvas = canvas;
    const baseOpts = {
      canvas,
      resizeTo: canvas.parentElement ?? window,
      background: '#111e2a',
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
    };
    try {
      await this.app.init({ ...baseOpts, preference: 'webgl' });
    } catch {
      await this.app.init(baseOpts);
    }
    this.appInitialized = true;
    if (this.disposed) {
      this.destroyApp();
      return;
    }

    this.worldRoot.addChild(
      this.terrainLayer,
      this.blendLayer,
      this.roadLayer,
      this.borderGfx,
      this.overlayGfx,
      this.helpLayer,
      this.worldLayer,
      this.cloudGfx,
      this.fxGfx,
    );
    this.fogOverlay = new IsoFogOverlay();
    this.app.stage.addChild(this.worldRoot);
    this.app.stage.addChild(this.fogOverlay.sprite);

    await this.sprites.load();
    if (this.disposed) return;
    this.initialized = true;
  }

  render(
    dt: number,
    loop: GameLoop,
    wildlife: WildlifeSim,
    camera: IsoCamera,
    overlay: RenderOverlayState,
  ): void {
    if (!this.initialized) return;
    this.syncViewportSize();
    const paused = loop.state.isPaused;
    const speedMult = Math.min(3.0, Math.max(0.5, loop.state.gameSpeed));
    if (!paused) {
      const animDt = dt * speedMult * BASE_ANIM_PACE;
      this.wallElapsed += dt;
      this.elapsed += dt * BASE_ANIM_PACE;
      this.simElapsed += animDt;
      for (const mote of this.footDust) mote.age += animDt;
      this.footDust = this.footDust.filter((m) => m.age < m.maxAge);
    }

    camera.setViewport(this.app.screen.width, this.app.screen.height);
    camera.update(dt, loop.map.width, loop.map.height);

    this.worldRoot.scale.set(camera.zoom);
    this.worldRoot.position.set(
      this.app.screen.width * 0.5 - camera.x * camera.zoom,
      this.app.screen.height * 0.5 - camera.y * camera.zoom,
    );

    const bounds = camera.getVisibleBounds(loop.map.width, loop.map.height);
    loop.viewCuller.setCenter((bounds.minX + bounds.maxX) * 0.5, (bounds.minY + bounds.maxY) * 0.5);

    const waterPos = this.wallElapsed * 3.6;
    const waterFrame = Math.floor(waterPos) % 6;
    const waterNextFrame = (waterFrame + 1) % 6;
    const waterBlend = waterPos - Math.floor(waterPos);
    const windWt = this.wallElapsed;

    this.terrainPool.beginFrame();
    this.blendPool.beginFrame();
    this.roadPool.beginFrame();
    this.helpPool.beginFrame();
    this.worldPool.beginFrame();
    this.doorPool.beginFrame();
    this.borderGfx.clear();
    this.overlayGfx.clear();
    this.cloudGfx.clear();
    this.fxGfx.clear();

    const map = loop.map;
    const hf = getTerrainHeightfield(map);
    const localPlayerId = loop.localPlayerId;
    const fallingTreeTiles = new Set<string>();
    for (const ft of overlay.fallingTrees ?? []) {
      fallingTreeTiles.add(`${Math.round(ft.x)},${Math.round(ft.y)}`);
    }
    const plantedSaplingTiles = new Set<string>();
    for (const sap of overlay.plantedSaplings ?? []) {
      plantedSaplingTiles.add(`${Math.round(sap.x)},${Math.round(sap.y)}`);
    }

    const getTerrain = (x: number, y: number): Terrain | undefined => map.get(x, y)?.terrain;

    const renderBaseTerrainTile = (
      tx: number,
      ty: number,
      terrain: Terrain,
      tileInfo: ReturnType<typeof hf.getTileInfo>,
      tilePos: { x: number; y: number },
      animateCrossfade: boolean,
    ): void => {
      const zBase = tx + ty;
      const wInfo = resolveWaterVertexInfo(getTerrain, tx, ty);

      if (isWater(terrain)) {
        if (isFullInteriorShape(wInfo.water)) {
          const wSp = this.terrainPool.acquire(this.sprites.get(`water_${waterFrame}`));
          wSp.anchor.set(0.5, FLAT_TERRAIN_ANCHOR_Y);
          wSp.position.set(tilePos.x, tilePos.y);
          wSp.zIndex = zBase;
          if (animateCrossfade && waterBlend > 0.03) {
            const wNextSp = this.blendPool.acquire(this.sprites.get(`water_${waterNextFrame}`));
            wNextSp.anchor.set(0.5, FLAT_TERRAIN_ANCHOR_Y);
            wNextSp.position.set(tilePos.x, tilePos.y);
            wNextSp.alpha = waterBlend;
            wNextSp.zIndex = -1000 + zBase;
          }
        } else if (needsRoundedWaterOverlay(wInfo.water)) {
          const uKey = resolveTerrainSpriteKey(
            wInfo.underlayTerrain,
            tx,
            ty,
            waterFrame,
            FLAT_ZERO_SLOPE_INFO,
          );
          const uSp = this.terrainPool.acquire(this.sprites.get(uKey));
          uSp.anchor.set(0.5, FLAT_TERRAIN_ANCHOR_Y);
          uSp.position.set(tilePos.x, tilePos.y);
          uSp.zIndex = zBase;
          if (isMeadow(wInfo.underlayTerrain)) {
            uSp.tint = macroMeadowTint(tx, ty);
          }

          const wsSp = this.blendPool.acquire(
            this.roundedTiles.getWaterTile(this.sprites, wInfo.water, waterFrame),
          );
          wsSp.anchor.set(0.5, FLAT_TERRAIN_ANCHOR_Y);
          wsSp.position.set(tilePos.x, tilePos.y);
          wsSp.zIndex = -1200 + zBase;
          if (animateCrossfade && waterBlend > 0.03) {
            const wsNextSp = this.blendPool.acquire(
              this.roundedTiles.getWaterTile(this.sprites, wInfo.water, waterNextFrame),
            );
            wsNextSp.anchor.set(0.5, FLAT_TERRAIN_ANCHOR_Y);
            wsNextSp.position.set(tilePos.x, tilePos.y);
            wsNextSp.alpha = waterBlend;
            wsNextSp.zIndex = -1100 + zBase;
          }
        } else {
          const wSp = this.terrainPool.acquire(this.sprites.get(`water_${waterFrame}`));
          wSp.anchor.set(0.5, FLAT_TERRAIN_ANCHOR_Y);
          wSp.position.set(tilePos.x, tilePos.y);
          wSp.zIndex = zBase;
        }

        if (isFullInteriorShape(wInfo.deep) || needsRoundedDeepOverlay(wInfo.deep)) {
          const dsSp = this.blendPool.acquire(
            this.roundedTiles.getDeepWaterTile(this.sprites, wInfo.deep, waterFrame),
          );
          dsSp.anchor.set(0.5, FLAT_TERRAIN_ANCHOR_Y);
          dsSp.position.set(tilePos.x, tilePos.y);
          dsSp.zIndex = -400 + zBase;
        }
        return;
      }

      const ownPrefix =
        !tileInfo.isSloped && tileInfo.baseElev === 0 ? biomePrefixForTerrain(terrain) : null;
      if (ownPrefix) {
        const bSpec = resolveFlatBiomeVertexInfo(getTerrain, tx, ty, ownPrefix);
        if (isFullInteriorShape(bSpec)) {
          const tKey = resolveTerrainSpriteKey(terrain, tx, ty, waterFrame, tileInfo);
          const tSp = this.terrainPool.acquire(this.sprites.get(tKey));
          tSp.anchor.set(0.5, FLAT_TERRAIN_ANCHOR_Y);
          tSp.position.set(tilePos.x, tilePos.y);
          tSp.zIndex = zBase;
        } else {
          const gKey = resolveTerrainSpriteKey(Terrain.Grass, tx, ty, waterFrame, FLAT_ZERO_SLOPE_INFO);
          const gSp = this.terrainPool.acquire(this.sprites.get(gKey));
          gSp.anchor.set(0.5, FLAT_TERRAIN_ANCHOR_Y);
          gSp.position.set(tilePos.x, tilePos.y);
          gSp.zIndex = zBase;
          gSp.tint = macroMeadowTint(tx, ty);
          const bsSp = this.blendPool.acquire(
            this.roundedTiles.getBiomeTile(this.sprites, ownPrefix, bSpec),
          );
          bsSp.anchor.set(0.5, FLAT_TERRAIN_ANCHOR_Y);
          bsSp.position.set(tilePos.x, tilePos.y);
          bsSp.zIndex = -2000 + zBase;
        }
      } else {
        const tKey = resolveTerrainSpriteKey(terrain, tx, ty, waterFrame, tileInfo);
        const tSp = this.terrainPool.acquire(this.sprites.get(tKey));
        tSp.anchor.set(0.5, tileInfo.isSloped ? SLOPE_TERRAIN_ANCHOR_Y : FLAT_TERRAIN_ANCHOR_Y);
        tSp.position.set(tilePos.x, tilePos.y);
        tSp.zIndex = zBase;
        if (isMeadow(terrain) && !tileInfo.isSloped) {
          tSp.tint = macroMeadowTint(tx, ty);
          if (tileInfo.baseElev === 0) {
            let adjBiomes: Set<RoundedBiomePrefix> | null = null;
            for (let oy = -1; oy <= 1; oy++) {
              for (let ox = -1; ox <= 1; ox++) {
                if (ox === 0 && oy === 0) continue;
                const nt = getTerrain(tx + ox, ty + oy);
                if (!nt) continue;
                const p = biomePrefixForTerrain(nt);
                if (!p) continue;
                if (adjBiomes === null) adjBiomes = new Set();
                adjBiomes.add(p);
              }
            }
            if (adjBiomes) {
              for (const prefix of adjBiomes) {
                const bSpec = resolveFlatBiomeVertexInfo(getTerrain, tx, ty, prefix);
                if (!needsRoundedBiomeOverlay(bSpec)) continue;
                const bsSp = this.blendPool.acquire(
                  this.roundedTiles.getBiomeTile(this.sprites, prefix, bSpec),
                );
                bsSp.anchor.set(0.5, FLAT_TERRAIN_ANCHOR_Y);
                bsSp.position.set(tilePos.x, tilePos.y);
                bsSp.zIndex = -2000 + zBase;
              }
            }
          }
        }
      }

      if (!tileInfo.isSloped && tileInfo.baseElev === 0 && needsRoundedWaterOverlay(wInfo.water)) {
        const shoreSp = this.blendPool.acquire(
          this.roundedTiles.getWaterTile(this.sprites, wInfo.water, waterFrame),
        );
        shoreSp.anchor.set(0.5, FLAT_TERRAIN_ANCHOR_Y);
        shoreSp.position.set(tilePos.x, tilePos.y);
        shoreSp.zIndex = -1200 + zBase;
        if (animateCrossfade && waterBlend > 0.03) {
          const shoreNextSp = this.blendPool.acquire(
            this.roundedTiles.getWaterTile(this.sprites, wInfo.water, waterNextFrame),
          );
          shoreNextSp.anchor.set(0.5, FLAT_TERRAIN_ANCHOR_Y);
          shoreNextSp.position.set(tilePos.x, tilePos.y);
          shoreNextSp.alpha = waterBlend;
          shoreNextSp.zIndex = -1100 + zBase;
        }
      }
    };

    // ── 1. Seamless Terrain, Rounded Sub-Tile Shores, Roads & Swaying Nature ──
    for (let ty = bounds.minY; ty <= bounds.maxY; ty++) {
      for (let tx = bounds.minX; tx <= bounds.maxX; tx++) {
        const tile = map.get(tx, ty);
        if (!tile) continue;

        const explored = loop.state.showFullMap || map.isExplored(tx, ty);
        const curIsWater = isWater(tile.terrain);
        const tileInfo = curIsWater ? FLAT_ZERO_SLOPE_INFO : hf.getTileInfo(tx, ty);
        const tilePos = tileToIso(tx, ty, tileInfo.baseElev);
        const pos = tileToIso(tx, ty, tileInfo.centerElev);

        if (!explored) {
          const band = this.unexploredBand(map, tx, ty);
          if (band === 0) continue;
          renderBaseTerrainTile(tx, ty, tile.terrain, tileInfo, tilePos, false);
          continue;
        }

        renderBaseTerrainTile(tx, ty, tile.terrain, tileInfo, tilePos, true);

        // Cardinal land/mountain checks (shore reed placement & flat scree edge blends)
        const nT = map.get(tx, ty - 1)?.terrain;
        const eT = map.get(tx + 1, ty)?.terrain;
        const sT = map.get(tx, ty + 1)?.terrain;
        const wT = map.get(tx - 1, ty)?.terrain;
        const neighbors: Array<['n' | 'e' | 's' | 'w', Terrain | undefined, number, number]> = [
          ['n', nT, tx, ty - 1],
          ['e', eT, tx + 1, ty],
          ['s', sT, tx, ty + 1],
          ['w', wT, tx - 1, ty],
        ];

        let touchesWater = false;

        if (!curIsWater) {
          for (const [side, nt, nx, ny] of neighbors) {
            if (!nt) continue;
            if (isWater(nt)) {
              touchesWater = true;
            } else if (
              isMeadow(tile.terrain) &&
              nt === Terrain.Mountain &&
              !tileInfo.isSloped &&
              tileInfo.baseElev === 0
            ) {
              const nInfo = hf.getTileInfo(nx, ny);
              if (!nInfo.isSloped && nInfo.baseElev === 0) {
                const mSp = this.blendPool.acquire(this.sprites.get(`scree_edge_${side}`));
                mSp.anchor.set(0.5, TERRAIN_ANCHOR_Y);
                mSp.position.set(pos.x, pos.y);
                mSp.alpha = 0.65;
                mSp.zIndex = 10;
              }
            }
          }
        }

        // Organic footpaths are rendered via cached continuous splines in syncOrganicFootpaths()
        const roadWear = loop.roadNetwork.getWear(tx, ty);
        const isMainRoad = roadWear >= PACKED_ROAD_WEAR_THRESHOLD;

        // Animated Nature, Living Trees (Sapling -> Mature / Stump), Shrinking Stone Boulders & Continuous 60 FPS Wind
        const blocked = map.isBlockedByBuilding(tx, ty) || isMainRoad;
        if (!blocked && !curIsWater) {
          const hash = Math.abs((tx * 73 + ty * 31) ^ (tx * 17)) & 31;
          const tileKey = `${tx},${ty}`;
          const tree = map.worldResources.getTreeAt(map, tx, ty);
          const stone = map.worldResources.getStoneAt(map, tx, ty);

          if (tree) {
            if (tree.stage === 'stump') {
              const stSp = this.worldPool.acquire(this.sprites.get('stump'));
              stSp.anchor.set(0.5, 0.74);
              stSp.position.set(pos.x + tree.jitterX, pos.y + tree.jitterY);
              stSp.scale.set(getTreeVisualScale(tree));
              stSp.zIndex = isoDepth(tx, ty, 3);
            } else if (tree.stage === 'sapling') {
              if (!plantedSaplingTiles.has(tileKey)) {
                const sapScale = getTreeVisualScale(tree);
                const w = computeFoliageWindTransform(windWt, tx, ty, 'sapling');
                const sapSp = this.worldPool.acquire(this.sprites.get('sapling'));
                sapSp.anchor.set(0.5, 0.8);
                sapSp.position.set(pos.x + tree.jitterX, pos.y + tree.jitterY);
                sapSp.skew.set(w.skewX, 0);
                sapSp.scale.set(sapScale, sapScale * w.scaleYMul);
                sapSp.zIndex = isoDepth(tx, ty, 5);
              }
            } else if (tree.stage !== 'mature' || !fallingTreeTiles.has(tileKey)) {
              const treeScale = getTreeVisualScale(tree);
              const windKind: FoliageWindKind =
                tree.kind === 'birch' || tree.kind === 'palm' || tree.kind === 'pine' ? tree.kind : 'oak';
              const w = computeFoliageWindTransform(windWt, tx, ty, windKind);
              const treeSp = this.worldPool.acquire(this.sprites.get(`${tree.kind}_3`));
              treeSp.anchor.set(0.5, 0.87);
              treeSp.position.set(pos.x + tree.jitterX, pos.y + tree.jitterY);
              treeSp.skew.set(w.skewX, 0);
              treeSp.scale.set(treeScale, treeScale * w.scaleYMul);
              treeSp.zIndex = isoDepth(tx, ty, 6);
            }
          }

          if (stone) {
            const vis = getStoneDepositVisual(stone);
            if (vis) {
              const rockSp = this.worldPool.acquire(this.sprites.get(vis.spriteKey));
              rockSp.anchor.set(0.5, vis.anchorY);
              rockSp.position.set(pos.x, pos.y);
              rockSp.scale.set(vis.scaleX, vis.scaleY);
              rockSp.zIndex = isoDepth(tx, ty, 4);
            }
          }

          if (!tree && !stone && isMeadow(tile.terrain) && roadWear < FOOTPATH_VISIBLE_WEAR) {
            const flip = ((tx * 3 + ty * 7) & 1) === 1 ? -1 : 1;
            if (touchesWater && hash < 14) {
              // Smoothly swaying cattail reeds along lakeshores & streams
              const w = computeFoliageWindTransform(windWt, tx, ty, 'reeds');
              const rdSp = this.worldPool.acquire(this.sprites.get('shore_reeds_0'));
              rdSp.anchor.set(0.5, 0.74);
              rdSp.position.set(pos.x, pos.y);
              rdSp.skew.set(w.skewX, 0);
              rdSp.scale.set(flip, w.scaleYMul);
              rdSp.zIndex = isoDepth(tx, ty, 4);
            } else if (tile.terrain === Terrain.Forest && (hash === 19 || hash === 20)) {
              const w = computeFoliageWindTransform(windWt, tx, ty, 'fern');
              const pSp = this.worldPool.acquire(this.sprites.get('tuft_fern_0'));
              pSp.anchor.set(0.5, 0.72);
              pSp.position.set(pos.x, pos.y);
              pSp.skew.set(w.skewX, 0);
              pSp.scale.set(flip, w.scaleYMul);
              pSp.zIndex = isoDepth(tx, ty, 3);
            } else if (tile.terrain === Terrain.Forest && hash === 22) {
              const pSp = this.worldPool.acquire(this.sprites.get('fallen_log'));
              pSp.anchor.set(0.5, 0.72);
              pSp.position.set(pos.x, pos.y);
              if (flip < 0) pSp.scale.x = -1;
              pSp.zIndex = isoDepth(tx, ty, 3);
            } else if (hash === 2 || hash === 15) {
              const w = computeFoliageWindTransform(windWt, tx, ty, 'flowers');
              const flSp = this.worldPool.acquire(this.sprites.get('tuft_flowers_0'));
              flSp.anchor.set(0.5, 0.72);
              flSp.position.set(pos.x, pos.y);
              flSp.skew.set(w.skewX, 0);
              flSp.scale.set(flip, w.scaleYMul);
              flSp.zIndex = isoDepth(tx, ty, 2);
            } else if (hash === 7) {
              const w = computeFoliageWindTransform(windWt, tx, ty, 'bush');
              const bSp = this.worldPool.acquire(this.sprites.get('meadow_bush'));
              bSp.anchor.set(0.5, 0.74);
              bSp.position.set(pos.x, pos.y);
              bSp.skew.set(w.skewX, 0);
              bSp.scale.set(flip, w.scaleYMul);
              bSp.zIndex = isoDepth(tx, ty, 4);
            } else if (hash === 23) {
              const stSp = this.worldPool.acquire(this.sprites.get('mossy_stones'));
              stSp.anchor.set(0.5, 0.74);
              stSp.position.set(pos.x, pos.y);
              if (flip < 0) stSp.scale.x = -1;
              stSp.zIndex = isoDepth(tx, ty, 3);
            }
          }
        }
      }
    }

    // ── 1b. Rounded Territory Ground Ribbon & Evenly Spaced Grenzsteine ──
    this.renderRoundedTerritoryBorders(map, hf, bounds, loop.state.showFullMap);

    // ── 2. Geologist Ore Signposts & Surveyed Mountain Pegs ─────────
    const veinTileKeys = new Set<string>();
    for (const vein of loop.geologist.getDiscoveredVeins()) {
      veinTileKeys.add(`${vein.x},${vein.y}`);
      if (vein.x < bounds.minX || vein.x > bounds.maxX || vein.y < bounds.minY || vein.y > bounds.maxY) continue;
      const elev = hf.getTileElevation(vein.x, vein.y);
      const pos = tileToIso(vein.x, vein.y, elev);
      const signKey =
        vein.remaining <= 0
          ? 'sign_empty'
          : vein.resource === ResourceType.Gold
            ? 'sign_gold'
            : vein.resource === ResourceType.IronOre
              ? 'sign_iron'
              : 'sign_coal';
      const sp = this.worldPool.acquire(this.sprites.get(signKey));
      sp.anchor.set(0.5, 0.84);
      sp.position.set(pos.x, pos.y);
      sp.zIndex = isoDepth(vein.x, vein.y, 12);
      if (
        overlay.selectedVein &&
        overlay.selectedVein.x === vein.x &&
        overlay.selectedVein.y === vein.y
      ) {
        this.drawIsoDiamond(this.overlayGfx, pos.x, pos.y, 0xffe066, 0.28, 0xffe066, 2.5);
      }
    }
    for (const tile of loop.geologist.getSurveyedTiles()) {
      if (veinTileKeys.has(`${tile.x},${tile.y}`)) continue;
      if (tile.x < bounds.minX || tile.x > bounds.maxX || tile.y < bounds.minY || tile.y > bounds.maxY) continue;
      if (map.isBlockedByBuilding(tile.x, tile.y)) continue;
      const mt = map.get(tile.x, tile.y);
      if (!mt || (mt.terrain !== Terrain.Mountain && mt.terrain !== Terrain.Snow)) continue;
      const pos = tileToIso(tile.x, tile.y, hf.getTileElevation(tile.x, tile.y));
      const sp = this.worldPool.acquire(this.sprites.get('sign_empty'));
      sp.anchor.set(0.5, 0.84);
      sp.scale.set(0.66, 0.66);
      sp.alpha = 0.78;
      sp.position.set(pos.x, pos.y);
      sp.zIndex = isoDepth(tile.x, tile.y, 11);
    }

    // 2b. Selected Mountain (golden survey diamond + radius) & Border Stone (Guard-Tower scouting preview)
    if (overlay.selectedMountain) {
      const m = overlay.selectedMountain;
      const mPos = tileToIso(m.x, m.y, hf.getTileElevation(m.x, m.y));
      this.drawIsoDiamond(this.overlayGfx, mPos.x, mPos.y, 0xf4c44e, 0.30, 0xffe066, 2.4);
      this.overlayGfx
        .ellipse(
          mPos.x,
          mPos.y,
          GEOLOGIST_MISSION_RADIUS * ISO_CIRCLE_RX_PER_TILE,
          GEOLOGIST_MISSION_RADIUS * ISO_CIRCLE_RY_PER_TILE,
        )
        .stroke({ color: 0xf4c44e, width: 1.6, alpha: 0.38 });
    }
    if (overlay.selectedBorderStone) {
      const bs = overlay.selectedBorderStone;
      const pCol = getPlayerColor(localPlayerId).num;
      const sPos = tileToIso(bs.wx, bs.wy, hf.getElevationAt(bs.wx, bs.wy));
      const rx = SCOUT_EXPLORE_RADIUS * ISO_CIRCLE_RX_PER_TILE;
      const ry = SCOUT_EXPLORE_RADIUS * ISO_CIRCLE_RY_PER_TILE;
      this.overlayGfx.ellipse(sPos.x, sPos.y, rx, ry).fill({ color: pCol, alpha: 0.06 });
      this.overlayGfx.ellipse(sPos.x, sPos.y, rx, ry).stroke({ color: pCol, width: 2.2, alpha: 0.68 });
      this.overlayGfx.ellipse(sPos.x, sPos.y - 3, 12, 7).stroke({ color: pCol, width: 2.4, alpha: 0.95 });
    }

    // Collect active building sites currently being leveled or hammered by assigned diggers/builders
    const activeBuildingSites = new Set<number>();
    for (const u of loop.unitManager.getAliveUnits()) {
      if (u.state !== UnitState.Working) continue;
      if (u.assignedBuilding !== null) {
        activeBuildingSites.add(u.assignedBuilding);
      }
      if (u.constructionTargetSite !== null) {
        activeBuildingSites.add(u.constructionTargetSite);
      }
    }

    // ── 3. Animated Painterly Buildings + Wuselfaktor Mechanisms & FX ─
    const seenBuildings = new Set<number>();
    for (const b of loop.economy.buildings) {
      if (b.hp <= 0) continue;
      if (b.x < bounds.minX - 2 || b.x > bounds.maxX + 2 || b.y < bounds.minY - 2 || b.y > bounds.maxY + 2) continue;
      const tile = map.get(b.x, b.y);
      const explored = loop.state.showFullMap || map.isExplored(b.x, b.y);
      const visible = loop.state.showFullMap || (tile?.visibility ?? 0) > 0;
      if (!explored || (!visible && !loop.diplomacy.areAllies(localPlayerId, b.ownerId))) continue;

      seenBuildings.add(b.index);
      const elev = hf.getTileElevation(b.x, b.y);
      const pos = tileToIso(b.x, b.y, elev);
      const seatNation = spriteNationKey(loop.seatNations[b.ownerId] ?? 'romans');

      const isSelected = overlay.selectedBuildingIndex === b.index;
      if (isSelected) {
        const isHostileSel = b.ownerId !== localPlayerId && loop.diplomacy.isHostile(localPlayerId, b.ownerId);
        const selCol = isHostileSel ? 0xff5a5a : 0xffe066;
        this.drawIsoDiamond(this.overlayGfx, pos.x, pos.y, selCol, 0.25, selCol, 2.5);
        const workR = getBuildingInfluenceRadius(b.kind);
        if (workR > 0) {
          const isOutdoor = hasOutdoorWorkArea(b.kind);
          const wx = isOutdoor ? (b.workCenterX ?? b.x) : b.x;
          const wy = isOutdoor ? (b.workCenterY ?? b.y) : b.y;
          const wPos = tileToIso(wx, wy, hf.getTileElevation(wx, wy));
          this.overlayGfx.ellipse(wPos.x, wPos.y, workR * ISO_HALF_W, workR * ISO_HALF_H);
          this.overlayGfx.stroke({ color: 0xf4c44e, width: 2, alpha: isOutdoor ? 0.78 : 0.45 });
          if (isOutdoor) {
            const fSp = this.helpPool.acquire(this.sprites.get('help_flag'));
            fSp.anchor.set(0.5, 0.5);
            fSp.position.set(wPos.x, wPos.y - 12);
            fSp.scale.set(0.75);
          }
        }
      }

      const animState = computeBuildingAnimationState(b, activeBuildingSites.has(b.index));

      if (!animState.isConstructing) {
        const bTex = this.sprites.buildingTexture(b.kind, seatNation, b.constructionProgress);
        const bSp = this.worldPool.acquire(bTex);
        bSp.anchor.set(0.5, 0.78);
        bSp.position.set(pos.x, pos.y);
        bSp.zIndex = isoDepth(b.x, b.y, 21);

        const prevDoor = this.doorVisualOpen.get(b.index) ?? animState.doorOpenProgress;
        const doorBlend = Math.min(1, Math.max(0.18, dt * 12));
        const rawDoorP = prevDoor + (animState.doorOpenProgress - prevDoor) * doorBlend;
        const doorP = rawDoorP < 0.005 && animState.doorOpenProgress === 0 ? 0 : rawDoorP;
        this.doorVisualOpen.set(b.index, doorP);

        let bTrack = this.buildingIdleTracks.get(b.index);
        if (!bTrack) {
          bTrack = createBuildingIdleTrack(b.index, this.idleSessionSalt ^ (b.index * 104729));
          this.buildingIdleTracks.set(b.index, bTrack);
        }
        const idlePose = stepBuildingIdleTrack(
          bTrack,
          this.simElapsed,
          animState.mechanismKind,
          b.kind,
          animState.isProducing,
        );
        this.renderBuildingProductionFx(b, pos, loop, animState, isSelected, doorP, seatNation);
        if (
          !animState.isProducing ||
          (animState.mechanismKind === 'residence' &&
            (idlePose.variant === 'roof_bird' || idlePose.variant === 'courtyard_flutter'))
        ) {
          this.renderBuildingIdleFx(b, pos, loop, animState, idlePose);
        }

        // Smooth continuously fluttering player-colored faction banner
        if (shouldDisplayGarrisonBanner(b)) {
          const wt = this.wallElapsed;
          const bnSp = this.worldPool.acquire(this.sprites.get('anim_banner_0'));
          bnSp.anchor.set(0.25, 0.9);
          const heightOff =
            b.kind === BuildingType.Castle || b.kind === BuildingType.Fortress ? 68 : 54;
          bnSp.position.set(pos.x + 6, pos.y - heightOff);
          bnSp.skew.set(0, Math.sin(wt * 5.2 + b.index) * 0.07);
          bnSp.scale.set(0.95 + Math.cos(wt * 6.8 + b.index) * 0.07, 1);
          bnSp.tint = getPlayerColor(b.ownerId).num;
          bnSp.zIndex = isoDepth(b.x, b.y, 26);
        }

        // Compact tower garrison pips (steel sword pips + amber bow pips)
        if (
          b.kind === BuildingType.GuardTower ||
          b.kind === BuildingType.Fortress ||
          b.kind === BuildingType.DarkFortress
        ) {
          const g = getBuildingGarrisonBreakdown(b, loop.unitManager);
          const pipCount = g.limits.maxSwordsmen + g.limits.maxBowmen;
          const pipGap = 4.5;
          const totalW = pipCount * pipGap + 6;
          const px0 = pos.x - totalW * 0.5;
          const py = pos.y - (b.kind === BuildingType.GuardTower ? 64 : 78);
          this.fxGfx.roundRect(px0, py - 2.5, totalW, 6.5, 3).fill({ color: 0x0f1419, alpha: 0.78 });
          let cx = px0 + 4;
          for (let i = 0; i < g.limits.maxSwordsmen; i++) {
            const filled = i < g.swordsmen.length;
            const wanted = i < g.desiredSwordsmen;
            this.fxGfx.circle(cx, py + 0.8, 1.65).fill({
              color: filled ? 0xcfdbe6 : wanted ? 0x617a94 : 0x313c47,
              alpha: filled ? 0.98 : 0.7,
            });
            cx += pipGap;
          }
          cx += 2;
          for (let i = 0; i < g.limits.maxBowmen; i++) {
            const filled = i < g.bowmen.length;
            const wanted = i < g.desiredBowmen;
            this.fxGfx.circle(cx, py + 0.8, 1.65).fill({
              color: filled ? 0xf5b942 : wanted ? 0x8d6c2c : 0x3b3529,
              alpha: filled ? 0.98 : 0.7,
            });
            cx += pipGap;
          }
        }

        // Dense 4-stage swaying golden wheat plots synced smoothly around Farms
        if (b.kind === BuildingType.Farm) {
          const stage = animState.isProducing
            ? Math.min(3, Math.floor(animState.productionProgress * 4))
            : Math.min(3, Math.floor((this.simElapsed * 0.16 + b.index) % 4));
          const plotOffsets = [[-2, 0], [-2, 1], [-1, 2], [2, 1]];
          for (const [dx, dy] of plotOffsets) {
            const fx = b.x + dx;
            const fy = b.y + dy;
            const ft = map.get(fx, fy);
            if (!ft || ft.terrain !== Terrain.Grass || map.isBlockedByBuilding(fx, fy)) continue;
            const fPos = tileToIso(fx, fy, hf.getTileElevation(fx, fy));
            const wSp = this.roadPool.acquire(this.sprites.get(`wheat_${stage}`));
            wSp.anchor.set(0.5, TERRAIN_ANCHOR_Y);
            wSp.position.set(fPos.x, fPos.y);
          }
          if (animState.isProducing) {
            this.drawWorkshopFleck(pos.x + 12, pos.y + 4, 0xf6d868, b.index + 3);
          }
        }
      } else {
        this.renderBuildingUnderConstruction(b, pos, loop, seatNation, animState, true);
      }

      if (b.hp < b.maxHp) {
        const bw = 40;
        const bx = pos.x - bw / 2;
        const by = pos.y - 70;
        const ratio = Math.max(0, b.hp / b.maxHp);
        const col = ratio > 0.5 ? 0x52d17c : ratio > 0.25 ? 0xf2b84b : 0xe5534b;
        this.fxGfx.roundRect(bx, by, bw, 5, 2).fill({ color: 0x151a20, alpha: 0.85 });
        this.fxGfx.roundRect(bx + 1, by + 1, Math.max(2, (bw - 2) * ratio), 3, 1.5).fill({ color: col });
      }
    }
    if (this.buildingIdleTracks.size > loop.economy.buildings.length + 16) {
      for (const idx of this.buildingIdleTracks.keys()) {
        if (!seenBuildings.has(idx)) {
          this.buildingIdleTracks.delete(idx);
          this.doorVisualOpen.delete(idx);
        }
      }
    }

    // ── 4. Animated Decorations (Zierobjekte) ────────────────────────
    const decorWt = this.wallElapsed;
    for (const dec of loop.decorations.getDecorations()) {
      if (dec.x < bounds.minX || dec.x > bounds.maxX || dec.y < bounds.minY || dec.y > bounds.maxY) continue;
      if (!loop.state.showFullMap && !map.isExplored(dec.x, dec.y)) continue;
      const elev = hf.getTileElevation(dec.x, dec.y);
      const pos = tileToIso(dec.x, dec.y, elev);
      const nat = spriteNationKey(dec.nation);
      let texKey = `${nat}_decor_${dec.tier}`;
      let windKind: FoliageWindKind | null = null;
      if (dec.id % 3 === 1 && dec.tier === 'small') {
        texKey = 'decor_flowers_0';
        windKind = 'flowers';
      } else if (dec.id % 3 === 2 && dec.tier === 'small') {
        texKey = 'decor_lantern_0';
        this.drawFlickerGlow(dec.x, dec.y, pos.x, pos.y - 20, 0.52, 0.36, dec.id * 1.9, 0xffd27a, 16.5);
      } else if (dec.id % 2 === 0 && dec.tier === 'medium') {
        texKey = 'decor_fountain_0';
        for (let r = 0; r < 2; r++) {
          const rp = (decorWt * 1.35 + r * 0.5 + dec.id * 0.17) % 1;
          this.fxGfx
            .ellipse(pos.x, pos.y - 8, 4 + rp * 9, 2 + rp * 4.5)
            .stroke({ color: 0xd4f6ff, width: 1.1, alpha: 0.65 * (1 - rp) });
        }
        for (let d = 0; d < 4; d++) {
          const dp = (decorWt * 2.2 + d * 0.25 + dec.id * 0.31) % 1;
          const side = d % 2 === 0 ? -1 : 1;
          const dx = side * dp * 7.5;
          const dy = -16 - Math.sin(dp * Math.PI) * 8 + dp * 8;
          this.fxGfx.circle(pos.x + dx, pos.y + dy, 1.35 - dp * 0.4).fill({
            color: 0xc2f2ff,
            alpha: (1 - dp) * 0.85,
          });
        }
      }
      const dSp = this.worldPool.acquire(this.sprites.get(texKey));
      dSp.anchor.set(0.5, 0.8);
      dSp.position.set(pos.x, pos.y);
      if (windKind) {
        const w = computeFoliageWindTransform(decorWt, dec.x, dec.y, windKind);
        dSp.skew.set(w.skewX, 0);
        dSp.scale.set(1, w.scaleYMul);
      }
      dSp.zIndex = isoDepth(dec.x, dec.y, 16);
    }

    // ── 4b. Settlers II-Style Ancient Portal Gate Landmark ───────────
    if (loop.portalGate) {
      const g = loop.portalGate;
      if (
        g.x >= bounds.minX - 2 &&
        g.x <= bounds.maxX + 2 &&
        g.y >= bounds.minY - 2 &&
        g.y <= bounds.maxY + 2 &&
        (loop.state.showFullMap || map.isExplored(g.x, g.y))
      ) {
        const gt = map.get(g.x, g.y);
        const visible = loop.state.showFullMap || (gt?.visibility ?? 0) > 0;
        const pos = tileToIso(g.x, g.y, hf.getTileElevation(g.x, g.y));
        this.renderPortalGate(g, pos, localPlayerId, visible);
      }
    }

    // ── 5. Stacked Ground Resource Crates ────────────────────────────
    const pileCounts = new Map<string, number>();
    for (const item of loop.economy.logistics.getItems()) {
      if (item.x < bounds.minX || item.x > bounds.maxX || item.y < bounds.minY || item.y > bounds.maxY) continue;
      if (!loop.state.showFullMap && !map.isExplored(Math.round(item.x), Math.round(item.y))) continue;
      const key = `${Math.round(item.x)},${Math.round(item.y)}`;
      const stackIdx = pileCounts.get(key) ?? 0;
      pileCounts.set(key, stackIdx + 1);
      if (stackIdx >= 6) continue;

      const elev = hf.getElevationAt(item.x, item.y);
      const pos = tileToIso(item.x, item.y, elev);
      const slot = getGroundWareSlotOffset(stackIdx);
      const sp = this.worldPool.acquire(this.sprites.get(this.sprites.wareKey(item.type)));
      sp.anchor.set(0.5, 0.7);
      sp.position.set(pos.x + slot.ox, pos.y + slot.oy);
      sp.scale.set(GROUND_WARE_SCALE);
      sp.zIndex = isoDepth(item.x, item.y, 14 + stackIdx * 0.1);
    }

    // ── 6. Animated Wildlife (Deer, Sheep, Birds, Butterflies) ───────
    const wildWt = this.wallElapsed;
    for (let i = 0; i < wildlife.grazers.length; i++) {
      const g = wildlife.grazers[i];
      const tx = Math.round(g.x);
      const ty = Math.round(g.z);
      if (tx < bounds.minX || tx > bounds.maxX || ty < bounds.minY || ty > bounds.maxY) continue;
      if (!loop.state.showFullMap && (map.get(tx, ty)?.visibility ?? 0) <= 0) continue;
      const elev = hf.getElevationAt(g.x, g.z);
      const pos = tileToIso(g.x, g.z, elev);
      const gaitPhase = wildWt * 5.5 + i * 1.3;
      const bobY = -Math.abs(Math.sin(gaitPhase)) * 1.6;
      const pitchSkew = Math.sin(gaitPhase) * 0.04;
      const flip = Math.cos(g.yaw) < 0 ? -1 : 1;
      const z = isoDepth(g.x, g.z, 15);
      const blend = 0.5 + 0.5 * Math.sin(gaitPhase * 0.85);
      const sp0 = this.worldPool.acquire(this.sprites.get(`${g.species}_0`));
      sp0.anchor.set(0.5, 0.78);
      sp0.position.set(pos.x, pos.y + bobY);
      sp0.scale.set(flip * WILDLIFE_GRAZER_SCALE, WILDLIFE_GRAZER_SCALE);
      sp0.skew.set(pitchSkew, 0);
      sp0.zIndex = z;
      if (blend > 0.08) {
        const sp1 = this.worldPool.acquire(this.sprites.get(`${g.species}_1`));
        sp1.anchor.set(0.5, 0.78);
        sp1.position.set(pos.x, pos.y + bobY);
        sp1.scale.set(flip * WILDLIFE_GRAZER_SCALE, WILDLIFE_GRAZER_SCALE);
        sp1.skew.set(pitchSkew, 0);
        sp1.alpha = blend * 0.75;
        sp1.zIndex = z + 0.01;
      }
    }

    for (let i = 0; i < wildlife.butterflies.length; i++) {
      const bf = wildlife.butterflies[i];
      const tx = Math.round(bf.x);
      const ty = Math.round(bf.z);
      if (tx < bounds.minX || tx > bounds.maxX || ty < bounds.minY || ty > bounds.maxY) continue;
      if (!loop.state.showFullMap && (map.get(tx, ty)?.visibility ?? 0) <= 0) continue;
      const elev = hf.getElevationAt(bf.x, bf.z);
      const pos = tileToIso(bf.x, bf.z, elev);
      const flutter = Math.sin(wildWt * 22 + i * 2.1);
      const sp = this.worldPool.acquire(this.sprites.get(flutter >= 0 ? 'butterfly_0' : 'butterfly_1'));
      sp.anchor.set(0.5, 0.7);
      sp.position.set(pos.x, pos.y - 12 - Math.sin(wildWt * 5.2 + i) * 3.5);
      sp.scale.set(WILDLIFE_BUTTERFLY_SCALE * (0.65 + 0.35 * Math.abs(flutter)), WILDLIFE_BUTTERFLY_SCALE);
      sp.skew.set(flutter * 0.08, 0);
      sp.zIndex = isoDepth(bf.x, bf.z, 30);
    }

    for (let i = 0; i < wildlife.birds.length; i++) {
      const bd = wildlife.birds[i];
      const tx = Math.round(bd.x);
      const ty = Math.round(bd.z);
      if (tx < bounds.minX || tx > bounds.maxX || ty < bounds.minY || ty > bounds.maxY) continue;
      if (!loop.state.showFullMap && !map.isExplored(tx, ty)) continue;
      const elev = hf.getElevationAt(bd.x, bd.z);
      const pos = tileToIso(bd.x, bd.z, elev);
      const flap = Math.sin(wildWt * 14 + i * 1.7);
      const flip = Math.cos(bd.yaw) < 0 ? -1 : 1;
      const sp = this.worldPool.acquire(this.sprites.get(flap >= 0 ? 'bird_0' : 'bird_1'));
      sp.anchor.set(0.5, 0.5);
      sp.position.set(pos.x, pos.y - 44 + Math.sin(wildWt * 3.8 + i) * 2.5);
      sp.scale.set(flip * WILDLIFE_BIRD_SCALE, WILDLIFE_BIRD_SCALE * (0.82 + 0.18 * Math.abs(flap)));
      sp.skew.set(0, Math.sin(bd.yaw) * 0.06);
      sp.zIndex = isoDepth(bd.x, bd.z, 65);
    }

    // ── 7. Expressive 4-Direction Settlers, Soldiers & Carried Wares ─
    const tickAlpha = loop.getTickAlpha();
    const simTick = loop.state.ticks;
    const seenUnits = new Set<number>();
    for (const u of loop.unitManager.units) {
      const isDying = !u.isAlive() && u.dyingTimer !== null && u.dyingTimer > 0;
      if (!u.isAlive() && !isDying) continue;
      if (u.isGarrisoned() || u.isInsideBuilding) continue;
      if (u.x < bounds.minX - 1 || u.x > bounds.maxX + 1 || u.y < bounds.minY - 1 || u.y > bounds.maxY + 1) continue;
      const ut = map.get(Math.round(u.x), Math.round(u.y));
      const visible = loop.state.showFullMap || (ut?.visibility ?? 0) > 0;
      if (!visible && !loop.diplomacy.areAllies(localPlayerId, u.ownerId)) continue;

      seenUnits.add(u.id);
      let track = this.unitMotionTracks.get(u.id);
      if (!track) {
        track = createUnitMotionTrack(u.x, u.y, simTick, this.idleSessionSalt ^ (u.id * 7919));
        this.unitMotionTracks.set(u.id, track);
      }

      // Resolve work, pickup/put-down, or combat target coordinates for purposeful smooth turning
      let aimX: number | null = u.actionCue !== 'none' ? u.actionCueX : (u.workTargetX ?? null);
      let aimY: number | null = u.actionCue !== 'none' ? u.actionCueY : (u.workTargetY ?? null);
      if (u.attackTargetId !== null) {
        const enemy = loop.unitManager.getUnit(u.attackTargetId);
        if (enemy) {
          aimX = enemy.x;
          aimY = enemy.y;
        }
      } else if (u.attackBuildingIndex !== null) {
        const tb = loop.economy.getBuilding(u.attackBuildingIndex);
        if (tb && tb.hp > 0) {
          aimX = tb.x;
          aimY = tb.y;
        }
      } else if (
        aimX === null &&
        (u.assignedBuilding !== null || u.constructionTargetSite !== null) &&
        u.state === UnitState.Working
      ) {
        const siteIdx = u.assignedBuilding ?? u.constructionTargetSite;
        const ab = siteIdx !== null ? loop.economy.getBuilding(siteIdx) : undefined;
        if (ab) {
          aimX = ab.x;
          aimY = ab.y;
        }
      }

      const activeCue = u.actionCueTimer > 0 ? u.actionCue : 'none';
      const cueDuration = Math.max(1, u.actionCueDuration || 3);
      const cueProgress =
        activeCue !== 'none'
          ? Math.max(0, Math.min(1, (cueDuration - u.actionCueTimer + tickAlpha) / cueDuration))
          : 0;
      const effectiveTool =
        u.workTool ??
        (u.constructionRole === 'builder' && u.state === UnitState.Working
          ? 'hammer'
          : u.constructionRole === 'digger' && u.state === UnitState.Working
            ? 'pickaxe'
            : null);
      const unitRole = resolveSettlerRole(u.kind, Boolean(u.carrying), effectiveTool);

      let terrainSlope = 0;
      if (u.state === UnitState.Moving) {
        const vdx = u.x - track.prevX;
        const vdy = u.y - track.prevY;
        const vLen = Math.hypot(vdx, vdy);
        if (vLen > 0.01) {
          const h0 = hf.getElevationAt(track.renderX, track.renderY);
          const h1 = hf.getElevationAt(
            track.renderX + (vdx / vLen) * 0.45,
            track.renderY + (vdy / vLen) * 0.45,
          );
          terrainSlope = Math.max(-1, Math.min(1, (h1 - h0) * 0.85));
        }
      }

      const pose = stepUnitMotionTrack(
        track,
        u.x,
        u.y,
        u.state,
        simTick,
        tickAlpha,
        this.simElapsed,
        u.id,
        aimX,
        aimY,
        unitRole,
        effectiveTool,
        activeCue,
        cueProgress,
        terrainSlope,
      );

      const elev = hf.getElevationAt(pose.renderX, pose.renderY);
      const pos = tileToIso(pose.renderX, pose.renderY, elev);
      const pCol = getPlayerColor(u.ownerId || 1).num;

      // Spawn subtle biome-tinted alternating ground footstep dust motes on stride crossings or jump-rope landings
      if (
        !paused &&
        !isDying &&
        ut &&
        !isWater(ut.terrain) &&
        this.footDust.length < 96 &&
        (pose.steppedNow || (pose.idleFx === 'dust' && Math.random() < 0.25))
      ) {
        const dustOffsetX = pose.steppedNow
          ? pose.stepSide === 'left'
            ? -2.2
            : 2.2
          : pose.facingFlip
            ? 2
            : -2;
        const dustColor =
          ut.terrain === Terrain.Mountain || ut.terrain === Terrain.Snow
            ? 0xd4dce4
            : ut.terrain === Terrain.Desert
              ? 0xe2cf9e
              : ut.terrain === Terrain.Swamp
                ? 0x8e8468
                : 0xc6bd9c;
        this.footDust.push({
          x: pos.x + dustOffsetX,
          y: pos.y + 1,
          age: 0,
          maxAge: 0.55,
          color: dustColor,
        });
      }

      // Crisp player-colored ground ring (subtle on civilians so meadow stays natural)
      if (!isDying) {
        if (overlay.selectedUnitIds.has(u.id)) {
          this.overlayGfx.ellipse(pos.x, pos.y + 1, 10, 5).stroke({ color: 0xffe066, width: 2.0 });
        } else if (u.kind === UnitKind.Scout) {
          this.overlayGfx.ellipse(pos.x, pos.y + 1, 9.5, 4.8).stroke({ color: pCol, width: 1.8, alpha: 0.85 });
        } else if (u.canFight() || (u.ownerId && u.ownerId !== localPlayerId)) {
          this.overlayGfx.ellipse(pos.x, pos.y + 1, 6.8, 3.4).stroke({ color: pCol, width: 1.1, alpha: 0.45 });
        } else {
          this.overlayGfx.ellipse(pos.x, pos.y + 1, 6.0, 3.0).stroke({ color: pCol, width: 0.9, alpha: 0.24 });
        }
      }

      // Show carry-hands posture only when actually holding the crate (smooth handoff during crouch)
      const visualCarrying =
        activeCue !== 'none' ? pose.wareVisibleDuringAction : Boolean(u.carrying);

      const visualWalkActive =
        pose.isMoving &&
        pose.crouchFrame === null &&
        u.state !== UnitState.Fighting &&
        u.state !== UnitState.Working;
      const effectiveState = visualWalkActive ? UnitState.Moving : u.state;

      const uTex = this.sprites.unitTexture(
        u.kind,
        effectiveState,
        visualCarrying,
        effectiveTool,
        pose.backFacing,
        pose.walkFrame,
        pose.idleFrame,
        pose.workFrame,
        pose.crouchFrame,
        visualWalkActive ? pose.walkDir : null,
      );
      const isRankedSoldier = u.kind === UnitKind.Swordsman || u.kind === UnitKind.Bowman;
      const rankSpec = isRankedSoldier ? getSoldierRankSpec(u.rank) : null;
      const rankScale = rankSpec ? rankSpec.visualScale : 1;
      const unitScale = UNIT_WORLD_SCALE * rankScale;

      const uSp = this.worldPool.acquire(uTex);
      uSp.anchor.set(0.5, visualWalkActive ? 0.89 : 0.88);
      uSp.position.set(pos.x, pos.y + pose.bobY * unitScale);
      const spriteMirrorX = visualWalkActive ? pose.walkMirrorX : pose.facingFlip;
      uSp.scale.set((spriteMirrorX ? -1 : 1) * pose.scaleX * unitScale, pose.scaleY * unitScale);
      uSp.rotation = pose.rotationRad;
      uSp.skew.set(pose.skewX, 0);

      // Progressive S2×S4 visual rank regalia (richer appearance per rank 1..4)
      if (!isDying && rankSpec && u.rank >= 1) {
        const crestY = pos.y - 25 * rankScale + pose.bobY * unitScale;
        const pulse = 0.5 + 0.5 * Math.sin(this.wallElapsed * 4.5 + u.id);
        if (u.rank === 1) {
          // Stufe 2 (Bronze): bronze shoulder trim + small chevron
          this.fxGfx
            .moveTo(pos.x - 3.2, crestY + 1.5)
            .lineTo(pos.x, crestY - 1.2)
            .lineTo(pos.x + 3.2, crestY + 1.5)
            .stroke({ color: 0xcd8f4d, width: 1.7, alpha: 0.95 });
        } else if (u.rank === 2) {
          // Stufe 3 (Silver): crisp silver plume + 2 twin stars
          this.fxGfx.ellipse(pos.x, crestY + 1.2, 4.5, 2).fill({ color: 0x16202b, alpha: 0.55 });
          this.fxGfx.circle(pos.x - 2.3, crestY, 1.3).fill({ color: 0xe3ecf5 });
          this.fxGfx.circle(pos.x + 2.3, crestY, 1.3).fill({ color: 0xe3ecf5 });
          this.fxGfx
            .moveTo(pos.x - 1.2, crestY + 4.5)
            .lineTo(pos.x + 1.2, crestY + 1.8)
            .stroke({ color: 0xf4f7fb, width: 1.8, alpha: 0.9 });
        } else if (u.rank === 3) {
          // Stufe 4 (Gold Captain): soft golden aura + gold-crimson plume + 3 stars
          this.overlayGfx
            .ellipse(pos.x, pos.y + 1, 9.5, 4.8)
            .fill({ color: 0xffcf48, alpha: 0.14 + pulse * 0.08 });
          this.fxGfx.ellipse(pos.x, crestY + 0.5, 6.2, 2.5).fill({ color: 0x22160a, alpha: 0.65 });
          this.fxGfx.circle(pos.x - 3.4, crestY + 0.4, 1.3).fill({ color: 0xffd54f });
          this.fxGfx.circle(pos.x, crestY - 0.8, 1.55).fill({ color: 0xffea8a });
          this.fxGfx.circle(pos.x + 3.4, crestY + 0.4, 1.3).fill({ color: 0xffd54f });
          this.fxGfx
            .moveTo(pos.x, crestY + 5)
            .lineTo(pos.x + 2.8, crestY + 2)
            .stroke({ color: 0xd93838, width: 2.0, alpha: 0.92 });
        } else if (u.rank >= 4) {
          // Stufe 5 (Royal General): pulsing royal gold aura ring + laurel crown crest
          this.overlayGfx
            .ellipse(pos.x, pos.y + 1, 11.5 + pulse * 1.4, 5.8 + pulse * 0.7)
            .stroke({ color: 0xffe072, width: 2.0, alpha: 0.55 + pulse * 0.35 });
          this.overlayGfx
            .ellipse(pos.x, pos.y + 1, 9.5, 4.8)
            .fill({ color: 0xffd24c, alpha: 0.22 + pulse * 0.1 });
          // Royal gold crown silhouette above helmet
          const cw = 5.4;
          this.fxGfx
            .moveTo(pos.x - cw, crestY + 2.2)
            .lineTo(pos.x - cw + 0.8, crestY - 2.2)
            .lineTo(pos.x - cw * 0.35, crestY + 0.2)
            .lineTo(pos.x, crestY - 3.4)
            .lineTo(pos.x + cw * 0.35, crestY + 0.2)
            .lineTo(pos.x + cw - 0.8, crestY - 2.2)
            .lineTo(pos.x + cw, crestY + 2.2)
            .closePath()
            .fill({ color: 0xffd740 })
            .stroke({ color: 0x7c4e00, width: 1.0 });
          this.fxGfx.circle(pos.x, crestY - 3.8, 1.1).fill({ color: 0xfff5c0 });
        }
      }
      if (isDying && u.dyingTimer !== null) {
        const dp = 1 - Math.max(0, Math.min(1, u.dyingTimer));
        uSp.alpha = Math.max(0, 1 - dp);
        uSp.rotation = (spriteMirrorX ? -1 : 1) * dp * 1.15;
        uSp.position.y += dp * 3.5;
      }
      let unitZ = isoDepth(pose.renderX, pose.renderY, 19);
      if (
        !isDying &&
        u.assignedBuilding !== null &&
        (u.workPhase === 'exiting_door' ||
          u.workPhase === 'entering_door' ||
          u.workPhase === 'walking_to_door')
      ) {
        const ab = loop.economy.getBuilding(u.assignedBuilding);
        if (ab && Math.hypot(pose.renderX - ab.x, pose.renderY - ab.y) <= 1.45) {
          unitZ = Math.max(unitZ, isoDepth(ab.x, ab.y, 24));
        }
      }
      uSp.zIndex = unitZ;

      // Pixel-aligned player-colored upper tunic overlay so every settler, worker,
      // geologist & soldier clearly displays their owning player's color
      const tTex = this.sprites.unitTunicTexture(
        u.kind,
        effectiveState,
        visualCarrying,
        effectiveTool,
        pose.backFacing,
        pose.walkFrame,
        pose.idleFrame,
        pose.workFrame,
        pose.crouchFrame,
        visualWalkActive ? pose.walkDir : null,
      );
      if (tTex !== Texture.EMPTY) {
        const tSp = this.worldPool.acquire(tTex);
        tSp.anchor.set(0.5, uSp.anchor.y);
        tSp.position.set(uSp.position.x, uSp.position.y);
        tSp.scale.set(uSp.scale.x, uSp.scale.y);
        tSp.rotation = uSp.rotation;
        tSp.skew.set(pose.skewX, 0);
        tSp.alpha = uSp.alpha;
        tSp.tint = pCol;
        tSp.zIndex = unitZ + 0.01;
      }

      // Smooth 60 FPS sub-frame crossfade overlay across walk/work/crouch/idle atlas frames
      if (!isDying) {
        let nextWalk = pose.walkFrame;
        let nextIdle = pose.idleFrame;
        let nextWork = pose.workFrame;
        let nextCrouch: number | null = pose.crouchFrame;
        let subBlend = 0;

        if (pose.crouchFrame !== null && pose.crouchFrameNext !== null) {
          nextCrouch = pose.crouchFrameNext;
          subBlend = pose.crouchFrameBlend;
        } else if (visualWalkActive) {
          nextWalk = pose.walkFrameNext;
          subBlend = pose.walkFrameBlend;
        } else if (u.state === UnitState.Working || u.state === UnitState.Fighting) {
          nextWork = pose.workFrameNext;
          subBlend = pose.workFrameBlend;
        } else {
          nextIdle = pose.idleFrameNext;
          subBlend = pose.idleFrameBlend;
        }

        const changedFrame =
          nextWalk !== pose.walkFrame ||
          nextIdle !== pose.idleFrame ||
          nextWork !== pose.workFrame ||
          nextCrouch !== pose.crouchFrame;

        if (changedFrame && subBlend > 0.04) {
          const blendAlpha = uSp.alpha * subBlend * 0.65;
          const uNextTex = this.sprites.unitTexture(
            u.kind,
            effectiveState,
            visualCarrying,
            effectiveTool,
            pose.backFacing,
            nextWalk,
            nextIdle,
            nextWork,
            nextCrouch,
            visualWalkActive ? pose.walkDir : null,
          );
          if (uNextTex !== uTex && uNextTex !== Texture.EMPTY) {
            const uNextSp = this.worldPool.acquire(uNextTex);
            uNextSp.anchor.set(0.5, uSp.anchor.y);
            uNextSp.position.set(uSp.position.x, uSp.position.y);
            uNextSp.scale.set(uSp.scale.x, uSp.scale.y);
            uNextSp.rotation = uSp.rotation;
            uNextSp.skew.set(pose.skewX, 0);
            uNextSp.alpha = blendAlpha;
            uNextSp.zIndex = unitZ + 0.02;

            const tNextTex = this.sprites.unitTunicTexture(
              u.kind,
              effectiveState,
              visualCarrying,
              effectiveTool,
              pose.backFacing,
              nextWalk,
              nextIdle,
              nextWork,
              nextCrouch,
              visualWalkActive ? pose.walkDir : null,
            );
            if (tNextTex !== Texture.EMPTY) {
              const tNextSp = this.worldPool.acquire(tNextTex);
              tNextSp.anchor.set(0.5, uSp.anchor.y);
              tNextSp.position.set(uSp.position.x, uSp.position.y);
              tNextSp.scale.set(uSp.scale.x, uSp.scale.y);
              tNextSp.rotation = uSp.rotation;
              tNextSp.skew.set(pose.skewX, 0);
              tNextSp.alpha = blendAlpha;
              tNextSp.tint = pCol;
              tNextSp.zIndex = unitZ + 0.03;
            }
          }
        }
      }

      // Charming classic Settlers IV idle vignettes (bubblegum, reading book, jump rope, whistling, loitering...)
      if (!isDying && pose.idleFx !== 'none') {
        this.renderSettlerIdleVignette(pos, pose, u.id);
      }

      // Action tool / weapon strike arcs + tactile impact sparks on apex frame
      if (!isDying && pose.isStrikeApex) {
        if (u.state === UnitState.Fighting) {
          const isArcher = u.kind === UnitKind.Bowman;
          const strikeColor =
            u.rank >= 4 ? 0xffe072 : isArcher ? 0xffe898 : 0xeef6ff;
          this.drawToolGlintArc(
            pos.x + (pose.facingFlip ? -6 : 6),
            pos.y - 10,
            pose.facingFlip,
            strikeColor,
            pose.workFrame,
          );
        } else if (u.state === UnitState.Working) {
          const arcColor =
            effectiveTool === 'axe'
              ? 0xf5e2b8
              : effectiveTool === 'pickaxe'
                ? 0xdce6f2
                : effectiveTool === 'saw'
                  ? 0xeaf3ff
                  : effectiveTool === 'scythe'
                    ? 0xfff0a0
                    : 0xf4c44e;
          this.drawToolGlintArc(
            pos.x + (pose.facingFlip ? -5.5 : 5.5),
            pos.y - 8.5,
            pose.facingFlip,
            arcColor,
            pose.workFrame,
          );
          const sparkColor =
            effectiveTool === 'axe' || effectiveTool === 'saw'
              ? 0xdca862
              : effectiveTool === 'pickaxe'
                ? 0xd8dce4
                : effectiveTool === 'scythe'
                  ? 0xf4d862
                  : 0xf7d26c;
          this.drawWorkshopFleck(pos.x + (pose.facingFlip ? -6 : 6), pos.y - 6.5, sparkColor, u.id);
        }
      }

      // Visible carried ware held in front of carrier, smoothly lifted/lowered onto the exact ground slot
      const depositAlreadyReleased =
        u.workPhase === 'depositing' &&
        !u.carrying &&
        (!u.pendingWorkshopOutputs || u.pendingWorkshopOutputs.length === 0);
      const visibleWareRes =
        activeCue !== 'none'
          ? pose.wareVisibleDuringAction && !depositAlreadyReleased
            ? (u.actionCueResource ?? u.carrying?.resource ?? null)
            : null
          : (u.carrying?.resource ?? null);
      if (!isDying && visibleWareRes !== null) {
        const wareSp = this.worldPool.acquire(this.sprites.get(this.sprites.wareKey(visibleWareRes)));
        wareSp.anchor.set(0.5, 0.5);
        const roleSpec = getSettlerRoleSpec(pose.role);
        const useWalkCarryAnchor = u.state === UnitState.Moving && activeCue === 'none';
        const carryAnchor = CARRY_HAND_OFFSETS_8[pose.walkDir];
        const handX = useWalkCarryAnchor
          ? pos.x + (pose.walkMirrorX ? -carryAnchor.x : carryAnchor.x)
          : pos.x + (pose.facingFlip ? -roleSpec.handOffsetPx.x : roleSpec.handOffsetPx.x);
        const handY = useWalkCarryAnchor
          ? pos.y + carryAnchor.y
          : pos.y + roleSpec.handOffsetPx.y;
        const wareInFront = useWalkCarryAnchor ? carryAnchor.inFront : !pose.backFacing;
        let wareX = handX + pose.wareOffsetX * UNIT_WORLD_SCALE;
        let wareY = handY + pose.wareOffsetY * UNIT_WORLD_SCALE;
        let wareScale = CARRIED_WARE_SCALE;

        if (
          (activeCue === 'put_down' || activeCue === 'pick_up') &&
          u.actionCueX !== null &&
          u.actionCueY !== null &&
          Math.hypot(u.actionCueX - u.x, u.actionCueY - u.y) <= 0.85
        ) {
          const gx = Math.round(u.actionCueX);
          const gy = Math.round(u.actionCueY);
          const targetElev = hf.getElevationAt(u.actionCueX, u.actionCueY);
          const targetPos = tileToIso(u.actionCueX, u.actionCueY, targetElev);
          const slotIdx = Math.min(5, pileCounts.get(`${gx},${gy}`) ?? 0);
          const slot = getGroundWareSlotOffset(slotIdx);
          const destX = targetPos.x + slot.ox;
          const destY = targetPos.y + slot.oy + GROUND_WARE_VISUAL_CENTER_DY;
          if (activeCue === 'put_down') {
            const dropT = Math.max(0, Math.min(1, cueProgress / 0.5));
            const eased = dropT * dropT * (3 - 2 * dropT);
            wareX = handX + (destX - handX) * eased;
            wareY = handY + (destY - handY) * eased;
            wareScale = CARRIED_WARE_SCALE + (GROUND_WARE_SCALE - CARRIED_WARE_SCALE) * eased;
          } else {
            const liftT = Math.max(0, Math.min(1, (cueProgress - 0.42) / 0.48));
            const eased = liftT * liftT * (3 - 2 * liftT);
            wareX = destX + (handX - destX) * eased;
            wareY = destY + (handY - destY) * eased;
            wareScale = GROUND_WARE_SCALE + (CARRIED_WARE_SCALE - GROUND_WARE_SCALE) * eased;
          }
        }

        wareSp.scale.set(wareScale);
        wareSp.position.set(wareX, wareY);
        wareSp.zIndex = unitZ + (wareInFront ? 1 : -1);
      }

      // Player-colored HP bar above injured or selected fighting units
      if (!isDying && u.canFight() && (u.hp < u.getMaxHp() || overlay.selectedUnitIds.has(u.id))) {
        const barW = 16;
        const hpRatio = Math.max(0, u.hp / Math.max(1, u.getMaxHp()));
        this.fxGfx.rect(pos.x - barW / 2, pos.y - 27, barW, 2.6).fill({ color: 0x11161c, alpha: 0.85 });
        this.fxGfx.rect(pos.x - barW / 2, pos.y - 27, barW * hpRatio, 2.6).fill({ color: pCol });
      }
    }
    if (this.unitMotionTracks.size > loop.unitManager.units.length + 32) {
      for (const id of this.unitMotionTracks.keys()) {
        if (!seenUnits.has(id)) this.unitMotionTracks.delete(id);
      }
    }

    // ── 7b. Cached Organic Slender Footpaths & Packed Cobble Lanes ──
    this.syncOrganicFootpaths(loop, hf);

    // ── 8. Subtle Drifting Sunlit Cloud Shadows ──────────────────────
    this.renderDriftingClouds(camera);

    // ── 9. Settlers IV Build-Help Spots & Placement / Road Previews ──
    this.renderBuildAndRoadHelpers(loop, hf, bounds, overlay);

    // ── 10. Combat Arrows, Order Chevrons & Ally Map Pings ───────────
    this.renderEffects(loop, hf, overlay);

    this.terrainPool.endFrame();
    this.blendPool.endFrame();
    this.roadPool.endFrame();
    this.helpPool.endFrame();
    this.worldPool.endFrame();
    this.doorPool.endFrame();

    // ── 11. Smooth GPU-Filtered Rounded Fog-of-War & Soft Visibility Rim ──
    this.fogOverlay?.update(
      loop,
      hf,
      camera,
      this.app.screen.width,
      this.app.screen.height,
      this.unitMotionTracks,
    );
  }

  private syncOrganicFootpaths(loop: GameLoop, hf: IsoTerrainHeightfield): void {
    if (loop.roadNetwork.consumeDirty()) {
      this.roadPendingDirty = true;
    }
    let aliveCount = 0;
    for (const b of loop.economy.buildings) {
      if (b.hp > 0) aliveCount++;
    }
    const blockerSig = loop.economy.buildings.length * 1024 + aliveCount;
    const forceRebuild =
      this.lastRoadMapRef !== loop.map ||
      this.lastRoadHfRef !== hf ||
      this.lastRoadBlockerCount !== blockerSig;

    if (!forceRebuild && (!this.roadPendingDirty || this.wallElapsed - this.lastRoadRebuildTime < 0.20)) {
      return;
    }

    this.roadPendingDirty = false;
    this.lastRoadRebuildTime = this.wallElapsed;
    this.lastRoadMapRef = loop.map;
    this.lastRoadHfRef = hf;
    this.lastRoadBlockerCount = blockerSig;

    const g = this.roadGfx;
    g.clear();

    const geom = buildFootpathGeometry(loop.roadNetwork, loop.map);
    if (
      geom.chains.length === 0 &&
      geom.junctions.length === 0 &&
      geom.isolated.length === 0 &&
      geom.details.length === 0
    ) {
      return;
    }

    const proj = (wx: number, wy: number) => tileToIso(wx, wy, hf.getElevationAt(wx, wy));

    const wearT = (w: number): number =>
      Math.max(0, Math.min(1, (w - FOOTPATH_VISIBLE_WEAR) / (PACKED_ROAD_WEAR_THRESHOLD - FOOTPATH_VISIBLE_WEAR)));

    const drawRibbonPass = (
      layer: 'verge' | 'dirt' | 'core',
      colorFn: (w: number) => number,
      alphaFn: (w: number, taper: number) => number,
    ): void => {
      const halfL = (s: FootpathSample): number =>
        layer === 'verge' ? s.vergeHalfL : layer === 'dirt' ? s.dirtHalfL : s.coreHalfL;
      const halfR = (s: FootpathSample): number =>
        layer === 'verge' ? s.vergeHalfR : layer === 'dirt' ? s.dirtHalfR : s.coreHalfR;

      for (const chain of geom.chains) {
        const pts = chain.samples;
        const m = pts.length;
        if (m < 2) continue;
        const segCount = chain.closed ? m : m - 1;
        for (let i = 0; i < segCount; i++) {
          const a = pts[i];
          const b = pts[(i + 1) % m];
          const w = (a.wear + b.wear) * 0.5;
          const taper = (a.taper + b.taper) * 0.5;
          const alpha = alphaFn(w, taper);
          if (alpha <= 0.01) continue;

          const la = proj(a.wx + a.nx * halfL(a), a.wy + a.ny * halfL(a));
          const ra = proj(a.wx - a.nx * halfR(a), a.wy - a.ny * halfR(a));
          const lb = proj(b.wx + b.nx * halfL(b), b.wy + b.ny * halfL(b));
          const rb = proj(b.wx - b.nx * halfR(b), b.wy - b.ny * halfR(b));

          g.poly([la.x, la.y, lb.x, lb.y, rb.x, rb.y, ra.x, ra.y]);
          g.fill({ color: colorFn(w), alpha });
        }
      }
    };

    const drawOrganicHub = (
      wx: number,
      wy: number,
      radius: number,
      seed: number,
      color: number,
      alpha: number,
      sides = 10,
    ): void => {
      if (alpha <= 0.01 || radius <= 0.005) return;
      const poly: number[] = [];
      for (let i = 0; i < sides; i++) {
        const ang = (i / sides) * Math.PI * 2;
        const r = radius * (0.90 + 0.14 * Math.sin(ang * 3 + seed));
        const p = proj(wx + Math.cos(ang) * r, wy + Math.sin(ang) * r);
        poly.push(p.x, p.y);
      }
      g.poly(poly);
      g.fill({ color, alpha });
    };

    // Pass 1 — Soft Grass-to-Dirt Verge
    drawRibbonPass(
      'verge',
      () => 0x7a6c3c,
      (w, taper) => (0.16 + wearT(w) * 0.14) * Math.min(1, 0.35 + taper * 0.65),
    );
    for (const j of geom.junctions) {
      drawOrganicHub(j.wx, j.wy, j.vergeRadius, j.tx * 3.1 + j.ty * 5.7, 0x7a6c3c, 0.18 + wearT(j.wear) * 0.14);
    }
    for (const iso of geom.isolated) {
      drawOrganicHub(iso.wx, iso.wy, iso.radius * 1.45, iso.angle, 0x7a6c3c, 0.14 + wearT(iso.wear) * 0.12, 8);
    }

    // Pass 2 — Slender Main Beaten-Earth Track
    drawRibbonPass(
      'dirt',
      (w) => (w >= PACKED_ROAD_WEAR_THRESHOLD ? 0x9b8053 : w >= 0.45 ? 0x94794d : 0x856d41),
      (w, taper) => (0.36 + wearT(w) * 0.46) * Math.min(1, 0.25 + taper * 0.75),
    );
    for (const j of geom.junctions) {
      const col = j.wear >= PACKED_ROAD_WEAR_THRESHOLD ? 0x9b8053 : j.wear >= 0.45 ? 0x94794d : 0x856d41;
      drawOrganicHub(j.wx, j.wy, j.dirtRadius, j.tx * 2.3 + j.ty * 4.1, col, 0.38 + wearT(j.wear) * 0.44);
    }
    for (const iso of geom.isolated) {
      drawOrganicHub(iso.wx, iso.wy, iso.radius, iso.angle, 0x8c7146, 0.30 + wearT(iso.wear) * 0.36, 8);
    }

    // Pass 3 — Sunlit Dusty Center Track
    drawRibbonPass(
      'core',
      () => 0xae9163,
      (w, taper) => (0.20 + wearT(w) * 0.32) * Math.min(1, 0.2 + taper * 0.8),
    );
    for (const j of geom.junctions) {
      drawOrganicHub(j.wx, j.wy, j.coreRadius, j.tx * 4.7 + j.ty * 1.9, 0xae9163, 0.22 + wearT(j.wear) * 0.30, 8);
    }

    // Pass 4 — Sparse Surface Pebbles & Packed-Road Flagstones
    for (const d of geom.details) {
      const p = proj(d.wx, d.wy);
      const rxPx = d.rx * ISO_HALF_W * 1.4;
      const ryPx = d.ry * ISO_HALF_H * 1.4;
      if (d.isCobble) {
        g.ellipse(p.x, p.y + 0.5, rxPx + 0.65, ryPx + 0.45);
        g.fill({ color: d.rimColor, alpha: d.alpha * 0.62 });
      }
      g.ellipse(p.x, p.y, rxPx, ryPx);
      g.fill({ color: d.color, alpha: d.alpha });
    }
  }

  private renderPortalGate(
    gate: NonNullable<GameLoop['portalGate']>,
    pos: { x: number; y: number },
    localPlayerId: number,
    visible: boolean,
  ): void {
    const anim = computePortalGateAnimation(
      this.wallElapsed,
      gate.ownerId,
      gate.captured,
      localPlayerId,
      visible,
    );
    const { vortexOffset, runeOffset, brazierOffsets, pedimentOffset } = PORTAL_GATE_LAYOUT;

    // 1. Hand-painted Settlers-II-style stone portal gate monument
    const gateSp = this.worldPool.acquire(this.sprites.get(PORTAL_GATE_SPRITE));
    gateSp.anchor.set(0.5, PORTAL_ANCHOR_Y);
    gateSp.position.set(pos.x, pos.y);
    gateSp.zIndex = isoDepth(gate.x, gate.y, 21);

    // 2. Layered swirling portal vortex with smooth sub-frame crossfade
    const vOuter = this.worldPool.acquire(this.sprites.get(anim.vortexKey));
    vOuter.anchor.set(0.5, 0.5);
    vOuter.position.set(pos.x + vortexOffset.x, pos.y + vortexOffset.y);
    vOuter.tint = anim.outerColor;
    vOuter.alpha = anim.vortexAlpha;
    vOuter.zIndex = isoDepth(gate.x, gate.y, 21.2);
    if (anim.vortexBlend > 0.04 && anim.vortexNextKey !== anim.vortexKey) {
      const vOuterN = this.worldPool.acquire(this.sprites.get(anim.vortexNextKey));
      vOuterN.anchor.set(0.5, 0.5);
      vOuterN.position.set(vOuter.position.x, vOuter.position.y);
      vOuterN.tint = anim.outerColor;
      vOuterN.alpha = anim.vortexAlpha * anim.vortexBlend;
      vOuterN.zIndex = isoDepth(gate.x, gate.y, 21.25);
    }

    const vInner = this.worldPool.acquire(this.sprites.get(anim.vortexInnerKey));
    vInner.anchor.set(0.5, 0.5);
    vInner.position.set(pos.x + vortexOffset.x, pos.y + vortexOffset.y);
    vInner.scale.set(0.72 * anim.vortexPulseScale);
    vInner.tint = anim.coreColor;
    vInner.alpha = anim.vortexInnerAlpha;
    vInner.zIndex = isoDepth(gate.x, gate.y, 21.35);
    if (anim.vortexBlend > 0.04 && anim.vortexInnerNextKey !== anim.vortexInnerKey) {
      const vInnerN = this.worldPool.acquire(this.sprites.get(anim.vortexInnerNextKey));
      vInnerN.anchor.set(0.5, 0.5);
      vInnerN.position.set(vInner.position.x, vInner.position.y);
      vInnerN.scale.set(0.72 * anim.vortexPulseScale);
      vInnerN.tint = anim.coreColor;
      vInnerN.alpha = anim.vortexInnerAlpha * anim.vortexBlend;
      vInnerN.zIndex = isoDepth(gate.x, gate.y, 21.4);
    }

    // 3. Pulsing arcane arch bounce light with smooth sub-frame crossfade
    const runeSp = this.worldPool.acquire(this.sprites.get(anim.runeKey));
    runeSp.anchor.set(0.5, 0.5);
    runeSp.position.set(pos.x + runeOffset.x, pos.y + runeOffset.y);
    runeSp.tint = anim.outerColor;
    runeSp.alpha = anim.runeAlpha;
    runeSp.zIndex = isoDepth(gate.x, gate.y, 21.5);
    if (anim.runeBlend > 0.04 && anim.runeNextKey !== anim.runeKey) {
      const runeN = this.worldPool.acquire(this.sprites.get(anim.runeNextKey));
      runeN.anchor.set(0.5, 0.5);
      runeN.position.set(runeSp.position.x, runeSp.position.y);
      runeN.tint = anim.outerColor;
      runeN.alpha = anim.runeAlpha * anim.runeBlend;
      runeN.zIndex = isoDepth(gate.x, gate.y, 21.55);
    }

    // 4. Staggered crossfaded flames & smooth firelight pools in both flanking bronze braziers
    const flameKeys = [anim.flameKeyLeft, anim.flameKeyRight] as const;
    const flameNextKeys = [anim.flameNextKeyLeft, anim.flameNextKeyRight] as const;
    for (let i = 0; i < 2; i++) {
      const bOff = brazierOffsets[i];
      const bx = pos.x + bOff.x;
      const by = pos.y + bOff.y;
      this.drawFlickerGlow(gate.x, gate.y, bx, by - 5, 0.52, anim.brazierGlowAlpha, i * 3.1, 0xffa43c, 21.65);

      const fSp = this.worldPool.acquire(this.sprites.get(flameKeys[i]));
      fSp.anchor.set(0.5, 0.85);
      fSp.position.set(bx, by);
      fSp.scale.set(anim.flameScale);
      fSp.alpha = anim.dimAlpha;
      fSp.zIndex = isoDepth(gate.x, gate.y, 21.7);
      if (anim.flameBlend > 0.04 && flameNextKeys[i] !== flameKeys[i]) {
        const fNext = this.worldPool.acquire(this.sprites.get(flameNextKeys[i]));
        fNext.anchor.set(0.5, 0.85);
        fNext.position.set(bx, by);
        fNext.scale.set(anim.flameScale);
        fNext.alpha = anim.dimAlpha * anim.flameBlend;
        fNext.zIndex = isoDepth(gate.x, gate.y, 21.75);
      }
    }

    // 5. Soft smooth atmospheric portal aura
    this.drawFlickerGlow(
      gate.x,
      gate.y,
      pos.x + vortexOffset.x,
      pos.y + vortexOffset.y,
      1.22,
      anim.haloAlpha,
      7.4,
      anim.outerColor,
      21.9,
    );

    // 6. Subtle vertical golden shimmer pillar above the crest when captured
    if (anim.beamAlpha > 0) {
      const bx = pos.x + pedimentOffset.x;
      const by = pos.y + pedimentOffset.y;
      for (let i = 0; i < 4; i++) {
        const segAlpha = anim.beamAlpha * (1 - i * 0.23);
        const segW = 10 + i * 2.5;
        this.fxGfx
          .rect(bx - segW * 0.5, by - (i + 1) * 18, segW, 18)
          .fill({ color: anim.coreColor, alpha: segAlpha });
      }
    }

    // 7. Rising mystic energy motes floating upward from the threshold
    for (const mote of anim.motes) {
      this.fxGfx
        .circle(pos.x + mote.dx, pos.y + mote.dy, mote.radius)
        .fill({ color: anim.coreColor, alpha: mote.alpha });
    }
  }

  private drawWorkshopFleck(x: number, y: number, color: number, seed: number): void {
    const count = 5;
    for (let i = 0; i < count; i++) {
      const phase = (this.wallElapsed * 2.9 + seed * 0.43 + i / count) % 1;
      const ang = seed * 1.3 + i * ((Math.PI * 2) / count) + Math.sin(seed + i) * 0.35;
      const dist = phase * 13.5;
      const px = x + Math.cos(ang) * dist;
      const py = y - Math.sin(phase * Math.PI) * 10.5 + phase * phase * 4.5 + Math.sin(ang) * dist * 0.25;
      this.fxGfx.circle(px, py, Math.max(0.7, 2.0 - phase * 0.9)).fill({
        color,
        alpha: Math.max(0, (1 - phase) * 0.92),
      });
    }
  }

  private renderDriftingClouds(camera: IsoCamera): void {
    const driftX = (this.wallElapsed * 14) % 900;
    const driftY = (this.wallElapsed * 5) % 600;
    const baseX = Math.floor(camera.x / 450) * 450;
    const baseY = Math.floor(camera.y / 300) * 300;
    for (let i = -1; i <= 2; i++) {
      const cx = baseX + i * 380 + driftX - 450;
      const cy = baseY + ((i * 190) % 400) + driftY - 250;
      this.cloudGfx.ellipse(cx, cy, 130, 58).fill({ color: 0x0b1a24, alpha: 0.055 });
      this.cloudGfx.ellipse(cx + 55, cy + 12, 85, 40).fill({ color: 0x0b1a24, alpha: 0.045 });
    }
  }

  private renderBuildAndRoadHelpers(
    loop: GameLoop,
    hf: IsoTerrainHeightfield,
    bounds: { minX: number; maxX: number; minY: number; maxY: number },
    overlay: RenderOverlayState,
  ): void {
    const map = loop.map;
    const localPlayerId = loop.localPlayerId;

    if (overlay.placingBuilding !== null) {
      const placingKind = overlay.placingBuilding;
      const isMine = isMineBuilding(placingKind);
      const helpKind = getBuildingHelpSpriteKind(placingKind);
      // Quantize viewport bounds outward to world-fixed 4-tile chunks so the uniform 1×1
      // isometric build grid stays pinned to exact tile coordinates while scrolling.
      const cMinX = Math.max(0, Math.floor((bounds.minX - 2) / 4) * 4);
      const cMaxX = Math.min(map.width - 1, Math.ceil((bounds.maxX + 2) / 4) * 4);
      const cMinY = Math.max(0, Math.floor((bounds.minY - 2) / 4) * 4);
      const cMaxY = Math.min(map.height - 1, Math.ceil((bounds.maxY + 2) / 4) * 4);
      let activeBuildingHash = 0;
      for (const b of loop.economy.buildings) {
        if (b.hp > 0) {
          activeBuildingHash = (activeBuildingHash * 31 + b.index * 7 + b.x * 13 + b.y * 17) | 0;
        }
      }
      const cacheKey = `${placingKind}:${localPlayerId}:${loop.economy.buildings.length}:${activeBuildingHash}:${cMinX},${cMaxX},${cMinY},${cMaxY}:${Math.floor(loop.state.ticks / 4)}`;
      if (cacheKey !== this.cachedBuildKey) {
        this.cachedBuildKey = cacheKey;
        const spots = scanBuildSpotsInBounds(
          map,
          loop.economy.buildings,
          placingKind,
          cMinX,
          cMaxX,
          cMinY,
          cMaxY,
          localPlayerId,
          1,
          loop.economy.blockedLandmark,
        );
        this.cachedBuildSpots = spots.map((s) => ({
          x: s.x,
          y: s.y,
          kind: s.cap === 'mine' ? 'mine' : helpKind,
        }));
      }

      const pulse = 0.88 + Math.sin(this.elapsed * 4.5) * 0.08;
      const cellFill = isMine ? 0x62b4ff : 0x5be88a;
      const cellStroke = isMine ? 0x8ccaff : 0x88f5ad;
      for (const s of this.cachedBuildSpots) {
        if (s.x < bounds.minX - 1 || s.x > bounds.maxX + 1 || s.y < bounds.minY - 1 || s.y > bounds.maxY + 1) continue;
        const elev = hf.getTileElevation(s.x, s.y);
        const pos = tileToIso(s.x, s.y, elev);
        this.drawIsoDiamond(this.overlayGfx, pos.x, pos.y, cellFill, 0.08, cellStroke, 1.0, 0.28);
        const hSp = this.helpPool.acquire(this.sprites.get(`help_${s.kind}`));
        hSp.anchor.set(0.5, 0.5);
        hSp.position.set(pos.x, pos.y);
        hSp.scale.set(0.48 * pulse);
        hSp.alpha = 0.88;
      }
    }

    if (overlay.previewTile && (overlay.placingBuilding !== null || overlay.placingDecoration !== null)) {
      const { x, y } = overlay.previewTile;
      const tile = map.get(x, y);
      if (tile) {
        const pos = tileToIso(x, y, hf.getTileElevation(x, y));
        const valid =
          overlay.placingBuilding !== null
            ? isBuildingCompatibleWithTile(
                overlay.placingBuilding,
                map,
                loop.economy.buildings,
                x,
                y,
                localPlayerId,
                loop.economy.blockedLandmark,
              )
            : Boolean(
                tile.territory === localPlayerId &&
                  map.isBuildable(x, y) &&
                  map.isPassable(x, y) &&
                  hasDecorationBuildingClearance(x, y, loop.economy.buildings, loop.economy.blockedLandmark),
              );
        this.drawIsoDiamond(this.overlayGfx, pos.x, pos.y, valid ? 0x4be37b : 0xff5a5a, 0.42, valid ? 0x7effa8 : 0xff8080, 2.5);

        if (overlay.placingBuilding !== null) {
          const nat = spriteNationKey(loop.seatNations[localPlayerId] ?? 'romans');
          const gSp = this.worldPool.acquire(this.sprites.buildingTexture(overlay.placingBuilding, nat, 1.0));
          gSp.anchor.set(0.5, 0.78);
          gSp.position.set(pos.x, pos.y);
          gSp.alpha = 0.74;
          gSp.tint = valid ? 0xd8ffe4 : 0xff9a9a;
          gSp.zIndex = isoDepth(x, y, 40);
        }
      }
    }
  }

  private unexploredBand(map: GameLoop['map'], tx: number, ty: number): 0 | 1 | 2 {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if ((dx !== 0 || dy !== 0) && map.isExplored(tx + dx, ty + dy)) return 1;
      }
    }
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) === 2 && map.isExplored(tx + dx, ty + dy)) return 2;
      }
    }
    return 0;
  }

  private renderBuildingProductionFx(
    b: GameLoop['economy']['buildings'][number],
    pos: { x: number; y: number },
    loop: GameLoop,
    animState: BuildingAnimState,
    isSelected: boolean,
    doorP: number,
    seatNation: BuildingSpriteNation,
  ): void {
    const t = this.simElapsed;
    const layout = getBuildingWorkLayout(b.kind, seatNation);

    // Universal Settlers IV warm lantern window glow when worker is inside (or warm evening cottages)
    const isNightish = loop.state.dayPhase > 0.56 || loop.state.dayPhase < 0.14;
    if (animState.windowLit || (animState.mechanismKind === 'residence' && isNightish)) {
      const wSp = this.worldPool.acquire(this.sprites.get('anim_window_glow'));
      wSp.anchor.set(0.5, 0.5);
      wSp.position.set(pos.x - 10, pos.y - 26);
      wSp.scale.set(0.65);
      wSp.alpha = animState.windowLit ? 0.30 : 0.20;
      wSp.zIndex = isoDepth(b.x, b.y, 23);
    }

    // Animated doorway aligned to each faction building's painted entrance (`doorPx.y` = bottom threshold).
    // Open-air wells & shelters (`style === 'open'`) omit the door graphic; caves/archways (`style === 'arch'`)
    // render warm interior depth without pasting a wooden leaf over the stone opening.
    if (doorP > 0.02 && layout.doorPx.style !== 'open') {
      const { x: ox, y: oy, w, h, side, style } = layout.doorPx;
      const dx = pos.x + ox;
      const dy = pos.y + oy;
      const halfW = w * 0.5;
      const topY = dy - h;
      const cornerR = Math.min(2.4, halfW * 0.55);
      const dGfx = this.doorPool.acquire();
      dGfx.zIndex = isoDepth(b.x, b.y, 22);

      // Dark recessed opening + warm hearth/lantern interior spill sized strictly to the painted doorway
      dGfx
        .roundRect(dx - halfW, topY, w, h, cornerR)
        .fill({ color: 0x1b110b, alpha: (style === 'arch' ? 0.58 : 0.92) * doorP });
      dGfx
        .ellipse(dx, dy - h * 0.42, halfW * 0.72, h * 0.36)
        .fill({ color: 0xf8bd56, alpha: (style === 'arch' ? 0.28 : 0.36) * doorP });

      if (style === 'door') {
        dGfx
          .roundRect(dx - halfW - 0.5, topY - 0.5, w + 1, h + 1, cornerR + 0.2)
          .stroke({ color: 0x4b2f19, width: 1.0, alpha: 0.86 * doorP });

        // Hinged oak door leaf swinging outward around the doorway's hinge edge
        const swingDir = side === 'right' ? -1 : 1;
        const hingeX = side === 'right' ? dx + halfW : dx - halfW;
        const tipX = hingeX + swingDir * w * (1 - doorP * 0.48);
        const swingY = doorP * 3.2;
        const leafTop = topY + 0.5;
        dGfx
          .poly([
            hingeX, leafTop,
            tipX, leafTop + swingY,
            tipX, dy + swingY,
            hingeX, dy,
          ])
          .fill({ color: 0x764925, alpha: 0.96 * doorP })
          .stroke({ color: 0x3b2312, width: 0.95, alpha: 0.94 * doorP });
        dGfx
          .moveTo(hingeX, leafTop)
          .lineTo(tipX, leafTop + swingY)
          .stroke({ color: 0xae7a47, width: 1.0, alpha: 0.88 * doorP });
        const strap1Y = dy - h * 0.65;
        const strap2Y = dy - h * 0.28;
        dGfx
          .moveTo(hingeX, strap1Y)
          .lineTo(tipX, strap1Y + swingY * 0.95)
          .moveTo(hingeX, strap2Y)
          .lineTo(tipX, strap2Y + swingY * 0.95)
          .stroke({ color: 0x362d26, width: 0.95, alpha: 0.86 * doorP });
      }

      const dSp = this.worldPool.acquire(this.sprites.get('anim_door_glow'));
      dSp.anchor.set(0.5, 0.5);
      dSp.position.set(dx, dy - 1);
      dSp.scale.set(style === 'arch' ? 0.52 : 0.48);
      dSp.alpha = (style === 'arch' ? 0.26 : 0.30) * doorP;
      dSp.zIndex = isoDepth(b.x, b.y, 23);
    }

    // Waiting workshop input stacks sitting at the courtyard input spot before pickup
    const inputKinds = isFoodMine(b.kind)
      ? MINE_FOODS
      : buildingInputs(b.kind).map((i) => i.resource);
    if (inputKinds.length > 0) {
      const queuedInputs: ResourceType[] = [];
      for (const r of inputKinds) {
        const avail = b.inputBuffer[r as number] ?? 0;
        for (let c = 0; c < avail && queuedInputs.length < 4; c++) {
          queuedInputs.push(r);
        }
        if (queuedInputs.length >= 4) break;
      }
      if (queuedInputs.length > 0) {
        const ix = b.x + layout.inputPile.dx;
        const iy = b.y + layout.inputPile.dy;
        const iElev = getTerrainHeightfield(loop.map).getElevationAt(ix, iy);
        const iPos = tileToIso(ix, iy, iElev);
        for (let k = 0; k < queuedInputs.length; k++) {
          const sp = this.worldPool.acquire(this.sprites.get(this.sprites.wareKey(queuedInputs[k])));
          sp.anchor.set(0.5, 0.7);
          sp.scale.set(GROUND_WARE_SCALE);
          sp.position.set(iPos.x + (k % 2 - 0.5) * 6.5, iPos.y + 2 - Math.floor(k / 2) * 5);
          sp.zIndex = isoDepth(ix, iy, 14 + k * 0.1);
        }
      }
    }

    if (animState.isProducing) {
      const wt = this.wallElapsed;
      switch (animState.mechanismKind) {
        case 'mill': {
          const mSp = this.worldPool.acquire(this.sprites.get('anim_mill_sweep_0'));
          mSp.anchor.set(0.5, 0.5);
          mSp.position.set(pos.x - 19, pos.y - 48);
          mSp.scale.set(0.75);
          mSp.rotation = wt * 1.45 + b.index * 0.4;
          mSp.alpha = 0.40 + Math.sin(wt * 6.0 + b.index) * 0.05;
          mSp.zIndex = isoDepth(b.x, b.y, 26);

          // Bobbing grain hoist & soft ivory flour dust
          const bob = Math.sin(wt * 4.2 + b.index) * 2.5;
          this.fxGfx.circle(pos.x + 26, pos.y - 46 + bob, 2.0).fill({ color: 0xf4e8c4, alpha: 0.78 });
          this.drawWorkshopFleck(pos.x - 10, pos.y - 10, 0xfaf2dc, b.index);
          break;
        }
        case 'sawmill': {
          const sSp = this.worldPool.acquire(this.sprites.get('anim_saw_glint_0'));
          sSp.anchor.set(0.5, 0.5);
          sSp.position.set(pos.x + 28, pos.y - 19);
          sSp.scale.set(0.80 + Math.sin(wt * 14.0 + b.index) * 0.08);
          sSp.rotation = wt * 8.5 + b.index * 0.7;
          sSp.alpha = 0.76;
          sSp.zIndex = isoDepth(b.x, b.y, 24);
          this.drawWorkshopFleck(pos.x + 26, pos.y - 12, 0xdca862, b.index);
          this.drawBillowingSmoke(b.x, b.y, pos.x - 19, pos.y - 76, 0.52, 0.42, b.index);
          break;
        }
        case 'waterworks': {
          // Cascading aqueduct spout water droplets down into trough + basin ripples & well bucket bob
          const dropPhase = (wt * 2.8 + b.index * 0.3) % 1;
          for (let d = 0; d < 4; d++) {
            const p = (dropPhase + d * 0.25) % 1;
            const wx = pos.x + 35 + Math.sin(p * Math.PI) * 1.2;
            const wy = pos.y - 24 + p * 10;
            this.fxGfx.circle(wx, wy, 1.9 - p * 0.4).fill({ color: 0xb6eeff, alpha: 0.88 - p * 0.35 });
          }
          for (let r = 0; r < 2; r++) {
            const rp = (wt * 1.45 + r * 0.5 + b.index * 0.13) % 1;
            const ripR = 3.0 + rp * 7.0;
            this.fxGfx.ellipse(pos.x + 35, pos.y - 14, ripR, ripR * 0.48).stroke({
              color: 0xdaf6ff,
              width: 1.4,
              alpha: 0.7 * (1 - rp),
            });
          }
          // Well rope & bucket gentle splash bobbing at well arch
          const wellBob = Math.sin(wt * 2.4 + b.index) * 2.0;
          this.fxGfx.circle(pos.x - 17, pos.y - 20 + wellBob, 1.8).fill({ color: 0xc2eeff, alpha: 0.65 });
          this.drawRisingSteam(b.x, b.y, pos.x + 35, pos.y - 16, 0.42, 0.32, b.index, 2);
          break;
        }
        case 'forge': {
          this.drawFlickerGlow(b.x, b.y, pos.x + 13, pos.y - 22, 0.85, 0.52, b.index, 0xffd27a, 23);

          // Rhythmic anvil strike spark shower (~1.15s rhythm)
          if (((wt + b.index * 0.4) % 1.15) < 0.55) {
            this.drawWorkshopFleck(pos.x + 10, pos.y - 3, 0xffd058, b.index + Math.floor(t * 3));
          }
          this.drawRisingSteam(b.x, b.y, pos.x + 19, pos.y - 8, 0.48, 0.44, b.index + 3, 2);
          this.drawBillowingSmoke(b.x, b.y, pos.x + 12, pos.y - 73, 0.68, 0.56, b.index);
          break;
        }
        case 'smelter': {
          const bellows = 0.78 + Math.sin(wt * 3.4 + b.index) * 0.22;
          this.drawFlickerGlow(b.x, b.y, pos.x - 8, pos.y - 12, bellows, 0.58, b.index + 5, 0xffb858, 23);
          this.drawWorkshopFleck(pos.x - 8, pos.y - 14, 0xffaa38, b.index);
          this.drawBillowingSmoke(b.x, b.y, pos.x + 12, pos.y - 72, 0.85, 0.62, b.index);
          break;
        }
        case 'bakery': {
          this.drawFlickerGlow(b.x, b.y, pos.x + 18, pos.y - 8, 0.8, 0.48, b.index + 9, 0xffc86c, 23);
          this.drawRisingSteam(b.x, b.y, pos.x + 8, pos.y - 24, 0.6, 0.48, b.index + 11, 2);
          this.drawBillowingSmoke(b.x, b.y, pos.x + 10, pos.y - 74, 0.72, 0.52, b.index);
          break;
        }
        case 'brewery': {
          // Warm amber kettle glow + fragrant brewing steam + golden froth bubbles
          this.drawFlickerGlow(b.x, b.y, pos.x - 6, pos.y - 14, 0.72, 0.45, b.index + 7, 0xffb84d, 23);
          this.drawRisingSteam(b.x, b.y, pos.x - 8, pos.y - 28, 0.8, 0.58, b.index + 15, 3);
          this.drawBillowingSmoke(b.x, b.y, pos.x + 12, pos.y - 70, 0.55, 0.42, b.index + 3);
          this.drawWorkshopFleck(pos.x - 8, pos.y - 22, 0xffd15c, b.index + 19);
          break;
        }
        case 'mine': {
          this.drawFlickerGlow(b.x, b.y, pos.x + 4, pos.y - 27, 0.52, 0.52, b.index + 13, 0xffdc78, 24);

          // Glinting ore cart shimmer + rhythmic mine dust flecks along track
          const railP = (wt * 0.55 + b.index * 0.2) % 1;
          this.fxGfx.circle(pos.x - 15 - railP * 14, pos.y - 4 + railP * 7, 2.0).fill({
            color: 0xffe484,
            alpha: 0.75 * Math.sin(railP * Math.PI),
          });
          this.drawWorkshopFleck(pos.x - 10, pos.y - 6, 0xc8ccd4, b.index);
          break;
        }
        case 'fisherman': {
          // Animated ripples on adjacent water shoreline while casting net/line
          for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1], [1, 1], [-1, 1]]) {
            const wt = loop.map.get(b.x + dx, b.y + dy);
            if (wt && isWater(wt.terrain)) {
              const wPos = tileToIso(b.x + dx, b.y + dy, 0);
              const rp = (t * 1.4 + b.index) % 1;
              this.fxGfx.ellipse(wPos.x, wPos.y, 4 + rp * 12, 2 + rp * 6).stroke({
                color: 0xd4f4ff,
                width: 1.4,
                alpha: (1 - rp) * 0.65,
              });
              break;
            }
          }
          break;
        }
        case 'butcher': {
          this.drawBillowingSmoke(b.x, b.y, pos.x + 8, pos.y - 62, 0.62, 0.45, b.index);
          break;
        }
        case 'ranch': {
          this.drawWorkshopFleck(pos.x + 14, pos.y + 2, 0xf4d862, b.index);
          break;
        }
        case 'residence': {
          this.drawBillowingSmoke(b.x, b.y, pos.x - 7, pos.y - 46, 0.55, 0.42, b.index, 2);
          break;
        }
        default:
          break;
      }
    }

    // Subtle live crafting progress gauge when an active workshop is selected
    if (isSelected && animState.isProducing && animState.productionProgress > 0.02 && animState.mechanismKind !== 'residence') {
      const bw = 34;
      const bx = pos.x - bw / 2;
      const by = pos.y - 54;
      this.fxGfx.roundRect(bx, by, bw, 4, 2).fill({ color: 0x151a20, alpha: 0.85 });
      this.fxGfx.roundRect(bx + 1, by + 1, Math.max(2, (bw - 2) * animState.productionProgress), 2, 1).fill({ color: 0x6ce5ff });
    }
  }

  private renderBuildingIdleFx(
    b: GameLoop['economy']['buildings'][number],
    pos: { x: number; y: number },
    loop: GameLoop,
    animState: BuildingAnimState,
    idlePose: BuildingIdlePose,
  ): void {
    if (idlePose.variant === 'calm') return;
    const p = idlePose.progress;
    const fade = Math.sin(p * Math.PI);
    const t = this.simElapsed;

    switch (idlePose.variant) {
      case 'chimney_wisp': {
        let cx = pos.x - 4;
        let cy = pos.y - 54;
        if (animState.mechanismKind === 'sawmill') {
          cx = pos.x - 19;
          cy = pos.y - 76;
        } else if (animState.mechanismKind === 'forge') {
          cx = pos.x + 12;
          cy = pos.y - 73;
        } else if (animState.mechanismKind === 'smelter') {
          cx = pos.x + 12;
          cy = pos.y - 72;
        } else if (animState.mechanismKind === 'bakery') {
          cx = pos.x + 10;
          cy = pos.y - 74;
        } else if (animState.mechanismKind === 'butcher') {
          cx = pos.x + 8;
          cy = pos.y - 62;
        } else if (animState.mechanismKind === 'residence') {
          cx = pos.x - 7;
          cy = pos.y - 46;
        } else if (b.kind === BuildingType.Castle || b.kind === BuildingType.Fortress) {
          cx = pos.x - 12;
          cy = pos.y - 66;
        }
        this.drawBillowingSmoke(b.x, b.y, cx, cy, 0.44, 0.26 * fade, b.index + 7, 1);
        break;
      }
      case 'breeze_sway': {
        if (animState.mechanismKind === 'mill') {
          const mSp = this.worldPool.acquire(this.sprites.get('anim_mill_sweep_0'));
          mSp.anchor.set(0.5, 0.5);
          mSp.position.set(pos.x - 19, pos.y - 48);
          mSp.scale.set(0.74);
          mSp.rotation = Math.sin(p * Math.PI * 2) * 0.24 * idlePose.side;
          mSp.alpha = 0.28 * fade;
          mSp.zIndex = isoDepth(b.x, b.y, 26);
        } else if (animState.mechanismKind === 'waterworks') {
          const dropP = (p * 1.4) % 1;
          this.fxGfx
            .circle(pos.x + 35, pos.y - 24 + dropP * 10, 1.5)
            .fill({ color: 0xb6eeff, alpha: 0.65 * fade });
          const ripR = 2.8 + dropP * 4.5;
          this.fxGfx.ellipse(pos.x + 35, pos.y - 14, ripR, ripR * 0.48).stroke({
            color: 0xdaf6ff,
            width: 1.1,
            alpha: 0.42 * fade * (1 - dropP),
          });
        } else {
          for (let i = 0; i < 2; i++) {
            const lp = (p + i * 0.35) % 1;
            const lx = pos.x + (-18 + lp * 36) * idlePose.side;
            const ly = pos.y - 34 + Math.sin(lp * Math.PI * 2 + i) * 4 + lp * 12;
            const col = i === 0 ? 0xd8cf7a : 0x9bc46c;
            this.fxGfx.ellipse(lx, ly, 2.0, 1.0).fill({ color: col, alpha: 0.65 * fade });
          }
        }
        break;
      }
      case 'roof_bird': {
        const isTall = b.kind === BuildingType.Castle || b.kind === BuildingType.Fortress;
        const ridgeY = isTall ? pos.y - 68 : animState.mechanismKind === 'mill' ? pos.y - 64 : pos.y - 52;
        const side = idlePose.side;
        let bx = pos.x + side * 6;
        let by = ridgeY;
        let wingF = 0;
        let flipX = side < 0 ? 1 : -1;
        let birdAlpha = 1;

        if (p < 0.22) {
          const ap = p / 0.22;
          bx = pos.x + side * (26 - 20 * ap);
          by = ridgeY - (1 - ap) * 18;
          wingF = Math.floor(t * 10) & 1;
        } else if (p < 0.78) {
          const pp = (p - 0.22) / 0.56;
          const hop = Math.abs(Math.sin(pp * Math.PI * 2));
          bx = pos.x + side * (6 - pp * 8);
          by = ridgeY - hop * 3.5;
          wingF = 0;
          flipX = pp < 0.5 ? -side : side;
        } else {
          const dp = (p - 0.78) / 0.22;
          bx = pos.x - side * (2 + dp * 24);
          by = ridgeY - dp * 20;
          wingF = Math.floor(t * 10) & 1;
          flipX = -side;
          birdAlpha = 1 - dp;
        }

        const birdSp = this.worldPool.acquire(this.sprites.get(`bird_${wingF}`));
        birdSp.anchor.set(0.5, 0.7);
        birdSp.position.set(bx, by);
        birdSp.scale.set(flipX * 0.30, 0.30);
        birdSp.alpha = birdAlpha;
        birdSp.zIndex = isoDepth(b.x, b.y, 27);
        break;
      }
      case 'ember_breathe': {
        let gx = pos.x - 10;
        let gy = pos.y - 12;
        if (animState.mechanismKind === 'forge') {
          gx = pos.x + 13;
          gy = pos.y - 22;
        } else if (animState.mechanismKind === 'smelter') {
          gx = pos.x - 8;
          gy = pos.y - 12;
        } else if (animState.mechanismKind === 'bakery') {
          gx = pos.x - 10;
          gy = pos.y - 10;
        } else if (animState.mechanismKind === 'mine') {
          gx = pos.x + 4;
          gy = pos.y - 27;
        }
        const glSp = this.worldPool.acquire(this.sprites.get('anim_glow_0'));
        glSp.anchor.set(0.5, 0.5);
        glSp.position.set(gx, gy);
        glSp.scale.set(0.52);
        glSp.alpha = 0.20 * fade;
        glSp.zIndex = isoDepth(b.x, b.y, 23);

        for (let i = 0; i < 2; i++) {
          const ep = (p * 1.3 + i * 0.45) % 1;
          this.fxGfx
            .circle(gx + (i === 0 ? -3 : 3), gy - 2 - ep * 9, 1.2)
            .fill({ color: 0xffb454, alpha: 0.55 * fade * (1 - ep) });
        }
        break;
      }
      case 'courtyard_flutter': {
        if (animState.mechanismKind === 'waterworks') {
          const rp = (p * 1.5) % 1;
          this.fxGfx.ellipse(pos.x + 35, pos.y - 14, 3 + rp * 7, 1.5 + rp * 3.5).stroke({
            color: 0xd4f4ff,
            width: 1.1,
            alpha: 0.34 * fade * (1 - rp),
          });
        } else if (animState.mechanismKind === 'fisherman') {
          const rp = (p * 1.5) % 1;
          for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1], [1, 1], [-1, 1]]) {
            const wt = loop.map.get(b.x + dx, b.y + dy);
            if (wt && isWater(wt.terrain)) {
              const wPos = tileToIso(b.x + dx, b.y + dy, 0);
              this.fxGfx.ellipse(wPos.x, wPos.y, 3 + rp * 8, 1.5 + rp * 4).stroke({
                color: 0xd4f4ff,
                width: 1.1,
                alpha: 0.34 * fade * (1 - rp),
              });
              break;
            }
          }
        } else {
          const bfF = Math.floor(t * 7 + b.index) & 1;
          const bfSp = this.worldPool.acquire(this.sprites.get(`butterfly_${bfF}`));
          bfSp.anchor.set(0.5, 0.7);
          const fx = pos.x + Math.sin(p * Math.PI * 2) * 18 * idlePose.side;
          const fy = pos.y - 24 + Math.sin(p * Math.PI * 4) * 6 - fade * 6;
          bfSp.position.set(fx, fy);
          bfSp.scale.set((Math.cos(p * Math.PI * 2) < 0 ? -1 : 1) * 0.26, 0.26);
          bfSp.alpha = Math.min(1, fade * 1.35);
          bfSp.zIndex = isoDepth(b.x, b.y, 27);
        }
        break;
      }
    }
  }

  private drawBillowingSmoke(
    bx: number,
    by: number,
    cx: number,
    cy: number,
    baseScale: number,
    maxAlpha: number,
    seed: number,
    puffs = 3,
  ): void {
    const t = this.wallElapsed;
    const spinDir = seed % 2 === 0 ? 1 : -1;
    for (let i = 0; i < puffs; i++) {
      const p = (t * 0.42 + i / puffs + seed * 0.17) % 1;
      const smSp = this.worldPool.acquire(this.sprites.get('anim_smoke_0'));
      smSp.anchor.set(0.5, 0.72);
      smSp.position.set(cx + p * 9 + Math.sin(t * 1.9 + i * 1.7 + seed) * 2.5, cy - p * 24);
      smSp.scale.set(baseScale * (0.62 + p * 0.85));
      smSp.rotation = spinDir * (p * 1.35 + seed * 0.35 + i * 0.9);
      smSp.alpha = maxAlpha * Math.sin(p * Math.PI);
      smSp.zIndex = isoDepth(bx, by, 25 + i * 0.1);
    }
  }

  private drawRisingSteam(
    bx: number,
    by: number,
    cx: number,
    cy: number,
    baseScale: number,
    maxAlpha: number,
    seed: number,
    puffs = 2,
  ): void {
    const t = this.wallElapsed;
    const spinDir = seed % 2 === 0 ? -1 : 1;
    for (let i = 0; i < puffs; i++) {
      const p = (t * 0.56 + i / puffs + seed * 0.23) % 1;
      const stSp = this.worldPool.acquire(this.sprites.get('anim_steam_0'));
      stSp.anchor.set(0.5, 0.75);
      stSp.position.set(cx + Math.sin(t * 2.4 + i * 2.1 + seed) * 2.0, cy - p * 12);
      stSp.scale.set(baseScale * (0.72 + p * 0.65));
      stSp.rotation = spinDir * (p * 0.9 + seed * 0.2);
      stSp.alpha = maxAlpha * Math.sin(p * Math.PI);
      stSp.zIndex = isoDepth(bx, by, 24 + i * 0.05);
    }
  }

  private drawFlickerGlow(
    bx: number,
    by: number,
    gx: number,
    gy: number,
    baseScale: number,
    baseAlpha: number,
    seed: number,
    tint = 0xffffff,
    zBias = 23,
  ): void {
    const t = this.wallElapsed;
    const flick = Math.sin(t * 7.8 + seed) * 0.6 + Math.cos(t * 13.4 + seed * 1.7) * 0.4;
    const glSp = this.worldPool.acquire(this.sprites.get('anim_glow_0'));
    glSp.anchor.set(0.5, 0.5);
    glSp.position.set(gx, gy);
    glSp.scale.set(baseScale * (1 + flick * 0.09));
    glSp.tint = tint;
    glSp.alpha = Math.max(0.05, Math.min(1, baseAlpha + flick * 0.10));
    glSp.zIndex = isoDepth(bx, by, zBias);
  }

  /**
   * Render charming classic Settlers IV idle vignette props layered cleanly with the settler:
   * chewing gum (inflating pink bubble + pop burst), reading a miniature book (turning pages),
   * rope jumping (spinning 3D jump rope arc), whistling (floating musical notes), loitering
   * (kicked bouncing pebble), wiping brow (sweat droplet), stretching sigh, and gear glint.
   */
  private renderSettlerIdleVignette(
    pos: { x: number; y: number },
    pose: UnitVisualPose,
    unitId: number,
  ): void {
    const dir = pose.facingFlip ? -1 : 1;
    const p = pose.idleProgress;
    const spec = getSettlerRoleSpec(pose.role);
    const bodyY = pos.y + pose.bobY * UNIT_WORLD_SCALE;
    const mouthX = pos.x + dir * spec.mouthOffsetPx.x;
    const mouthY = bodyY + spec.mouthOffsetPx.y;

    switch (pose.idleFx) {
      case 'bubblegum': {
        if (pose.backFacing) return;
        if (p >= 0.24 && p < 0.78) {
          // Inflate translucent pink bubblegum balloon right from the settler's mouth
          const inflate = Math.min(1, (p - 0.24) / 0.50);
          const wobble = Math.sin(p * Math.PI * 12) * 0.18;
          const r = 0.8 + inflate * 2.9 + wobble;
          const bx = mouthX + dir * (r * 0.85);
          const by = mouthY + 0.4;
          this.fxGfx
            .circle(bx, by, r)
            .fill({ color: 0xf78fb8, alpha: 0.82 })
            .stroke({ color: 0xd94f86, width: 0.75, alpha: 0.85 });
          // Glossy specular highlight dot
          this.fxGfx.circle(bx - r * 0.32, by - r * 0.32, Math.max(0.5, r * 0.28)).fill({
            color: 0xffeef6,
            alpha: 0.9,
          });
        } else if (p >= 0.78 && p < 0.92) {
          // POP! Tiny pink radial starburst
          const popT = (p - 0.78) / 0.14;
          const bx = mouthX + dir * 2.6;
          const by = mouthY + 0.4;
          const rad = 2.2 + popT * 3.8;
          const alpha = (1 - popT) * 0.9;
          for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI * 2 + 0.3;
            this.fxGfx
              .moveTo(bx + Math.cos(a) * (rad * 0.45), by + Math.sin(a) * (rad * 0.45))
              .lineTo(bx + Math.cos(a) * rad, by + Math.sin(a) * rad)
              .stroke({ color: 0xffa6ca, width: 1.0, alpha });
          }
        }
        break;
      }
      case 'book': {
        // Miniature leather-bound open book held in front of chest with fluttering page turn
        const fade = Math.min(1, p / 0.12) * Math.min(1, (1 - p) / 0.12);
        if (fade <= 0.05) return;
        const bx = pos.x + dir * (spec.handOffsetPx.x + 1.0);
        const by = bodyY + spec.handOffsetPx.y + 0.5;
        // Brown leather binding spine & covers
        this.fxGfx
          .poly([bx - 5.2, by - 1.2, bx, by + 0.4, bx + 5.2, by - 1.2, bx + 4.8, by + 3.2, bx, by + 4.6, bx - 4.8, by + 3.2])
          .fill({ color: 0x6b3e22, alpha: 0.94 * fade })
          .stroke({ color: 0x2c190c, width: 0.75, alpha: 0.85 * fade });
        // Cream open left & right pages
        this.fxGfx
          .poly([bx - 4.4, by - 0.9, bx - 0.3, by + 0.4, bx - 0.3, by + 3.7, bx - 4.2, by + 2.4])
          .fill({ color: 0xf7edd2, alpha: 0.96 * fade });
        this.fxGfx
          .poly([bx + 0.3, by + 0.4, bx + 4.4, by - 0.9, bx + 4.2, by + 2.4, bx + 0.3, by + 3.7])
          .fill({ color: 0xefe2be, alpha: 0.96 * fade });
        // Subtle animated flipping page leaf around p = 0.45..0.62
        if (p > 0.42 && p < 0.62) {
          const ft = (p - 0.42) / 0.20;
          const leafX = bx + (1 - ft * 2) * 3.8;
          const leafTopY = by - 2.2 - Math.sin(ft * Math.PI) * 1.8;
          this.fxGfx
            .moveTo(bx, by + 3.4)
            .lineTo(leafX, leafTopY)
            .lineTo(leafX, leafTopY + 3.0)
            .stroke({ color: 0xfff8e4, width: 1.1, alpha: 0.92 * fade });
        }
        break;
      }
      case 'jumprope': {
        // Spinning 3D jump rope arc synced with the 4 rhythmic skips
        const fade = Math.min(1, p / 0.12) * Math.min(1, (1 - p) / 0.12);
        if (fade <= 0.05) return;
        const activeStart = 0.12;
        const activeEnd = 0.88;
        const skips = 4;
        const phase =
          p >= activeStart && p <= activeEnd
            ? ((p - activeStart) / (activeEnd - activeStart)) * skips * Math.PI * 2
            : 0;
        const handL_X = pos.x - 6.8;
        const handR_X = pos.x + 6.8;
        const handY = bodyY - 9.2;
        // Apex swings smoothly from overhead (y - 26) down underneath boots (y + 3.2)
        const sinP = Math.sin(phase);
        const ropeApexY = pos.y - 10.5 + sinP * 14.5;
        const ropeAlpha = (sinP >= -0.1 ? 0.85 : 0.42) * fade;
        this.fxGfx
          .moveTo(handL_X, handY)
          .quadraticCurveTo(pos.x, ropeApexY, handR_X, handY)
          .stroke({ color: 0xd9b87a, width: 1.15, alpha: ropeAlpha });
        // Tiny wooden rope handles in hands
        this.fxGfx
          .circle(handL_X, handY, 0.9)
          .circle(handR_X, handY, 0.9)
          .fill({ color: 0x7c4a24, alpha: 0.9 * fade });
        break;
      }
      case 'whistle': {
        // Two cheerful golden-ivory musical notes floating lazily upward from the mouth
        for (let n = 0; n < 2; n++) {
          const np = (p * 1.45 + n * 0.48) % 1;
          if (p < 0.08 + n * 0.14 || p > 0.94) continue;
          const noteAlpha = Math.sin(np * Math.PI) * 0.92;
          const nx = mouthX + dir * (2.5 + np * 5.2) + Math.sin(np * Math.PI * 2 + unitId + n) * 1.8;
          const ny = mouthY - 2.0 - np * 13.5;
          const col = n === 0 ? 0xffe478 : 0xfff6d2;
          // Notehead + stem + curved eighth-note flag
          this.fxGfx.ellipse(nx, ny, 1.35, 1.0).fill({ color: col, alpha: noteAlpha });
          this.fxGfx
            .moveTo(nx + 1.1, ny)
            .lineTo(nx + 1.1, ny - 4.2)
            .lineTo(nx + 3.0, ny - 3.0)
            .stroke({ color: col, width: 0.95, alpha: noteAlpha });
        }
        break;
      }
      case 'pebble': {
        // Casual boot-kick sending a tiny pebble bouncing across the grass
        if (p >= 0.36 && p <= 0.84) {
          const kp = (p - 0.36) / 0.48;
          // Two decreasing parabolic bounces
          const bounce =
            kp < 0.62
              ? Math.sin((kp / 0.62) * Math.PI) * 3.8
              : Math.sin(((kp - 0.62) / 0.38) * Math.PI) * 1.4;
          const px = pos.x + dir * (2.5 + kp * 13.5);
          const py = pos.y + 1.2 - bounce;
          const alpha = Math.min(1, (1 - kp) * 2.2) * 0.88;
          this.fxGfx.circle(px, py, 1.15).fill({ color: 0x8d887e, alpha });
        }
        break;
      }
      case 'sweat': {
        // Glistening sweat droplet arcing off the forehead
        const st = Math.max(0, Math.min(1, (p - 0.32) / 0.46));
        const sx = mouthX + dir * (2.2 + st * 4.5);
        const sy = mouthY - 3.5 + st * st * 6.5 - st * 1.5;
        this.fxGfx
          .circle(sx, sy, 1.15)
          .fill({ color: 0xbce6ff, alpha: (1 - st) * 0.88 });
        break;
      }
      case 'sigh': {
        const st = Math.max(0, Math.min(1, (p - 0.42) / 0.26));
        const sx = mouthX + dir * (1.8 + st * 2.5);
        const sy = mouthY - 1.5 - st * 2.8;
        this.fxGfx.circle(sx, sy, 1.2 + st * 0.7).fill({ color: 0xf7f2de, alpha: (1 - st) * 0.45 });
        break;
      }
      case 'glint': {
        const gt = Math.sin(Math.max(0, Math.min(1, (p - 0.30) / 0.40)) * Math.PI);
        const gx = pos.x + dir * 4.5;
        const gy = bodyY - 10;
        const arm = 1.9 * gt;
        if (arm > 0.25) {
          this.fxGfx
            .moveTo(gx - arm, gy)
            .lineTo(gx + arm, gy)
            .moveTo(gx, gy - arm)
            .lineTo(gx, gy + arm)
            .stroke({ color: 0xfff6d2, width: 1.1, alpha: 0.88 * gt });
        }
        break;
      }
      default:
        break;
    }
  }

  private drawToolGlintArc(x: number, y: number, flip: boolean, color: number, frameIdx: number): void {
    const sweep = frameIdx === 1 ? 0.9 : 1.0;
    const dir = flip ? -1 : 1;
    this.fxGfx
      .moveTo(x - dir * 3.8, y - 5.5 * sweep)
      .quadraticCurveTo(x + dir * 4.5, y - 1.2, x + dir * 1.4, y + 5.0)
      .stroke({ color, width: 1.6, alpha: 0.78 });
  }

  private renderEffects(loop: GameLoop, hf: IsoTerrainHeightfield, overlay: RenderOverlayState): void {
    // Ground footstep dust motes
    for (const mote of this.footDust) {
      const p = Math.min(1, mote.age / mote.maxAge);
      this.fxGfx.circle(mote.x, mote.y - p * 3.0, 0.9 + p * 1.0).fill({
        color: mote.color,
        alpha: 0.42 * (1 - p),
      });
    }

    // Player-colored rising & fading death mist for fallen combat soldiers
    for (const mist of overlay.deathMists ?? []) {
      const mt = loop.map.get(Math.round(mist.x), Math.round(mist.y));
      const visible =
        loop.state.showFullMap ||
        (mt?.visibility ?? 0) > 0 ||
        loop.diplomacy.areAllies(loop.localPlayerId, mist.ownerId);
      if (!visible) continue;

      const elev = hf.getElevationAt(mist.x, mist.y);
      const pos = tileToIso(mist.x, mist.y, elev);
      const baseCol = getPlayerColor(mist.ownerId).num;
      const g = mist.age / Math.max(0.01, mist.duration);

      if (g > 0 && g < 0.5) {
        const hp = g / 0.5;
        const gSp = this.worldPool.acquire(this.sprites.get('anim_smoke_0'));
        gSp.anchor.set(0.5, 0.68);
        gSp.position.set(pos.x, pos.y - 2 - hp * 6);
        gSp.scale.set(2.1 + hp * 1.5, 0.95 + hp * 0.65);
        gSp.tint = mixRgbHex(baseCol, 0xffffff, 0.12);
        gSp.alpha = 0.72 * Math.min(1, hp / 0.15) * (1 - hp);
        gSp.zIndex = isoDepth(mist.x, mist.y, 31.5);
      }

      const puffs = computeDeathMistPuffs(mist.age, mist.duration, mist.seed);
      for (let i = 0; i < puffs.length; i++) {
        const puff = puffs[i];
        const sp = this.worldPool.acquire(
          this.sprites.get(puff.sprite === 'smoke' ? 'anim_smoke_0' : 'anim_steam_0'),
        );
        sp.anchor.set(0.5, puff.sprite === 'smoke' ? 0.68 : 0.66);
        sp.position.set(pos.x + puff.offsetX, pos.y + puff.offsetY);
        sp.scale.set(puff.scale);
        sp.rotation = puff.rotationRad;
        sp.tint = mixRgbHex(baseCol, 0xffffff, puff.highlightMix);
        sp.alpha = puff.alpha;
        sp.zIndex = isoDepth(mist.x, mist.y, 32 + i * 0.15);
      }
    }

    // Falling timber trees felled by woodcutters
    for (const ft of overlay.fallingTrees ?? []) {
      const ix = Math.round(ft.x);
      const iy = Math.round(ft.y);
      const elev = hf.getElevationAt(ft.x, ft.y);
      const pos = tileToIso(ft.x, ft.y, elev);
      const { angleRad, alpha, impactProgress } = computeFallingTreePose(ft.age, ft.duration);
      const treeKind = ft.kind ?? getForestTreeInfo(ix, iy)?.kind ?? 'oak';
      const sp = this.worldPool.acquire(this.sprites.get(`${treeKind}_0`));
      sp.anchor.set(0.5, 0.87);
      sp.position.set(pos.x, pos.y);
      sp.rotation = ft.dir * angleRad;
      sp.alpha = alpha;
      sp.zIndex = isoDepth(ft.x, ft.y, 24);
      if (impactProgress > 0) {
        const dustR = 6 + impactProgress * 20;
        this.fxGfx.ellipse(pos.x + ft.dir * 26, pos.y + 4, dustR, dustR * 0.45).fill({
          color: 0xd4c8a2,
          alpha: 0.45 * (1 - impactProgress),
        });
      }
    }

    // Elastic sprouting saplings planted by foresters
    for (const sap of overlay.plantedSaplings ?? []) {
      const elev = hf.getElevationAt(sap.x, sap.y);
      const pos = tileToIso(sap.x, sap.y, elev);
      const sc = computeSproutSaplingScale(sap.age, sap.duration);
      const sp = this.worldPool.acquire(this.sprites.get('sapling'));
      sp.anchor.set(0.5, 0.8);
      sp.position.set(pos.x, pos.y);
      sp.scale.set(sc);
      sp.zIndex = isoDepth(sap.x, sap.y, 18);
      const p = Math.min(1, sap.age / Math.max(0.01, sap.duration));
      this.fxGfx.circle(pos.x, pos.y - 12 - p * 10, 2.2).fill({ color: 0x8ef588, alpha: (1 - p) * 0.85 });
    }

    // Wood/stone/grain/produce particle bursts
    for (const wb of overlay.workBursts ?? []) {
      const p = Math.min(1, wb.age / Math.max(0.01, wb.duration));
      const elev = hf.getElevationAt(wb.x, wb.y);
      const pos = tileToIso(wb.x, wb.y, elev);
      const col =
        wb.kind === 'produce'
          ? 0xffea75
          : wb.kind === 'stone'
            ? 0xd8dce4
            : wb.kind === 'grain'
              ? 0xf4d862
              : 0xdca862;
      const count = wb.kind === 'produce' ? 6 : 4;
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2 + wb.x;
        const spread = wb.kind === 'produce' ? 14 : 11;
        const bx = pos.x + Math.cos(ang) * spread * p;
        const by = pos.y - 16 - (wb.kind === 'produce' ? p * 22 : Math.sin(p * Math.PI) * 11) + Math.sin(ang) * 4 * p;
        this.fxGfx.circle(bx, by, 2.2 - p * 0.8).fill({ color: col, alpha: 1 - p });
      }
    }

    for (const fx of overlay.groundMarkers) {
      const t = Math.min(1, fx.age / 0.7);
      const elev = hf.getElevationAt(fx.x, fx.y);
      const pos = tileToIso(fx.x, fx.y, elev);
      const r = 8 + t * 18;
      this.fxGfx.ellipse(pos.x, pos.y, r, r * 0.5).stroke({ color: fx.color, width: 2.5, alpha: 1 - t });
    }

    for (const ar of overlay.arrows) {
      const dur = Math.max(0.05, ar.duration);
      const t = Math.min(1, ar.age / dur);
      const p1 = tileToIso(ar.fromX, ar.fromY, hf.getElevationAt(ar.fromX, ar.fromY));
      const p2 = tileToIso(ar.toX, ar.toY, hf.getElevationAt(ar.toX, ar.toY));
      const startOffY = ar.elevated ? -30 : -10;
      const arcH = ar.elevated ? 40 : 34;
      const y1 = p1.y + startOffY;
      const y2 = p2.y - 8;
      const ax = p1.x + (p2.x - p1.x) * t;
      const ay = y1 + (y2 - y1) * t - Math.sin(t * Math.PI) * arcH;
      // Tangent vector from derivative of the parabola
      const dx = p2.x - p1.x;
      const dy = (y2 - y1) - Math.cos(t * Math.PI) * Math.PI * arcH;
      const len = Math.max(1e-3, Math.hypot(dx, dy));
      const ux = dx / len;
      const uy = dy / len;
      const tailX = ax - ux * 11;
      const tailY = ay - uy * 11;
      const tipX = ax + ux * 3.5;
      const tipY = ay + uy * 3.5;
      if (ar.isCrit) {
        this.fxGfx
          .moveTo(tailX, tailY)
          .lineTo(tipX, tipY)
          .stroke({ color: 0xffcf40, width: 4.5, alpha: 0.45 });
        this.fxGfx.circle(ax, ay, 4.2).fill({ color: 0xffe67a, alpha: 0.45 });
      }
      // Subtle dark outline shaft for crisp readability over grass/towers
      this.fxGfx
        .moveTo(tailX, tailY)
        .lineTo(tipX, tipY)
        .stroke({ color: 0x3b2814, width: 2.2, alpha: 0.92 });
      this.fxGfx
        .moveTo(tailX, tailY)
        .lineTo(ax, ay)
        .stroke({ color: ar.isCrit ? 0xffe07a : 0xcfa46a, width: 1.3, alpha: 0.98 });
      // White fletching feathers at tail
      const nx = -uy;
      const ny = ux;
      this.fxGfx
        .moveTo(tailX - nx * 2.2, tailY - ny * 2.2)
        .lineTo(tailX + ux * 2.5, tailY + uy * 2.5)
        .lineTo(tailX + nx * 2.2, tailY + ny * 2.2)
        .stroke({ color: ar.isCrit ? 0xffef9f : 0xf4f1e6, width: 1.2, alpha: 0.92 });
      // Bright steel/gold arrowhead tip
      this.fxGfx.circle(tipX, tipY, ar.isCrit ? 2.1 : 1.65).fill({
        color: ar.isCrit ? 0xfff3a8 : 0xeef4fa,
      });
    }

    for (const ping of overlay.pings) {
      const elev = hf.getElevationAt(ping.x, ping.y);
      const pos = tileToIso(ping.x, ping.y, elev);
      const pulse = (ping.age * 2.2) % 1;
      const col = ping.intent
        ? PING_INTENT_COLORS[ping.intent] ?? getPlayerColor(ping.ownerId).num
        : getPlayerColor(ping.ownerId).num;
      // Soft steady halo on ground
      this.fxGfx.ellipse(pos.x, pos.y, 18, 9).fill({ color: col, alpha: 0.18 });
      // Primary pulsing ring
      this.fxGfx.ellipse(pos.x, pos.y, 12 + pulse * 30, 6 + pulse * 15).stroke({
        color: col,
        width: 3,
        alpha: 1 - pulse,
      });
      // Second staggered pulse ring for high-urgency attack/defend alerts
      if (ping.intent === 'attack' || ping.intent === 'defend') {
        const pulse2 = (ping.age * 2.2 + 0.5) % 1;
        this.fxGfx.ellipse(pos.x, pos.y, 12 + pulse2 * 30, 6 + pulse2 * 15).stroke({
          color: col,
          width: 2.2,
          alpha: (1 - pulse2) * 0.85,
        });
      }
      const bSp = this.helpPool.acquire(this.sprites.get('ping_beacon'));
      bSp.anchor.set(0.5, 0.5);
      bSp.position.set(pos.x, pos.y - 16 - Math.sin(ping.age * 7) * 4);
      bSp.tint = col;
    }
  }

  private renderBuildingUnderConstruction(
    b: GameLoop['economy']['buildings'][number],
    pos: { x: number; y: number },
    loop: GameLoop,
    seatNation: BuildingSpriteNation,
    animState: BuildingAnimState,
    visible: boolean,
  ): void {
    this.doorVisualOpen.set(b.index, 0);

    const bKey = this.sprites.buildingKey(b.kind, seatNation);
    const sil = getBuildingSilhouette(bKey);
    const site = loop.constructionManager.sites.get(b.index);
    const vis = computeConstructionVisuals(
      sil,
      b.constructionProgress,
      site?.phase,
      site?.diggingProgress,
    );

    // 1. Scaled ground excavation pad (`construct_0`) matching this building's footprint width
    if (vis.groundPadAlpha > 0.02) {
      const padSp = this.worldPool.acquire(this.sprites.get('construct_0'));
      padSp.anchor.set(0.5, 0.78);
      padSp.position.set(pos.x, pos.y);
      padSp.scale.set(vis.groundPadScaleX, vis.groundPadScaleY);
      padSp.alpha = vis.groundPadAlpha;
      padSp.tint = visible ? 0xffffff : 0x9aa8b8;
      padSp.zIndex = isoDepth(b.x, b.y, 20.4);
    }

    // 2. Faint architectural silhouette blueprint using the target building's own finished sprite
    const targetTex = this.sprites.get(bKey);
    if (vis.blueprintAlpha > 0.02 && targetTex !== Texture.EMPTY) {
      const ghostSp = this.worldPool.acquire(targetTex);
      ghostSp.anchor.set(0.5, 0.78);
      ghostSp.position.set(pos.x, pos.y);
      ghostSp.alpha = vis.blueprintAlpha;
      ghostSp.tint = visible ? 0x9fc4ea : 0x6b829c;
      ghostSp.zIndex = isoDepth(b.x, b.y, 20.7);
    }

    // 3. Bottom-up progressive masonry/roof slice of the finished building
    if (vis.revealFrac > 0.005) {
      const sliceTex = this.sprites.buildingConstructionSlice(bKey, vis.cropTopPx);
      if (sliceTex !== Texture.EMPTY) {
        const bSp = this.worldPool.acquire(sliceTex);
        bSp.anchor.set(0.5, 0.78);
        bSp.position.set(pos.x, pos.y);
        bSp.tint = visible ? vis.builtTint : 0x9aa8b8;
        bSp.zIndex = isoDepth(b.x, b.y, 21);
      }
    }

    // 4. Delivered construction materials (planks / stone crates) stacked around the perimeter
    if (site) {
      let colIdx = 0;
      const consumeFactor =
        site.phase === 'materials' || site.phase === 'digging'
          ? 1
          : Math.max(0, 1 - b.constructionProgress / 0.85);
      for (const req of site.requiredMaterials) {
        const delivered = site.deliveredMaterials[req.resource] ?? 0;
        const shown = Math.min(4, Math.ceil(delivered * consumeFactor));
        if (shown <= 0) continue;
        const sideX =
          req.resource === ResourceType.Planks ? vis.baseLeftX * 0.58 : vis.baseRightX * 0.58;
        const stackX = pos.x + sideX + (colIdx % 2 === 0 ? -4 : 4);
        const stackY = pos.y + vis.baseRelY * 0.22 + 4;
        for (let i = 0; i < shown; i++) {
          const wSp = this.worldPool.acquire(this.sprites.get(this.sprites.wareKey(req.resource)));
          wSp.anchor.set(0.5, 0.7);
          wSp.position.set(stackX + (i % 2) * 3.5, stackY - Math.floor(i / 2) * 3.5);
          wSp.scale.set(GROUND_WARE_SCALE);
          wSp.tint = visible ? 0xffffff : 0x9aa8b8;
          wSp.zIndex = isoDepth(b.x, b.y, 21.3);
        }
        colIdx++;
      }
    }

    // 5. Silhouette-fitted survey stakes, scaffolding poles, deck, ladder & active crest / roof rafters
    const sGfx = this.doorPool.acquire();
    sGfx.zIndex = isoDepth(b.x, b.y, 21.5);
    const timberCol = visible ? 0x8b5d33 : 0x5c4024;
    const timberLight = visible ? 0xba8852 : 0x7c5b37;
    const timberDark = visible ? 0x4b2f19 : 0x332012;
    const masonryCol = visible ? 0xb8ad9c : 0x7b7469;

    const baseY = pos.y + vis.baseRelY * 0.28 + 3;
    if (vis.groundPadAlpha > 0.15) {
      const stakePts: Array<[number, number]> = [
        [pos.x + vis.baseLeftX * 0.85, baseY - 3],
        [pos.x, baseY + 5],
        [pos.x + vis.baseRightX * 0.85, baseY - 3],
      ];
      sGfx
        .moveTo(stakePts[0][0], stakePts[0][1] - 4)
        .lineTo(stakePts[1][0], stakePts[1][1] - 4)
        .lineTo(stakePts[2][0], stakePts[2][1] - 4)
        .stroke({ color: 0xe3cc97, width: 0.9, alpha: 0.55 * vis.groundPadAlpha });
      for (const [sx, sy] of stakePts) {
        sGfx
          .rect(sx - 1, sy - 6, 2, 7)
          .fill({ color: timberDark, alpha: 0.9 * vis.groundPadAlpha });
        sGfx
          .rect(sx - 0.8, sy - 6.5, 1.6, 1.5)
          .fill({ color: timberLight, alpha: 0.9 * vis.groundPadAlpha });
      }
    }

    const deckY = pos.y + vis.buildLineRelY;
    const deckL = pos.x + vis.activeLeftX - 3;
    const deckR = pos.x + vis.activeRightX + 3;
    if (vis.scaffoldAlpha > 0.03) {
      const sa = vis.scaffoldAlpha;
      const f0 = 0.08;
      const f1 = Math.min(0.88, Math.max(0.28, vis.revealFrac + 0.16));
      const tiers = 3;
      const leftPts: Array<{ x: number; y: number }> = [];
      const rightPts: Array<{ x: number; y: number }> = [];
      for (let i = 0; i <= tiers; i++) {
        const f = f0 + ((f1 - f0) * i) / tiers;
        const sp = sampleSilhouetteSpan(sil, f);
        leftPts.push({ x: pos.x + sp.leftX - 2.5, y: pos.y + sp.relY });
        rightPts.push({ x: pos.x + sp.rightX + 2.5, y: pos.y + sp.relY });
      }

      for (let i = 0; i < tiers; i++) {
        sGfx
          .moveTo(leftPts[i].x, leftPts[i].y)
          .lineTo(leftPts[i + 1].x, leftPts[i + 1].y)
          .moveTo(rightPts[i].x, rightPts[i].y)
          .lineTo(rightPts[i + 1].x, rightPts[i + 1].y)
          .stroke({ color: timberCol, width: 1.9, alpha: 0.92 * sa });
        if (i < tiers - 1) {
          sGfx
            .moveTo(leftPts[i].x, leftPts[i].y)
            .lineTo(rightPts[i + 1].x, rightPts[i + 1].y)
            .stroke({ color: timberDark, width: 0.9, alpha: 0.42 * sa });
        }
        sGfx
          .moveTo(leftPts[i + 1].x, leftPts[i + 1].y)
          .lineTo(rightPts[i + 1].x, rightPts[i + 1].y)
          .stroke({ color: timberLight, width: 1.25, alpha: 0.72 * sa });
      }

      // Active plank deck & leaning front ladder
      sGfx
        .roundRect(deckL, deckY - 1.2, Math.max(8, deckR - deckL), 2.8, 1)
        .fill({ color: timberLight, alpha: 0.88 * sa })
        .stroke({ color: timberDark, width: 0.8, alpha: 0.78 * sa });

      const ladBX = pos.x + vis.baseRightX * 0.48;
      const ladBY = baseY + 1;
      const ladTX = pos.x + vis.activeRightX * 0.44;
      const ladTY = deckY - 1;
      const ladOff = 3.2;
      sGfx
        .moveTo(ladBX - ladOff, ladBY)
        .lineTo(ladTX - ladOff, ladTY)
        .moveTo(ladBX + ladOff, ladBY)
        .lineTo(ladTX + ladOff, ladTY)
        .stroke({ color: timberCol, width: 1.35, alpha: 0.92 * sa });
      const rungs = 5;
      for (let r = 1; r <= rungs; r++) {
        const rt = r / (rungs + 1);
        const rx = ladBX + (ladTX - ladBX) * rt;
        const ry = ladBY + (ladTY - ladBY) * rt;
        sGfx
          .moveTo(rx - ladOff, ry)
          .lineTo(rx + ladOff, ry)
          .stroke({ color: timberLight, width: 1.0, alpha: 0.88 * sa });
      }

      if (!vis.roofPhase && vis.revealFrac > 0.04) {
        const spanW = Math.max(10, vis.activeRightX - vis.activeLeftX);
        const blocks = Math.max(3, Math.min(7, Math.floor(spanW / 14)));
        const stepW = spanW / blocks;
        for (let bi = 0; bi < blocks; bi++) {
          if ((bi + b.index) % 2 === 0) continue;
          const bx = pos.x + vis.activeLeftX + bi * stepW + 1;
          const bw = Math.max(4, stepW - 2.5);
          sGfx
            .rect(bx, deckY - 3.6, bw, 3.2)
            .fill({ color: masonryCol, alpha: 0.9 * sa })
            .stroke({ color: timberDark, width: 0.7, alpha: 0.65 * sa });
        }
      } else if (vis.roofPhase && vis.revealFrac < 0.97) {
        const peakSpan = sampleSilhouetteSpan(sil, 0.96);
        const peakX = pos.x + (peakSpan.leftX + peakSpan.rightX) * 0.5;
        const peakY = pos.y + vis.peakRelY;
        sGfx
          .moveTo(deckL + 2, deckY)
          .lineTo(peakX, peakY)
          .lineTo(deckR - 2, deckY)
          .stroke({ color: timberLight, width: 1.75, alpha: 0.92 * sa });
        for (const frac of [0.33, 0.67]) {
          const rx = deckL + 2 + (deckR - deckL - 4) * frac;
          sGfx
            .moveTo(rx, deckY)
            .lineTo(peakX, peakY)
            .stroke({ color: timberCol, width: 1.15, alpha: 0.78 * sa });
        }
        sGfx
          .moveTo((deckL + 2 + peakX) * 0.5, (deckY + peakY) * 0.5)
          .lineTo((deckR - 2 + peakX) * 0.5, (deckY + peakY) * 0.5)
          .stroke({ color: timberLight, width: 1.15, alpha: 0.8 * sa });
      }
    }

    // 6. Active site dust / hammer sparks + peak-aligned progress bar
    const isBuildPaused = Boolean(b.constructionPaused);
    if (!isBuildPaused && animState.isProducing) {
      const midActiveX = pos.x + (vis.activeLeftX + vis.activeRightX) * 0.5;
      if (vis.stage === 'digging') {
        this.drawWorkshopFleck(
          midActiveX + Math.sin(this.simElapsed * 6 + b.index) * 8,
          pos.y + 1,
          0xc4b08b,
          b.index,
        );
      } else {
        this.drawWorkshopFleck(
          midActiveX + Math.cos(this.simElapsed * 5.5 + b.index) * 8,
          deckY - 1,
          0xf7d26c,
          b.index,
        );
      }
    }

    const barW = 36;
    const barX = pos.x - barW / 2;
    const barY = pos.y + Math.min(-34, vis.peakRelY - 8);
    if (isBuildPaused) {
      const pillW = 14;
      const pillH = 12;
      const pillX = pos.x - pillW / 2;
      const pillY = barY - pillH - 2;
      this.fxGfx
        .roundRect(pillX, pillY, pillW, pillH, 3)
        .fill({ color: 0x151a20, alpha: 0.9 })
        .stroke({ color: 0x8e99a6, width: 1, alpha: 0.9 });
      this.fxGfx
        .roundRect(pillX + 4, pillY + 3, 2, 6, 0.8)
        .fill({ color: 0xf4c44e });
      this.fxGfx
        .roundRect(pillX + 8, pillY + 3, 2, 6, 0.8)
        .fill({ color: 0xf4c44e });
    }
    this.fxGfx.roundRect(barX, barY, barW, 5, 2).fill({ color: 0x151a20, alpha: 0.85 });
    this.fxGfx
      .roundRect(barX + 1, barY + 1, Math.max(2, (barW - 2) * b.constructionProgress), 3, 1.5)
      .fill({ color: isBuildPaused ? 0x8e99a6 : 0xf4c44e });
  }

  private drawIsoDiamond(
    g: Graphics,
    cx: number,
    cy: number,
    fillColor: number,
    fillAlpha: number,
    strokeColor?: number,
    strokeWidth = 1,
    strokeAlpha = 0.9,
  ): void {
    g.poly([
      cx, cy - ISO_HALF_H,
      cx + ISO_HALF_W, cy,
      cx, cy + ISO_HALF_H,
      cx - ISO_HALF_W, cy,
    ]).fill({ color: fillColor, alpha: fillAlpha });
    if (strokeColor !== undefined) {
      g.stroke({ color: strokeColor, width: strokeWidth, alpha: strokeAlpha });
    }
  }

  private renderRoundedTerritoryBorders(
    map: GameLoop['map'],
    hf: IsoTerrainHeightfield,
    bounds: { minX: number; maxX: number; minY: number; maxY: number },
    showFullMap: boolean,
  ): void {
    const rounded = getRoundedTerritoryBorders(map);
    const minBx = bounds.minX - 2;
    const maxBx = bounds.maxX + 2;
    const minBy = bounds.minY - 2;
    const maxBy = bounds.maxY + 2;

    for (const contour of rounded.contours) {
      const pCol = getPlayerColor(contour.ownerId).num;
      const pts = contour.points;
      if (pts.length < 2) continue;

      const visibleFlags = pts.map((p) => {
        const tx = Math.round(p.wx);
        const ty = Math.round(p.wy);
        if (tx < minBx || tx > maxBx || ty < minBy || ty > maxBy) return false;
        return showFullMap || map.isExplored(tx, ty);
      });

      const strokeRun = (run: Array<{ x: number; y: number }>, close: boolean): void => {
        if (run.length < 2) return;
        this.borderGfx.moveTo(run[0].x, run[0].y);
        for (let i = 1; i < run.length; i++) {
          this.borderGfx.lineTo(run[i].x, run[i].y);
        }
        if (close) this.borderGfx.closePath();
        this.borderGfx.stroke({ color: pCol, width: 6, alpha: 0.10, cap: 'round', join: 'round' });

        this.borderGfx.moveTo(run[0].x, run[0].y);
        for (let i = 1; i < run.length; i++) {
          this.borderGfx.lineTo(run[i].x, run[i].y);
        }
        if (close) this.borderGfx.closePath();
        this.borderGfx.stroke({ color: pCol, width: 2.4, alpha: 0.28, cap: 'round', join: 'round' });
      };

      if (contour.closed && visibleFlags.every(Boolean)) {
        const isoRun = pts.map((p) => tileToIso(p.wx, p.wy, hf.getElevationAt(p.wx, p.wy)));
        strokeRun(isoRun, true);
      } else {
        const startOffset = contour.closed ? visibleFlags.indexOf(false) : 0;
        const safeStart = startOffset >= 0 ? startOffset : 0;
        let run: Array<{ x: number; y: number }> = [];
        for (let k = 0; k < pts.length; k++) {
          const idx = contour.closed ? (safeStart + k) % pts.length : k;
          if (visibleFlags[idx]) {
            const p = pts[idx];
            run.push(tileToIso(p.wx, p.wy, hf.getElevationAt(p.wx, p.wy)));
          } else if (run.length >= 2) {
            strokeRun(run, false);
            run = [];
          } else {
            run = [];
          }
        }
        if (run.length >= 2) strokeRun(run, false);
      }
    }

    for (const st of rounded.stones) {
      const tx = Math.round(st.wx);
      const ty = Math.round(st.wy);
      if (tx < minBx || tx > maxBx || ty < minBy || ty > maxBy) continue;
      if (!showFullMap && !map.isExplored(tx, ty)) continue;
      const stoneElev = hf.getElevationAt(st.wx, st.wy);
      const spPos = tileToIso(st.wx, st.wy, stoneElev);
      const sp = this.worldPool.acquire(this.sprites.borderStoneTexture(st.ownerId, st.variant));
      sp.anchor.set(0.5, 0.85);
      sp.position.set(spPos.x + st.jitterX, spPos.y + st.jitterY);
      sp.scale.set(st.scale, st.scale);
      sp.zIndex = isoDepth(st.wx, st.wy, 4);
    }
  }

  private destroyApp(): void {
    if (!this.appInitialized) return;
    this.appInitialized = false;
    const oldCanvas = this.boundCanvas;
    this.boundCanvas = null;
    try {
      this.app.destroy(false, { children: true });
    } catch {
      // Ignore secondary destroy errors during rapid teardown
    }
    if (oldCanvas) {
      try {
        const gl =
          (oldCanvas.getContext('webgl2') as WebGL2RenderingContext | null) ??
          (oldCanvas.getContext('webgl') as WebGLRenderingContext | null);
        gl?.getExtension('WEBGL_lose_context')?.loseContext();
      } catch {
        // Ignore if context was already released
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    this.initialized = false;
    this.fogOverlay?.dispose();
    this.fogOverlay = null;
    this.roundedTiles.dispose();
    this.sprites.disposeSlices();
    this.destroyApp();
  }
}
