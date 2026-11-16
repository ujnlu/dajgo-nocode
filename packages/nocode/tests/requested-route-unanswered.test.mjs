// 请求点名的页面地址，交付里答不出来 —— 评审打开就是 404。
//
// 请求里有一节专门定这件事，实测九份里九份都有这个标题：「页面与信息架构」。它只有两种写法，而
// 两种都是明确的：要么写「本维度未由用户约束，由 Builder 自主设计」（那就随作者），要么逐条点名
// 地址（`- /chart-of-account：科目表页面…`）。点名了就是硬要求。
//
// 实测一份交付因此拿了 D0=0.1（乘数）：「即使用交付 README 的 owner 账号绕行，/bills、
// /reminders、/calendar 三个黄金流程入口仍全部 404」；同一份的 D8.1 从另一头说了同一件事：
// 「只提供仪表盘、交易、预算设置和分类，完全没有账单、提醒或专属日历」。不是路由没接上，是请求
// 点名的三个模块被整块丢了，而没有任何一层数过。
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { requestedRoutesUnanswered } from '../scripts/derive-precheck.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RUNS = path.resolve(HERE, '../../../docs/verification/justice-loop');

const REQUEST = [
  '# 个人记账',
  '',
  '## 6. 状态、规则、权限与异常',
  '- 规则：账单到期前三天提醒。',
  '',
  '## 7. 页面与信息架构',
  '- /bills：账单页面，列出待付账单与到期日。',
  '- /reminders：提醒页面，列出即将到期的提醒。',
  '',
  '## 8. 非功能、体验与外部依赖',
  '- 依赖 /tasks/my-ip 接口获取 IP。',
].join('\n');

const withViews = (...views) => ({ views });

test('点名的地址答不出来时拦下,并把请求原话回读出来', () => {
  const found = requestedRoutesUnanswered(REQUEST, withViews(
    { id: 'dashboard', type: 'Dashboard' },
    { id: 'bill-list', type: 'EntityList', entity: 'Bill' },
  ));
  assert.equal(found.length, 1);
  assert.equal(found[0].severity, 'block', '404 判 D0,而 D0 是乘数');
  assert.equal(found[0].code, 'NOCODE_REQUESTED_ROUTE_UNANSWERED');
  assert.deepEqual(found[0].missing, ['/bills', '/reminders']);
  assert.match(found[0].detail, /账单页面/u, '要把点名那一行的原话带上');
  assert.doesNotMatch(
    found[0].missing.join(' '),
    /my-ip/u,
    '§8 的外部依赖接口不是本产品的页面 —— 只读「页面与信息架构」那一节',
  );
});

test('View 上写死了地址就算答得出来', () => {
  assert.deepEqual(requestedRoutesUnanswered(REQUEST, withViews(
    { id: 'bill-list', route: '/bills' },
    { id: 'reminder-list', path: '/reminders' },
  )), [], '`route` 和 `path` 两种拼法都要认');
});

test('没写 route 时按 `/<id 的 slug>` 算,和 forge 的解析器一致', () => {
  assert.deepEqual(
    requestedRoutesUnanswered(REQUEST, withViews({ id: 'bills' }, { id: 'reminders' })),
    [],
  );
  // 差一个字就是 404。这正是那份交付栽的地方。
  const found = requestedRoutesUnanswered(REQUEST, withViews({ id: 'bill' }, { id: 'reminders' }));
  assert.deepEqual(found[0].missing, ['/bills']);
});

test('尾斜杠不算差异', () => {
  assert.deepEqual(requestedRoutesUnanswered(
    '## 7. 页面与信息架构\n- /bills/：账单页面。',
    withViews({ id: 'x', route: '/bills' }),
  ), []);
});

test('这一节写「未由用户约束」时一个字都不说', () => {
  const free = '## 7. 页面与信息架构\n本维度未由用户约束，由 Builder 自主设计；不作为需求验收项。';
  assert.deepEqual(requestedRoutesUnanswered(free, withViews({ id: 'anything' })), []);
});

test('没有这一节时一个字都不说,`/login` 不由这道门管', () => {
  for (const request of ['随便做个记账应用', '', undefined, '登录入口：`/login`']) {
    assert.deepEqual(requestedRoutesUnanswered(request, withViews()), []);
  }
});

// 走目录用 Node 自己的 readdir,不 shell out 到 `rg`:那个二进制不是这个仓库的依赖,这台机器
// 上就没有,于是这条判据在它缺席时报的是 `/bin/sh: 1: rg: not found` —— 一条判据的颜色不该
// 取决于机器上装了什么。同理,语料不在(它在 `docs/` 下,不进包)时明说跳过,而不是抛。
test('在真实语料上只有那一份出声,其余十份沉默', { skip: existsSync(RUNS) ? false : '语料在 `docs/verification/justice-loop`，只存在于开发检出，不随包分发' }, async () => {
  const files = (await readdir(RUNS, { recursive: true }))
    .filter(entry => path.basename(entry) === 'user-prompt.md')
    .map(entry => path.join(RUNS, entry));
  const spoke = [];
  for (const file of files) {
    const request = await readFile(file, 'utf8');
    const found = requestedRoutesUnanswered(request, withViews());
    if (found.length > 0) spoke.push([file.split('/').slice(-2)[0], found[0].missing]);
  }
  assert.equal(spoke.length, 1, `期望只有 1 份点名了地址，实际 ${spoke.length} 份`);
  assert.deepEqual(spoke[0][1], ['/chart-of-account', '/trial-balance-report']);
});

test('形状缺失时不炸', () => {
  for (const payload of [undefined, null, {}, { views: 'x' }, { views: [null, 3] }]) {
    assert.equal(requestedRoutesUnanswered(REQUEST, payload).length, 1);
  }
});
