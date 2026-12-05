/**
 * S4WN v2 — RTS Input Controller
 *
 * Handles:
 * - Building placement (hover ghost + validation + left-click place + right-click cancel)
 * - Unit selection (left-click unit, drag box-select player units)
 * - Building selection (left-click building)
 * - RTS commands (right-click move, right-click attack enemy unit or enemy building)
 * - Shortcuts (Escape cancel/deselect, Space pause, F3 debug overlay)
 */

import { Scene, Vector3, Matrix } from '@babylonjs/core';
import { GameLoop } from '../game/GameLoop';
import { BuildingType, buildCost, buildingName } from '../economy/types';
import { Terrain, UnitKind } from '../game/types';
import { PLAYER_ID, ENEMY_ID } from '../game/SkirmishSetup';
import { BuildingRenderer } from '../rendering/BuildingRenderer';
import { SelectionBox } from './GameStore';
import { soundManager } from '../audio/SoundManager';
import { computeFormationOffsets } from '../game/FormationMath';
import { findBuildingPerimeterTiles } from '../game/BuildingSiege';
import {
  applyShiftUnitClick,
  mergeShiftBoxSelection,
  selectUnitsByKind,
} from '../game/SelectionMath';

export interface InputCallbacks {
  onSelectionChanged: (unitIds: Set<number>, buildingIndex: number | null) => void;
  onSelectionBoxChanged: (box: SelectionBox | null) => void;
  onPlacingChanged: (kind: BuildingType | null) => void;
  onHoverTile: (tile: { x: number; y: number; terrain: string; owner: number; elev: number } | null) => void;
  onStatus: (msg: string) => void;
  onOrderPulse?: (x: number, z: number, isAttack: boolean) => void;
  onEditorClick?: (x: number, y: number) => boolean;
  onSetRallyPoint?: (buildingIndex: number, x: number, z: number) => void;
  onTogglePause: () => void;
  onToggleDebug: () => void;
}

export class InputController {
  private placingKind: BuildingType | null = null;
  private selectedUnitIds = new Set<number>();
  private selectedBuildingIndex: number | null = null;
  private dragStart: { x: number; y: number } | null = null;
  private isDraggingBox = false;
  private rightDownPos: { x: number; y: number } | null = null;
  private lastUnitClickId: number | null = null;
  private lastUnitClickTime = 0;
  private static readonly DOUBLE_CLICK_MS = 380;

  private boundPointerDown: (e: PointerEvent) => void;
  private boundPointerMove: (e: PointerEvent) => void;
  private boundPointerUp: (e: PointerEvent) => void;
  private boundContextMenu: (e: MouseEvent) => void;
  private boundKeyDown: (e: KeyboardEvent) => void;

  constructor(
    private scene: Scene,
    private canvas: HTMLCanvasElement,
    private gameLoop: GameLoop,
    private buildingRenderer: BuildingRenderer,
    private callbacks: InputCallbacks,
  ) {
    this.boundPointerDown = this.onPointerDown.bind(this);
    this.boundPointerMove = this.onPointerMove.bind(this);
    this.boundPointerUp = this.onPointerUp.bind(this);
    this.boundContextMenu = (e: MouseEvent) => e.preventDefault();
    this.boundKeyDown = this.onKeyDown.bind(this);

    canvas.addEventListener('pointerdown', this.boundPointerDown);
    window.addEventListener('pointermove', this.boundPointerMove);
    window.addEventListener('pointerup', this.boundPointerUp);
    canvas.addEventListener('contextmenu', this.boundContextMenu);
    window.addEventListener('keydown', this.boundKeyDown);
  }

  setPlacingBuilding(kind: BuildingType | null): void {
    this.placingKind = kind;
    if (kind === null) {
      this.buildingRenderer.hideGhost();
    }
    this.callbacks.onPlacingChanged(kind);
  }

  getSelectedUnitIds(): ReadonlySet<number> {
    return this.selectedUnitIds;
  }

  /** Programmatically select a set of unit IDs (used by Ctrl+1..9 control groups & Tab cycling). */
  setSelectedUnitIds(ids: Iterable<number>): void {
    this.selectedBuildingIndex = null;
    this.selectedUnitIds = new Set(ids);
    this.callbacks.onSelectionChanged(new Set(this.selectedUnitIds), null);
  }

