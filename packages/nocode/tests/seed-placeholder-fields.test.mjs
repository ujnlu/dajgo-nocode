// 「值是未解析占位符，会原样渲染」——这句话在实测里是 `fixtures --apply` 说的，而它要等到
// scaffold 之后才说得出口。宴喜楼那趟为此付了一次 redomain：7 个只读模型的 `status` 和
// AuditEvent 的 subjectId/actionType/result，一共 10 个字段，全部在 payload 里就已经定死了。
//
// 这里钉住的是「探针跑的就是生成器本身」：不重述「必填 + 文本 + 词表答不上」这条规则，而是
// 拿 `valueForField` 真跑一遍，规则改了这份预测自己就跟着改。
//
// 那 10 个字段里的 `actionType` / `result` 现在**不再**是占位符：`value-vocabulary.mjs` 末尾
// 那三族必填兜底把 `动作类型` 答成「常规」、把 `结果` 答成「成功/拒绝/待确认」。这正是这份
// 测试自己写下的期待——「规则改了这份预测自己就跟着改」——所以下面的样例换成了词表至今
// 答不上的 `具体需求`（语料上 54 个实例仍然落在标记上），断言的意思一个字没变。
import assert from 'node:assert/strict';
import test from 'node:test';

import { placeholderFields } from '../scripts/unfillable-fields.mjs';
import { derivePrecheck } from '../scripts/derive-precheck.mjs';

const entity = (name, fields, extra = {}) => ({ name, label: name, fields, ...extra });
const payload = entities => ({ locale: 'zh-CN', entities });

test('必填、词表答不上的文本字段会被点名', async () => {
  const marked = placeholderFields(payload([
    entity('AuditEvent', [
      { name: 'auditEventId', label: 'auditEventId', type: 'text', required: true },
      { name: 'requirement', label: '具体需求', type: 'text', required: true },
    ], { primaryField: 'auditEventId' }),
  ]));
  assert.deepEqual(marked.map(hit => hit.field), ['requirement'],
    '标识字段由 identityFor 产出，valueForField 根本看不见它');
  assert.equal(marked[0].label, '具体需求');
});

test('选项一给上，预测就消失——这正是修法', async () => {
  const withOptions = placeholderFields(payload([
    entity('AuditEvent', [
      { name: 'requirement', label: '具体需求', type: 'text', required: true, options: [{ value: '成功' }, { value: '失败' }] },
    ]),
  ]));
  assert.deepEqual(withOptions, [], '声明了闭集，生成器就轮着填');
});

test('非必填字段不报——它是诚实地缺席，不是撒谎地填满', async () => {
  const optional = placeholderFields(payload([
    entity('Note', [{ name: 'freeform', label: '随手记', type: 'text' }]),
  ]));
  assert.deepEqual(optional, []);
});

test('未命名字段跳过，不去猜 derive 之后会叫什么', async () => {
  const unnamed = placeholderFields(payload([
    entity('Note', [{ label: '随手记', type: 'text', required: true }]),
  ]));
  assert.deepEqual(unnamed, []);
});

test('预检把它作为 warn 报出来，并说出 options 这个键', async () => {
  const finding = (await derivePrecheck('/nonexistent-root', JSON.stringify(payload([
    entity('AuditEvent', [
      { name: 'requirement', label: '具体需求', type: 'text', required: true },
    ]),
  ])))).find(entry => entry.code === 'NOCODE_SEED_PLACEHOLDER_FIELDS');
  assert.ok(finding, '这条必须在 derive 就报，而不是等 fixtures');
  assert.equal(finding.severity, 'warn');
  assert.equal(finding.fields.length, 1);
  assert.match(finding.fix, /"options"/u, '修法要说出这个键的名字');
});
