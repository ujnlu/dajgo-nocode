import { chromium } from '/home/ubuntu/lhs/dajago/dajgo-app-template/assets/manus-web-dev/node_modules/playwright-core/index.mjs';
import { writeFileSync } from 'node:fs';
const BASE = process.env.URL; const CHROME = process.env.CHROME;
const results = []; const say = (ok, name, detail='') => { results.push({ok,name,detail}); console.log(`${ok?'PASS':'FAIL'} ${name}${detail?' — '+String(detail).slice(0,220):''}`); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const errors = [];
async function login(who) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } }); const page = await context.newPage();
  page.on('pageerror', e => errors.push(`${who}: ${e}`)); page.on('console', m => { if (m.type()==='error') errors.push(`${who} console: ${m.text().slice(0,140)}`); });
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.fill('input[name=identifier]', who); await page.fill('input[name=passcode]', 'EvalOnly!2026');
  await page.click('button[type=submit]'); await page.waitForURL(u => !String(u).includes('/login'), { timeout: 15000 }).catch(()=>{}); await wait(2500);
  return { page, context };
}
const mainText = async page => (await page.textContent('main')).replace(/\s+/g,' ');
const toasts = async page => (await page.locator('[role=status], [role=alert], [data-sonner-toast]').allTextContents().catch(()=>[])).join(' | ');
const rowOf = (page, text) => page.locator('main tbody tr', { hasText: text }).first();
const rowCount = async page => page.locator('main tbody tr').count();
async function acceptConfirm(page) { if (await page.locator('[data-confirm-accept]').count()) { await page.click('[data-confirm-accept]'); await wait(1200); } }
async function pressRowButton(page, rowText, label) {
  await page.keyboard.press('Escape').catch(()=>{}); await wait(300);
  const search = page.locator('main input[type=search]').first(); if (await search.count()) { await search.fill(rowText); await wait(900); }
  const button = rowOf(page, rowText).locator(`button:has-text("${label}")`).first();
  if (!(await button.count())) return false;
  await button.click(); await wait(900); await acceptConfirm(page);
  const dlg = page.locator('[role=dialog]');
  if (await dlg.count()) {
    const numberInput = dlg.locator('select, input[type=number], [role=combobox]').first();
    if (await numberInput.count()) { const tag = await numberInput.evaluate(el => el.tagName); if (tag === 'SELECT') await numberInput.selectOption({ index: 1 }); else if (tag === 'INPUT') await numberInput.fill('2'); else { await numberInput.click(); await wait(300); const opt = page.getByRole('option').first(); if (await opt.count()) await opt.click(); } }
    const submit = dlg.locator('[data-action-intent=save], button[type=submit]').first(); if (await submit.count()) { await submit.click(); await wait(900); await acceptConfirm(page); }
  }
  await wait(1500); return true;
}
async function pickOption(page, field, label) {
  await page.locator(`[data-qa-field="${field}"][role=combobox]`).first().click(); await wait(500);
  const options = page.getByRole('option'); const n = await options.count();
  for (let i = 0; i < n; i += 1) { const t = (await options.nth(i).textContent()) ?? ''; if (!label || t.includes(label)) { await options.nth(i).click(); return t.trim(); } }
  if (n) { const t = (await options.first().textContent()) ?? ''; await options.first().click(); return t.trim(); } return null;
}
try {
  // ── admin: baseline counts
  const admin = await login('eval.role3@example.test');
  say(admin.page.url().includes('/dashboard'), 'admin lands on /dashboard', admin.page.url());
  await admin.page.goto(`${BASE}/payment-requests`, { waitUntil: 'networkidle' }); await wait(1000);
  const adminRequests = await rowCount(admin.page);
  await admin.page.goto(`${BASE}/platform-fees`, { waitUntil: 'networkidle' }); await wait(800);
  say((await mainText(admin.page)).includes('费率'), 'admin sees platform fees');
  // ── tenant
  const tenant = await login('eval.role2@example.test');
  say(tenant.page.url().includes('/dashboard'), 'tenant lands on /dashboard', tenant.page.url());
  await tenant.page.goto(`${BASE}/payment-requests`, { waitUntil: 'networkidle' }); await wait(1000);
  const tenantRequests = await rowCount(tenant.page);
  say(tenantRequests > 0 && tenantRequests < adminRequests, 'tenant sees only their own tenant requests', `tenant=${tenantRequests} admin=${adminRequests}`);
  // tenant creates a request
  await tenant.page.goto(`${BASE}/payment-requests`, { waitUntil: 'networkidle' }); await wait(800);
  const numbersBefore = new Set((await mainText(tenant.page)).match(/PR-\d{6}-\d{4}/g) ?? []);
  await tenant.page.locator('main button', { hasText: /^新建$/ }).first().click(); await wait(900);
  const fields = await tenant.page.locator('[data-qa-field]').evaluateAll(els => els.map(e => e.getAttribute('data-qa-field')));
  say(!fields.includes('tenant'), 'tenant form does not ask which tenant (bound to the signed-in tenant)', fields.join(','));
  const pickedPayer = await pickOption(tenant.page, 'payer', '严子涵');
  await pickOption(tenant.page, 'requestType', '普通');
  await tenant.page.fill('input[name=amount]', '149.9'); await tenant.page.fill('input[name=dueDate]', '2026-09-30');
  await tenant.page.fill('input[name=description]', '探针：9 月服务费').catch(()=>{});
  await tenant.page.click('[data-action-intent="save"]'); await wait(2000); await acceptConfirm(tenant.page);
  const t = await toasts(tenant.page);
  await tenant.page.goto(`${BASE}/payment-requests`, { waitUntil: 'networkidle' }); await wait(1200);
  const numbersAfter = (await mainText(tenant.page)).match(/PR-\d{6}-\d{4}/g) ?? [];
  const newNo = numbersAfter.find(n => !numbersBefore.has(n));
  const created = newNo ? rowOf(tenant.page, newNo) : tenant.page.locator('nothing');
  const createdText = newNo ? (await created.textContent().catch(()=>'')).replace(/\s+/g,' ') : '';
  say(Boolean(newNo) && /待支付/.test(createdText) && /149\.9|149,9/.test(createdText), 'tenant creates a payment request (auto number, 待支付, €149.90)', createdText.slice(0,140) || t);
  await created.locator('button:has-text("查看")').first().click().catch(()=>{}); await wait(900);
  await wait(1200);
  const detail = (await tenant.page.locator('[data-record-detail]').first().textContent().catch(()=>'')).replace(/\s+/g,' ');
  say(/token/.test(detail) && /[0-9a-f]{24}/.test(detail) && /失效/.test(detail), 'request detail shows the 7-day pay-link token and expiry', detail.match(/token[^|]{0,80}/)?.[0]);
  await tenant.page.keyboard.press('Escape'); await wait(400);
  await tenant.page.goto(`${BASE}/notifications`, { waitUntil: 'networkidle' }); await wait(1000);
  const tn = await mainText(tenant.page);
  say(newNo ? (tn.match(new RegExp(newNo, 'g')) ?? []).length >= 2 : false, 'creating a request sent the payer an email and an SMS notification', newNo);
  // ── payer
  const payer = await login('eval.role1@example.test');
  say(payer.page.url().includes('/dashboard'), 'payer lands on /dashboard', payer.page.url());
  await payer.page.goto(`${BASE}/payment-requests`, { waitUntil: 'networkidle' }); await wait(1000);
  const payerRequests = await rowCount(payer.page);
  say(payerRequests > 0 && payerRequests < adminRequests, 'payer sees only their own requests (fewer than admin)', `payer=${payerRequests} admin=${adminRequests}`);
  const listText = await mainText(payer.page);
  const pendingNo = newNo;
  say(Boolean(pendingNo) && new RegExp(`${pendingNo}[^|]{0,120}待支付`).test(listText), 'payer sees the request the tenant just created, as 待支付', pendingNo ?? listText.slice(0,120));
  // wallet sources for this payer
  await payer.page.goto(`${BASE}/payment-sources`, { waitUntil: 'networkidle' }); await wait(1000);
  const sourcesText = await mainText(payer.page);
  say((await rowCount(payer.page)) > 0 && /优先级/.test(sourcesText), 'payer sees their wallet sources with priorities', sourcesText.slice(0,120));
  // pay
  await payer.page.goto(`${BASE}/payment-requests`, { waitUntil: 'networkidle' }); await wait(800);
  say(await pressRowButton(payer.page, pendingNo, '确认并支付'), 'payer presses 确认并支付 on the pending request');
  await payer.page.goto(`${BASE}/payment-requests`, { waitUntil: 'networkidle' }); await wait(1200);
  await payer.page.locator('main input[type=search]').first().fill(pendingNo).catch(()=>{}); await wait(900);
  const paidRow = (await rowOf(payer.page, pendingNo).textContent()).replace(/\s+/g,' ');
  const paid = /已支付/.test(paidRow); const failed = /未支付/.test(paidRow);
  say(paid || failed, 'wallet attempt resolved the request to 已支付 or 未支付 (not stuck in 支付中)', paidRow.slice(0,160));
  if (failed) {
    // all sources failed → re-validate a source and retry
    await payer.page.goto(`${BASE}/payment-sources`, { waitUntil: 'networkidle' }); await wait(800);
    const dead = payer.page.locator('main tbody tr', { hasText: '失效' }).first();
    if (await dead.count()) { const lbl = (await dead.textContent()).slice(0,20); await pressRowButton(payer.page, lbl, '重新验证'); }
    await payer.page.goto(`${BASE}/payment-requests`, { waitUntil: 'networkidle' }); await wait(800);
    await pressRowButton(payer.page, pendingNo, '手动重试支付');
    await payer.page.goto(`${BASE}/payment-requests`, { waitUntil: 'networkidle' }); await wait(1200);
    await payer.page.locator('main input[type=search]').first().fill(pendingNo).catch(()=>{}); await wait(900);
    const retried = (await rowOf(payer.page, pendingNo).textContent()).replace(/\s+/g,' ');
    say(/已支付/.test(retried), 'after re-validating a source, manual retry pays the request', retried.slice(0,160));
  }
  // receipt / history
  await payer.page.goto(`${BASE}/payment-records`, { waitUntil: 'networkidle' }); await wait(1200);
  const hist = await mainText(payer.page);
  say(hist.includes(pendingNo) && /payout/.test(hist), 'history shows the receipt row with payout date', hist.match(new RegExp(`[^|]{0,60}${pendingNo}[^|]{0,120}`))?.[0]);
  say(/导出 CSV/.test(hist) && /导出 Excel/.test(hist), 'history offers CSV/Excel export');
  await payer.page.goto(`${BASE}/payment-calendar`, { waitUntil: 'networkidle' }); await wait(1200);
  say(/月|周|年|日历/.test(await mainText(payer.page)), 'payment calendar view renders');
  // notifications
  await payer.page.goto(`${BASE}/notifications`, { waitUntil: 'networkidle' }); await wait(1000);
  const notes = await mainText(payer.page);
  say(notes.includes(pendingNo) && /收据|支付失败/.test(notes), 'payer received a notification for the payment outcome', notes.match(new RegExp(`[^|]{0,80}${pendingNo}[^|]{0,60}`))?.[0]);
  // close account (delayed) → tenant notified
  await payer.page.goto(`${BASE}/payers`, { waitUntil: 'networkidle' }); await wait(1000);
  const me = (await payer.page.locator('main tbody tr').first().textContent()).replace(/\s+/g,' ');
  const myName = (await payer.page.locator('main tbody tr').first().locator('button[aria-label^="查看"]').getAttribute('aria-label').catch(()=>''))?.split('· ')[1]?.trim() ?? me.slice(0,6);
  say((await rowCount(payer.page)) === 1, 'payer account page shows only their own account', me.slice(0,100));
  if (/待关闭/.test(me)) { await pressRowButton(payer.page, myName, '撤销关闭申请'); await payer.page.goto(`${BASE}/payers`, { waitUntil: 'networkidle' }); await wait(900); }
  say(await pressRowButton(payer.page, myName, '延迟关闭账户'), 'payer can request delayed account closure (months required)');
  await payer.page.goto(`${BASE}/payers`, { waitUntil: 'networkidle' }); await wait(1000);
  const afterClose = (await payer.page.locator('main tbody tr').first().textContent()).replace(/\s+/g,' ');
  say(/待关闭/.test(afterClose), 'account reads 待关闭 after the request', afterClose.slice(0,120));
  await tenant.page.goto(`${BASE}/notifications`, { waitUntil: 'networkidle' }); await wait(1000);
  say(/关闭账户/.test(await mainText(tenant.page)), 'tenant was notified about the payer closing the account');
  // mobile
  const mobile = await payer.context.newPage(); await mobile.setViewportSize({ width: 390, height: 844 });
  for (const route of ['/dashboard','/payment-requests','/payment-records','/payment-sources']) {
    await mobile.goto(`${BASE}${route}`, { waitUntil: 'networkidle' }); await wait(900);
    const over = await mobile.evaluate(() => document.scrollingElement.scrollWidth - window.innerWidth);
    say(over <= 1, `no horizontal overflow at 390px on ${route}`, `overflow=${over}px`);
  }
} catch (error) { say(false, 'probe crashed', String(error.message ?? error).replace(/\s+/g,' ').slice(0,500)); }
say(errors.length === 0, 'no pageerror / console error across the three roles', errors.slice(0,3).join(' | '));
await browser.close();
console.log(`\n${results.filter(r=>r.ok).length}/${results.length} PASS`);
writeFileSync(new URL('./probe-results.json', import.meta.url), JSON.stringify(results, null, 1));
