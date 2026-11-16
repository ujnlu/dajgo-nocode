import assert from 'node:assert/strict';
import test from 'node:test';
import { validateExtension } from '../scripts/extend-contract.mjs';

const payload = () => ({
  name: 'Chantiers', entities: [{ name: 'Job', label: 'Chantier', primaryField: 'name',
    fields: [{ name: 'name', label: 'Nom', type: 'text' },
      { name: 'startDate', label: 'Début', type: 'date' },
      { name: 'endDate', label: 'Fin', type: 'date' }] }],
  views: [{ id: 'jobs', type: 'EntityList', entity: 'Job', title: 'Chantiers' }],
  rules: { validation: { 'date-order': { type: 'validation', entity: 'Job',
    effect: { refuse: 'record.endDate < record.startDate', message: 'Fin avant début' } } } },
});
const empty = { app: { entities: [], views: [] } };

// `rules` 是 `derive` 与 `extend` 真正分岔的那一个键。`extend` 没有它的代码路径 —— 补丁会
// 编译、回一句 ok、契约里什么都不多,所以那条路必须报错(见 writer-reports-keys-it-never-wrote)。
// 而 `derive` **有**:它把 rules 编进本地 pack,运行时 `record-invariants.ts` 按 `effect.refuse`
// 真的拒绝违规写入。两条路共用一个校验器,拒绝却只该落在一条上。
test('extend still refuses a rules patch it cannot apply', () => {
  assert.throws(() => validateExtension(empty, payload()), /extend has no code path for `rules`/u);
});

test('derive accepts the same rules, because it compiles them', () => {
  assert.doesNotThrow(() => validateExtension(empty, payload(), { rulesSupported: true }));
});

// 其余每一条拒绝在两条路上必须一模一样 —— 这个选项只放行 `rules` 这一个键。
test('the option opens exactly one key and nothing else', () => {
  const dangling = { ...payload(), rules: undefined,
    views: [{ id: 'jobs', type: 'EntityList', entity: 'Nope', title: 'X' }] };
  const asExtend = () => validateExtension(empty, dangling);
  const asDerive = () => validateExtension(empty, dangling, { rulesSupported: true });
  assert.throws(asExtend);
  assert.throws(asDerive, '一个指向不存在实体的 View,两条路都必须拒');
});
