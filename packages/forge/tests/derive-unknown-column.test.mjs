// A View's `columns` are resolved by every surface with
// `view.columns.map(name => fieldContract(entity, name))` followed by
// `.filter(field => field !== null)` — so a column naming a field that does not exist is
// **silently dropped**, and the page renders one field fewer than its author declared with
// every gate green. Nothing anywhere reported it.
//
// Measured on this repo's own 宴喜楼 payload: `columns: ['公开文档名称', …]` where the PRD's
// own label is 办公文档名称 — `公开文档名称` appears zero times in the 8,781-line document.
// The string survived into `contract.ts` verbatim, `BoardView` dropped it, and the column
// simply was not there. One character.
//
// Refused rather than reported, unlike the gates that read request text and therefore have
// to be calibrated: a string matching neither a field `name` nor a field `label` on that
// entity names nothing, by construction. There is no reading of it that is correct.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { deriveDomain } from '../scripts/derive-domain.mjs';

const root = () => mkdtemp(path.join(tmpdir(), 'forge-derive-column-'));

async function withBrief(appRoot) {
  await mkdir(path.join(appRoot, 'forge'), { recursive: true });
  await writeFile(
    path.join(appRoot, 'forge/brief.json'),
    JSON.stringify({ domain: { generationLocale: { locale: 'zh-CN', currency: 'CNY' } } }),
  );
}

const payload = (columns) => ({
  name: '宴会知识库',
  entities: [
    {
      name: 'KnowledgeAsset',
      label: '营销知识资产',
      fields: [
        { name: 'field5', label: '分享标题', type: 'text' },
        { name: 'field17', label: '办公文档名称', type: 'text' },
        { name: 'createdDate', label: '创建日期', type: 'date' },
      ],
    },
  ],
  views: [{ id: 'knowledge-document', type: 'EntityList', title: '办公文档库', entity: 'KnowledgeAsset', columns }],
});

const derive = async (columns) => {
  const appRoot = await root();
  await withBrief(appRoot);
  return deriveDomain(appRoot, payload(columns), { prompt: '宴会知识库，办公文档名称与分享标题' });
};

test('一个不存在的列被拒绝，而不是静默消失', async () => {
  const failed = await derive(['公开文档名称', 'createdDate']).then(() => null, error => error);
  assert.ok(failed, '一个指向不存在字段的列必须被拒绝');
  assert.match(failed.message, /^DERIVE_INVALID: view knowledge-document declares column\(s\)/u);
  // 近似匹配是这条检查一半的价值：成因几乎总是打字错误，或凭记忆而不是照文档写标签。
  assert.match(failed.message, /公开文档名称 \(did you mean "办公文档名称"\?\)/u);
  // 拒绝要说清后果——否则读者会以为只是少了个列名，而不是「页面会比载荷少画一个字段」。
  assert.match(failed.message, /dropped by the renderer without a word/u);
  // 并且列出可选项，这样修正不需要再去翻载荷。
  assert.match(failed.message, /Declared fields: field5, field17, createdDate\./u);
});

test('按字段名和按标签写的列都算数', async () => {
  // 两种写法都是合法的：载荷里大量字段没有 name（PRD 表格只给了中文标签），
  // 所以按标签声明列是正常用法，不能只认 name。
  // `deriveDomain` 返回的是 `authored` 那一块（packDir / counts / …），status 是 CLI 包上去的。
  // 这里断言的是「没有抛出，且真的写出了这个视图」，而不是一个它从来不返回的键。
  for (const columns of [['field17', 'field5'], ['办公文档名称', '分享标题'], ['field17', '分享标题']]) {
    const ok = await derive(columns);
    assert.equal(ok.counts.views, 1, `${columns.join(',')} 应当通过`);
  }
});

test('没有声明列的视图不受影响', async () => {
  const ok = await derive(undefined);
  assert.equal(ok.counts.views, 1);
});
