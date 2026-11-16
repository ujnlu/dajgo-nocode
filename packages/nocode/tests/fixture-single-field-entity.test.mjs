// 只有一个字段的实体，`fixtures --apply` 的「repeats one record」那道门该不该开火。
//
// 那道门把标识字段摘掉，再比剩下的内容——靠的是「剩下的内容」存在。一个只声明了一个字段、
// 而它正好就是标识的实体，摘掉之后每条记录都剩一个空元组，于是第二行必然等于第一行：
// 三个各不相同的标签被判成
//
//   FIXTURE_PLAN_INVALID: Tag repeats one record: title 紧急 and 常规 differ in nothing
//   else. Vary the fields that carry meaning for this entity ...
//
// 而它要作者去变化的那些字段一个都不存在。R17-PLAN 第 5 条：一道拒绝而无法放行的门比没有
// 门更糟。所以门自己认出这种输入并放行，而不是加一个逃逸开关让作者绕过去。
//
// 这个文件的第二半是反例：门本来该拦的输入必须**仍然**被拦。只证「现在能过」的测试会把
// 「门修好了」和「门被拆了」画成同一个绿。
import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import { sharedFile } from './paths.mjs';

const { validateFixturePlan } = await import(pathToFileURL(
  await sharedFile('scripts', 'generation-governance.mjs'),
).href);

const appWith = fields => ({
  app: {
    name: 'x',
    entities: [{ name: 'Tag', label: '标签', fields }],
    views: [{ id: 'tags', type: 'EntityList', entity: 'Tag' }],
  },
});

const planWith = records => ({
  mode: 'ai-authored-data',
  entities: [{ entity: 'Tag', mode: 'initial-data', identityField: 'title', records }],
  relationships: [],
});

const refusalOf = (plan, app) => {
  try {
    validateFixturePlan(plan, app);
    return null;
  } catch (error) {
    return error.message;
  }
};

test('单字段实体：三个各不相同的标识，放行', () => {
  const refusal = refusalOf(
    planWith([{ title: '紧急' }, { title: '常规' }, { title: '归档' }]),
    appWith([{ name: 'title', label: '标题', type: 'text' }]),
  );
  assert.equal(refusal, null, `单字段实体仍然被拒，而它没有第二个字段可以变化：${refusal}`);
});

// —— 以下是反例：门该拦的照旧拦住 ——

test('反例：有第二个字段时，内容重复照旧被拒', () => {
  const refusal = refusalOf(
    planWith([{ title: '行政部', city: '北京' }, { title: '技术部', city: '北京' }]),
    appWith([{ name: 'title', type: 'text' }, { name: 'city', type: 'text' }]),
  );
  assert.match(refusal ?? '', /repeats one record/u, '有字段可变而没变，这一条必须还是红的');
});

test('反例：单字段实体的标识重复，仍然被那道唯一性检查拦住', () => {
  // 放行的只有「摘掉标识之后没得比」这一条。标识本身重复是另一道门，
  // 而它恰恰是这种实体唯一能携带的差异，所以更不能放。
  const refusal = refusalOf(
    planWith([{ title: '紧急' }, { title: '紧急' }]),
    appWith([{ name: 'title', label: '标题', type: 'text' }]),
  );
  assert.match(refusal ?? '', /identities must be unique/u);
});

test('反例：单字段实体也照旧要至少两条记录', () => {
  const refusal = refusalOf(
    planWith([{ title: '紧急' }]),
    appWith([{ name: 'title', label: '标题', type: 'text' }]),
  );
  assert.match(refusal ?? '', /requires at least two initial records/u);
});
