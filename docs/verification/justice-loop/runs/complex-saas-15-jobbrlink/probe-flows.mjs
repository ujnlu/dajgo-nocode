// Owner : chantier → planifier → feuille auto → ligne → saisie → prêt à signer → signer (prompt) → envoyer (destinataires) ; employé / sous-traitant / client : périmètre. Usage : node probe-flows.mjs <url>
import { loadChromium, executablePath } from '../../../../../no-code/dajgo-nocode/scripts/visual-judge.mjs';
const U = process.argv[2]; const t0 = Date.now(); const log = (m) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}`);
const chromium = await loadChromium(); const browser = await chromium.launch({ headless: true, executablePath: await executablePath() });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fr-CA' }); const page = await ctx.newPage(); page.setDefaultTimeout(20000);
page.on('response', async r => { if (r.url().includes('/api/') && r.status() >= 400) log(`HTTP ${r.status()} ${r.url().slice(-60)} ${(await r.text().catch(() => '')).slice(0, 140)}`); });
page.on('pageerror', e => log(`PAGEERROR ${String(e).slice(0, 120)}`));
const txt = async (sel) => (await page.locator(sel).first().innerText().catch(() => '')).replace(/\s+/g, ' ');
const rowText = async (needle) => (await page.locator('table tbody tr', { hasText: needle }).first().innerText().catch(() => 'none')).replace(/\s+/g, ' ').slice(0, 260);
const rows = async () => page.evaluate(() => document.querySelectorAll('table tbody tr').length);
const toasts = async () => page.evaluate(() => [...document.querySelectorAll('[data-sonner-toast],[role="status"],[role="alert"]')].map(e => e.innerText.replace(/\s+/g, ' ').slice(0, 120)).slice(0, 3));
async function login(id) { await ctx.clearCookies(); await page.goto(`${U}/login`, { waitUntil: 'domcontentloaded' }); await page.fill('input[name="identifier"], input[type="text"], input[type="email"]', id); await page.fill('input[type="password"]', 'EvalOnly!2026'); await page.click('button[type="submit"]'); await page.waitForTimeout(2500); log(`${id} landing ${page.url()} switcher=${await txt('[data-role-switcher]')} nav=${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('nav a, aside a')].map(a => a.textContent.trim())))}`); }
async function pick(fieldId, optionText) { await page.locator(`main #${fieldId}, [role="dialog"] #${fieldId}`).last().click(); await page.waitForTimeout(500); const search = page.locator('input[placeholder]:visible, [role="combobox"] input:visible, input[type="search"]:visible').last(); if (await search.count()) { await search.fill(String(optionText).slice(0, 12)).catch(() => {}); await page.waitForTimeout(800); } const opt = page.locator('[role="option"]:visible', { hasText: optionText }).first(); await opt.waitFor({ timeout: 8000 }).catch(() => {}); if (await opt.count()) await opt.click(); else log(`pick MISS ${fieldId} ${optionText}`); await page.waitForTimeout(300); }
async function createIn(route, fill) { await page.goto(`${U}${route}`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); await page.locator('main [data-business-action="create"]').first().click(); await page.waitForTimeout(800); const d = page.locator('[role="dialog"]').last(); log(`${route} create fields ${JSON.stringify(await d.evaluate(x => [...x.querySelectorAll('[id^=field-]')].map(e => e.id)))}`); await fill(d); await d.locator('button[type="submit"]').first().click(); await page.waitForTimeout(1800); log(`${route} create toasts ${JSON.stringify(await toasts())}`); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); }
async function transitionOn(needle, label, fill) { const row = page.locator('table tbody tr', { hasText: needle }).first(); const btn = row.locator('button', { hasText: label }).first(); log(`${label} btn ${await btn.count()} on ${needle}`); if (!(await btn.count())) return; await btn.click(); await page.waitForTimeout(900); const acc = page.locator('[data-confirm-accept]'); if (await acc.count()) { await acc.first().click(); await page.waitForTimeout(900); } if (fill) { await fill(); const cont = page.locator('[role="dialog"] button', { hasText: /Continuer|Continue|继续/ }).last(); if (await cont.count()) await cont.click(); await page.waitForTimeout(900); const acc2 = page.locator('[data-confirm-accept]'); if (await acc2.count()) await acc2.first().click(); } await page.waitForTimeout(1800); log(`${label} toasts ${JSON.stringify(await toasts())}`); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`after ${label}: ${await rowText(needle)}`); }
try {
  await login('eval.owner.admin@example.test');
  log(`language switcher ${await page.locator('[data-language-switcher], select[name="language"], button', { hasText: /English|Français|EN|FR/ }).count()}`);
  await createIn('/jobs', async d => { await d.locator('#field-name').fill('Chantier sonde'); await pick('field-client', 'Ville de Laval'); const sd = d.locator('#field-startDate'); if (await sd.count()) await sd.fill('2026-09-08'); const auto = d.locator('#field-autoTimesheets'); if (await auto.count()) await auto.check().catch(() => {}); });
  log(`new job ${await rowText('Chantier sonde')}`);
  await transitionOn('Chantier sonde', 'Planifier');
  await page.goto(`${U}/timesheets`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`auto timesheet ${await rowText('Chantier sonde')}`);
  const code = (await rowText('Chantier sonde')).match(/FT-\d{4}-[A-Z]?\d{3,4}/)?.[0]; log(`auto code ${code}`);
  if (code) {
    await createIn('/timesheet-workers', async d => { await d.locator('#field-workerName').fill('Samuel Roy'); await pick('field-timesheet', code); await pick('field-employee', 'Samuel Roy'); });
    await createIn('/day-entries', async d => { await pick('field-worker', 'Samuel Roy'); const dt = d.locator('#field-workDate'); if (await dt.count()) await dt.fill('2026-09-08'); await d.locator('#field-workedHours').fill('8'); const th = d.locator('#field-transportHours'); if (await th.count()) await th.fill('1'); });
    await page.goto(`${U}/timesheets`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`timesheet with hours ${await rowText(code)}`);
    await transitionOn(code, 'Prêt à signer');
    await transitionOn(code, 'Signer', async () => { const s = page.locator('#transition-input-signerName'); if (await s.count()) await s.fill('Julie Côté'); });
    await transitionOn(code, 'Envoyer');
    const row = page.locator('table tbody tr', { hasText: code }).first(); const view = row.locator('a, button', { hasText: /Voir|Consulter|查看/ }).first(); if (await view.count()) { await view.click(); await page.waitForTimeout(1200); log(`detail recipients ${(await page.locator('[role="dialog"]').last().innerText().catch(() => '')).replace(/\s+/g, ' ').match(/Destinataires[^]{0,260}/)?.[0] ?? 'n/a'}`); await page.keyboard.press('Escape'); }
  }
  await login('eval.employ.standard@example.test');
  await page.goto(`${U}/employees`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`employee /employees ${(await txt('main')).slice(0, 100)}`);
  await page.goto(`${U}/timesheet-workers`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`employee worker lines rows ${await rows()} names ${JSON.stringify(await page.evaluate(() => [...new Set([...document.querySelectorAll('table tbody tr')].map(r => r.querySelectorAll('td')[1]?.innerText.trim()))]))}`);
  await login('eval.role4@example.test');
  await page.goto(`${U}/employees`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`subcontractor employees rows ${await rows()} ${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('table tbody tr')].map(r => r.querySelectorAll('td')[1]?.innerText.trim())))}`);
  await page.goto(`${U}/subcontractors`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`subcontractor own rows ${await rows()}`);
  await login('eval.role5@example.test');
  await page.goto(`${U}/jobs`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`client jobs rows ${await rows()} clients ${JSON.stringify(await page.evaluate(() => [...new Set([...document.querySelectorAll('table tbody tr')].map(r => r.querySelectorAll('td')[2]?.innerText.trim()))]))}`);
  await page.goto(`${U}/timesheets`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`client timesheets rows ${await rows()} sign buttons ${await page.locator('table tbody tr button', { hasText: 'Signer' }).count()}`);
} catch (e) { log(`ERROR ${e.message.slice(0, 200)}`); }
await browser.close();
