import { BuildingType, ResourceType } from '../../economy/types';
import { GameLoop } from '../../game/GameLoop';
import { Map as GameMap } from '../../game/Map';
import { Terrain, UnitKind, UnitState } from '../../game/types';
import { LogLevel } from '../Logger';
import {
  ActionRecorder,
  DEBUG_DUMP_SCHEMA_VERSION,
  GITHUB_ISSUES_NEW_URL,
  MAX_ISSUE_BODY_CHARS,
  buildDebugDump,
  buildGitHubIssueUrl,
  formatDebugDumpFilename,
  serializeDebugDump,
} from '../DebugDump';

function makeFlatMap(w = 24, h = 24): GameMap {
  const m = new GameMap(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const t = m.get(x, y)!;
      t.terrain = Terrain.Grass;
      t.elevation = 0;
      t.territory = 1;
    }
  }
  return m;
}

describe('DebugDump', () => {
  test('ActionRecorder assigns monotonic seq, sanitizes payloads, caps entries and tracks droppedCount', () => {
    const rec = new ActionRecorder(3);
    const circular: Record<string, unknown> = { x: 4.5678, kindName: 'Sawmill' };
    circular.self = circular;

    rec.record({ tick: 1, gameTime: 0.129, source: 'system', ownerId: 1, type: 'session_start', payload: circular, result: 'ok' });
    rec.record({ tick: 2, gameTime: 1.0, source: 'local', ownerId: 1, type: 'place_building', payload: { x: 5, y: 6, kindName: 'Farm' }, result: 'ok:b#1' });
    rec.record({ tick: 3, gameTime: 2.0, source: 'ui', ownerId: 1, type: 'toggle_pause', payload: { isPaused: true }, result: 'ok' });
    rec.record({ tick: 4, gameTime: 3.0, source: 'remote', ownerId: 2, type: 'ping_map', payload: { x: 9, y: 9 }, result: 'ok' });

    expect(rec.getCount()).toBe(3);
    expect(rec.getDroppedCount()).toBe(1);
    const entries = rec.getEntries();
    expect(entries.map((e) => e.seq)).toEqual([2, 3, 4]);
    expect(entries[0].type).toBe('place_building');

    // Verify circular payload was sanitized cleanly without mutating the source
    rec.clear();
    expect(rec.getCount()).toBe(0);
    expect(rec.getDroppedCount()).toBe(0);
    const safe = rec.record({ tick: 5, gameTime: 4.567, source: 'local', ownerId: 1, type: 'test', payload: circular });
    expect(safe.payload?.x).toBe(4.57);
    expect(safe.payload?.self).toBe('[Circular]');
    expect(() => JSON.stringify(rec.getEntries())).not.toThrow();
  });

  test('buildDebugDump captures diagnostics, suspicious units, construction site details, demands and logs', () => {
    const map = makeFlatMap(24, 24);
    const loop = new GameLoop(map);
    loop.economy.addResource(ResourceType.Planks, 10, 1);
    loop.economy.addResource(ResourceType.Stone, 10, 1);
    const castle = loop.economy.tryPlaceBuilding(BuildingType.Castle, 8, 8, map, 1)!;
    castle.constructionProgress = 1.0;
    castle.isActive = true;

    const sawmill = loop.economy.tryPlaceBuilding(BuildingType.Sawmill, 12, 12, map, 1)!;
    sawmill.constructionProgress = 0.25;
    sawmill.inputBuffer[ResourceType.Planks] = 4;
    sawmill.inputBuffer[ResourceType.Stone] = 2;
    const site = loop.constructionManager.registerSite(sawmill.index, BuildingType.Sawmill, sawmill.x, sawmill.y, 1, map);
    site.phase = 'building';
    site.deliveredMaterials[ResourceType.Planks] = 4;
    site.deliveredMaterials[ResourceType.Stone] = 2;

    // Put a water tile as builderAdjacentTile to verify builderAdjacentPassable flag
    map.get(11, 12)!.terrain = Terrain.Water;
    site.builderAdjacentTile = { x: 11, y: 12 };

    // Free settler stuck in Moving without a path
    const stuckFree = loop.unitManager.spawnUnit(UnitKind.Settler, 10, 10);
    stuckFree.ownerId = 1;
    stuckFree.state = UnitState.Moving;
    stuckFree.path = null;

    // Settler with orphaned constructionRole pointing to deleted building
    const orphanBuilder = loop.unitManager.spawnUnit(UnitKind.Settler, 10, 11);
    orphanBuilder.ownerId = 1;
    orphanBuilder.constructionRole = 'builder';
    orphanBuilder.constructionTargetSite = 999;

    // Carrier with orphaned carrying item
    const orphanCarrier = loop.unitManager.spawnUnit(UnitKind.Settler, 10, 12);
    orphanCarrier.ownerId = 1;
    orphanCarrier.carrying = { resource: ResourceType.Wood, amount: 1 };

    // Reserve one ground item and add a logistics demand
    const item = loop.economy.logistics.spawnItem(ResourceType.Wood, 9, 9)!;
    item.isReserved = true;
    loop.economy.logistics.spawnItem(ResourceType.Stone, 9, 10);
    loop.economy.logistics.registerDemand(sawmill.index, ResourceType.Wood, 2, sawmill.x, sawmill.y, false, 0, 6, true);

    const rec = new ActionRecorder();
    rec.record({ tick: 10, gameTime: 5.5, source: 'local', ownerId: 1, type: 'place_building', payload: { kindName: 'Sawmill', x: 12, y: 12 }, result: `ok:b#${sawmill.index}` });

    const dump = buildDebugDump({
      loop,
      actionRecorder: rec,
      recentLogs: [
        {
          timestamp: '2026-12-25T23:00:00.000Z',
          level: LogLevel.ERROR,
          levelName: 'ERROR',
          category: 'Sim',
          message: 'Sample failure',
        },
      ],
      assetVersion: 'iso-v18',
      locale: 'de',
      mode: 'solo',
      seats: [{ playerId: 1, kind: 'human', nation: 'romans', team: 1 }],
      mapSeed: 42,
      loadedFromSave: false,
      outcome: 'playing',
      camera: { x: 100, y: 200, zoom: 1.2, centerTile: { x: 10, y: 10 } },
      viewport: { width: 390, height: 844, dpr: 2, isFullscreen: false, isStandalonePwa: false },
      userAgent: 'TestAgent/1.0',
      exportedAt: '2026-12-25T23:15:30.000Z',
    });

    expect(dump.meta.schemaVersion).toBe(DEBUG_DUMP_SCHEMA_VERSION);
    expect(dump.meta.checksum).toMatch(/^[0-9a-f]{8}$/);
    expect(dump.match.mapSeed).toBe(42);
    expect(dump.actionLog.totalRecorded).toBe(1);
    expect(dump.diagnostics.errorCount).toBe(1);
    expect(dump.diagnostics.groundItemsSummary).toMatchObject({ total: 2, reserved: 1, unreserved: 1 });
    expect(dump.diagnostics.activeDemands).toHaveLength(1);
    expect(dump.diagnostics.resourcesByPlayer.player_1.Planks).toBeGreaterThanOrEqual(10);

    const byId = new Map(dump.diagnostics.suspiciousUnits.map((u) => [u.id, u.reasons]));
    expect(byId.get(stuckFree.id)).toContain('free_but_not_idle');
    expect(byId.get(orphanBuilder.id)).toContain('orphaned_construction_role');
    expect(byId.get(orphanCarrier.id)).toContain('orphaned_carrier');

    expect(dump.diagnostics.constructionSites).toHaveLength(1);
    expect(dump.diagnostics.constructionSites[0]).toMatchObject({
      buildingIndex: sawmill.index,
      kindName: 'Sawmill',
      phase: 'building',
      allMaterialsDelivered: true,
      builderAdjacentPassable: false,
    });

    expect(dump.snapshot.buildings.length).toBeGreaterThanOrEqual(2);
    expect(dump.snapshot.units).toHaveLength(3);
    expect(dump.snapshot.groundItems).toHaveLength(2);
    expect(() => JSON.parse(serializeDebugDump(dump))).not.toThrow();

    const filename = formatDebugDumpFilename(dump);
    expect(filename).toBe('sce-debug-dump-20261225-231530-t0.json');
  });

  test('buildGitHubIssueUrl builds DE and EN bug URLs referencing dump filename and enforces body length cap', () => {
    const map = makeFlatMap(20, 20);
    const loop = new GameLoop(map);
    loop.state.ticks = 420;
    loop.state.gameTime = 125.4;
    const rec = new ActionRecorder();
    for (let i = 0; i < 1200; i++) {
      rec.record({
        tick: i,
        gameTime: i * 0.2,
        source: 'local',
        ownerId: 1,
        type: 'place_building',
        payload: { kindName: `VeryLongBuildingName_${'X'.repeat(80)}_${i}`, x: i % 20, y: (i + 3) % 20 },
        result: 'ok',
      });
    }
    const longErrs = Array.from({ length: 10 }, (_, i) => ({
      timestamp: '2026-12-25T23:00:00.000Z',
      level: LogLevel.ERROR,
      levelName: 'ERROR',
      category: 'Test',
      message: `Error_${i}_${'E'.repeat(500)}`,
    }));

    const dump = buildDebugDump({
      loop,
      actionRecorder: rec,
      recentLogs: longErrs,
      assetVersion: 'iso-v18',
      locale: 'de',
      mode: 'solo',
      seats: [{ playerId: 1, kind: 'human', nation: 'romans', team: 1 }],
      mapSeed: 7,
      loadedFromSave: false,
      outcome: 'playing',
      exportedAt: '2026-12-25T23:15:30.000Z',
    });
    const filename = formatDebugDumpFilename(dump);
    expect(filename).toMatch(/^sce-debug-dump-\d{8}-\d{6}-t\d+\.json$/);

    const deUrl = buildGitHubIssueUrl(dump, filename, 'de');
    expect(deUrl.startsWith(`${GITHUB_ISSUES_NEW_URL}?`)).toBe(true);
    const deParams = new URL(deUrl).searchParams;
    expect(deParams.get('labels')).toBe('bug');
    expect(deParams.get('title')).toContain('Tick 420');
    const deBody = deParams.get('body') ?? '';
    expect(deBody).toContain(filename);
    expect(deBody).toContain('Debug-Dump anhängen');
    expect(deBody).toContain('Letzte Fehler');
    expect(deBody).toContain('Letzte Aktionen');
    expect(deBody.length).toBeLessThanOrEqual(MAX_ISSUE_BODY_CHARS);

    const enUrl = buildGitHubIssueUrl(dump, filename, 'en');
    const enBody = new URL(enUrl).searchParams.get('body') ?? '';
    expect(enBody).toContain('Attach Debug Dump');
    expect(enBody).toContain(filename);
    expect(enBody.length).toBeLessThanOrEqual(MAX_ISSUE_BODY_CHARS);
  });
});
