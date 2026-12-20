/**
 * S4WN v3 — PixiJS Isometric Sprite Bank
 *
 * Loads our 4 crisp @2x WebP/JSON sprite atlases and maps simulation enums
 * (BuildingType, ResourceType, UnitKind, Terrain) to exact atlas texture keys.
 */

import { Assets, Rectangle, Spritesheet, Texture } from 'pixi.js';
import { SPRITE_ATLASES, versionedAssetUrl } from '../app/AssetManifest';
import { BuildingType, ResourceType } from '../economy/types';
import { Terrain, UnitKind, UnitState } from '../game/types';
import { computeConstructionVisuals, getBuildingSilhouette } from './BuildingSilhouettes';
import { borderStoneSpriteKey } from './IsoBorderStones';
import { resolveUnitSpriteKey, type CanonicalWalkDir } from './IsoAnimationMath';

export class IsoSpriteBank {
  private textures = new Map<string, Texture>();
  private sliceCache = new Map<string, Texture>();
  private loaded = false;

  async load(): Promise<void> {
    if (this.loaded) return;
    const urls = [
      versionedAssetUrl(SPRITE_ATLASES.terrainJson),
      versionedAssetUrl(SPRITE_ATLASES.natureJson),
      versionedAssetUrl(SPRITE_ATLASES.buildingsJson),
      versionedAssetUrl(SPRITE_ATLASES.unitsJson),
      versionedAssetUrl(SPRITE_ATLASES.unitsTunicJson),
      versionedAssetUrl(SPRITE_ATLASES.unitsWalkJson),
      versionedAssetUrl(SPRITE_ATLASES.unitsWalkTunicJson),
    ];

    const sheets = await Promise.all(
      urls.map((u) => Assets.load<Spritesheet>(u).catch(() => null)),
    );

    for (const sheet of sheets) {
      if (!sheet?.textures) continue;
      for (const [key, tex] of Object.entries(sheet.textures)) {
        this.textures.set(key, tex);
      }
    }
    this.loaded = true;
  }

  get(key: string): Texture {
    return this.textures.get(key) ?? Texture.EMPTY;
  }

  has(key: string): boolean {
    return this.textures.has(key);
  }

  /** Map terrain type + tile coordinate modulo grid + water animation frame to atlas key. */
  terrainKey(terrain: Terrain, tx: number, ty: number, waterFrame: number): string {
    const m = (n: number, k: number) => ((n % k) + k) % k;
    const wf = waterFrame % 6;
    switch (terrain) {
      case Terrain.Water:
        return `water_${wf}`;
      case Terrain.DeepWater:
        return `deep_water_${wf}`;
      case Terrain.Forest:
        return `forest_${m(ty, 3) * 3 + m(tx, 3)}`;
      case Terrain.Mountain:
        return `mountain_${m(ty, 3) * 3 + m(tx, 3)}`;
      case Terrain.Desert:
        return `desert_${m(ty, 2) * 2 + m(tx, 2)}`;
      case Terrain.Snow:
        return `snow_${m(ty, 2) * 2 + m(tx, 2)}`;
      case Terrain.Swamp:
        return `swamp_${m(ty, 2) * 2 + m(tx, 2)}`;
      default:
        return `grass_${m(ty, 4) * 4 + m(tx, 4)}`;
    }
  }

