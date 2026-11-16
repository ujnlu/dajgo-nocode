// 契约声明了极性的列，就要按那份声明上色。
//
// `chipColumnStates` 原来只认三样：生命周期字段、视图上声明的 `colorField`、以及列名匹配
// `/状态|status|state/` 的正则。一份便利店采购清单声明了
// `priority: 紧急(negative) / 普通(neutral)`，而请求逐字写着「紧急商品以红色或橙色高亮显示」——
// 列名不含「状态」，于是整列渲染成纯文本，验收里「高亮」与「明确标识」两条同时落空。
// 颜色一直在契约里（`optionCategories` 已经投影到浏览器），只是没人读。
//
// 这几条钉的是**两端都接上了**：判据里多一个分支、调用点把 `entity` 传了进去。少任何一端，
// 这一列就在某些面上有色、在另一些面上是纯文本 —— `exemption-written-one-end-only` 那类。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => readFile(path.join(root, 'template-fragment/structures', file), 'utf8');

test('判据认「契约声明了极性」，而不是只认列名正则', async () => {
  const tone = await read('status-tone.tsx');
  const signature = /export function chipColumnStates\([\s\S]{0,400}?entity\?: string,/u;
  assert.match(tone, signature, '判据没有接受 entity —— 极性是按字段声明的，读它必须知道哪个实体');
  assert.match(tone, /if \(entity && field\.options\?\.length && declaredPolarity\(entity, field\.name\)\) return field\.options;/u,
    '声明了极性的列没有走上色分支');

  // 顺序是判据的一部分：生命周期与 colorField 两条更具体的声明必须排在前面，否则一个
  // 同时是生命周期的列会拿到 `field.options` 而不是 `lifecycle.states`。
  const body = tone.slice(tone.indexOf('export function chipColumnStates'));
  const lifecycleAt = body.indexOf('lifecycle?.field && field.name === lifecycle.field');
  const colorFieldAt = body.indexOf('declared === field.name');
  const polarityAt = body.indexOf('declaredPolarity(entity, field.name)');
  assert.ok(lifecycleAt > 0 && colorFieldAt > lifecycleAt && polarityAt > colorFieldAt,
    '新分支必须排在生命周期与 colorField 之后');
});

test('列表把 entity 传了进去 —— 只改判据不改调用点等于没改', async () => {
  const list = await read('entity-list-view.tsx');
  assert.match(list, /chipColumnStates\(view, lifecycle, field, entity\)/u,
    '调用点没传 entity，判据里的新分支永远不会命中');
});

test('标定写在代码里，改这条的人要重新量而不是重新猜', async () => {
  const tone = await read('status-tone.tsx');
  const branch = tone.slice(tone.indexOf('declaredPolarity(entity, field.name)') - 1400,
    tone.indexOf('declaredPolarity(entity, field.name)'));
  // 71 份真实产物、1143 个闭集列，新增上色 8 列（1%），单实体最多 2 列。
  assert.match(branch, /1143|1,143/u, '标定的分母要留在代码里');
  assert.match(branch, /8 列|1%/u, '标定的结果要留在代码里');
});
