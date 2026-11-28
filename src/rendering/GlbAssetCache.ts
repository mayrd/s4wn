/**
 * S4WN v2 — glTF 2.0 (.glb) Asset Container Cache (Multi-Nation)
 *
 * Preloads Roman & Viking .glb prefabs via SceneLoader.LoadAssetContainerAsync
 * and instantiates reusable entities via container.instantiateModelsToScene().
 */

import {
  Scene,
  SceneLoader,
  AssetContainer,
  TransformNode,
  PBRMaterial,
  Color3,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import { BuildingType } from '../economy/types';
import { UnitKind } from '../game/types';
import { REQUIRED_ASSETS, PlayableNation } from '../app/AssetManifest';

export function resolveBuildingGlbUrl(kind: BuildingType, nation: PlayableNation = 'romans'): string {
  if (nation === 'vikings') {
    const v = REQUIRED_ASSETS.models.vikings.buildings;
    switch (kind) {
      case BuildingType.Castle:
      case BuildingType.Fortress:
        return v.castle;
      case BuildingType.GuardTower:
        return v.guard_tower;
      case BuildingType.Barracks:
        return v.barracks;
      case BuildingType.Woodcutter:
        return v.woodcutter;
      case BuildingType.Forester:
        return v.forester;
      case BuildingType.Sawmill:
        return v.sawmill;
      case BuildingType.Farm:
        return v.farm;
      case BuildingType.Apiary:
        return v.apiary;
      case BuildingType.MeadMaker:
        return v.mead_maker;
      case BuildingType.CoalMine:
      case BuildingType.IronOreMine:
      case BuildingType.GoldMine:
      case BuildingType.SulfurMine:
        return v.mine;
      case BuildingType.IronSmelter:
      case BuildingType.GoldSmelter:
        return v.smelter;
      case BuildingType.Weaponsmith:
      case BuildingType.Toolsmith:
        return v.weaponsmith;
      case BuildingType.StorageYard:
      case BuildingType.Storehouse:
        return v.storage_yard;
      default:
        return v.residence;
    }
  }

  const r = REQUIRED_ASSETS.models.romans.buildings;
  switch (kind) {
    case BuildingType.Castle:
    case BuildingType.Fortress:
      return r.castle;
    case BuildingType.GuardTower:
      return r.guard_tower;
    case BuildingType.Barracks:
      return r.barracks;
    case BuildingType.Woodcutter:
      return r.woodcutter;
    case BuildingType.Forester:
      return r.forester;
    case BuildingType.Sawmill:
      return r.sawmill;
    case BuildingType.Farm:
      return r.farm;
    case BuildingType.Mill:
      return r.mill;
    case BuildingType.Bakery:
      return r.bakery;
    case BuildingType.CoalMine:
    case BuildingType.IronOreMine:
    case BuildingType.GoldMine:
    case BuildingType.SulfurMine:
      return r.mine;
    case BuildingType.IronSmelter:
    case BuildingType.GoldSmelter:
      return r.smelter;
    case BuildingType.Weaponsmith:
    case BuildingType.Toolsmith:
      return r.weaponsmith;
    case BuildingType.StorageYard:
    case BuildingType.Storehouse:
      return r.storage_yard;
    default:
      return r.residence;
  }
}

export function resolveUnitGlbUrl(kind: UnitKind, nation: PlayableNation = 'romans'): string {
  const u = nation === 'vikings' ? REQUIRED_ASSETS.models.vikings.units : REQUIRED_ASSETS.models.romans.units;
  switch (kind) {
    case UnitKind.Swordsman:
      return u.swordsman;
    case UnitKind.Bowman:
      return u.bowman;
    case UnitKind.Pioneer:
      return u.pioneer;
    default:
      return u.settler;
  }
}

export class GlbAssetCache {
  private containers = new Map<string, AssetContainer>();
  private loading = false;

  constructor(private scene: Scene) {}

  async preloadAll(): Promise<void> {
    if (this.loading) return;
    this.loading = true;

    const urls = [
      ...Object.values(REQUIRED_ASSETS.models.romans.buildings),
      ...Object.values(REQUIRED_ASSETS.models.romans.units),
      ...Object.values(REQUIRED_ASSETS.models.vikings.buildings),
      ...Object.values(REQUIRED_ASSETS.models.vikings.units),
    ];

    await Promise.all(
      urls.map(async (url) => {
        if (this.containers.has(url)) return;
        const slash = url.lastIndexOf('/');
        const rootUrl = url.slice(0, slash + 1);
        const filename = url.slice(slash + 1);
        try {
          const container = await SceneLoader.LoadAssetContainerAsync(rootUrl, filename, this.scene);
          this.containers.set(url, container);
        } catch (err) {
          console.warn(`[GlbAssetCache] Failed to preload ${url}:`, err);
        }
      }),
    );
  }

  instantiate(url: string, ownerId: number, prefix: string): TransformNode | null {
    const container = this.containers.get(url);
    if (!container) return null;

    const result = container.instantiateModelsToScene((name) => `${prefix}-${name}`, false);
    const root = new TransformNode(prefix, this.scene);
    for (const node of result.rootNodes) {
      node.parent = root;
    }

    // Ensure clear visual distinction for enemy team banners/tunics
    const tint = ownerId === 2 ? new Color3(0.22, 0.45, 0.85) : null;
    if (tint) {
      for (const mesh of root.getChildMeshes()) {
        const mat = mesh.material;
        if (mat && (mat.name.includes('team_banner') || mat.name.includes('crimson'))) {
          const cloned = mat.clone(`${prefix}-enemy-mat`);
          if (cloned && 'albedoColor' in cloned) {
            (cloned as PBRMaterial).albedoColor = tint;
          }
          mesh.material = cloned;
        }
      }
    }

    return root;
  }

  dispose(): void {
    for (const c of this.containers.values()) {
      c.dispose();
    }
    this.containers.clear();
  }
}
