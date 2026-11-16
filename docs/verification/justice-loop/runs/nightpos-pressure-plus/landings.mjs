import { chromium } from '/home/ubuntu/lhs/dajago/dajgo-app-template/assets/manus-web-dev/node_modules/playwright-core/index.mjs';
const base = process.argv[2] ?? 'http://127.0.0.1:4409';
const want = [
  ['eval.platform@nightpos.example.test', '/platform/merchants'],
  ['eval.merchant@nightpos.example.test', '/merchant/overview'],
  ['eval.region@nightpos.example.test', '/region/overview'],
  ['eval.storeadmin@nightpos.example.test', '/store/dashboard'],
  ['eval.staff@nightpos.example.test', '/pos/floor'],
];
const browser = await chromium.launch({ executablePath: '/home/ubuntu/.cache/ms-playwright/chromium-1187/chrome-linux/chrome', args: ['--no-sandbox'] });
const out = [];
for (const [identifier, expected] of want) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 90)));
  await page.goto(`${base}/login`, { waitUntil: 'networkidle', timeout: 60000 });
  await page.locator('input[name=identifier]').fill(identifier);
  await page.locator('input[name=passcode]').fill('EvalOnly!2026');
  await page.locator('button[type=submit]').first().click();
  await page.waitForTimeout(3800);
  const landed = new URL(page.url()).pathname;
  out.push({
    identifier: identifier.split('@')[0], expected, landed, ok: landed === expected,
    nav: await page.locator('nav a, aside a').evaluateAll(a => a.length),
    rows: await page.locator('[data-record-id]').count(),
    errors,
  });
  await context.close();
}
await browser.close();
console.log(JSON.stringify(out, null, 1));
