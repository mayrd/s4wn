/**
 * S4WN v2 — Physical Resource Item Renderer
 *
 * Renders ResourceItems from LogisticsManager as neat 2x2x2 stacked crates
 * on the terrain snapped to Map.getHeightAt(), sharing a color palette per
 * ResourceType with UnitRenderer (carried goods) and EffectsRenderer.
 */

import {
  Scene,
  TransformNode,
  MeshBuilder,
  StandardMaterial,
  Color3,
} from '@babylonjs/core';
import { Map as GameMap } from '../game/Map';
import { ResourceItem } from '../game/Logistics';
import { ResourceType } from '../economy/types';
import { GlbAssetCache, resolveResourceGlbUrl } from './GlbAssetCache';

export function getResourceColor(type: ResourceType): Color3 {
  switch (type) {
    case ResourceType.Wood:       return new Color3(0.48, 0.30, 0.14);
    case ResourceType.Planks:     return new Color3(0.76, 0.56, 0.30);
    case ResourceType.Stone:      return new Color3(0.62, 0.64, 0.68);
    case ResourceType.Coal:       return new Color3(0.18, 0.18, 0.20);
    case ResourceType.IronOre:    return new Color3(0.48, 0.42, 0.40);
    case ResourceType.IronIngots: return new Color3(0.72, 0.76, 0.82);
    case ResourceType.Gold:       return new Color3(0.95, 0.80, 0.18);
    case ResourceType.Sulfur:     return new Color3(0.90, 0.86, 0.22);
    case ResourceType.Grain:      return new Color3(0.88, 0.76, 0.28);
    case ResourceType.Flour:      return new Color3(0.95, 0.93, 0.86);
    case ResourceType.Bread:      return new Color3(0.82, 0.58, 0.24);
    case ResourceType.Fish:       return new Color3(0.38, 0.68, 0.85);
    case ResourceType.Meat:       return new Color3(0.78, 0.26, 0.26);
    case ResourceType.Water:      return new Color3(0.25, 0.60, 0.92);
    case ResourceType.Honey:      return new Color3(0.92, 0.68, 0.12);
    case ResourceType.Mead:       return new Color3(0.86, 0.55, 0.14);
    case ResourceType.Wine:       return new Color3(0.58, 0.12, 0.28);
    case ResourceType.Tools:      return new Color3(0.54, 0.58, 0.66);
    case ResourceType.Weapons:    return new Color3(0.82, 0.86, 0.92);
    default:                      return new Color3(0.72, 0.68, 0.58);
  }
}

export class ResourceRenderer {
  private nodes = new Map<number, TransformNode>();
  private materials = new Map<ResourceType, StandardMaterial>();

  constructor(private scene: Scene, private map: GameMap, private glbCache?: GlbAssetCache) {}

  private getMaterial(type: ResourceType): StandardMaterial {
    let mat = this.materials.get(type);
    if (!mat) {
      mat = new StandardMaterial(`res-mat-${type}`, this.scene);
      mat.diffuseColor = getResourceColor(type);
      mat.specularColor = new Color3(0.1, 0.1, 0.1);
      this.materials.set(type, mat);
    }
    return mat;
  }

  private createVisual(item: ResourceItem): TransformNode {
    const url = resolveResourceGlbUrl(item.type);
    const glb = this.glbCache?.instantiate(url, 1, `res-item-${item.id}`);
    if (glb) {
      glb.scaling.setAll(0.42);
      for (const child of glb.getChildMeshes()) {
        child.isPickable = false;
      }
      return glb;
    }

    const box = MeshBuilder.CreateBox(`res-item-${item.id}`, { width: 0.26, height: 0.22, depth: 0.26 }, this.scene);
    box.material = this.getMaterial(item.type);
    box.isPickable = false;
    return box;
  }

  rebuildAll(): void {
    for (const node of this.nodes.values()) node.dispose();
    this.nodes.clear();
  }

  sync(items: ResourceItem[]): void {
    const active = new Set<number>();
    const tileSlotCount = new Map<string, number>();

    for (const item of items) {
      active.add(item.id);
      const key = `${Math.round(item.x)},${Math.round(item.y)}`;
      const slot = tileSlotCount.get(key) ?? 0;
      tileSlotCount.set(key, slot + 1);

      let node = this.nodes.get(item.id);
      if (!node) {
        node = this.createVisual(item);
        this.nodes.set(item.id, node);
      }

      // Neat 2x2x2 stack layout per tile (matches 8-stack StorageYard pattern)
      const layer = Math.floor(slot / 4);
      const inLayer = slot % 4;
      const ox = ((inLayer % 2) - 0.5) * 0.34;
      const oz = (Math.floor(inLayer / 2) - 0.5) * 0.34;
      const wy = this.map.getHeightAt(item.x + ox, item.y + oz);
      node.position.set(item.x + ox, wy + 0.02 + layer * 0.25, item.y + oz);
      node.setEnabled(this.map.getVisibility(Math.floor(item.x), Math.floor(item.y)) > 0.08);
    }

    for (const [id, node] of this.nodes) {
      if (!active.has(id)) {
        node.dispose();
        this.nodes.delete(id);
      }
    }
  }

  dispose(): void {
    this.rebuildAll();
    for (const mat of this.materials.values()) mat.dispose();
    this.materials.clear();
  }
}