  getSelectedBuildingIndex(): number | null {
    return this.selectedBuildingIndex;
  }

  /** Programmatically select a building (used by B-key Barracks cycling). */
  selectBuilding(buildingIndex: number): void {
    this.selectedUnitIds.clear();
    this.selectedBuildingIndex = buildingIndex;
    this.callbacks.onSelectionChanged(new Set(), buildingIndex);
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (e.code === 'Escape') {
      if (this.placingKind !== null) {
        this.setPlacingBuilding(null);
      } else {
        this.selectedUnitIds.clear();
        this.selectedBuildingIndex = null;
        this.callbacks.onSelectionChanged(new Set(), null);
      }
    } else if (e.code === 'Space') {
      e.preventDefault();
      this.callbacks.onTogglePause();
    } else if (e.code === 'F3') {
      e.preventDefault();
      this.callbacks.onToggleDebug();
    }
  }

  private onPointerDown(e: PointerEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;

    // Right-click: defer to pointerup so right-drag camera panning doesn't issue unit orders
    if (e.button === 2) {
      this.rightDownPos = { x: px, y: py };
      return;
    }

    if (e.button !== 0) return;

    // Left-click in Map Editor mode: paint terrain brush
    if (this.callbacks.onEditorClick) {
      const tile = this.pickTerrainTile(px, py);
      if (tile && this.callbacks.onEditorClick(tile.x, tile.y)) {
        return;
      }
    }

    // Left-click in placement mode: try placing building
    if (this.placingKind !== null) {
      const tile = this.pickTerrainTile(px, py);
      if (tile) {
        this.tryPlaceBuilding(this.placingKind, tile.x, tile.y);
      }
      return;
    }

    // Start potential box-select drag
    this.dragStart = { x: px, y: py };
    this.isDraggingBox = false;
  }

  private onPointerMove(e: PointerEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;

    // Update drag selection box
    if (this.dragStart && this.placingKind === null) {
      const dist = Math.hypot(px - this.dragStart.x, py - this.dragStart.y);
      if (dist > 6) {
        this.isDraggingBox = true;
        this.callbacks.onSelectionBoxChanged({
          x1: Math.min(this.dragStart.x, px),
          y1: Math.min(this.dragStart.y, py),
          x2: Math.max(this.dragStart.x, px),
          y2: Math.max(this.dragStart.y, py),
        });
      }
      return;
    }

    // Hover tile inspection + placement ghost
    const tile = this.pickTerrainTile(px, py);
    if (tile) {
      const t = this.gameLoop.map.get(tile.x, tile.y);
      this.callbacks.onHoverTile(
        t
          ? { x: tile.x, y: tile.y, terrain: Terrain[t.terrain] ?? 'Unknown', owner: t.territory, elev: t.elevation }
          : null,
      );
      if (this.placingKind !== null) {
        const valid = this.isValidPlacement(this.placingKind, tile.x, tile.y);
        this.buildingRenderer.updateGhost(
          tile.x,
          tile.y,
          valid,
          this.placingKind,
          this.gameLoop.economy.buildings,
        );
      }
    } else {
      this.callbacks.onHoverTile(null);
      if (this.placingKind !== null) this.buildingRenderer.hideGhost();
    }
  }

  private onPointerUp(e: PointerEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;

    // Right-click release: only cancel/order if it was a click (<= 6px), not a camera pan drag
    if (e.button === 2) {
      const start = this.rightDownPos;
      this.rightDownPos = null;
      if (!start) return;
      if (Math.hypot(px - start.x, py - start.y) > 6) return;

      if (this.placingKind !== null) {
        this.setPlacingBuilding(null);
      } else if (this.selectedUnitIds.size > 0) {
        this.issueRightClickCommand(px, py);
      }
      return;
    }

    if (e.button !== 0 || !this.dragStart) return;

    if (this.isDraggingBox) {
      const box: SelectionBox = {
        x1: Math.min(this.dragStart.x, px),
        y1: Math.min(this.dragStart.y, py),
        x2: Math.max(this.dragStart.x, px),
        y2: Math.max(this.dragStart.y, py),
      };
      this.selectUnitsInScreenBox(box, e.shiftKey);
      this.callbacks.onSelectionBoxChanged(null);
    } else {
      this.handleSingleLeftClick(px, py, e.shiftKey);
    }

    this.dragStart = null;
    this.isDraggingBox = false;
  }

