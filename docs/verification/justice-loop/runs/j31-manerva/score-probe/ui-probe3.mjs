import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/home/ubuntu/lhs/dajago/wt-justice-r14/no-code/dajgo-nocode/package.json');
const { chromium } = require('playwright-core');
const BASE = 'http://127.0.0.1:4323';
const out = { steps: [], console: {}, errors: {} };
const log = (name, detail) => { out.steps.push({ name, ...detail }); console.log(`- ${name}: ${JSON.stringify(detail).slice(0, 520)}`); };
const browser = await chromium.launch({ executablePath: '/home/ubuntu/.cache/ms-playwright/chromium-1187/chrome-linux/chrome', headless: true });
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
fs.writeFileSync('/tmp/j31/probe/photo.png', PNG);
async function ctx(viewport) { const c = await browser.newContext({ viewport, deviceScaleFactor: 1, ...(viewport.width < 500 ? { isMobile: true, hasTouch: true } : {}) }); const page = await c.newPage(); page.setDefaultTimeout(8000);
  page.on('console', msg => { if (msg.type() === 'error') (out.console[page.url()] ??= []).push(msg.text().slice(0, 200)); }); page.on('pageerror', err => { (out.errors[page.url()] ??= []).push(String(err).slice(0, 200)); }); page.on('dialog', async d => { log('NATIVE DIALOG', { type: d.type(), message: d.message() }); await d.dismiss(); }); return { c, page }; }
async function signIn(page, n) { await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' }); await page.fill('#eval-identifier', `eval.role${n}@example.test`); await page.fill('input[name="passcode"]', 'EvalOnly!2026'); await Promise.all([page.waitForURL(u => !/login|sign-in/.test(u.toString()), { timeout: 15000 }).catch(() => {}), page.click('button[type="submit"]')]); await page.waitForLoadState('networkidle'); return new URL(page.url()).pathname; }
const overflow = page => page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth, overflow: document.documentElement.scrollWidth > window.innerWidth + 1 }));
const hasDenied = page => page.evaluate(() => ({ routeDenied: !!document.querySelector('[data-route-denied]'), readDenied: !!document.querySelector('[data-read-denied]'), errorBoundary: !!document.querySelector('[data-error-boundary]'), h1: document.querySelector('h1')?.textContent?.trim().slice(0, 60) }));
const shot = (page, name) => page.screenshot({ path: `/tmp/j31/probe/shots/${name}.png`, fullPage: false }).catch(() => {});
const diag = page => page.evaluate(() => ({ h1: document.querySelector('h1')?.textContent?.trim(), selects: [...document.querySelectorAll('main select, select')].map(s => s.getAttribute('aria-label') || s.name), denied: !!document.querySelector('[data-route-denied], [data-read-denied]'), text: document.body.innerText.slice(0, 300) }));

