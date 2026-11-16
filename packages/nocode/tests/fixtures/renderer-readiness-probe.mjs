// R15 Lane D —— 消费端就绪度像素级探针。
//
// 六项 + schedule，每项一张截图 + 一份 DOM 事实。不读源码断言，只读渲染结果：
// R12 那一轮契约带出 6 组 `optionCategories`、25 个值、极性完全正确，渲染出来逐字节相同，
// 增益 0.000。所以这里量的是 `getComputedStyle` 与 `scrollWidth`，不是契约里有没有那个键。
//
// 用法（先 delivery → derive → scaffold → fixtures → preview，再指 preview 报出的端口）：
//   PROBE_URL=http://127.0.0.1:4318 PROBE_PASSCODE=<preview 给的口令> \
//   PROBE_SHOTS=/tmp/r15-d-work/shots \
//   DAJGO_PLAYWRIGHT_CORE=<主 checkout>/assets/manus-web-dev/node_modules/playwright-core \
//   node tests/fixtures/renderer-readiness-probe.mjs
//
// 配套的 pack 是 `renderer-readiness-pack.json`：把该声明的全部声明满了。
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir, rm, writeFile } from 'node:fs/promises';

// 相对自己定位，不写死 worktree 路径 —— 这份东西是要能在别人的检出里跑的。
const HERE = path.dirname(fileURLToPath(import.meta.url));
const { loadChromium, executablePath } = await import(
  path.join(HERE, '..', '..', 'scripts', 'visual-judge.mjs'));

const URL_BASE = process.env.PROBE_URL ?? 'http://127.0.0.1:4311';
const PASSCODE = process.env.PROBE_PASSCODE ?? '';
const SHOTS = process.env.PROBE_SHOTS ?? path.join(process.cwd(), 'renderer-readiness-shots');


// 截图前清空 —— R15-PLAN「混进上一题旧截图已经造成过一次假差值」。
await rm(SHOTS, { recursive: true, force: true });
await mkdir(SHOTS, { recursive: true });

const chromium = await loadChromium();
const browser = await chromium.launch({ executablePath: await executablePath() });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const findings = {};

async function shot(name) {
  const file = path.join(SHOTS, `${name}.png`);
  await page.screenshot({ path: file, fullPage: true });
  return file;
}

// ── 登录 ────────────────────────────────────────────────────────────────────
await page.goto(`${URL_BASE}/sign-in`, { waitUntil: 'networkidle' });
if (PASSCODE) {
  await page.locator('#eval-identifier').fill('admin');
  await page.locator('#eval-passcode').fill(PASSCODE);
  await page.locator('button[type=submit]').first().click();
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1500);
}
findings.signedIn = { url: page.url(), shot: await shot('00-after-sign-in') };

// ── 工单表：期相减 / $now 比较 / 条件聚合 / 跨记录查找 / 单元格容量 ────────
await page.goto(`${URL_BASE}/order-table`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);

// 表格逐行读出来，按列头对齐 —— 这是「像素动了」的机器可读版本。
const table = await page.evaluate(() => {
  const t = document.querySelector('table');
  if (!t) return { error: 'no <table> on /order-table', bodyText: document.body.innerText.slice(0, 2000) };
  const headers = [...t.querySelectorAll('thead th')].map(th => th.innerText.trim());
  const rows = [...t.querySelectorAll('tbody tr')].map(tr =>
    [...tr.querySelectorAll('td')].map(td => {
      // `TEXT_CELL_CLASS = 'block max-w-[18rem] truncate'` 挂在**格子里面**那个
      // block 上（`max-width` 在 `<td>` 上是未定义行为），所以量的是它，不是 td。
      const inner = td.querySelector('.truncate') ?? td.firstElementChild ?? td;
      const style = getComputedStyle(inner);
      return {
        text: td.innerText.trim(),
        // 截断的机器证据：CSS 说要截，且内容真的比盒子宽。
        measured: inner === td ? 'td' : 'inner-block',
        clientWidth: inner.clientWidth,
        scrollWidth: inner.scrollWidth,
        clipped: inner.scrollWidth > inner.clientWidth,
        textOverflow: style.textOverflow,
        overflowX: style.overflowX,
        maxWidth: style.maxWidth,
        whiteSpace: style.whiteSpace,
        hasExpander: !!td.querySelector('button,[role=button],details,summary'),
      };
    }));
  return { headers, rows };
});
findings.orderTable = { ...table, shot: await shot('01-order-table') };

// 值→色调谓词：六个极性值各自的 chip 底色。`data-status` 是 StatusChip 自己写的。
const chips = await page.evaluate(() => [...document.querySelectorAll('[data-status]')].map(el => ({
  state: el.getAttribute('data-status'),
  label: el.innerText.trim(),
  bg: getComputedStyle(el).backgroundColor,
  fg: getComputedStyle(el).color,
  border: getComputedStyle(el).borderColor,
})));
findings.tone = { chips, shot: findings.orderTable.shot };

