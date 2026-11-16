// 一道**没运行**的发布门,不许和一道**运行了没过**的门在交付说明里长得一样。
//
// ## 这条测试钉住的那次实测
//
// 一次运行把 `smoke`、`judge --business`、`judge --url` 三道门一次都没跑 —— 修复轮的收尾
// 当时写的是「重跑 `verify --browser`」,而那道门不在发布清单上(已修,见
// references/semantic-repair.md)。它照常交出了交付说明,里面三条印着「未运行」,并列在
// 四条项的中间,没有拦住任何人。
//
// 代价是可数的:5 个核心列表页的编辑弹窗打不开。`smoke` 有三条判据各自都会拦下它 ——
// `control-absent`(页面上没有那个控件)、`inert-control`(点了页面没动,注释里逐字写着
// 「点了没反应」)、`update-form-absent`(动了但没有表单)。外部评分把这一条同时计进
// 「任务完成与正确性」「交互与可用性」和缺陷乘子三处,约 1.8 分。
//
// 所以这里的权威是 `reports` 里那个键**在不在**,而不是它的 `status` 是什么。一个 `fail`
// 是一道说过话的门,一个 `undefined` 是一道没说过话的门,后者才是这段文字要喊的那个。
//
// 发布清单后来缩成 `verify` + `smoke`(SKILL.md「Release is complete when」那一行)。两个
// `judge` 是自评的报告、各花几分钟,不在清单上:没跑过要写「未运行」,但**不许**进那句
// 「发布门没有运行」——否则这句话会逼着每一趟运行去为两份报告付钱才敢交付。
//
// `gatesSection` 不导出,所以这里按本目录既有 handover 测试的同一套办法取它:从源码里切出
// 那一段再求值。导出它会**打断**那套办法 —— `handover-schedule-hookup` 的切片以
// `indexOf('function gatesSection')` 收尾,`export ` 会正好留在切片末尾变成语法错(实测)。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HANDOVER = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)), '../scripts/handover.mjs');

const gatesSection = await (async () => {
  const source = await readFile(HANDOVER, 'utf8');
  const body = source.slice(
    source.indexOf('function gatesSection'), source.indexOf('async function suiteSection'));
  return new Function(`${body}; return gatesSection;`)();
})();

const REPORT = {
  verify: { recordedAt: '2026-09-07T02:00:00Z', verdict: { status: 'ok', results: [] } },
  smoke: { recordedAt: '2026-09-07T02:10:00Z', verdict: { status: 'ok', coverage: 'full', ran: 24 } },
  business: { recordedAt: '2026-09-07T02:20:00Z', verdict: { score: 88, verdict: 'ok', findings: [] } },
  url: { recordedAt: '2026-09-07T02:30:00Z', verdict: { score: 91, meanScore: 94 } },
};

const leading = rows => rows[0] ?? '';

test('四道门都跑过时，不喊「没有运行」', () => {
  const rows = gatesSection(REPORT);
  assert.ok(!rows.some(row => row.includes('没有运行')),
    `四道门都有报告，不该有缺席那句：\n${rows.join('\n')}`);
});

test('缺席的门走在最前面，并逐个点名', () => {
  const rows = gatesSection({ verify: REPORT.verify });
  const first = leading(rows);
  assert.match(first, /\*\*1 道发布门没有运行/u, `缺席那句不在第一行：\n${rows.join('\n')}`);
  assert.ok(first.includes('`smoke`'), `第一行没点名 smoke：${first}`);
  assert.ok(!first.includes('`verify`'), `verify 跑过了，不该被点名：${first}`);
  // 两个 judge 不是门:没跑过要说,但不进「发布门没有运行」那句。
  for (const name of ['judge --business', 'judge --url']) {
    assert.ok(!first.includes(`\`${name}\``), `${name} 是报告不是门，不该被点名：${first}`);
    assert.ok(rows.some(row => row.startsWith(`\`${name}\`：未运行`) && row.includes('不在发布清单上')),
      `${name} 没跑过要写出来，且要说清它不是门：\n${rows.join('\n')}`);
  }
});

test('那句话说的是「不能当作证据」，不是「失败了」', () => {
  // 没运行不是判决。这段文字唯一该做的事是不许被读成通过。
  const first = leading(gatesSection({ verify: REPORT.verify }));
  assert.ok(first.includes('不能当作它们通过的证据'), first);
});

test('跑了但没过的门，不算缺席 —— 权威是键在不在，不是 status 是什么', () => {
  // 这是这条测试的整个要点。一道报 fail 的门已经说过话了,它的坏消息在它自己那一行里;
  // 把它也算进缺席会让这句话在最常见的情形下天天喊,喊到没人看 —— 而真正的缺席就是那次
  // 交付里没人看见的东西。
  const failing = {
    ...REPORT,
    smoke: { recordedAt: '2026-09-07T02:10:00Z',
      verdict: { status: 'fail', coverage: 'full', ran: 24 } },
    business: { recordedAt: '2026-09-07T02:20:00Z',
      verdict: { score: 12, verdict: 'disqualified', findings: [{ summary: '收据为空' }] } },
  };
  const rows = gatesSection(failing);
  assert.ok(!rows.some(row => row.includes('没有运行')),
    `两道门报了坏消息，但它们都跑过了：\n${rows.join('\n')}`);
  assert.ok(rows.some(row => row.includes('fail')), '那道 fail 仍要出现在它自己那一行');
});

test('一道都没跑时，两道门全部点名', () => {
  const first = leading(gatesSection({}));
  assert.match(first, /\*\*2 道发布门没有运行/u, first);
  for (const name of ['verify', 'smoke']) {
    assert.ok(first.includes(`\`${name}\``), `第一行没点名 ${name}：${first}`);
  }
});