  /** Map BuildingType enum to architectural sprite suffix. */
  buildingSuffix(kind: BuildingType): string {
    switch (kind) {
      case BuildingType.Castle:
        return 'castle';
      case BuildingType.Woodcutter:
        return 'woodcutter';
      case BuildingType.Forester:
        return 'forester';
      case BuildingType.Sawmill:
        return 'sawmill';
      case BuildingType.Stonecutter:
        return 'stonecutter';
      case BuildingType.Mine:
      case BuildingType.CoalMine:
      case BuildingType.IronOreMine:
      case BuildingType.GoldMine:
      case BuildingType.SulfurMine:
        return 'mine';
      case BuildingType.Fisherman:
        return 'fisherman';
      case BuildingType.Waterworks:
        return 'waterworks';
      case BuildingType.Farm:
      case BuildingType.TrojanFarm:
      case BuildingType.AgaveFarm:
      case BuildingType.Vineyard:
        return 'farm';
      case BuildingType.Mill:
        return 'mill';
      case BuildingType.Bakery:
        return 'bakery';
      case BuildingType.Butcher:
      case BuildingType.Slaughterhouse:
      case BuildingType.PigRanch:
      case BuildingType.GoatRanch:
      case BuildingType.GooseRanch:
      case BuildingType.SheepRanch:
        return 'butcher';
      case BuildingType.Smelter:
      case BuildingType.IronSmelter:
      case BuildingType.GoldSmelter:
        return 'smelter';
      case BuildingType.Toolsmith:
        return 'toolsmith';
      case BuildingType.Weaponsmith:
      case BuildingType.WeaponFoundry:
        return 'weaponsmith';
      case BuildingType.SmallResidence:
        return 'residence_s';
      case BuildingType.MediumResidence:
      case BuildingType.LargeResidence:
        return 'residence_m';
      case BuildingType.StorageYard:
      case BuildingType.Storehouse:
        return 'storage';
      case BuildingType.GuardTower:
        return 'tower';
      case BuildingType.Fortress:
        return 'fortress';
      case BuildingType.Barracks:
        return 'barracks';
      case BuildingType.Healer:
        return 'healer';
      default:
        return 'residence_s';
    }
  }

  /** Full sprite key for a finished building (`nation_kind`). */
  buildingKey(kind: BuildingType, nation: 'romans' | 'vikings' | 'mayans'): string {
    return `${nation}_${this.buildingSuffix(kind)}`;
  }

  /**
   * Return a cached vertical slice of a finished building texture clipped from `cropTopPx`
   * down to the sprite bottom, preserving `orig` anchor alignment so construction grows
   * upward inside the target building's exact footprint and silhouette.
   */
  buildingConstructionSlice(key: string, cropTopPx: number): Texture {
    const baseTex = this.get(key);
    if (baseTex === Texture.EMPTY || !baseTex.source) return baseTex;

    const orig = baseTex.orig;
    const frame = baseTex.frame;
    const maxTop = Math.max(0, orig.height - 2);
    // Quantize to 0.5px increments (1 physical px at @2x retina) for stable cache hits
    const qTop = Math.round(Math.max(0, Math.min(maxTop, cropTopPx)) * 2) / 2;
    if (qTop <= 0.5) return baseTex;

    const cacheKey = `${key}:s${qTop}`;
    const cached = this.sliceCache.get(cacheKey);
    if (cached) return cached;

    const trim = baseTex.trim ?? new Rectangle(0, 0, frame.width, frame.height);
    const frameTopInOrig = trim.y;
    const frameBottomInOrig = trim.y + frame.height;
    const visTop = Math.max(qTop, frameTopInOrig);
    const visH = frameBottomInOrig - visTop;
    if (visH <= 0.5) {
      return Texture.EMPTY;
    }

    const offsetFromFrameTop = visTop - frameTopInOrig;
    const slice = new Texture({
      source: baseTex.source,
      frame: new Rectangle(frame.x, frame.y + offsetFromFrameTop, frame.width, visH),
      orig: new Rectangle(0, 0, orig.width, orig.height),
      trim: new Rectangle(trim.x, visTop, frame.width, visH),
    });
    this.sliceCache.set(cacheKey, slice);
    return slice;
  }

  /** Destroy derived vertical slice textures without destroying shared atlas TextureSources. */
  disposeSlices(): void {
    for (const tex of this.sliceCache.values()) {
      tex.destroy(false);
    }
    this.sliceCache.clear();
  }

  /** Map BuildingType + faction + constructionProgress to sprite texture. */
  buildingTexture(
    kind: BuildingType,
    nation: 'romans' | 'vikings' | 'mayans',
    constructionProgress: number,
  ): Texture {
    const key = this.buildingKey(kind, nation);
    if (constructionProgress < 1.0) {
      const sil = getBuildingSilhouette(key);
      const vis = computeConstructionVisuals(sil, constructionProgress);
      if (vis.revealFrac <= 0) {
        return this.get('construct_0');
      }
      return this.buildingConstructionSlice(key, vis.cropTopPx);
    }
    return this.get(key);
  }