// ── 看板：colorField 在分组列头上 ────────────────────────────────────────────
await page.goto(`${URL_BASE}/orders`, { waitUntil: 'networkidle' });
await page.waitForTimeout(2500);
findings.board = {
  viewKind: await page.evaluate(() => document.querySelector('[data-view]')?.getAttribute('data-view')
    ?? document.querySelector('[data-view-id]')?.getAttribute('data-view-id') ?? null),
  // 看板的分组列头。`colorField` 指向 `state`，所以列头本身就是被着色的那一列的取值。
  groups: await page.evaluate(() => [...document.querySelectorAll('[data-kanban-column]')]
    .map(el => {
      const head = el.querySelector('dt') ?? el;
      const chip = el.querySelector('[data-status]');
      return {
        column: el.getAttribute('data-kanban-column'),
        label: head.innerText.trim().slice(0, 30),
        headBg: getComputedStyle(head).backgroundColor,
        // 列头上的色条 —— colorField 真正落地的那一层。
        accent: [...el.querySelectorAll('*')].slice(0, 12).map(c => getComputedStyle(c).backgroundColor)
          .find(c => c !== 'rgba(0, 0, 0, 0)') ?? null,
        chipState: chip?.getAttribute('data-status') ?? null,
        chipBg: chip ? getComputedStyle(chip).backgroundColor : null,
        cards: el.querySelectorAll('[data-record-detail-target]').length,
      };
    })),
  filterChips: await page.evaluate(() => [...document.querySelectorAll('[data-kanban-filter-option]')]
    .map(el => ({ option: el.getAttribute('data-kanban-filter-option'), label: el.innerText.trim() }))),
  bodyText: await page.evaluate(() => document.body.innerText.slice(0, 900)),
  shot: await shot('02-order-board-colorfield'),
};

// ── 日历：schedule dateField / amountField / maxItemsPerDay ─────────────────
await page.goto(`${URL_BASE}/line-calendar`, { waitUntil: 'networkidle' });
await page.waitForTimeout(2500);
findings.calendar = {
  viewKind: await page.evaluate(() => document.querySelector('[data-view]')?.getAttribute('data-view') ?? null),
  month: await page.evaluate(() => document.querySelector('h2.tabular-nums')?.innerText ?? null),
  // `data-date` 是 TemporalCalendarView 自己写在每个 gridcell 上的键，
  // `.temporal-entry` 是一条渲染出来的明细，`+N` 是超出 maxItemsPerDay 的溢出标记。
  days: await page.evaluate(() => [...document.querySelectorAll('[data-date]')]
    .filter(cell => cell.getAttribute('data-has-events') === 'true')
    .map(cell => ({
      date: cell.getAttribute('data-date'),
      ariaLabel: cell.getAttribute('aria-label'),
      entriesRendered: cell.querySelectorAll('.temporal-entry').length,
      entryTexts: [...cell.querySelectorAll('.temporal-entry')].map(e => e.innerText.replace(/\n/g, ' · ')),
      overflowMarker: [...cell.children].map(c => c.textContent.trim()).find(t => /^\+\d+$/.test(t)) ?? null,
    }))),
  shot: await shot('03-line-calendar-schedule'),
};

// ── 详情页：派生列在详情面上 ─────────────────────────────────────────────────
await page.goto(`${URL_BASE}/order-detail`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);
findings.detail = {
  text: await page.evaluate(() => document.body.innerText.slice(0, 2500)),
  shot: await shot('04-order-detail'),
};

// ── 单元格展开：`[data-record-detail-target]` 是 record-table 自己写的展开入口 ──
await page.goto(`${URL_BASE}/order-table`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);
const expanderCount = await page.locator('tbody tr [data-record-detail-target]').count();
findings.expand = { expanderCount };
if (expanderCount > 0) {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  // 第一行的标题列按钮就是展开入口（`onOpen(record)`）。
  await page.locator('tbody tr').first().locator('[data-record-detail-target]').first()
    .click({ force: true });
  await page.waitForTimeout(2000);
  findings.expand.dialog = await page.evaluate(() => {
    const dialogs = [...document.querySelectorAll('[role=dialog]')];
    const d = dialogs.find(x => x.innerText.includes('设备巡检')) ?? dialogs.at(-1);
    if (!d) return { dialogCount: dialogs.length, text: null };
    const full = [...d.querySelectorAll('*')]
      .filter(el => el.children.length === 0)
      .map(el => el.textContent.trim())
      .find(t => t.includes('刻意写长的'));
    return {
      dialogCount: dialogs.length,
      text: d.innerText.slice(0, 2000),
      remarkFullText: full ?? null,
      remarkFullLength: full?.length ?? 0,
    };
  });
  findings.expand.shot = await shot('05-cell-capacity-expanded');
} else {
  findings.expand.shot = await shot('05-cell-capacity-no-expander');
}

await browser.close();
await writeFile(path.join(SHOTS, 'findings.json'), JSON.stringify(findings, null, 2));
console.log(JSON.stringify(findings, null, 2));
