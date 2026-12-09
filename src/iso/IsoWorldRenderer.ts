/**
 * S4WN v3 — PixiJS 8 Isometric World Renderer
 *
 * Renders the full living Settlers IV isometric world with:
 * - Multi-variant elevated biome terrain + animated 4-frame water + dirt/cobble roads
 * - Colored territory borders + Settlers IV Build-Help spot badges + placement/road previews
 * - Depth-sorted (Y-sorted) animated buildings (windmill sails, chimney smoke, hearth glow,
 *   waving faction banners, 4-stage construction), animated decorations, swaying trees & crops,
 *   geologist signposts, wildlife (deer, sheep, birds, butterflies), stacked resource crates,
 *   and animated settlers/soldiers carrying visible wares
 * - Floating FX (arrows, hit sparks, order chevrons, ally map pings) + soft Fog of War
 */

import { Application, Container, Graphics, Sprite, Texture } from 'pixi.js';
import { GameLoop } from '../game/GameLoop';
import { BuildingType, ResourceType } from '../economy/types';
import { Terrain } from '../game/types';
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

export class IsoWorldRenderer {
  public readonly app: Application;
  public readonly sprites = new IsoSpriteBank();

  private worldRoot = new Container();
  private terrainLayer = new Container();
  private roadLayer = new Container();
  private overlayGfx = new Graphics();
  private helpLayer = new Container();
  private worldLayer = new Container();
  private fxGfx = new Graphics();
  private fogGfx = new Graphics();

  private terrainPool: SpritePool;
  private roadPool: SpritePool;
  private helpPool: SpritePool;
  private worldPool: SpritePool;

  private elapsed = 0;
  private cachedBuildSpots: Array<{ x: number; y: number; kind: 'small' | 'medium' | 'large' | 'mine' }> = [];
  private cachedBuildKey = '';
  private unitSmoothPos = new Map<number, { x: number; y: number; facingFlip: boolean }>();
  private initialized = false;

  constructor() {
    this.app = new Application();
    this.terrainPool = new SpritePool(this.terrainLayer);
    this.roadPool = new SpritePool(this.roadLayer);
    this.helpPool = new SpritePool(this.helpLayer);
    this.worldPool = new SpritePool(this.worldLayer);
    this.terrainLayer.sortableChildren = true;
    this.worldLayer.sortableChildren = true;
  }

