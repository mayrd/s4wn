/**
 * S4WN v3 — PixiJS Isometric Sprite Bank
 *
 * Loads our 4 crisp @2x WebP/JSON sprite atlases and maps simulation enums
 * (BuildingType, ResourceType, UnitKind, Terrain) to exact atlas texture keys.
 */

import { Assets, Spritesheet, Texture } from 'pixi.js';
import { SPRITE_ATLASES, versionedAssetUrl } from '../app/AssetManifest';
import { BuildingType, ResourceType } from '../economy/types';
import { Terrain, UnitKind, UnitState } from '../game/types';

export class IsoSpriteBank {
  private textures = new Map<string, Texture>();
  private loaded = false;

  async load(): Promise<void> {
    if (this.loaded) return;
    const urls = [
      versionedAssetUrl(SPRITE_ATLASES.terrainJson),
      versionedAssetUrl(SPRITE_ATLASES.natureJson),
      versionedAssetUrl(SPRITE_ATLASES.buildingsJson),
      versionedAssetUrl(SPRITE_ATLASES.unitsJson),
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

  /** Map BuildingType + faction + constructionProgress to sprite texture. */
  buildingTexture(
    kind: BuildingType,
    nation: 'romans' | 'vikings' | 'mayans',
    constructionProgress: number,
  ): Texture {
    if (constructionProgress < 1.0) {
      const stage = Math.min(3, Math.max(0, Math.floor(constructionProgress * 4)));
      return this.get(`construct_${stage}`);
    }
    return this.get(`${nation}_${this.buildingSuffix(kind)}`);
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

  /** Choose 4-direction animated settler/soldier texture based on role, state, facing & frame phases. */
  unitTexture(
    kind: UnitKind,
    state: UnitState,
    carrying: boolean,
    workTool: string | null | undefined,
    isBackFacing: boolean,
    walkFrame: number,
    idleFrame = 0,
    workFrame = 0,
  ): Texture {
    const wf = ((walkFrame % 6) + 6) % 6;
    const af = ((idleFrame % 4) + 4) % 4;
    const kf = ((workFrame % 4) + 4) % 4;
    const dir = isBackFacing ? 'back' : 'front';

    if (kind === UnitKind.Swordsman || kind === UnitKind.SquadLeader) {
      if (state === UnitState.Fighting) return this.get(`swordsman_work_${kf}`);
      return this.get(state === UnitState.Moving ? `swordsman_${dir}_${wf}` : `swordsman_idle_${dir}_${af}`);
    }
    if (kind === UnitKind.Bowman) {
      if (state === UnitState.Fighting) return this.get(`archer_work_${kf}`);
      return this.get(state === UnitState.Moving ? `archer_${dir}_${wf}` : `archer_idle_${dir}_${af}`);
    }
    if (kind === UnitKind.Geologist) {
      if (state === UnitState.Working) return this.get(`geologist_work_${kf}`);
      return this.get(state === UnitState.Moving ? `geologist_${dir}_${wf}` : `geologist_idle_${dir}_${af}`);
    }
    if (kind === UnitKind.Worker) {
      const role =
        workTool === 'axe'
          ? 'woodcutter'
          : workTool === 'pickaxe'
            ? 'miner'
            : workTool === 'scythe'
              ? 'farmer'
              : 'builder';
      if (state === UnitState.Working) return this.get(`${role}_work_${kf}`);
      return this.get(state === UnitState.Moving ? `${role}_${dir}_${wf}` : `${role}_idle_${dir}_${af}`);
    }
    if (carrying) {
      return this.get(state === UnitState.Moving ? `settler_carry_${dir}_${wf}` : `settler_carry_idle_${dir}_${af}`);
    }
    return this.get(state === UnitState.Moving ? `settler_${dir}_${wf}` : `settler_idle_${dir}_${af}`);
  }
}
