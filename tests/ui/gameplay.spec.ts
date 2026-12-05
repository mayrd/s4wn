import { test, expect } from '@playwright/test';

test.describe('S4WN v2 Roman Vertical Slice E2E', () => {
  test('boots menu, starts skirmish, recruits unit, toggles build & debug with zero 404s or console errors', async ({ page }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedResponses: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });
    page.on('response', (res) => {
      if (res.status() >= 400) {
        failedResponses.push(`${res.status()} ${res.url()}`);
      }
    });

    await page.goto('/');

    // 1. Main Menu renders cleanly
    await expect(page.getByTestId('main-menu')).toBeVisible();
    await expect(page.locator('.menu-logo')).toBeVisible();

    // 2. Start Roman Skirmish -> lazy-loads Babylon.js & renders HUD
    await page.getByTestId('btn-new-skirmish').click();
    await expect(page.getByTestId('top-bar')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('free-settlers-display')).toBeVisible();
    await expect(page.getByTestId('build-panel')).toBeVisible();
    await expect(page.getByTestId('minimap')).toBeVisible();
    await expect(page.locator('#renderCanvas')).toBeVisible();

    // 3. Recruit a Roman Swordsman
    await page.getByTestId('tab-recruit').click();
    await page.getByTestId('recruit-swordsman').click();
    await expect(page.getByTestId('status-toast')).toContainText('Recruited Swordsman');

    // 4. Select a Woodcutter in Build Panel & place on Roman territory near Castle
    await page.getByTestId('tab-basic').click();
    const woodcutterBtn = page.getByTestId('build-Woodcutter');
    await woodcutterBtn.click();
    await expect(woodcutterBtn).toHaveClass(/selected/);

    // Move cursor over grass inside player territory (slightly right of center castle) and place
    await page.mouse.move(760, 420);
    await page.mouse.click(760, 420);
    // Cancel if placement didn't land on a buildable tile so subsequent drag-select works cleanly
    await page.keyboard.press('Escape');

    // 5. Drag box-select starting units around the center Castle, assign Ctrl+1 group, and issue a right-click move order
    await page.mouse.move(340, 140);
    await page.mouse.down();
    await page.mouse.move(960, 580, { steps: 6 });
    await page.mouse.up();
    await expect(page.getByTestId('selection-panel')).toBeVisible();

    await page.keyboard.press('Control+1');
    await expect(page.getByTestId('control-group-1')).toBeVisible();

    await page.mouse.click(720, 340, { button: 'right' });
    await expect(page.getByTestId('status-toast')).toContainText('Moving');

    // 6. Switch language to German in Pause Menu & verify live HUD translation
    await page.getByTestId('btn-menu').click();
    await expect(page.getByTestId('pause-modal')).toBeVisible();
    await page.getByTestId('settings-lang-de').click();
    await page.getByTestId('btn-resume-match').click();
    await expect(page.getByTestId('pop-display')).toContainText('Bev.');

    // 7. Open F3 Debug Overlay
    await page.keyboard.press('F3');
    await expect(page.getByTestId('debug-overlay')).toBeVisible();

    // 8. Strict zero-error & zero-404 assertions
    expect(failedResponses, `HTTP 4xx/5xx responses:\n${failedResponses.join('\n')}`).toEqual([]);
    expect(pageErrors, `Uncaught page errors:\n${pageErrors.join('\n')}`).toEqual([]);
    expect(consoleErrors, `Console errors:\n${consoleErrors.join('\n')}`).toEqual([]);
  });

  test('decoupled ?explorer=1 route loads Roman .glb models with zero 404s or errors', async ({ page }) => {
    const consoleErrors: string[] = [];
    const failedResponses: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('response', (res) => {
      if (res.status() >= 400) failedResponses.push(`${res.status()} ${res.url()}`);
    });

    await page.goto('/?explorer=1');
    await expect(page.getByTestId('asset-explorer')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('explorer-stats')).toContainText('Loaded', { timeout: 15000 });

    // Switch to Roman Swordsman and Viking Great Hall .glb models
    await page.getByTestId('explorer-item-romans-swordsman').click();
    await expect(page.getByTestId('explorer-stats')).toContainText('Roman Swordsman · Loaded', { timeout: 15000 });

    await page.getByTestId('explorer-item-vikings-castle').click();
    await expect(page.getByTestId('explorer-stats')).toContainText('Viking Great Hall · Loaded', { timeout: 15000 });

    await page.getByTestId('explorer-item-mayans-castle').click();
    await expect(page.getByTestId('explorer-stats')).toContainText('Mayan Castle · Loaded', { timeout: 15000 });

    await page.getByTestId('explorer-item-dark-castle').click();
    await expect(page.getByTestId('explorer-stats')).toContainText('Dark Castle · Loaded', { timeout: 15000 });

    // Verify EN/DE/FR/ES Translations Card & Live Woodcutter Production Loop Diorama
    await page.getByTestId('explorer-item-romans-woodcutter').click();
    await expect(page.getByTestId('explorer-stats')).toContainText('Roman Woodcutter · Loaded', { timeout: 15000 });
    await expect(page.getByTestId('explorer-translations')).toContainText('Holzfällerhütte');
    await expect(page.getByTestId('explorer-phase')).toBeVisible();

    expect(failedResponses).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('verifies Victory Mode, Map Seed, Achievements, Shortcuts Modal, Diplomacy, and Economy Settlers & Overview filters', async ({ page }) => {
    const consoleErrors: string[] = [];
    const failedResponses: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('response', (res) => {
      if (res.status() >= 400) failedResponses.push(`${res.status()} ${res.url()}`);
    });

    await page.goto('/');
    await expect(page.getByTestId('main-menu')).toBeVisible();

    // Toggle Achievements Trophy Room & Match History drawers on MainMenu
    await page.getByTestId('btn-achievements').click();
    await expect(page.getByTestId('achievements-list')).toBeVisible();
    await page.getByTestId('btn-match-history').click();
    await expect(page.getByTestId('match-history-list')).toBeVisible();

    // Select Economic Victory & roll a random Map Seed, then start skirmish
    await page.getByTestId('victory-economic').click();
    await page.getByTestId('btn-random-seed').click();
    await page.getByTestId('btn-new-skirmish').click();

    await expect(page.getByTestId('top-bar')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('victory-goal-hud')).toBeVisible();

    // Open Keyboard Shortcuts reference modal via TopBar ? button and close
    await page.getByTestId('btn-shortcuts').click();
    await expect(page.getByTestId('shortcuts-modal')).toBeVisible();
    await page.getByTestId('btn-close-shortcuts').click();
    await expect(page.getByTestId('shortcuts-modal')).toBeHidden();

    // Open Diplomacy panel and close via its ✕ button (modal backdrop covers TopBar)
    await page.getByTestId('btn-diplomacy').click();
    await expect(page.getByTestId('diplomacy-panel')).toBeVisible();
    await page.getByTestId('btn-close-diplomacy').click();
    await expect(page.getByTestId('diplomacy-panel')).toBeHidden();

    // Toggle Tactical Minimap expand mode
    await page.getByTestId('btn-minimap-expand').click();

    // Open Economy panel -> Settlers Census tab & Overview Settlement Advisor + Issues filter
    await page.getByTestId('btn-economy').click();
    await expect(page.getByTestId('economy-panel')).toBeVisible();
    await page.getByTestId('eco-tab-settlers').click();
    await expect(page.getByTestId('eco-settlers-panel')).toBeVisible();
    await page.getByTestId('eco-tab-overview').click();
    await expect(page.getByTestId('settlement-advisor')).toBeVisible();
    await page.getByTestId('overview-filter-issues').click();
    await page.getByTestId('btn-close-economy').click();
    await expect(page.getByTestId('economy-panel')).toBeHidden();

    // Open Pause Modal -> cycle Weather, Save & Delete Slot 1, verify Fullscreen button, resume
    await page.getByTestId('btn-menu').click();
    await expect(page.getByTestId('pause-modal')).toBeVisible();
    await page.getByTestId('btn-weather-mode').click();
    await page.getByTestId('save-slot-1').click();
    await expect(page.getByTestId('delete-slot-1')).toBeEnabled();
    await page.getByTestId('delete-slot-1').click();
    await expect(page.getByTestId('delete-slot-1')).toBeDisabled();
    await expect(page.getByTestId('btn-fullscreen')).toBeVisible();
    await page.getByTestId('btn-resume-match').click();
    await expect(page.getByTestId('pause-modal')).toBeHidden();

    expect(failedResponses).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('loads standalone Map Editor with Undo/Redo controls cleanly', async ({ page }) => {
    const consoleErrors: string[] = [];
    const failedResponses: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('response', (res) => {
      if (res.status() >= 400) failedResponses.push(`${res.status()} ${res.url()}`);
    });

    await page.goto('/?editor=1');
    await expect(page.getByTestId('editor-panel')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('btn-editor-undo')).toBeVisible();
    await expect(page.getByTestId('btn-editor-undo')).toBeDisabled();
    await expect(page.getByTestId('btn-editor-redo')).toBeVisible();
    await expect(page.getByTestId('btn-editor-redo')).toBeDisabled();

    expect(failedResponses).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
