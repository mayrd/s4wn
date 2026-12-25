/**
 * SCE — Settlers II-Style HQ Geologist & Scout (Erkunder) System (Pure Simulation)
 *
 * Strictly zero PixiJS/DOM dependencies so specialist dispatch, border-stone
 * exploration (ONLY unexplored walkable tiles within Guard-Tower radius),
 * mountain surveying, and Castle return remain 100% unit-testable in Node/Jest.
 */

import { BuildingType, ResourceType, resourceName } from '../economy/types';
import type { BuildingData } from './Economy';
import type { GameLoop } from './GameLoop';
import { isMountainTerrain } from './GeologistSystem';
import { Map as GameMap } from './Map';
import { Pathfinder } from './Pathfinder';
import { Unit } from './Unit';
import type { UnitManager } from './UnitManager';
import { UnitKind, UnitState, UnitStance } from './types';

/** Guard-Tower-equivalent scouting radius around a clicked border stone (matches TerritoryManager.TOWER_RADIUS). */
export const SCOUT_EXPLORE_RADIUS = 10;
/** Fog-of-war sight radius carried by an active Scout on foot. */
export const SCOUT_VISION_RADIUS = 5;
/** Calm lookout pause ticks between Scout moves so players can watch them inspect the fog edge. */
export const SCOUT_LOOKOUT_TICKS = 4;
/** Survey radius around the clicked mountain tile for an HQ Geologist mission. */
export const GEOLOGIST_MISSION_RADIUS = 8;

export type HQSpecialistKind = UnitKind.Geologist | UnitKind.Scout;
export type HQSpecialistStatus = 'ready' | 'active' | 'returning' | 'missing';

export interface SpecialistDispatchResult {
  ok: boolean;
  reason?: 'missing' | 'no_castle' | 'not_mountain' | 'already_explored' | 'unreachable';
  targetX?: number;
  targetY?: number;
}

function tileKey(x: number, y: number): string {
  return `${x},${y}`;
}

function findOwnerCastle(loop: GameLoop, unit: Unit | null, ownerId: number): BuildingData | null {
  if (unit && unit.specialistHomeCastleIndex !== null) {
    const home = loop.economy.getBuilding(unit.specialistHomeCastleIndex);
    if (home && home.hp > 0 && home.ownerId === ownerId && home.kind === BuildingType.Castle) {
      return home;
    }
  }
  return (
    loop.economy.buildings.find(
      (b) => b.ownerId === ownerId && b.kind === BuildingType.Castle && b.hp > 0,
    ) ?? null
  );
}

/** Find the closest passable tile to (tx, ty) for a specific UnitKind. */
export function findPassableNear(
  map: GameMap,
  tx: number,
  ty: number,
  unitKind: UnitKind,
  maxRadius = 2,
): { x: number; y: number } | null {
  const rx = Math.round(tx);
  const ry = Math.round(ty);
  if (Pathfinder.isPassableFor(map, rx, ry, unitKind)) {
    return { x: rx, y: ry };
  }
  let best: { x: number; y: number; dist: number } | null = null;
  for (let dy = -maxRadius; dy <= maxRadius; dy++) {
    for (let dx = -maxRadius; dx <= maxRadius; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = rx + dx;
      const ny = ry + dy;
      if (!Pathfinder.isPassableFor(map, nx, ny, unitKind)) continue;
      const dist = Math.hypot(dx, dy);
      if (!best || dist < best.dist) {
        best = { x: nx, y: ny, dist };
      }
    }
  }
  return best ? { x: best.x, y: best.y } : null;
}

/** Spawn the Castle HQ's resident Geologist (1) and Scout (1) indoors and idle. */
export function spawnHQSpecialists(
  loop: GameLoop,
  castle: BuildingData,
  ownerId: number,
): { geologist: Unit; scout: Unit } {
  const geo = loop.unitManager.spawnUnit(UnitKind.Geologist, castle.x, castle.y);
  geo.ownerId = ownerId;
  geo.stance = UnitStance.Passive;
  geo.isInsideBuilding = true;
  geo.specialistHomeCastleIndex = castle.index;
  geo.specialistMission = 'idle_in_castle';
  geo.workTool = 'hammer';

  const scout = loop.unitManager.spawnUnit(UnitKind.Scout, castle.x, castle.y);
  scout.ownerId = ownerId;
  scout.stance = UnitStance.Passive;
  scout.isInsideBuilding = true;
  scout.specialistHomeCastleIndex = castle.index;
  scout.specialistMission = 'idle_in_castle';
  scout.workTool = null;

  return { geologist: geo, scout };
}

