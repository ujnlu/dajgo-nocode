import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

// 子记录摘要行把闭集列印成**存储值**而不是标签。
//
// `formatFieldValue` 只收到值和类型，收不到实体和字段，所以解析不了 `optionLabels`；而
// `bylineOf` 是知道这两样的（`relation.entity` 和 `field.name`）。`optionLabel` 自己的注释
// 就写着这句：「拿得到实体和字段的调用方应该调 optionLabel，因为包自己的文案压过那张词表」——
// 这里正是拿得到却没调的那个调用方。
//
// 实测一台土耳其语训练计划台：计划详情的会话行印 `PS-0002 · sali · Akşam antrenmanı`，
// 会话详情的练习行印 `SD-0001 · Koni slalom · 10 · isinma`，而同一个值在筛选器、状态芯片和
// 看板列头上都是 `Salı` / `Isınma`。修好之后同一行读作 `Salı` 与 `Isınma`。
const source = await readFile(
  new URL('../template-fragment/structures/related-records.tsx', import.meta.url), 'utf8');
const byline = source.slice(source.indexOf('function bylineOf('), source.indexOf('function ContributionByline'));

test('a closed-set column in the related byline is read through optionLabel', () => {
  assert.match(byline, /optionLabel\(relation\.entity, field\.name/u,
    '闭集列必须按实体+字段解析标签');
  assert.match(byline, /=== 'status'/u, '判据按声明的类型走，不按字段名猜');
  // 其余类型照旧走 formatFieldValue —— 这条修复收窄的是闭集，不是把整行改写。
  assert.match(byline, /formatFieldValue\(row\[field\.name\]/u);
});

test('optionLabel is imported from the business layer, once', () => {
  const imports = source.match(/^import .*optionLabel.*$/gmu) ?? [];
  assert.equal(imports.length, 1, `optionLabel 应当只被导入一次，实际 ${imports.length} 次`);
  assert.match(imports[0], /from '@\/business'/u);
});
