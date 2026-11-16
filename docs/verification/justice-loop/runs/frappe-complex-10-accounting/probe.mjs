import { chromium } from '/home/ubuntu/lhs/dajago/dajgo-app-template/assets/manus-web-dev/node_modules/playwright-core/index.mjs';
import { writeFileSync } from 'node:fs';
const BASE = process.env.URL; const CHROME = process.env.CHROME;
const results = []; const say = (ok, name, detail='') => { results.push({ok,name,detail}); console.log(`${ok?'PASS':'FAIL'} ${name}${detail?' — '+String(detail).slice(0,220):''}`); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await context.newPage();
const errors = []; page.on('pageerror', e => errors.push(String(e))); page.on('console', m => { if (m.type()==='error') errors.push('console: '+m.text().slice(0,160)); });
const mainText = async () => (await page.textContent('main')).replace(/\s+/g,' ');
const toasts = async () => (await page.locator('[role=status], [role=alert], [data-sonner-toast]').allTextContents().catch(()=>[])).join(' | ');
const money = s => Number(String(s).replace(/[^\d.-]/g,'')) || 0;
const rowOf = text => page.locator('main tbody tr', { hasText: text }).first();
async function narrowTo(text) { const search = page.locator('main input[type=search]').first(); if (await search.count()) { await search.fill(text); await wait(900); } }
async function cellsOf(rowText) { return (await rowOf(rowText).locator('td').allTextContents()).map(t => t.trim()); }
async function pickOption(field, label) {
  await page.locator(`[data-qa-field="${field}"][role=combobox]`).first().click(); await wait(500);
  const options = page.getByRole('option'); const n = await options.count();
  for (let i = 0; i < n; i += 1) { const t = (await options.nth(i).textContent()) ?? ''; if (t.includes(label)) { await options.nth(i).click(); return t.trim(); } }
  if (n) { const t = (await options.first().textContent()) ?? ''; await options.first().click(); return t.trim(); }
  return null;
}
async function acceptConfirm() { if (await page.locator('[data-confirm-accept]').count()) { await page.click('[data-confirm-accept]'); await wait(1200); } }
async function pressRowButton(rowText, label) {
  // 详情对话框可能还开着(建行之后),它的遮罩会挡住列表行;先回到列表页。
  await page.keyboard.press('Escape').catch(()=>{}); await wait(300);
  await page.goto(`${BASE}/journal-entries`, { waitUntil: 'networkidle' }); await wait(900);
  await narrowTo(rowText);
  const button = rowOf(rowText).locator(`button:has-text("${label}")`).first();
  if (!(await button.count())) return false;
  await button.click(); await wait(900); await acceptConfirm();
  const submit = page.locator('[role=dialog] [data-action-intent=save], [role=dialog] button[type=submit]').first();
  if (await submit.count()) { await submit.click(); await wait(900); await acceptConfirm(); }
  await wait(1200); return true;
}
async function addLineFromDetail(entryMemo, account, debit, credit, description) {
  await page.goto(`${BASE}/journal-entries`, { waitUntil: 'networkidle' }); await wait(900);
  await narrowTo(entryMemo); await rowOf(entryMemo).locator('button:has-text("查看")').first().click(); await wait(900);
  await page.locator('[role=dialog] button:has-text("新建 · 分录行")').first().click(); await wait(900);
  await page.fill('input[name=description]', description);
  const picked = await pickOption('account', account);
  await page.fill('input[name=debit]', String(debit)); await page.fill('input[name=credit]', String(credit));
  await page.click('[data-action-intent="save"]'); await wait(1500); await acceptConfirm(); await wait(800);
  const t = await toasts();
  return { picked, ok: /已新增|已提交/.test(t) && !/必填|失败|错误/.test(t), toast: t };
}
try {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.fill('input[name=identifier]', 'eval.role1@example.test'); await page.fill('input[name=passcode]', 'EvalOnly!2026');
  await page.click('button[type=submit]'); await page.waitForURL(u => !String(u).includes('/login'), { timeout: 15000 }).catch(()=>{}); await wait(2500);
  say(page.url().includes('/dashboard'), 'eval account lands on /dashboard', page.url());
  const res = await page.goto(`${BASE}/chart-of-account`, { waitUntil: 'networkidle' }); await wait(1000);
  const coa = await mainText();
  say(res.status() < 500 && /借方累计/.test(coa) && /贷方累计/.test(coa), '/chart-of-account renders with debit and credit columns (no 500)', `http ${res.status()}`);
  const coaBefore = await cellsOf('ACC-0002'); const coaBefore5 = await cellsOf('ACC-0005');
  say(coaBefore.length > 3, 'chart of accounts lists seeded accounts', coaBefore.slice(1,6).join(' | '));
  // create entry
  const memo = `探针采购${Date.now().toString(36).slice(-4)}`;
  await page.goto(`${BASE}/journal-entries`, { waitUntil: 'networkidle' }); await wait(800);
  await page.locator('main button', { hasText: /^新建$/ }).first().click(); await wait(800);
  await page.fill('input[name=memo]', memo);
  const dateInput = page.locator('input[name=entryDate]'); if (await dateInput.count()) await dateInput.fill('2026-09-06');
  await page.click('[data-action-intent="save"]'); await wait(1800); await acceptConfirm();
  await page.goto(`${BASE}/journal-entries`, { waitUntil: 'networkidle' }); await wait(1000);
  const entryCells = await cellsOf(memo);
  const entryNo = entryCells.join(' ').match(/JE-\d{6}-\d{4}/)?.[0];
  say(Boolean(entryNo), 'a journal entry is created with an auto number', entryNo ?? entryCells.join('|'));
  // lines via the detail shortcut
  const l1 = await addLineFromDetail(memo, 'ACC-0005', 1200, 0, '管理费用-办公用品');
  say(l1.ok, 'line 1 (debit 1200 → ACC-0005) saved from the entry detail', `${l1.picked} ${l1.toast}`);
  const l2 = await addLineFromDetail(memo, 'ACC-0002', 0, 1200, '应收账款-冲抵');
  say(l2.ok, 'line 2 (credit 1200 → ACC-0002) saved from the entry detail', `${l2.picked} ${l2.toast}`);
  await page.goto(`${BASE}/journal-entries`, { waitUntil: 'networkidle' }); await wait(1000);
  const withTotals = await cellsOf(memo);
  say(withTotals.some(c => /1,200/.test(c)), 'entry row shows rolled-up 借方合计/贷方合计 1,200', withTotals.slice(1,8).join(' | '));
  // submit → approve, row-scoped
  say(await pressRowButton(memo, '提交审批'), 'submit-for-approval pressed on the entry row');
  await page.goto(`${BASE}/journal-entries`, { waitUntil: 'networkidle' }); await wait(1000);
  say((await cellsOf(memo)).some(c => c.includes('待审批')), 'entry reads 待审批 after submit', (await cellsOf(memo)).slice(1,8).join(' | '));
  say(await pressRowButton(memo, '批准'), 'approve pressed on the entry row');
  await page.goto(`${BASE}/journal-entries`, { waitUntil: 'networkidle' }); await wait(1000);
  const approvedCells = await cellsOf(memo);
  say(approvedCells.some(c => c.includes('已批准')), 'entry reads 已批准 after approval', approvedCells.slice(1,8).join(' | '));
  // chart of accounts accumulated incrementally
  await page.goto(`${BASE}/chart-of-account`, { waitUntil: 'networkidle' }); await wait(1200);
  const a5 = await cellsOf('ACC-0005'); const a2 = await cellsOf('ACC-0002');
  const debit5 = money(a5[4]); const credit2 = money(a2[5]);
  say(debit5 === money(coaBefore5[4]) + 1200, 'ACC-0005 借方累计 increased by exactly 1200 (incremental)', `before=${coaBefore5[4]} after=${a5[4]}`);
  say(credit2 === money(coaBefore[5]) + 1200, 'ACC-0002 贷方累计 increased by exactly 1200 (incremental)', `before=${coaBefore[5]} after=${a2[5]}`);
  // trial balance
  await page.goto(`${BASE}/trial-balance-report`, { waitUntil: 'networkidle' }); await wait(1200);
  const tb = await mainText();
  say(/借方余额/.test(tb) && /贷方余额/.test(tb), '/trial-balance-report has 借方余额/贷方余额 columns');
  const t5 = await cellsOf('ACC-0005'); const t2 = await cellsOf('ACC-0002');
  say(money(t5[4]) > 0 && money(t5[5]) === 0, 'ACC-0005 (debit-heavy) shows its balance in the debit column only', t5.slice(1,6).join(' | '));
  say(money(t2[5]) > 0 && money(t2[4]) === 0, 'ACC-0002 (credit-heavy) shows its balance in the credit column only', t2.slice(1,6).join(' | '));
  const foot = (await page.locator('main tfoot, main tr:has-text("合计")').allTextContents()).join(' ');
  say(/合计/.test(foot) && /[1-9]/.test(foot.replace(/合计/g,'')), 'totals row (合计) is present with non-zero totals', foot.replace(/\s+/g,' ').slice(0,120));
  say(!/-[¥￥]|[¥￥]-/.test(tb), 'no negative amounts on the trial balance');
  // notification only to next approver
  await page.goto(`${BASE}/notifications`, { waitUntil: 'networkidle' }); await wait(1000);
  const nrows = await page.locator('main tbody tr', { hasText: entryNo ?? memo }).count();
  const nCells = nrows ? await cellsOf(entryNo ?? memo) : [];
  say(nrows === 1, 'exactly one notification for the approved entry (next approver only)', `${nrows} — ${nCells.slice(1,5).join(' | ')}`);
  // unbalanced entry refused
  const memo2 = `探针不平${Date.now().toString(36).slice(-4)}`;
  await page.goto(`${BASE}/journal-entries`, { waitUntil: 'networkidle' }); await wait(800);
  await page.locator('main button', { hasText: /^新建$/ }).first().click(); await wait(800);
  await page.fill('input[name=memo]', memo2); if (await dateInput.count()) await page.locator('input[name=entryDate]').fill('2026-09-06');
  await page.click('[data-action-intent="save"]'); await wait(1800); await acceptConfirm();
  await addLineFromDetail(memo2, 'ACC-0004', 500, 0, '只有借方');
  await pressRowButton(memo2, '提交审批'); await page.goto(`${BASE}/journal-entries`, { waitUntil: 'networkidle' }); await wait(900);
  const errorsBefore = errors.length;
  await pressRowButton(memo2, '批准'); const refusal = await toasts();
  await page.goto(`${BASE}/journal-entries`, { waitUntil: 'networkidle' }); await wait(900);
  say(!(await cellsOf(memo2)).some(c => c.includes('已批准')) && /借贷不平|不能批准/.test(refusal), 'an unbalanced entry is refused approval with a clear message', refusal.slice(0,150));
  errors.splice(errorsBefore); // the refused approval's 400 is the failure path, not a defect
  // mobile
  const mobile = await context.newPage(); await mobile.setViewportSize({ width: 390, height: 844 });
  for (const route of ['/dashboard','/chart-of-account','/trial-balance-report','/journal-entries']) {
    await mobile.goto(`${BASE}${route}`, { waitUntil: 'networkidle' }); await wait(900);
    const over = await mobile.evaluate(() => document.scrollingElement.scrollWidth - window.innerWidth);
    say(over <= 1, `no horizontal overflow at 390px on ${route}`, `overflow=${over}px`);
  }
  await mobile.close();
} catch (error) { say(false, 'probe crashed', String(error.message ?? error).replace(/\s+/g,' ').slice(0,600)); }
say(errors.length === 0, 'no pageerror / console error during the happy path', errors.slice(0,3).join(' | '));
await browser.close();
console.log(`\n${results.filter(r=>r.ok).length}/${results.length} PASS`);
writeFileSync(new URL('./probe-results.json', import.meta.url), JSON.stringify(results, null, 1));