  private handleSingleLeftClick(px: number, py: number, shiftKey = false): void {
    const pick = this.scene.pick(px, py, (mesh) => Boolean(mesh.metadata?.entityType));
    const meta = pick?.hit && pick.pickedMesh ? (pick.pickedMesh.metadata as { entityType?: string; entityId?: number } | undefined) : undefined;

    if (meta?.entityType === 'unit' && typeof meta.entityId === 'number') {
      const u = this.gameLoop.unitManager.getUnit(meta.entityId);
      if (u && u.isAlive() && u.ownerId === PLAYER_ID) {
        const now = performance.now();
        const isDoubleClick =
          !shiftKey &&
          this.lastUnitClickId === u.id &&
          now - this.lastUnitClickTime <= InputController.DOUBLE_CLICK_MS;

        this.lastUnitClickId = u.id;
        this.lastUnitClickTime = now;

        if (isDoubleClick) {
          this.selectedUnitIds = selectUnitsByKind(
            this.gameLoop.unitManager.getAliveUnits(),
            PLAYER_ID,
            u.kind,
          );
          this.selectedBuildingIndex = null;
          this.callbacks.onSelectionChanged(new Set(this.selectedUnitIds), null);
          this.callbacks.onStatus(
            `Selected ${this.selectedUnitIds.size} × ${UnitKind[u.kind] ?? 'Unit'}`,
          );
          return;
        }

        if (shiftKey) {
          this.selectedUnitIds = applyShiftUnitClick(this.selectedUnitIds, u.id);
        } else {
          this.selectedUnitIds = new Set([u.id]);
        }
        this.selectedBuildingIndex = null;
        this.callbacks.onSelectionChanged(new Set(this.selectedUnitIds), null);
        return;
      }
    }

    this.lastUnitClickId = null;

    if (meta?.entityType === 'building' && typeof meta.entityId === 'number') {
      this.selectedUnitIds.clear();
      this.selectedBuildingIndex = meta.entityId;
      this.callbacks.onSelectionChanged(new Set(), meta.entityId);
      return;
    }

    // Clicked empty terrain -> clear selection (unless Shift held)
    if (!shiftKey) {
      this.selectedUnitIds.clear();
      this.selectedBuildingIndex = null;
      this.callbacks.onSelectionChanged(new Set(), null);
    }
  }

  private selectUnitsInScreenBox(box: SelectionBox, shiftKey = false): void {
    const cam = this.scene.activeCamera;
    if (!cam) return;
    const rect = this.canvas.getBoundingClientRect();
    const viewport = cam.viewport.toGlobal(rect.width, rect.height);
    const transform = this.scene.getTransformMatrix();

    const boxIds = new Set<number>();
    for (const u of this.gameLoop.unitManager.getAliveUnits()) {
      if (u.ownerId !== PLAYER_ID || u.isGarrisoned()) continue;
      const worldPos = new Vector3(u.x, this.gameLoop.map.getHeightAt(u.x, u.y) + 0.5, u.y);
      const projected = Vector3.Project(worldPos, Matrix.Identity(), transform, viewport);
      if (projected.z < 0 || projected.z > 1) continue;
      if (projected.x >= box.x1 && projected.x <= box.x2 && projected.y >= box.y1 && projected.y <= box.y2) {
        boxIds.add(u.id);
      }
    }

    const next = shiftKey ? mergeShiftBoxSelection(this.selectedUnitIds, boxIds) : boxIds;
    this.selectedUnitIds = next;
    this.selectedBuildingIndex = null;
    this.callbacks.onSelectionChanged(new Set(next), null);
  }