/** Locate the living HQ specialist of the requested kind for `ownerId`. */
export function findHQSpecialist(
  unitManager: UnitManager,
  ownerId: number,
  kind: HQSpecialistKind,
): Unit | null {
  let fallback: Unit | null = null;
  for (const u of unitManager.units) {
    if (!u.isAlive() || u.ownerId !== ownerId || u.kind !== kind) continue;
    if (u.specialistHomeCastleIndex !== null || u.specialistMission !== null) {
      return u;
    }
    if (!fallback) fallback = u;
  }
  return fallback;
}

export function getHQSpecialistStatus(
  unitManager: UnitManager,
  ownerId: number,
  kind: HQSpecialistKind,
): HQSpecialistStatus {
  const u = findHQSpecialist(unitManager, ownerId, kind);
  if (!u) return 'missing';
  if (u.specialistMission === 'returning') return 'returning';
  if (u.isInsideBuilding || u.specialistMission === 'idle_in_castle') return 'ready';
  if (u.specialistMission === 'outbound' || u.specialistMission === 'working') return 'active';
  return u.state === UnitState.Idle && (!u.path || u.path.isEmpty()) ? 'ready' : 'active';
}

/**
 * Count passable tiles within `radius` of (anchorX, anchorY) that are NOT yet explored.
 * Strictly ignores already-explored ground so Scouts never patrol cleared territory.
 */
export function countUnexploredInRadius(
  map: GameMap,
  anchorX: number,
  anchorY: number,
  radius = SCOUT_EXPLORE_RADIUS,
): number {
  const r = Math.ceil(radius);
  const ax = Math.round(anchorX);
  const ay = Math.round(anchorY);
  let count = 0;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (Math.hypot(dx, dy) > radius) continue;
      const x = ax + dx;
      const y = ay + dy;
      if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
      if (map.isExplored(x, y)) continue;
      if (!Pathfinder.isPassableFor(map, x, y, UnitKind.Scout)) continue;
      count++;
    }
  }
  return count;
}

/**
 * Find the closest unexplored passable tile to (ux, uy) within `radius` of (anchorX, anchorY).
 * Strictly returns ONLY unexplored tiles (`!map.isExplored(x, y)`).
 */
export function findNextScoutTarget(
  map: GameMap,
  ux: number,
  uy: number,
  anchorX: number,
  anchorY: number,
  radius = SCOUT_EXPLORE_RADIUS,
  excludedKeys?: ReadonlySet<string>,
): { x: number; y: number } | null {
  const r = Math.ceil(radius);
  const ax = Math.round(anchorX);
  const ay = Math.round(anchorY);
  let best: { x: number; y: number; dist: number } | null = null;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (Math.hypot(dx, dy) > radius) continue;
      const x = ax + dx;
      const y = ay + dy;
      if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
      if (map.isExplored(x, y)) continue;
      if (excludedKeys && excludedKeys.has(tileKey(x, y))) continue;
      if (!Pathfinder.isPassableFor(map, x, y, UnitKind.Scout)) continue;
      const dist = Math.hypot(x - ux, y - uy);
      if (!best || dist < best.dist) {
        best = { x, y, dist };
      }
    }
  }
  return best ? { x: best.x, y: best.y } : null;
}

function exitCastleDoor(loop: GameLoop, unit: Unit, castle: BuildingData): void {
  const exit =
    findPassableNear(loop.map, castle.x, castle.y + 1, unit.kind, 3) ??
    findPassableNear(loop.map, castle.x, castle.y, unit.kind, 3);
  if (exit) {
    unit.x = exit.x;
    unit.y = exit.y;
  }
  unit.isInsideBuilding = false;
  unit.specialistHomeCastleIndex = castle.index;
}

function enterCastle(unit: Unit, castle: BuildingData): void {
  unit.x = castle.x;
  unit.y = castle.y;
  unit.path = null;
  unit.targetX = null;
  unit.targetY = null;
  unit.state = UnitState.Idle;
  unit.isInsideBuilding = true;
  unit.specialistHomeCastleIndex = castle.index;
  unit.specialistMission = 'idle_in_castle';
  unit.specialistAnchorX = null;
  unit.specialistAnchorY = null;
  unit.geologistSurveyTimer = 0;
  unit.scoutPauseTimer = 0;
  if (unit.kind === UnitKind.Scout) unit.workTool = null;
}

