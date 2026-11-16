import assert from 'node:assert/strict';
import test from 'node:test';

import { narrowedProfileNote } from '../scripts/data-profile.mjs';

// 一次真实运行的形状：`brief` 剖了 24 个文件 2643 行，`data --apply` 被两条空行的
// `FIXTURE_PLAN_INVALID` 挡下，于是把 5 个文件复制进 `clean-data/` 重新剖析。19 个文件
// 和约 2490 行在两条命令之间离开了这个产品，交付出来的台账只剩活下来的那 5 个 —— 全程
// 没有任何一句话提过另外 19 个：剖析文档被整份替换了，后面每道门读的都是新的那一份。
const archive = {
  status: 'mapping-required',
  files: [
    { path: 'beverages.csv', rows: 987 },
    { path: 'snacks.csv', rows: 808 },
    { path: 'ice-cream.csv', rows: 119 },
    { path: 'equipment-roster.csv', rows: 79 },
    { path: 'monthly-expense-2025.csv', rows: 15 },
  ],
};
const cleaned = {
  status: 'mapping-required',
  files: [
    { path: 'equipment-roster.csv', rows: 79 },
    { path: 'monthly-expense-2025.csv', rows: 12 },
  ],
};

test('子集重剖析要点名被丢掉的文件和行数', () => {
  const note = narrowedProfileNote(archive, cleaned);
  assert.equal(note.droppedFiles, 3);
  assert.equal(note.droppedRows, 987 + 808 + 119);
  assert.deepEqual(note.dropped.map(file => file.path), ['beverages.csv', 'snacks.csv', 'ice-cream.csv']);
  assert.match(note.decide, /skip/, '两条出路都要说：sources 或 skip');
});

test('同一批文件被清洗过（行数变少、文件没少）不是窄化', () => {
  // 这是文档认可的工作顺序，报它只会把真正的那条埋掉。
  assert.equal(narrowedProfileNote(archive, { ...archive, files: archive.files.map(file => ({ ...file, rows: 1 })) }), null);
});

test('目录里多了文件、或路径带前缀，都不算丢', () => {
  assert.equal(narrowedProfileNote(cleaned, archive), null);
  const nested = { status: 'mapping-required', files: archive.files.map(file => ({ ...file, path: `input/${file.path}` })) };
  assert.equal(narrowedProfileNote(archive, nested), null, '按文件名比，不按目录');
});

test('空剖析不是窄化：forge 自己会说它什么都没找到', () => {
  assert.equal(narrowedProfileNote(archive, { status: 'no-tabular-input', files: [] }), null);
  assert.equal(narrowedProfileNote(null, archive), null);
});

// 上面那些是纯函数。这一条走真的 CLI：判据得是「命令自己说出来」，不是「函数返回了对象」——
// 出事的路径是 nocode.mjs 里那次写盘，函数再对，没接上就还是静默。
import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { scratchDir } from './paths.mjs';

const run = promisify(execFile);
const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'nocode.mjs');

test('第二次剖析只带一半文件时，data 点名少掉的那些，并记到剖析文档里', async () => {
  const root = await scratchDir('nocode-data-narrowing-');
  const industry = path.join(root, 'generated-app', 'industry');
  await mkdir(industry, { recursive: true });
  await writeFile(path.join(industry, 'final-app-definition.json'), JSON.stringify({
    app: {
      name: '行政台账',
      entities: [{ name: 'Staff', label: '员工', fields: [{ name: 'staffName', label: '姓名', type: 'text' }] }],
      views: [{ id: 'staff', type: 'List', entity: 'Staff', label: '员工' }],
    },
  }));
  const whole = path.join(root, 'attachment');
  await mkdir(whole, { recursive: true });
  await writeFile(path.join(whole, 'staff.csv'), '姓名,月份\n张伟,1\n李娜,2\n');
  await writeFile(path.join(whole, 'beverages.csv'), '名称,数量\n气泡水,150\n咖啡,120\n');
  const subset = path.join(root, 'clean-data');
  await mkdir(subset, { recursive: true });
  await writeFile(path.join(subset, 'staff.csv'), '姓名,月份\n张伟,1\n李娜,2\n');

  await run(process.execPath, [cli, 'data', root, whole]);
  const second = await run(process.execPath, [cli, 'data', root, subset]);
  const emitted = JSON.parse(second.stdout);
  const narrowed = emitted.NOCODE_ATTACHMENT_NARROWED;
  assert.ok(narrowed, '窄化要出现在 stdout 上，不是只写在磁盘上');
  assert.deepEqual(narrowed.dropped.map(file => file.path), ['beverages.csv']);
  assert.equal(narrowed.droppedRows, 2);
  assert.match(second.stderr, /NOCODE_ATTACHMENT_NARROWED/);

  // 跟着剖析一起落盘：`--apply` 的回执要能再说一遍，而那是几轮之后的事。
  const onDisk = JSON.parse(await readFile(path.join(root, 'forge/data-profile.json'), 'utf8'));
  assert.equal(onDisk.narrowedFrom.droppedFiles, 1);
  assert.deepEqual(onDisk.files.map(file => file.path), ['staff.csv'], '文档本身仍是新那份');
});
