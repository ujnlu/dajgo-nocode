// 执行不了的数据完整性规则,必须被说出来。
//
// `rules.validation` 编译进契约、印进 brief,而服务端只执行 `effect.refuse` 那一种形状。
// 剩下的 —— 唯一性、跨行合计、id 格式 —— 一个读者都没有,而它们看起来和执行得了的那些
// 一模一样。一份交付的后果:「declared 同日付款唯一, 退款不超过已付 and a PMP id format as
// rules and shipped a server that accepted all three violations」。
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const REFUSE = {
  type: 'validation',
  entity: 'Refund',
  effect: { refuse: 'record.refundAmount > record.paidAmount', message: '退款不能超过已付金额' },
};
const PROSE = { type: 'validation', entity: 'Refund', condition: '同日退款唯一' };

// derive 的整条命令太重,这里只驱动它写出那个警告的那一段判据 —— 与 `derive-domain.mjs` 里
// 的表达式逐字一致,任何一边改了这条会红。
function inertRules(validation) {
  const executable = rule => typeof rule.effect?.refuse === 'string' && rule.effect.refuse.trim()
    ? true
    : Array.isArray(rule.effect?.unique) && rule.effect.unique.length > 0
      ? true
      : typeof rule.effect?.total?.via === 'string' && Boolean(rule.effect.total.via);
  return Object.entries(validation ?? {})
    .filter(([, rule]) => rule && typeof rule === 'object' && !Array.isArray(rule))
    .filter(([, rule]) => !executable(rule))
    .map(([id]) => id);
}

const UNIQUE = { type: 'validation', entity: 'Payment', effect: { unique: ['payDate', 'client'] } };
const TOTAL = {
  type: 'validation',
  entity: 'RefundLine',
  effect: { total: { via: 'order', field: 'amount' }, refuse: '> parent.totalAmount' },
};

test('三种可执行形状都不报,只有散文报', () => {
  // 第一版只认 `effect.refuse`,于是一条写对了 `effect.unique` 的规则被报成「服务端不执行」。
  // 一句假警告比不报更坏:它会让作者去改一条本来就对的规则。实测在一份真载荷上出现过。
  assert.deepEqual(inertRules({ ceiling: REFUSE, dup: UNIQUE, total: TOTAL, prose: PROSE }), ['prose']);
});

test('能执行的不报,执行不了的报', () => {
  assert.deepEqual(inertRules({ ceiling: REFUSE, unique: PROSE }), ['unique']);
  assert.deepEqual(inertRules({ ceiling: REFUSE }), []);
  // 空字符串不算声明 —— 一个写了键但没写内容的 `refuse` 执行不了任何东西。
  assert.deepEqual(
    inertRules({ blank: { type: 'validation', entity: 'Refund', effect: { refuse: '   ' } } }),
    ['blank'],
  );
});

test('derive 里的判据和这里是同一条', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(
    new URL('../scripts/derive-domain.mjs', import.meta.url), 'utf8');
  // 钉的是判据本身,不是它的位置:一个规则「执行不了」当且仅当 `effect.refuse` 不是一个非空
  // 字符串。改写这一句就是改写这条警告的含义。
  // 三种形状一一钉住 —— 漏掉任何一种就是一句假警告。
  assert.match(source, /typeof rule\.effect\?\.refuse === 'string' && rule\.effect\.refuse\.trim\(\)/u);
  assert.match(source, /Array\.isArray\(rule\.effect\?\.unique\) && rule\.effect\.unique\.length > 0/u);
  assert.match(source, /typeof rule\.effect\?\.total\?\.via === 'string'/u);
  // 而且要进必读清单 —— `forge.mjs` 按 `WARNING` 前缀收,一个不在清单里的警告等于没报。
  assert.match(source, /WARNING_UNENFORCED_VALIDATION/u);
});
