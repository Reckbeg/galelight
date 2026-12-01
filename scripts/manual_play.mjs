import { chromium } from '@playwright/test';

const errors = [];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));

await page.goto('http://127.0.0.1:8080/', { waitUntil: 'load' });
await page.waitForTimeout(2500);

// user sweeps the beam right, then left, before starting
await page.mouse.move(1150, 300);
await page.waitForTimeout(1200);
await page.screenshot({ path: 'artifacts/screens/manual-title-right.png' });
await page.mouse.move(180, 380, { steps: 20 });
await page.waitForTimeout(1200);

// press the start button like a player would
await page.getByRole('button', { name: 'Man the Light', exact: true }).click();
await page.waitForTimeout(9000);

// steer: sweep left, hold, then sweep right
await page.mouse.move(240, 420, { steps: 30 });
await page.waitForTimeout(2500);
await page.screenshot({ path: 'artifacts/screens/manual-play-left.png' });
await page.mouse.move(1040, 420, { steps: 40 });
await page.waitForTimeout(2500);
await page.screenshot({ path: 'artifacts/screens/manual-play-right.png' });

const hud = await page.locator('text=SHIPS SAVED').count();
console.log('HUD present:', hud > 0);
console.log('console/page errors:', errors.length ? errors.join(' | ') : 'none');
await browser.close();