/** Route an active Geologist or Scout back home into their Castle HQ. */
export function recallSpecialistToCastle(loop: GameLoop, unit: Unit): boolean {
  const castle = findOwnerCastle(loop, unit, unit.ownerId);
  if (!castle) return false;
  unit.geologistSurveyTimer = 0;
  unit.scoutPauseTimer = 0;
  unit.specialistHomeCastleIndex = castle.index;
  if (unit.isInsideBuilding || Math.hypot(unit.x - castle.x, unit.y - castle.y) <= 2.3) {
    enterCastle(unit, castle);
    return true;
  }
  unit.specialistMission = 'returning';
  const entry = findPassableNear(loop.map, castle.x, castle.y + 1, unit.kind, 3);
  if (entry && loop.unitManager.moveUnitTo(unit.id, entry.x, entry.y, loop.map)) {
    return true;
  }
  const fallback = findPassableNear(loop.map, castle.x, castle.y, unit.kind, 4);
  if (fallback && loop.unitManager.moveUnitTo(unit.id, fallback.x, fallback.y, loop.map)) {
    return true;
  }
  enterCastle(unit, castle);
  return true;
}

/** Send the Castle's resident Geologist to climb and survey the selected mountain massif. */
export function dispatchGeologistToMountain(
  loop: GameLoop,
  ownerId: number,
  targetX: number,
  targetY: number,
): SpecialistDispatchResult {
  const geo = findHQSpecialist(loop.unitManager, ownerId, UnitKind.Geologist);
  if (!geo) return { ok: false, reason: 'missing' };
  const castle = findOwnerCastle(loop, geo, ownerId);
  if (!castle) return { ok: false, reason: 'no_castle' };

  const rx = Math.round(targetX);
  const ry = Math.round(targetY);
  let mtnTarget: { x: number; y: number } | null = null;
  const exact = loop.map.get(rx, ry);
  if (exact && isMountainTerrain(exact.terrain) && Pathfinder.isPassableFor(loop.map, rx, ry, UnitKind.Geologist)) {
    mtnTarget = { x: rx, y: ry };
  } else {
    let bestDist = Infinity;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const nx = rx + dx;
        const ny = ry + dy;
        const nt = loop.map.get(nx, ny);
        if (!nt || !isMountainTerrain(nt.terrain)) continue;
        if (!Pathfinder.isPassableFor(loop.map, nx, ny, UnitKind.Geologist)) continue;
        const d = Math.hypot(dx, dy);
        if (d < bestDist) {
          bestDist = d;
          mtnTarget = { x: nx, y: ny };
        }
      }
    }
  }
  if (!mtnTarget) return { ok: false, reason: 'not_mountain' };

  if (geo.isInsideBuilding) {
    exitCastleDoor(loop, geo, castle);
  }
  geo.specialistHomeCastleIndex = castle.index;
  geo.specialistMission = 'outbound';
  geo.specialistAnchorX = mtnTarget.x;
  geo.specialistAnchorY = mtnTarget.y;
  geo.geologistSurveyTimer = 0;
  geo.workTool = 'hammer';

  const moved = loop.unitManager.moveUnitTo(geo.id, mtnTarget.x, mtnTarget.y, loop.map);
  if (!moved) {
    const foothill = findPassableNear(loop.map, mtnTarget.x, mtnTarget.y, UnitKind.Geologist, 2);
    if (!foothill || !loop.unitManager.moveUnitTo(geo.id, foothill.x, foothill.y, loop.map)) {
      if (Math.hypot(geo.x - mtnTarget.x, geo.y - mtnTarget.y) > 2.2) {
        recallSpecialistToCastle(loop, geo);
        return { ok: false, reason: 'unreachable' };
      }
    }
  }
  return { ok: true, targetX: mtnTarget.x, targetY: mtnTarget.y };
}

/**
 * Send the Castle's resident Scout to a player Border Stone to slowly walk and reveal
 * ONLY unexplored walkable tiles within `SCOUT_EXPLORE_RADIUS` (Guard Tower radius).
 */
