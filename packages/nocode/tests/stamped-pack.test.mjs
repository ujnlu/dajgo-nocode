// 一个包不是领域，是一份章节目录——brief 这一轮就该说出来。
//
// `tob/smart-eldercare-platform`：78 个实体里 69 个叫 `Capability311`…，标签是 PRD 的 §3 小节
// 标题，字段是同一套模板盖了 69 遍。一份养老 PRD 匹配到它，覆盖率 77%——高到 `scaffold` 会直接
// 建，而建出来是 69 张字段几乎相同、名字是菜单名的表。
//
// 语料标定：三件套（`<标签>名称`+`<标签>编号`+`<标签>说明`）在 416 个包里只有这一个命中。
// 「客户名称」这种正常中文字段单独出现不会被判死。
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { entityIsStamped, stampedEntities, stampedPackNote } from '../scripts/stamped-pack.mjs';
import { scratchDir } from './paths.mjs';
import { requestHash } from '../scripts/delivery-decision.mjs';

const stamped = label => ({
  name: 'X', label,
  fields: [`${label}名称`, `${label}编号`, '责任人', `${label}说明`].map(l => ({ name: l, label: l })),
});

test('三件套齐了才算盖章，单独一个「客户名称」不算', () => {
  assert.equal(entityIsStamped(stamped('机构管理')), true);
  assert.equal(entityIsStamped({
    name: 'Client', label: '客户',
    fields: [{ name: 'name', label: '客户名称' }, { name: 'phone', label: '联系电话' }],
  }), false, '正常中文字段标签不该被判死');
});

test('语料里的那个包会被认出来', async () => {
  const { readFile } = await import('node:fs/promises');
  const { assetPaths } = await import('../scripts/lib/assets.mjs');
  const packs = (await assetPaths()).packs;
  const definition = JSON.parse(await readFile(
    path.join(packs, 'tob/smart-eldercare-platform/app-definition.json'), 'utf8'));
  const { total, stamped: hits } = stampedEntities(definition);
  assert.ok(hits.length / total >= 1 / 3, `期待这个包过门槛，实际 ${hits.length}/${total}`);
});

test('语料里其它包不该被认成盖章包', async () => {
  const { readFile, readdir } = await import('node:fs/promises');
  const { assetPaths } = await import('../scripts/lib/assets.mjs');
  const packs = (await assetPaths()).packs;
  const offenders = [];
  for (const audience of ['tob', 'toc']) {
    for (const slug of await readdir(path.join(packs, audience))) {
      const file = path.join(packs, audience, slug, 'app-definition.json');
      const definition = await readFile(file, 'utf8').then(JSON.parse).catch(() => null);
      if (!definition) continue;
      const { total, stamped: hits } = stampedEntities(definition);
      if (total > 0 && hits.length / total >= 1 / 3) offenders.push(`${audience}/${slug}`);
    }
  }
  assert.deepEqual(offenders, ['tob/smart-eldercare-platform'],
    '门槛是按这一个包标定的；多出来的每一个都得先看过再说');
});

test('brief 之后读得到这条，没有 brief.json 就不说话', async () => {
  const root = await scratchDir('stamped-pack-');
  assert.equal(await stampedPackNote(root), null, '没有 forge/brief.json 时不出声');
  await mkdir(path.join(root, 'forge'), { recursive: true });
  // forge 写的真实形状：所选包在 `domain.selectedPacks`，顶层没有 `packs`。这道门原来只读
  // 顶层 `packs`，夹具也照着写，于是测试全绿而门在真实 root 上从没响过。
  await writeFile(path.join(root, 'forge/brief.json'),
    JSON.stringify({ schemaVersion: 1, domain: { selectedPacks: ['tob/smart-eldercare-platform'], matchStatus: 'matched' } }));
  const note = await stampedPackNote(root);
  assert.ok(note, '解析到那个包时必须出声（真实 brief 形状）');
  await writeFile(path.join(root, 'forge/brief.json'),
    JSON.stringify({ packs: ['tob/smart-eldercare-platform'] }));
  assert.ok(await stampedPackNote(root), '扁平的 `packs` 也还认');
  assert.equal(note.pack, 'tob/smart-eldercare-platform');
  assert.match(note.decide, /derive/u, '出路是自己写领域');
});

// The gate, not just the note. `brief` printed this two commands and one model turn before
// the decision it is about, and the pack still resolves at 77% coverage — enough for
// `scaffold` to build 69 near-identical tables named after a document's section headings.
// The run this was written for chose `derive` instead, and the header above calls that what
// it was: 运气，不是提示. Calibrated at 1 pack in 416, so the escape hatch is one nobody has
// had to type.
test('scaffold refuses a table-of-contents pack, and names the command that produces a domain', async () => {
  const { spawnSync } = await import('node:child_process');
  const root = await scratchDir('stamped-gate-');
  await mkdir(path.join(root, 'forge'), { recursive: true });
  const request = 'Build a server-backed eldercare management system for staff to register residents, record care plans and manage facility operations. Persist these shared business records on the server.';
  await writeFile(path.join(root, 'forge/user-prompt.md'), request);
  await writeFile(path.join(root, 'forge/delivery-decision.json'), JSON.stringify({
    schemaVersion: 1, requestHash: requestHash(request), mode: 'server',
    evidence: [{start: 0, end: request.length, text: request, scope: 'current', purpose: 'business-authority', mode: 'server'}],
  }));
  await writeFile(path.join(root, 'forge/brief.json'),
    JSON.stringify({ schemaVersion: 1, domain: { selectedPacks: ['tob/smart-eldercare-platform'], matchStatus: 'matched' } }));

  const cli = path.join(import.meta.dirname, '..', 'nocode.mjs');
  const run = spawnSync(process.execPath, [cli, 'scaffold', root], { encoding: 'utf8' });
  assert.equal(run.status, 1, 'a blocked scaffold exits non-zero');
  const result = JSON.parse(run.stdout.trim().split('\n').at(-1));
  assert.equal(result.code, 'NOCODE_PACK_IS_A_TABLE_OF_CONTENTS');
  assert.equal(result.stamped, 69);
  assert.match(result.fix, /nocode derive/u);
  assert.match(result.fix, /--allow-stamped-pack/u, 'and the way past it, for the run that means it');
});
