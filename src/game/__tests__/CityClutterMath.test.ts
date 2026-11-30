import { Map as GameMap } from '../Map';
import { Terrain } from '../types';
import { Economy } from '../Economy';
import { BuildingType, ResourceType } from '../../economy/types';
import { RoadNetwork } from '../RoadNetwork';
import { computeCityClutter } from '../CityClutterMath';

describe('CityClutterMath (Anno 1800 Wuselfaktor Props)', () => {
  it('places market stalls, barrel carts, fences, lanterns & harbor gull anchors without overlapping water', () => {
    const map = new GameMap(24, 24, 'demo');
    for (let z = 0; z < 24; z++) {
      for (let x = 0; x < 24; x++) {
        map.setTerrain(x, z, Terrain.Grass);
        map.setElevation(x, z, 0);
        const tile = map.get(x, z);
        if (tile) tile.territory = 1;
      }
    }
    // Carve water column at x = 22..23
    for (let z = 0; z < 24; z++) {
      map.setTerrain(22, z, Terrain.Water);
      map.setTerrain(23, z, Terrain.DeepWater);
    }

    const econ = new Economy();
    econ.addResource(ResourceType.Wood, 100);
    econ.addResource(ResourceType.Planks, 100);
    econ.addResource(ResourceType.Stone, 100);

    const castle = econ.tryPlaceBuilding(BuildingType.Castle, 8, 8, map, 1)!;
    castle.constructionProgress = 1.0;

    const farm = econ.tryPlaceBuilding(BuildingType.Farm, 14, 8, map, 1)!;
    farm.constructionProgress = 1.0;

    const dock = econ.tryPlaceBuilding(BuildingType.LandingDock, 20, 10, map, 1)!;
    dock.constructionProgress = 1.0;

    const roads = new RoadNetwork(24, 24);
    for (let x = 8; x <= 16; x++) roads.buildStoneRoad(x, 12, map, 1);

    const layout = computeCityClutter(econ.buildings, map, roads);
    expect(layout.props.some(p => p.kind === 'market_stall')).toBe(true);
    expect(layout.props.some(p => p.kind === 'barrel_cart')).toBe(true);
    expect(layout.props.some(p => p.kind === 'timber_fence')).toBe(true);
    expect(layout.props.some(p => p.kind === 'street_lantern')).toBe(true);
    expect(layout.harborAnchors).toEqual([{ x: 20, z: 10 }]);

    // Every single prop must sit strictly on dry land
    for (const p of layout.props) {
      const tile = map.get(Math.round(p.x), Math.round(p.z));
      expect(tile?.terrain).not.toBe(Terrain.Water);
      expect(tile?.terrain).not.toBe(Terrain.DeepWater);
    }
  });

  it('skips incomplete construction sites until finished', () => {
    const map = new GameMap(16, 16, 'demo');
    for (let z = 0; z < 16; z++) {
      for (let x = 0; x < 16; x++) {
        map.setTerrain(x, z, Terrain.Grass);
        const tile = map.get(x, z);
        if (tile) tile.territory = 1;
      }
    }
    const econ = new Economy();
    econ.addResource(ResourceType.Planks, 50);
    econ.addResource(ResourceType.Stone, 50);
    const site = econ.tryPlaceBuilding(BuildingType.Farm, 8, 8, map, 1)!;
    site.constructionProgress = 0.4;

    const layout = computeCityClutter(econ.buildings, map);
    expect(layout.props.length).toBe(0);
  });
});
