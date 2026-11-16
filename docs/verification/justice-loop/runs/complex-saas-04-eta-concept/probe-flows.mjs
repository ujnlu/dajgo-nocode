// Satış: teklif + kalem → toplamlar → onay → sözleşme + cari borç; Finans: makbuz → alacak, bakiye; Sahip: geri al. Kullanım: node probe-flows.mjs http://127.0.0.1:4361
import { loadChromium, executablePath } from '../../../../../no-code/dajgo-nocode/scripts/visual-judge.mjs';
const U = process.argv[2]; const t0 = Date.now(); const log = (m) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}`);
const chromium = await loadChromium(); const browser = await chromium.launch({ headless: true, executablePath: await executablePath() });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'tr-TR', acceptDownloads: true }); const page = await ctx.newPage(); page.setDefaultTimeout(20000);
page.on('response', async r => { if (r.url().includes('/api/') && r.status() >= 400) log(`HTTP ${r.status()} ${r.url().slice(-60)} ${(await r.text().catch(() => '')).slice(0, 140)}`); });
page.on('pageerror', e => log(`PAGEERROR ${String(e).slice(0, 120)}`));
const txt = async (sel) => (await page.locator(sel).first().innerText().catch(() => '')).replace(/\s+/g, ' ');
const rowText = async (needle) => (await page.locator('table tbody tr', { hasText: needle }).first().innerText().catch(() => 'none')).replace(/\s+/g, ' ').slice(0, 260);
const toasts = async () => page.evaluate(() => [...document.querySelectorAll('[data-sonner-toast],[role="status"],[role="alert"]')].map(e => e.innerText.replace(/\s+/g, ' ').slice(0, 120)).slice(0, 3));
async function login(id) { await ctx.clearCookies(); await page.goto(`${U}/login`, { waitUntil: 'domcontentloaded' }); await page.fill('input[name="identifier"], input[type="text"], input[type="email"]', id); await page.fill('input[type="password"]', 'EvalOnly!2026'); await page.click('button[type="submit"]'); await page.waitForTimeout(2500); log(`${id} landing ${page.url()} switcher=${await txt('[data-role-switcher]')} nav=${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('nav a, aside a')].map(a => a.textContent.trim())))}`); }
async function pick(fieldId, optionText) { await page.locator(`main #${fieldId}, [role="dialog"] #${fieldId}`).last().click(); await page.waitForTimeout(500); await page.locator('[role="option"]:visible', { hasText: optionText }).first().click(); await page.waitForTimeout(300); }
async function createIn(route, fill) { await page.goto(`${U}${route}`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); await page.locator('main [data-business-action="create"]').first().click(); await page.waitForTimeout(800); const d = page.locator('[role="dialog"]').last(); log(`${route} create fields ${JSON.stringify(await d.evaluate(x => [...x.querySelectorAll('[id^=field-]')].map(e => e.id)))}`); await fill(d); await d.locator('button[type="submit"]').first().click(); await page.waitForTimeout(1800); log(`${route} create toasts ${JSON.stringify(await toasts())}`); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); }
async function transitionOn(needle, label) { const row = page.locator('table tbody tr', { hasText: needle }).first(); const btn = row.locator('button', { hasText: label }).first(); log(`${label} btn ${await btn.count()} on ${needle}`); if (!(await btn.count())) return; await btn.click(); await page.waitForTimeout(900); const acc = page.locator('[data-confirm-accept]'); if (await acc.count()) { await acc.first().click(); await page.waitForTimeout(900); } const reason = page.locator('#transition-input-withdrawReason'); if (await reason.count()) { await reason.fill('Müşteri projeyi erteledi'); await page.locator('[role="dialog"] button', { hasText: /Devam|继续|Continue/ }).last().click(); await page.waitForTimeout(900); const acc2 = page.locator('[data-confirm-accept]'); if (await acc2.count()) await acc2.first().click(); } await page.waitForTimeout(1800); log(`${label} toasts ${JSON.stringify(await toasts())}`); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`after ${label}: ${await rowText(needle)}`); }
try {
  await login('eval.role2@example.test');
  await page.goto(`${U}/quotes`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`quotes first ${await rowText('ETA-202609-0001')}`);
  await createIn('/quotes', async d => { await pick('field-customer', 'Gizem'); await d.locator('#field-title').fill('Sonda teklifi'); await pick('field-kind', 'Aktif'); const dt = d.locator('#field-quoteDate'); if (await dt.count()) await dt.fill('2026-09-06'); const g = d.locator('#field-generalDiscountRate'); if (await g.count()) await g.fill('10'); });
  log(`new quote ${await rowText('Sonda teklifi')}`);
  await createIn('/quote-items', async d => { await pick('field-quote', 'Sonda'); await pick('field-product', 'LED panel'); await d.locator('#field-quantity').fill('10'); const ld = d.locator('#field-lineDiscountRate'); if (await ld.count()) await ld.fill('20'); });
  log(`new item ${await rowText('Sonda')}`);
  await page.goto(`${U}/quotes`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`quote after item ${await rowText('Sonda teklifi')}`);
  await transitionOn('Sonda teklifi', 'Onayla');
  await page.goto(`${U}/contracts`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`contract for probe ${await rowText('Gizem')}`);
  const pdf = page.locator('table tbody tr', { hasText: 'Gizem' }).first().locator('button, a', { hasText: /PDF/ }).first(); log(`contract pdf btn ${await pdf.count()}`);
  await page.goto(`${U}/ledger`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`ledger borc ${await rowText('Sonda')} / ${await rowText('ETA-')}`);
  await login('eval.role3@example.test');
  await createIn('/receipts', async d => { await pick('field-quote', 'Sonda'); await pick('field-customer', 'Gizem'); await d.locator('#field-amount').fill('2000'); const dt = d.locator('#field-paidOn'); if (await dt.count()) await dt.fill('2026-09-06'); await pick('field-method', 'Nakit'); });
  log(`receipt ${await rowText('2.000')}`);
  await page.goto(`${U}/ledger`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`ledger alacak ${await rowText('MKB')}`);
  await page.goto(`${U}/customers`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`customer balance ${await rowText('Gizem')}`);
  await page.goto(`${U}/payments`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`finance payments rows ${await page.locator('table tbody tr').count()}`);
  await login('eval.role1@example.test');
  await page.goto(`${U}/quotes`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); await transitionOn('Sonda teklifi', 'Siparişe'); await transitionOn('Sonda teklifi', 'Geri al');
  await page.goto(`${U}/ledger`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`ledger reversal ${await rowText('geri alındı')}`);
  await page.goto(`${U}/sales-report`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`report ${(await txt('main')).slice(0, 200)}`);
} catch (e) { log(`ERROR ${e.message.slice(0, 200)}`); }
await browser.close();
