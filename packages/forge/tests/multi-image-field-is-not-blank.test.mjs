import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fixtureIntegrityGate } from '../scripts/fixture-integrity.mjs';

// 在 `/home/ubuntu/lhs/dajago/justice-apps/pms-r2` 这份交付上量到的：请求写「图片（多张）」，
// 载荷按 `payload derive` 的 `batchUpload` 帮助声明 `batchUpload: true`，种子给每条记录三张
// 不同的真图，这道门却报「`images`: 9 of 9 records are blank」，并让作者去掉这个字段 ——
// 正好是反的。根因是这一段只认 `typeof value === 'string'`，把数组数成空白。
const url = id => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=1200&q=70`;

async function root(records) {
  const dir = await mkdtemp(path.join(tmpdir(), 'multi-image-'));
  await mkdir(path.join(dir, 'industry'), { recursive: true });
  await writeFile(path.join(dir, 'industry/final-app-definition.json'), JSON.stringify({
    app: {
      entities: [{
        name: 'Product', label: '产品',
        fields: [
          { name: 'name', label: '产品名称', type: 'text' },
          { name: 'images', label: '图片', type: 'image', batchUpload: true },
        ],
      }],
    },
  }));
  await writeFile(path.join(dir, 'industry/fixture-plan.json'), JSON.stringify({
    entities: [{ entity: 'Product', mode: 'initial-data', records }],
  }));
  return dir;
}
const blanks = result => (result.problems ?? []).filter(p => p.what === 'media field with no value');
const repeats = result => (result.problems ?? []).filter(p => p.what === 'one image repeated');

test('一列存着三张真图的多图字段不算空白', async () => {
  const result = await fixtureIntegrityGate(await root([
    { name: '甲', images: [url('photo-a'), url('photo-b'), url('photo-c')] },
    { name: '乙', images: [url('photo-d'), url('photo-e'), url('photo-f')] },
    { name: '丙', images: [url('photo-g'), url('photo-h'), url('photo-i')] },
  ]));
  assert.deepEqual(blanks(result), [], `多图字段被误判为空白：${JSON.stringify(blanks(result))}`);
});

test('三条记录都指向同一张图，仍旧要被判成重复', async () => {
  const result = await fixtureIntegrityGate(await root([
    { name: '甲', images: [url('photo-a')] },
    { name: '乙', images: [url('photo-a')] },
    { name: '丙', images: [url('photo-a')] },
  ]));
  assert.ok(repeats(result).length > 0, `重复没有被抓到：${JSON.stringify(result.problems)}`);
});

test('数组里全是空串，仍旧算空白', async () => {
  const result = await fixtureIntegrityGate(await root([
    { name: '甲', images: ['', ''] },
    { name: '乙', images: [] },
    { name: '丙', images: [url('photo-a')] },
  ]));
  assert.ok(blanks(result).length > 0, `真的空白没有被抓到：${JSON.stringify(result.problems)}`);
});
