// 新建表单不收集什么，两边必须说同一句话。
//
// 渲染器这边是 `createFormFieldsFor`：契约说了 `filledBy` 的字段、只有一个选项的闭合字段、
// 生命周期的初始状态，这三样新建表单都不问。浏览器 QA 那边是 `createFormOmittedFields`：
// 同样三样，从同一份声明里读。两边一旦不一致，正确的那一边会被判成缺陷——少画一个控件报
// `missing create fields`，多画一个报 `unexpected create fields`，而两条都是对着一个没错的
// 表单报的。
//
// 缺陷出处（都是交付后的评审）：
//   * 健身控制台在 4 个字段上声明了 `filledBy: "super"`，客户自己的上传表单照样问
//     「教练评语」「动作技术评分」——正是这个键当初被引入时要挡的那条意见。
//   * 事件控制台的「新建事件报告」列出全部 18 个字段：6 个 `filledBy`、一个
//     `generatedOnCreate` 的「参考编号」（服务端保存时会盖掉）、以及可任选 8 态之一的
//     「事件状态」——包括「已关闭」，那样建出来的报告一诞生就结案，接下来任何迁移的 `from`
//     都对不上。
// 机制是同一个：`record-form-dialog.tsx` 用的是 `formFieldsFor`，而全渲染器只有
// `createFormFieldsFor` 读这三条声明，那个对话框从来没调用过它——它却是列表、看板、日历、
// 画廊、仪表盘、详情页上唯一的新建面。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  createFormFieldsFor, formFieldsFor,
} from '../template-fragment/structures/form-sections.ts';
import { sharedFile } from './paths.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const structure = name => readFile(path.join(ROOT, 'template-fragment/structures', name), 'utf8');

// 一个真实形状：既有别人事后填的字段，也有服务端自己盖的字段，还有一条带迁移的生命周期。
const ENTITY = {
  name: 'Incident',
  primaryField: 'title',
  stateField: 'state',
  fields: [
    { name: 'title', label: '标题', type: 'text', required: true },
    { name: 'reference', label: '参考编号', type: 'text', generatedOnCreate: true },
    { name: 'question', label: '客户提问', type: 'longText' },
    { name: 'coachFeedback', label: '教练评语', type: 'longText', filledBy: 'super' },
    { name: 'score', label: '动作技术评分', type: 'rating', filledBy: 'super' },
    { name: 'channel', label: '来源', type: 'status', options: ['线上'] },
    { name: 'severity', label: '级别', type: 'status', options: ['高', '中', '低'] },
    {
      name: 'state',
      label: '事件状态',
      type: 'status',
      options: ['新报告', '审查中', '已关闭'],
      transitions: [
        { from: '新报告', to: '审查中' },
        { from: '审查中', to: '已关闭' },
      ],
    },
    { name: 'createdAt', label: '创建时间', type: 'createdTime' },
  ],
};

test('每个声明的键都到得了控件，因为投影不再逐键重建', () => {
  const [projected] = formFieldsFor([ENTITY.fields[1]]);
  // 逐键重建时这三个键都掉在半路上：`filledBy` 掉过一次（注释里写着「已经修好了」而它没有），
  // `generatedOnCreate` 掉了第二次，`min`/`max` 是第三次——`entity-form.tsx` 三个都读，
  // 三个都读到 `undefined`，于是声明在契约里完好、控件的行为像是什么都没声明过。
  assert.equal(projected.generatedOnCreate, true, '服务端盖章的字段要能说出自己是盖章的');
  const [bounded] = formFieldsFor([{ name: 'n', label: '数量', type: 'number', min: 1, max: 9 }]);
  assert.equal(bounded.min, 1);
  assert.equal(bounded.max, 9);
  const [owed] = formFieldsFor([ENTITY.fields[3]]);
  assert.equal(owed.filledBy, 'super');
});

test('新建表单不问别人填的字段、不问只有一个答案的字段、不问记录一诞生就有的状态', () => {
  const collected = createFormFieldsFor(ENTITY.fields, 'state', 'title').map(field => field.name);
  assert.deepEqual(collected, ['title', 'reference', 'question', 'severity'],
    '教练评语/动作技术评分是 filledBy，来源只有一个选项，事件状态由机器的起点决定');
  // 服务端盖章的字段留在表单上而不是消失：它是记录的一部分，静静不见读起来像表单不完整。
  // 控件由 `entity-form.tsx` 换成一行说明，那一行带 `data-generated-field`。
  assert.ok(collected.includes('reference'));
  // 编辑表单是另一回事：记录已经存在，这三样都是普通控件。
  const editable = formFieldsFor(ENTITY.fields, 'title').map(field => field.name);
  for (const name of ['coachFeedback', 'score', 'channel', 'state']) {
    assert.ok(editable.includes(name), `${name} 在编辑表单上必须还在`);
  }
});