  private issueRightClickCommand(px: number, py: number): void {
    const pick = this.scene.pick(px, py, (mesh) => Boolean(mesh.metadata?.entityType));
    const meta = pick?.hit && pick.pickedMesh ? (pick.pickedMesh.metadata as { entityType?: string; entityId?: number } | undefined) : undefined;
    const ids = Array.from(this.selectedUnitIds);

    // 0. If a Barracks is selected and no units selected, right-click sets its Rally Point
    if (ids.length === 0 && this.selectedBuildingIndex !== null) {
      const b = this.gameLoop.economy.getBuilding(this.selectedBuildingIndex);
      if (b && b.ownerId === PLAYER_ID && (b.kind === BuildingType.Barracks || b.kind === BuildingType.Castle)) {
        const tile = this.pickTerrainTile(px, py);
        if (tile) {
          this.callbacks.onSetRallyPoint?.(b.index, tile.x, tile.y);
          this.callbacks.onOrderPulse?.(tile.x, tile.y, false);
        }
        return;
      }
    }

    // 1. Right-click on enemy unit -> attack
    if (meta?.entityType === 'unit' && typeof meta.entityId === 'number') {
      const target = this.gameLoop.unitManager.getUnit(meta.entityId);
      if (target && target.isAlive() && target.ownerId === ENEMY_ID) {
        let attackers = 0;
        for (const id of ids) {
          const u = this.gameLoop.unitManager.getUnit(id);
          if (u?.canFight()) {
            this.gameLoop.unitManager.attackUnit(id, target.id);
            this.gameLoop.unitManager.moveUnitTo(id, Math.round(target.x), Math.round(target.y), this.gameLoop.map);
            attackers++;
          }
        }
        if (attackers > 0) {
          this.callbacks.onOrderPulse?.(target.x, target.y, true);
          this.callbacks.onStatus(`Attacking enemy unit #${target.id}`);
          return;
        }
      }
    }

    // 2. Right-click on enemy building (or its base/apron) -> surround perimeter & siege
    const clickedTile = this.pickTerrainTile(px, py);
    let targetEnemyBuilding =
      meta?.entityType === 'building' && typeof meta.entityId === 'number'
        ? this.gameLoop.economy.getBuilding(meta.entityId) ?? null
        : null;
    if (targetEnemyBuilding && (targetEnemyBuilding.ownerId !== ENEMY_ID || targetEnemyBuilding.hp <= 0)) {
      targetEnemyBuilding = null;
    }
    if (!targetEnemyBuilding && clickedTile) {
      targetEnemyBuilding =
        this.gameLoop.economy.buildings.find(
          (b) => b.ownerId === ENEMY_ID && b.hp > 0 && Math.hypot(b.x - clickedTile.x, b.y - clickedTile.y) <= 2.2,
        ) ?? null;
    }
    if (targetEnemyBuilding) {
      const b = targetEnemyBuilding;
      let sumX = 0;
      let sumY = 0;
      let cnt = 0;
      for (const id of ids) {
        const u = this.gameLoop.unitManager.getUnit(id);
        if (u) {
          u.attackTargetId = null;
          u.isExpandingBorder = false;
          sumX += u.x;
          sumY += u.y;
          cnt++;
        }
      }
      const perimeter = findBuildingPerimeterTiles(
        this.gameLoop.map,
        b.x,
        b.y,
        ids.length,
        cnt > 0 ? sumX / cnt : undefined,
        cnt > 0 ? sumY / cnt : undefined,
      );
      for (let i = 0; i < ids.length; i++) {
        const pt = perimeter[i % perimeter.length];
        this.gameLoop.unitManager.moveUnitTo(ids[i], pt.x, pt.y, this.gameLoop.map);
      }
      this.callbacks.onOrderPulse?.(b.x, b.y, true);
      this.callbacks.onStatus(`⚔️ Attacking enemy ${buildingName(b.kind)}`);
      return;
    }

    // 3. Right-click on terrain -> move with clean military formation spread
    const tile = clickedTile;
    if (!tile) return;
    let moved = 0;
    const pts = computeFormationOffsets(
      ids.length,
      tile.x,
      tile.y,
      this.gameLoop.map.width,
      this.gameLoop.map.height,
    );
    for (let i = 0; i < ids.length; i++) {
      const pt = pts[i];
      const u = this.gameLoop.unitManager.getUnit(ids[i]);
      if (u) {
        u.attackTargetId = null;
        u.isExpandingBorder = false;
      }
      if (this.gameLoop.unitManager.moveUnitTo(ids[i], pt.x, pt.y, this.gameLoop.map)) {
        moved++;
      }
    }
    if (moved > 0) {
      this.callbacks.onOrderPulse?.(tile.x, tile.y, false);
      this.callbacks.onStatus(`Moving ${moved} unit${moved > 1 ? 's' : ''} to (${tile.x}, ${tile.y})`);
    }
  }

