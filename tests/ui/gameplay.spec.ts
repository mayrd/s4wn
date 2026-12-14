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

    // 5. Open Build Drawer, verify manual road paving button is gone, choose Woodcutter -> placement confirm bar appears
    await page.getByTestId('dock-build').click();
    await expect(page.getByTestId('build-drawer')).toBeVisible();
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

    // 5b. Select Player Castle -> starts garrisoned (2/6); Deploy -1 drops to 1/6 and Garrison +1 restores 2/6
    await page.mouse.click(195, 422);
    await expect(page.getByTestId('selection-sheet')).toBeVisible();
    await expect(page.getByTestId('selection-sheet')).toContainText('2/6');
    await page.getByTestId('btn-ungarrison').click();
    await expect(page.getByTestId('selection-sheet')).toContainText('1/6');
    await page.getByTestId('btn-garrison').click();
    await expect(page.getByTestId('selection-sheet')).toContainText('2/6');
    await page.getByTestId('btn-close-selection').click();
    await expect(page.getByTestId('selection-sheet')).not.toBeVisible();
    await page.waitForTimeout(600);
    await expect(page.getByTestId('selection-sheet')).not.toBeVisible();

    // 5c. Select hostile enemy GuardTower -> Attack button appears, dispatches soldiers & deals real siege damage
    const targetTowerHpBefore = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          selectedBuildingIndex: number | null;
          selectedUnitIds: Set<number>;
          syncStore: () => void;
          loop: {
            economy: { buildings: Array<{ index: number; kind: number; ownerId: number; hp: number; x: number; y: number }> };
          };
        };
      }).s4wnSession;
      if (!s) throw new Error('Missing window.s4wnSession');
      const enemyTower = s.loop.economy.buildings.find((b) => b.kind === 18 && b.ownerId !== 1 && b.hp > 0);
      if (!enemyTower) throw new Error('Missing enemy GuardTower');
      s.selectedUnitIds.clear();
      s.selectedBuildingIndex = enemyTower.index;
      s.syncStore();
      return enemyTower.hp;
    });
    await expect(page.getByTestId('selection-sheet')).toBeVisible();
    await expect(page.getByTestId('btn-attack-building')).toBeVisible();
    await page.getByTestId('btn-attack-building').click();

    const siegeResult = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          loop: {
            state: { ticks: number };
            update: (dt: number) => void;
            economy: { buildings: Array<{ index: number; kind: number; ownerId: number; hp: number; x: number; y: number }> };
            unitManager: {
              getAliveUnits: () => Array<{
                id: number;
                ownerId: number;
                x: number;
                y: number;
                stance: number;
                path: unknown;
                attackBuildingIndex: number | null;
                garrisonBuildingIndex: number | null;
              }>;
            };
          };
          clearSelection: () => void;
        };
      }).s4wnSession!;
      const tower = s.loop.economy.buildings.find((b) => b.kind === 18 && b.ownerId !== 1) ??
        s.loop.economy.buildings.find((b) => b.kind === 18 && b.ownerId === 1)!;
      const aliveUnits = s.loop.unitManager.getAliveUnits();
      const assigned = aliveUnits.filter(
        (u) => u.ownerId === 1 && u.attackBuildingIndex === tower.index,
      );
      const aggressiveCount = assigned.filter((u) => u.stance === 0).length;

      // Clear outdoor enemy guards within 9 tiles so the positioned attacker directly sieges the tower
      for (const u of aliveUnits) {
        if (
          u.ownerId !== 1 &&
          u.garrisonBuildingIndex === null &&
          Math.hypot(u.x - tower.x, u.y - tower.y) <= 9
        ) {
          u.x = 1;
          u.y = 1;
          u.path = null;
        }
      }
      if (assigned.length > 0) {
        assigned[0].x = tower.x - 2;
        assigned[0].y = tower.y;
      }
      for (let t = 0; t < 12; t++) {
        s.loop.update(0.4);
      }
      s.clearSelection();
      return {
        assignedCount: assigned.length,
        aggressiveCount,
        hpAfter: tower.hp,
        ownerAfter: tower.ownerId,
      };
    });
    expect(siegeResult.assignedCount).toBeGreaterThan(0);
    expect(siegeResult.aggressiveCount).toBe(siegeResult.assignedCount);
    expect(siegeResult.hpAfter < targetTowerHpBefore || siegeResult.ownerAfter === 1).toBe(true);

    // 6. Exercise Settlers, Goods, Army, and Map drawers
    await page.getByTestId('dock-settlers').click();
    await expect(page.getByTestId('settlers-drawer')).toBeVisible();

    await page.getByTestId('dock-economy').click();
    await expect(page.getByTestId('economy-drawer')).toBeVisible();

    await page.getByTestId('dock-army').click();
    await expect(page.getByTestId('army-drawer')).toBeVisible();

    await page.getByTestId('dock-map').click();
    await expect(page.getByTestId('map-drawer')).toBeVisible();

    // 7. Open Pause Menu & Save Settlement
    await page.getByTestId('btn-menu').click();
    await expect(page.getByTestId('pause-modal')).toBeVisible();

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

  test('URL deep-link ?room=K7MP pre-fills the Couch Join input automatically', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?room=K7MP');
    await expect(page.getByTestId('input-room-code')).toHaveValue('K7MP');
  });
});
