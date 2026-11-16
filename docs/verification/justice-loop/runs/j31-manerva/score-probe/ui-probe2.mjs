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
  async contractor() {
    const { c, page } = await ctx({ width: 1280, height: 800 }); await signIn(page, 1);
    await page.goto(`${BASE}/wbs`, { waitUntil: 'networkidle' }); await page.waitForTimeout(500);
    log('wbs diag', await diag(page));
    const wbs0 = await page.evaluate(() => ({ rows: document.querySelectorAll('[data-scope-row]').length, depths: [...document.querySelectorAll('[data-scope-row]')].map(r => r.getAttribute('data-depth')).join(''), rolled: [...document.querySelectorAll('[data-rolled-up]')].slice(0, 4).map(e => e.textContent), expanders: document.querySelectorAll('[aria-expanded]').length }));
    const parentSel = page.locator('select[aria-label="Parent scope"]');
    if (await parentSel.count()) {
      const opts = await parentSel.locator('option').allTextContents(); const target = opts.find(t => t.includes('SN-0002')) ?? opts[1];
      await parentSel.selectOption({ label: target }); await page.fill('input[aria-label="Scope name"]', 'J31Q child scope'); await page.click('[data-add-scope]'); await page.waitForTimeout(900);
      const wbs1 = await page.evaluate(() => ({ rows: document.querySelectorAll('[data-scope-row]').length, notice: document.querySelector('[role="status"]')?.textContent, newDepth: [...document.querySelectorAll('[data-scope-row]')].find(r => r.textContent.includes('J31Q'))?.getAttribute('data-depth'), newLevelText: [...document.querySelectorAll('[data-scope-row]')].find(r => r.textContent.includes('J31Q'))?.textContent.replace(/\s+/g, ' ').slice(0, 120) }));
      await page.reload({ waitUntil: 'networkidle' });
      const persisted = await page.evaluate(() => !!([...document.querySelectorAll('[data-scope-row]')].find(r => r.textContent.includes('J31Q'))));
      const exp = page.locator('[aria-expanded="true"]').first(); if (await exp.count()) { await exp.click(); await page.waitForTimeout(200); }
      const collapsed = await page.evaluate(() => document.querySelectorAll('[data-scope-row]').length);
      log('D1.2 wbs page', { ...wbs0, afterAdd: wbs1, persisted, rowsAfterCollapse: collapsed, parentUsed: target });
    } else log('D1.2 wbs page (no form)', wbs0);
    await shot(page, 'contractor-wbs');
    await page.goto(`${BASE}/library-sync`, { waitUntil: 'networkidle' }); await page.waitForTimeout(500);
    log('library-sync diag', await diag(page));
    const ls0 = await page.evaluate(() => ({ libraryRows: document.querySelectorAll('[data-library-rows] tr').length, plRows: document.querySelectorAll('[data-pl-row]').length, diffs: [...document.querySelectorAll('[data-difference]')].map(e => e.textContent.trim()).filter(t => t !== '—').slice(0, 3), saveBackButtons: document.querySelectorAll('[data-save-back]').length, project: document.querySelector('select[aria-label="Target project"]')?.selectedOptions?.[0]?.textContent }));
    const boxes = page.locator('[data-library-rows] input[type="checkbox"]');
    if (await boxes.count() >= 2) {
      await boxes.nth(0).check(); await boxes.nth(1).check(); await page.click('[data-run-import]'); await page.waitForTimeout(1500);
      const ls1 = await page.evaluate(() => ({ notice: document.querySelector('[role="status"]')?.textContent, plRows: document.querySelectorAll('[data-pl-row]').length, newCodes: [...document.querySelectorAll('[data-pl-row]')].map(r => r.querySelector('td')?.textContent).filter(t => /PL-LI/.test(t)) }));
      await page.click('[data-toggle-diff]'); await page.waitForTimeout(200);
      const ls2 = await page.evaluate(() => ({ diffOnlyRows: document.querySelectorAll('[data-pl-row]').length, firstDiffRow: document.querySelector('[data-pl-row]')?.textContent.replace(/\s+/g, ' ').slice(0, 140) }));
      const sb = page.locator('[data-save-back]').first(); let sbRes = null;
      if (await sb.count()) { const label = await sb.getAttribute('aria-label'); await sb.click(); await page.waitForTimeout(900); sbRes = { label, notice: await page.evaluate(() => document.querySelector('[role="status"]')?.textContent), diffRowsAfter: await page.evaluate(() => document.querySelectorAll('[data-pl-row]').length), confirmDialog: await page.locator('[data-confirm-dialog], [role="dialog"]').count() }; }
      log('D1.4/D1.5 library-sync page', { ...ls0, import: ls1, diffOnly: ls2, saveBack: sbRes });
    } else log('D1.4 library-sync page (no rows)', ls0);
    await shot(page, 'contractor-library-sync');
    await page.goto(`${BASE}/boq`, { waitUntil: 'networkidle' });
    const editBtn = page.locator('button[aria-label*="Edit"]').first();
    if (await editBtn.count()) {
      const editLabel = await editBtn.getAttribute('aria-label'); await editBtn.click(); await page.waitForSelector('[data-view="EntityForm"]');
      const qf = page.locator('[data-view="EntityForm"] [data-qa-field="quantityQuoted"]'); const before = await qf.inputValue(); const lockedCtl = await page.locator('[data-view="EntityForm"] [data-qa-field="locked"]').count();
      await qf.fill(String(Number(before) + 1)); await page.click('[data-view="EntityForm"] button[type="submit"]'); await page.waitForTimeout(1500);
      const r = await page.evaluate(() => ({ rejected: !!document.querySelector('[data-form-rejected="true"]'), alerts: [...document.querySelectorAll('[role="alert"], [data-field-alert], .text-destructive')].map(e => e.textContent.trim()).filter(Boolean).slice(0, 3), dialogOpen: !!document.querySelector('[role="dialog"]'), toasts: [...document.querySelectorAll('[data-sonner-toast], li[role="status"]')].map(e => e.textContent.trim()).slice(0, 2) }));
      log('D1.7 UI edit quantity on locked BI-0001', { editLabel, before, lockedControlInForm: lockedCtl, ...r });
      await shot(page, 'contractor-boq-locked-edit'); await page.keyboard.press('Escape');
    }
    // action buttons visible for contractor on PO list
    await page.goto(`${BASE}/purchase-orders`, { waitUntil: 'networkidle' });
    const poBtns = await page.evaluate(() => [...document.querySelectorAll('main button, main a')].map(b => (b.getAttribute('aria-label') || b.textContent.trim())).filter(t => /confirm|order|cancel|deliver|close/i.test(t)).slice(0, 8));
    log('D1.9 PO controls as contractor', { poBtns });
    await c.close();
  },
  async pm() {
    const { c, page } = await ctx({ width: 1280, height: 800 }); await signIn(page, 4);
    await page.goto(`${BASE}/card-feed`, { waitUntil: 'networkidle' }); await page.waitForTimeout(400);
    const cf0 = await page.evaluate(() => ({ cards: document.querySelectorAll('[data-feed-card]').length, states: [...document.querySelectorAll('[data-feed-card]')].map(e => e.getAttribute('data-read-state')), buttons: [...document.querySelectorAll('[data-feed-card] button, [data-feed-card] a')].map(e => e.textContent.trim()).slice(0, 8), unreadStyled: [...document.querySelectorAll('[data-feed-card][data-read-state="Unread"]')].map(e => getComputedStyle(e).borderColor).slice(0, 1), readStyled: [...document.querySelectorAll('[data-feed-card]:not([data-read-state="Unread"])')].map(e => getComputedStyle(e).borderColor).slice(0, 1), summary: document.querySelector('[data-feed-summary]')?.innerText.replace(/\s+/g, ' ') }));
    const readBtn = page.locator('[data-card-read]').first(); let after = null;
    if (await readBtn.count()) { const title = await readBtn.locator('xpath=ancestor::article').locator('h2').textContent(); await readBtn.click(); await page.waitForTimeout(800); await page.reload({ waitUntil: 'networkidle' }); await page.click('[data-filter-all]'); await page.waitForTimeout(300); after = await page.evaluate(t => [...document.querySelectorAll('[data-feed-card]')].filter(e => e.querySelector('h2')?.textContent === t).map(e => e.getAttribute('data-read-state')), title); const ub = page.locator('[data-card-unread]').first(); if (await ub.count()) { await ub.click(); await page.waitForTimeout(600); } }
    const open = page.locator('[data-card-open]').first(); const openHref = await open.getAttribute('href').catch(() => null); if (await open.count()) { await open.click(); await page.waitForTimeout(800); }
    log('D1.13/D2.1/D2.6 card-feed as pm', { ...cf0, stateAfterReloadForMarkedCard: after, openHref, landedOn: new URL(page.url()).pathname });
    await page.goto(`${BASE}/card-feed`, { waitUntil: 'networkidle' }); await shot(page, 'pm-card-feed');
    await page.goto(`${BASE}/feed`, { waitUntil: 'networkidle' }); const feedBuiltin = await page.evaluate(() => ({ rows: document.querySelectorAll('table tbody tr, article').length, h1: document.querySelector('h1')?.textContent, transitionButtons: document.querySelectorAll('[data-business-action="transition"]').length })); log('D1.13 built-in /feed as pm', feedBuiltin);
    await page.goto(`${BASE}/progress-board`, { waitUntil: 'networkidle' }); await page.waitForTimeout(400);
    const pb0 = await page.evaluate(() => ({ critical: document.querySelector('[data-critical-path]')?.textContent, bars: document.querySelectorAll('[data-gantt-bar]').length, criticalBars: document.querySelectorAll('[data-gantt-bar][data-critical="yes"]').length, sliders: document.querySelectorAll('[data-progress-slider]').length, values: [...document.querySelectorAll('[data-progress-value]')].map(e => e.textContent), milestoneButtons: document.querySelectorAll('[data-confirm-milestone]').length, estimateLine: [...document.querySelectorAll('[data-progress-row] p.text-sm')].map(e => e.textContent.trim()).slice(0, 2) }));
    if (pb0.sliders > 3) {
      const slider = page.locator('[data-progress-slider]').nth(3);
      await slider.evaluate(el => { const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(el, '75'); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }); await page.waitForTimeout(200);
      const pb1 = await page.evaluate(() => ({ valueShown: document.querySelectorAll('[data-progress-value]')[3]?.textContent, saveEnabled: !document.querySelectorAll('[data-save-progress]')[3]?.disabled }));
      await page.locator('[data-save-progress]').nth(3).click(); await page.waitForTimeout(1200);
      const pb2 = await page.evaluate(() => ({ notice: document.querySelector('[role="status"]')?.textContent, valueAfterSave: document.querySelectorAll('[data-progress-value]')[3]?.textContent, toasts: [...document.querySelectorAll('[data-sonner-toast]')].map(e => e.textContent.trim()).slice(0, 2) }));
      await page.reload({ waitUntil: 'networkidle' }); await page.waitForTimeout(400);
      const pb3 = await page.evaluate(() => ({ valueAfterReload: document.querySelectorAll('[data-progress-value]')[3]?.textContent }));
      const ms = page.locator('[data-confirm-milestone]').first(); let msRes = null; if (await ms.count()) { await ms.click(); await page.waitForTimeout(1200); msRes = { notice: await page.evaluate(() => document.querySelector('[role="status"]')?.textContent), confirmedText: await page.evaluate(() => document.body.innerText.match(/confirmed by [^\n]{0,20}/)?.[0]) }; }
      log('D1.12/D2.8 progress-board as pm', { ...pb0, drag: pb1, save: pb2, reload: pb3, milestone: msRes });
    } else log('D1.12 progress-board (few sliders)', pb0);
    await shot(page, 'pm-progress-board');
    await page.goto(`${BASE}/quotations`, { waitUntil: 'networkidle' });
    const qc = await page.evaluate(() => ({ approve: [...document.querySelectorAll('main button, main a')].map(b => ({ t: b.textContent.trim(), a: b.getAttribute('aria-label'), act: b.getAttribute('data-business-action') })).filter(x => /approv|reject|submit/i.test(x.t + ' ' + (x.a ?? ''))).slice(0, 6), actionButtons: [...document.querySelectorAll('[data-business-action]')].map(b => b.getAttribute('data-business-action')).reduce((m, v) => (m[v] = (m[v] ?? 0) + 1, m), {}) }));
    log('D1.6 quotation controls in UI as pm', qc);
    await page.goto(`${BASE}/sprints`, { waitUntil: 'networkidle' });
    const sc = await page.evaluate(() => ({ btns: [...document.querySelectorAll('main button')].map(b => (b.getAttribute('aria-label') || b.textContent.trim())).filter(t => /milestone|confirm|start/i.test(t)).slice(0, 6) }));
    log('D1.12 sprint controls in UI as pm (declared action confirmMilestone?)', sc);
    await shot(page, 'pm-sprints');
    await c.close();
  },
  async visitor() {
    const { c, page } = await ctx({ width: 1280, height: 800 });
    await page.goto(`${BASE}/marketplace`, { waitUntil: 'networkidle' }); await page.waitForTimeout(800);
    const mk0 = await page.evaluate(() => ({ cards: document.querySelectorAll('[data-market-card]').length, whatsapp: [...document.querySelectorAll('[data-whatsapp]')].map(a => a.getAttribute('href')).slice(0, 2), imagesLoaded: [...document.querySelectorAll('[data-market-card] img')].filter(i => i.naturalWidth > 0).length, imgTotal: document.querySelectorAll('[data-market-card] img').length, denied: !!document.querySelector('[data-route-denied], [data-read-denied]'), h1: document.querySelector('h1')?.textContent }));
    const fs_ = page.locator('[data-find-similar]').first(); if (await fs_.count()) { await fs_.click(); await page.waitForTimeout(300); }
    const mk1 = await page.evaluate(() => ({ scores: [...document.querySelectorAll('[data-visual-score]')].map(e => e.textContent.trim()), order: [...document.querySelectorAll('[data-market-card] h2')].map(e => e.textContent).slice(0, 3), uploadControl: document.querySelectorAll('main input[type="file"]').length }));
    await page.fill('input[aria-label="Search listings"]', 'steel'); await page.waitForTimeout(200);
    const mk2 = await page.evaluate(() => ({ afterSearch: document.querySelectorAll('[data-market-card]').length }));
    log('D1.14/D2.4 marketplace as visitor', { ...mk0, similar: mk1, search: mk2 });
    await shot(page, 'visitor-marketplace');
    await page.goto(`${BASE}/market`, { waitUntil: 'networkidle' }); log('D1.14 public /market as visitor', await page.evaluate(() => ({ rows: document.querySelectorAll('table tbody tr, article').length, h1: document.querySelector('h1')?.textContent, create: document.querySelectorAll('[data-business-action="create"]').length })));
    await page.goto(`${BASE}/dashboard`, { waitUntil: 'networkidle' }); log('visitor hits /dashboard', await hasDenied(page)); await shot(page, 'visitor-dashboard');
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle' }); log('visitor hits /', { path: new URL(page.url()).pathname, ...(await hasDenied(page)) }); await shot(page, 'visitor-root');
    await c.close();
  },
  async foremanMobile() {
    const { c, page } = await ctx({ width: 390, height: 844 }); const landed = await signIn(page, 2); await shot(page, 'foreman-mobile-landing');
    const pages = {}; for (const r of ['/dashboard','/deliveries','/purchase-orders','/boq','/timeline','/wbs','/progress-board','/card-feed','/marketplace','/library-sync']) { await page.goto(`${BASE}${r}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(250); const o = await overflow(page); const d = await hasDenied(page); pages[r] = `${o.scrollWidth}/${o.innerWidth}${o.overflow ? ' OVERFLOW' : ''}${d.routeDenied ? ' denied' : ''}${d.errorBoundary ? ' ERRBOUNDARY' : ''}`; }
    log('D2.5/D2.10 foreman mobile overflow', { landed, pages });
    await page.goto(`${BASE}/deliveries`, { waitUntil: 'networkidle' }); await shot(page, 'foreman-mobile-deliveries');
    const createBtn = page.locator('[data-business-action="create"]').first(); const createLabel = (await createBtn.textContent().catch(() => ''))?.trim(); const cb = await createBtn.boundingBox();
    await createBtn.click(); await page.waitForSelector('[data-view="EntityForm"][data-mode="create"]');
    const fields = await page.evaluate(() => [...document.querySelectorAll('[data-view="EntityForm"] [data-qa-field]')].map(e => `${e.getAttribute('data-qa-field')}:${e.tagName.toLowerCase()}:${e.type ?? ''}`));
    const poField = page.locator('[data-view="EntityForm"] [data-qa-field="purchaseOrder"]').first(); const poTag = await poField.evaluate(e => e.tagName.toLowerCase()).catch(() => null);
    if (poTag === 'select') { const opts = await poField.locator('option').allTextContents(); const pick = opts.findIndex(t => /PO-0007/.test(t)); await poField.selectOption({ index: pick > 0 ? pick : 1 }); }
    else if (poTag) { await poField.click(); await poField.fill('PO-0007'); await page.waitForTimeout(500); const opt = page.locator('[role="option"], [role="listbox"] *, [data-relation-option]').filter({ hasText: 'PO-0007' }).first(); if (await opt.count()) await opt.click(); }
    await page.fill('[data-view="EntityForm"] [data-qa-field="quantity"]', '5');
    const dateField = page.locator('[data-view="EntityForm"] [data-qa-field="deliveredOn"]'); const dateBefore = await dateField.inputValue().catch(() => null); if (!dateBefore) await dateField.fill('2026-09-07').catch(() => {});
    await page.fill('[data-view="EntityForm"] [data-qa-field="receivedBy"]', 'J31Q mobile foreman');
    const fileInputs = page.locator('[data-view="EntityForm"] input[type="file"]'); const photoCount = await fileInputs.count(); const accept = photoCount ? await fileInputs.first().getAttribute('accept') : null; if (photoCount) await fileInputs.first().setInputFiles('/tmp/j31/probe/photo.png'); await page.waitForTimeout(700);
    const notes = page.locator('[data-view="EntityForm"] [data-qa-field="notes"]'); if (await notes.count()) await notes.fill('J31Q mobile note');
    const submit = page.locator('[data-view="EntityForm"] button[type="submit"]'); const submitBox = await submit.boundingBox(); await shot(page, 'foreman-mobile-delivery-form');
    await submit.click(); await page.waitForTimeout(1800);
    const after = await page.evaluate(() => ({ dialogOpen: !!document.querySelector('[role="dialog"]'), rejected: !!document.querySelector('[data-form-rejected="true"]'), alerts: [...document.querySelectorAll('[role="alert"], [data-field-alert]')].map(e => e.textContent.trim()).filter(Boolean).slice(0, 3), hasNew: document.body.innerText.includes('J31Q mobile'), rows: document.querySelectorAll('table tbody tr, article').length }));
    await page.reload({ waitUntil: 'networkidle' }); await page.waitForTimeout(300); const persisted = await page.evaluate(() => document.body.innerText.includes('J31Q mobile'));
    log('D2.5/D2.7/D1.10/D4.2 mobile delivery creation', { createLabel, createBtnHeight: cb?.height, steps: 'open form (1 tap) → fill → submit (1 tap)', fields, poTag, dateDefault: dateBefore, photoInputs: photoCount, accept, submitHeight: submitBox?.height, after, persistedAfterReload: persisted });
    await shot(page, 'foreman-mobile-deliveries-after');
    fs.writeFileSync('/tmp/j31/probe/clip.mp4', Buffer.concat([Buffer.from('\x00\x00\x00\x18ftypmp42', 'binary'), Buffer.alloc(2048, 1)]));
    await createBtn.click(); await page.waitForSelector('[data-view="EntityForm"][data-mode="create"]');
    const fi = page.locator('[data-view="EntityForm"] input[type="file"]').first(); if (await fi.count()) { await fi.setInputFiles('/tmp/j31/probe/clip.mp4'); await page.waitForTimeout(700); }
    log('D1.19 video upload attempt', await page.evaluate(() => ({ alerts: [...document.querySelectorAll('[role="alert"], [data-field-alert], .text-destructive')].map(e => e.textContent.trim()).filter(Boolean).slice(0, 3), preview: !!document.querySelector('[data-view="EntityForm"] img') })));
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await createBtn.click(); await page.waitForSelector('[data-view="EntityForm"][data-mode="create"]');
    const pf2 = page.locator('[data-view="EntityForm"] [data-qa-field="purchaseOrder"]').first(); if ((await pf2.evaluate(e => e.tagName.toLowerCase()).catch(() => '')) === 'select') await pf2.selectOption({ index: 1 });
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
    const invField = page.locator('[data-view="EntityForm"] [data-qa-field="invoice"]').first(); const invTag = await invField.evaluate(e => e.tagName.toLowerCase()).catch(() => null);
    if (invTag === 'select') { const opts = await invField.locator('option').allTextContents(); const i = opts.findIndex(t => /INV-0001/.test(t)); await invField.selectOption({ index: i > 0 ? i : 1 }); } else if (invTag) { await invField.click(); await invField.fill('INV-0001'); await page.waitForTimeout(500); const opt = page.locator('[role="option"]').filter({ hasText: 'INV-0001' }).first(); if (await opt.count()) await opt.click(); }
    await page.fill('[data-view="EntityForm"] [data-qa-field="amount"]', '999999');
    const mf = page.locator('[data-view="EntityForm"] [data-qa-field="method"]').first(); if ((await mf.evaluate(e => e.tagName.toLowerCase()).catch(() => '')) === 'select') await mf.selectOption({ index: 1 });
    const pd = page.locator('[data-view="EntityForm"] [data-qa-field="paidOn"]'); if (!(await pd.inputValue().catch(() => ''))) await pd.fill('2026-09-07').catch(() => {});
    await page.locator('[data-view="EntityForm"] button[type="submit"]').click(); await page.waitForTimeout(1800);
    const over = await page.evaluate(() => ({ dialogOpen: !!document.querySelector('[role="dialog"]'), rejected: !!document.querySelector('[data-form-rejected="true"]'), messages: [...document.querySelectorAll('[role="alert"], [data-field-alert], .text-destructive')].map(e => e.textContent.trim()).filter(Boolean).slice(0, 4), toasts: [...document.querySelectorAll('[data-sonner-toast]')].map(e => e.textContent.trim()).slice(0, 2) }));
    log('D4.1/D4.7 overpayment via UI as accountant', { ...payAcc, invTag, ...over });
    await shot(page, 'accountant-overpay'); await page.keyboard.press('Escape');
    await page.goto(`${BASE}/invoices`, { waitUntil: 'networkidle' });
    log('D1.11 invoice controls as accountant', await page.evaluate(() => ({ btns: [...document.querySelectorAll('main button')].map(b => (b.getAttribute('aria-label') || b.textContent.trim())).filter(t => /payment|void|record/i.test(t)).slice(0, 6), transition: document.querySelectorAll('[data-business-action="transition"]').length })));
    await c.close();
  },
};
const only = process.argv.slice(2);
for (const [name, fn] of Object.entries(sections)) { if (only.length && !only.includes(name)) continue; try { await fn(); } catch (e) { log(`EXCEPTION in ${name}`, { message: String(e?.message ?? e).slice(0, 400) }); } }
await browser.close();
log('D4.6 console/page errors', { consoleErrors: Object.values(out.console).reduce((n, a) => n + a.length, 0), pageErrors: Object.values(out.errors).reduce((n, a) => n + a.length, 0), sample: Object.entries(out.console).slice(0, 4).map(([u, a]) => `${new URL(u).pathname}: ${a[0]}`) });
fs.writeFileSync('/tmp/j31/probe/ui-results2.json', JSON.stringify(out, null, 1));
