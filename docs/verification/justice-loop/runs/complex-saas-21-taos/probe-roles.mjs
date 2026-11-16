// 六个评测角色的落地、RTL、租户隔离与客户行级范围。用法：node probe-roles.mjs http://127.0.0.1:4350
import { loadChromium, executablePath } from '../../../../../no-code/dajgo-nocode/scripts/visual-judge.mjs';
const U = process.argv[2]; const t0 = Date.now(); const log = (m) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}`);
const chromium = await loadChromium(); const browser = await chromium.launch({ headless: true, executablePath: await executablePath() });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar-SA' }); const page = await ctx.newPage(); page.setDefaultTimeout(20000);
page.on('response', async r => { if (r.url().includes('/api/') && r.status() >= 400) log(`HTTP ${r.status()} ${r.url().slice(-60)} ${(await r.text().catch(() => '')).slice(0, 120)}`); });
const txt = async (sel) => (await page.locator(sel).first().innerText().catch(() => '')).replace(/\s+/g, ' ');
const rows = async () => page.evaluate(() => document.querySelectorAll('table tbody tr').length);
async function login(n) { await ctx.clearCookies(); await page.goto(`${U}/login`, { waitUntil: 'domcontentloaded' }); await page.fill('input[name="identifier"], input[type="text"], input[type="email"]', `eval.role${n}@example.test`); await page.fill('input[type="password"]', 'EvalOnly!2026'); await page.click('button[type="submit"]'); await page.waitForTimeout(2500); log(`role${n} landing ${page.url()} switcher=${await txt('[data-role-switcher]')} dir=${await page.evaluate(() => document.documentElement.dir)}`); }
try {
  await login(1);
  log(`nav ${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('nav a, aside a')].map(a => a.textContent.trim()).slice(0, 18)))}`);
  log(`lang switch ${await page.locator('[data-language-switcher], button:has-text("English"), button:has-text("EN")').count()}`);
  log(`dashboard: ${(await txt('main')).slice(0, 300)}`);
  await page.goto(`${U}/bookings`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`bookings rows(superadmin) ${await rows()}`);
  await login(2); await page.goto(`${U}/subscriptions`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`subscriptions rows(centraladmin) ${await rows()}`);
  await login(3); await page.goto(`${U}/bookings`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`bookings rows(agencyadmin) ${await rows()} tenants ${JSON.stringify(await page.evaluate(() => [...new Set([...document.querySelectorAll('table tbody tr')].map(r => r.querySelectorAll('td')[2]?.innerText.trim()))]))}`);
  await page.goto(`${U}/customers`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`customers rows(agencyadmin) ${await rows()}`);
  await page.goto(`${U}/commissions`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`commissions rows(agencyadmin) ${await rows()}`);
  await page.goto(`${U}/audit`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`audit rows(agencyadmin) ${await rows()}`);
  await login(4); await page.goto(`${U}/bookings`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`bookings rows(subagent) ${await rows()}`);
  await page.goto(`${U}/subscriptions`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`subscriptions(subagent): ${(await txt('main')).slice(0, 80)}`);
  await login(5); await page.goto(`${U}/tasks`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`tasks cards(staff) ${await page.evaluate(() => document.querySelectorAll('main [data-record-id]').length)}`);
  await login(6); await page.goto(`${U}/bookings`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`bookings rows(customer) ${await rows()} first ${(await page.locator('table tbody tr').first().innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 160)}`);
  await page.goto(`${U}/tenants`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`tenants(customer): ${(await txt('main')).slice(0, 80)}`);
  await page.goto(`${U}/hotels`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`hotels imgs ${await page.evaluate(() => document.querySelectorAll('main img[src]').length)}`);
  await page.goto(`${U}/revenue`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(2000); log(`revenue svg ${await page.evaluate(() => document.querySelectorAll('main svg').length)} ${(await txt('main')).slice(0, 120)}`);
} catch (e) { log(`ERROR ${e.message.slice(0, 200)}`); }
await browser.close();
