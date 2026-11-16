// 代理管理员：收款命令 → 确认成功 → 自动「مدفوع」+ 佣金拆分 → 审计；看板在三种宽度下的记录/空态。用法：node probe-payment.mjs http://127.0.0.1:4350
import { loadChromium, executablePath } from '../../../../../no-code/dajgo-nocode/scripts/visual-judge.mjs';
const U = process.argv[2]; const t0 = Date.now(); const log = (m) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}`);
const chromium = await loadChromium(); const browser = await chromium.launch({ headless: true, executablePath: await executablePath() });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar-SA' }); const page = await ctx.newPage(); page.setDefaultTimeout(20000);
page.on('response', async r => { if (r.url().includes('/api/') && r.status() >= 400) log(`HTTP ${r.status()} ${r.url().slice(-60)} ${(await r.text().catch(() => '')).slice(0, 120)}`); });
const rows = async () => page.evaluate(() => document.querySelectorAll('table tbody tr').length);
try {
  await page.goto(`${U}/login`, { waitUntil: 'domcontentloaded' }); await page.fill('input[name="identifier"], input[type="text"], input[type="email"]', 'eval.role3@example.test'); await page.fill('input[type="password"]', 'EvalOnly!2026'); await page.click('button[type="submit"]'); await page.waitForTimeout(2500);
  await page.goto(`${U}/bookings`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500);
  log(`bookings(agency) ${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('table tbody tr')].map(r => r.innerText.replace(/\s+/g, ' ').slice(0, 150))))}`);
  const pending = page.locator('table tbody tr', { hasText: 'بانتظار الدفع' }).first(); log(`pending count ${await page.locator('table tbody tr', { hasText: 'بانتظار الدفع' }).count()}`);
  const pay = pending.locator('button', { hasText: 'Stripe' }).first(); log(`stripe btn ${await pay.count()}`);
  if (await pay.count()) { await pay.click(); await page.waitForTimeout(2000); log(`toasts ${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('[data-sonner-toast],[role="status"]')].map(e => e.innerText.replace(/\s+/g, ' ').slice(0, 80)).slice(0, 3)))}`); }
  await page.goto(`${U}/payments`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500);
  log(`payments(agency) ${await rows()} pending: ${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('table tbody tr')].map(r => r.innerText.replace(/\s+/g, ' ').slice(0, 140)).filter(r => r.includes('معلقة')).slice(0, 2)))}`);
  const prow = page.locator('table tbody tr', { hasText: 'معلقة' }).last(); const ok = prow.locator('button', { hasText: 'تأكيد نجاح الدفع' }).first(); log(`succeed btn ${await ok.count()}`);
  if (await ok.count()) { await ok.click(); await page.waitForTimeout(900); const acc = page.locator('[data-confirm-accept]'); if (await acc.count()) await acc.first().click(); await page.waitForTimeout(2000); log(`after succeed: ${(await prow.innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 120)}`); }
  await page.goto(`${U}/bookings`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`bookings after ${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('table tbody tr')].map(r => r.innerText.replace(/\s+/g, ' ').slice(0, 110))))}`);
  await page.goto(`${U}/commissions`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`commissions(agency) ${await rows()} ${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('table tbody tr')].map(r => r.innerText.replace(/\s+/g, ' ').slice(0, 100)).slice(0, 4)))}`);
  await page.goto(`${U}/audit`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`audit(agency) ${await rows()} newest ${(await page.locator('table tbody tr').first().innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 120)}`);
  for (const w of [1440, 768, 390]) {
    await page.setViewportSize({ width: w, height: 900 }); await page.goto(`${U}/booking-board`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(3000);
    log(`board@${w} ${JSON.stringify(await page.evaluate(() => { const vis = e => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; }; const ids = [...document.querySelectorAll('main [data-record-id]')]; return { ids: ids.length, visible: ids.filter(vis).length, empty: document.querySelectorAll('[data-empty-state]').length, text: document.querySelector('main')?.innerText.replace(/\s+/g, ' ').slice(0, 100), scrollW: document.documentElement.scrollWidth }; }))}`);
  }
} catch (e) { log(`ERROR ${e.message.slice(0, 200)}`); }
await browser.close();
