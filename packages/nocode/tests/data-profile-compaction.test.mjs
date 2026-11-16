import assert from 'node:assert/strict';
import test from 'node:test';

import { compactProfile } from '../scripts/data-profile.mjs';

// 压缩的是剖析文档，不是任何带 `files` 的东西。
//
// 判据原来只有一句 `Array.isArray(profile.files)`，而 forge 的拒绝也可以用 `files` 这个词 ——
// `data --apply` 报「哪些文件既没映射也没跳过」时就用了。于是那份拒绝被当成剖析压缩：每条发现
// 在读者拿到的那一份里变成 `{}`，随后 nocode.mjs 又把压缩结果写回 `forge/data-profile.json`，
// 也就是写 `fieldMap` 时要读的那份文档。下一轮读到的剖析里一列都没有。
const profile = {
  status: 'mapping-required',
  write: '/run/generated-app/industry/data-mapping.json',
  files: [{
    path: 'staff.csv',
    rows: 4,
    columns: ['姓名', '手机号', '订单数'],
    uniqueColumns: ['姓名'],
    samples: [{ 姓名: '张伟' }],
  }],
};

test('剖析文档照旧压缩：列只留数量，唯一列留原样', () => {
  const compact = compactProfile(profile);
  assert.equal(compact.files[0].columns, 3, '列名留在磁盘上，进上下文的是数量');
  assert.deepEqual(compact.files[0].uniqueColumns, ['姓名']);
  assert.equal(compact.profilePath, 'forge/data-profile.json');
});

test('没有 tabular 输入的剖析也是剖析', () => {
  assert.ok(compactProfile({ ...profile, status: 'no-tabular-input', files: [] }));
});

test('`--apply` 的拒绝不是剖析，哪怕它带着 files', () => {
  // 出事时的原形：拒绝把发现放在 `files` 下。
  const refusal = {
    status: 'blocked',
    detail: 'the mapping has 3 problem(s)',
    files: ['2 profiled file(s) are neither mapped nor skipped: periods.csv, 归档说明.csv.'],
    rows: ['staff.csv: 1 source column(s) are not in `fieldMap`: 状态.'],
  };
  assert.equal(compactProfile(refusal), null, '压不动就原样转发，而不是压成一堆空对象');
  // 键名那一侧也已经分开，两道防线各自成立。
  assert.equal(compactProfile({ ...refusal, files: undefined, unmappedFiles: refusal.files }), null);
});
