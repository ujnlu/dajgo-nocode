// 列表页的每一行要能「看」，也要能推进它自己那一步。
//
// 之前两样都没有：行操作列只有 编辑/删除，而声明过的流转按钮**只存在于详情弹窗**。实测于
// 一份西语 POS：请求逐字写着「在 corte-caja 页面点击 Abrir Caja」，而 `/corte-caja` 整页
// grep 不到这两个字，要进详情面选中一条记录才找得到。服务端每次 list 都已经逐行盖了
// `_transitions`（批量条一直在用它），所以数据本来就在手上，缺的是一个能逐行调用的入口 ——
// `useTransitions` 是 hook，表格没法按行问它。
//
// 「看」这一条是另一半：唯一的详情入口是首格那个写着「选择此记录」的控件，读起来是勾选不是
// 查看，而只读角色因为 `showActionsColumn = canUpdate || canDelete || …` 连整列都没有。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

import { forgeRoot } from '../scripts/lib/assets.mjs';

const S = new URL('../template-fragment/structures/', import.meta.url);
const read = file => readFile(new URL(file, S), 'utf8');

test('the row question is asked without a hook, so a table can ask it per record', async () => {
  const records = await readFile(
    new URL('templates/web-db-user/client/src/business/records.ts', `file://${await forgeRoot()}/`), 'utf8');
  assert.match(records, /export function availableTransitions\(/u,
    '纯函数版本要存在，否则表格只能靠 hook，也就只能整页问一次');
  assert.match(records, /export function useTransitions[\s\S]{0,240}availableTransitions\(entity, record, permissions\.transitions(?:, role)?\)/u,
    'hook 要走同一条实现，不能各留一份');
  // 逐行答案优先于按实体的授权：`ownerOnly` 的那一步在实体层看不见。
  assert.match(records, /const stamped = record\._transitions;/u);
});

test('both record surfaces draw View and the row’s own lifecycle steps', async () => {
  const list = await read('entity-list-view.tsx');
  const cards = await read('record-cards.tsx');

  // 一处定义，两个面共用 —— 两份拷贝就是两次走散的机会，而它们已经走散过一次。
  assert.match(list, /const movesFor = \(record: DomainRecord\)/u, '规则只写一遍');
  assert.match(list, /movesFor=\{movesFor\}/u, '卡片面要收到同一份');
  assert.match(list, /onMove=\{\(record, to, label\) => void runMove\(record, to, label\)\}/u);
  assert.match(cards, /readonly movesFor: \(record: DomainRecord\)/u);

  for (const [name, source] of [['table', list], ['cards', cards]]) {
    assert.match(source, /data-row-transition=\{step\.to\}/u, `${name}: 逐行流转按钮要有可定位的标记`);
    assert.match(source, /<Eye className=/u, `${name}: 查看要有眼睛图标`);
    // 不是 `data-action="read"`：那个标记命名的是契约声明过的命令，而打开一条记录不是命令
    // ——`actions` 门会把它报成「契约没有声明的 id」。用表格首格那个已经论证过的标记。
    assert.match(source, /data-record-detail-target="true"/u, `${name}: 用详情目标标记`);
    assert.doesNotMatch(source, /action="read"/u, `${name}: 打开一条记录不是一条业务命令`);
    // 标签用流转自己的名字（「Abrir Caja」），不是目标状态名（「Abierta」）——业务把这一步
    // 叫什么，按钮就该叫什么。
    assert.match(source, /\{step\.label\}/u, `${name}: 按流转标签渲染`);
  }
});

test('the actions column no longer disappears for a read-only role', async () => {
  const list = await read('entity-list-view.tsx');
  assert.match(list, /const showActionsColumn = true;/u);
  assert.doesNotMatch(list, /const showActionsColumn = canUpdate \|\| canDelete/u,
    '整列以写权限为前提时，只读角色连详情都打不开');
  // 卡片面同理：不能因为不能写就整行 return null。
  const cards = await read('record-cards.tsx');
  assert.doesNotMatch(cards, /if \(!mayUpdate && !mayDelete && commands\.length === 0\) return null;/u);
});

test('an irreversible step is confirmed by the same function the detail surface uses', async () => {
  const list = await read('entity-list-view.tsx');
  assert.match(list, /confirmIrreversibleTransition\(lifecycle, to, named \|\| label\)/u);
  const detail = await read('record-detail-dialog.tsx');
  assert.match(detail, /confirmIrreversibleTransition\(/u, '两个面必须共用这条判据，不是各写各的');
});