  /** Map ResourceType to carried/crate ware sprite key. */
  wareKey(r: ResourceType): string {
    switch (r) {
      case ResourceType.Wood: return 'ware_wood';
      case ResourceType.Planks: return 'ware_planks';
      case ResourceType.Stone: return 'ware_stone';
      case ResourceType.Coal: return 'ware_coal';
      case ResourceType.IronOre: return 'ware_ironore';
      case ResourceType.IronIngots: return 'ware_iron';
      case ResourceType.Gold: return 'ware_gold';
      case ResourceType.Grain: return 'ware_grain';
      case ResourceType.Flour: return 'ware_flour';
      case ResourceType.Bread: return 'ware_bread';
      case ResourceType.Fish: return 'ware_fish';
      case ResourceType.Meat: return 'ware_meat';
      case ResourceType.Water: return 'ware_water';
      case ResourceType.Tools: return 'ware_tools';
      case ResourceType.Weapons: return 'ware_weapons';
      default: return 'ware_wood';
    }
  }

  /** Choose 8-direction animated settler/soldier walk or idle/crouch/work texture. */
  unitTexture(
    kind: UnitKind,
    state: UnitState,
    carrying: boolean,
    workTool: string | null | undefined,
    isBackFacing: boolean,
    walkFrame: number,
    idleFrame = 0,
    workFrame = 0,
    crouchFrame: number | null = null,
    walkDir?: CanonicalWalkDir | null,
  ): Texture {
    const key = resolveUnitSpriteKey(
      kind,
      state,
      carrying,
      workTool,
      isBackFacing,
      walkFrame,
      idleFrame,
      workFrame,
      crouchFrame,
      walkDir,
    );
    if (this.has(key)) return this.get(key);
    const fallbackWalk = resolveUnitSpriteKey(
      kind,
      state,
      carrying,
      workTool,
      isBackFacing,
      walkFrame,
      idleFrame,
      workFrame,
      crouchFrame,
    );
    if (this.has(fallbackWalk)) return this.get(fallbackWalk);
    const idleFallback = resolveUnitSpriteKey(
      kind,
      UnitState.Idle,
      carrying,
      workTool,
      isBackFacing,
      0,
      idleFrame,
    );
    return this.get(idleFallback);
  }

  /** Matching grayscale shaded tunic overlay (`{key}_tunic`) tinted with the owning player's color. */
  unitTunicTexture(
    kind: UnitKind,
    state: UnitState,
    carrying: boolean,
    workTool: string | null | undefined,
    isBackFacing: boolean,
    walkFrame: number,
    idleFrame = 0,
    workFrame = 0,
    crouchFrame: number | null = null,
    walkDir?: CanonicalWalkDir | null,
  ): Texture {
    const key = `${resolveUnitSpriteKey(
      kind,
      state,
      carrying,
      workTool,
      isBackFacing,
      walkFrame,
      idleFrame,
      workFrame,
      crouchFrame,
      walkDir,
    )}_tunic`;
    if (this.has(key)) return this.get(key);
    const fallbackWalk = `${resolveUnitSpriteKey(
      kind,
      state,
      carrying,
      workTool,
      isBackFacing,
      walkFrame,
      idleFrame,
      workFrame,
      crouchFrame,
    )}_tunic`;
    if (this.has(fallbackWalk)) return this.get(fallbackWalk);
    const idleFallback = `${resolveUnitSpriteKey(
      kind,
      UnitState.Idle,
      carrying,
      workTool,
      isBackFacing,
      0,
      idleFrame,
    )}_tunic`;
    return this.get(idleFallback);
  }

  /** Hand-painted Settlers IV Grenzstein texture for player 1..4 and variant 0..2. */
  borderStoneTexture(ownerId: number, variant: number): Texture {
    return this.get(borderStoneSpriteKey(ownerId, variant));
  }
}
