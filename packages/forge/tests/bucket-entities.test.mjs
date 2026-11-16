import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

// 一个实体的字段叫 `field3` / `原始扩展列1`，那它不是业务记录，是个桶。
//
// 同一份 24 文件档案：一次一台账一实体，交付 35 个destination（雪糕采购 / 礼盒库存 /
// 团建费用 / 心愿单）；下一次折成 3 个通用桶，交付 17 个，列头印着「原始字段1」。
// 行两种都导得进去，每一道门两种都是绿的 —— 差别只在导航说的是业务还是导入器。

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const source = await readFile(path.join(ROOT, 'scripts/derive-domain.mjs'), 'utf8');
const ORDINAL = eval(source.match(/const ORDINAL_FIELD = (\/.*\/iu);/u)[1]);
const isBucket = fields => fields.length >= 4
  && fields.filter(field => ORDINAL.test(field.name ?? '') || ORDINAL.test(field.label ?? '')).length >= 3
  && fields.filter(field => ORDINAL.test(field.name ?? '') || ORDINAL.test(field.label ?? '')).length * 2 >= fields.length;

const named = (...names) => names.map(name => ({ name, label: name }));

test('the delivered bucket is reported', () => {
  // 那次交付的 `其他原始台账`，逐字。
  assert.ok(isBucket([
    { name: 'ledgerIdentity', label: '台账记录编号' },
    { name: 'sourceFile', label: '来源文件' },
    ...[1, 2, 3, 4, 5, 6, 7].map(index => ({ name: `field${index}`, label: `原始字段${index}` })),
  ]));
});

test('an entity that names its own columns is not', () => {
  assert.ok(!isBucket(named('model', 'usage', 'stockQuantity', 'purchasedTotal', 'remarks')));
  // 一两个真没表头的列（`brief` 的 unnamedColumns）是诚实的答案，不该被报。
  assert.ok(!isBucket([...named('name', 'quantity', 'price'), { name: 'extra1', label: '原始扩展列1' }]));
  assert.ok(!isBucket([...named('name', 'quantity', 'price'),
    { name: 'extra1', label: '原始扩展列1' }, { name: 'extra2', label: '原始扩展列2' }]));
});

test('a short entity is never a bucket', () => {
  assert.ok(!isBucket([{ name: 'field1' }, { name: 'field2' }, { name: 'field3' }]));
});

// 语料标定：这个信号在写对了的产品上零误报，而这是它够格成为一道门的全部理由。
test('none of the 416 shipped packs names a field this way', async () => {
  const dir = path.join(ROOT, 'precomputed/packs');
  const files = await readdir(dir);
  assert.ok(files.length >= 400, `语料只剩 ${files.length} 个 pack`);
  let fields = 0;
  const hits = [];
  for (const file of files) {
    const pack = JSON.parse(await readFile(path.join(dir, file), 'utf8'));
    for (const entity of pack.entities ?? []) {
      for (const field of entity.fields ?? []) {
        fields += 1;
        if (ORDINAL.test(field.name ?? '') || ORDINAL.test(field.label ?? '')) {
          hits.push(`${pack.pack} ${entity.name}.${field.name}`);
        }
      }
    }
  }
  assert.ok(fields > 10000, `只扫到 ${fields} 个字段，语料没读全`);
  assert.deepEqual(hits, [], '语料上零误报是这个信号可以被报出来的理由');
});

// 第四次同一个形状：上一版把判据钉在前缀表上（field / extra / column…），下一次跑就换成
// `sourceColumn1` … `sourceColumn18` 走过去了，首页照旧印着编号列。所以改成判结构。
const ordinalRuns = eval(`(${source.match(/function ordinalRuns\(fields\) \{[\s\S]*?\n\}/u)[0]})`);

test('a renamed prefix does not walk past it', () => {
  const renamed = Array.from({ length: 18 }, (_, index) => ({ name: `sourceColumn${index + 1}` }));
  assert.equal(ordinalRuns(renamed).length, 1, 'sourceColumn1..18 是一串占位列，换个前缀不该躲开');
  // 而附件指引明写「购买数量（1.19）… 是 N 个字段不是一个」——后缀是日期，不连续、不从 1 起。
  assert.deepEqual(ordinalRuns([{ name: 'purchase0119' }, { name: 'purchase0120' },
    { name: 'purchase0204' }, { name: 'purchase0218' }]), []);
  assert.deepEqual(ordinalRuns([{ name: 'note1' }, { name: 'note2' }]), [], '两个不算一串');
});

test('no shipped pack carries an ordinal run either', async () => {
  const dir = path.join(ROOT, 'precomputed/packs');
  const hits = [];
  for (const file of await readdir(dir)) {
    const pack = JSON.parse(await readFile(path.join(dir, file), 'utf8'));
    for (const entity of pack.entities ?? []) {
      if (ordinalRuns(entity.fields ?? []).length > 0) hits.push(`${pack.pack} ${entity.name}`);
    }
  }
  assert.deepEqual(hits, [], '语料上零误报是这条判据可以换上去的理由');
});
