import { Map as GameMap } from '../../game/Map';
import { RoadNetwork } from '../../game/RoadNetwork';
import { Terrain } from '../../game/types';
import { buildFootpathGeometry } from '../IsoFootpathMath';

function createFlatGrassMap(width = 20, height = 20): GameMap {
  const map = new GameMap(width, height, 'demo');
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const t = map.get(x, y);
      if (!t) continue;
      t.terrain = Terrain.Grass;
      t.elevation = 0;
      t.territory = 1;
      t.resource = null;
    }
  }
  return map;
}

describe('IsoFootpathMath', () => {
  test('produces slender width (max dirt half-width <= 0.095) and gentle organic meander along a straight path', () => {
    const map = createFlatGrassMap(20, 20);
    const roads = new RoadNetwork(20, 20);
    for (let x = 4; x <= 9; x++) {
      roads.recordFootstep(x, 10, 0.65, map);
    }

    const geom = buildFootpathGeometry(roads, map);
    expect(geom.chains.length).toBe(1);
    const samples = geom.chains[0].samples;
    expect(samples.length).toBeGreaterThan(10);

    let minY = Infinity;
    let maxY = -Infinity;
    for (const s of samples) {
      expect(s.dirtHalfL).toBeLessThanOrEqual(0.095);
      expect(s.dirtHalfR).toBeLessThanOrEqual(0.095);
      expect(s.vergeHalfL).toBeLessThanOrEqual(0.125);
      expect(s.vergeHalfR).toBeLessThanOrEqual(0.125);
      minY = Math.min(minY, s.wy);
      maxY = Math.max(maxY, s.wy);
    }

    // Noticeable natural lateral meander (non-collinear) while staying inside tile bounds
    expect(maxY - minY).toBeGreaterThan(0.05);
    expect(maxY - minY).toBeLessThan(0.5);
  });

  test('clamps meander safely away from adjacent Water and building-blocked tiles', () => {
    const map = createFlatGrassMap(20, 20);
    for (let x = 3; x <= 12; x++) {
      map.setTerrain(x, 9, Terrain.Water);
    }
    map.syncBuildingBlockers([{ x: 7, y: 11, hp: 100, radius: 0 }]);

    const roads = new RoadNetwork(20, 20);
    for (let x = 4; x <= 11; x++) {
      roads.recordFootstep(x, 10, 0.7, map);
    }

    const geom = buildFootpathGeometry(roads, map);
    expect(geom.chains.length).toBe(1);
    for (const s of geom.chains[0].samples) {
      // Never drifts north into Water (y = 9)
      expect(s.wy).toBeGreaterThanOrEqual(10 - 1e-6);
      // Right next to building at (7, 11), never drifts south into it
      if (Math.abs(s.wx - 7) < 0.35) {
        expect(s.wy).toBeLessThanOrEqual(10.05);
      }
    }
  });

  test('prunes 2x2 quad waffle squares into open smooth chains with all 4 tiles connected', () => {
    const map = createFlatGrassMap(16, 16);
    const roads = new RoadNetwork(16, 16);
    roads.recordFootstep(6, 6, 0.6, map);
    roads.recordFootstep(7, 6, 0.6, map);
    roads.recordFootstep(6, 7, 0.6, map);
    roads.recordFootstep(7, 7, 0.4, map); // weakest adjacent pair

    const geom = buildFootpathGeometry(roads, map);
    expect(geom.isolated.length).toBe(0);
    expect(geom.chains.length).toBeGreaterThanOrEqual(1);
    expect(geom.chains.every((c) => !c.closed)).toBe(true);
  });

  test('forms single smooth continuous chains across 90-degree bends and cardinal-to-diagonal turns', () => {
    const map = createFlatGrassMap(20, 20);
    const bendRoads = new RoadNetwork(20, 20);
    bendRoads.recordFootstep(5, 5, 0.65, map);
    bendRoads.recordFootstep(6, 5, 0.65, map);
    bendRoads.recordFootstep(7, 5, 0.65, map);
    bendRoads.recordFootstep(7, 6, 0.65, map);
    bendRoads.recordFootstep(7, 7, 0.65, map);

    const bendGeom = buildFootpathGeometry(bendRoads, map);
    expect(bendGeom.chains.length).toBe(1);
    expect(bendGeom.chains[0].samples.length).toBeGreaterThan(8);

    const diagRoads = new RoadNetwork(20, 20);
    diagRoads.recordFootstep(4, 5, 0.65, map);
    diagRoads.recordFootstep(5, 5, 0.65, map);
    diagRoads.recordFootstep(6, 6, 0.65, map);
    diagRoads.recordFootstep(7, 7, 0.65, map);

    const diagGeom = buildFootpathGeometry(diagRoads, map);
    expect(diagGeom.chains.length).toBe(1);
    expect(diagGeom.chains[0].samples.length).toBeGreaterThan(6);
  });

  test('tapers dead ends and emits junction hubs with untapered arrival for T-junctions', () => {
    const map = createFlatGrassMap(20, 20);
    const roads = new RoadNetwork(20, 20);
    // Horizontal bar (4..8, 8) + south branch (6, 9..11)
    for (let x = 4; x <= 8; x++) roads.recordFootstep(x, 8, 0.65, map);
    for (let y = 9; y <= 11; y++) roads.recordFootstep(6, y, 0.65, map);

    const geom = buildFootpathGeometry(roads, map);
    expect(geom.junctions.length).toBe(1);
    expect(geom.junctions[0].tx).toBe(6);
    expect(geom.junctions[0].ty).toBe(8);
    expect(geom.junctions[0].degree).toBe(3);
    expect(geom.chains.length).toBe(3);

    for (const chain of geom.chains) {
      const first = chain.samples[0];
      const last = chain.samples[chain.samples.length - 1];
      if (chain.startDegree === 1) {
        expect(first.taper).toBeLessThan(0.25);
      } else if (chain.startDegree >= 3) {
        expect(first.taper).toBe(1.0);
      }
      if (chain.endDegree === 1) {
        expect(last.taper).toBeLessThan(0.25);
      } else if (chain.endDegree >= 3) {
        expect(last.taper).toBe(1.0);
      }
    }
  });

  test('emits cobblestones only on packed main roads (wear >= 0.85), never on regular dirt footpaths', () => {
    const map = createFlatGrassMap(20, 20);
    const dirt = new RoadNetwork(20, 20);
    for (let x = 4; x <= 10; x++) dirt.recordFootstep(x, 8, 0.6, map);
    const dirtGeom = buildFootpathGeometry(dirt, map);
    expect(dirtGeom.details.filter((d) => d.isCobble).length).toBe(0);

    const main = new RoadNetwork(20, 20);
    for (let x = 4; x <= 10; x++) main.recordFootstep(x, 8, 0.92, map);
    const mainGeom = buildFootpathGeometry(main, map);
    expect(mainGeom.details.filter((d) => d.isCobble).length).toBeGreaterThan(0);
  });
});
