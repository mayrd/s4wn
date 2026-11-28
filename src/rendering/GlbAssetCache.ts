/**
 * S4WN v2 — glTF 2.0 (.glb) Asset Container Cache
 *
 * Preloads .glb prefabs via SceneLoader.LoadAssetContainerAsync and instantiates
 * reusable entities via container.instantiateModelsToScene().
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
import { REQUIRED_ASSETS } from '../app/AssetManifest';

export function resolveBuildingGlbUrl(kind: BuildingType): string {
  const b = REQUIRED_ASSETS.models.buildings;
  switch (kind) {
    case BuildingType.Castle:
    case BuildingType.Fortress:
      return b.castle;
    case BuildingType.GuardTower:
      return b.guard_tower;
    case BuildingType.Barracks:
      return b.barracks;
    case BuildingType.Woodcutter:
      return b.woodcutter;
    case BuildingType.Forester:
      return b.forester;
    case BuildingType.Sawmill:
      return b.sawmill;
    case BuildingType.Farm:
      return b.farm;
    case BuildingType.Mill:
      return b.mill;
    case BuildingType.Bakery:
      return b.bakery;
    case BuildingType.CoalMine:
    case BuildingType.IronOreMine:
    case BuildingType.GoldMine:
    case BuildingType.SulfurMine:
      return b.mine;
    case BuildingType.IronSmelter:
    case BuildingType.GoldSmelter:
      return b.smelter;
    case BuildingType.Weaponsmith:
    case BuildingType.Toolsmith:
      return b.weaponsmith;
    case BuildingType.StorageYard:
    case BuildingType.Storehouse:
      return b.storage_yard;
    default:
      return b.residence;
  }
}

export function resolveUnitGlbUrl(kind: UnitKind): string {
  const u = REQUIRED_ASSETS.models.units;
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
      ...Object.values(REQUIRED_ASSETS.models.buildings),
      ...Object.values(REQUIRED_ASSETS.models.units),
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

    // Recolor team-accent materials for Enemy (Player 2) to cobalt blue
    if (ownerId === 2) {
      for (const mesh of root.getChildMeshes()) {
        const mat = mesh.material;
        if (mat && (mat.name.includes('team_banner') || mat.name.includes('crimson') || mat.name.includes('tunic'))) {
          const cloned = mat.clone(`${prefix}-enemy-mat`);
          if (cloned && 'albedoColor' in cloned) {
            (cloned as PBRMaterial).albedoColor = new Color3(0.22, 0.45, 0.85);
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
