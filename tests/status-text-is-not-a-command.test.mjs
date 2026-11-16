import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

// 中文的状态词是动词加后缀,所以一条读文本的「命令」规则必然吞掉状态。
//
// `inertActionFailures` 抓的是「读起来像命令、却点不动」的死文本。它的动词表里有「处理」,
// 尾部允许 20 个字符,于是「处理中」「处理中 1」整条命中——而它的豁免表
// (`inertStatusOrNounPattern`) 只列了**裸动词**「处理」。
//
// 实测 tob-coldchain-ops 泳道(18 条路由,1440px):
//   /exception-tickets  「处理中 1」(状态分组标题) +「处理中」(卡片上的状态)
//   /exception-detail   「处理中」——在 `li[data-lifecycle-state=处理中]` 里,是流程步进器的一步
//   /ops-overview       「处理中 1」
// 三处都不是命令。按这些发现去改产品,就是把状态计数、字段值和流程步骤做成按钮。
//
// 修法是让检查读产品**已经写出来的**语义,而不是放宽规则:这三处各自都带着说明自己是什么的
// 属性,`inertActionFailures` 的排除条件里原本就有这一族出口,只是没有把它们列全——
// `data-status` 和 `data-business-status` 在本仓甚至**没有任何产生方**,出口写了一端、
// 另一端从来没接上(`StatusChip` 现在补上了 `data-status`)。
//
// 真正该被这条规则抓住的东西没有变:一张 hover 会亮、点不动的卡片,由 `pointerInertControl`
// 用 `cursor: pointer` 抓——那才是作者自己声明的意图。

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const collector = await readFile(
  path.join(ROOT, 'packages/shared/scripts/browser-qa-collector.mjs'), 'utf8');
const statusChip = await readFile(
  path.join(ROOT, 'packages/nocode/template-fragment/structures/status-tone.tsx'), 'utf8');

// 从 collector 源码里读它自己的两条模式,而不是在这里抄一份:抄一份就会和实现分家。
const actionPattern = /const inertActionPattern = (\/.*\/[a-z]*);/u.exec(collector)?.[1];
const nounPattern = /const inertStatusOrNounPattern = (\/.*\/[a-z]*);/u.exec(collector)?.[1];
const exemptSelector = /!element\.closest\('(\[data-record-id\][^']*)'\)/u.exec(collector)?.[1];

test('the rule really does read a Chinese status word as a command', () => {
  // 这条不是在测边界,是在记录根因:豁免存在的理由就是这两行的落差。
  assert.ok(actionPattern && nounPattern, '两条模式在 collector 里都要能找到');
  const isAction = source => new RegExp(source.slice(1, source.lastIndexOf('/')), 'u');
  const action = isAction(actionPattern);
  const noun = isAction(nounPattern);
  assert.ok(action.test('处理中'), '「处理中」本来就命中动词模式');
  assert.ok(action.test('处理中 1'), '带计数的状态标题同样命中');
  assert.ok(noun.test('处理'), '裸动词有豁免');
  assert.ok(!noun.test('处理中'), '加了后缀就没有豁免了 —— 这正是要靠属性排除的原因');
});

test('every semantic marker the renderer writes is in the exemption', () => {
  assert.ok(exemptSelector, '排除选择器不见了');
  for (const marker of [
    '[data-record-id]',        // 一行记录
    '[data-status]',           // 状态芯片
    '[data-business-status]',
    '[data-field-value]',      // 字段的值 —— 数据,不是命令
    '[data-lifecycle-state]',  // 流程步进器的一步
  ]) {
    assert.ok(exemptSelector.includes(marker), `${marker} 不在排除条件里`);
  }
});

test('the status chip actually emits the attribute the exemption looks for', () => {
  // `data-status` 曾经只存在于排除条件里:一个出口写了一端、另一端没有任何产生方,
  // 于是它豁免不了任何东西。两端必须一起钉。
  assert.match(statusChip, /data-status=\{state\}/u,
    'StatusChip 不再输出 data-status,排除条件就又变回一句空话');
});

test('the pointer-cursor rule is still the one that catches a fake card', () => {
  // 排除条件放宽之后,这条规则原本的出处(通知中心那种 hover 会亮、点不动的卡片)
  // 靠的是它,不是文本。它要是没了,上面的放宽就变成了真的放过。
  assert.match(collector, /export function pointerInertControl/u);
  assert.match(collector, /if \(cursor !== 'pointer'\) return false;/u);
});
