import { test, expect } from '@playwright/test';

test.describe('S4WN v3 — Mobile Isometric Settlers IV (Portrait & Desktop E2E)', () => {
  test('portrait phone (390x844): boots menu, starts solo match, opens S4 bottom drawers, places building & saves with zero errors', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedResponses: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 400) failedResponses.push(`${res.status()} ${res.url()}`);
    });

    await page.goto('/');

    // 1. Portrait Main Menu renders cleanly with Solo & Couch tabs
    await expect(page.getByTestId('main-menu')).toBeVisible();
    await expect(page.getByTestId('tab-solo')).toBeVisible();
    await expect(page.getByTestId('tab-couch')).toBeVisible();

    // 2. Test Couch Multiplayer tab renders Host & Room Code UI
    await page.getByTestId('tab-couch').click();
    await expect(page.getByTestId('btn-host-couch')).toBeVisible();
    await expect(page.getByTestId('input-room-code')).toBeVisible();

    // 3. Switch back to Solo, pick Vikings, and launch settlement
    await page.getByTestId('tab-solo').click();
    await page.getByTestId('nation-vikings').click();
    await page.getByTestId('btn-start-solo').click();

    // 4. Live PixiJS isometric canvas + Slim TopBar + 5-Tab S4 Bottom Dock render cleanly
    await expect(page.locator('#renderCanvas')).toBeVisible();
    await expect(page.getByTestId('topbar-resources')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('free-settlers-badge')).toBeVisible();
    await expect(page.getByTestId('dock-build')).toBeVisible();
    await expect(page.getByTestId('dock-settlers')).toBeVisible();
    await expect(page.getByTestId('dock-economy')).toBeVisible();
    await expect(page.getByTestId('dock-army')).toBeVisible();
    await expect(page.getByTestId('dock-map')).toBeVisible();

    // 4b. Verify mobile Fullscreen & Wake Lock buttons fit cleanly inside 390px portrait viewport
    const fsBtn = page.getByTestId('btn-fullscreen');
    const wlBtn = page.getByTestId('btn-wakelock');
    await expect(fsBtn).toBeVisible();
    await expect(wlBtn).toBeVisible();
    const fsBox = await fsBtn.boundingBox();
    const wlBox = await wlBtn.boundingBox();
    const stripBox = await page.getByTestId('topbar-resources').boundingBox();
    expect(fsBox && fsBox.x >= 0 && fsBox.x + fsBox.width <= 390).toBe(true);
    expect(wlBox && wlBox.x >= 0 && wlBox.x + wlBox.width <= 390).toBe(true);
    expect(stripBox && fsBox && stripBox.x + stripBox.width <= fsBox.x).toBe(true);

    // 4c. Verify continuous background / screen-off catch-up advances ticks & gameTime
    await expect
      .poll(() =>
        page.evaluate(() => Boolean((window as unknown as { s4wnSession?: { renderer?: { initialized?: boolean } } }).s4wnSession?.renderer?.initialized)),
        { timeout: 15000 },
      )
      .toBe(true);
    const bgAdvance = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          loop: { state: { ticks: number; gameTime: number; isPaused: boolean } };
          stepBackgroundSimulation: (wallNowMs: number) => number;
          bgClock: { reset: (ms: number) => void; getPendingCatchUpSec: () => number };
        };
      }).s4wnSession;
      if (!s) throw new Error('Missing window.s4wnSession');
      s.loop.state.isPaused = false;
      const now = Date.now();
      s.bgClock.reset(now);
      const beforeTicks = s.loop.state.ticks;
      const beforeTime = s.loop.state.gameTime;
      const future = now + 15000;
      let guard = 0;
      while (guard < 40) {
        s.stepBackgroundSimulation(future + guard * 10);
        if (s.bgClock.getPendingCatchUpSec() <= 0.01) break;
        guard++;
      }
      return {
        deltaTicks: s.loop.state.ticks - beforeTicks,
        deltaTime: s.loop.state.gameTime - beforeTime,
      };
    });
    expect(bgAdvance.deltaTicks).toBeGreaterThanOrEqual(30);
    expect(bgAdvance.deltaTime).toBeGreaterThanOrEqual(14);

    // 5. Open Build Drawer, verify separated Food/Smiths and Town/Military categories & no road button, choose Woodcutter
    await page.getByTestId('dock-build').click();
    await expect(page.getByTestId('build-drawer')).toBeVisible();
    await page.getByTestId('build-subtab-food').click();
    await expect(page.getByTestId('build-btn-7')).toBeVisible(); // BuildingType.Bakery
    await expect(page.getByTestId('build-btn-74')).toBeVisible(); // BuildingType.PigRanch (Vikings)
    await expect(page.getByTestId('build-btn-8')).toBeVisible(); // BuildingType.Butcher
    await expect(page.getByTestId('build-btn-4')).toHaveCount(0); // Toolsmith moved to Smiths
    await page.getByTestId('build-subtab-smiths').click();
    await expect(page.getByTestId('build-btn-4')).toBeVisible(); // Toolsmith
    await expect(page.getByTestId('build-btn-5')).toBeVisible(); // Weaponsmith
    await page.getByTestId('build-subtab-settlement').click();
    await expect(page.getByTestId('build-btn-82')).toBeVisible(); // SmallResidence
    await expect(page.getByTestId('build-housing-82')).toContainText('+10');
    await expect(page.getByTestId('build-housing-83')).toContainText('+30');
    await expect(page.getByTestId('build-btn-18')).toHaveCount(0); // GuardTower moved to Military
    await page.getByTestId('build-subtab-military').click();
    await expect(page.getByTestId('build-btn-18')).toBeVisible(); // GuardTower
    await expect(page.getByTestId('build-btn-16')).toBeVisible(); // Barracks
    await page.getByTestId('build-subtab-decor').click();
    await expect(page.getByTestId('build-btn-road')).toHaveCount(0);
    await page.getByTestId('build-subtab-raw').click();
    await page.getByTestId('build-btn-12').click(); // BuildingType.Woodcutter = 12
    await expect(page.getByTestId('placement-bar')).toBeVisible();

    // Tap near the Castle (center of viewport) -> blocked/too close so Confirm remains disabled, then cancel cleanly
    await page.mouse.click(195, 422);
    await expect(page.getByTestId('btn-confirm-place')).toBeDisabled();
    await page.getByTestId('btn-cancel-mode').click();
    await expect(page.getByTestId('placement-bar')).not.toBeVisible();

    // 5b. Select Player Castle -> 5/40 stationed, 0 loose soldiers, Castle Gold+Beer Promotion Card works
    const looseStartCount = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          loop: {
            unitManager: { getAliveUnits: () => Array<{ canFight: () => boolean; isGarrisoned: () => boolean }> };
          };
        };
      }).s4wnSession!;
      return s.loop.unitManager.getAliveUnits().filter((u) => u.canFight() && !u.isGarrisoned()).length;
    });
    expect(looseStartCount).toBe(0);

    await page.mouse.click(195, 422);
    await expect(page.getByTestId('selection-sheet')).toBeVisible();
    await expect(page.getByTestId('selection-sheet')).toContainText('5/40');
    await expect(page.getByTestId('castle-promotion-card')).toBeVisible();
    await page.getByTestId('btn-promote-swordsman-0').click();
    await expect(page.getByTestId('btn-promote-swordsman-1')).toBeVisible();

    // 5c. Add friendly GuardTower near enemy GuardTower -> test 3/2 role staffing UI & S2 Attack Planner
    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          selectedBuildingIndex: number | null;
          selectedUnitIds: Set<number>;
          syncStore: () => void;
          loop: {
            economy: {
              nextBuildingIndex: number;
              buildings: Array<{
                index: number;
                kind: number;
                x: number;
                y: number;
                hp: number;
                maxHp: number;
                constructionProgress: number;
                isActive: boolean;
                productionProgress: number;
                productionCounter: number;
                inputBuffer: number[];
                outputBuffer: number[];
                assignedSettlers: number[];
                maxSettlers: number;
                destructionTimer: number | null;
                destructionProgress: number | null;
                ownerId: number;
                garrisonUnitIds: number[];
                desiredSwordsmen?: number;
                desiredBowmen?: number;
              }>;
              garrisonUnit: (bIdx: number, uId: number) => boolean;
            };
            unitManager: {
              spawnUnit: (kind: number, x: number, y: number) => {
                id: number;
                ownerId: number;
                garrison: (bIdx: number) => void;
              };
            };
          };
        };
      }).s4wnSession!;
      const enemyTower = s.loop.economy.buildings.find((b) => b.kind === 18 && b.ownerId !== 1 && b.hp > 0)!;
      const friendlyTower = {
        index: s.loop.economy.nextBuildingIndex++,
        kind: 18,
        x: Math.max(4, enemyTower.x - 10),
        y: enemyTower.y,
        hp: 300,
        maxHp: 300,
        constructionProgress: 1.0,
        isActive: true,
        productionProgress: 0,
        productionCounter: 0,
        inputBuffer: new Array(29).fill(0),
        outputBuffer: new Array(29).fill(0),
        assignedSettlers: [],
        maxSettlers: 0,
        destructionTimer: null,
        destructionProgress: null,
        ownerId: 1,
        garrisonUnitIds: [] as number[],
        desiredSwordsmen: 2,
        desiredBowmen: 1,
      };
      s.loop.economy.buildings.push(friendlyTower);
      const swIds: number[] = [];
      for (let i = 0; i < 2; i++) {
        const sw = s.loop.unitManager.spawnUnit(1, friendlyTower.x, friendlyTower.y);
        sw.ownerId = 1;
        sw.rank = i === 0 ? 3 : 0;
        sw.hp = sw.getMaxHp();
        s.loop.economy.garrisonUnit(friendlyTower.index, sw.id);
        sw.garrison(friendlyTower.index);
        swIds.push(sw.id);
      }
      const bw = s.loop.unitManager.spawnUnit(2, friendlyTower.x, friendlyTower.y);
      bw.ownerId = 1;
      s.loop.economy.garrisonUnit(friendlyTower.index, bw.id);
      bw.garrison(friendlyTower.index);

      const castle = s.loop.economy.buildings.find((b) => b.kind === 0 && b.ownerId === 1)!;
      const castleHigh = s.loop.unitManager.spawnUnit(1, castle.x, castle.y);
      castleHigh.ownerId = 1;
      castleHigh.rank = 4;
      castleHigh.hp = castleHigh.getMaxHp();
      s.loop.economy.garrisonUnit(castle.index, castleHigh.id);
      castleHigh.garrison(castle.index);

      const castleLow = s.loop.unitManager.spawnUnit(1, castle.x, castle.y);
      castleLow.ownerId = 1;
      castleLow.rank = 1;
      castleLow.hp = castleLow.getMaxHp();
      s.loop.economy.garrisonUnit(castle.index, castleLow.id);
      castleLow.garrison(castle.index);

      (window as unknown as {
        __exactTransferTestIds?: {
          towerSendId: number;
          towerStayId: number;
          castleStayId: number;
          castleCallId: number;
          castleIndex: number;
          towerIndex: number;
        };
      }).__exactTransferTestIds = {
        towerSendId: swIds[0],
        towerStayId: swIds[1],
        castleStayId: castleHigh.id,
        castleCallId: castleLow.id,
        castleIndex: castle.index,
        towerIndex: friendlyTower.index,
      };

      s.selectedUnitIds.clear();
      s.selectedBuildingIndex = friendlyTower.index;
      s.syncStore();
    });
    const exactIds = await page.evaluate(
      () =>
        (window as unknown as {
          __exactTransferTestIds: {
            towerSendId: number;
            towerStayId: number;
            castleStayId: number;
            castleCallId: number;
            castleIndex: number;
            towerIndex: number;
          };
        }).__exactTransferTestIds,
    );
    await expect(page.getByTestId('tower-garrison-card')).toBeVisible();
    await expect(page.getByTestId('tower-stationed-list')).toBeVisible();
    await expect(page.getByTestId('tower-castle-reserve-list')).toBeVisible();
    await expect(page.getByTestId(`tower-soldier-row-${exactIds.towerSendId}`)).toBeVisible();
    await expect(page.getByTestId(`castle-reserve-row-${exactIds.castleCallId}`)).toBeVisible();

    // Send exact Rank 3 Swordsman from tower to Castle (keep Rank 0 in tower)
    await page.getByTestId(`btn-tower-send-castle-${exactIds.towerSendId}`).click();
    const afterSend = await page.evaluate((ids) => {
      const s = (window as unknown as {
        s4wnSession?: {
          loop: {
            economy: { buildings: Array<{ index: number; garrisonUnitIds?: number[] }> };
            unitManager: { getUnit: (id: number) => { garrisonTargetBuildingIndex: number | null; garrisonBuildingIndex: number | null } | undefined };
          };
        };
      }).s4wnSession!;
      const tw = s.loop.economy.buildings.find((b) => b.index === ids.towerIndex)!;
      const sent = s.loop.unitManager.getUnit(ids.towerSendId)!;
      return {
        sentTarget: sent.garrisonTargetBuildingIndex,
        sentGarrison: sent.garrisonBuildingIndex,
        stayInTower: Boolean(tw.garrisonUnitIds?.includes(ids.towerStayId)),
        sentRemovedFromTower: !tw.garrisonUnitIds?.includes(ids.towerSendId),
      };
    }, exactIds);
    expect(afterSend.sentTarget).toBe(exactIds.castleIndex);
    expect(afterSend.sentGarrison).toBeNull();
    expect(afterSend.stayInTower).toBe(true);
    expect(afterSend.sentRemovedFromTower).toBe(true);

    // Call exact Rank 1 Swordsman from Castle to tower (keep Rank 4 in Castle)
    await page.getByTestId(`btn-tower-call-soldier-${exactIds.castleCallId}`).click();
    const afterCall = await page.evaluate((ids) => {
      const s = (window as unknown as {
        s4wnSession?: {
          loop: {
            economy: { buildings: Array<{ index: number; garrisonUnitIds?: number[] }> };
            unitManager: { getUnit: (id: number) => { garrisonTargetBuildingIndex: number | null; garrisonBuildingIndex: number | null } | undefined };
          };
        };
      }).s4wnSession!;
      const castle = s.loop.economy.buildings.find((b) => b.index === ids.castleIndex)!;
      const called = s.loop.unitManager.getUnit(ids.castleCallId)!;
      return {
        calledTarget: called.garrisonTargetBuildingIndex,
        calledGarrison: called.garrisonBuildingIndex,
        highStaysInCastle: Boolean(castle.garrisonUnitIds?.includes(ids.castleStayId)),
        lowLeftCastle: !castle.garrisonUnitIds?.includes(ids.castleCallId),
      };
    }, exactIds);
    expect(afterCall.calledTarget).toBe(exactIds.towerIndex);
    expect(afterCall.calledGarrison).toBeNull();
    expect(afterCall.highStaysInCastle).toBe(true);
    expect(afterCall.lowLeftCastle).toBe(true);

    // Ensure friendlyTower still has 2 stationed Swordsmen for the subsequent S2 assault test
    await page.evaluate((ids) => {
      const s = (window as unknown as {
        s4wnSession?: {
          syncStore: () => void;
          loop: {
            economy: {
              buildings: Array<{ index: number; x: number; y: number; desiredSwordsmen?: number; desiredBowmen?: number }>;
              garrisonUnit: (bIdx: number, uId: number) => boolean;
            };
            unitManager: {
              spawnUnit: (kind: number, x: number, y: number) => { id: number; ownerId: number; garrison: (bIdx: number) => void };
            };
          };
        };
      }).s4wnSession!;
      const tw = s.loop.economy.buildings.find((b) => b.index === ids.towerIndex)!;
      const extra = s.loop.unitManager.spawnUnit(1, tw.x, tw.y);
      extra.ownerId = 1;
      s.loop.economy.garrisonUnit(tw.index, extra.id);
      extra.garrison(tw.index);
      tw.desiredSwordsmen = 2;
      tw.desiredBowmen = 1;
      s.syncStore();
    }, exactIds);

    await page.getByTestId('btn-tower-sword-plus').click();
    await expect(page.getByTestId('tower-sword-target')).toHaveText('3');
    await page.getByTestId('btn-tower-bow-plus').click();
    await expect(page.getByTestId('tower-bow-target')).toHaveText('2');

    // Select hostile enemy GuardTower -> S2 Tower Assault Planner dispatches spare Swordsmen (keeps >= 1 defender)
    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          selectedBuildingIndex: number | null;
          selectedUnitIds: Set<number>;
          syncStore: () => void;
          loop: {
            economy: { buildings: Array<{ index: number; kind: number; ownerId: number; hp: number }> };
          };
        };
      }).s4wnSession!;
      const enemyTower = s.loop.economy.buildings.find((b) => b.kind === 18 && b.ownerId !== 1 && b.hp > 0)!;
      s.selectedUnitIds.clear();
      s.selectedBuildingIndex = enemyTower.index;
      s.syncStore();
    });
    await expect(page.getByTestId('tower-attack-card')).toBeVisible();
    await expect(page.getByTestId('btn-attack-building')).toBeVisible();
    await page.getByTestId('btn-attack-building').click();

    const assaultCheck = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          clearSelection: () => void;
          loop: {
            economy: { buildings: Array<{ index: number; kind: number; ownerId: number; garrisonUnitIds?: number[] }> };
            unitManager: { getAliveUnits: () => Array<{ ownerId: number; assaultTargetBuildingIndex: number | null }> };
          };
        };
      }).s4wnSession!;
      const enemyTower = s.loop.economy.buildings.find((b) => b.kind === 18 && b.ownerId !== 1)!;
      const friendlyTower = s.loop.economy.buildings.find((b) => b.kind === 18 && b.ownerId === 1)!;
      const marching = s.loop.unitManager
        .getAliveUnits()
        .filter((u) => u.ownerId === 1 && u.assaultTargetBuildingIndex === enemyTower.index).length;
      s.clearSelection();
      return {
        marching,
        remainingInFriendlyTower: friendlyTower.garrisonUnitIds?.length ?? 0,
      };
    });
    expect(assaultCheck.marching).toBeGreaterThan(0);
    expect(assaultCheck.remainingInFriendlyTower).toBeGreaterThanOrEqual(1);
    await expect(page.getByTestId('selection-sheet')).not.toBeVisible();

    // 5d. Select a local Sawmill with inputs, output stack, and active worker -> production telemetry renders accurately
    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          selectedBuildingIndex: number | null;
          selectedUnitIds: Set<number>;
          syncStore: () => void;
          clearSelection: () => void;
          loop: {
            map: { width: number; height: number; get: (x: number, y: number) => { territory: number } | undefined };
            update: (dt: number) => void;
            economy: {
              buildings: Array<{
                index: number;
                kind: number;
                ownerId: number;
                hp: number;
                x: number;
                y: number;
                constructionProgress: number;
                isComplete?: boolean;
                isActive: boolean;
                targetPaused?: boolean;
                inputBuffer: number[];
                assignedSettlers: number[];
              }>;
              addResource: (res: number, amt: number, ownerId?: number) => void;
              tryPlaceBuilding: (kind: number, x: number, y: number, map: unknown, ownerId: number) => {
                index: number;
                kind: number;
                ownerId: number;
                hp: number;
                x: number;
                y: number;
                constructionProgress: number;
                isComplete?: boolean;
                isActive: boolean;
                targetPaused?: boolean;
                inputBuffer: number[];
                assignedSettlers: number[];
              } | null;
              logistics: {
                spawnItem: (res: number, x: number, y: number) => void;
              };
            };
            unitManager: {
              spawnUnit: (kind: number, x: number, y: number) => {
                id: number;
                ownerId: number;
                assignTo: (idx: number) => void;
                workPhase: string;
                workTimer: number;
              };
            };
          };
        };
      }).s4wnSession;
      if (!s) throw new Error('Missing window.s4wnSession');
      const econ = s.loop.economy;
      let sm = econ.buildings.find((b) => b.ownerId === 1 && b.kind === 1 && b.hp > 0) ?? null;
      if (!sm) {
        econ.addResource(11, 20, 1);
        econ.addResource(4, 20, 1);
        const castle = econ.buildings.find((b) => b.ownerId === 1 && b.kind === 0 && b.hp > 0);
        const cx = castle ? castle.x : 18;
        const cy = castle ? castle.y : 18;
        outer: for (let r = 3; r <= 14; r++) {
          for (let dy = -r; dy <= r; dy++) {
            for (let dx = -r; dx <= r; dx++) {
              const tx = Math.round(cx + dx);
              const ty = Math.round(cy + dy);
              if (s.loop.map.get(tx, ty)?.territory !== 1) continue;
              const placed = econ.tryPlaceBuilding(1, tx, ty, s.loop.map, 1);
              if (placed) {
                sm = placed;
                break outer;
              }
            }
          }
        }
      }
      if (!sm) throw new Error('Failed to place/locate Sawmill for production telemetry E2E check');
      sm.constructionProgress = 1.0;
      sm.isComplete = true;
      sm.isActive = true;
      sm.targetPaused = false;
      sm.inputBuffer[0] = Math.max(sm.inputBuffer[0] ?? 0, 2);
      if (sm.assignedSettlers.length === 0) {
        const w = s.loop.unitManager.spawnUnit(0, sm.x, sm.y + 0.6);
        w.ownerId = 1;
        w.assignTo(sm.index);
        w.workPhase = 'inside';
        w.workTimer = 0;
        sm.assignedSettlers.push(w.id);
      }
      econ.logistics.spawnItem(11, sm.x, sm.y + 1);
      for (let t = 0; t < 3; t++) {
        s.loop.update(0.4);
      }
      s.selectedUnitIds.clear();
      s.selectedBuildingIndex = sm.index;
      s.syncStore();
    });
    await expect(page.getByTestId('prod-info')).toBeVisible();
    await expect(page.getByTestId('prod-state')).toContainText(/Producing/);
    await expect(page.getByTestId('prod-eta')).toContainText(/Next:\s*\d+s/);
    await expect(page.getByTestId('prod-inputs')).toContainText(/\d+\/2/);
    await expect(page.getByTestId('prod-outputs')).toContainText(/\d+\/8/);
    await expect(page.getByTestId('btn-work-area')).toBeHidden();

    // Castle must NOT show Work Area; completed outdoor Woodcutter MUST show "Work Area"
    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          selectedBuildingIndex: number | null;
          syncStore: () => void;
          loop: {
            economy: {
              buildings: Array<{ index: number; kind: number; ownerId: number; hp: number }>;
            };
          };
        };
      }).s4wnSession;
      if (!s) throw new Error('Missing window.s4wnSession');
      const castle = s.loop.economy.buildings.find((b) => b.ownerId === 1 && b.kind === 0 && b.hp > 0);
      if (castle) {
        s.selectedBuildingIndex = castle.index;
        s.syncStore();
      }
    });
    await expect(page.getByTestId('selection-sheet')).toBeVisible();
    await expect(page.getByTestId('btn-work-area')).toBeHidden();

    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          selectedBuildingIndex: number | null;
          syncStore: () => void;
          loop: {
            map: { get: (x: number, y: number) => { territory: number } | undefined };
            economy: {
              buildings: Array<{
                index: number;
                kind: number;
                ownerId: number;
                hp: number;
                x: number;
                y: number;
                constructionProgress: number;
                isComplete?: boolean;
              }>;
              addResource: (res: number, amt: number, ownerId?: number) => void;
              tryPlaceBuilding: (kind: number, x: number, y: number, map: unknown, ownerId: number) => {
                index: number;
                kind: number;
                ownerId: number;
                hp: number;
                x: number;
                y: number;
                constructionProgress: number;
                isComplete?: boolean;
              } | null;
            };
          };
        };
      }).s4wnSession;
      if (!s) throw new Error('Missing window.s4wnSession');
      const econ = s.loop.economy;
      let wc = econ.buildings.find((b) => b.ownerId === 1 && b.kind === 12 && b.hp > 0) ?? null;
      if (!wc) {
        econ.addResource(11, 20, 1);
        econ.addResource(4, 20, 1);
        const castle = econ.buildings.find((b) => b.ownerId === 1 && b.kind === 0 && b.hp > 0);
        const cx = castle ? castle.x : 18;
        const cy = castle ? castle.y : 18;
        outer: for (let r = 3; r <= 14; r++) {
          for (let dy = -r; dy <= r; dy++) {
            for (let dx = -r; dx <= r; dx++) {
              const tx = Math.round(cx + dx);
              const ty = Math.round(cy + dy);
              if (s.loop.map.get(tx, ty)?.territory !== 1) continue;
              const placed = econ.tryPlaceBuilding(12, tx, ty, s.loop.map, 1);
              if (placed) {
                wc = placed;
                break outer;
              }
            }
          }
        }
      }
      if (!wc) throw new Error('Missing or unplaceable Woodcutter for Work Area E2E check');
      wc.constructionProgress = 1.0;
      wc.isComplete = true;
      s.selectedBuildingIndex = wc.index;
      s.syncStore();
    });
    await expect(page.getByTestId('btn-work-area')).toBeVisible();
    await expect(page.getByTestId('btn-work-area')).toContainText('Work Area');

    await page.evaluate(() => {
      (window as unknown as { s4wnSession?: { clearSelection: () => void } }).s4wnSession?.clearSelection();
    });
    await expect(page.getByTestId('selection-sheet')).toBeHidden();

    // 5e. Tapping a discovered mountain mineral vein opens the ore deposit menu with resource & amount
    const veinCheck = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          handleTapTile: (tx: number, ty: number) => void;
          loop: {
            refreshVisibility: () => void;
            map: {
              get: (x: number, y: number) => { visibility: number; territory: number } | undefined;
            };
            geologist: {
              getAllVeins: () => Array<{
                x: number;
                y: number;
                resource: number;
                richness: number;
                remaining: number;
                maxAmount: number;
                discovered: boolean;
              }>;
            };
          };
        };
      }).s4wnSession;
      if (!s) throw new Error('Missing window.s4wnSession');
      const v = s.loop.geologist.getAllVeins()[0];
      if (!v) throw new Error('No mineral veins seeded on map');
      v.discovered = true;
      const t = s.loop.map.get(v.x, v.y);
      if (t) {
        t.territory = 1;
      }
      s.loop.refreshVisibility();
      s.handleTapTile(v.x, v.y);
      return { remaining: v.remaining, maxAmount: v.maxAmount };
    });
    await expect(page.getByTestId('vein-info')).toBeVisible();
    await expect(page.getByTestId('vein-title')).toContainText(/Ore Vein/);
    await expect(page.getByTestId('vein-amount')).toContainText(
      `${veinCheck.remaining}/${veinCheck.maxAmount}`,
    );
    await expect(page.getByTestId('btn-build-vein-mine')).toBeVisible();
    await page.getByTestId('btn-close-selection').click();
    await expect(page.getByTestId('selection-sheet')).toBeHidden();

    // 5f. Verify mountain mines can be placed tightly (2 tiles apart) while 1-tile overlap is rejected
    const mineSpacing = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          store: { state: { placingBuilding: number | null }; update: (p: { placingBuilding: number | null }) => void };
          isPlacementTileValid: (x: number, y: number) => boolean;
          loop: {
            map: { get: (x: number, y: number) => { terrain: string; territory: number } | undefined };
            economy: {
              tryPlaceBuilding: (kind: number, x: number, y: number, map: unknown, ownerId: number) => { index: number } | null;
              removeBuilding: (idx: number) => boolean;
            };
          };
        };
      }).s4wnSession;
      if (!s) throw new Error('Missing window.s4wnSession');
      const map = s.loop.map;
      const savedTiles: Array<{ x: number; y: number; terrain: string; territory: number }> = [];
      const cx = 42;
      const cy = 18;
      for (let dx = 0; dx <= 2; dx++) {
        const t = map.get(cx + dx, cy);
        if (t) {
          savedTiles.push({ x: cx + dx, y: cy, terrain: t.terrain, territory: t.territory });
          t.terrain = 'Mountain';
          t.territory = 1;
        }
      }
      const prevPlacing = s.store.state.placingBuilding;
      const coal = s.loop.economy.tryPlaceBuilding(62, cx, cy, map, 1); // BuildingType.CoalMine
      s.store.update({ placingBuilding: 63 }); // BuildingType.IronOreMine
      const adjValid = s.isPlacementTileValid(cx + 1, cy);
      const twoTilesValid = s.isPlacementTileValid(cx + 2, cy);
      const adjPlaced = s.loop.economy.tryPlaceBuilding(63, cx + 1, cy, map, 1);
      const closePlaced = s.loop.economy.tryPlaceBuilding(63, cx + 2, cy, map, 1);

      if (coal) s.loop.economy.removeBuilding(coal.index);
      if (adjPlaced) s.loop.economy.removeBuilding(adjPlaced.index);
      if (closePlaced) s.loop.economy.removeBuilding(closePlaced.index);
      s.store.update({ placingBuilding: prevPlacing });
      for (const st of savedTiles) {
        const t = map.get(st.x, st.y);
        if (t) {
          t.terrain = st.terrain;
          t.territory = st.territory;
        }
      }
      return {
        coalOk: coal !== null,
        adjValid,
        twoTilesValid,
        adjRejected: adjPlaced === null,
        closeOk: closePlaced !== null,
      };
    });
    expect(mineSpacing).toEqual({
      coalOk: true,
      adjValid: false,
      twoTilesValid: true,
      adjRejected: true,
      closeOk: true,
    });

    // 6. Exercise Settlers, Goods, Army, and Map drawers
    await page.getByTestId('dock-settlers').click();
    await expect(page.getByTestId('settlers-drawer')).toBeVisible();
    await expect(page.getByTestId('settlers-housing-summary')).toHaveText('28/28');

    // Complete a SmallResidence -> immediately 38/38 + housing-info card (+10), then demolish -> 28/28
    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          selectedBuildingIndex: number | null;
          selectedUnitIds: Set<number>;
          syncStore: () => void;
          loop: {
            update: (dt: number) => void;
            economy: {
              nextBuildingIndex: number;
              buildings: Array<{
                index: number;
                kind: number;
                ownerId: number;
                hp: number;
                maxHp: number;
                x: number;
                y: number;
                constructionProgress: number;
                isActive: boolean;
                productionProgress: number;
                productionCounter: number;
                inputBuffer: number[];
                outputBuffer: number[];
                assignedSettlers: number[];
                maxSettlers: number;
                destructionTimer: null;
                destructionProgress: null;
                garrisonUnitIds: number[];
              }>;
            };
          };
        };
      }).s4wnSession!;
      const castle = s.loop.economy.buildings.find((b) => b.ownerId === 1 && b.kind === 0 && b.hp > 0)!;
      const idx = s.loop.economy.nextBuildingIndex++;
      s.loop.economy.buildings.push({
        index: idx,
        kind: 82, // BuildingType.SmallResidence
        x: castle.x + 5,
        y: castle.y + 1,
        hp: 150,
        maxHp: 150,
        constructionProgress: 1.0,
        isActive: true,
        productionProgress: 0,
        productionCounter: 0,
        inputBuffer: new Array(29).fill(0),
        outputBuffer: new Array(29).fill(0),
        assignedSettlers: [],
        maxSettlers: 0,
        destructionTimer: null,
        destructionProgress: null,
        ownerId: 1,
        garrisonUnitIds: [],
      });
      s.loop.update(0.45);
      s.selectedUnitIds.clear();
      s.selectedBuildingIndex = idx;
      s.syncStore();
    });
    await expect(page.getByTestId('settlers-housing-summary')).toHaveText('38/38');

    // Close settlers drawer so SelectionPanel shows the SmallResidence housing card & demolish button
    await page.getByTestId('dock-settlers').click();
    await expect(page.getByTestId('housing-info')).toBeVisible();
    await expect(page.getByTestId('housing-info')).toContainText('+10');
    await page.locator('.m-action-btn.danger').click();
    await page.locator('.m-action-btn.danger').click();
    await expect(page.getByTestId('selection-sheet')).toBeHidden();

    await page.getByTestId('dock-settlers').click();
    await expect(page.getByTestId('settlers-housing-summary')).toHaveText('28/28');

    await page.getByTestId('dock-economy').click();
    await expect(page.getByTestId('economy-drawer')).toBeVisible();

    await page.getByTestId('dock-army').click();
    await expect(page.getByTestId('army-drawer')).toBeVisible();
    await expect(page.getByTestId('army-need-barracks')).toBeVisible();
    await expect(page.getByTestId('army-drawer')).not.toContainText('Train Sword');
    await expect(page.getByTestId('army-drawer')).not.toContainText('Train Archer');

    // Verify direct menu/non-Barracks recruitment is rejected, then place a Barracks & recruit from it
    const swordsBeforeBarracks = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          recruitUnit: (role: 'swordsman' | 'archer' | 'geologist', buildingIndex?: number) => void;
          syncStore: () => void;
          loop: {
            map: { get: (x: number, y: number) => { territory: number } | undefined };
            economy: {
              buildings: Array<{
                index: number;
                kind: number;
                ownerId: number;
                hp: number;
                x: number;
                y: number;
                constructionProgress: number;
                isActive: boolean;
              }>;
              addResource: (res: number, amt: number, ownerId?: number) => void;
              tryPlaceBuilding: (kind: number, x: number, y: number, map: unknown, ownerId: number) => {
                index: number;
                constructionProgress: number;
                isActive: boolean;
              } | null;
            };
            unitManager: {
              getAliveUnits: () => Array<{ ownerId: number; kind: number }>;
            };
          };
        };
      }).s4wnSession!;
      const econ = s.loop.economy;
      econ.addResource(13, 2, 1); // ResourceType.Weapons = 13
      const countSwords = () =>
        s.loop.unitManager.getAliveUnits().filter((u) => u.ownerId === 1 && u.kind === 1).length;
      const before = countSwords();
      // Recruiting without a Barracks must fail silently without creating a soldier
      s.recruitUnit('swordsman', -1);
      const afterMenuAttempt = countSwords();
      if (afterMenuAttempt !== before) {
        throw new Error(`Expected no soldier without Barracks, got ${before} -> ${afterMenuAttempt}`);
      }
      // Build a completed Barracks so ArmyDrawer lets player jump to it & recruit inside Barracks
      econ.addResource(11, 20, 1);
      econ.addResource(4, 20, 1);
      const castle = econ.buildings.find((b) => b.ownerId === 1 && b.kind === 0 && b.hp > 0);
      const cx = castle ? castle.x : 18;
      const cy = castle ? castle.y : 18;
      let bar: { index: number; constructionProgress: number; isActive: boolean } | null = null;
      outer: for (let r = 3; r <= 16; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            const tx = Math.round(cx + dx);
            const ty = Math.round(cy + dy);
            if (s.loop.map.get(tx, ty)?.territory !== 1) continue;
            const placed = econ.tryPlaceBuilding(16, tx, ty, s.loop.map, 1);
            if (placed) {
              bar = placed;
              break outer;
            }
          }
        }
      }
      if (!bar) throw new Error('Failed to place Barracks for E2E recruitment check');
      bar.constructionProgress = 1.0;
      bar.isActive = true;
      s.syncStore();
      return before;
    });
    await expect(page.getByTestId('btn-focus-barracks')).toBeVisible();
    await page.getByTestId('btn-focus-barracks').click();
    await expect(page.getByTestId('selection-sheet')).toBeVisible();
    await expect(page.getByTestId('btn-train-swordsman')).toBeVisible();
    await expect(page.getByTestId('btn-train-archer')).toBeVisible();
    await page.getByTestId('btn-train-swordsman').click();
    const swordsAfterBarracks = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          clearSelection: () => void;
          loop: { unitManager: { getAliveUnits: () => Array<{ ownerId: number; kind: number }> } };
        };
      }).s4wnSession!;
      const count = s.loop.unitManager.getAliveUnits().filter((u) => u.ownerId === 1 && u.kind === 1).length;
      s.clearSelection();
      return count;
    });
    expect(swordsAfterBarracks).toBe(swordsBeforeBarracks + 1);

    // 6b. Verify Castle HQ Geologist (via Mountain panel) and Scout (via Border Stone panel)
    const geoTarget = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          loop: {
            map: {
              width: number;
              height: number;
              get: (x: number, y: number) => { terrain: string; explored: boolean; territory: number } | undefined;
            };
            unitManager: {
              getAliveUnits: () => Array<{ id: number; ownerId: number; kind: number; x: number; y: number; isInsideBuilding: boolean }>;
            };
          };
          focusTile: (x: number, y: number) => void;
          selectedMountainCoord: { x: number; y: number } | null;
          selectedBorderStoneCoord: { x: number; y: number; wx: number; wy: number } | null;
          syncStore: () => void;
        };
      }).s4wnSession!;
      const p1Castle = s.loop.unitManager.getAliveUnits().find((u) => u.ownerId === 1 && u.kind === 5);
      if (!p1Castle) throw new Error('Missing starting HQ Geologist');
      const p1Scout = s.loop.unitManager.getAliveUnits().find((u) => u.ownerId === 1 && u.kind === 12);
      if (!p1Scout) throw new Error('Missing starting HQ Scout');
      const startInside = p1Castle.isInsideBuilding && p1Scout.isInsideBuilding;

      let bestMtn: { x: number; y: number; d: number } | null = null;
      for (let y = 2; y < s.loop.map.height - 2; y++) {
        for (let x = 2; x < s.loop.map.width - 2; x++) {
          const t = s.loop.map.get(x, y);
          if (!t || (t.terrain !== 'Mountain' && t.terrain !== 'Snow')) continue;
          const d = Math.hypot(x - p1Castle.x, y - p1Castle.y);
          if (!bestMtn || d < bestMtn.d) bestMtn = { x, y, d };
        }
      }
      if (!bestMtn) throw new Error('No mountain tile found on map');
      const mTile = s.loop.map.get(bestMtn.x, bestMtn.y)!;
      mTile.explored = true;
      (s as unknown as { selectedMountainCoord: { x: number; y: number } | null }).selectedMountainCoord = {
        x: bestMtn.x,
        y: bestMtn.y,
      };
      s.syncStore();
      return { startInside, mtnX: bestMtn.x, mtnY: bestMtn.y };
    });
    expect(geoTarget.startInside).toBe(true);
    await expect(page.getByTestId('mountain-panel')).toBeVisible();
    await page.getByTestId('btn-send-geologist').click();

    const geoSurveyed = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          loop: {
            geologist: { getSurveyedTileCount: () => number };
            unitManager: {
              getAliveUnits: () => Array<{ id: number; ownerId: number; kind: number; x: number; y: number; isInsideBuilding: boolean }>;
            };
            update: (dt: number) => void;
          };
        };
      }).s4wnSession!;
      const geo = s.loop.unitManager.getAliveUnits().find((u) => u.ownerId === 1 && u.kind === 5)!;
      const exited = !geo.isInsideBuilding;
      for (let t = 0; t < 240; t++) {
        s.loop.update(0.4);
      }
      return { exited, surveyedCount: s.loop.geologist.getSurveyedTileCount() };
    });
    expect(geoSurveyed.exited).toBe(true);
    expect(geoSurveyed.surveyedCount).toBeGreaterThanOrEqual(1);

    // Select a player border stone adjacent to unexplored fog and dispatch Scout
    const scoutSetup = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          loop: {
            map: {
              width: number;
              height: number;
              get: (x: number, y: number) => { territory: number; explored: boolean } | undefined;
              isExplored: (x: number, y: number) => boolean;
            };
          };
          selectedBorderStoneCoord: { x: number; y: number; wx: number; wy: number } | null;
          syncStore: () => void;
        };
      }).s4wnSession!;
      const map = s.loop.map;
      let chosen: { x: number; y: number } | null = null;
      let exploredBefore = 0;
      for (let y = 1; y < map.height - 1; y++) {
        for (let x = 1; x < map.width - 1; x++) {
          if (map.isExplored(x, y)) exploredBefore++;
          if (chosen) continue;
          const t = map.get(x, y);
          if (!t || t.territory !== 1) continue;
          // Ensure unexplored fog exists within radius 10
          let unexp = 0;
          for (let dy = -10; dy <= 10; dy++) {
            for (let dx = -10; dx <= 10; dx++) {
              const nx = x + dx;
              const ny = y + dy;
              if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
              if (dx * dx + dy * dy <= 100 && !map.isExplored(nx, ny)) unexp++;
            }
          }
          if (unexp > 5) chosen = { x, y };
        }
      }
      if (!chosen) throw new Error('No border stone near fog found');
      (s as unknown as {
        selectedBorderStoneCoord: { x: number; y: number; wx: number; wy: number } | null;
      }).selectedBorderStoneCoord = {
        x: chosen.x,
        y: chosen.y,
        wx: chosen.x,
        wy: chosen.y,
      };
      s.syncStore();
      return { exploredBefore };
    });
    await expect(page.getByTestId('border-stone-panel')).toBeVisible();
    await expect(page.getByTestId('btn-send-scout')).toBeEnabled();
    await page.getByTestId('btn-send-scout').click();

    const scoutResult = await page.evaluate((before) => {
      const s = (window as unknown as {
        s4wnSession?: {
          loop: {
            map: { width: number; height: number; isExplored: (x: number, y: number) => boolean };
            unitManager: {
              getAliveUnits: () => Array<{ id: number; ownerId: number; kind: number; isInsideBuilding: boolean }>;
            };
            update: (dt: number) => void;
          };
        };
      }).s4wnSession!;
      const scout = s.loop.unitManager.getAliveUnits().find((u) => u.ownerId === 1 && u.kind === 12)!;
      const exited = !scout.isInsideBuilding;
      for (let t = 0; t < 350; t++) {
        s.loop.update(0.4);
      }
      let exploredAfter = 0;
      for (let y = 0; y < s.loop.map.height; y++) {
        for (let x = 0; x < s.loop.map.width; x++) {
          if (s.loop.map.isExplored(x, y)) exploredAfter++;
        }
      }
      return { exited, exploredDelta: exploredAfter - before };
    }, scoutSetup.exploredBefore);
    expect(scoutResult.exited).toBe(true);
    expect(scoutResult.exploredDelta).toBeGreaterThan(0);

    await page.getByTestId('dock-map').click();
    await expect(page.getByTestId('map-drawer')).toBeVisible();

    // 7. Open Pause Menu, Save Settlement, Return to Menu & Continue Saved Game
    await page.getByTestId('btn-menu').click();
    await expect(page.getByTestId('pause-modal')).toBeVisible();
    await page.getByTestId('pause-modal').getByRole('button', { name: /Save/i }).click();
    await expect(page.getByTestId('pause-modal')).toBeHidden();

    await page.getByTestId('btn-menu').click();
    await expect(page.getByTestId('pause-modal')).toBeVisible();
    await expect(page.getByTestId('pause-btn-fullscreen')).toBeVisible();
    await expect(page.getByTestId('pause-btn-wakelock')).toBeVisible();
    await expect(page.getByTestId('bg-sim-note')).toBeVisible();
    await expect(page.getByTestId('btn-download-debug-dump')).toBeVisible();
    await expect(page.getByTestId('btn-report-github-issue')).toBeVisible();
    const [debugDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('btn-download-debug-dump').click(),
    ]);
    expect(debugDownload.suggestedFilename()).toMatch(/^sce-debug-dump-\d{8}-\d{6}-t\d+\.json$/);
    const debugStream = await debugDownload.createReadStream();
    expect(debugStream).not.toBeNull();
    const debugChunks: Buffer[] = [];
    for await (const chunk of debugStream!) debugChunks.push(Buffer.from(chunk));
    const parsedDump = JSON.parse(Buffer.concat(debugChunks).toString('utf8'));
    expect(parsedDump.meta?.schemaVersion).toBe(1);
    expect(parsedDump.actionLog?.entries?.some((e: { type: string }) => e.type === 'session_start')).toBe(true);
    expect(parsedDump.actionLog?.entries?.some((e: { type: string }) => e.type === 'session_save')).toBe(true);
    expect(parsedDump.diagnostics).toBeTruthy();
    expect(parsedDump.snapshot?.buildings?.length).toBeGreaterThan(0);
    await page.getByTestId('pause-modal').getByRole('button', { name: /Menu|Quit/i }).click();
    await expect(page.getByTestId('main-menu')).toBeVisible();
    await expect(page.getByTestId('btn-continue-save')).toBeVisible();

    await page.getByTestId('btn-continue-save').click();
    await expect(page.getByTestId('topbar-resources')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('#renderCanvas')).toBeVisible();
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const s = (window as unknown as {
              s4wnSession?: {
                renderer?: { initialized?: boolean; terrainLayer?: { children?: unknown[] } };
                loop?: { seatNations?: Record<number, string> };
              };
            }).s4wnSession;
            return Boolean(
              s?.renderer?.initialized &&
                (s.renderer.terrainLayer?.children?.length ?? 0) > 0 &&
                s.loop?.seatNations?.[1] === 'vikings',
            );
          }),
        { timeout: 15000 },
      )
      .toBe(true);

    // 8. Verify zero HTTP 4xx/5xx, page errors, or console errors
    expect(failedResponses, `Failed HTTP responses:\n${failedResponses.join('\n')}`).toEqual([]);
    expect(pageErrors, `Uncaught page errors:\n${pageErrors.join('\n')}`).toEqual([]);
    expect(consoleErrors, `Console errors:\n${consoleErrors.join('\n')}`).toEqual([]);
  });

  test('switching language to German translates Main Menu, Dock, Build Drawer & Pause Modal live', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedResponses: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 400) failedResponses.push(`${res.status()} ${res.url()}`);
    });

    await page.goto('/');
    await expect(page.getByTestId('main-menu')).toBeVisible();

    await page.getByTestId('lang-de').click();
    await expect(page.getByTestId('tab-solo')).toContainText('Solo gegen KI');
    await expect(page.getByTestId('btn-start-solo')).toContainText('Siedlung starten');

    await page.getByTestId('btn-start-solo').click();
    await expect(page.locator('#renderCanvas')).toBeVisible();
    await expect(page.getByTestId('dock-build')).toBeVisible({ timeout: 15000 });

    await expect(page.getByTestId('dock-build')).toContainText('Bauen');
    await expect(page.getByTestId('dock-settlers')).toContainText('Siedler');
    await expect(page.getByTestId('dock-economy')).toContainText('Waren');
    await expect(page.getByTestId('dock-army')).toContainText('Armee');
    await expect(page.getByTestId('dock-map')).toContainText('Karte');

    await page.getByTestId('dock-build').click();
    await expect(page.getByTestId('build-subtab-raw')).toContainText('Rohstoffe');
    await expect(page.getByTestId('build-subtab-food')).toContainText('Nahrung');
    await expect(page.getByTestId('build-subtab-smiths')).toContainText('Schmiede');
    await expect(page.getByTestId('build-subtab-settlement')).toContainText('Stadt');
    await expect(page.getByTestId('build-subtab-military')).toContainText('Militär');
    await expect(page.getByTestId('build-subtab-decor')).toContainText('Deko');
    await expect(page.getByTestId('build-btn-12')).toContainText('Holzfällerhütte');

    // Emit a structured settlement alert and verify German alert pill & MapDrawer translation
    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          loop: {
            state: { ticks: number };
            alertInbox: { push: (a: Record<string, unknown>, cd?: number) => void };
          };
          syncStore: () => void;
        };
      }).s4wnSession;
      if (!s) throw new Error('Missing window.s4wnSession');
      s.loop.alertInbox.push(
        {
          category: 'construction',
          code: 'building_complete',
          params: { buildingKind: 12, x: 18, y: 20 },
          title: 'Woodcutter complete',
          detail: 'Finished at (18, 20)',
          x: 18,
          y: 20,
          tick: s.loop.state.ticks + 1000,
          dedupeKey: 'e2e-alert-woodcutter',
        },
        0,
      );
      s.syncStore();
    });

    await expect(page.getByTestId('alert-pill')).toContainText('Holzfällerhütte fertiggestellt');

    await page.getByTestId('dock-map').click();
    await expect(page.getByTestId('alert-item').first()).toContainText('Holzfällerhütte fertiggestellt');

    await page.getByTestId('btn-menu').click();
    await expect(page.getByTestId('pause-modal')).toContainText('Spielmenü');
    await expect(page.getByTestId('pause-modal')).toContainText('Fortsetzen');

    await page.getByTestId('pause-lang-en').click();
    await expect(page.getByTestId('pause-modal')).toContainText('Game Menu');
    await expect(page.getByTestId('pause-modal')).toContainText('Resume');
    await expect(page.getByTestId('alert-pill')).toContainText('Woodcutter complete');

    expect(failedResponses, `Failed HTTP responses:\n${failedResponses.join('\n')}`).toEqual([]);
    expect(pageErrors, `Uncaught page errors:\n${pageErrors.join('\n')}`).toEqual([]);
    expect(consoleErrors, `Console errors:\n${consoleErrors.join('\n')}`).toEqual([]);
  });

  test('portrait phone (390x844): Settlers II campaign Chapters 1 & 2 flow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedResponses: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 400) failedResponses.push(`${res.status()} ${res.url()}`);
    });

    await page.goto('/');
    await expect(page.getByTestId('main-menu')).toBeVisible();
    await page.getByTestId('tab-campaign').click();
    await expect(page.getByTestId('campaign-card-c1_beginning')).toBeVisible();
    await expect(page.getByTestId('campaign-card-c2_neighbor_gate')).toBeVisible();

    // Launch Chapter I (peaceful learning mission with progressive unlocks)
    await page.getByTestId('btn-start-campaign-c1_beginning').click();
    await expect(page.getByTestId('campaign-hud')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('btn-focus-gate')).toBeVisible();

    // Woodcutter is unlocked at Stage 1, GuardTower is locked until Stage 3
    await page.getByTestId('dock-build').click();
    await expect(page.getByTestId('build-btn-12')).toHaveAttribute('data-locked', 'false');
    await page.getByTestId('build-subtab-military').click();
    await expect(page.getByTestId('build-btn-18')).toHaveAttribute('data-locked', 'true');
    await page.getByTestId('build-btn-18').click();
    await expect(page.getByTestId('placement-bar')).not.toBeVisible();

    // Claim Ancient Portal Gate inside Chapter I to trigger victory & Continue CTA
    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          loop: {
            portalGate: { x: number; y: number; ownerId: number; captured: boolean } | null;
            economy: {
              nextBuildingIndex: number;
              buildings: Array<Record<string, unknown>>;
              garrisonUnit: (bIdx: number, uId: number) => boolean;
            };
            unitManager: {
              spawnUnit: (kind: number, x: number, y: number) => {
                id: number;
                ownerId: number;
                garrison: (bIdx: number) => void;
              };
            };
            territoryManager: { updateTerritory: () => void };
            update: (dt: number) => void;
          };
          syncStore: () => void;
        };
      }).s4wnSession;
      if (!s || !s.loop.portalGate) throw new Error('Missing campaign session or portalGate');
      const g = s.loop.portalGate;
      const bIdx = s.loop.economy.nextBuildingIndex++;
      const tx = g.x - 4;
      const ty = g.y;
      s.loop.economy.buildings.push({
        index: bIdx,
        kind: 18, // GuardTower
        x: tx,
        y: ty,
        hp: 400,
        maxHp: 400,
        constructionProgress: 1.0,
        isActive: true,
        productionProgress: 0,
        productionCounter: 0,
        inputBuffer: new Array(29).fill(0),
        outputBuffer: new Array(29).fill(0),
        assignedSettlers: [],
        maxSettlers: 0,
        destructionTimer: null,
        destructionProgress: null,
        ownerId: 1,
        garrisonUnitIds: [],
      });
      const guard = s.loop.unitManager.spawnUnit(1, tx, ty); // Swordsman
      guard.ownerId = 1;
      s.loop.economy.garrisonUnit(bIdx, guard.id);
      guard.garrison(bIdx);
      s.loop.territoryManager.updateTerritory();
      s.loop.update(0.41);
      s.syncStore();
    });

    await expect(page.getByTestId('outcome-modal')).toBeVisible({ timeout: 5000 });
    await expect(page.getByTestId('btn-next-campaign')).toBeVisible();

    // Advance directly to Chapter II — all buildings unlocked, gate starts in Viking territory
    await page.getByTestId('btn-next-campaign').click();
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const s = (window as unknown as {
              s4wnSession?: {
                loop: {
                  campaignState?: { missionId: string } | null;
                  portalGate?: { ownerId: number; captured: boolean } | null;
                };
              };
            }).s4wnSession;
            return s?.loop.campaignState?.missionId ?? null;
          }),
        { timeout: 15000 },
      )
      .toBe('c2_neighbor_gate');

    const ch2Gate = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          loop: { portalGate?: { ownerId: number; captured: boolean } | null };
        };
      }).s4wnSession;
      return s?.loop.portalGate ?? null;
    });
    expect(ch2Gate?.ownerId).toBe(2);
    expect(ch2Gate?.captured).toBe(false);

    await expect(page.getByTestId('campaign-hud')).toBeVisible();
    await page.getByTestId('dock-build').click();
    await page.getByTestId('build-subtab-military').click();
    await expect(page.getByTestId('build-btn-18')).toHaveAttribute('data-locked', 'false');
    await expect(page.getByTestId('build-btn-16')).toHaveAttribute('data-locked', 'false');

    expect(failedResponses, `Failed HTTP responses:\n${failedResponses.join('\n')}`).toEqual([]);
    expect(pageErrors, `Uncaught page errors:\n${pageErrors.join('\n')}`).toEqual([]);
    expect(consoleErrors, `Console errors:\n${consoleErrors.join('\n')}`).toEqual([]);
  });

  test('portrait phone (390x844): exact visual click selects settler near Castle & shows profession, ware, activity', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedResponses: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 400) failedResponses.push(`${res.status()} ${res.url()}`);
    });

    await page.goto('/');
    await page.getByTestId('btn-start-solo').click();
    await expect(page.locator('#renderCanvas')).toBeVisible();
    await expect(page.getByTestId('dock-build')).toBeVisible({ timeout: 20000 });
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const s = (window as unknown as {
              s4wnSession?: { camera: { y: number } };
            }).s4wnSession;
            return s?.camera.y ?? 0;
          }),
        { timeout: 15000 },
      )
      .toBeGreaterThan(0);

    const clickTarget = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          camera: {
            worldToScreen: (wx: number, wy: number) => { x: number; y: number };
            zoom: number;
          };
          renderer: { getUnitRenderPos: (id: number) => { x: number; y: number } | null };
          syncStore: () => void;
          loop: {
            state: { isPaused: boolean };
            map: {
              getHeightAt: (x: number, y: number) => number;
              get: (x: number, y: number) => { elevation: number } | undefined;
            };
            economy: {
              nextBuildingIndex: number;
              buildings: Array<{
                index: number;
                kind: number;
                x: number;
                y: number;
                hp: number;
                maxHp: number;
                constructionProgress: number;
                isActive: boolean;
                productionProgress: number;
                productionCounter: number;
                inputBuffer: number[];
                outputBuffer: number[];
                assignedSettlers: number[];
                maxSettlers: number;
                destructionTimer: number | null;
                destructionProgress: number | null;
                ownerId: number;
                garrisonUnitIds: number[];
              }>;
            };
            unitManager: {
              spawnUnit: (kind: number, x: number, y: number) => {
                id: number;
                ownerId: number;
                assignedBuilding: number | null;
                state: number;
                workPhase: string;
                carrying: { resource: number; amount: number } | null;
                x: number;
                y: number;
              };
            };
          };
        };
      }).s4wnSession;
      if (!s) throw new Error('Missing window.s4wnSession');
      const castle = s.loop.economy.buildings.find((b) => b.kind === 0 && b.ownerId === 1);
      if (!castle) throw new Error('Missing player Castle');

      // Pause sim so the worker holds position right beside the Castle silhouette
      s.loop.state.isPaused = true;

      const farmIdx = s.loop.economy.nextBuildingIndex++;
      s.loop.economy.buildings.push({
        index: farmIdx,
        kind: 10, // BuildingType.Farm
        x: castle.x + 6,
        y: castle.y + 4,
        hp: 200,
        maxHp: 200,
        constructionProgress: 1.0,
        isActive: true,
        productionProgress: 0,
        productionCounter: 0,
        inputBuffer: new Array(29).fill(0),
        outputBuffer: new Array(29).fill(0),
        assignedSettlers: [],
        maxSettlers: 1,
        destructionTimer: null,
        destructionProgress: null,
        ownerId: 1,
        garrisonUnitIds: [],
      });

      const tx = castle.x - 1.2;
      const ty = castle.y + 1.0;
      const worker = s.loop.unitManager.spawnUnit(3, tx, ty); // UnitKind.Worker
      worker.ownerId = 1;
      worker.assignedBuilding = farmIdx;
      worker.state = 1; // UnitState.Moving
      worker.workPhase = 'walking_to_door';
      worker.carrying = { resource: 0, amount: 1 }; // ResourceType.Wood
      s.syncStore();

      const canvas = document.getElementById('renderCanvas') as HTMLCanvasElement;
      const rect = canvas.getBoundingClientRect();
      const rp = { x: tx, y: ty };
      const elev = s.loop.map.getHeightAt(rp.x, rp.y) / 0.6;
      const wx = (rp.x - rp.y) * 32;
      const wy = (rp.x + rp.y) * 16 - elev * 10 - 10;
      const sp = s.camera.worldToScreen(wx, wy);

      // Empty ground spot well inside the 390x844 viewport and away from Castle/Farm/units
      const ex = castle.x - 4.0;
      const ey = castle.y - 4.0;
      const eElev = s.loop.map.getHeightAt(ex, ey) / 0.6;
      const esp = s.camera.worldToScreen((ex - ey) * 32, (ex + ey) * 16 - eElev * 10);

      return {
        unitX: rect.left + sp.x,
        unitY: rect.top + sp.y,
        emptyX: rect.left + esp.x,
        emptyY: rect.top + esp.y,
      };
    });

    await page.waitForTimeout(150);
    await page.mouse.click(clickTarget.unitX, clickTarget.unitY);

    await expect(page.getByTestId('unit-inspector-card')).toBeVisible();
    await expect(page.getByTestId('unit-profession')).toContainText('Farmer');
    await expect(page.getByTestId('unit-carrying')).toContainText('Wood');
    await expect(page.getByTestId('unit-activity')).toContainText('Going to Farm');

    // Switch live to German and confirm localized profession, ware, and activity
    await page.getByTestId('btn-menu').click();
    await page.getByTestId('pause-lang-de').click();
    await page.getByRole('button', { name: /Fortsetzen/i }).click();

    await expect(page.getByTestId('unit-profession')).toContainText('Bauer');
    await expect(page.getByTestId('unit-carrying')).toContainText('Holz');
    await expect(page.getByTestId('unit-activity')).toContainText('Geht zur Getreidefarm');

    // Restore English for test isolation
    await page.getByTestId('btn-menu').click();
    await page.getByTestId('pause-lang-en').click();
    await page.getByRole('button', { name: /Resume/i }).click();

    // Tapping open ground away from buildings clears selection instead of grabbing nearby Castle
    await page.mouse.click(clickTarget.emptyX, clickTarget.emptyY);
    await expect(page.getByTestId('selection-sheet')).toBeHidden();

    expect(failedResponses, `Failed HTTP responses:\n${failedResponses.join('\n')}`).toEqual([]);
    expect(pageErrors, `Uncaught page errors:\n${pageErrors.join('\n')}`).toEqual([]);
    expect(consoleErrors, `Console errors:\n${consoleErrors.join('\n')}`).toEqual([]);
  });

  test('URL deep-link ?room=K7MP pre-fills the Couch Join input automatically', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?room=K7MP');
    await expect(page.getByTestId('input-room-code')).toHaveValue('K7MP');
  });
});