export function dispatchScoutToBorderStone(
  loop: GameLoop,
  ownerId: number,
  stoneX: number,
  stoneY: number,
): SpecialistDispatchResult {
  const scout = findHQSpecialist(loop.unitManager, ownerId, UnitKind.Scout);
  if (!scout) return { ok: false, reason: 'missing' };
  const castle = findOwnerCastle(loop, scout, ownerId);
  if (!castle) return { ok: false, reason: 'no_castle' };

  const sx = Math.round(stoneX);
  const sy = Math.round(stoneY);
  if (countUnexploredInRadius(loop.map, sx, sy, SCOUT_EXPLORE_RADIUS) <= 0) {
    return { ok: false, reason: 'already_explored' };
  }

  const arrival = findPassableNear(loop.map, sx, sy, UnitKind.Scout, 2);
  if (!arrival) return { ok: false, reason: 'unreachable' };

  if (scout.isInsideBuilding) {
    exitCastleDoor(loop, scout, castle);
  }
  scout.specialistHomeCastleIndex = castle.index;
  scout.specialistAnchorX = sx;
  scout.specialistAnchorY = sy;
  scout.scoutPauseTimer = 0;
  scout.workTool = null;

  if (Math.hypot(scout.x - sx, scout.y - sy) <= 2.2) {
    scout.specialistMission = 'working';
    scout.path = null;
    scout.state = UnitState.Idle;
    return { ok: true, targetX: arrival.x, targetY: arrival.y };
  }

  scout.specialistMission = 'outbound';
  if (!loop.unitManager.moveUnitTo(scout.id, arrival.x, arrival.y, loop.map)) {
    recallSpecialistToCastle(loop, scout);
    return { ok: false, reason: 'unreachable' };
  }
  return { ok: true, targetX: arrival.x, targetY: arrival.y };
}

function tickHQGeologist(loop: GameLoop, u: Unit, reservedMountainTargets: Set<string>): void {
  const castle = findOwnerCastle(loop, u, u.ownerId);
  const mission = u.specialistMission;

  if (mission === 'idle_in_castle') {
    if (castle) {
      u.x = castle.x;
      u.y = castle.y;
    }
    u.isInsideBuilding = true;
    u.state = UnitState.Idle;
    u.path = null;
    return;
  }

  if (mission === 'returning') {
    if (!castle) {
      u.specialistMission = 'idle_in_castle';
      return;
    }
    if (Math.hypot(u.x - castle.x, u.y - castle.y) <= 2.3) {
      enterCastle(u, castle);
      return;
    }
    if (!u.path || u.path.isEmpty()) {
      const entry = findPassableNear(loop.map, castle.x, castle.y + 1, UnitKind.Geologist, 3);
      if (!entry || !loop.unitManager.moveUnitTo(u.id, entry.x, entry.y, loop.map)) {
        enterCastle(u, castle);
      }
    }
    return;
  }

  const anchorX = u.specialistAnchorX ?? Math.round(u.x);
  const anchorY = u.specialistAnchorY ?? Math.round(u.y);
  const isMoving = u.state === UnitState.Moving && Boolean(u.path && !u.path.isEmpty());

  if (mission === 'outbound') {
    u.workTool = 'hammer';
    if (isMoving) return;
    if (Math.hypot(u.x - anchorX, u.y - anchorY) <= 2.2) {
      u.specialistMission = 'working';
    } else {
      const next = loop.geologist.findNextUnsurveyedMountainTile(
        loop.map,
        anchorX,
        anchorY,
        4,
        reservedMountainTargets,
      );
      if (next && loop.unitManager.moveUnitTo(u.id, next.x, next.y, loop.map)) {
        reservedMountainTargets.add(tileKey(next.x, next.y));
        u.specialistMission = 'working';
      } else {
        recallSpecialistToCastle(loop, u);
      }
      return;
    }
  }

  // mission === 'working'
  if (isMoving) {
    u.workTool = 'hammer';
    return;
  }

  const cx = Math.round(u.x);
  const cy = Math.round(u.y);
  const curTile = loop.map.get(cx, cy);
  const onMountain = Boolean(curTile && isMountainTerrain(curTile.terrain));

  if (onMountain && !loop.geologist.isTileSurveyed(cx, cy)) {
    u.state = UnitState.Working;
    u.workTool = 'hammer';
    u.geologistSurveyTimer++;
    if (u.geologistSurveyTimer < 10) return;
    u.geologistSurveyTimer = 0;

    const found = loop.geologist.surveyTile(cx, cy);
    if (found.length > 0 && (u.ownerId || 1) === loop.localPlayerId) {
      const first = found[0];
      const resLabel = resourceName(first.resource as ResourceType);
      loop.alertInbox.push(
        {
          category: 'geologist',
          code: 'vein_discovered',
          params: { resourceKind: first.resource as ResourceType, x: first.x, y: first.y },
          title: `${resLabel} vein discovered!`,
          detail: `+50% mine yield near (${first.x}, ${first.y})`,
          x: first.x,
          y: first.y,
          tick: loop.state.ticks,
          dedupeKey: `vein:${first.x},${first.y}`,
        },
        200,
      );
    }
  }

  u.geologistSurveyTimer = 0;
  const nextMtn = loop.geologist.findNextUnsurveyedMountainTile(
    loop.map,
    cx,
    cy,
    4,
    reservedMountainTargets,
  );
  if (
    nextMtn &&
    Math.hypot(nextMtn.x - anchorX, nextMtn.y - anchorY) <= GEOLOGIST_MISSION_RADIUS &&
    loop.unitManager.moveUnitTo(u.id, nextMtn.x, nextMtn.y, loop.map)
  ) {
    reservedMountainTargets.add(tileKey(nextMtn.x, nextMtn.y));
    u.workTool = 'hammer';
    return;
  }

  recallSpecialistToCastle(loop, u);
}

