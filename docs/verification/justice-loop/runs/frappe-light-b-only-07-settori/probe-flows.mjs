// 操作人员：列表只见 active=true → 新建 → 改名 → 软删除后消失；管理员能看到已软删除的行。用法：node probe-flows.mjs http://127.0.0.1:4356
import { loadChromium, executablePath } from '../../../../../no-code/dajgo-nocode/scripts/visual-judge.mjs';
const U = process.argv[2]; const t0 = Date.now(); const log = (m) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}`);
const chromium = await loadChromium(); const browser = await chromium.launch({ headless: true, executablePath: await executablePath() });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' }); const page = await ctx.newPage(); page.setDefaultTimeout(20000);
page.on('response', async r => { if (r.url().includes('/api/') && r.status() >= 400) log(`HTTP ${r.status()} ${r.url().slice(-60)} ${(await r.text().catch(() => '')).slice(0, 140)}`); });
page.on('pageerror', e => log(`PAGEERROR ${String(e).slice(0, 120)}`));
const txt = async (sel) => (await page.locator(sel).first().innerText().catch(() => '')).replace(/\s+/g, ' ');
const rows = async () => page.evaluate(() => [...document.querySelectorAll('table tbody tr')].map(r => r.innerText.replace(/\s+/g, ' ').slice(0, 80)));
const toasts = async () => page.evaluate(() => [...document.querySelectorAll('[data-sonner-toast],[role="status"],[role="alert"]')].map(e => e.innerText.replace(/\s+/g, ' ').slice(0, 120)).slice(0, 3));
async function login(id) { await ctx.clearCookies(); await page.goto(`${U}/login`, { waitUntil: 'domcontentloaded' }); await page.fill('input[name="identifier"], input[type="text"], input[type="email"]', id); await page.fill('input[type="password"]', 'EvalOnly!2026'); await page.click('button[type="submit"]'); await page.waitForTimeout(2500); log(`${id} landing ${page.url()} switcher=${await txt('[data-role-switcher]')} nav=${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('nav a, aside a')].map(a => a.textContent.trim())))}`); }
try {
  await login('eval.role1@example.test');
  await page.goto(`${U}/sectors`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`operator list ${JSON.stringify(await rows())}`);
  await page.goto(`${U}/sectors/new`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`new form fields ${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('main [id^=field-]')].map(e => e.id)))}`);
  await page.locator('main #field-name').fill('探针行业'); await page.locator('main button[type="submit"]').first().click(); await page.waitForTimeout(1800); log(`create toasts ${JSON.stringify(await toasts())} url ${page.url()}`);
  await page.goto(`${U}/sectors`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); const mine = page.locator('table tbody tr', { hasText: '探针行业' }).first(); log(`created row ${(await mine.innerText().catch(() => 'none')).replace(/\s+/g, ' ').slice(0, 160)} buttons ${JSON.stringify(await mine.locator('button').allInnerTexts().catch(() => []))}`);
  const edit = mine.locator('button', { hasText: '编辑' }).first(); if (await edit.count()) { await edit.click(); await page.waitForTimeout(800); const d = page.locator('[role="dialog"]').last(); await d.locator('#field-name').fill('探针行业（改名）'); await d.locator('button[type="submit"]').first().click(); await page.waitForTimeout(1500); log(`rename toasts ${JSON.stringify(await toasts())}`); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`renamed row ${(await page.locator('table tbody tr', { hasText: '改名' }).first().innerText().catch(() => 'none')).replace(/\s+/g, ' ').slice(0, 160)}`); }
  const row = page.locator('table tbody tr', { hasText: '改名' }).first(); const del = row.locator('button', { hasText: /软删除/ }).first(); log(`soft-delete btn ${await del.count()} hard-delete btn ${await row.locator('button', { hasText: /^删除$/ }).count()}`);
  if (await del.count()) { await del.click(); await page.waitForTimeout(900); const acc = page.locator('[data-confirm-accept]'); if (await acc.count()) await acc.first().click(); await page.waitForTimeout(1800); log(`soft-delete toasts ${JSON.stringify(await toasts())}`); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`operator list after ${JSON.stringify(await rows())}`); }
  await login('admin@example.test');
  await page.goto(`${U}/sectors`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`admin list ${JSON.stringify(await rows())}`);
  log(`admin deleted row ${(await page.locator('table tbody tr', { hasText: '改名' }).first().innerText().catch(() => 'none')).replace(/\s+/g, ' ').slice(0, 200)}`);
} catch (e) { log(`ERROR ${e.message.slice(0, 200)}`); }
await browser.close();
