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
import { BuildingType, ResourceType } from '../economy/types';
import { Terrain, UnitState } from '../game/types';
import { WildlifeSim } from '../game/WildlifeSim';
import { getPlayerColor, spriteNationKey } from '../app/AssetManifest';
import { IsoCamera } from './IsoCamera';
import { ISO_HALF_H, ISO_HALF_W, isoDepth, tileToIso, velocityToIsoFacing } from './IsoProjection';
import { IsoSpriteBank } from './IsoSpriteBank';
import { scanNearbyBuildSpots, getBuildingInfluenceRadius, isMineBuilding } from '../game/BuildCapabilities';
import { DecorationTier } from '../game/Decorations';

export interface ActiveMapPing {
  x: number;
  y: number;
  ownerId: number;
  label?: string;
  age: number;
}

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
}

export interface RenderOverlayState {
  placingBuilding: BuildingType | null;
  placingDecoration: DecorationTier | 'fountain' | 'lantern' | 'flowers' | null;
  pavingRoadMode: boolean;
  previewTile: { x: number; y: number } | null;
  roadPreviewTiles: Array<{ x: number; y: number }>;
  selectedBuildingIndex: number | null;
  selectedUnitIds: ReadonlySet<number>;
  settingWorkArea: boolean;
  pings: ActiveMapPing[];
  groundMarkers: GroundMarkerFx[];
  arrows: ArrowFx[];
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
    this.activeCount++;
    return sp;
  }

  endFrame(): void {
    for (let i = this.activeCount; i < this.pool.length; i++) {
      this.pool[i].visible = false;
    }
  }
}

const TERRAIN_ANCHOR_Y = 36 / 96;

function terrainAnchorY(tex: Texture): number {
  return 18 / Math.max(1, tex.height);
}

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

export class IsoWorldRenderer {
  public readonly app: Application;
  public readonly sprites = new IsoSpriteBank();

  private worldRoot = new Container();
  private terrainLayer = new Container();
  private blendLayer = new Container();
  private roadLayer = new Container();
  private overlayGfx = new Graphics();
  private helpLayer = new Container();
  private worldLayer = new Container();
  private cloudGfx = new Graphics();
  private fxGfx = new Graphics();
  private fogLayer = new Container();

  private terrainPool: SpritePool;
  private blendPool: SpritePool;
  private roadPool: SpritePool;
  private helpPool: SpritePool;
  private worldPool: SpritePool;
  private fogPool: SpritePool;

  private elapsed = 0;
  private cachedBuildSpots: Array<{ x: number; y: number; kind: 'small' | 'medium' | 'large' | 'mine' }> = [];
  private cachedBuildKey = '';
  private unitSmoothPos = new Map<number, { x: number; y: number; facingFlip: boolean; backFacing: boolean }>();
  private initialized = false;

  constructor() {
    this.app = new Application();
    this.terrainPool = new SpritePool(this.terrainLayer);
    this.blendPool = new SpritePool(this.blendLayer);
    this.roadPool = new SpritePool(this.roadLayer);
    this.helpPool = new SpritePool(this.helpLayer);
    this.worldPool = new SpritePool(this.worldLayer);
    this.fogPool = new SpritePool(this.fogLayer);
    this.terrainLayer.sortableChildren = true;
    this.worldLayer.sortableChildren = true;
    this.fogLayer.sortableChildren = true;
  }