function tickHQScout(loop: GameLoop, u: Unit): void {
  const castle = findOwnerCastle(loop, u, u.ownerId);
  const mission = u.specialistMission;

  if (mission === null || mission === 'idle_in_castle') {
    if (castle) {
      u.x = castle.x;
      u.y = castle.y;
      u.specialistHomeCastleIndex = castle.index;
    }
    u.isInsideBuilding = true;
    u.specialistMission = 'idle_in_castle';
    u.state = UnitState.Idle;
    u.path = null;
    return;
  }

  if (mission === 'returning') {
    if (!castle) {
      u.specialistMission = 'idle_in_castle';
      return;
    }
    if (Math.hypot(u.x - castle.x, u.y - castle.y) <= 2.3) {
      enterCastle(u, castle);
      return;
    }
    if (!u.path || u.path.isEmpty()) {
      const entry = findPassableNear(loop.map, castle.x, castle.y + 1, UnitKind.Scout, 3);
      if (!entry || !loop.unitManager.moveUnitTo(u.id, entry.x, entry.y, loop.map)) {
        enterCastle(u, castle);
      }
    }
    return;
  }

  const anchorX = u.specialistAnchorX ?? Math.round(u.x);
  const anchorY = u.specialistAnchorY ?? Math.round(u.y);
  const isMoving = u.state === UnitState.Moving && Boolean(u.path && !u.path.isEmpty());

  if (mission === 'outbound') {
    if (isMoving) {
      if (Math.hypot(u.x - anchorX, u.y - anchorY) <= 2.2) {
        u.specialistMission = 'working';
      }
      return;
    }
    u.specialistMission = 'working';
    u.scoutPauseTimer = 0;
  }

  // mission === 'working' — walk slowly ONLY through unexplored tiles within SCOUT_EXPLORE_RADIUS
  if (isMoving) return;

  // Brief lookout pause on arrival so scouting looks calm and deliberate
  if (u.scoutPauseTimer < SCOUT_LOOKOUT_TICKS) {
    u.state = UnitState.Idle;
    u.scoutPauseTimer++;
    return;
  }
  u.scoutPauseTimer = 0;

  const excluded = new Set<string>();
  for (let attempt = 0; attempt < 24; attempt++) {
    const next = findNextScoutTarget(
      loop.map,
      u.x,
      u.y,
      anchorX,
      anchorY,
      SCOUT_EXPLORE_RADIUS,
      excluded,
    );
    if (!next) break;
    if (loop.unitManager.moveUnitTo(u.id, next.x, next.y, loop.map)) {
      return;
    }
    excluded.add(tileKey(next.x, next.y));
  }

  recallSpecialistToCastle(loop, u);
}

/** Advance all HQ-stationed Geologists and Scouts. */
export function tickHQSpecialists(loop: GameLoop): void {
  if (!loop.map || typeof loop.map.get !== 'function') return;
  const alive = loop.unitManager.getAliveUnits();

  const reservedMountainTargets = new Set<string>();
  for (const u of alive) {
    if (u.kind !== UnitKind.Geologist) continue;
    if (
      u.state === UnitState.Moving &&
      u.path &&
      !u.path.isEmpty() &&
      u.targetX !== null &&
      u.targetY !== null
    ) {
      reservedMountainTargets.add(tileKey(Math.round(u.targetX), Math.round(u.targetY)));
    }
  }

  for (const u of alive) {
    if (u.kind === UnitKind.Geologist && u.specialistMission !== null) {
      tickHQGeologist(loop, u, reservedMountainTargets);
    } else if (u.kind === UnitKind.Scout) {
      tickHQScout(loop, u);
    }
  }
}
