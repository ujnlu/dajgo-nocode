// `brief` 认得出附件，但从不打开它——于是唯一那次授权 turn 是对着猜测写的。
//
// 一份 24 文件、2478 行的归档实测：三次 redomain，三次改的都是**开跑前就躺在磁盘上**的列形状
// （二十六个 购买数量（日期） 列被当成一个字段、两个同名的 入职日期、一个文件九个无名列另一个
// 十八个）。那趟 31m35s 里命令只占 2m28s，附件这一段占了 19 分钟。这个模块把列名在 brief 时
// 就交出来，代价是几百个 token，省掉的是三次 redomain。
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

import {
  attachmentCandidates,
  attachmentInventory,
  columnInventory,
  PROFILE_PATH,
  resolveAttachment,
  withAttachmentColumns,
} from '../scripts/attachment-columns.mjs';
import { assetPaths } from '../scripts/lib/assets.mjs';
import { scratchDir } from './paths.mjs';

const { scripts } = await assetPaths();
const { summarizeTabularInput } = await import(path.join(scripts, 'tabular-data-pipeline.mjs'));

// 中文散文和文件名之间没有分隔符，所以 `attachmentFiles` 是刻意过捕的。磁盘来裁决。
test('绝对路径一次命中，中文前缀被逐字符裁掉', async () => {
  const exists = async target => target === '/home/me/Downloads/档案.zip';
  assert.equal(
    await resolveAttachment('/home/me/Downloads/档案.zip', { exists }),
    '/home/me/Downloads/档案.zip',
  );
  assert.equal(
    await resolveAttachment('请基于/home/me/Downloads/档案.zip', { exists }),
    '/home/me/Downloads/档案.zip',
  );
  assert.equal(await resolveAttachment('从来不存在.zip', { exists }), null);
  // 裁剪有界：一个长前缀不该变成上百次 access。
  assert.ok(attachmentCandidates('x'.repeat(200)).length <= 40);
});

test('列清单点名那三种要额外字段的形状', () => {
  const summary = { files: [{
    path: 'roster.csv',
    rowCount: 91,
    columns: [
      { name: '姓名' }, { name: '入职日期' }, { name: '入职日期_2' },
      { name: 'unnamed_1' }, { name: 'unnamed_2' },
    ],
  }] };
  const { files, totals } = columnInventory(summary);
  assert.equal(files[0].columnCount, 5);
  // 重名不是噪音：两列的值不同，少声明一个字段就是少一列数据。
  assert.deepEqual(files[0].repeatedNames, ['入职日期_2']);
  assert.equal(files[0].unnamedColumns, 2);
  assert.deepEqual(totals, { files: 1, rows: 91, columns: 5 });
});

test('宽表按上限截断并说清截了多少——profile 整份在磁盘上', () => {
  const columns = Array.from({ length: 38 }, (_, index) => ({ name: `购买数量（${index}）` }));
  const { files } = columnInventory({ files: [{ path: 'stock.csv', rowCount: 12, columns }] }, { perFile: 10 });
  assert.equal(files[0].columns.length, 10);
  assert.equal(files[0].columnsOmitted, 28);
  assert.equal(files[0].columnCount, 38);
});

async function archive(files) {
  const source = await scratchDir('nocode-attach-src-');
  for (const [name, body] of Object.entries(files)) {
    await writeFile(path.join(source, name), body);
  }
  const root = await scratchDir('nocode-attach-root-');
  await mkdir(path.join(root, 'forge'), { recursive: true });
  return { source, root };
}

test('端到端：目录被暂存、剖析，列名回到 brief，整份 profile 落盘', async () => {
  const { source, root } = await archive({
    // 归档里真实存在的两种形状：同名列，和末尾一串无表头列。
    'roster.csv': '序号,姓名,入职日期,入职日期\n1,张三,2025-01-02,2025-03-04\n',
    'stats.csv': '购买日期,数量,,\n2025-06-16,150,3.62,\n',
  });

  const profiled = await attachmentInventory(root, [source], { summarize: summarizeTabularInput });
  assert.ok(profiled, '目录应当被读到');
  assert.deepEqual(profiled.read, [source]);

  const roster = profiled.inventory.files.find(file => file.path === 'roster.csv');
  // 归一化在这里兑现：第二个 入职日期 有了自己的名字，所以载荷作者会给它一个字段。
  assert.deepEqual(roster.repeatedNames, ['入职日期_2']);
  const stats = profiled.inventory.files.find(file => file.path === 'stats.csv');
  // 这个夹具自己就是那条区别：`stats.csv` 末尾两个无表头列里，第一个装着 3.62，第二个一行
  // 都没有。以前两个一起报成「要声明字段」，于是作者给一个整列为空的列也建了字段——每条记录
  // 都空的一列，也正是让实体读起来像 bucket 的东西。
  assert.equal(stats.unnamedColumns, 1);
  assert.deepEqual(stats.emptyColumns, ['unnamed_2']);
  assert.equal(profiled.inventory.totals.files, 2);

  // 索引进上下文，整份留在磁盘——这是 data-profile.mjs 那条 16k token 的测量定下的分工。
  const onDisk = JSON.parse(await readFile(path.join(root, PROFILE_PATH), 'utf8'));
  assert.equal(onDisk.files.length, 2);
  assert.ok(onDisk.files[0].samples, 'samples 只在磁盘上，不进 brief');
  assert.ok(!JSON.stringify(profiled.inventory).includes('张三'), '一行数据都不该进上下文');
});

test('zip 被解开后一样读得到', async t => {
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const { source, root } = await archive({ 'ledger.csv': '月份,金额\n1,100\n2,200\n' });
  // 压缩包也放进会自清理的目录里——扔在 /tmp 根上的那种正是 scratch-hygiene 在防的东西。
  const zip = path.join(await scratchDir('nocode-attach-zip-'), 'archive.zip');
  try {
    await promisify(execFile)('zip', ['-qrj', zip, source]);
  } catch {
    t.skip('这台机器没有 zip');
    return;
  }
  const profiled = await attachmentInventory(root, [zip], { summarize: summarizeTabularInput });
  assert.ok(profiled);
  assert.deepEqual(profiled.inventory.files[0].columns, ['月份', '金额']);
});

test('读不到就退回原来的说法，brief 绝不因此失败', async () => {
  const root = await scratchDir('nocode-attach-none-');
  // 请求里引了一个别的机器上的路径——PRD 里的例子，或者用户手打错了。
  assert.equal(await attachmentInventory(root, ['/nowhere/档案.zip']), null);
  assert.equal(await attachmentInventory(root, []), null);
});

test('没读到附件时，附件块原样不动', () => {
  const attachment = { namedIn: ['档案.zip'], detail: 'x', decide: 'y' };
  assert.deepEqual(withAttachmentColumns(attachment, null), attachment);

  const merged = withAttachmentColumns(attachment, {
    read: ['/tmp/档案.zip'],
    inventory: { files: [], totals: { files: 0, rows: 0, columns: 0 } },
  });
  assert.equal(merged.decide, 'y', '导入那半句仍然成立，没被替换掉');
  assert.match(merged.AUTHOR_AGAINST_THESE, /redomain/u, '要说清晚一步的代价');
  assert.match(merged.note, /checksums/u, 'brief 的 profile 不锁任何东西，得说');
});
