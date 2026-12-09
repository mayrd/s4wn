/**
 * S4WN v2 — glTF 2.0 (.glb) Asset Container Cache (All 5 Nations)
 *
 * Preloads only the active match's nations via SceneLoader.LoadAssetContainerAsync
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
import { BuildingType, ResourceType } from '../economy/types';
import { UnitKind } from '../game/types';
import { selectBuildingVariantIndex } from '../game/BuildingSockets';
import { REQUIRED_ASSETS, PlayableNation, versionedAssetUrl } from '../app/AssetManifest';

export function resolveResourceGlbUrl(type: ResourceType): string {
  const r = REQUIRED_ASSETS.resources;
  switch (type) {
    case ResourceType.Wood:       return r.wood;
    case ResourceType.IronOre:    return r.iron_ore;
    case ResourceType.Coal:       return r.coal;
    case ResourceType.Gold:       return r.gold;
    case ResourceType.Stone:      return r.stone;
    case ResourceType.Sulfur:     return r.sulfur;
    case ResourceType.Fish:       return r.fish;
    case ResourceType.Grain:      return r.grain;
    case ResourceType.Meat:       return r.meat;
    case ResourceType.Water:      return r.water;
    case ResourceType.Honey:      return r.honey;
    case ResourceType.Planks:     return r.planks;
    case ResourceType.Tools:      return r.tools;
    case ResourceType.Weapons:    return r.weapons;
    case ResourceType.Bread:      return r.bread;
    case ResourceType.Flour:      return r.flour;
    case ResourceType.IronIngots: return r.iron_ingots;
    case ResourceType.Mead:       return r.mead;
    case ResourceType.Wine:       return r.wine;
    default:                      return r.wood;
  }
}

export function resolveBuildingGlbUrl(
  kind: BuildingType,
  nation: PlayableNation = 'romans',
  buildingIndex?: number,
  x = 0,
  y = 0,
): string {
  const pack = REQUIRED_ASSETS.models[nation].buildings as Record<string, string>;
  const variants = REQUIRED_ASSETS.buildingVariants[nation];

  const pickVariant = (key: keyof typeof variants, fallback: string): string => {
    const list = variants[key];
    if (buildingIndex === undefined || !list || list.length <= 1) return fallback;
    return list[selectBuildingVariantIndex(buildingIndex, x, y, list.length)] ?? fallback;
  };

  switch (kind) {
    case BuildingType.Castle:
    case BuildingType.Fortress:
    case BuildingType.DarkFortress:
      return pack.castle;
    case BuildingType.GuardTower:
      return pack.guard_tower;
    case BuildingType.Barracks:
    case BuildingType.DemonGate:
      return pack.barracks;
    case BuildingType.Woodcutter:
      return pickVariant('woodcutter', pack.woodcutter);
    case BuildingType.Forester:
      return pack.forester;
    case BuildingType.Sawmill:
      return pack.sawmill;
    case BuildingType.Farm:
    case BuildingType.TrojanFarm:
      return pickVariant('farm', pack.farm);
    case BuildingType.Mill:
      return pack.mill ?? pack.farm;
    case BuildingType.Bakery:
      return pack.bakery ?? pack.residence;
    case BuildingType.Apiary:
      return pack.apiary ?? pack.farm;
    case BuildingType.MeadMaker:
      return pack.mead_maker ?? pack.residence;
    case BuildingType.AgaveFarm:
      return pack.agave_farm ?? pack.farm;
    case BuildingType.Distillery:
      return pack.distillery ?? pack.residence;
    case BuildingType.OilPress:
      return pack.oil_press ?? pack.residence;
    case BuildingType.PowderMill:
      return pack.powder_mill ?? pack.weaponsmith;
    case BuildingType.MushroomFarm:
      return pack.mushroom_farm ?? pack.farm;
    case BuildingType.DarkGarden:
      return pack.dark_garden ?? pack.forester;
    case BuildingType.DarkTemple:
      return pack.dark_temple ?? pack.castle;
    case BuildingType.CoalMine:
    case BuildingType.IronOreMine:
    case BuildingType.GoldMine:
    case BuildingType.SulfurMine:
      return pack.mine;
    case BuildingType.IronSmelter:
    case BuildingType.GoldSmelter:
      return pack.smelter;
    case BuildingType.Weaponsmith:
    case BuildingType.Toolsmith:
      return pack.weaponsmith;
    case BuildingType.StorageYard:
    case BuildingType.Storehouse:
      return pack.storage_yard;
    default:
      return pickVariant('residence', pack.residence);
  }
}

export function resolveUnitGlbUrl(kind: UnitKind, nation: PlayableNation = 'romans'): string {
  const u = REQUIRED_ASSETS.models[nation].units;
  switch (kind) {
    case UnitKind.Swordsman:
      return u.swordsman;
    case UnitKind.Bowman:
      return u.bowman;
    case UnitKind.Pioneer:
      return u.pioneer;
    case UnitKind.Geologist:
      return REQUIRED_ASSETS.specialists.geologist;
    case UnitKind.Thief:
      return REQUIRED_ASSETS.specialists.thief;
    case UnitKind.Gardener:
      return REQUIRED_ASSETS.specialists.gardener;
    case UnitKind.Shaman:
      return REQUIRED_ASSETS.specialists.shaman;
    case UnitKind.SquadLeader:
      return u.swordsman;
    case UnitKind.WarMachine:
      return REQUIRED_ASSETS.warMachines[nation] ?? REQUIRED_ASSETS.warMachines.romans;
    case UnitKind.DonkeyCart:
      return REQUIRED_ASSETS.specialists.donkey_cart;
    default:
      return u.settler;
  }
}

export class GlbAssetCache {
  private containers = new Map<string, AssetContainer>();

  constructor(private scene: Scene) {}

  /** Preload only the specified nations (including architectural variations, monuments & war machines) + shared 3D resource, nature & specialist GLBs. */
  async preloadNations(nations: PlayableNation[], includeCityProps = true): Promise<void> {
    const urls = new Set<string>();
    for (const nation of nations) {
      const pack = REQUIRED_ASSETS.models[nation];
      for (const u of Object.values(pack.buildings)) urls.add(u);
      for (const u of Object.values(pack.units)) urls.add(u);
      const variants = REQUIRED_ASSETS.buildingVariants[nation];
      for (const list of Object.values(variants)) {
        for (const u of list) urls.add(u);
      }
      const monuments = REQUIRED_ASSETS.monuments[nation];
      if (monuments) {
        for (const u of Object.values(monuments)) urls.add(u);
      }
      const wm = REQUIRED_ASSETS.warMachines[nation];
      if (wm) urls.add(wm);
    }
    for (const u of Object.values(REQUIRED_ASSETS.resources)) {
      urls.add(u);
    }
    for (const u of Object.values(REQUIRED_ASSETS.nature)) {
      urls.add(u);
    }
    for (const u of Object.values(REQUIRED_ASSETS.specialists)) {
      urls.add(u);
    }
    for (const u of Object.values(REQUIRED_ASSETS.ships)) {
      urls.add(u);
    }
    if (includeCityProps) {
      for (const u of Object.values(REQUIRED_ASSETS.props)) {
        urls.add(u);
      }
    }

    await Promise.all(
      Array.from(urls).map(async (url) => {
        if (this.containers.has(url)) return;
        const slash = url.lastIndexOf('/');
        const rootUrl = url.slice(0, slash + 1);
        const filename = versionedAssetUrl(url.slice(slash + 1));
        try {
          const container = await SceneLoader.LoadAssetContainerAsync(rootUrl, filename, this.scene, undefined, '.glb');
          this.containers.set(url, container);
        } catch (err) {
          console.warn(`[GlbAssetCache] Failed to preload ${url}:`, err);
        }
      }),
    );
  }

  has(url: string): boolean {
    return this.containers.has(url);
  }

  /**
   * Instantiate a preloaded nature GLB once and bind a ThinInstance matrix buffer
   * to each sub-mesh so hundreds of sculpted trees/bushes/boulders render in minimal draw calls.
   */
  createThinInstanceMeshes(
    url: string,
    matrices: Float32Array,
    prefix: string,
  ): import('@babylonjs/core').Mesh[] | null {
    const container = this.containers.get(url);
    if (!container || matrices.length === 0) return null;

    const result = container.instantiateModelsToScene((name) => `${prefix}-${name}`, false);
    const out: import('@babylonjs/core').Mesh[] = [];
    for (const node of result.rootNodes) {
      for (const child of node.getChildMeshes(false)) {
        if ('thinInstanceSetBuffer' in child) {
          const mesh = child as import('@babylonjs/core').Mesh;
          mesh.parent = null;
          mesh.position.set(0, 0, 0);
          mesh.rotationQuaternion = null;
          mesh.rotation.set(0, 0, 0);
          mesh.scaling.set(1, 1, 1);
          mesh.isPickable = false;
          mesh.alwaysSelectAsActiveMesh = true;
          mesh.doNotSyncBoundingInfo = true;
          mesh.thinInstanceSetBuffer('matrix', matrices, 16, true);
          mesh.freezeWorldMatrix();
          out.push(mesh);
        }
      }
      node.dispose();
    }
    return out.length > 0 ? out : null;
  }

  instantiateWithAnimations(
    url: string,
    ownerId: number,
    prefix: string,
  ): { root: TransformNode; animationGroups: import('@babylonjs/core').AnimationGroup[] } | null {
    const container = this.containers.get(url);
    if (!container) return null;

    const result = container.instantiateModelsToScene((name) => `${prefix}-${name}`, false);
    const root = new TransformNode(prefix, this.scene);
    for (const node of result.rootNodes) {
      node.parent = root;
    }

    // Subtle enemy banner accent so Player 2 is unmistakably hostile
    if (ownerId === 2) {
      for (const mesh of root.getChildMeshes()) {
        const mat = mesh.material;
        if (mat && mat.name.includes('team_banner')) {
          const cloned = mat.clone(`${prefix}-enemy-mat`);
          if (cloned && 'albedoColor' in cloned) {
            (cloned as PBRMaterial).albedoColor = new Color3(0.22, 0.45, 0.85);
          }
          mesh.material = cloned;
        }
      }
    }

    // Stop auto-playing groups so UnitRenderer controls state transitions cleanly
    for (const ag of result.animationGroups) {
      ag.stop();
    }

    return { root, animationGroups: result.animationGroups };
  }

  instantiate(url: string, ownerId: number, prefix: string): TransformNode | null {
    return this.instantiateWithAnimations(url, ownerId, prefix)?.root ?? null;
  }

  dispose(): void {
    for (const c of this.containers.values()) {
      c.dispose();
    }
    this.containers.clear();
  }
}