test('对话框在新建时走 createFormFieldsFor，并把它不再收集的值补进草稿', async () => {
  const source = await structure('record-form-dialog.tsx');
  // 钉的是分支本身：这个组件是列表/看板/日历/画廊/仪表盘/详情页上唯一的新建面，它用哪个
  // 函数决定了三条声明是活的还是死的。
  // 钉函数，不钉版式。原来这里钉的是整个三元表达式逐字的样子，于是给编辑臂加一层
  // `reachableStateFieldsFor` —— 一个不动新建臂的改动 —— 也会把它打断。
  assert.match(
    source,
    /mode === 'create'\s*\n\s*\? createFormFieldsFor\(writable, \[\.\.\.\(lifecycle \? \[lifecycle\.field\] : \[\]\), \.\.\.Object\.keys\(born\)\], primaryFieldNameOf\(entity\)\)/u,
    '新建走 createFormFieldsFor',
  );
  assert.match(
    source,
    /formFieldsFor\(writable, primaryFieldNameOf\(entity\)\)/u,
    '编辑走 formFieldsFor',
  );
  // 编辑臂只把状态列收窄到机器走得到的那几个，其余字段一个不动 —— 见
  // `reachableStateFieldsFor`，服务端那边 `unreachableStateEdit` 拒的是同一批边。
  assert.match(
    source,
    /reachableStateFieldsFor\(\s*\n?\s*formFieldsFor\(writable, primaryFieldNameOf\(entity\)\),/u,
    '编辑表单的状态选项按机器可达性收窄',
  );
  // 掉了控件就得补上值，否则一个 required 字段换来的是 400 而不是更清爽的表单。
  assert.match(source, /settledChoicesIn\(formFieldsFor\(fields\)\)/u);
  assert.match(source, /initialLifecycleState\(lifecycle\.states, lifecycle\.transitions\)/u);
  // 补进调用方的草稿，而不是只在组件内部合并：调用方才是那个执行 `create(values)` 的人，
  // 只在内部合并会「表单是对的、提交的记录是错的」。
  assert.match(source, /useEffect\(\(\) => \{[\s\S]*?onChange\(name, value\)/u);
  // 只覆盖空值，不覆盖人填的、也不覆盖页面预填的行域默认值。
  assert.match(source, /held === undefined \|\| held === null \|\| held === ''/u);
});

test('浏览器 QA 期望的新建字段集，和渲染器实际画的那一套逐字相同', async () => {
  const { createFormOmittedFields } = await import(
    await sharedFile('scripts', 'browser-qa-collector.mjs'));
  const view = { id: 'incident-list', type: 'EntityList', entity: 'Incident', actions: ['create'] };
  const omitted = createFormOmittedFields({ view, entity: ENTITY });
  // 渲染器那边的答案：契约投影后的字段减去新建表单实际画出来的。
  const editable = new Set(formFieldsFor(ENTITY.fields, 'title').map(field => field.name));
  const drawn = new Set(createFormFieldsFor(ENTITY.fields, 'state', 'title').map(field => field.name));
  const rendererOmits = [...editable].filter(name => !drawn.has(name));
  assert.deepEqual([...omitted].sort(), rendererOmits.sort(),
    '两边对「新建表单不收集什么」必须逐字一致，否则正确的那一边会被判成缺陷');
  assert.deepEqual(rendererOmits.sort(), ['channel', 'coachFeedback', 'score', 'state']);
});

test('服务端盖章的字段被读成「表单说到了它」，而不是「表单少了它」', async () => {
  const source = await readFile(await sharedFile('scripts', 'browser-qa-collector.mjs'), 'utf8');
  // `data-generated-field` 是 `entity-form.tsx` 给盖章字段画的那一行说明的标记，它有意不带
  // `data-qa-field`——`fillForm` 不能往里打字。和 `data-relation-bound`、
  // `data-relation-unavailable` 同一族，所以要和它们一起被 `fieldKeys` 认出来。
  const selector = source.match(/const fieldKeys = async form => .*/u)?.[0];
  assert.ok(selector, 'fieldKeys 必须还在，并且还是一个可读的选择器');
  assert.ok(selector.includes('[data-generated-field]'), '选择器要认这个标记');
  assert.ok(selector.includes("getAttribute('data-generated-field')"), '读出来的键要是字段名');
});
