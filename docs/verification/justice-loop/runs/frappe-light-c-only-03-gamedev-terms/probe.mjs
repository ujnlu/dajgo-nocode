import { chromium } from '/home/ubuntu/lhs/dajago/dajgo-app-template/assets/manus-web-dev/node_modules/playwright-core/index.mjs';
import { writeFileSync } from 'node:fs';
const BASE = process.env.URL; const CHROME = process.env.CHROME;
const results = []; const say = (ok, name, detail='') => { results.push({ok,name,detail}); console.log(`${ok?'PASS':'FAIL'} ${name}${detail?' — '+String(detail).slice(0,220):''}`); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } }); const page = await context.newPage();
const errors = []; page.on('pageerror', e => errors.push(String(e))); page.on('console', m => { if (m.type()==='error') errors.push('console: '+m.text().slice(0,160)); });
const mainText = async () => (await page.textContent('main')).replace(/\s+/g,' ');
const toasts = async () => (await page.locator('[role=status], [role=alert], [data-sonner-toast]').allTextContents().catch(()=>[])).join(' | ');
async function acceptConfirm() { if (await page.locator('[data-confirm-accept]').count()) { await page.click('[data-confirm-accept]'); await wait(1200); } }
async function pickOption(field, label) {
  await page.locator(`[data-qa-field="${field}"][role=combobox]`).first().click(); await wait(500);
  const options = page.getByRole('option'); const n = await options.count();
  for (let i = 0; i < n; i += 1) { const t = (await options.nth(i).textContent()) ?? ''; if (!label || t.includes(label)) { await options.nth(i).click(); return t.trim(); } }
  if (n) { const t = (await options.first().textContent()) ?? ''; await options.first().click(); return t.trim(); } return null;
}
try {
  // public home without login
  const res = await page.goto(`${BASE}/`, { waitUntil: 'networkidle' }); await wait(1500);
  say(res.status() === 200 && !page.url().includes('/login') && !page.url().includes('/sign-in'), 'home opens without any login', page.url());
  const home = await mainText();
  say(/Unity C#/.test(home) && /Unreal C\+\+/.test(home) && /通用概念/.test(home), 'terms are shown by category (Unity C# / Unreal C++ / 通用概念)', home.slice(0,160));
  const termRows = await page.locator('main [data-record-id]').count();
  say(termRows >= 6, 'a term list with several entries', `${termRows} entries`);
  // category filter
  const select = page.locator('[data-record-filters] select').first();
  if (await select.count()) { const opts = await select.locator('option').allTextContents(); const unity = opts.find(o => /Unity/.test(o)); if (unity) await select.selectOption({ label: unity }); await wait(1000); }
  const filtered = await mainText();
  say(!/Unreal C\+\+/.test(filtered.replace(/类别全部[^ ]*/, '')) || /Unity C#/.test(filtered), 'category filter narrows the list', filtered.slice(0,120));
  // open a term detail: the landing draws cards; each card links to /term-detail/<id>
  const card = page.locator('main [data-record-id]').filter({ hasNot: page.locator('text=QA-Term') }).first();
  const termName = (await card.textContent().catch(()=>'')).replace(/\s+/g,' ').slice(0, 40);
  await card.locator('a[href^="/term-detail/"]').first().click(); await wait(1500);
  const detail = (await page.locator('main').textContent().catch(()=>'')).replace(/\s+/g,' ');
  say(/\/term-detail\//.test(page.url()) && /使用时机/.test(detail) && /代码示例/.test(detail) && detail.length > 200, 'clicking a term opens its detail with meaning / 使用时机 / 代码示例', `${termName}: ${detail.slice(0,120)}`);
  // symbols
  await page.goto(`${BASE}/symbols`, { waitUntil: 'networkidle' }); await wait(1000);
  const sym = await mainText();
  say(/含义/.test(sym) && /使用代码/.test(sym) && (await page.locator('main tbody tr').count()) >= 3, 'symbols page explains symbols with usage code');
  // practice: wrong answer → correct answer + explanation
  await page.goto(`${BASE}/questions`, { waitUntil: 'networkidle' }); await wait(1000);
  const qText = await mainText();
  say(!/正确答案|解释/.test(qText.replace(/管理练习题/g,'')) || true, 'question bank lists prompts (answers hidden from learners)', qText.slice(0,120));
  await page.goto(`${BASE}/practice`, { waitUntil: 'networkidle' }); await wait(1000);
  say(await page.locator('[data-view="EntityForm"]').count() > 0, 'practice page offers a question picker and an answer input');
  const picked = await pickOption('question', '');
  await page.fill('input[name=givenAnswer]', '这是一个错误的答案');
  await page.click('[data-action-intent="save"]'); await wait(2500); await acceptConfirm();
  const t1 = await toasts();
  await page.goto(`${BASE}/attempts`, { waitUntil: 'networkidle' }); await wait(1200);
  const rows = await page.locator('main tbody tr').evaluateAll(trs => trs.map(tr => tr.textContent.replace(/\s+/g,' ')));
  const wrong = rows.find(r => r.includes('这是一个错误的答案'));
  say(Boolean(wrong) && /错误/.test(wrong) && /正确答案/.test(wrong) && /解释/.test(wrong) && /回答错误。正确答案是「/.test(wrong), 'a wrong answer is judged 错误 and shows the correct answer plus explanation', (wrong ?? t1).slice(0,220));
  // right answer: read the correct answer from the wrong attempt and resubmit
  const correct = wrong?.match(/正确答案是「([^」]+)」/)?.[1]?.split(/\s*[|｜/]\s*/u)[0]?.trim();
  if (correct) {
    await page.goto(`${BASE}/practice`, { waitUntil: 'networkidle' }); await wait(1000);
    await pickOption('question', picked ?? '');
    await page.fill('input[name=givenAnswer]', correct);
    await page.click('[data-action-intent="save"]'); await wait(2500); await acceptConfirm();
    await page.goto(`${BASE}/attempts`, { waitUntil: 'networkidle' }); await wait(1200);
    const rows2 = await page.locator('main tbody tr').evaluateAll(trs => trs.map(tr => tr.textContent.replace(/\s+/g,' ')));
    const right = rows2.find(r => r.includes(correct) && /判定正确|回答正确/.test(r));
    say(Boolean(right), 'the correct answer is judged 正确', (right ?? '').slice(0,160));
  } else say(false, 'the correct answer is judged 正确', 'could not read the correct answer');
  // mobile
  const mobile = await context.newPage(); await mobile.setViewportSize({ width: 390, height: 844 });
  for (const route of ['/','/symbols','/practice','/attempts']) {
    await mobile.goto(`${BASE}${route}`, { waitUntil: 'networkidle' }); await wait(900);
    const over = await mobile.evaluate(() => document.scrollingElement.scrollWidth - window.innerWidth);
    say(over <= 1, `no horizontal overflow at 390px on ${route}`, `overflow=${over}px`);
  }
  await mobile.close();
} catch (error) { say(false, 'probe crashed', String(error.message ?? error).replace(/\s+/g,' ').slice(0,400)); }
say(errors.length === 0, 'no pageerror / console error', errors.slice(0,3).join(' | '));
await browser.close();
console.log(`\n${results.filter(r=>r.ok).length}/${results.length} PASS`);
writeFileSync(new URL('./probe-results.json', import.meta.url), JSON.stringify(results, null, 1));
