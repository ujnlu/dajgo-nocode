// 一个由产品自己算出来的字段，不能出现在表单里当输入框。交付出来的编辑弹窗有 19 个字段，
// 在职人数（人填的）和人均月花费、总花费、环比变化（保存时重算的）并排摆着，四个都能改，
// 三个改完即被覆盖。验收评审 错误预防 1/4：「允许手动修改19个计算及汇总字段」。
//
// 这条只能声明，不能推断——总花费和饮料总价同类型、同必填性、同形状，任何能丢掉前者的规则
// 都会一起丢掉后者。所以钉的是「声明能一路走到表单」，中间任何一跳吞掉它都算失败。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  createFormFieldsFor, formFieldsFor,
} from '../template-fragment/structures/form-sections.ts';

// `forgeFile()`，不是 `ROOT/../../new-sKills/…`。后者只在开发检出里对：装好的技能里 forge 在
// `vendor/dajgo-forge/` 之下，这两条实测报 `ENOENT /tmp/new-sKills/scripts/payload-help.mjs`。
// 这里读的四个文件（两个 scripts、两个 template）打包时一个不少地在包里，只是换了位置。
const repo = async file => {
  const { forgeFile } = await import('./paths.mjs');
  return readFile(await forgeFile(...file.replace(/^new-sKills\//u, '').split('/')), 'utf8');
};

const FIELDS = [
  { name: 'month', label: '月份', type: 'text', required: true },
  { name: 'activeHeadcount', label: '在职人数', type: 'number' },
  { name: 'totalCost', label: '总花费', type: 'currency', derived: true },
  { name: 'totalPerCapita', label: '人均月花费', type: 'currency', derived: true },
];

// 两条路，不是一条——这是真跑一次才看清的。
//
//   `createFormFieldsFor`（FormView 和详情页走它）把计算字段整个丢掉；
//   `record-form-dialog`（列表和仪表盘上的新建/编辑弹窗）走的是 `formFieldsFor`，字段还在，
//   由 `EntityForm` 的 `field.derived` 分支画成只读说明。
//
// 两个结果都对：没有一个输入框会收到保存时被覆盖的值。钉住两条，是因为原先这份测试只钉了
// 第一条，而产品上跑的是第二条——一条只对了一半的断言，比没有断言更容易骗人。
test('走 createFormFieldsFor 的表单直接不收计算字段', () => {
  const names = createFormFieldsFor(FIELDS, null, 'month').map(field => field.name);
  assert.deepEqual(names, ['month', 'activeHeadcount']);
});

test('走弹窗的那条路字段还在，但由 EntityForm 画成只读', async () => {
  const dialog = await readFile(
    new URL('../template-fragment/structures/record-form-dialog.tsx', import.meta.url),
    'utf8',
  );
  assert.match(dialog, /formFieldsFor\(writable, primaryFieldNameOf\(entity\)\)/u,
    '弹窗用的是 formFieldsFor；改成 createFormFieldsFor 会一并改变 filledBy 和已定选项的行为');
  // 所以只读那一层必须在，且不能只在 create 模式下在。
  const form = await repo(
    'new-sKills/templates/web-db-user/client/src/components/structures/entity-form.tsx',
  );
  assert.match(form, /if \(field\.derived\) \{/u);
});

test('编辑表单保留它们——那里读到的是算出来的值，由 EntityForm 渲染成只读', () => {
  const fields = formFieldsFor(FIELDS, 'month');
  assert.deepEqual(fields.map(field => field.name), FIELDS.map(field => field.name));
  // 投影是逐键重建的，`derived` 掉在这一步就等于整条声明是空的。
  assert.equal(fields.find(field => field.name === 'totalCost').derived, true);
});

test('全是计算字段时不清空表单：空表单在浏览器 QA 那里读作「所有字段都缺」', () => {
  const allDerived = [
    { name: 'a', label: '合计', type: 'currency', derived: true },
    { name: 'b', label: '人均', type: 'currency', derived: true },
  ];
  assert.equal(createFormFieldsFor(allDerived, null, 'a').length, 2);
});

test('声明能穿过契约投影和契约类型，而不是停在半路', async () => {
  // 三跳都要在：payload 说明（作者从哪知道有这个键）、projectContract 白名单（不在名单里
  // 的键静默消失）、FieldContract（表单读的就是它）。
  const help = await repo('new-sKills/scripts/payload-help.mjs');
  assert.match(help, /derived\?/u, 'derive --help 的 shape 一行要写出这个键');
  assert.match(help, /^\s+derived: /mu, '而且要有自己的说明段');
  const shell = await repo('new-sKills/scripts/open-shell.mjs');
  // 钉的是这一跳走得通，不是它今天写成什么样。判据从 `field.derived === true` 放宽到
  // 「也认 rollup 和 formula」之后，钉住整行字面量的写法会对着一个更严的产品红掉。
  assert.match(shell, /field\.derived === true[^\n]*\{ derived: true \}/u,
    'projectContract 是白名单，不放行就等于没有这个键');
  const types = await repo('new-sKills/templates/web-db-user/client/src/business/types.ts');
  assert.match(types, /readonly derived\?: boolean;/u);
});

// 白名单放行的**行为**，而不是它那一行的写法：一个自己会算的列不必再等载荷补一句
// `derived: true`。少了这一条，那一列会出现在新增和编辑表单里 —— 一个改得动、改了又不算数
// 的格子，比一个只读的格子坏得多，而每一道静态门都会同意它。
test('自己会算的列自动只读，载荷不必再补一句 derived', async () => {
  // 同 `repo()` 的理由用 `forgeFile()` 定位：装好的技能里 forge 在 `vendor/dajgo-forge/` 下。
  const { forgeFile } = await import('./paths.mjs');
  const { pathToFileURL } = await import('node:url');
  const { projectContract } = await import(
    pathToFileURL(await forgeFile('scripts', 'open-shell.mjs')).href
  );
  const contract = projectContract({ app: {
    id: 'ledger',
    entities: [{
      name: 'Budget',
      label: '预算',
      primaryField: 'name',
      fields: [
        { name: 'name', label: '名称', type: 'text' },
        { name: 'spent', label: '已花', type: 'currency', rollup: { entity: 'Expense', via: 'budget', aggregate: 'sum', field: 'amount' } },
        { name: 'remaining', label: '剩余', type: 'currency', formula: 'amount - spent' },
        { name: 'amount', label: '预算额', type: 'currency' },
      ],
    }],
    roles: { defaultRole: 'admin', roles: { admin: { access: '*' } } },
  } });
  const fields = contract.entities[0].fields;
  const by = name => fields.find(field => field.name === name);
  assert.equal(by('spent').derived, true, 'rollup 是服务端每次读都算的列');
  assert.equal(by('remaining').derived, true, 'formula 同理');
  assert.notEqual(by('amount').derived, true, '而一个普通的数仍然是操作员填的');
});

test('表单两种模式都不给输入框，且说出来而不是藏起来', async () => {
  const form = await repo(
    'new-sKills/templates/web-db-user/client/src/components/structures/entity-form.tsx',
  );
  // 不带 mode 条件：generatedOnCreate 在更新时会把字段还给操作员，这个永远不还。
  assert.match(form, /if \(field\.derived\) \{/u);
  assert.doesNotMatch(form, /mode === 'create' && field\.derived/u,
    'derived 在编辑模式下同样不能变回输入框：下一次保存照样覆盖');
  assert.match(form, /DERIVED_COPY/u, '要印出「由系统计算」，而不是让字段凭空消失');
});

test('行内编辑也不能碰计算字段——同一个缺陷有两个入口', async () => {
  // 第一版漏了这一条：新建表单里 `derived` 已经被拦掉，而刚长出来的行内编辑把同一批列
  // 又打开了一遍。实测在一个 6 行的月度汇总上，总花费和人均月花费各有 6 个可编辑单元格，
  // 输入进去的值下一次保存就被覆盖——和当初那个 19 字段弹窗是同一件事，只是入口换了。
  const list = await readFile(
    new URL('../template-fragment/structures/entity-list-view.tsx', import.meta.url), 'utf8',
  );
  const gate = list.slice(list.indexOf('inlineEditable={'), list.indexOf('onInlineSave={'));
  assert.match(gate, /field\.derived !== true/u,
    '一个由产品算出来的列不能有输入框，行内也不行');
  // 三道判据缺一不可：实体授权、这一行的 _canUpdate、以及角色的字段投影。
  assert.match(gate, /canUpdate/u);
  assert.match(gate, /recordCan\(record, 'update'\)/u);
  assert.match(gate, /updatableFields/u);
  // 而 `derived` 必须能一路到达表格读到的字段类型，否则这道判据永远为真。
  const fieldRender = await readFile(
    new URL('../template-fragment/structures/field-render.tsx', import.meta.url), 'utf8',
  );
  const declared = fieldRender.slice(fieldRender.indexOf('export type DeclaredField'));
  assert.match(declared.slice(0, declared.indexOf('};')), /readonly derived\?: boolean;/u);
});
