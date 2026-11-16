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


const opt = (page, text) => page.locator('[role="listbox"] [role="option"]:not([data-role-option])').filter({ hasText: text }).first();
const sections = {
  async adminLibrary() {
    const { c, page } = await ctx({ width: 1280, height: 800 }); await signIn(page, 5);
    await page.goto(`${BASE}/library-sync`, { waitUntil: 'networkidle' }); await page.waitForTimeout(500);
    const ls0 = await page.evaluate(() => ({ libraryRows: document.querySelectorAll('[data-library-rows] tr').length, plRows: document.querySelectorAll('[data-pl-row]').length, plCodes: [...document.querySelectorAll('[data-pl-row] td:first-child')].map(e => e.textContent), diffs: [...document.querySelectorAll('[data-difference]')].map(e => e.textContent.trim()), saveBackButtons: document.querySelectorAll('[data-save-back]').length, project: document.querySelector('select[aria-label="Target project"]')?.selectedOptions?.[0]?.textContent, headline: document.querySelector('h2 + p')?.textContent }));
    log('D1.4/D1.5 library-sync initial (admin, first project)', ls0);
    const boxes = page.locator('[data-library-rows] input[type="checkbox"]'); await boxes.nth(0).check(); await boxes.nth(1).check(); await page.click('[data-run-import]'); await page.waitForTimeout(1500);
    const ls1 = await page.evaluate(() => ({ notice: document.querySelector('[role="status"]')?.textContent, plRows: document.querySelectorAll('[data-pl-row]').length, newRows: [...document.querySelectorAll('[data-pl-row]')].filter(r => /PL-LI/.test(r.textContent)).map(r => r.textContent.replace(/\s+/g, ' ').slice(0, 110)) }));
    log('D1.4 import result', ls1);
    await page.selectOption('select[aria-label="Source library"]', 'System library'); await page.waitForTimeout(200); log('D1.4 system library rows', { rows: await page.evaluate(() => document.querySelectorAll('[data-library-rows] tr').length) }); await page.selectOption('select[aria-label="Source library"]', 'Organization library');
    // pick a project that has a drifted line
    const projSel = page.locator('select[aria-label="Target project"]'); const projOpts = await projSel.locator('option').allTextContents();
    let found = null;
    for (const o of projOpts) { await projSel.selectOption({ label: o }); await page.waitForTimeout(150); const n = await page.locator('[data-save-back]').count(); if (n > 0) { found = { project: o, saveBackButtons: n }; break; } }
    log('D1.5 project with drifted lines', { tried: projOpts.length, found });
    if (found) {
      await page.click('[data-toggle-diff]'); await page.waitForTimeout(200);
      const ls2 = await page.evaluate(() => ({ diffOnlyRows: document.querySelectorAll('[data-pl-row]').length, rows: [...document.querySelectorAll('[data-pl-row]')].map(r => r.textContent.replace(/\s+/g, ' ').slice(0, 140)) }));
      const sb = page.locator('[data-save-back]').first(); const label = await sb.getAttribute('aria-label'); await sb.click(); await page.waitForTimeout(1200);
      const ls3 = { label, notice: await page.evaluate(() => document.querySelector('[role="status"]')?.textContent), diffRowsAfter: await page.evaluate(() => document.querySelectorAll('[data-pl-row]').length), dialog: await page.locator('[role="dialog"]').count() };
      log('D1.5 diff preview + save back', { diffOnly: ls2, saveBack: ls3 });
    }
    await shot(page, 'admin-library-sync'); await c.close();
  },
  async foremanMobile2() {
    const { c, page } = await ctx({ width: 390, height: 844 }); await signIn(page, 2);
    await page.goto(`${BASE}/deliveries`, { waitUntil: 'networkidle' });
    const createBtn = page.locator('[data-business-action="create"]').first();
    fs.writeFileSync('/tmp/j31/probe/clip.mp4', Buffer.concat([Buffer.from('\x00\x00\x00\x18ftypmp42', 'binary'), Buffer.alloc(2048, 1)]));
    await createBtn.click(); await page.waitForSelector('[data-view="EntityForm"][data-mode="create"]');
    const fi = page.locator('[data-view="EntityForm"] input[type="file"]').first(); await fi.setInputFiles('/tmp/j31/probe/clip.mp4'); await page.waitForTimeout(900);
    log('D1.19 video upload attempt', await page.evaluate(() => { const field = document.querySelector('[data-view="EntityForm"] [data-qa-field="photo"]'); const wrap = field?.closest('div, fieldset, label'); return { preview: !!document.querySelector('[data-view="EntityForm"] img'), fieldText: wrap?.parentElement?.innerText.replace(/\s+/g, ' ').slice(0, 240), alerts: [...document.querySelectorAll('[data-view="EntityForm"] [role="alert"], [data-view="EntityForm"] [data-field-alert]')].map(e => e.textContent.trim()).slice(0, 3) }; }));
    await shot(page, 'foreman-mobile-video-attempt'); await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await createBtn.click(); await page.waitForSelector('[data-view="EntityForm"][data-mode="create"]');
    await page.locator('[data-view="EntityForm"] [data-qa-field="purchaseOrder"]').first().click(); await page.waitForTimeout(300); await opt(page, 'PO-').click(); await page.waitForTimeout(200);
    await page.fill('[data-view="EntityForm"] [data-qa-field="quantity"]', '0'); await page.fill('[data-view="EntityForm"] [data-qa-field="receivedBy"]', 'x');
    await page.locator('[data-view="EntityForm"] button[type="submit"]').click(); await page.waitForTimeout(1200);
    log('D4.7 failure path: quantity 0', await page.evaluate(() => ({ dialogOpen: !!document.querySelector('[role="dialog"]'), rejected: !!document.querySelector('[data-form-rejected="true"]'), messages: [...document.querySelectorAll('[role="alert"], [data-field-alert]')].map(e => e.textContent.trim()).filter(Boolean).slice(0, 4), invalid: [...document.querySelectorAll('[aria-invalid="true"]')].map(e => e.getAttribute('data-qa-field')), validationMessage: document.querySelector('[data-qa-field="quantity"]')?.validationMessage, toasts: [...document.querySelectorAll('[data-sonner-toast]')].map(e => e.textContent.trim()).slice(0, 2) })));
    await shot(page, 'foreman-mobile-delivery-invalid');
    await page.fill('[data-view="EntityForm"] [data-qa-field="quantity"]', '2'); await page.fill('[data-view="EntityForm"] [data-qa-field="receivedBy"]', 'J31Q recovery'); const dd = page.locator('[data-view="EntityForm"] [data-qa-field="deliveredOn"]'); if (!(await dd.inputValue())) await dd.fill('2026-09-07');
    await page.locator('[data-view="EntityForm"] button[type="submit"]').click(); await page.waitForTimeout(1500);
    log('D4.7 recovery after fixing quantity', await page.evaluate(() => ({ dialogOpen: !!document.querySelector('[role="dialog"]'), toasts: [...document.querySelectorAll('[data-sonner-toast]')].map(e => e.textContent.trim()).slice(0, 2), hasNew: document.body.innerText.includes('J31Q recovery') })));
    // over-delivery via UI on PO-0007 (quantity 70, delivered 0+5 so far): try 100
    await page.reload({ waitUntil: 'networkidle' }); await createBtn.click(); await page.waitForSelector('[data-view="EntityForm"][data-mode="create"]');
    await page.locator('[data-view="EntityForm"] [data-qa-field="purchaseOrder"]').first().click(); await page.waitForTimeout(300); await opt(page, 'PO-0007').click(); await page.waitForTimeout(200);
    await page.fill('[data-view="EntityForm"] [data-qa-field="quantity"]', '100'); await page.fill('[data-view="EntityForm"] [data-qa-field="receivedBy"]', 'J31Q over'); const dd2 = page.locator('[data-view="EntityForm"] [data-qa-field="deliveredOn"]'); if (!(await dd2.inputValue())) await dd2.fill('2026-09-07');
    await page.locator('[data-view="EntityForm"] button[type="submit"]').click(); await page.waitForTimeout(1500);
    log('D1.10 over-delivery via UI (100 on PO-0007 qty 70)', await page.evaluate(() => ({ dialogOpen: !!document.querySelector('[role="dialog"]'), messages: [...document.querySelectorAll('[role="alert"], [data-field-alert]')].map(e => e.textContent.trim()).filter(Boolean).slice(0, 3), toasts: [...document.querySelectorAll('[data-sonner-toast]')].map(e => e.textContent.trim()).slice(0, 2) })));
    await page.keyboard.press('Escape');
    await page.goto(`${BASE}/purchase-orders`, { waitUntil: 'networkidle' }); await shot(page, 'foreman-mobile-purchase-orders');
    await page.goto(`${BASE}/timeline`, { waitUntil: 'networkidle' }); await shot(page, 'foreman-mobile-timeline');
    await c.close();
  },
  async accountant2() {
    const { c, page } = await ctx({ width: 1280, height: 800 }); await signIn(page, 3);
    await page.goto(`${BASE}/payments`, { waitUntil: 'networkidle' });
    const payAcc = await page.evaluate(() => ({ edit: document.querySelectorAll('button[aria-label*="Edit"], [data-business-action="update"]').length, del: document.querySelectorAll('button[aria-label*="Delete"], [data-business-action="delete"]').length, create: document.querySelectorAll('[data-business-action="create"]').length, rows: document.querySelectorAll('table tbody tr').length }));
    await page.locator('[data-business-action="create"]').first().click(); await page.waitForSelector('[data-view="EntityForm"][data-mode="create"]');
    await page.locator('[data-view="EntityForm"] [data-qa-field="invoice"]').first().click(); await page.waitForTimeout(300); await opt(page, 'INV-0001').click(); await page.waitForTimeout(200);
    await page.fill('[data-view="EntityForm"] [data-qa-field="amount"]', '999999');
    const mf = page.locator('[data-view="EntityForm"] [data-qa-field="method"]').first(); if ((await mf.getAttribute('role')) === 'combobox') { await mf.click(); await page.waitForTimeout(300); await opt(page, 'Bank').click(); }
    const pd = page.locator('[data-view="EntityForm"] [data-qa-field="paidOn"]'); if (!(await pd.inputValue().catch(() => ''))) await pd.fill('2026-09-07').catch(() => {});
    await page.locator('[data-view="EntityForm"] button[type="submit"]').click(); await page.waitForTimeout(2000);
    log('D4.1/D4.7 overpayment via UI as accountant', { ...payAcc, ...(await page.evaluate(() => ({ dialogOpen: !!document.querySelector('[role="dialog"]'), rejected: !!document.querySelector('[data-form-rejected="true"]'), messages: [...document.querySelectorAll('[role="alert"], [data-field-alert]')].map(e => e.textContent.trim()).filter(Boolean).slice(0, 4), toasts: [...document.querySelectorAll('[data-sonner-toast]')].map(e => e.textContent.trim()).slice(0, 2) }))) });
    await shot(page, 'accountant-overpay');
    await page.fill('[data-view="EntityForm"] [data-qa-field="amount"]', '1'); await page.fill('[data-view="EntityForm"] [data-qa-field="reference"]', 'J31Q ui payment').catch(() => {}); await page.locator('[data-view="EntityForm"] button[type="submit"]').click(); await page.waitForTimeout(2000);
    log('D4.7 recovery: amount 1 after the refusal', await page.evaluate(() => ({ dialogOpen: !!document.querySelector('[role="dialog"]'), toasts: [...document.querySelectorAll('[data-sonner-toast]')].map(e => e.textContent.trim()).slice(0, 2), rows: document.querySelectorAll('table tbody tr').length })));
    await page.keyboard.press('Escape');
    await page.goto(`${BASE}/invoices`, { waitUntil: 'networkidle' });
    log('D1.11 invoice controls as accountant', await page.evaluate(() => ({ btns: [...document.querySelectorAll('main button')].map(b => (b.getAttribute('aria-label') || b.textContent.trim())).filter(t => /payment|void|record/i.test(t)).slice(0, 6), transition: document.querySelectorAll('[data-business-action="transition"]').length, kinds: [...document.querySelectorAll('table tbody tr')].slice(0, 3).map(r => r.textContent.replace(/\s+/g, ' ').slice(0, 120)) })));
    await shot(page, 'accountant-invoices');
    await c.close();
  },
};
const only = process.argv.slice(2);
for (const [name, fn] of Object.entries(sections)) { if (only.length && !only.includes(name)) continue; try { await fn(); } catch (e) { log(`EXCEPTION in ${name}`, { message: String(e?.message ?? e).slice(0, 400) }); } }
await browser.close();
log('D4.6 console/page errors', { consoleErrors: Object.values(out.console).reduce((n, a) => n + a.length, 0), pageErrors: Object.values(out.errors).reduce((n, a) => n + a.length, 0), sample: Object.entries(out.console).slice(0, 4).map(([u, a]) => `${new URL(u).pathname}: ${a[0]}`) });
fs.writeFileSync('/tmp/j31/probe/ui-results4.json', JSON.stringify(out, null, 1));
