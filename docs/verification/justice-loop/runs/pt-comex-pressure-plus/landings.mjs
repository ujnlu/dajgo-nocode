import { chromium } from '/home/ubuntu/lhs/dajago/dajgo-app-template/assets/manus-web-dev/node_modules/playwright-core/index.mjs';
const base = process.argv[2] ?? 'http://127.0.0.1:4410';
const want = [
  ['eval.admin@ptcomex.example.test', '/admin'],
  ['eval.owner@ptcomex.example.test', '/workbench/approvals'],
  ['eval.sales@ptcomex.example.test', '/business'],
  ['eval.service@ptcomex.example.test', '/communications'],
  ['eval.product@ptcomex.example.test', '/products'],
  ['eval.quote@ptcomex.example.test', '/quotes'],
  ['eval.logistics@ptcomex.example.test', '/logistics'],
  ['eval.finance@ptcomex.example.test', '/finance'],
];
const browser = await chromium.launch({ executablePath: '/home/ubuntu/.cache/ms-playwright/chromium-1187/chrome-linux/chrome', args: ['--no-sandbox'] });
const out = [];
for (const [identifier, expected] of want) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 80)));
  await page.goto(`${base}/login`, { waitUntil: 'networkidle', timeout: 60000 });
  await page.locator('input[name=identifier]').fill(identifier);
  await page.locator('input[name=passcode]').fill('EvalOnly!2026');
  await page.locator('button[type=submit]').first().click();
  await page.waitForTimeout(3600);
  const landed = new URL(page.url()).pathname;
  out.push({ id: identifier.split('@')[0], expected, landed, ok: landed === expected,
    nav: await page.locator('nav a, aside a').evaluateAll(a => a.length),
    rows: await page.locator('[data-record-id]').count(), errors });
  await context.close();
}
await browser.close();
console.log(out.map(r => `${r.ok ? 'OK ' : 'MISS'} ${r.id.padEnd(16)} ${r.landed} (want ${r.expected}) nav=${r.nav} rows=${r.rows} err=${r.errors.length}`).join('\n'));
