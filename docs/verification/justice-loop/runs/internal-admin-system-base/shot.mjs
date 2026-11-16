import { chromium } from '/home/ubuntu/lhs/dajago/dajgo-app-template/assets/manus-web-dev/node_modules/playwright-core/index.mjs';
const base = process.argv[2] ?? 'http://127.0.0.1:4402';
const browser = await chromium.launch({ executablePath: '/home/ubuntu/.cache/ms-playwright/chromium-1187/chrome-linux/chrome', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(String(e).slice(0, 150)));
await page.goto(`${base}/login`, { waitUntil: 'networkidle', timeout: 60000 });
await page.waitForTimeout(1200);
await page.locator('input[name=identifier]').fill('eval.admin@verdent.local').catch(() => {});
await page.locator('input[name=passcode]').fill('EvalOnly!2026').catch(() => {});
await page.locator('button[type=submit]').first().click().catch(() => {});
await page.waitForTimeout(3000);
const out = { landedAfterLogin: page.url(), errors };
for (const [name, path] of [['dashboard', '/dashboard'], ['expenses', '/expenses'], ['inventory', '/inventory'], ['budget', '/budget-variance'], ['contracts', '/contracts'], ['versions', '/contract-versions']]) {
  await page.goto(`${base}${path}`, { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(1800);
  await page.screenshot({ path: `/tmp/admin-${name}.png`, fullPage: name === 'dashboard' });
  out[name] = {
    rows: await page.locator('[data-record-id]').count(),
    tiles: await page.locator('[data-metric-tile], [data-summary-tile]').count(),
    charts: await page.locator('svg.recharts-surface').count(),
    boundary: await page.locator('[data-error-boundary]').count(),
    overflow: await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
    heading: await page.locator('h1, h2').first().innerText().catch(() => null),
  };
}
out.errors = errors;
await browser.close();
console.log(JSON.stringify(out, null, 1));
