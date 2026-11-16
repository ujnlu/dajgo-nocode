import assert from 'node:assert/strict';
import test from 'node:test';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

import { payloadFields, payloadIndex, payloadIndexResult, selectedKeys } from '../scripts/payload-index.mjs';

const run = promisify(execFile);
const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'nocode.mjs');

// 退休掉的那条决定写在 nocode.mjs 里：「section flag 考虑过、故意不做」。它对危险的判断是对的，
// 对结果的判断不对——实测一次运行整份取了 5 次：86.7KB / 44 键，第一次就被 harness 截断，
// 之后四次是 `node -e` 切键。整份从来没被完整读到过一次。
const help = {
  usage: 'node forge.mjs derive <root> --stdin',
  shape: '{ name, entities: [...] }',
  views: `[{ id, type, title }] — \`type\` is the key, and it is not spelled \`kind\`. ${'x'.repeat(900)}`,
  roles: `Any one of three, all normalized to the same contract: (a) id-keyed map ${'y'.repeat(900)}`,
  commands: { actions: 'a', workflows: 'b', queries: 'c' },
};

test('短键整份印出来，长键只留一行', () => {
  const { inline, index, bytes } = payloadIndex(help);
  assert.deepEqual(Object.keys(inline), ['usage', 'shape', 'commands'], 'commands 是对象但很短');
  assert.deepEqual(index.map(row => row.key), ['views', 'roles']);
  assert.ok(bytes > 1800);
  // 索引行要说清这个键是干什么的，否则读者只能靠键名猜，那就还得整份取一次。
  assert.match(index[0].opens, /^\[\{ id, type, title \}\]/u);
  assert.ok(index[0].opens.length <= 131);
  assert.equal(index[0].bytes, JSON.stringify(help.views).length);
});

test('对象值的索引行给出它自己的键，不给一段散文', () => {
  const { index } = payloadIndex({ ...help, commands: { a: 'x'.repeat(900), b: 1 } });
  assert.equal(index.find(row => row.key === 'commands').opens, '{ a, b }');
});

test('结果里带着整份文档的绝对路径和两条取法', () => {
  const result = payloadIndexResult(help, { which: 'derive', documentPath: '/tmp/nocode-payload-derive.json' });
  assert.equal(result.usage, help.usage, '脊梁那几个键原样在顶层');
  assert.equal(result.documentPath, '/tmp/nocode-payload-derive.json');
  assert.match(result.read, /--key <a,b>/u);
  assert.match(result.read, /--whole/u);
});

test('--key 取到的是原文；键名错了要点名并给出全表', () => {
  assert.deepEqual(selectedKeys(help, 'views,usage'), { views: help.views, usage: help.usage });
  const refused = selectedKeys(help, 'vieww');
  assert.equal(refused.code, 'NOCODE_PAYLOAD_KEY_UNKNOWN');
  assert.match(refused.detail, /vieww/u);
  assert.ok(refused.keys.includes('views'), '错的键往往是猜的，把全表给出去');
  // 拒绝信要把两套词表都给出去：节名一套、载荷顶层字段一套，读者猜错的正是这两套的混淆。
  assert.deepEqual(refused.payloadFields, ['name', 'entities']);
  assert.match(refused.detail, /not a top-level payload field/u);
});

// 实测的一次误用：`--key name,audience,locale,dir,entities,landingPlan` —— 读者把「索引的键」
// 读成「载荷的键」。前四个是 shape 里声明的载荷字段，契约对它们的全部说法就是 shape 那一行；
// 后两个哪一边都不是。以前六个一起拒，等于把契约真有的答案也扣下了。
test('载荷字段名落到 shape 并说明；哪边都不是的列在 unknown 里，全错才拒', () => {
  const shaped = {
    ...help,
    shape: '{ name, subtitle?, audience?: "tob"|"toc", locale?: BCP-47 tag, entities: [{ name, label, fields: [{ name, type }] }], roles?, views? }',
  };
  assert.deepEqual(payloadFields(shaped), ['name', 'subtitle', 'audience', 'locale', 'entities', 'roles', 'views'],
    '只取花括号第一层的标识符：嵌套的 label/type 和 "tob" 这种引号值都不算');
  assert.deepEqual(payloadFields({ shape: 42 }), [], 'shape 不是字符串就没有字段可读');

  const viaShape = selectedKeys(shaped, 'name,audience,views');
  assert.deepEqual(Object.keys(viaShape), ['views', 'shape', 'note'], '节原样印，shape 只印一次，再加一条说明');
  assert.equal(viaShape.shape, shaped.shape);
  assert.match(viaShape.note, /^name, audience: top-level payload fields/u);
  assert.equal(selectedKeys(shaped, 'name,shape').shape, shaped.shape, '自己点了 shape 就不再重复加');

  const mixed = selectedKeys(shaped, 'name,dir,landingPlan');
  assert.equal(mixed.status, undefined, '有一个能答就不算拒绝');
  assert.equal(mixed.shape, shaped.shape);
  assert.deepEqual(mixed.unknown.names, ['dir', 'landingPlan']);
  assert.match(mixed.unknown.detail, /dir, landingPlan/u);
  assert.ok(mixed.unknown.keys.includes('views') && mixed.unknown.payloadFields.includes('entities'));

  const allWrong = selectedKeys(shaped, 'dir,landingPlan');
  assert.equal(allWrong.code, 'NOCODE_PAYLOAD_KEY_UNKNOWN');
  assert.match(allWrong.detail, /not a section .* and not a top-level payload field: dir, landingPlan/u);
});

test('CLI：默认印索引，--whole 印整份，整份落盘且能按键取', async () => {
  const indexed = await run(process.execPath, [cli, 'payload', 'derive'], { maxBuffer: 1e8 });
  const result = JSON.parse(indexed.stdout);
  const whole = await run(process.execPath, [cli, 'payload', 'derive', '--whole'], { maxBuffer: 1e8 });
  assert.ok(indexed.stdout.length * 4 < whole.stdout.length, '索引要比整份小一个量级，这是它存在的理由');
  assert.ok(result.shape && result.usage, '写载荷的骨架不进索引，直接给');
  assert.ok(result.keys.length > 20);

  // 指过去的那份文档要真的在，而且是整份 —— 被指着去读一个不存在的文件是这条修复自己的反面。
  const onDisk = JSON.parse(await readFile(result.documentPath, 'utf8'));
  assert.deepEqual(Object.keys(onDisk), Object.keys(JSON.parse(whole.stdout)));

  const picked = JSON.parse((await run(process.execPath, [cli, 'payload', 'derive', '--key', 'views'], { maxBuffer: 1e8 })).stdout);
  assert.deepEqual(Object.keys(picked), ['views']);
  assert.equal(picked.views, onDisk.views);
});