  async init(canvas: HTMLCanvasElement): Promise<void> {
    if (this.initialized) return;
    await this.app.init({
      canvas,
      resizeTo: window,
      background: '#1e3547',
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      preference: 'webgl',
    });

    this.worldRoot.addChild(
      this.terrainLayer,
      this.roadLayer,
      this.overlayGfx,
      this.helpLayer,
      this.worldLayer,
      this.fxGfx,
      this.fogGfx,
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

    // Sync PixiJS camera viewport & world transform
    camera.setViewport(this.app.screen.width, this.app.screen.height);
    camera.update(dt, loop.map.width, loop.map.height);

    this.worldRoot.scale.set(camera.zoom);
    this.worldRoot.position.set(
      this.app.screen.width * 0.5 - camera.x * camera.zoom,
      this.app.screen.height * 0.5 - camera.y * camera.zoom,
    );

    const bounds = camera.getVisibleBounds(loop.map.width, loop.map.height);
    // Keep simulation ViewCuller centered on visible tiles
    loop.viewCuller.setCenter(
      (bounds.minX + bounds.maxX) * 0.5,
      (bounds.minY + bounds.maxY) * 0.5,
    );

    const waterFrame = Math.floor(this.elapsed * 3.2) & 3;
    const swayFrame = Math.floor(this.elapsed * 2.1);
    const animStep = Math.floor(this.elapsed * 6.5);

    this.terrainPool.beginFrame();
    this.roadPool.beginFrame();
    this.helpPool.beginFrame();
    this.worldPool.beginFrame();
    this.overlayGfx.clear();
    this.fxGfx.clear();
    this.fogGfx.clear();

    const map = loop.map;
    const localPlayerId = loop.localPlayerId;

    // ── 1. Terrain, Animated Water, Roads, Territory & Nature ────────
    for (let ty = bounds.minY; ty <= bounds.maxY; ty++) {
      for (let tx = bounds.minX; tx <= bounds.maxX; tx++) {
        const tile = map.get(tx, ty);
        if (!tile) continue;

        const explored = loop.state.showFullMap || map.isExplored(tx, ty);
        const visible = loop.state.showFullMap || tile.visibility > 0;
        const pos = tileToIso(tx, ty, tile.elevation);

        if (!explored) {
          // Draw soft dark unexplored diamond
          this.drawIsoDiamond(this.fogGfx, pos.x, pos.y, 0x0f1a24, 0.92);
          continue;
        }

        // Biome / animated water sprite (centered on tile diamond)
        const tTex = this.sprites.get(this.sprites.terrainKey(tile.terrain, tx, ty, waterFrame));
        const tSp = this.terrainPool.acquire(tTex);
        tSp.anchor.set(0.5, 34 / 92);
        tSp.position.set(pos.x, pos.y);
        tSp.zIndex = tx + ty;

        // Worn dirt footpaths & paved cobblestone roads
        if (loop.roadNetwork.hasStoneRoad(tx, ty)) {
          const rSp = this.roadPool.acquire(this.sprites.get('road_stone'));
          rSp.anchor.set(0.5, 34 / 92);
          rSp.position.set(pos.x, pos.y);
        } else if (loop.roadNetwork.getWear(tx, ty) > 0.22) {
          const rSp = this.roadPool.acquire(this.sprites.get('road_dirt'));
          rSp.anchor.set(0.5, 34 / 92);
          rSp.position.set(pos.x, pos.y);
          rSp.alpha = Math.min(0.9, loop.roadNetwork.getWear(tx, ty));
        }

        // Crisp colored territory edge strokes on border tiles
        if (tile.territory > 0) {
          const col = getPlayerColor(tile.territory).num;
          this.drawTerritoryBorderEdges(map, tx, ty, tile.territory, pos.x, pos.y, col);
        }

        // Animated Nature (Trees on Forest, Alpine Rocks on Mountain)
        if (tile.terrain === Terrain.Forest && !map.isBlockedByBuilding(tx, ty)) {
          const hash = (tx * 73 + ty * 31) & 15;
          if (hash < 9) {
            const treeKind = hash < 4 ? 'oak' : hash < 8 ? 'pine' : 'palm';
            const fIdx = (swayFrame + ((tx + ty) % 3)) % 3;
            const treeSp = this.worldPool.acquire(this.sprites.get(`${treeKind}_${fIdx}`));
            treeSp.anchor.set(0.5, 0.87);
            const jx = ((tx * 19 + ty * 7) % 11) - 5;
            const jy = ((tx * 13 + ty * 23) % 7) - 3;
            treeSp.position.set(pos.x + jx, pos.y + jy);
            treeSp.zIndex = isoDepth(tx, ty, 5);
            if (!visible) treeSp.tint = 0x8ea0b2;
          }
        } else if (tile.terrain === Terrain.Mountain && !map.isBlockedByBuilding(tx, ty)) {
          const hash = (tx * 53 + ty * 29) & 15;
          if (hash < 4) {
            const rockSp = this.worldPool.acquire(this.sprites.get(`rock_${hash & 1}`));
            rockSp.anchor.set(0.5, 0.78);
            rockSp.position.set(pos.x, pos.y);
            rockSp.zIndex = isoDepth(tx, ty, 4);
            if (!visible) rockSp.tint = 0x8ea0b2;
          }
        }

        // Soft dim explored-but-unseen Fog of War mist
        if (!visible) {
          this.drawIsoDiamond(this.fogGfx, pos.x, pos.y, 0x101c28, 0.42);
        }
      }
    }

    // ── 2. Geologist Ore Signposts ───────────────────────────────────
    for (const vein of loop.geologist.getDiscoveredVeins()) {
      if (vein.x < bounds.minX || vein.x > bounds.maxX || vein.y < bounds.minY || vein.y > bounds.maxY) {
        continue;
      }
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

    // ── 3. Animated Buildings + Wuselfaktor Overlays + Wheat Fields ──
    for (const b of loop.economy.buildings) {
      if (b.hp <= 0) continue;
      if (b.x < bounds.minX - 2 || b.x > bounds.maxX + 2 || b.y < bounds.minY - 2 || b.y > bounds.maxY + 2) {
        continue;
      }
      const tile = map.get(b.x, b.y);
      const explored = loop.state.showFullMap || map.isExplored(b.x, b.y);
      const visible = loop.state.showFullMap || (tile?.visibility ?? 0) > 0;
      // Hide enemy buildings inside fog
      if (!explored || (!visible && !loop.diplomacy.areAllies(localPlayerId, b.ownerId))) {
        continue;
      }

      const elev = tile?.elevation ?? 0;
      const pos = tileToIso(b.x, b.y, elev);
      const seatNation = spriteNationKey(loop.seatNations[b.ownerId] ?? 'romans');
      const bTex = this.sprites.buildingTexture(b.kind, seatNation, b.constructionProgress);
      const bSp = this.worldPool.acquire(bTex);
      bSp.anchor.set(0.5, 0.77);
      bSp.position.set(pos.x, pos.y);
      bSp.zIndex = isoDepth(b.x, b.y, 18);
      if (!visible) bSp.tint = 0x9aa8b8;

      const isSelected = overlay.selectedBuildingIndex === b.index;
      if (isSelected) {
        this.drawIsoDiamond(this.overlayGfx, pos.x, pos.y, 0xffe066, 0.25, 0xffe066, 2.5);
        // Draw Work Area circle & flag if applicable
        const workR = getBuildingInfluenceRadius(b.kind);
        if (workR > 0) {
          const wx = b.workCenterX ?? b.x;
          const wy = b.workCenterY ?? b.y;
          const wPos = tileToIso(wx, wy, map.get(wx, wy)?.elevation ?? 0);
          this.overlayGfx.ellipse(wPos.x, wPos.y, workR * ISO_HALF_W, workR * ISO_HALF_H);
          this.overlayGfx.stroke({ color: 0xf4c44e, width: 2, alpha: 0.75 });
          const fSp = this.helpPool.acquire(this.sprites.get('help_flag'));
          fSp.anchor.set(0.5, 0.5);
          fSp.position.set(wPos.x, wPos.y - 12);
          fSp.scale.set(0.75);
        }
      }

      // Wuselfaktor Animated Building Overlays (completed buildings)
      if (b.constructionProgress >= 1.0) {
        // Rotating Windmill sails
        if (b.kind === BuildingType.Mill) {
          const sailFrame = Math.floor(this.elapsed * (b.isActive ? 5.5 : 1.0)) & 3;
          const sSp = this.worldPool.acquire(this.sprites.get(`anim_mill_sail_${sailFrame}`));
          sSp.anchor.set(0.5, 0.5);
          sSp.position.set(pos.x - 10, pos.y - 44);
          sSp.zIndex = isoDepth(b.x, b.y, 24);
        }

        // Rising chimney smoke & glowing hearth on furnaces/bakeries/smithies
        if (
          b.isActive &&
          (b.kind === BuildingType.Bakery ||
            b.kind === BuildingType.Smelter ||
            b.kind === BuildingType.IronSmelter ||
            b.kind === BuildingType.GoldSmelter ||
            b.kind === BuildingType.Toolsmith ||
            b.kind === BuildingType.Weaponsmith)
        ) {
          const smokeF = Math.floor(this.elapsed * 3.8 + b.index) & 3;
          const smSp = this.worldPool.acquire(this.sprites.get(`anim_smoke_${smokeF}`));
          smSp.anchor.set(0.5, 0.8);
          smSp.position.set(pos.x + 10, pos.y - 42);
          smSp.zIndex = isoDepth(b.x, b.y, 25);

          const glowF = Math.floor(this.elapsed * 6 + b.index) % 3;
          const glSp = this.worldPool.acquire(this.sprites.get(`anim_glow_${glowF}`));
          glSp.anchor.set(0.5, 0.5);
          glSp.position.set(pos.x - 12, pos.y - 4);
          glSp.zIndex = isoDepth(b.x, b.y, 22);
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
          const heightOff = b.kind === BuildingType.Castle ? 44 : 38;
          bnSp.position.set(pos.x + 6, pos.y - heightOff);
          bnSp.tint = getPlayerColor(b.ownerId).num;
          bnSp.zIndex = isoDepth(b.x, b.y, 26);
        }

        // Growing golden wheat fields around completed Farms!
        if (b.kind === BuildingType.Farm) {
          const stage = Math.min(3, Math.floor(((this.elapsed * 0.25 + b.index) % 4)));
          const plotOffsets = [[-2, 0], [-2, 1], [-1, 2], [2, 1]];
          for (const [dx, dy] of plotOffsets) {
            const fx = b.x + dx;
            const fy = b.y + dy;
            const ft = map.get(fx, fy);
            if (!ft || ft.terrain !== Terrain.Grass || map.isBlockedByBuilding(fx, fy)) continue;
            const fPos = tileToIso(fx, fy, ft.elevation);
            const wSp = this.roadPool.acquire(this.sprites.get(`wheat_${stage}`));
            wSp.anchor.set(0.5, 48 / 92);
            wSp.position.set(fPos.x, fPos.y);
          }
        }
      } else {
        // Clean construction progress pill bar
        const bw = 36;
        const bx = pos.x - bw / 2;
        const by = pos.y - 50;
        this.fxGfx.roundRect(bx, by, bw, 5, 2).fill({ color: 0x151a20, alpha: 0.85 });
        this.fxGfx.roundRect(bx + 1, by + 1, Math.max(2, (bw - 2) * b.constructionProgress), 3, 1.5).fill({ color: 0xf4c44e });
      }

      // Damaged building HP bar
      if (b.hp < b.maxHp) {
        const bw = 40;
        const bx = pos.x - bw / 2;
        const by = pos.y - 58;
        const ratio = Math.max(0, b.hp / b.maxHp);
        const col = ratio > 0.5 ? 0x52d17c : ratio > 0.25 ? 0xf2b84b : 0xe5534b;
        this.fxGfx.roundRect(bx, by, bw, 5, 2).fill({ color: 0x151a20, alpha: 0.85 });
        this.fxGfx.roundRect(bx + 1, by + 1, Math.max(2, (bw - 2) * ratio), 3, 1.5).fill({ color: col });
      }
    }

    // ── 4. Animated Decorations (Zierobjekte) ────────────────────────
    for (const dec of loop.decorations.getDecorations()) {
      if (dec.x < bounds.minX || dec.x > bounds.maxX || dec.y < bounds.minY || dec.y > bounds.maxY) {
        continue;
      }
      if (!loop.state.showFullMap && !map.isExplored(dec.x, dec.y)) continue;
      const elev = map.get(dec.x, dec.y)?.elevation ?? 0;
      const pos = tileToIso(dec.x, dec.y, elev);
      const nat = spriteNationKey(dec.nation);
      // Mix animated fountain/lantern/flowers with faction monuments for joyful variety!
      let texKey = `${nat}_decor_${dec.tier}`;
      if (dec.id % 3 === 1 && dec.tier === 'small') {
        texKey = `decor_flowers_${Math.floor(this.elapsed * 2.5 + dec.id) & 1}`;
      } else if (dec.id % 3 === 2 && dec.tier === 'small') {
        texKey = `decor_lantern_${Math.floor(this.elapsed * 5 + dec.id) & 1}`;
      } else if (dec.id % 2 === 0 && dec.tier === 'medium') {
        texKey = `decor_fountain_${Math.floor(this.elapsed * 5 + dec.id) % 3}`;
      }
      const dSp = this.worldPool.acquire(this.sprites.get(texKey));
      dSp.anchor.set(0.5, 0.8);
      dSp.position.set(pos.x, pos.y);
      dSp.zIndex = isoDepth(dec.x, dec.y, 16);
    }

    // ── 5. Stacked Ground Resource Crates ────────────────────────────
    const pileCounts = new Map<string, number>();
    for (const item of loop.economy.logistics.getItems()) {
      if (item.x < bounds.minX || item.x > bounds.maxX || item.y < bounds.minY || item.y > bounds.maxY) {
        continue;
      }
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
      const elev = map.get(tx, ty)?.elevation ?? 0;
      const pos = tileToIso(bd.x, bd.z, elev);
      const wf = Math.floor(this.elapsed * 7 + i) & 1;
      const sp = this.worldPool.acquire(this.sprites.get(`bird_${wf}`));
      sp.anchor.set(0.5, 0.5);
      sp.position.set(pos.x, pos.y - 44);
      if (Math.cos(bd.yaw) < 0) sp.scale.x = -1;
      sp.zIndex = isoDepth(bd.x, bd.z, 65);
    }

    // ── 7. Animated Settlers, Soldiers & Visible Carried Wares ───────
    const seenUnits = new Set<number>();
    for (const u of loop.unitManager.getAliveUnits()) {
      if (u.isGarrisoned() || u.isInsideBuilding) continue;
      if (u.x < bounds.minX - 1 || u.x > bounds.maxX + 1 || u.y < bounds.minY - 1 || u.y > bounds.maxY + 1) {
        continue;
      }
      const ut = map.get(Math.round(u.x), Math.round(u.y));
      const visible = loop.state.showFullMap || (ut?.visibility ?? 0) > 0;
      if (!visible && !loop.diplomacy.areAllies(localPlayerId, u.ownerId)) continue;

      seenUnits.add(u.id);
      let sm = this.unitSmoothPos.get(u.id);
      if (!sm) {
        sm = { x: u.x, y: u.y, facingFlip: false };
        this.unitSmoothPos.set(u.id, sm);
      } else {
        const dx = u.x - sm.x;
        const dy = u.y - sm.y;
        if (Math.hypot(dx, dy) > 0.01) {
          const facing = velocityToIsoFacing(dx, dy);
          sm.facingFlip = facing === 'sw' || facing === 'nw';
        }
        const lerp = Math.min(1, dt * 11);
        sm.x += dx * lerp;
        sm.y += dy * lerp;
      }

      const elev = map.getHeightAt(sm.x, sm.y) / 0.6;
      const pos = tileToIso(sm.x, sm.y, elev);

      // Selected ring underneath unit
      if (overlay.selectedUnitIds.has(u.id)) {
        this.overlayGfx.ellipse(pos.x, pos.y + 1, 14, 7).stroke({ color: 0xffe066, width: 2.2 });
      }

      const uTex = this.sprites.unitTexture(u.kind, u.state, Boolean(u.carrying), u.workTool, animStep + u.id);
      const uSp = this.worldPool.acquire(uTex);
      uSp.anchor.set(0.5, 0.86);
      uSp.position.set(pos.x, pos.y);
      if (sm.facingFlip) uSp.scale.x = -1;
      // Subtle player-colored tunic tint (keeps skin & details warm and crisp)
      const pCol = getPlayerColor(u.ownerId || 1).num;
      uSp.tint = u.ownerId === 1 ? 0xffcfc9 : pCol;
      uSp.zIndex = isoDepth(sm.x, sm.y, 20);

      // Visible carried ware held in front of carrier!
      if (u.carrying) {
        const wareSp = this.worldPool.acquire(this.sprites.get(this.sprites.wareKey(u.carrying.resource)));
        wareSp.anchor.set(0.5, 0.5);
        wareSp.position.set(pos.x + (sm.facingFlip ? -7 : 7), pos.y - 16);
        wareSp.zIndex = isoDepth(sm.x, sm.y, 21);
      }

      // Tiny player-colored dot & HP bar for military units
      if (u.canFight()) {
        const barW = 18;
        const hpRatio = Math.max(0, u.hp / Math.max(1, u.getMaxHp()));
        this.fxGfx.rect(pos.x - barW / 2, pos.y - 34, barW, 3).fill({ color: 0x11161c, alpha: 0.85 });
        this.fxGfx.rect(pos.x - barW / 2, pos.y - 34, barW * hpRatio, 3).fill({ color: pCol });
      }
    }
    // Prune dead units from interpolation cache
    if (this.unitSmoothPos.size > loop.unitManager.units.length + 32) {
      for (const id of this.unitSmoothPos.keys()) {
        if (!seenUnits.has(id)) this.unitSmoothPos.delete(id);
      }
    }

    // ── 8. Settlers IV Build-Help Spots & Placement / Road Previews ──
    this.renderBuildAndRoadHelpers(loop, bounds, overlay);

    // ── 9. Combat Arrows, Order Chevrons & Ally Map Pings ────────────
    this.renderEffects(loop, overlay);

    this.terrainPool.endFrame();
    this.roadPool.endFrame();
    this.helpPool.endFrame();
    this.worldPool.endFrame();
  }

  private renderBuildAndRoadHelpers(
    loop: GameLoop,
    bounds: { minX: number; maxX: number; minY: number; maxY: number },
    overlay: RenderOverlayState,
  ): void {
    const map = loop.map;
    const localPlayerId = loop.localPlayerId;

    // Show classic Settlers IV Build-Help spots whenever placing a building!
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
        if ((s.x + s.y) % 2 !== 0) continue; // declutter grid density on phone screen
        const elev = map.get(s.x, s.y)?.elevation ?? 0;
        const pos = tileToIso(s.x, s.y, elev);
        const hSp = this.helpPool.acquire(this.sprites.get(`help_${s.kind}`));
        hSp.anchor.set(0.5, 0.5);
        hSp.position.set(pos.x, pos.y);
        hSp.scale.set(0.68 * pulse);
      }
    }

    // Translucent Building / Decoration Placement Preview Ghost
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
          gSp.anchor.set(0.5, 0.77);
          gSp.position.set(pos.x, pos.y);
          gSp.alpha = 0.72;
          gSp.tint = valid ? 0xd8ffe4 : 0xff9a9a;
          gSp.zIndex = isoDepth(x, y, 40);
        }
      }
    }

    // Road Drag-Pave Preview Line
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

  private renderEffects(loop: GameLoop, overlay: RenderOverlayState): void {
    const map = loop.map;

    // Ground tap order chevrons / sparks / heal rings
    for (const fx of overlay.groundMarkers) {
      const t = Math.min(1, fx.age / 0.7);
      const elev = map.get(Math.round(fx.x), Math.round(fx.y))?.elevation ?? 0;
      const pos = tileToIso(fx.x, fx.y, elev);
      const r = 8 + t * 18;
      this.fxGfx.ellipse(pos.x, pos.y, r, r * 0.5).stroke({ color: fx.color, width: 2.5, alpha: 1 - t });
    }

    // Arcing defensive arrows
    for (const ar of overlay.arrows) {
      const t = Math.min(1, ar.age / Math.max(0.05, ar.duration));
      const p1 = tileToIso(ar.fromX, ar.fromY, map.get(Math.round(ar.fromX), Math.round(ar.fromY))?.elevation ?? 0);
      const p2 = tileToIso(ar.toX, ar.toY, map.get(Math.round(ar.toX), Math.round(ar.toY))?.elevation ?? 0);
      const ax = p1.x + (p2.x - p1.x) * t;
      const ay = p1.y + (p2.y - p1.y) * t - Math.sin(t * Math.PI) * 34;
      this.fxGfx.circle(ax, ay, 2.5).fill({ color: 0xfff0b3 });
    }

    // Pulsing Couch Co-op Ally Map Pings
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
      this.overlayGfx.moveTo(left.x, left.y).lineTo(top.x, top.y).stroke({ color, width: 2.4, alpha: 0.85 });
    }
    if (e !== ownerId) {
      this.overlayGfx.moveTo(top.x, top.y).lineTo(right.x, right.y).stroke({ color, width: 2.4, alpha: 0.85 });
    }
    if (s !== ownerId) {
      this.overlayGfx.moveTo(right.x, right.y).lineTo(bot.x, bot.y).stroke({ color, width: 2.4, alpha: 0.85 });
    }
    if (w !== ownerId) {
      this.overlayGfx.moveTo(bot.x, bot.y).lineTo(left.x, left.y).stroke({ color, width: 2.4, alpha: 0.85 });
    }
  }

  dispose(): void {
    if (!this.initialized) return;
    this.initialized = false;
    this.app.destroy(false, { children: true });
  }
}
