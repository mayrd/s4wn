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
    await expect(page.getByTestId('build-panel')).toBeVisible();
    await expect(page.getByTestId('minimap')).toBeVisible();
    await expect(page.locator('#renderCanvas')).toBeVisible();

    // 3. Recruit a Roman Swordsman
    await page.getByTestId('tab-recruit').click();
    await page.getByTestId('recruit-swordsman').click();
    await expect(page.getByTestId('status-toast')).toContainText('Recruited Swordsman');

    // 4. Select a Woodcutter in Build Panel
    await page.getByTestId('tab-basic').click();
    const woodcutterBtn = page.getByTestId('build-Woodcutter');
    await woodcutterBtn.click();
    await expect(woodcutterBtn).toHaveClass(/selected/);

    // Cancel placement with Escape
    await page.keyboard.press('Escape');
    await expect(woodcutterBtn).not.toHaveClass(/selected/);

    // 5. Open F3 Debug Overlay and toggle Fog of War
    await page.keyboard.press('F3');
    await expect(page.getByTestId('debug-overlay')).toBeVisible();

    // 6. Strict zero-error & zero-404 assertions
    expect(failedResponses, `HTTP 4xx/5xx responses:\n${failedResponses.join('\n')}`).toEqual([]);
    expect(pageErrors, `Uncaught page errors:\n${pageErrors.join('\n')}`).toEqual([]);
    expect(consoleErrors, `Console errors:\n${consoleErrors.join('\n')}`).toEqual([]);
  });
});
