// 数组键被写成映射时:能无歧义还原的还原并说出来,读不出来的报编码过的拒绝。
//
// 这条判据存在的理由是三次实测:一轮授权会话里 `queries`、`entityPresentation`、`actions`
// 各被写成过映射,`derive` 三次都不是拒绝而是抛一条裸 `TypeError`
// (`declared.map is not a function` / `object is not iterable` /
// `entityPresentation.some is not a function`),没有键名、没有正确形状、没有修法。
// 三次都不是乱写:`payload derive` 的 `views` 段当时写着 actions「keyed by entity」。
//
// 断的是机制而不是某一次的输出:还原后的**条目**上必须带着键名(实体名或 id),
// 已经是数组的载荷必须逐字节不动,读不出来的必须是 `block` 而不是抛异常。
import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizePayloadListShapes, normalizePayloadText } from '../scripts/lib/payload-list-shapes.mjs';

test('值是数组时,键是实体名,归到条目的 entity 上', () => {
  const { payload, coerced, refusals } = normalizePayloadListShapes({
    actions: { Event: [{ id: 'create-event', label: 'Создать', type: 'create_record' }] },
  });
  assert.deepEqual(refusals, []);
  assert.deepEqual(payload.actions, [
    { entity: 'Event', id: 'create-event', label: 'Создать', type: 'create_record' },
  ]);
  assert.deepEqual(coerced, ['actions:1']);
});

test('值是对象时,键是这条自己的 id', () => {
  const { payload } = normalizePayloadListShapes({
    queries: { 'open-tasks': { label: 'Открытые', source: 'Task', where: 'x == 1' } },
  });
  assert.deepEqual(payload.queries, [
    { id: 'open-tasks', label: 'Открытые', source: 'Task', where: 'x == 1' },
  ]);
});

test('entityPresentation 的键归到 entityName,值可以直接是那句话', () => {
  const { payload } = normalizePayloadListShapes({
    entityPresentation: { Goal: 'Progress cards', Task: { preferredPattern: 'Checklist' } },
  });
  assert.deepEqual(payload.entityPresentation, [
    { entityName: 'Goal', preferredPattern: 'Progress cards' },
    { entityName: 'Task', preferredPattern: 'Checklist' },
  ]);
});

test('作者自己写的键胜过从映射键补的那个', () => {
  const { payload } = normalizePayloadListShapes({
    actions: { Event: [{ id: 'a', entity: 'Calendar', type: 'create_record' }] },
  });
  assert.equal(payload.actions[0].entity, 'Calendar');
});

test('没有分组读法的键不接受数组值,报拒绝而不是猜', () => {
  // `views: { "a": [ … ] }` 没有任何一种读法 —— 键既不是 id 也不是分组。
  const { refusals } = normalizePayloadListShapes({ views: { a: [{ type: 'EntityList' }] } });
  assert.deepEqual(refusals, [{ key: 'views', saw: 'object' }]);
});

test('已经是数组的载荷,文本逐字节不动', () => {
  const text = JSON.stringify({ actions: [{ id: 'a', entity: 'Event', type: 'create_record' }] });
  const result = normalizePayloadText(text);
  assert.equal(result.text, text, '正确的载荷不该被重新序列化 —— 那会让一份 diff 里全是格式噪声');
  assert.deepEqual(result.findings, []);
});

test('读不出来的形状是 block,不是异常', () => {
  const { findings } = normalizePayloadText(JSON.stringify({ actions: 'nope' }));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'block');
  assert.equal(findings[0].code, 'NOCODE_PAYLOAD_LIST_SHAPE');
});

test('还原过就要说出来,而且说的是哪个键', () => {
  const { findings } = normalizePayloadText(JSON.stringify({
    actions: { Event: [{ id: 'a', type: 'create_record' }] },
  }));
  assert.equal(findings[0].code, 'NOCODE_PAYLOAD_LIST_SHAPE_COERCED');
  assert.match(findings[0].detail, /actions:1/u);
});

test('JSON 解析不了时原样交回去,不抢下游那条报错', () => {
  const result = normalizePayloadText('{ not json');
  assert.equal(result.text, '{ not json');
  assert.deepEqual(result.findings, []);
});
