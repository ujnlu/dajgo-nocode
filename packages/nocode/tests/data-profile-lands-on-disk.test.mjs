import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

import { scratchDir } from './paths.mjs';

const run = promisify(execFile);
const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'nocode.mjs');

// 「每一个列名和样本行都完整地在 `forge/data-profile.json` 里」—— 这句话随剖析结果一起打出去，
// 而那个文件可以根本不存在：`writeFile` 不会建目录，`data` 又完全可能是这个根目录下的第一条
// 命令，失败被 `.catch(() => {})` 吞掉。于是被指着去读的那份文档不在，写 `fieldMap` 时手里
// 一个列名都没有。
async function staged() {
  const root = await scratchDir('nocode-data-profile-');
  const industry = path.join(root, 'generated-app', 'industry');
  await mkdir(industry, { recursive: true });
  await writeFile(path.join(industry, 'final-app-definition.json'), JSON.stringify({
    app: {
      name: '员工台账',
      entities: [{
        name: 'Staff',
        label: '员工',
        fields: [
          { name: 'status', label: '状态', type: 'status', options: [{ value: 'active' }] },
          { name: 'staffName', label: '姓名', type: 'text' },
        ],
      }],
      views: [{ id: 'staff', type: 'List', entity: 'Staff', label: '员工' }],
    },
  }));
  const attachment = path.join(root, 'attachment');
  await mkdir(attachment, { recursive: true });
  await writeFile(path.join(attachment, 'staff.csv'), '姓名,状态\n张伟,active\n李娜,active\n');
  return { root, attachment };
}

test('`forge/` 不存在时，剖析文档照样落盘', async () => {
  const { root, attachment } = await staged();
  await assert.rejects(access(path.join(root, 'forge')), '前提：这一步之前根目录下没有 forge/');
  const { stdout } = await run(process.execPath, [cli, 'data', root, attachment]);
  const emitted = JSON.parse(stdout);
  assert.equal(emitted.profilePath, 'forge/data-profile.json');

  // 被指着去读的那份文档要真的在，而且带着压缩掉的那部分：列名和样本行。
  const onDisk = JSON.parse(await readFile(path.join(root, 'forge/data-profile.json'), 'utf8'));
  const staff = onDisk.files.find(file => file.path === 'staff.csv');
  // 名字自己一份:读这份文档的不总是 JS —— 一次真实的运行用 python 打开它、按 `headers`
  // 取列名、`KeyError` 就停了。下面那行取第一个空格前的一段,列名带空格时会静默取错。
  assert.deepEqual(staff.headers, ['姓名', '状态']);
  assert.deepEqual(staff.columnDigests.map(digest => digest.split(' ')[0]), ['姓名', '状态']);
  assert.ok(staff.samples.length > 0, '样本行留在磁盘上，这正是 profilePath 指过去的理由');
  // 进上下文的那一份只留列数。
  assert.equal(emitted.files.find(file => file.path === 'staff.csv').columns, 2);
});
