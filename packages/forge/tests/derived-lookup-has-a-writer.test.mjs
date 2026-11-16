// `lookupField` 是 `derived` 列的第六个写入者，而 `derived-field-nothing-writes` 的名单上
// 没有它 —— 于是一句正确的声明被报成「没有任何东西写它」，建议的补救是 drop `derived`。
//
// 实测代价：一份会计台账为「只统计已批准分录下的行项」在分录行上声明了 `entryApproval`
// （lookup 到 `JournalEntry.approvalStatus`）。照那条建议做，就是把一个每次读都跟着单据状态
// 走的列，换成一个人手填、审批之后就不对的列。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const source = await readFile(path.join(ROOT, 'scripts/derive-domain.mjs'), 'utf8');
const guard = source.slice(source.indexOf('const orphaned = (entity.fields'),
  source.indexOf("rule: 'derived-field-nothing-writes'"));

test('lookupField 算一个写入者', () => {
  assert.match(guard, /&& !field\?\.lookupField/u, '声明了 lookupField 的列仍会被报成没人写');
});

test('六个写入者一个都不许漏', () => {
  for (const writer of ['autonumber', 'default', 'rollup', 'formula', 'lookupField', 'valueTemplate']) {
    assert.ok(guard.includes(writer), `名单漏了 ${writer}`);
  }
  assert.match(guard, /writtenByWorkflow\.has/u, '名单漏了 workflow');
});

test('警告正文说的和它检查的是同一份名单', () => {
  const note = source.slice(source.indexOf("rule: 'derived-field-nothing-writes'"),
    source.indexOf("rule: 'derived-field-nothing-writes'") + 1400);
  assert.match(note, /`lookupField`/u, '正文还在说它只查 rollup 和 formula');
});
