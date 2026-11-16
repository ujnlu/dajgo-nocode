import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/home/ubuntu/lhs/dajago/wt-justice-r14/no-code/dajgo-nocode/package.json');
const { chromium } = require('playwright-core');
const BASE = 'http://127.0.0.1:4323';
const out = { steps: [], console: {}, errors: {} };
const log = (name, detail) => { out.steps.push({ name, ...detail }); console.log(`- ${name}: ${JSON.stringify(detail).slice(0, 420)}`); };
const browser = await chromium.launch({ executablePath: '/home/ubuntu/.cache/ms-playwright/chromium-1187/chrome-linux/chrome', headless: true });
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
fs.writeFileSync('/tmp/j31/probe/photo.png', PNG);
async function ctx(viewport) {
  const c = await browser.newContext({ viewport, deviceScaleFactor: 1, ...(viewport.width < 500 ? { isMobile: true, hasTouch: true } : {}) });
  const page = await c.newPage();
  page.on('console', msg => { if (msg.type() === 'error') { (out.console[page.url()] ??= []).push(msg.text().slice(0, 200)); } });
  page.on('pageerror', err => { (out.errors[page.url()] ??= []).push(String(err).slice(0, 200)); });
  page.on('dialog', async d => { log('NATIVE DIALOG', { type: d.type(), message: d.message() }); await d.dismiss(); });
  return { c, page };
}
async function signIn(page, n) {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  const ready = await page.locator('[data-eval-signin="ready"]').count();
  await page.fill('#eval-identifier', `eval.role${n}@example.test`);
  await page.fill('input[name="passcode"]', 'EvalOnly!2026');
  await Promise.all([page.waitForURL(u => !/login|sign-in/.test(u.toString()), { timeout: 15000 }).catch(() => {}), page.click('button[type="submit"]')]);
  await page.waitForLoadState('networkidle');
  return { ready, landed: new URL(page.url()).pathname };
}
const role = page => page.locator('[data-role-switcher]').first().getAttribute('data-active-role').catch(() => null);
const overflow = page => page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth, overflow: document.documentElement.scrollWidth > window.innerWidth + 1 }));
const hasDenied = page => page.evaluate(() => ({ routeDenied: !!document.querySelector('[data-route-denied]'), readDenied: !!document.querySelector('[data-read-denied]'), errorBoundary: !!document.querySelector('[data-error-boundary]'), h1: document.querySelector('h1')?.textContent?.trim().slice(0, 60), bodyText: document.body.innerText.length }));
const shot = (page, name) => page.screenshot({ path: `/tmp/j31/probe/shots/${name}.png`, fullPage: false }).catch(() => {});
const ROUTES = ['/dashboard','/market','/projects','/boq','/quotations','/change-orders','/purchase-orders','/deliveries','/invoices','/payments','/suppliers','/sprints','/timeline','/feed','/organizations','/wbs','/library-sync','/progress-board','/card-feed','/marketplace','/library','/contacts','/audit'];
try {
  // ---- D5.3: all six accounts
  for (const n of [1,2,3,4,5,6]) {
    const { c, page } = await ctx({ width: 1280, height: 800 });
    const s = await signIn(page, n);
    const r0 = await role(page);
    await page.reload({ waitUntil: 'networkidle' });
    const r1 = await role(page);
    const nav = await page.evaluate(() => [...document.querySelectorAll('nav a, aside a')].map(a => a.textContent?.trim()).filter(Boolean));
    const denied = n === 2 ? '/invoices' : n === 6 ? '/boq' : n === 3 ? '/boq' : n === 1 ? '/audit' : n === 4 ? '/payments' : '/audit';
    await page.goto(`${BASE}${denied}`, { waitUntil: 'networkidle' });
    const d = await hasDenied(page);
    log(`D5.3 role${n}`, { signInReady: s.ready, landed: s.landed, roleAfterSignIn: r0, roleAfterReload: r1, navCount: nav.length, nav: nav.slice(0, 30).join(' | ').slice(0, 300), deniedRoute: denied, denied: d });
    if (n === 1) await shot(page, 'contractor-denied-audit');
    await c.close();
  }
  // ---- admin desktop sweep: every route, console errors, overflow, screenshots
  {
    const { c, page } = await ctx({ width: 1280, height: 800 });
    await signIn(page, 5);
    const sweep = [];
    for (const r of ROUTES) {
      await page.goto(`${BASE}${r}`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(300);
      const d = await hasDenied(page); const o = await overflow(page);
      const rows = await page.evaluate(() => document.querySelectorAll('table tbody tr, [data-market-card], [data-feed-card], [data-scope-row], [data-gantt-row], article').length);
      sweep.push({ r, h1: d.h1, rows, overflow: o.overflow, errorBoundary: d.errorBoundary, routeDenied: d.routeDenied });
      await shot(page, `admin-desktop${r.replace(/\//g,'_')}`);
    }
    log('D1.20/D4.6 admin desktop sweep', { pages: sweep.length, withRows: sweep.filter(s => s.rows > 0).length, overflow: sweep.filter(s => s.overflow).map(s => s.r), errorBoundary: sweep.filter(s => s.errorBoundary).map(s => s.r), denied: sweep.filter(s => s.routeDenied).map(s => s.r), h1s: sweep.map(s => `${s.r}:${s.h1}:${s.rows}`).join(' ; ').slice(0, 900) });
    // D8.5 measurements on dashboard/boq
    for (const r of ['/dashboard','/boq','/deliveries']) {
      await page.goto(`${BASE}${r}`, { waitUntil: 'networkidle' });
      const mm = await page.evaluate(() => {
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); const sizes = {}; let n;
        while ((n = walker.nextNode())) { const t = n.textContent.trim(); if (!t || t.length < 2) continue; const el = n.parentElement; const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') continue; const rect = el.getBoundingClientRect(); if (rect.width === 0) continue; const px = Math.round(parseFloat(cs.fontSize)); sizes[px] = (sizes[px] ?? 0) + 1; }
        const btns = [...document.querySelectorAll('button, a[href]')].filter(b => b.getBoundingClientRect().width > 0).map(b => b.getBoundingClientRect().height);
        const small = btns.filter(h => h < 32).length;
        const cells = [...document.querySelectorAll('td')].slice(0, 5).map(td => getComputedStyle(td).paddingLeft);
        const first = document.querySelector('main button, main a[href]'); first?.focus(); const cs = first ? getComputedStyle(first) : null;
        return { sizes, buttons: btns.length, under32: small, cellPadding: cells, focusOutline: cs ? `${cs.outlineStyle} ${cs.outlineWidth} ${cs.boxShadow.slice(0,60)}` : null };
      });
      log(`D8.5 measure ${r}`, mm);
    }
    // D2.3 quotations: edit dialog + summary
    await page.goto(`${BASE}/quotations`, { waitUntil: 'networkidle' });
    const qEdit = page.locator('button[aria-label*="Edit"], button[aria-label*="edit"]').first();
    const qEditCount = await page.locator('button[aria-label*="Edit"], button[aria-label*="edit"]').count();
    const summary = await page.evaluate(() => document.body.innerText.match(/(Total|Sum|Average|Count)[^\n]{0,60}/g)?.slice(0, 5));
    const charts = await page.evaluate(() => document.querySelectorAll('svg.recharts-surface, .recharts-wrapper, canvas').length);
    log('D2.3 quotations page', { editButtons: qEditCount, summary, charts });
    await page.goto(`${BASE}/dashboard`, { waitUntil: 'networkidle' });
    const dashCharts = await page.evaluate(() => ({ charts: document.querySelectorAll('svg.recharts-surface, .recharts-wrapper').length, tiles: document.querySelectorAll('[data-metric], .tabular-nums').length, text: document.body.innerText.slice(0, 600) }));
    log('D2.3/D8 dashboard', dashCharts);
    // D2.2 timeline filters
    await page.goto(`${BASE}/timeline`, { waitUntil: 'networkidle' });
    const tl = await page.evaluate(() => ({ selects: [...document.querySelectorAll('main select')].map(s => s.getAttribute('aria-label') || s.name || s.id).slice(0, 8), buttons: [...document.querySelectorAll('main button')].map(b => b.textContent.trim()).filter(Boolean).slice(0, 20), inputs: [...document.querySelectorAll('main input')].map(i => i.getAttribute('aria-label') || i.placeholder || i.type).slice(0, 8), rows: document.querySelectorAll('main li, main article, main tr').length }));
    log('D2.2 timeline controls', tl);
    const filterSel = page.locator('main select').first();
    if (await filterSel.count()) { const before = await page.evaluate(() => document.querySelector('main').innerText.length); const opts = await filterSel.locator('option').allTextContents(); if (opts.length > 1) { await filterSel.selectOption({ index: 1 }); await page.waitForTimeout(400); const after = await page.evaluate(() => document.querySelector('main').innerText.length); log('D2.2 timeline filter effect', { option: opts[1], before, after, changed: before !== after }); } }
    // D4.4 payments controls for admin vs accountant
    await page.goto(`${BASE}/payments`, { waitUntil: 'networkidle' });
    const payAdmin = await page.evaluate(() => ({ edit: document.querySelectorAll('button[aria-label*="Edit"], [data-business-action="update"]').length, del: document.querySelectorAll('button[aria-label*="Delete"], [data-business-action="delete"]').length }));
    log('D4.4 payments controls as admin', payAdmin);
    // D5.2 XSS render check: create via API then view
    await c.close();
  }
  // ---- contractor: wbs + library-sync + boq edit UI + xss rendering
  {
    const { c, page } = await ctx({ width: 1280, height: 800 });
    await signIn(page, 1);
    await page.goto(`${BASE}/wbs`, { waitUntil: 'networkidle' });
    const wbs0 = await page.evaluate(() => ({ rows: document.querySelectorAll('[data-scope-row]').length, depths: [...document.querySelectorAll('[data-scope-row]')].map(r => r.getAttribute('data-depth')).join(''), rolled: [...document.querySelectorAll('[data-rolled-up]')].slice(0, 4).map(e => e.textContent), expanders: document.querySelectorAll('[aria-expanded]').length }));
    await page.selectOption('select[aria-label="Parent scope"]', { label: (await page.locator('select[aria-label="Parent scope"] option').allTextContents()).find(t => t.includes('SN-0002')) });
    await page.fill('input[aria-label="Scope name"]', 'J31Q child scope');
    await page.click('[data-add-scope]'); await page.waitForTimeout(800);
    const wbs1 = await page.evaluate(() => ({ rows: document.querySelectorAll('[data-scope-row]').length, notice: document.querySelector('[role="status"]')?.textContent, newRow: [...document.querySelectorAll('[data-scope-row]')].find(r => r.textContent.includes('J31Q'))?.getAttribute('data-depth') }));
    await page.reload({ waitUntil: 'networkidle' });
    const wbs2 = await page.evaluate(() => ({ persisted: !!([...document.querySelectorAll('[data-scope-row]')].find(r => r.textContent.includes('J31Q'))) }));
    const exp = page.locator('[aria-expanded="true"]').first(); if (await exp.count()) { await exp.click(); await page.waitForTimeout(200); }
    const wbs3 = await page.evaluate(() => ({ rowsAfterCollapse: document.querySelectorAll('[data-scope-row]').length }));
    log('D1.2 wbs page', { ...wbs0, afterAdd: wbs1, ...wbs2, ...wbs3 });
    await shot(page, 'contractor-wbs');
    await page.goto(`${BASE}/library-sync`, { waitUntil: 'networkidle' });
    const ls0 = await page.evaluate(() => ({ libraryRows: document.querySelectorAll('[data-library-rows] tr').length, plRows: document.querySelectorAll('[data-pl-row]').length, diffs: [...document.querySelectorAll('[data-difference]')].map(e => e.textContent.trim()).filter(t => t !== '—').slice(0, 3), saveBackButtons: document.querySelectorAll('[data-save-back]').length }));
    const boxes = page.locator('[data-library-rows] input[type="checkbox"]'); await boxes.nth(0).check(); await boxes.nth(1).check();
    await page.click('[data-run-import]'); await page.waitForTimeout(1200);
    const ls1 = await page.evaluate(() => ({ notice: document.querySelector('[role="status"]')?.textContent, plRows: document.querySelectorAll('[data-pl-row]').length }));
    await page.click('[data-toggle-diff]'); await page.waitForTimeout(200);
    const ls2 = await page.evaluate(() => ({ diffOnlyRows: document.querySelectorAll('[data-pl-row]').length }));
    const sb = page.locator('[data-save-back]').first(); const sbLabel = await sb.getAttribute('aria-label'); await sb.click(); await page.waitForTimeout(800);
    const ls3 = await page.evaluate(() => ({ notice: document.querySelector('[role="status"]')?.textContent, diffOnlyRowsAfter: document.querySelectorAll('[data-pl-row]').length }));
    log('D1.4/D1.5 library-sync page', { ...ls0, import: ls1, diffOnly: ls2, saveBack: { label: sbLabel, ...ls3 }, confirmDialogSeen: await page.locator('[data-confirm-dialog]').count() });
    await shot(page, 'contractor-library-sync');
    // BOQ edit via UI on a locked seeded row (BI-0001 locked=true): try changing quantity
    await page.goto(`${BASE}/boq`, { waitUntil: 'networkidle' });
    const editBtn = page.locator('button[aria-label*="Edit"]').first(); const editLabel = await editBtn.getAttribute('aria-label');
    await editBtn.click(); await page.waitForSelector('[data-view="EntityForm"]', { timeout: 8000 });
    const qf = page.locator('[data-view="EntityForm"] [data-qa-field="quantityQuoted"]'); const before = await qf.inputValue();
    await qf.fill(String(Number(before) + 1)); await page.click('[data-view="EntityForm"] button[type="submit"]'); await page.waitForTimeout(1200);
    const boqEdit = await page.evaluate(() => ({ rejected: !!document.querySelector('[data-form-rejected="true"]'), alert: [...document.querySelectorAll('[role="alert"], [data-form-error], .text-destructive')].map(e => e.textContent.trim()).filter(Boolean).slice(0, 3), dialogOpen: !!document.querySelector('[role="dialog"]') }));
    log('D1.7 UI edit quantity on locked BI-0001', { editLabel, before, ...boqEdit });
    await shot(page, 'contractor-boq-locked-edit');
    await page.keyboard.press('Escape');
    await c.close();
  }
  // ---- pm: card-feed + progress-board + quotation approve UI
  {
    const { c, page } = await ctx({ width: 1280, height: 800 });
    await signIn(page, 4);
    await page.goto(`${BASE}/card-feed`, { waitUntil: 'networkidle' });
    const cf0 = await page.evaluate(() => ({ cards: document.querySelectorAll('[data-feed-card]').length, states: [...document.querySelectorAll('[data-feed-card]')].map(e => e.getAttribute('data-read-state')), buttons: [...document.querySelectorAll('[data-feed-card] button, [data-feed-card] a')].map(e => e.textContent.trim()).slice(0, 8), unreadBorder: !!document.querySelector('[data-feed-card][data-read-state="Unread"].border-primary\\/60') }));
    const readBtn = page.locator('[data-card-read]').first();
    if (await readBtn.count()) { await readBtn.click(); await page.waitForTimeout(800); }
    await page.click('[data-filter-all]'); await page.waitForTimeout(200);
    await page.reload({ waitUntil: 'networkidle' }); await page.click('[data-filter-all]'); await page.waitForTimeout(300);
    const cf1 = await page.evaluate(() => ({ statesAfterReload: [...document.querySelectorAll('[data-feed-card]')].map(e => e.getAttribute('data-read-state')) }));
    const unreadBtn = page.locator('[data-card-unread]').first(); if (await unreadBtn.count()) { await unreadBtn.click(); await page.waitForTimeout(600); }
    const open = page.locator('[data-card-open]').first(); const openHref = await open.getAttribute('href'); await open.click(); await page.waitForTimeout(800);
    log('D1.13/D2.1/D2.6 card-feed as pm', { ...cf0, ...cf1, openHref, landedOn: new URL(page.url()).pathname });
    await page.goto(`${BASE}/card-feed`, { waitUntil: 'networkidle' }); await shot(page, 'pm-card-feed');
    await page.goto(`${BASE}/progress-board`, { waitUntil: 'networkidle' });
    const pb0 = await page.evaluate(() => ({ critical: document.querySelector('[data-critical-path]')?.textContent, bars: document.querySelectorAll('[data-gantt-bar]').length, criticalBars: document.querySelectorAll('[data-gantt-bar][data-critical="yes"]').length, sliders: document.querySelectorAll('[data-progress-slider]').length, values: [...document.querySelectorAll('[data-progress-value]')].map(e => e.textContent), milestoneButtons: document.querySelectorAll('[data-confirm-milestone]').length, saveDisabled: [...document.querySelectorAll('[data-save-progress]')].map(b => b.disabled) }));
    const slider = page.locator('[data-progress-slider]').nth(3);
    await slider.evaluate(el => { const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(el, '75'); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.waitForTimeout(200);
    const pb1 = await page.evaluate(() => ({ valueShown: document.querySelectorAll('[data-progress-value]')[3]?.textContent, saveEnabled: !document.querySelectorAll('[data-save-progress]')[3]?.disabled }));
    await page.locator('[data-save-progress]').nth(3).click(); await page.waitForTimeout(1000);
    const pb2 = await page.evaluate(() => ({ notice: document.querySelector('[role="status"]')?.textContent, valueAfterSave: document.querySelectorAll('[data-progress-value]')[3]?.textContent }));
    await page.reload({ waitUntil: 'networkidle' });
    const pb3 = await page.evaluate(() => ({ valueAfterReload: document.querySelectorAll('[data-progress-value]')[3]?.textContent }));
    log('D1.12/D2.8 progress-board as pm', { ...pb0, drag: pb1, save: pb2, reload: pb3 });
    await shot(page, 'pm-progress-board');
    // quotation approve via UI: find the approve control on a pending quotation
    await page.goto(`${BASE}/quotations`, { waitUntil: 'networkidle' });
    const approveCtl = await page.evaluate(() => [...document.querySelectorAll('main button, main a')].map(b => ({ t: b.textContent.trim(), a: b.getAttribute('aria-label'), act: b.getAttribute('data-business-action') })).filter(x => /approv/i.test(x.t + ' ' + (x.a ?? ''))).slice(0, 6));
    log('D1.6 quotation approve controls in UI', { approveCtl });
    await shot(page, 'pm-quotations');
    await c.close();
  }
  // ---- visitor: marketplace + market
  {
    const { c, page } = await ctx({ width: 1280, height: 800 });
    await page.goto(`${BASE}/marketplace`, { waitUntil: 'networkidle' });
    const mk0 = await page.evaluate(() => ({ cards: document.querySelectorAll('[data-market-card]').length, whatsapp: [...document.querySelectorAll('[data-whatsapp]')].map(a => a.getAttribute('href')).slice(0, 2), images: [...document.querySelectorAll('[data-market-card] img')].filter(i => i.naturalWidth > 0).length, imgTotal: document.querySelectorAll('[data-market-card] img').length, denied: !!document.querySelector('[data-route-denied], [data-read-denied]'), h1: document.querySelector('h1')?.textContent }));
    const fs_ = page.locator('[data-find-similar]').first(); if (await fs_.count()) { await fs_.click(); await page.waitForTimeout(300); }
    const mk1 = await page.evaluate(() => ({ scores: [...document.querySelectorAll('[data-visual-score]')].map(e => e.textContent.trim()), firstCard: document.querySelector('[data-market-card] h2')?.textContent, uploadControl: document.querySelectorAll('main input[type="file"]').length }));
    await page.fill('input[aria-label="Search listings"]', 'steel'); await page.waitForTimeout(200);
    const mk2 = await page.evaluate(() => ({ afterSearch: document.querySelectorAll('[data-market-card]').length }));
    log('D1.14/D2.4 marketplace as visitor', { ...mk0, similar: mk1, search: mk2 });
    await shot(page, 'visitor-marketplace');
    await page.goto(`${BASE}/market`, { waitUntil: 'networkidle' });
    const m0 = await page.evaluate(() => ({ rows: document.querySelectorAll('table tbody tr, article').length, h1: document.querySelector('h1')?.textContent, create: document.querySelectorAll('[data-business-action="create"]').length }));
    log('D1.14 public /market as visitor', m0);
    await page.goto(`${BASE}/dashboard`, { waitUntil: 'networkidle' });
    log('visitor hits /dashboard', await hasDenied(page));
    await shot(page, 'visitor-dashboard');
    await c.close();
  }
  // ---- foreman mobile 390: delivery creation with photo, overflow
  {
    const { c, page } = await ctx({ width: 390, height: 844 });
    const s = await signIn(page, 2);
    await shot(page, 'foreman-mobile-landing');
    const pages = {};
    for (const r of ['/dashboard','/deliveries','/purchase-orders','/boq','/timeline','/wbs','/progress-board','/card-feed','/marketplace','/library-sync']) { await page.goto(`${BASE}${r}`, { waitUntil: 'networkidle' }); const o = await overflow(page); const d = await hasDenied(page); pages[r] = `${o.scrollWidth}/${o.innerWidth}${o.overflow ? ' OVERFLOW' : ''}${d.routeDenied ? ' denied' : ''}${d.errorBoundary ? ' ERRBOUNDARY' : ''}`; }
    log('D2.5/D2.10 foreman mobile overflow', { landed: s.landed, pages });
    await page.goto(`${BASE}/deliveries`, { waitUntil: 'networkidle' }); await shot(page, 'foreman-mobile-deliveries');
    let steps = 0;
    const createBtn = page.locator('[data-business-action="create"]').first(); const createLabel = await createBtn.textContent();
    await createBtn.click(); steps++; await page.waitForSelector('[data-view="EntityForm"][data-mode="create"]', { timeout: 8000 });
    const fields = await page.evaluate(() => [...document.querySelectorAll('[data-view="EntityForm"] [data-qa-field]')].map(e => `${e.getAttribute('data-qa-field')}:${e.tagName.toLowerCase()}:${e.type ?? ''}`));
    const poField = page.locator('[data-view="EntityForm"] [data-qa-field="purchaseOrder"]');
    const poTag = await poField.evaluate(e => e.tagName.toLowerCase());
    if (poTag === 'select') { const opts = await poField.locator('option').allTextContents(); const pick = opts.findIndex(t => /PO-0007/.test(t)); await poField.selectOption({ index: pick > 0 ? pick : 1 }); }
    else { await poField.click(); await poField.fill('PO-0007'); await page.waitForTimeout(400); const opt = page.locator('[role="option"], [data-relation-option], li').filter({ hasText: 'PO-0007' }).first(); if (await opt.count()) await opt.click(); }
    await page.fill('[data-view="EntityForm"] [data-qa-field="quantity"]', '5');
    const dateField = page.locator('[data-view="EntityForm"] [data-qa-field="deliveredOn"]'); const dateBefore = await dateField.inputValue().catch(() => null);
    if (!dateBefore) await dateField.fill('2026-09-07').catch(() => {});
    await page.fill('[data-view="EntityForm"] [data-qa-field="receivedBy"]', 'J31Q mobile foreman');
    const photoInput = page.locator('[data-view="EntityForm"] input[type="file"]').first(); const photoCount = await page.locator('[data-view="EntityForm"] input[type="file"]').count(); const accept = await photoInput.getAttribute('accept').catch(() => null);
    if (photoCount) await photoInput.setInputFiles('/tmp/j31/probe/photo.png');
    await page.waitForTimeout(600);
    const notes = page.locator('[data-view="EntityForm"] [data-qa-field="notes"]'); if (await notes.count()) await notes.fill('J31Q mobile note');
    const submit = page.locator('[data-view="EntityForm"] button[type="submit"]'); const submitBox = await submit.boundingBox();
    await shot(page, 'foreman-mobile-delivery-form');
    await submit.click(); steps++; await page.waitForTimeout(1500);
    const after = await page.evaluate(() => ({ dialogOpen: !!document.querySelector('[role="dialog"]'), rejected: !!document.querySelector('[data-form-rejected="true"]'), alerts: [...document.querySelectorAll('[role="alert"]')].map(e => e.textContent.trim()).slice(0, 3), hasNew: document.body.innerText.includes('J31Q mobile'), rows: document.querySelectorAll('table tbody tr, article').length }));
    await page.reload({ waitUntil: 'networkidle' });
    const persisted = await page.evaluate(() => document.body.innerText.includes('J31Q mobile'));
    log('D2.5/D2.7/D1.10/D4.2 mobile delivery creation', { createLabel: createLabel?.trim(), steps: `${steps} clicks (open form, submit) + typing`, fields, poTag, dateDefault: dateBefore, photoInputs: photoCount, accept, submitHeight: submitBox?.height, after, persistedAfterReload: persisted });
    await shot(page, 'foreman-mobile-deliveries-after');
    // video rejection: try uploading a fake mp4
    fs.writeFileSync('/tmp/j31/probe/clip.mp4', Buffer.alloc(2048, 1));
    await createBtn.click(); await page.waitForSelector('[data-view="EntityForm"][data-mode="create"]');
    const pi = page.locator('[data-view="EntityForm"] input[type="file"]').first(); if (await pi.count()) { await pi.setInputFiles('/tmp/j31/probe/clip.mp4'); await page.waitForTimeout(600); }
    const vid = await page.evaluate(() => ({ alerts: [...document.querySelectorAll('[role="alert"], [data-field-alert], .text-destructive')].map(e => e.textContent.trim()).filter(Boolean).slice(0, 3) }));
    log('D1.19 video upload attempt', vid);
    await page.keyboard.press('Escape');
    // D4.7 failure path in UI: as foreman, delivery with quantity 0
    await createBtn.click(); await page.waitForSelector('[data-view="EntityForm"][data-mode="create"]');
    await page.fill('[data-view="EntityForm"] [data-qa-field="quantity"]', '0'); await page.fill('[data-view="EntityForm"] [data-qa-field="receivedBy"]', 'x');
    const pf2 = page.locator('[data-view="EntityForm"] [data-qa-field="purchaseOrder"]'); if ((await pf2.evaluate(e => e.tagName.toLowerCase())) === 'select') await pf2.selectOption({ index: 1 });
    await page.locator('[data-view="EntityForm"] button[type="submit"]').click(); await page.waitForTimeout(1000);
    const fail = await page.evaluate(() => ({ dialogOpen: !!document.querySelector('[role="dialog"]'), rejected: !!document.querySelector('[data-form-rejected="true"]'), messages: [...document.querySelectorAll('[role="alert"], [data-field-alert], .text-destructive, [aria-invalid="true"]')].map(e => (e.getAttribute('aria-invalid') ? `invalid:${e.getAttribute('data-qa-field')}` : e.textContent.trim())).filter(Boolean).slice(0, 4), validationMessage: document.querySelector('[data-qa-field="quantity"]')?.validationMessage }));
    log('D4.7 failure path: quantity 0', fail);
    await shot(page, 'foreman-mobile-delivery-invalid');
    await c.close();
  }
  // ---- accountant desktop: overpayment via UI
  {
    const { c, page } = await ctx({ width: 1280, height: 800 });
    await signIn(page, 3);
    await page.goto(`${BASE}/payments`, { waitUntil: 'networkidle' });
    const payAcc = await page.evaluate(() => ({ edit: document.querySelectorAll('button[aria-label*="Edit"], [data-business-action="update"]').length, del: document.querySelectorAll('button[aria-label*="Delete"], [data-business-action="delete"]').length, create: document.querySelectorAll('[data-business-action="create"]').length, rows: document.querySelectorAll('table tbody tr').length }));
    await page.locator('[data-business-action="create"]').first().click(); await page.waitForSelector('[data-view="EntityForm"][data-mode="create"]');
    const invField = page.locator('[data-view="EntityForm"] [data-qa-field="invoice"]'); const invTag = await invField.evaluate(e => e.tagName.toLowerCase());
    if (invTag === 'select') { const opts = await invField.locator('option').allTextContents(); const i = opts.findIndex(t => /INV-0001/.test(t)); await invField.selectOption({ index: i > 0 ? i : 1 }); }
    await page.fill('[data-view="EntityForm"] [data-qa-field="amount"]', '999999');
    const mf = page.locator('[data-view="EntityForm"] [data-qa-field="method"]'); if ((await mf.evaluate(e => e.tagName.toLowerCase())) === 'select') await mf.selectOption({ index: 1 });
    const pd = page.locator('[data-view="EntityForm"] [data-qa-field="paidOn"]'); if (!(await pd.inputValue().catch(() => ''))) await pd.fill('2026-09-07').catch(() => {});
    await page.locator('[data-view="EntityForm"] button[type="submit"]').click(); await page.waitForTimeout(1500);
    const over = await page.evaluate(() => ({ dialogOpen: !!document.querySelector('[role="dialog"]'), rejected: !!document.querySelector('[data-form-rejected="true"]'), messages: [...document.querySelectorAll('[role="alert"], [data-field-alert], .text-destructive')].map(e => e.textContent.trim()).filter(Boolean).slice(0, 4), successToast: [...document.querySelectorAll('[data-sonner-toast], [role="status"]')].map(e => e.textContent.trim()).slice(0, 3) }));
    log('D4.1/D4.7 overpayment via UI as accountant', { ...payAcc, invTag, ...over });
    await shot(page, 'accountant-overpay');
    await page.keyboard.press('Escape');
    await c.close();
  }
} catch (e) { log('EXCEPTION', { message: String(e?.stack ?? e).slice(0, 800) }); }
finally {
  await browser.close();
  const consoleTotal = Object.values(out.console).reduce((n, a) => n + a.length, 0); const errTotal = Object.values(out.errors).reduce((n, a) => n + a.length, 0);
  log('D4.6 console/page errors', { consoleErrors: consoleTotal, pageErrors: errTotal, sample: Object.entries(out.console).slice(0, 4).map(([u, a]) => `${new URL(u).pathname}: ${a[0]}`), pageErrSample: Object.entries(out.errors).slice(0, 3).map(([u, a]) => `${new URL(u).pathname}: ${a[0]}`) });
  fs.writeFileSync('/tmp/j31/probe/ui-results.json', JSON.stringify(out, null, 1));
}