  async init(canvas: HTMLCanvasElement): Promise<void> {
    if (this.initialized) return;
    await this.app.init({
      canvas,
      resizeTo: window,
      background: '#111e2a',
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      preference: 'webgl',
    });

    this.worldRoot.addChild(
      this.terrainLayer,
      this.blendLayer,
      this.roadLayer,
      this.overlayGfx,
      this.helpLayer,
      this.worldLayer,
      this.cloudGfx,
      this.fxGfx,
      this.fogLayer,
    );
    this.app.stage.addChild(this.worldRoot);

    await this.sprites.load();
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
    this.elapsed += dt;

    camera.setViewport(this.app.screen.width, this.app.screen.height);
    camera.update(dt, loop.map.width, loop.map.height);

    this.worldRoot.scale.set(camera.zoom);
    this.worldRoot.position.set(
      this.app.screen.width * 0.5 - camera.x * camera.zoom,
      this.app.screen.height * 0.5 - camera.y * camera.zoom,
    );

    const bounds = camera.getVisibleBounds(loop.map.width, loop.map.height);
    loop.viewCuller.setCenter((bounds.minX + bounds.maxX) * 0.5, (bounds.minY + bounds.maxY) * 0.5);

    const waterFrame = Math.floor(this.elapsed * 3.5) % 6;
    const foamFrame = Math.floor(this.elapsed * 2.6) % 3;
    const swayFrame = Math.floor(this.elapsed * 2.2);
    const animStep = Math.floor(this.elapsed * 6.5);

    this.terrainPool.beginFrame();
    this.blendPool.beginFrame();
    this.roadPool.beginFrame();
    this.helpPool.beginFrame();
    this.worldPool.beginFrame();
    this.fogPool.beginFrame();
    this.overlayGfx.clear();
    this.cloudGfx.clear();
    this.fxGfx.clear();

    const map = loop.map;
    const localPlayerId = loop.localPlayerId;

    // ── 1. Seamless Terrain, Shoreline Blends, Roads, Territory & Nature ──
    for (let ty = bounds.minY; ty <= bounds.maxY; ty++) {
      for (let tx = bounds.minX; tx <= bounds.maxX; tx++) {
        const tile = map.get(tx, ty);
        if (!tile) continue;

        const explored = loop.state.showFullMap || map.isExplored(tx, ty);
        const visible = loop.state.showFullMap || tile.visibility > 0;
        const curIsWater = isWater(tile.terrain);
        // Keep all water tiles on a flat water-level plane so shorelines & deep-water boundaries have zero dark gaps
        const visualElev = curIsWater ? 0 : Math.max(0, tile.elevation);
        const pos = tileToIso(tx, ty, visualElev);

        if (!explored) {
          const band = this.unexploredBand(map, tx, ty);
          if (band === 0) continue;
          if (band === 1) {
            const bTex = this.sprites.get(this.sprites.terrainKey(tile.terrain, tx, ty, waterFrame));
            const bSp = this.terrainPool.acquire(bTex);
            bSp.anchor.set(0.5, terrainAnchorY(bTex));
            bSp.position.set(pos.x, pos.y);
            bSp.zIndex = tx + ty;
            bSp.tint = 0x566878;
          }
          const uSp = this.fogPool.acquire(this.sprites.get('fog_unexplored'));
          uSp.anchor.set(0.5, 0.5);
          uSp.position.set(pos.x, pos.y);
          uSp.zIndex = 1;
          continue;
        }

        const tTex = this.sprites.get(this.sprites.terrainKey(tile.terrain, tx, ty, waterFrame));
        const tSp = this.terrainPool.acquire(tTex);
        tSp.anchor.set(0.5, terrainAnchorY(tTex));
        tSp.position.set(pos.x, pos.y);
        tSp.zIndex = tx + ty;
        if (tile.terrain === Terrain.Grass) {
          tSp.tint = visible ? macroMeadowTint(tx, ty) : 0x9aaec0;
        } else if (!visible) {
          tSp.tint = 0x98aab8;
        }

        // Cardinal biome transitions (Shoreline sand, animated surf foam, deep-water, forest & scree blends)
        const nT = map.get(tx, ty - 1)?.terrain;
        const eT = map.get(tx + 1, ty)?.terrain;
        const sT = map.get(tx, ty + 1)?.terrain;
        const wT = map.get(tx - 1, ty)?.terrain;
        const neighbors: Array<['n' | 'e' | 's' | 'w', Terrain | undefined]> = [
          ['n', nT],
          ['e', eT],
          ['s', sT],
          ['w', wT],
        ];

        let touchesWater = false;

        for (const [side, nt] of neighbors) {
          if (!nt) continue;
          if (curIsWater && !isWater(nt)) {
            // Animated scalloped white surf foam on water tiles touching land
            const fSp = this.blendPool.acquire(this.sprites.get(`shore_foam_${side}_${foamFrame}`));
            fSp.anchor.set(0.5, TERRAIN_ANCHOR_Y);
            fSp.position.set(pos.x, pos.y);
          } else if (tile.terrain === Terrain.DeepWater && nt === Terrain.Water) {
            // Soft turquoise-to-deep ocean feathering between shallow & deep water
            const dSp = this.blendPool.acquire(this.sprites.get(`deep_edge_${side}`));
            dSp.anchor.set(0.5, TERRAIN_ANCHOR_Y);
            dSp.position.set(pos.x, pos.y);
            dSp.alpha = 0.85;
          } else if (!curIsWater && isWater(nt)) {
            touchesWater = true;
            // Warm sunlit sandy beach edge on land tiles touching water
            const sSp = this.blendPool.acquire(this.sprites.get(`shore_sand_${side}`));
            sSp.anchor.set(0.5, TERRAIN_ANCHOR_Y);
            sSp.position.set(pos.x, pos.y);
          } else if (tile.terrain === Terrain.Grass && nt === Terrain.Forest) {
            const fSp = this.blendPool.acquire(this.sprites.get(`forest_edge_${side}`));
            fSp.anchor.set(0.5, TERRAIN_ANCHOR_Y);
            fSp.position.set(pos.x, pos.y);
            fSp.alpha = 0.72;
          } else if (tile.terrain === Terrain.Grass && nt === Terrain.Mountain) {
            const mSp = this.blendPool.acquire(this.sprites.get(`scree_edge_${side}`));
            mSp.anchor.set(0.5, TERRAIN_ANCHOR_Y);
            mSp.position.set(pos.x, pos.y);
            mSp.alpha = 0.65;
          }
        }

        // Roads & organic worn footpaths
        const hasStoneRoad = loop.roadNetwork.hasStoneRoad(tx, ty);
        const roadWear = loop.roadNetwork.getWear(tx, ty);
        if (hasStoneRoad) {
          const rSp = this.roadPool.acquire(this.sprites.get('road_stone'));
          rSp.anchor.set(0.5, TERRAIN_ANCHOR_Y);
          rSp.position.set(pos.x, pos.y);
        } else if (roadWear > 0.22) {
          const rSp = this.roadPool.acquire(this.sprites.get('road_dirt'));
          rSp.anchor.set(0.5, TERRAIN_ANCHOR_Y);
          rSp.position.set(pos.x, pos.y);
          rSp.alpha = Math.min(0.88, roadWear);
        }

        // Colored territory border edges
        if (tile.territory > 0) {
          const col = getPlayerColor(tile.territory).num;
          this.drawTerritoryBorderEdges(map, tx, ty, tile.territory, pos.x, pos.y, col);
        }

        // Animated Nature & Ambient Biome Scatter
        const blocked = map.isBlockedByBuilding(tx, ty) || hasStoneRoad;
        if (!blocked) {
          const hash = Math.abs((tx * 73 + ty * 31) ^ (tx * 17)) & 31;

          if (tile.terrain === Terrain.Forest) {
            if (hash < 19) {
              const treeKind = hash < 7 ? 'oak' : hash < 13 ? 'pine' : hash < 17 ? 'birch' : 'palm';
              const fIdx = (swayFrame + ((tx + ty) & 3)) & 3;
              const treeSp = this.worldPool.acquire(this.sprites.get(`${treeKind}_${fIdx}`));
              treeSp.anchor.set(0.5, 0.87);
              const jx = ((tx * 19 + ty * 7) % 11) - 5;
              const jy = ((tx * 13 + ty * 23) % 7) - 3;
              treeSp.position.set(pos.x + jx, pos.y + jy);
              treeSp.zIndex = isoDepth(tx, ty, 6);
              if (!visible) treeSp.tint = 0x8ea0b2;
            } else if (hash < 24) {
              const propKey = hash < 21 ? `tuft_fern_${(swayFrame + tx) & 1}` : 'fallen_log';
              const pSp = this.worldPool.acquire(this.sprites.get(propKey));
              pSp.anchor.set(0.5, 0.72);
              pSp.position.set(pos.x, pos.y);
              if (hash < 21 && ((tx * 3 + ty * 7) & 1) === 1) pSp.scale.x = -1;
              pSp.zIndex = isoDepth(tx, ty, 3);
              if (!visible) pSp.tint = 0x8ea0b2;
            }
          } else if (tile.terrain === Terrain.Mountain) {
            if (hash < 9) {
              const rockSp = this.worldPool.acquire(this.sprites.get(`rock_${hash & 1}`));
              rockSp.anchor.set(0.5, 0.78);
              rockSp.position.set(pos.x, pos.y);
              rockSp.zIndex = isoDepth(tx, ty, 4);
              if (!visible) rockSp.tint = 0x8ea0b2;
            }
          } else if (tile.terrain === Terrain.Grass && roadWear < 0.25) {
            const flipX = ((tx * 3 + ty * 7) & 1) === 1;
            if (touchesWater && hash < 14) {
              // Swaying cattail reeds along lakeshores & streams!
              const rdSp = this.worldPool.acquire(this.sprites.get(`shore_reeds_${(swayFrame + tx) & 1}`));
              rdSp.anchor.set(0.5, 0.74);
              rdSp.position.set(pos.x, pos.y);
              if (flipX) rdSp.scale.x = -1;
              rdSp.zIndex = isoDepth(tx, ty, 4);
              if (!visible) rdSp.tint = 0x8ea0b2;
            } else if (hash === 2 || hash === 15) {
              const flSp = this.worldPool.acquire(this.sprites.get(`tuft_flowers_${(swayFrame + ty) & 1}`));
              flSp.anchor.set(0.5, 0.72);
              flSp.position.set(pos.x, pos.y);
              if (flipX) flSp.scale.x = -1;
              flSp.zIndex = isoDepth(tx, ty, 2);
              if (!visible) flSp.tint = 0x8ea0b2;
            } else if (hash === 7) {
              const bSp = this.worldPool.acquire(this.sprites.get('meadow_bush'));
              bSp.anchor.set(0.5, 0.74);
              bSp.position.set(pos.x, pos.y);
              if (flipX) bSp.scale.x = -1;
              bSp.zIndex = isoDepth(tx, ty, 4);
              if (!visible) bSp.tint = 0x8ea0b2;
            } else if (hash === 23) {
              const stSp = this.worldPool.acquire(this.sprites.get('mossy_stones'));
              stSp.anchor.set(0.5, 0.74);
              stSp.position.set(pos.x, pos.y);
              if (flipX) stSp.scale.x = -1;
              stSp.zIndex = isoDepth(tx, ty, 3);
              if (!visible) stSp.tint = 0x8ea0b2;
            }
          }
        }

        if (!visible) {
          const sSp = this.fogPool.acquire(this.sprites.get('fog_shroud'));
          sSp.anchor.set(0.5, 0.5);
          sSp.position.set(pos.x, pos.y);
          sSp.zIndex = 0;
        }
      }
    }

    // ── 2. Geologist Ore Signposts ───────────────────────────────────
    for (const vein of loop.geologist.getDiscoveredVeins()) {
      if (vein.x < bounds.minX || vein.x > bounds.maxX || vein.y < bounds.minY || vein.y > bounds.maxY) continue;
      const elev = map.get(vein.x, vein.y)?.elevation ?? 0;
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
    }

    // ── 3. Animated Painterly Buildings + Wuselfaktor Overlays & FX ──
    for (const b of loop.economy.buildings) {
      if (b.hp <= 0) continue;
      if (b.x < bounds.minX - 2 || b.x > bounds.maxX + 2 || b.y < bounds.minY - 2 || b.y > bounds.maxY + 2) continue;
      const tile = map.get(b.x, b.y);
      const explored = loop.state.showFullMap || map.isExplored(b.x, b.y);
      const visible = loop.state.showFullMap || (tile?.visibility ?? 0) > 0;
      if (!explored || (!visible && !loop.diplomacy.areAllies(localPlayerId, b.ownerId))) continue;

      const elev = tile?.elevation ?? 0;
      const pos = tileToIso(b.x, b.y, elev);
      const seatNation = spriteNationKey(loop.seatNations[b.ownerId] ?? 'romans');
      const bTex = this.sprites.buildingTexture(b.kind, seatNation, b.constructionProgress);
      const bSp = this.worldPool.acquire(bTex);
      bSp.anchor.set(0.5, 0.78);
      bSp.position.set(pos.x, pos.y);
      bSp.zIndex = isoDepth(b.x, b.y, 21);
      if (!visible) bSp.tint = 0x9aa8b8;

      const isSelected = overlay.selectedBuildingIndex === b.index;
      if (isSelected) {
        this.drawIsoDiamond(this.overlayGfx, pos.x, pos.y, 0xffe066, 0.25, 0xffe066, 2.5);
        const workR = getBuildingInfluenceRadius(b.kind);
        if (workR > 0) {
          const wx = b.workCenterX ?? b.x;
          const wy = b.workCenterY ?? b.y;
          const wPos = tileToIso(wx, wy, map.get(wx, wy)?.elevation ?? 0);
          this.overlayGfx.ellipse(wPos.x, wPos.y, workR * ISO_HALF_W, workR * ISO_HALF_H);
          this.overlayGfx.stroke({ color: 0xf4c44e, width: 2, alpha: 0.78 });
          const fSp = this.helpPool.acquire(this.sprites.get('help_flag'));
          fSp.anchor.set(0.5, 0.5);
          fSp.position.set(wPos.x, wPos.y - 12);
          fSp.scale.set(0.75);
        }
      }

      if (b.constructionProgress >= 1.0) {
        // Active workshop particles (flour puffs, sawdust, water droplets)
        if (b.kind === BuildingType.Mill && b.isActive) {
          this.drawWorkshopFleck(pos.x, pos.y - 18, 0xfaf2dc, b.index);
        } else if (b.kind === BuildingType.Sawmill && b.isActive) {
          this.drawWorkshopFleck(pos.x + 14, pos.y - 4, 0xd8a862, b.index);
        } else if (b.kind === BuildingType.Waterworks && b.isActive) {
          this.drawWorkshopFleck(pos.x + 10, pos.y - 8, 0x9fe4ff, b.index);
        }

        // Rising chimney smoke & soft hearth firelight on furnaces/bakeries/smithies
        if (
          b.isActive &&
          (b.kind === BuildingType.Bakery ||
            b.kind === BuildingType.Smelter ||
            b.kind === BuildingType.IronSmelter ||
            b.kind === BuildingType.GoldSmelter ||
            b.kind === BuildingType.Toolsmith ||
            b.kind === BuildingType.Weaponsmith ||
            b.kind === BuildingType.WeaponFoundry)
        ) {
          const smokeF = Math.floor(this.elapsed * 3.8 + b.index) & 3;
          const smSp = this.worldPool.acquire(this.sprites.get(`anim_smoke_${smokeF}`));
          smSp.anchor.set(0.5, 0.8);
          smSp.position.set(pos.x + 12, pos.y - 54);
          smSp.alpha = 0.55;
          smSp.zIndex = isoDepth(b.x, b.y, 25);

          const glowF = Math.floor(this.elapsed * 6.5 + b.index) % 3;
          const glSp = this.worldPool.acquire(this.sprites.get(`anim_glow_${glowF}`));
          glSp.anchor.set(0.5, 0.5);
          glSp.position.set(pos.x - 10, pos.y - 6);
          glSp.alpha = 0.42;
          glSp.zIndex = isoDepth(b.x, b.y, 22);

          this.drawWorkshopFleck(pos.x - 10, pos.y - 12, 0xffc854, b.index);
        } else if (
          b.kind === BuildingType.SmallResidence ||
          b.kind === BuildingType.MediumResidence ||
          b.kind === BuildingType.LargeResidence
        ) {
          // Gentle cozy cottage chimney smoke wisps
          const smokeF = Math.floor(this.elapsed * 2.2 + b.index) & 3;
          const smSp = this.worldPool.acquire(this.sprites.get(`anim_smoke_${smokeF}`));
          smSp.anchor.set(0.5, 0.8);
          smSp.position.set(pos.x - 7, pos.y - 46);
          smSp.scale.set(0.65);
          smSp.alpha = 0.55;
          smSp.zIndex = isoDepth(b.x, b.y, 25);
        }

        // Waving player-colored faction banner on Castle, GuardTower, Fortress, Barracks
        if (
          b.kind === BuildingType.Castle ||
          b.kind === BuildingType.GuardTower ||
          b.kind === BuildingType.Fortress ||
          b.kind === BuildingType.Barracks
        ) {
          const bnF = Math.floor(this.elapsed * 4.5 + b.index) % 3;
          const bnSp = this.worldPool.acquire(this.sprites.get(`anim_banner_${bnF}`));
          bnSp.anchor.set(0.25, 0.9);
          const heightOff =
            b.kind === BuildingType.Castle || b.kind === BuildingType.Fortress ? 68 : 54;
          bnSp.position.set(pos.x + 6, pos.y - heightOff);
          bnSp.tint = getPlayerColor(b.ownerId).num;
          bnSp.zIndex = isoDepth(b.x, b.y, 26);
        }

        // Dense 4-stage swaying golden wheat plots around Farms
        if (b.kind === BuildingType.Farm) {
          const stage = Math.min(3, Math.floor((this.elapsed * 0.25 + b.index) % 4));
          const plotOffsets = [[-2, 0], [-2, 1], [-1, 2], [2, 1]];
          for (const [dx, dy] of plotOffsets) {
            const fx = b.x + dx;
            const fy = b.y + dy;
            const ft = map.get(fx, fy);
            if (!ft || ft.terrain !== Terrain.Grass || map.isBlockedByBuilding(fx, fy)) continue;
            const fPos = tileToIso(fx, fy, ft.elevation);
            const wSp = this.roadPool.acquire(this.sprites.get(`wheat_${stage}`));
            wSp.anchor.set(0.5, TERRAIN_ANCHOR_Y);
            wSp.position.set(fPos.x, fPos.y);
          }
        }
      } else {
        // Construction sparks & progress bar
        this.drawWorkshopFleck(pos.x, pos.y - 14, 0xf7d26c, b.index);
        const bw = 36;
        const bx = pos.x - bw / 2;
        const by = pos.y - 62;
        this.fxGfx.roundRect(bx, by, bw, 5, 2).fill({ color: 0x151a20, alpha: 0.85 });
        this.fxGfx.roundRect(bx + 1, by + 1, Math.max(2, (bw - 2) * b.constructionProgress), 3, 1.5).fill({ color: 0xf4c44e });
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

    // ── 4. Animated Decorations (Zierobjekte) ────────────────────────
    for (const dec of loop.decorations.getDecorations()) {
      if (dec.x < bounds.minX || dec.x > bounds.maxX || dec.y < bounds.minY || dec.y > bounds.maxY) continue;
      if (!loop.state.showFullMap && !map.isExplored(dec.x, dec.y)) continue;
      const elev = map.get(dec.x, dec.y)?.elevation ?? 0;
      const pos = tileToIso(dec.x, dec.y, elev);
      const nat = spriteNationKey(dec.nation);
      let texKey = `${nat}_decor_${dec.tier}`;
      if (dec.id % 3 === 1 && dec.tier === 'small') {
        texKey = `decor_flowers_${Math.floor(this.elapsed * 2.5 + dec.id) % 3}`;
      } else if (dec.id % 3 === 2 && dec.tier === 'small') {
        texKey = `decor_lantern_${Math.floor(this.elapsed * 4.5 + dec.id) % 3}`;
      } else if (dec.id % 2 === 0 && dec.tier === 'medium') {
        texKey = `decor_fountain_${Math.floor(this.elapsed * 5.5 + dec.id) & 3}`;
      }
      const dSp = this.worldPool.acquire(this.sprites.get(texKey));
      dSp.anchor.set(0.5, 0.8);
      dSp.position.set(pos.x, pos.y);
      dSp.zIndex = isoDepth(dec.x, dec.y, 16);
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

      const elev = map.get(Math.round(item.x), Math.round(item.y))?.elevation ?? 0;
      const pos = tileToIso(item.x, item.y, elev);
      const col = stackIdx % 3;
      const row = Math.floor(stackIdx / 3);
      const sp = this.worldPool.acquire(this.sprites.get(this.sprites.wareKey(item.type)));
      sp.anchor.set(0.5, 0.7);
      sp.position.set(pos.x + (col - 1) * 9, pos.y + 4 - row * 7);
      sp.zIndex = isoDepth(item.x, item.y, 14 + stackIdx * 0.1);
    }

    // ── 6. Animated Wildlife (Deer, Sheep, Birds, Butterflies) ───────
    for (let i = 0; i < wildlife.grazers.length; i++) {
      const g = wildlife.grazers[i];
      const tx = Math.round(g.x);
      const ty = Math.round(g.z);
      if (tx < bounds.minX || tx > bounds.maxX || ty < bounds.minY || ty > bounds.maxY) continue;
      if (!loop.state.showFullMap && (map.get(tx, ty)?.visibility ?? 0) <= 0) continue;
      const elev = map.get(tx, ty)?.elevation ?? 0;
      const pos = tileToIso(g.x, g.z, elev);
      const wf = Math.floor(this.elapsed * 3 + i) & 1;
      const sp = this.worldPool.acquire(this.sprites.get(`${g.species}_${wf}`));
      sp.anchor.set(0.5, 0.78);
      sp.position.set(pos.x, pos.y);
      if (Math.cos(g.yaw) < 0) sp.scale.x = -1;
      sp.zIndex = isoDepth(g.x, g.z, 15);
    }

    for (let i = 0; i < wildlife.butterflies.length; i++) {
      const bf = wildlife.butterflies[i];
      const tx = Math.round(bf.x);
      const ty = Math.round(bf.z);
      if (tx < bounds.minX || tx > bounds.maxX || ty < bounds.minY || ty > bounds.maxY) continue;
      if (!loop.state.showFullMap && (map.get(tx, ty)?.visibility ?? 0) <= 0) continue;
      const elev = map.get(tx, ty)?.elevation ?? 0;
      const pos = tileToIso(bf.x, bf.z, elev);
      const wf = Math.floor(this.elapsed * 8 + i) & 1;
      const sp = this.worldPool.acquire(this.sprites.get(`butterfly_${wf}`));
      sp.anchor.set(0.5, 0.7);
      sp.position.set(pos.x, pos.y - 12 - Math.sin(this.elapsed * 5 + i) * 3);
      sp.zIndex = isoDepth(bf.x, bf.z, 30);
    }

    for (let i = 0; i < wildlife.birds.length; i++) {
      const bd = wildlife.birds[i];
      const tx = Math.round(bd.x);
      const ty = Math.round(bd.z);
      if (tx < bounds.minX || tx > bounds.maxX || ty < bounds.minY || ty > bounds.maxY) continue;
      if (!loop.state.showFullMap && !map.isExplored(tx, ty)) continue;
      const elev = map.get(tx, ty)?.elevation ?? 0;
      const pos = tileToIso(bd.x, bd.z, elev);
      const wf = Math.floor(this.elapsed * 7 + i) & 1;
      const sp = this.worldPool.acquire(this.sprites.get(`bird_${wf}`));
      sp.anchor.set(0.5, 0.5);
      sp.position.set(pos.x, pos.y - 44);
      if (Math.cos(bd.yaw) < 0) sp.scale.x = -1;
      sp.zIndex = isoDepth(bd.x, bd.z, 65);
    }

    // ── 7. Expressive 4-Direction Settlers, Soldiers & Carried Wares ─
    const seenUnits = new Set<number>();
    for (const u of loop.unitManager.getAliveUnits()) {
      if (u.isGarrisoned() || u.isInsideBuilding) continue;
      if (u.x < bounds.minX - 1 || u.x > bounds.maxX + 1 || u.y < bounds.minY - 1 || u.y > bounds.maxY + 1) continue;
      const ut = map.get(Math.round(u.x), Math.round(u.y));
      const visible = loop.state.showFullMap || (ut?.visibility ?? 0) > 0;
      if (!visible && !loop.diplomacy.areAllies(localPlayerId, u.ownerId)) continue;

      seenUnits.add(u.id);
      let sm = this.unitSmoothPos.get(u.id);
      if (!sm) {
        sm = { x: u.x, y: u.y, facingFlip: false, backFacing: false };
        this.unitSmoothPos.set(u.id, sm);
      } else {
        const dx = u.x - sm.x;
        const dy = u.y - sm.y;
        if (Math.hypot(dx, dy) > 0.012) {
          const facing = velocityToIsoFacing(dx, dy);
          sm.facingFlip = facing === 'sw' || facing === 'nw';
          sm.backFacing = facing === 'ne' || facing === 'nw';
        }
        const lerp = Math.min(1, dt * 11);
        sm.x += dx * lerp;
        sm.y += dy * lerp;
      }

      const elev = map.getHeightAt(sm.x, sm.y) / 0.6;
      const pos = tileToIso(sm.x, sm.y, elev);
      const pCol = getPlayerColor(u.ownerId || 1).num;

      // Crisp player-colored ground ring (subtle on civilians so meadow stays natural)
      if (overlay.selectedUnitIds.has(u.id)) {
        this.overlayGfx.ellipse(pos.x, pos.y + 1, 15, 7.5).stroke({ color: 0xffe066, width: 2.4 });
      } else if (u.canFight() || (u.ownerId && u.ownerId !== localPlayerId)) {
        this.overlayGfx.ellipse(pos.x, pos.y + 1, 10, 5).stroke({ color: pCol, width: 1.2, alpha: 0.45 });
      } else {
        this.overlayGfx.ellipse(pos.x, pos.y + 1, 9.5, 4.8).stroke({ color: pCol, width: 1.0, alpha: 0.25 });
      }

      const uTex = this.sprites.unitTexture(
        u.kind,
        u.state,
        Boolean(u.carrying),
        u.workTool,
        sm.backFacing,
        animStep + u.id,
      );
      const uSp = this.worldPool.acquire(uTex);
      uSp.anchor.set(0.5, 0.88);
      uSp.position.set(pos.x, pos.y);
      if (sm.facingFlip) uSp.scale.x = -1;
      uSp.zIndex = isoDepth(sm.x, sm.y, 19);

      // Active worker wood-chip / stone-dust sparks
      if (u.state === UnitState.Working && (u.workTool === 'axe' || u.workTool === 'pickaxe')) {
        this.drawWorkshopFleck(
          pos.x + (sm.facingFlip ? -8 : 8),
          pos.y - 12,
          u.workTool === 'axe' ? 0xdca862 : 0xd8dce4,
          u.id,
        );
      }

      // Visible carried ware held in front of carrier!
      if (u.carrying) {
        const wareSp = this.worldPool.acquire(this.sprites.get(this.sprites.wareKey(u.carrying.resource)));
        wareSp.anchor.set(0.5, 0.5);
        wareSp.position.set(pos.x + (sm.facingFlip ? -8 : 8), pos.y - 20);
        wareSp.zIndex = isoDepth(sm.x, sm.y, sm.backFacing ? 18 : 20);
      }

      // Player-colored HP bar above injured or selected fighting units
      if (u.canFight() && (u.hp < u.getMaxHp() || overlay.selectedUnitIds.has(u.id))) {
        const barW = 20;
        const hpRatio = Math.max(0, u.hp / Math.max(1, u.getMaxHp()));
        this.fxGfx.rect(pos.x - barW / 2, pos.y - 44, barW, 3).fill({ color: 0x11161c, alpha: 0.85 });
        this.fxGfx.rect(pos.x - barW / 2, pos.y - 44, barW * hpRatio, 3).fill({ color: pCol });
      }
    }
    if (this.unitSmoothPos.size > loop.unitManager.units.length + 32) {
      for (const id of this.unitSmoothPos.keys()) {
        if (!seenUnits.has(id)) this.unitSmoothPos.delete(id);
      }
    }

    // ── 8. Subtle Drifting Sunlit Cloud Shadows ──────────────────────
    this.renderDriftingClouds(camera);

    // ── 9. Settlers IV Build-Help Spots & Placement / Road Previews ──
    this.renderBuildAndRoadHelpers(loop, bounds, overlay);

    // ── 10. Combat Arrows, Order Chevrons & Ally Map Pings ───────────
    this.renderEffects(loop, overlay);

    this.terrainPool.endFrame();
    this.blendPool.endFrame();
    this.roadPool.endFrame();
    this.helpPool.endFrame();
    this.worldPool.endFrame();
    this.fogPool.endFrame();
  }

  private drawWorkshopFleck(x: number, y: number, color: number, seed: number): void {
    const phase = (this.elapsed * 3.5 + seed * 0.7) % 1;
    for (let i = 0; i < 3; i++) {
      const ang = seed + i * 2.1;
      const dist = phase * 12;
      const px = x + Math.cos(ang) * dist;
      const py = y - Math.sin(phase * Math.PI) * 9 + Math.sin(ang) * dist * 0.35;
      this.fxGfx.circle(px, py, 1.8).fill({ color, alpha: 1 - phase });
    }
  }

  private renderDriftingClouds(camera: IsoCamera): void {
    const driftX = (this.elapsed * 14) % 900;
    const driftY = (this.elapsed * 5) % 600;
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
    bounds: { minX: number; maxX: number; minY: number; maxY: number },
    overlay: RenderOverlayState,
  ): void {
    const map = loop.map;
    const localPlayerId = loop.localPlayerId;

    if (overlay.placingBuilding !== null) {
      const isMine = isMineBuilding(overlay.placingBuilding);
      const cacheKey = `${overlay.placingBuilding}:${Math.floor(this.elapsed * 2)}:${bounds.minX},${bounds.minY}`;
      if (cacheKey !== this.cachedBuildKey) {
        this.cachedBuildKey = cacheKey;
        const cx = Math.floor((bounds.minX + bounds.maxX) * 0.5);
        const cy = Math.floor((bounds.minY + bounds.maxY) * 0.5);
        const spots = scanNearbyBuildSpots(
          map,
          loop.economy.buildings,
          overlay.placingBuilding,
          cx,
          cy,
          16,
          localPlayerId,
          48,
        );
        this.cachedBuildSpots = spots.map((s) => ({
          x: s.x,
          y: s.y,
          kind: isMine || s.cap === 'mine' ? 'mine' : 'medium',
        }));
      }

      const pulse = 0.85 + Math.sin(this.elapsed * 5) * 0.1;
      for (const s of this.cachedBuildSpots) {
        if ((s.x + s.y) % 2 !== 0) continue;
        const elev = map.get(s.x, s.y)?.elevation ?? 0;
        const pos = tileToIso(s.x, s.y, elev);
        const hSp = this.helpPool.acquire(this.sprites.get(`help_${s.kind}`));
        hSp.anchor.set(0.5, 0.5);
        hSp.position.set(pos.x, pos.y);
        hSp.scale.set(0.68 * pulse);
      }
    }

    if (overlay.previewTile && (overlay.placingBuilding !== null || overlay.placingDecoration !== null)) {
      const { x, y } = overlay.previewTile;
      const tile = map.get(x, y);
      if (tile) {
        const pos = tileToIso(x, y, tile.elevation);
        const valid = tile.territory === localPlayerId && map.isBuildable(x, y) && !map.isBlockedByBuilding(x, y);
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

    if (overlay.pavingRoadMode && overlay.roadPreviewTiles.length > 0) {
      for (const pt of overlay.roadPreviewTiles) {
        const t = map.get(pt.x, pt.y);
        if (!t) continue;
        const pos = tileToIso(pt.x, pt.y, t.elevation);
        const ok = t.territory === localPlayerId && map.isBuildable(pt.x, pt.y);
        this.drawIsoDiamond(this.overlayGfx, pos.x, pos.y, ok ? 0xf2c94c : 0xff5a5a, 0.45, 0xffffff, 1.5);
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

  private renderEffects(loop: GameLoop, overlay: RenderOverlayState): void {
    const map = loop.map;

    for (const fx of overlay.groundMarkers) {
      const t = Math.min(1, fx.age / 0.7);
      const elev = map.get(Math.round(fx.x), Math.round(fx.y))?.elevation ?? 0;
      const pos = tileToIso(fx.x, fx.y, elev);
      const r = 8 + t * 18;
      this.fxGfx.ellipse(pos.x, pos.y, r, r * 0.5).stroke({ color: fx.color, width: 2.5, alpha: 1 - t });
    }

    for (const ar of overlay.arrows) {
      const t = Math.min(1, ar.age / Math.max(0.05, ar.duration));
      const p1 = tileToIso(ar.fromX, ar.fromY, map.get(Math.round(ar.fromX), Math.round(ar.fromY))?.elevation ?? 0);
      const p2 = tileToIso(ar.toX, ar.toY, map.get(Math.round(ar.toX), Math.round(ar.toY))?.elevation ?? 0);
      const ax = p1.x + (p2.x - p1.x) * t;
      const ay = p1.y + (p2.y - p1.y) * t - Math.sin(t * Math.PI) * 34;
      this.fxGfx.circle(ax, ay, 2.5).fill({ color: 0xfff0b3 });
    }

    for (const ping of overlay.pings) {
      const elev = map.get(Math.round(ping.x), Math.round(ping.y))?.elevation ?? 0;
      const pos = tileToIso(ping.x, ping.y, elev);
      const pulse = (ping.age * 2.2) % 1;
      const col = getPlayerColor(ping.ownerId).num;
      this.fxGfx.ellipse(pos.x, pos.y, 12 + pulse * 30, 6 + pulse * 15).stroke({
        color: col,
        width: 3,
        alpha: 1 - pulse,
      });
      const bSp = this.helpPool.acquire(this.sprites.get('ping_beacon'));
      bSp.anchor.set(0.5, 0.5);
      bSp.position.set(pos.x, pos.y - 16 - Math.sin(ping.age * 7) * 4);
      bSp.tint = col;
    }
  }

  private drawIsoDiamond(
    g: Graphics,
    cx: number,
    cy: number,
    fillColor: number,
    fillAlpha: number,
    strokeColor?: number,
    strokeWidth = 1,
  ): void {
    g.poly([
      cx, cy - ISO_HALF_H,
      cx + ISO_HALF_W, cy,
      cx, cy + ISO_HALF_H,
      cx - ISO_HALF_W, cy,
    ]).fill({ color: fillColor, alpha: fillAlpha });
    if (strokeColor !== undefined) {
      g.stroke({ color: strokeColor, width: strokeWidth, alpha: 0.9 });
    }
  }

  private drawTerritoryBorderEdges(
    map: GameLoop['map'],
    tx: number,
    ty: number,
    ownerId: number,
    cx: number,
    cy: number,
    color: number,
  ): void {
    const n = map.get(tx, ty - 1)?.territory;
    const e = map.get(tx + 1, ty)?.territory;
    const s = map.get(tx, ty + 1)?.territory;
    const w = map.get(tx - 1, ty)?.territory;

    const top = { x: cx, y: cy - ISO_HALF_H };
    const right = { x: cx + ISO_HALF_W, y: cy };
    const bot = { x: cx, y: cy + ISO_HALF_H };
    const left = { x: cx - ISO_HALF_W, y: cy };

    if (n !== ownerId) {
      this.overlayGfx.moveTo(top.x, top.y).lineTo(right.x, right.y).stroke({ color, width: 2.2, alpha: 0.78 });
    }
    if (e !== ownerId) {
      this.overlayGfx.moveTo(right.x, right.y).lineTo(bot.x, bot.y).stroke({ color, width: 2.2, alpha: 0.78 });
    }
    if (s !== ownerId) {
      this.overlayGfx.moveTo(bot.x, bot.y).lineTo(left.x, left.y).stroke({ color, width: 2.2, alpha: 0.78 });
    }
    if (w !== ownerId) {
      this.overlayGfx.moveTo(left.x, left.y).lineTo(top.x, top.y).stroke({ color, width: 2.2, alpha: 0.78 });
    }
  }

  dispose(): void {
    if (!this.initialized) return;
    this.initialized = false;
    this.app.destroy(false, { children: true });
  }
}
