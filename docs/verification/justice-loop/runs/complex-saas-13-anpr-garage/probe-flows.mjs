// 管理员：入场 → 出场计费 → 收款（补填支付方式）→ 打印迷你票 → 班次摘要；操作员只见自己的班次；IT 见 FTP 敏感项、管理员不见。用法：node probe-flows.mjs http://127.0.0.1:4362
import { loadChromium, executablePath } from '../../../../../no-code/dajgo-nocode/scripts/visual-judge.mjs';
const U = process.argv[2]; const t0 = Date.now(); const log = (m) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}`);
const chromium = await loadChromium(); const browser = await chromium.launch({ headless: true, executablePath: await executablePath() });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' }); const page = await ctx.newPage(); page.setDefaultTimeout(20000);
page.on('response', async r => { if (r.url().includes('/api/') && r.status() >= 400) log(`HTTP ${r.status()} ${r.url().slice(-60)} ${(await r.text().catch(() => '')).slice(0, 140)}`); });
page.on('pageerror', e => log(`PAGEERROR ${String(e).slice(0, 120)}`));
const txt = async (sel) => (await page.locator(sel).first().innerText().catch(() => '')).replace(/\s+/g, ' ');
const rowText = async (needle) => (await page.locator('table tbody tr', { hasText: needle }).first().innerText().catch(() => 'none')).replace(/\s+/g, ' ').slice(0, 260);
const rows = async () => page.evaluate(() => document.querySelectorAll('table tbody tr').length);
const toasts = async () => page.evaluate(() => [...document.querySelectorAll('[data-sonner-toast],[role="status"],[role="alert"]')].map(e => e.innerText.replace(/\s+/g, ' ').slice(0, 120)).slice(0, 3));
async function login(id) { await ctx.clearCookies(); await page.goto(`${U}/login`, { waitUntil: 'domcontentloaded' }); await page.fill('input[name="identifier"], input[type="text"], input[type="email"]', id); await page.fill('input[type="password"]', 'EvalOnly!2026'); await page.click('button[type="submit"]'); await page.waitForTimeout(2500); log(`${id} landing ${page.url()} switcher=${await txt('[data-role-switcher]')} nav=${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('nav a, aside a')].map(a => a.textContent.trim())))}`); }
async function pick(fieldId, optionText) { await page.locator(`main #${fieldId}, [role="dialog"] #${fieldId}`).last().click(); await page.waitForTimeout(500); await page.locator('[role="option"]:visible', { hasText: optionText }).first().click(); await page.waitForTimeout(300); }
async function transitionOn(needle, label, fill) { const row = page.locator('table tbody tr', { hasText: needle }).first(); const btn = row.locator('button', { hasText: label }).first(); log(`${label} btn ${await btn.count()} on ${needle}`); if (!(await btn.count())) return; await btn.click(); await page.waitForTimeout(900); const acc = page.locator('[data-confirm-accept]'); if (await acc.count()) { await acc.first().click(); await page.waitForTimeout(900); } if (fill) { await fill(); const cont = page.locator('[role="dialog"] button', { hasText: /继续|Continue/ }).last(); if (await cont.count()) await cont.click(); await page.waitForTimeout(900); const acc2 = page.locator('[data-confirm-accept]'); if (await acc2.count()) await acc2.first().click(); } await page.waitForTimeout(1800); log(`${label} toasts ${JSON.stringify(await toasts())}`); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`after ${label}: ${await rowText(needle)}`); }
try {
  await login('eval.role1@example.test');
  await page.goto(`${U}/passages`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`passages rows ${await rows()} head ${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('table thead th')].map(t => t.innerText.trim())))}`);
  await page.locator('main [data-business-action="create"]').first().click(); await page.waitForTimeout(800); const d = page.locator('[role="dialog"]').last(); log(`create fields ${JSON.stringify(await d.evaluate(x => [...x.querySelectorAll('[id^=field-]')].map(e => e.id)))}`);
  await pick('field-plate', 'JK123OP'); const en = d.locator('#field-entryAt'); if (await en.count()) await en.fill('2026-09-06T06:00'); await d.locator('button[type="submit"]').first().click(); await page.waitForTimeout(1800); log(`entry toasts ${JSON.stringify(await toasts())}`);
  await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`new passage ${await rowText('06:00')}`);
  const code = (await rowText('06:00')).match(/PSG-\d{8}-\d{3}/)?.[0] ?? 'PSG-20260906-013'; log(`probe code ${code}`);
  await transitionOn(code, '出场计费');
  await transitionOn(code, '收款', async () => { const sel = page.locator('#transition-input-paymentMethod'); if (await sel.count()) await sel.selectOption({ label: '现金' }); log(`payment prompt fields ${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('[id^=transition-input-]')].map(e => e.id)))}`); });
  const row = page.locator('table tbody tr', { hasText: code }).first(); const print = row.locator('button', { hasText: '打印迷你票' }).first(); log(`print btn ${await print.count()}`); if (await print.count()) { await print.click(); await page.waitForTimeout(900); const acc = page.locator('[data-confirm-accept]'); if (await acc.count()) await acc.first().click(); await page.waitForTimeout(1500); log(`print toasts ${JSON.stringify(await toasts())}`); await page.goto(`${U}/tickets`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`ticket ${await rowText(code)}`); }
  await page.goto(`${U}/shifts`, { waitUntil: 'domcontentloaded' }).then(() => page.waitForTimeout(1200)); log(`open shift ${await rowText('进行中')}`);
  await transitionOn('进行中', '结束班次');
  await page.goto(`${U}/config`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`admin config rows ${await rows()} ftp visible ${await page.locator('table tbody tr', { hasText: 'ftp' }).count()}`);
  await login('eval.role2@example.test');
  await page.goto(`${U}/shifts`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`operator shifts rows ${await rows()} operators ${JSON.stringify(await page.evaluate(() => [...new Set([...document.querySelectorAll('table tbody tr')].map(r => r.querySelectorAll('td')[2]?.innerText.trim()))]))}`);
  await page.goto(`${U}/passages`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`operator passages rows ${await rows()}`);
  await login('eval.it@example.test');
  await page.goto(`${U}/config`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`it config rows ${await rows()} ftp visible ${await page.locator('table tbody tr', { hasText: 'ftp' }).count()}`);
  await page.goto(`${U}/cleanups`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`it cleanups ${await rowText('待执行')}`);
  await transitionOn('待执行', '执行清理');
} catch (e) { log(`ERROR ${e.message.slice(0, 200)}`); }
await browser.close();
