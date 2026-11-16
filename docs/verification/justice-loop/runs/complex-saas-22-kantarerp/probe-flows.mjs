// 管理员：创建运单（自动取价）→ 发出 → 发票；客户门户只见本人；Rödovans 用户只见本公司。用法：node probe-flows.mjs http://127.0.0.1:4353
import { loadChromium, executablePath } from '../../../../../no-code/dajgo-nocode/scripts/visual-judge.mjs';
const U = process.argv[2]; const t0 = Date.now(); const log = (m) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}`);
const chromium = await loadChromium(); const browser = await chromium.launch({ headless: true, executablePath: await executablePath() });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' }); const page = await ctx.newPage(); page.setDefaultTimeout(20000);
page.on('response', async r => { if (r.url().includes('/api/') && r.status() >= 400) log(`HTTP ${r.status()} ${r.url().slice(-50)} ${(await r.text().catch(() => '')).slice(0, 140)}`); });
page.on('pageerror', e => log(`PAGEERROR ${String(e).slice(0, 120)}`));
const txt = async (sel) => (await page.locator(sel).first().innerText().catch(() => '')).replace(/\s+/g, ' ');
const rows = async () => page.evaluate(() => document.querySelectorAll('table tbody tr').length);
const toasts = async () => page.evaluate(() => [...document.querySelectorAll('[data-sonner-toast],[role="status"],[role="alert"]')].map(e => e.innerText.replace(/\s+/g, ' ').slice(0, 100)).slice(0, 3));
const nav = async () => page.evaluate(() => [...document.querySelectorAll('nav a, aside a')].map(a => a.textContent.trim()));
async function login(id) { await ctx.clearCookies(); await page.goto(`${U}/login`, { waitUntil: 'domcontentloaded' }); await page.fill('input[name="identifier"], input[type="text"], input[type="email"]', id); await page.fill('input[type="password"]', 'EvalOnly!2026'); await page.click('button[type="submit"]'); await page.waitForTimeout(2500); log(`${id} landing ${page.url()} switcher=${await txt('[data-role-switcher]')} nav=${JSON.stringify(await nav())}`); }
async function pick(fieldId, optionText) { await page.locator(`main #${fieldId}, [role="dialog"] #${fieldId}`).last().click(); await page.waitForTimeout(500); await page.locator('[role="option"]:visible', { hasText: optionText }).first().click(); await page.waitForTimeout(300); }
try {
  await login('eval.role1@example.test');
  await page.goto(`${U}/waybills`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`waybills rows ${await rows()} head ${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('table thead th')].map(t => t.innerText.trim())))}`);
  await page.locator('main [data-business-action="create"]').first().click(); await page.waitForTimeout(800); const d = page.locator('[role="dialog"]').last();
  log(`create fields ${JSON.stringify(await d.evaluate(x => [...x.querySelectorAll('[id^=field-]')].map(e => e.id)))}`);
  await pick('field-account', 'Marmara'); await pick('field-material', '碎石 5-15mm'); if (await page.locator('[role="dialog"] #field-carrier').count()) await pick('field-carrier', 'Yıldız');
  await d.locator('#field-quantity').fill('25'); await d.locator('#field-shipDate').fill('2026-09-06'); await d.locator('#field-destination').fill('探针工地');
  await d.locator('button[type="submit"]').first().click(); await page.waitForTimeout(1800); log(`create toasts ${JSON.stringify(await toasts())} dialogs=${await page.locator('[role="dialog"]').count()}`);
  await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); const row = page.locator('table tbody tr', { hasText: 'TRY 9,950.00' }).first(); log(`new waybill row ${(await row.innerText().catch(() => 'none')).replace(/\s+/g, ' ').slice(0, 220)}`);
  const go = row.locator('button', { hasText: '发出' }).first(); log(`发出 btn ${await go.count()}`);
  if (await go.count()) { await go.click(); await page.waitForTimeout(900); log(`发出 dialog fields ${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('[role="dialog"] [id^=field-]')].map(e => e.id)))}`); if (await page.locator('[role="dialog"] #field-carrier').count()) { await pick('field-carrier', 'Yıldız'); const sub = page.locator('[role="dialog"] button[type="submit"]').last(); if (await sub.count()) await sub.click(); } const acc = page.locator('[data-confirm-accept]'); if (await acc.count()) await acc.first().click(); await page.waitForTimeout(1500); log(`发出 toasts ${JSON.stringify(await toasts())}`); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`after 发出 ${(await page.locator('table tbody tr', { hasText: 'TRY 9,950.00' }).first().innerText().catch(() => 'none')).replace(/\s+/g, ' ').slice(0, 200)}`); }
  await page.goto(`${U}/invoices`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`invoices rows ${await rows()} first ${(await page.locator('table tbody tr').first().innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200)}`);
  await page.goto(`${U}/accounts`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`accounts rows ${await rows()} marmara ${(await page.locator('table tbody tr', { hasText: 'Marmara' }).first().innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 220)}`);
  await page.goto(`${U}/employees`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`employees rows ${await rows()} first ${(await page.locator('table tbody tr').first().innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 160)}`);
  await page.goto(`${U}/sync-runs`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`sync rows ${await rows()} buttons ${JSON.stringify((await page.locator('main button').allInnerTexts()).filter(Boolean).slice(0, 12))}`);
  // 客户门户
  await login('eval.role2@example.test');
  log(`customer dashboard ${(await txt('main')).slice(0, 220)}`);
  await page.goto(`${U}/waybills`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`customer waybills rows ${await rows()} accounts ${JSON.stringify(await page.evaluate(() => [...new Set([...document.querySelectorAll('table tbody tr')].map(r => r.querySelectorAll('td')[2]?.innerText.trim()))]))}`);
  await page.goto(`${U}/invoices`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`customer invoices rows ${await rows()}`);
  await page.goto(`${U}/portal`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`portal ${(await txt('main')).slice(0, 260)}`);
  await page.goto(`${U}/accounts`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`customer accounts rows ${await rows()}`);
  await page.goto(`${U}/employees`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`customer employees page ${(await txt('main')).slice(0, 120)}`);
  // Rödovans
  await login('eval.r.dovans@example.test');
  await page.goto(`${U}/royalties`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`rodovans royalties rows ${await rows()} firms ${JSON.stringify(await page.evaluate(() => [...new Set([...document.querySelectorAll('table tbody tr')].map(r => r.querySelectorAll('td')[2]?.innerText.trim()))]))}`);
  await page.goto(`${U}/my-firm`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`my-firm ${(await txt('main')).slice(0, 200)}`);
  await page.goto(`${U}/rodovans-firms`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`rodovans firms page rows ${await rows()} ${(await txt('main')).slice(0, 100)}`);
} catch (e) { log(`ERROR ${e.message.slice(0, 200)}`); }
await browser.close();