  private pickTerrainTile(px: number, py: number): { x: number; y: number } | null {
    const cam = this.scene.activeCamera;
    if (!cam) return null;
    // O(1) analytical ray-plane intersection with 2-step elevation refinement
    // (avoids raycasting 12k+ terrain triangles on every pointermove).
    const ray = this.scene.createPickingRay(px, py, Matrix.Identity(), cam, false);
    if (Math.abs(ray.direction.y) < 1e-4) return null;

    let planeY = 0;
    let hx = 0;
    let hz = 0;
    for (let i = 0; i < 3; i++) {
      const t = (planeY - ray.origin.y) / ray.direction.y;
      if (t <= 0) return null;
      hx = ray.origin.x + ray.direction.x * t;
      hz = ray.origin.z + ray.direction.z * t;
      planeY = this.gameLoop.map.getHeightAt(hx, hz);
    }

    const tx = Math.round(hx);
    const ty = Math.round(hz);
    if (tx < 1 || tx >= this.gameLoop.map.width - 1 || ty < 1 || ty >= this.gameLoop.map.height - 1) {
      return null;
    }
    return { x: tx, y: ty };
  }

  private isValidPlacement(kind: BuildingType, x: number, y: number): boolean {
    const map = this.gameLoop.map;
    const eco = this.gameLoop.economy;
    const tile = map.get(x, y);
    if (!tile) return false;

    const isMine =
      kind === BuildingType.CoalMine ||
      kind === BuildingType.IronOreMine ||
      kind === BuildingType.GoldMine ||
      kind === BuildingType.SulfurMine;

    if (isMine) {
      if (tile.terrain !== Terrain.Mountain) return false;
    } else if (!map.isBuildable(x, y) || tile.terrain === Terrain.Mountain) {
      return false;
    }

    if (tile.territory !== PLAYER_ID) return false;
    if (eco.buildings.some(b => b.hp > 0 && Math.abs(b.x - x) < 2 && Math.abs(b.y - y) < 2)) {
      return false;
    }

    const costs = buildCost(kind);
    for (const c of costs) {
      if ((eco.resources[c.resource] ?? 0) < c.amount) return false;
    }
    return true;
  }

  private tryPlaceBuilding(kind: BuildingType, x: number, y: number): void {
    if (this.gameLoop.darkBlight?.isBlighted(x, y)) {
      soundManager.play('error', 0.45);
      this.callbacks.onStatus('Blighted Dark Land — send a Gardener to purify this ground first');
      return;
    }
    if (!this.isValidPlacement(kind, x, y)) {
      soundManager.play('error', 0.45);
      this.callbacks.onStatus('Cannot place here (needs your territory, valid terrain & resources)');
      return;
    }
    const building = this.gameLoop.economy.tryPlaceBuilding(kind, x, y, this.gameLoop.map, PLAYER_ID);
    if (!building) {
      soundManager.play('error', 0.45);
      this.callbacks.onStatus('Not enough resources to place building');
      return;
    }
    building.ownerId = PLAYER_ID;

    // Spawn the already-paid construction crates beside the player's Castle/StorageYard
    // so carriers can physically haul them to the new construction site.
    const supplyHub =
      this.gameLoop.economy.getCompleteBuildings().find(
        b => b.ownerId === PLAYER_ID && (b.kind === BuildingType.StorageYard || b.kind === BuildingType.Castle),
      ) ?? building;
    const supplyX = Math.max(1, Math.min(this.gameLoop.map.width - 2, supplyHub.x - 1));
    const supplyY = Math.max(1, Math.min(this.gameLoop.map.height - 2, supplyHub.y - 1));
    for (const c of buildCost(kind)) {
      for (let i = 0; i < c.amount; i++) {
        this.gameLoop.economy.logistics.spawnItem(c.resource, supplyX, supplyY);
      }
    }

    this.gameLoop.constructionManager.registerSite(
      building.index,
      kind,
      x,
      y,
      PLAYER_ID,
      this.gameLoop.map,
    );
    soundManager.play('place', 0.55);
    this.callbacks.onStatus(`Placed ${buildingName(kind)} at (${x}, ${y})`);
    this.setPlacingBuilding(null);
  }

  dispose(): void {
    this.canvas.removeEventListener('pointerdown', this.boundPointerDown);
    window.removeEventListener('pointermove', this.boundPointerMove);
    window.removeEventListener('pointerup', this.boundPointerUp);
    this.canvas.removeEventListener('contextmenu', this.boundContextMenu);
    window.removeEventListener('keydown', this.boundKeyDown);
  }
}
