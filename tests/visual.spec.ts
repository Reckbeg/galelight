import { test, expect } from '@playwright/test';
import { PNG } from 'pngjs';

function nonBlankRatio(png: PNG): number {
  let bright = 0;
  for (let i = 0; i < png.data.length; i += 4) {
    const r = png.data[i];
    const g = png.data[i + 1];
    const b = png.data[i + 2];
    if (r + g + b > 30) bright += 1;
  }
  return bright / (png.data.length / 4);
}

test('storm scene renders and gameplay state loads', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame as number | undefined ?? 0) > 5);
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setReducedMotion(true));
  await page.waitForTimeout(250);

  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setPausedForScreenshot(true));
  const titleShot = await page.screenshot({ timeout: 45_000 });
  const titlePng = PNG.sync.read(titleShot);
  expect(nonBlankRatio(titlePng)).toBeGreaterThan(0.08);
  await page.screenshot({ path: 'artifacts/screens/title.png', timeout: 45_000 });
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setPausedForScreenshot(false));

  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setState('active-play'));
  await page.waitForTimeout(9000);
  await page.mouse.move(220, 420);
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setReducedMotion(false));
  await page.waitForTimeout(120);
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setReducedMotion(true));

  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setPausedForScreenshot(true));
  const playShot = await page.screenshot({ timeout: 45_000 });
  const playPng = PNG.sync.read(playShot);
  expect(nonBlankRatio(playPng)).toBeGreaterThan(0.08);
  await page.screenshot({ path: 'artifacts/screens/active-play.png', timeout: 45_000 });

  const diag = (await page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__)) as {
    state: string;
    renderer: { calls: number; triangles: number };
  };
  expect(diag.state).toBe('playing');
  expect(diag.renderer.calls).toBeGreaterThan(0);
  expect(diag.renderer.triangles).toBeGreaterThan(1000);
});
