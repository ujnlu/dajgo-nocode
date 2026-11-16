import { chromium } from '/home/ubuntu/lhs/dajago/dajgo-app-template/assets/manus-web-dev/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
const url = process.argv[2]; const shots = '/tmp/jt-fable-porter/shots';
const browser = await chromium.launch(); const out = {};
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } }); const page = await ctx.newPage();
const errors = []; page.on('pageerror', e => errors.push('page: ' + String(e).slice(0, 120))); page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 120)); });
const text = async () => (await page.evaluate(() => (document.querySelector('main') || document.body).innerText.replace(/\s+/g, ' '))).slice(0, 600);
const visit = async (path, name, ms = 1200) => { await page.goto(url + path, { waitUntil: 'networkidle' }); await page.waitForTimeout(ms); await page.screenshot({ path: `${shots}/${name}.png` }); return await text(); };
const login = async (id) => { await page.goto(url + '/login', { waitUntil: 'networkidle' }); await page.fill('#eval-identifier', id); await page.fill('#eval-passcode', 'EvalOnly!2026'); await page.click('button[type=submit]'); await page.waitForTimeout(1500); return page.url(); };
await page.goto(url + '/bookings', { waitUntil: 'networkidle' }); await page.waitForTimeout(600);
out.anonymous = { url: page.url(), rows: await page.locator('[data-record-id]').count() };
out.landed = await login('eval.role1@example.test');
out.dashboard = await visit('/dashboard', 'dashboard');
out.dashboardBlocks = await page.evaluate(() => [...document.querySelectorAll('h2,h3')].map(h => h.innerText.trim()).filter(Boolean).slice(0, 20));
out.properties = (await visit('/properties', 'properties')).slice(0, 400);
out.bookings = (await visit('/bookings', 'bookings')).slice(0, 500);
out.bookingButtons = await page.evaluate(() => [...document.querySelectorAll('main button, main a')].map(b => b.innerText.trim()).filter(t => t && t.length < 20).slice(0, 30));
out.exportCap = await page.evaluate(() => [...document.querySelectorAll('[data-export-capability]')].map(e => e.getAttribute('data-export-capability')));
// create a booking through the UI
const createBtn = page.locator('main button', { hasText: /新建|新增|添加|创建/ }).first();
if (await createBtn.count()) { await createBtn.click(); await page.waitForTimeout(900); await page.screenshot({ path: `${shots}/booking-form.png` }); out.bookingFormFields = await page.evaluate(() => [...document.querySelectorAll('[role=dialog] label, form label')].map(l => l.innerText.trim()).filter(Boolean).slice(0, 30)); await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
out.cleaning = (await visit('/cleaning', 'cleaning-board')).slice(0, 500);
out.cleaningColumns = await page.evaluate(() => [...document.querySelectorAll('[data-kanban-column],[data-board-column]')].map(c => c.getAttribute('data-kanban-column') || c.getAttribute('data-board-column')));
out.partners = (await visit('/partners', 'partners')).slice(0, 400);
out.pnl = (await visit('/pnl', 'pnl')).slice(0, 700);
out.pnlControls = await page.evaluate(() => [...document.querySelectorAll('main select, main input, main button')].map(e => (e.id || e.innerText || e.getAttribute('aria-label') || '').trim()).filter(Boolean).slice(0, 12));
out.chart = (await visit('/revenue-chart', 'revenue-chart')).slice(0, 400);
out.chartSvgs = await page.locator('main svg').count();
out.costs = (await visit('/operating-costs', 'operating-costs')).slice(0, 300);
out.documents = (await visit('/documents', 'documents')).slice(0, 300);
out.channels = (await visit('/channels', 'channels')).slice(0, 300);
out.team = (await visit('/team', 'team')).slice(0, 300);
// detail dialog on a booking: transitions + document
await page.goto(url + '/bookings', { waitUntil: 'networkidle' }); await page.waitForTimeout(1000);
const firstRow = page.locator('[data-record-id]').first(); if (await firstRow.count()) { await firstRow.click(); await page.waitForTimeout(900); await page.screenshot({ path: `${shots}/booking-detail.png` }); out.bookingDetailButtons = await page.evaluate(() => [...document.querySelectorAll('[role=dialog] button')].map(b => b.innerText.trim()).filter(Boolean).slice(0, 20)); await page.keyboard.press('Escape'); }
out.errors = errors.slice(0, 8);
// investor + cleaner
const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 } }); const p2 = await ctx2.newPage();
await p2.goto(url + '/login', { waitUntil: 'networkidle' }); await p2.fill('#eval-identifier', 'eval.investor@example.test'); await p2.fill('#eval-passcode', 'EvalOnly!2026'); await p2.click('button[type=submit]'); await p2.waitForTimeout(1500);
out.investorNav = await p2.evaluate(() => [...document.querySelectorAll('nav a, aside a')].map(a => a.innerText.trim()).filter(Boolean).slice(0, 20));
await p2.goto(url + '/bookings', { waitUntil: 'networkidle' }); await p2.waitForTimeout(900);
out.investorBookingButtons = await p2.evaluate(() => [...document.querySelectorAll('main button')].map(b => b.innerText.trim()).filter(t => /新建|新增|添加|创建|删除/.test(t)).slice(0, 8));
await p2.goto(url + '/team', { waitUntil: 'networkidle' }); await p2.waitForTimeout(900); out.investorTeam = (await p2.evaluate(() => (document.querySelector('main') || document.body).innerText.replace(/\s+/g, ' '))).slice(0, 200);
// mobile
const ctx3 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true }); const p3 = await ctx3.newPage();
await p3.goto(url + '/login', { waitUntil: 'networkidle' }); await p3.fill('#eval-identifier', 'eval.role1@example.test'); await p3.fill('#eval-passcode', 'EvalOnly!2026'); await p3.click('button[type=submit]'); await p3.waitForTimeout(1500);
for (const [path, name] of [['/dashboard', 'm-dashboard'], ['/bookings', 'm-bookings'], ['/pnl', 'm-pnl'], ['/cleaning', 'm-cleaning']]) { await p3.goto(url + path, { waitUntil: 'networkidle' }); await p3.waitForTimeout(1000); await p3.screenshot({ path: `${shots}/${name}.png`, fullPage: false }); }
out.mobileOverflow = await p3.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
await browser.close(); fs.writeFileSync('/tmp/jt-fable-porter/score-probe.json', JSON.stringify(out, null, 1)); console.log(JSON.stringify(out, null, 1).slice(0, 7000));
