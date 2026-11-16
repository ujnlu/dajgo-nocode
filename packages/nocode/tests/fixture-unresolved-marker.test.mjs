// 两列都是"未解析标记"，不是一个业务事实被复制了两遍。
//
// 实测来源：一个交付出去的宴会产品，`fixtures` 报了 19 条质量问题，其中 15 条是同一个
// 常量在跟自己相遇——一个实体的 field052/field068/field073 报成三条独立的「copied into
// two fields」，另有 7 个读模型实体报 `id`/`status`。生成器是**故意**写这个标记的
// （见 fixtures.mjs 的 UNRESOLVED_TEXT_ZH），forge 的 fixture-integrity.mjs 也**确实**
// 按前缀豁免了它；只有本包自己那份配对循环没有。一条组件间的分歧，伪装成 15 条数据缺陷。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { fixtureQualityProblems } from '../scripts/fixture-quality.mjs';
import { UNRESOLVED_LONGTEXT_ZH, UNRESOLVED_TEXT_EN, UNRESOLVED_TEXT_ZH } from '../scripts/fixtures.mjs';
import { forgeRoot } from '../scripts/lib/assets.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const entity = records => [{ entity: 'OrderReadModel', mode: 'initial-data', identityField: 'id', records }];
const fields = new Map([['OrderReadModel', [
  { name: 'id', label: '单据号' }, { name: 'status', label: '状态' },
  { name: 'field052', label: '' }, { name: 'field068', label: '备注' },
]]]);

test('两个未解析标记不算"一个值被抄进两列"', async () => {
  const row = {
    id: UNRESOLVED_TEXT_ZH, status: UNRESOLVED_TEXT_ZH,
    field052: UNRESOLVED_TEXT_ZH, field068: UNRESOLVED_LONGTEXT_ZH,
  };
  const { problems } = await fixtureQualityProblems(entity([row, { ...row }]), fields);
  assert.deepEqual(problems.filter(p => p.what === 'one value copied into two fields'), []);
});

test('英文标记同样豁免，长标记按前缀也豁免', async () => {
  // 前缀而非相等：forge 那边正因为用了相等集合，漏掉更长的必填长文本标记整整一个提交。
  const row = { id: UNRESOLVED_TEXT_EN, status: UNRESOLVED_TEXT_EN, field052: `${UNRESOLVED_TEXT_EN} — placeholder` };
  const { problems } = await fixtureQualityProblems(entity([row, { ...row }]), fields);
  assert.deepEqual(problems.filter(p => p.what === 'one value copied into two fields'), []);
});

test('真正被抄进两列的业务值仍然要报——豁免不能把这条检查关掉', async () => {
  // 红臂。没有它，上面两条测试用"永远不报"也能过。
  const row = { id: '张三', status: '张三' };
  const { problems } = await fixtureQualityProblems(entity([row, { ...row }]), fields);
  assert.equal(problems.filter(p => p.what === 'one value copied into two fields').length, 1);
});

test('标记和真实值混在一行时，只豁免标记那一半', async () => {
  const row = { id: UNRESOLVED_TEXT_ZH, status: UNRESOLVED_TEXT_ZH, field052: '张三', field068: '张三' };
  const { problems } = await fixtureQualityProblems(entity([row, { ...row }]), fields);
  const pairs = problems.filter(p => p.what === 'one value copied into two fields');
  assert.equal(pairs.length, 1);
  assert.match(pairs[0].detail, /field052.*field068|field068.*field052/u);
});

test('本包的标记表不能和 forge 的漂移', async () => {
  // 两份表是各自写死的（forge 有意不 import 它所判定的生成器）。有意不共享，就必须有东西
  // 盯着它们别分家——否则生成器换了标记，只有一侧认得。
  const pattern = /const UNRESOLVED_MARKERS = (\[[^\]]*\])/u;
  const theirs = pattern.exec(readFileSync(path.join(await forgeRoot(), 'scripts/fixture-integrity.mjs'), 'utf8'));
  const mine = pattern.exec(readFileSync(path.join(ROOT, 'scripts/fixture-quality.mjs'), 'utf8'));
  assert.ok(theirs, '前提：forge 那边仍然有这张表');
  assert.equal(mine?.[1], theirs[1], 'forge 与本包的未解析标记表必须一致');
  // 而且生成器真的写的就是表里的那些前缀。
  for (const marker of [UNRESOLVED_TEXT_ZH, UNRESOLVED_TEXT_EN, UNRESOLVED_LONGTEXT_ZH]) {
    assert.ok(JSON.parse(theirs[1].replaceAll("'", '"')).some(known => marker.startsWith(known)),
      `生成器写的 ${JSON.stringify(marker)} 不以表里任何前缀开头`);
  }
});

// 标记不该出现在 provider 反正会丢掉的字段上。
//
// 实测来源：一个 HR 产品，`Candidate.email`、`JobApplication`/`Interview`/`JobOffer` 的
// `candidateEmail`、`Interview.interviewerEmail`、`LeaveRequest.employeeEmail` 一共 116 个
// 单元格全是 `待补充`，`fixture-quality` 逐条报「These reach the page as written，去
// `--review` 里答」。两句都是假的：本地 provider 在入库时就把 `email` / `phone` / `sensitive`
// 丢掉了（`providerStripsField`），所以它们到不了任何页面；而在 review 里填了真地址，下一次
// apply 照样丢。管线另一侧的 `generation-governance.mjs` 早就有这条分支，且刻意放在它自己的
// required 检查之前；`value-vocabulary.mjs` 在本该写 email 值池的地方也写下了同一个决定
//（「No email pattern, deliberately」）。缺的只是这一侧。
test('provider 会丢掉的字段不写未解析标记，哪怕它是必填的', async () => {
  const { valueForField, providerStripsField } = await import('../scripts/fixtures.mjs');
  const value = field => valueForField(
    { ownerEntity: 'Candidate', ownerLabel: '候选人', productText: '', language: 'zh', ...field },
    0, true, new Map(), '候选人', 0,
  );

  // 三种会被丢掉的形状，required 与否都缺席。
  for (const field of [
    { name: 'email', label: '邮箱', type: 'email', required: true },
    { name: 'candidateEmail', label: '候选人邮箱', type: 'email', required: true },
    { name: 'phone', label: '电话', type: 'phone', required: true },
    { name: 'idNumber', label: '身份证号', type: 'text', required: true, sensitive: true },
  ]) {
    assert.ok(providerStripsField(field), `${field.name} 应当被 provider 丢掉`);
    assert.equal(value(field), undefined, `${field.name} 不该拿到标记`);
  }

  // 反向：provider 不丢的字段，标记照旧 —— 那正是标记存在的理由，一个没人能填的必填列
  // 应该被看见。`type: 'text'` 的电话字段也不丢，词表照常作答，这条改动不该碰它。
  //
  // 例子从 `请假事由` 换成了 `具体需求`：前者现在由 `value-vocabulary.mjs` 末尾的必填兜底
  // 「原因/事由」一族作答，而这条断言要的是一个**至今没有任何一族答得上**的必填列。
  assert.equal(value({ name: 'requirement', label: '具体需求', type: 'text', required: true }), UNRESOLVED_TEXT_ZH);
  assert.equal(value({ name: 'phone', label: '电话', type: 'text', required: true }), '13801357924');
});
