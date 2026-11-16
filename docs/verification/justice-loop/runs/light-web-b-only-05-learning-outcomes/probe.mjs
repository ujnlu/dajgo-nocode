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
const courseName = `探针课程${Date.now().toString(36).slice(-4)}`;
const description = [
  '本课程系统介绍数据科学基础，涵盖统计思维、数据处理、可视化与结果沟通，帮助学生建立以数据支持决策的能力，并培养严谨、诚信的研究态度。',
  '科目：统计学基础 —— 讲授描述统计、概率分布与假设检验，强调对不确定性的理解。',
  '科目：Python 数据处理 —— 使用 pandas 进行数据清洗、变换与聚合，完成可复现的分析流程。',
  '科目：数据可视化与沟通 —— 学习图表设计原则，用可视化向非技术受众清晰传达结论。',
].join('\n');
async function outcomeRows(filterText) {
  await page.goto(`${BASE}/outcomes`, { waitUntil: 'networkidle' }); await wait(1000);
  // 课程筛选:列表的筛选控件里找「课程」那一个(原生 select 或 combobox),选中含课程名的选项。
  const filters = page.locator('[data-record-filters]');
  let filtered = false;
  const selects = filters.locator('select'); const n = await selects.count();
  for (let i = 0; i < n && !filtered; i += 1) {
    const options = await selects.nth(i).locator('option').allTextContents();
    const hit = options.find(o => o.includes(filterText));
    if (hit) { await selects.nth(i).selectOption({ label: hit }); filtered = true; }
  }
  if (!filtered) {
    const combos = filters.locator('[role=combobox]'); const m = await combos.count();
    for (let i = 0; i < m && !filtered; i += 1) {
      await combos.nth(i).click(); await wait(400);
      const opt = page.getByRole('option', { name: new RegExp(filterText) }).first();
      if (await opt.count()) { await opt.click(); filtered = true; } else await page.keyboard.press('Escape');
    }
  }
  await wait(1200);
  const rows = await page.locator('main tbody tr').evaluateAll(trs => trs.map(tr => tr.textContent.replace(/\s+/g,' ')));
  return rows.filter(r => r.includes(filterText));
}
try {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.fill('input[name=identifier]', 'eval.role1@example.test'); await page.fill('input[name=passcode]', 'EvalOnly!2026');
  await page.click('button[type=submit]'); await page.waitForURL(u => !String(u).includes('/login'), { timeout: 15000 }).catch(()=>{}); await wait(2500);
  say(page.url().includes('/dashboard'), 'eval account lands on /dashboard', page.url());
  // convert tool
  await page.goto(`${BASE}/convert`, { waitUntil: 'networkidle' }); await wait(1000);
  say(await page.locator('[data-view="EntityForm"]').count() > 0 && /描述转换工具/.test(await mainText()), '描述转换工具 page renders an input form');
  await page.fill('input[name=name]', courseName);
  await page.fill('textarea[name=description]', description);
  await page.click('[data-action-intent="save"]'); await wait(3000); await acceptConfirm();
  say(/已新增|已提交/.test(await toasts()) , 'course description submitted', await toasts());
  // course row
  await page.goto(`${BASE}/courses`, { waitUntil: 'networkidle' }); await wait(1200);
  const search = page.locator('main input[type=search]').first(); if (await search.count()) { await search.fill(courseName); await wait(900); }
  const row = (await page.locator('main tbody tr', { hasText: courseName }).first().textContent().catch(()=>'')).replace(/\s+/g,' ');
  say(/已提取/.test(row), 'course reads 已提取 after submit', row.slice(0,160));
  say(/科目数3/.test(row.replace(/\s/g,'')), 'three subjects were recognised from the description', row.slice(0,160));
  say(/成果条数18/.test(row.replace(/\s/g,'')), '18 outcomes were extracted (9 course-level + 3 × 3 subjects)', row.slice(0,160));
  // outcomes: course level 3/3/3
  const rows = await outcomeRows(courseName);
  const courseLevel = rows.filter(r => /层面课程层面/.test(r));
  const count = (list, cat) => list.filter(r => r.includes(cat)).length;
  say(courseLevel.length === 9 && count(courseLevel,'知识') === 3 && count(courseLevel,'技能') === 3 && count(courseLevel,'价值观与责任') === 3, 'course level: exactly 3 知识 / 3 技能 / 3 价值观与责任', `${courseLevel.length} rows: ${count(courseLevel,'知识')}/${count(courseLevel,'技能')}/${count(courseLevel,'价值观与责任')}`);
  for (const subject of ['统计学基础', 'Python 数据处理', '数据可视化与沟通']) {
    const mine = rows.filter(r => /层面科目层面/.test(r) && r.includes(subject));
    say(mine.length === 3 && mine.length <= 3 && count(mine,'知识') === 1 && count(mine,'技能') === 1 && count(mine,'价值观与责任') === 1, `subject ${subject}: ≤3 outcomes covering all three categories`, `${mine.length} rows`);
  }
  say(rows.every(r => !/\{topic\}/.test(r)), 'no unfilled template placeholder in statements');
  const sample = courseLevel[0] ?? '';
  say(/数据|统计|可视化|决策|沟通/.test(sample), 'statements are grounded in the description\'s topics', sample.slice(0,140));
  // board
  await page.goto(`${BASE}/outcome-board`, { waitUntil: 'networkidle' }); await wait(1200);
  const board = await mainText();
  say(/知识/.test(board) && /技能/.test(board) && /价值观与责任/.test(board), 'board groups outcomes by category');
  // re-extract on description change
  await page.goto(`${BASE}/courses`, { waitUntil: 'networkidle' }); await wait(1000);
  if (await search.count()) { await page.locator('main input[type=search]').first().fill(courseName); await wait(900); }
  await page.locator('main tbody tr', { hasText: courseName }).first().locator('button[aria-label^="编辑"]').first().click(); await wait(1000);
  await page.fill('textarea[name=description]', description + '\n科目：机器学习入门 —— 介绍监督学习与模型评估的基本方法。');
  await page.click('[data-action-intent="save"]'); await wait(3000); await acceptConfirm();
  await page.goto(`${BASE}/courses`, { waitUntil: 'networkidle' }); await wait(1200);
  if (await search.count()) { await page.locator('main input[type=search]').first().fill(courseName); await wait(900); }
  const row2 = (await page.locator('main tbody tr', { hasText: courseName }).first().textContent().catch(()=>'')).replace(/\s/g,'');
  say(/科目数4/.test(row2) && /成果条数21/.test(row2), 'editing the description re-extracts: 4 subjects, 21 outcomes (no duplicates)', row2.slice(0,120));
  // mobile
  const mobile = await context.newPage(); await mobile.setViewportSize({ width: 390, height: 844 });
  for (const route of ['/dashboard','/convert','/outcomes','/courses']) {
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