const sections = {
  async reach() {
    const PAGES = ['/wbs','/library-sync','/progress-board','/card-feed','/marketplace','/boq','/quotations','/deliveries'];
    const table = {};
    for (const n of [1,2,3,4,5,6]) { const { c, page } = await ctx({ width: 1280, height: 800 }); await signIn(page, n); const row = {};
      for (const r of PAGES) { await page.goto(`${BASE}${r}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(150); const d = await hasDenied(page); const inNav = await page.evaluate(r => !![...document.querySelectorAll('nav a, aside a')].find(a => a.getAttribute('href') === r), r); row[r] = `${d.routeDenied || d.readDenied ? 'DENIED' : 'ok'}${inNav ? '/nav' : '/nonav'}`; }
      table[`role${n}`] = row; await c.close(); }
    log('REACH roles × pages', table);
  },
  async adminPages() {
    const { c, page } = await ctx({ width: 1280, height: 800 }); await signIn(page, 5);
    await page.goto(`${BASE}/wbs`, { waitUntil: 'networkidle' }); await page.waitForTimeout(400);
    const wbs0 = await page.evaluate(() => ({ rows: document.querySelectorAll('[data-scope-row]').length, depths: [...document.querySelectorAll('[data-scope-row]')].map(r => r.getAttribute('data-depth')).join(''), rolled: [...document.querySelectorAll('[data-rolled-up]')].slice(0, 3).map(e => e.textContent), own: [...document.querySelectorAll('[data-scope-row] td:nth-child(3)')].slice(0, 3).map(e => e.textContent), expanders: document.querySelectorAll('[aria-expanded]').length }));
    const parentSel = page.locator('select[aria-label="Parent scope"]'); const opts = await parentSel.locator('option').allTextContents(); const target = opts.find(t => t.includes('SN-0002')) ?? opts[1];
    await parentSel.selectOption({ label: target }); await page.fill('input[aria-label="Scope name"]', 'J31Q child scope'); await page.click('[data-add-scope]'); await page.waitForTimeout(1000);
    const wbs1 = await page.evaluate(() => ({ rows: document.querySelectorAll('[data-scope-row]').length, notice: document.querySelector('[role="status"]')?.textContent, newRow: [...document.querySelectorAll('[data-scope-row]')].find(r => r.textContent.includes('J31Q'))?.textContent.replace(/\s+/g, ' ').slice(0, 100), newDepth: [...document.querySelectorAll('[data-scope-row]')].find(r => r.textContent.includes('J31Q'))?.getAttribute('data-depth') }));
    await page.reload({ waitUntil: 'networkidle' }); await page.waitForTimeout(300);
    const persisted = await page.evaluate(() => !!([...document.querySelectorAll('[data-scope-row]')].find(r => r.textContent.includes('J31Q'))));
    const exp = page.locator('[aria-expanded="true"]').first(); await exp.click(); await page.waitForTimeout(200); const collapsed = await page.evaluate(() => document.querySelectorAll('[data-scope-row]').length);
    log('D1.2 wbs page as admin', { ...wbs0, parentUsed: target, afterAdd: wbs1, persisted, rowsAfterCollapse: collapsed }); await shot(page, 'admin-wbs');
    await page.goto(`${BASE}/library-sync`, { waitUntil: 'networkidle' }); await page.waitForTimeout(400);
    const ls0 = await page.evaluate(() => ({ libraryRows: document.querySelectorAll('[data-library-rows] tr').length, plRows: document.querySelectorAll('[data-pl-row]').length, diffs: [...document.querySelectorAll('[data-difference]')].map(e => e.textContent.trim()).filter(t => t !== '—').slice(0, 3), saveBackButtons: document.querySelectorAll('[data-save-back]').length, project: document.querySelector('select[aria-label="Target project"]')?.selectedOptions?.[0]?.textContent, sources: [...document.querySelectorAll('select[aria-label="Source library"] option')].map(o => o.textContent) }));
    const boxes = page.locator('[data-library-rows] input[type="checkbox"]'); await boxes.nth(0).check(); await boxes.nth(1).check(); await page.click('[data-run-import]'); await page.waitForTimeout(1500);
    const ls1 = await page.evaluate(() => ({ notice: document.querySelector('[role="status"]')?.textContent, plRows: document.querySelectorAll('[data-pl-row]').length, newRows: [...document.querySelectorAll('[data-pl-row]')].filter(r => /PL-LI/.test(r.textContent)).map(r => r.textContent.replace(/\s+/g, ' ').slice(0, 110)) }));
    await page.selectOption('select[aria-label="Source library"]', 'System library'); await page.waitForTimeout(200); const sl = await page.evaluate(() => document.querySelectorAll('[data-library-rows] tr').length); await page.selectOption('select[aria-label="Source library"]', 'Organization library');
    await page.click('[data-toggle-diff]'); await page.waitForTimeout(200);
    const ls2 = await page.evaluate(() => ({ diffOnlyRows: document.querySelectorAll('[data-pl-row]').length, firstDiffRow: document.querySelector('[data-pl-row]')?.textContent.replace(/\s+/g, ' ').slice(0, 140) }));
    const sb = page.locator('[data-save-back]').first(); const label = await sb.getAttribute('aria-label'); const rowText = await sb.locator('xpath=ancestor::tr').textContent(); await sb.click(); await page.waitForTimeout(1000);
    const ls3 = { label, rowBefore: rowText.replace(/\s+/g, ' ').slice(0, 120), notice: await page.evaluate(() => document.querySelector('[role="status"]')?.textContent), diffRowsAfter: await page.evaluate(() => document.querySelectorAll('[data-pl-row]').length), dialog: await page.locator('[role="dialog"]').count() };
    log('D1.4/D1.5 library-sync as admin', { ...ls0, systemLibraryRows: sl, import: ls1, diffOnly: ls2, saveBack: ls3 }); await shot(page, 'admin-library-sync');
    await c.close();
  },
  async contractorLocked() {
    const { c, page } = await ctx({ width: 1280, height: 800 }); await signIn(page, 1);
    await page.goto(`${BASE}/boq`, { waitUntil: 'networkidle' });
    const lockedCell = await page.evaluate(() => [...document.querySelectorAll('table tbody tr')].slice(0, 2).map(r => r.textContent.replace(/\s+/g, ' ').slice(0, 160)));
    const editBtn = page.locator('button[aria-label="Edit · BI-0001"]').first(); const cnt = await editBtn.count();
    if (cnt) { await editBtn.click(); await page.waitForSelector('[data-view="EntityForm"]'); const qf = page.locator('[data-view="EntityForm"] [data-qa-field="quantityQuoted"]'); const before = await qf.inputValue(); const lockedCtl = page.locator('[data-view="EntityForm"] [data-qa-field="locked"]'); const lockedState = await lockedCtl.evaluate(e => e.getAttribute('aria-checked') ?? e.checked ?? e.value).catch(() => null);
      await qf.fill(String(Number(before) + 1)); await page.click('[data-view="EntityForm"] button[type="submit"]'); await page.waitForTimeout(1500);
      const r = await page.evaluate(() => ({ rejected: !!document.querySelector('[data-form-rejected="true"]'), alerts: [...document.querySelectorAll('[role="alert"], [data-field-alert], .text-destructive')].map(e => e.textContent.trim()).filter(Boolean).slice(0, 3), dialogOpen: !!document.querySelector('[role="dialog"]'), toasts: [...document.querySelectorAll('[data-sonner-toast], li[role="status"]')].map(e => e.textContent.trim()).slice(0, 2) }));
      log('D1.7 UI edit quantity on LOCKED BI-0001 as contractor', { before, lockedControlState: lockedState, ...r }); await shot(page, 'contractor-boq-locked-edit'); await page.keyboard.press('Escape'); }
    else log('D1.7 no edit button for BI-0001', { lockedCell, editButtons: await page.locator('button[aria-label^="Edit"]').count() });
    await c.close();
  },
  async visitorMarket() {
    const { c, page } = await ctx({ width: 1280, height: 800 }); await page.goto(`${BASE}/market`, { waitUntil: 'networkidle' }); await page.waitForTimeout(500);
    log('D1.14 /market DOM as visitor', await page.evaluate(() => ({ h1: document.querySelector('h1')?.textContent, records: document.querySelectorAll('[data-record-id], [data-record], article, li').length, imgs: document.querySelectorAll('main img').length, text: document.querySelector('main')?.innerText.replace(/\s+/g, ' ').slice(0, 300), emptyState: !!document.querySelector('[data-empty-state]') }))); await shot(page, 'visitor-market');
    await c.close();
  },
  async foremanMobile() {
    const { c, page } = await ctx({ width: 390, height: 844 }); await signIn(page, 2);
    await page.goto(`${BASE}/deliveries`, { waitUntil: 'networkidle' }); await shot(page, 'foreman-mobile-deliveries');
    const createBtn = page.locator('[data-business-action="create"]').first(); const createLabel = (await createBtn.textContent().catch(() => ''))?.trim(); const cb = await createBtn.boundingBox();
    await createBtn.click(); await page.waitForSelector('[data-view="EntityForm"][data-mode="create"]');
    const fields = await page.evaluate(() => [...document.querySelectorAll('[data-view="EntityForm"] [data-qa-field]')].map(e => `${e.getAttribute('data-qa-field')}:${e.tagName.toLowerCase()}:${e.getAttribute('role') ?? e.type ?? ''}`));
    const po = page.locator('[data-view="EntityForm"] [data-qa-field="purchaseOrder"]').first(); await po.click(); await page.waitForTimeout(400);
    const options = await page.locator('[role="option"]').allTextContents(); const pick = page.locator('[role="option"]').filter({ hasText: 'PO-0007' }).first(); if (await pick.count()) await pick.click(); else await page.locator('[role="option"]').first().click(); await page.waitForTimeout(200);
    await page.fill('[data-view="EntityForm"] [data-qa-field="quantity"]', '5');
    const dateField = page.locator('[data-view="EntityForm"] [data-qa-field="deliveredOn"]'); const dateBefore = await dateField.inputValue().catch(() => null); if (!dateBefore) await dateField.fill('2026-09-07').catch(() => {});
    await page.fill('[data-view="EntityForm"] [data-qa-field="receivedBy"]', 'J31Q mobile foreman');
    const fileInputs = page.locator('[data-view="EntityForm"] input[type="file"]'); const photoCount = await fileInputs.count(); const accept = photoCount ? await fileInputs.first().getAttribute('accept') : null; if (photoCount) await fileInputs.first().setInputFiles('/tmp/j31/probe/photo.png'); await page.waitForTimeout(800);
    const preview = await page.evaluate(() => ({ img: !!document.querySelector('[data-view="EntityForm"] img'), fileAlert: [...document.querySelectorAll('[data-view="EntityForm"] [role="alert"], [data-field-alert]')].map(e => e.textContent.trim()).slice(0, 2) }));
    const notes = page.locator('[data-view="EntityForm"] [data-qa-field="notes"]'); if (await notes.count()) await notes.fill('J31Q mobile note');
    const submit = page.locator('[data-view="EntityForm"] button[type="submit"]'); const submitBox = await submit.boundingBox(); await shot(page, 'foreman-mobile-delivery-form');
    await submit.click(); await page.waitForTimeout(2000);
    const after = await page.evaluate(() => ({ dialogOpen: !!document.querySelector('[role="dialog"]'), rejected: !!document.querySelector('[data-form-rejected="true"]'), alerts: [...document.querySelectorAll('[role="alert"], [data-field-alert]')].map(e => e.textContent.trim()).filter(Boolean).slice(0, 3), hasNew: document.body.innerText.includes('J31Q mobile'), toasts: [...document.querySelectorAll('[data-sonner-toast]')].map(e => e.textContent.trim()).slice(0, 2) }));
    await page.reload({ waitUntil: 'networkidle' }); await page.waitForTimeout(400); const persisted = await page.evaluate(() => document.body.innerText.includes('J31Q mobile'));
    log('D2.5/D2.7/D1.10/D4.2 mobile delivery creation', { createLabel, createBtnHeight: cb?.height, fields, poOptions: options.length, dateDefault: dateBefore, photoInputs: photoCount, accept, preview, submitHeight: submitBox?.height, after, persistedAfterReload: persisted });
    await shot(page, 'foreman-mobile-deliveries-after');
    fs.writeFileSync('/tmp/j31/probe/clip.mp4', Buffer.concat([Buffer.from('\\x00\\x00\\x00\\x18ftypmp42', 'binary'), Buffer.alloc(2048, 1)]));
    await createBtn.click(); await page.waitForSelector('[data-view="EntityForm"][data-mode="create"]');
    const fi = page.locator('[data-view="EntityForm"] input[type="file"]').first(); if (await fi.count()) { await fi.setInputFiles('/tmp/j31/probe/clip.mp4'); await page.waitForTimeout(800); }
    log('D1.19 video upload attempt', await page.evaluate(() => ({ alerts: [...document.querySelectorAll('[role="alert"], [data-field-alert], .text-destructive')].map(e => e.textContent.trim()).filter(Boolean).slice(0, 3), preview: !!document.querySelector('[data-view="EntityForm"] img') })));
    await shot(page, 'foreman-mobile-video-attempt');
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await createBtn.click(); await page.waitForSelector('[data-view="EntityForm"][data-mode="create"]');
    const po2 = page.locator('[data-view="EntityForm"] [data-qa-field="purchaseOrder"]').first(); await po2.click(); await page.waitForTimeout(300); await page.locator('[role="option"]').first().click();
    await page.fill('[data-view="EntityForm"] [data-qa-field="quantity"]', '0'); await page.fill('[data-view="EntityForm"] [data-qa-field="receivedBy"]', 'x');
    await page.locator('[data-view="EntityForm"] button[type="submit"]').click(); await page.waitForTimeout(1200);
    log('D4.7 failure path: quantity 0', await page.evaluate(() => ({ dialogOpen: !!document.querySelector('[role="dialog"]'), rejected: !!document.querySelector('[data-form-rejected="true"]'), messages: [...document.querySelectorAll('[role="alert"], [data-field-alert], .text-destructive')].map(e => e.textContent.trim()).filter(Boolean).slice(0, 4), invalid: [...document.querySelectorAll('[aria-invalid="true"]')].map(e => e.getAttribute('data-qa-field')), validationMessage: document.querySelector('[data-qa-field="quantity"]')?.validationMessage })));
    await shot(page, 'foreman-mobile-delivery-invalid');
    await c.close();
  },
  async accountant() {
    const { c, page } = await ctx({ width: 1280, height: 800 }); await signIn(page, 3);
    await page.goto(`${BASE}/payments`, { waitUntil: 'networkidle' });
    const payAcc = await page.evaluate(() => ({ edit: document.querySelectorAll('button[aria-label*="Edit"], [data-business-action="update"]').length, del: document.querySelectorAll('button[aria-label*="Delete"], [data-business-action="delete"]').length, create: document.querySelectorAll('[data-business-action="create"]').length, rows: document.querySelectorAll('table tbody tr').length }));
    await page.locator('[data-business-action="create"]').first().click(); await page.waitForSelector('[data-view="EntityForm"][data-mode="create"]');
    const inv = page.locator('[data-view="EntityForm"] [data-qa-field="invoice"]').first(); await inv.click(); await page.waitForTimeout(400); const pick = page.locator('[role="option"]').filter({ hasText: 'INV-0001' }).first(); if (await pick.count()) await pick.click(); else await page.locator('[role="option"]').first().click(); await page.waitForTimeout(200);
    await page.fill('[data-view="EntityForm"] [data-qa-field="amount"]', '999999');
    const mf = page.locator('[data-view="EntityForm"] [data-qa-field="method"]').first(); if ((await mf.getAttribute('role')) === 'combobox') { await mf.click(); await page.waitForTimeout(300); await page.locator('[role="option"]').first().click(); } else if ((await mf.evaluate(e => e.tagName.toLowerCase()).catch(() => '')) === 'select') await mf.selectOption({ index: 1 });
    const pd = page.locator('[data-view="EntityForm"] [data-qa-field="paidOn"]'); if (!(await pd.inputValue().catch(() => ''))) await pd.fill('2026-09-07').catch(() => {});
    await page.locator('[data-view="EntityForm"] button[type="submit"]').click(); await page.waitForTimeout(2000);
    const over = await page.evaluate(() => ({ dialogOpen: !!document.querySelector('[role="dialog"]'), rejected: !!document.querySelector('[data-form-rejected="true"]'), messages: [...document.querySelectorAll('[role="alert"], [data-field-alert], .text-destructive')].map(e => e.textContent.trim()).filter(Boolean).slice(0, 4), toasts: [...document.querySelectorAll('[data-sonner-toast]')].map(e => e.textContent.trim()).slice(0, 2) }));
    log('D4.1/D4.7 overpayment via UI as accountant', { ...payAcc, ...over }); await shot(page, 'accountant-overpay');
    await page.fill('[data-view="EntityForm"] [data-qa-field="amount"]', '1'); await page.locator('[data-view="EntityForm"] button[type="submit"]').click(); await page.waitForTimeout(2000);
    log('D4.7 recovery: amount 1 after the refusal', await page.evaluate(() => ({ dialogOpen: !!document.querySelector('[role="dialog"]'), toasts: [...document.querySelectorAll('[data-sonner-toast]')].map(e => e.textContent.trim()).slice(0, 2), rows: document.querySelectorAll('table tbody tr').length })));
    await page.keyboard.press('Escape');
    await page.goto(`${BASE}/invoices`, { waitUntil: 'networkidle' });
    log('D1.11 invoice controls as accountant', await page.evaluate(() => ({ btns: [...document.querySelectorAll('main button')].map(b => (b.getAttribute('aria-label') || b.textContent.trim())).filter(t => /payment|void|record/i.test(t)).slice(0, 6), transition: document.querySelectorAll('[data-business-action="transition"]').length })));
    await c.close();
  },
};
const only = process.argv.slice(2);
for (const [name, fn] of Object.entries(sections)) { if (only.length && !only.includes(name)) continue; try { await fn(); } catch (e) { log(`EXCEPTION in ${name}`, { message: String(e?.message ?? e).slice(0, 400) }); } }
await browser.close();
log('D4.6 console/page errors', { consoleErrors: Object.values(out.console).reduce((n, a) => n + a.length, 0), pageErrors: Object.values(out.errors).reduce((n, a) => n + a.length, 0), sample: Object.entries(out.console).slice(0, 4).map(([u, a]) => `${new URL(u).pathname}: ${a[0]}`) });
fs.writeFileSync('/tmp/j31/probe/ui-results3.json', JSON.stringify(out, null, 1));
