import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 一个关系列印出来是什么 —— 同一列里存着两种东西。
//
// 表单写进去的是目标记录的 id,种子写进去的是目标的标识值(`DomainActor.subjectIdentity` 的
// 注释把这件事说清楚过,服务端两种都读得到)。而客户端没有任何一个函数做这一步翻译:
// `useRelationOptions` 建的是表单选择器用的表,`useRelationLabelSources` 把原始行丢给页面。
// 于是每个生成产品都要自己写一遍映射,写漏的那一次就是评审看见的样子:
//
//   「新建供应商付款在列表中显示 initial-supplier-1 而非 Baghdad Central Lab 标签」
//
// 种子行印名字、新建行印内部 id,同一列同一页。
const HERE = path.dirname(fileURLToPath(import.meta.url));
const { relationLabel, relationRow } = await import(
  path.join(HERE, '../templates/web-db-user/client/src/business/relation-display.ts'));

const SUPPLIERS = [
  { id: 'initial-supplier-1', code: 'SUP-001', name: 'Baghdad Central Lab' },
  { id: 'initial-supplier-2', code: 'SUP-002', name: 'Basra Diagnostics' },
];
const target = { displayField: 'name', primaryField: 'code', rows: SUPPLIERS };

test('表单写进去的 id 翻成名字', () => {
  assert.equal(relationLabel('initial-supplier-1', target), 'Baghdad Central Lab');
});

test('契约按业务编号互相引用时,标识值也翻得出来', () => {
  assert.equal(relationLabel('SUP-002', target), 'Basra Diagnostics');
});

test('种子写进去的已经是名字,原样留着而不是再翻一次', () => {
  assert.equal(relationLabel('Baghdad Central Lab', target), 'Baghdad Central Lab');
});

test('谁也不是的值原样还回去,不是空格', () => {
  // 目标可能是一条这个角色读不到的记录。空格和「这一行没填」长得一模一样,而原值至少是真的。
  assert.equal(relationLabel('sup-gone', target), 'sup-gone');
  assert.equal(relationLabel('anything', null), 'anything');
  assert.equal(relationLabel('anything', { displayField: 'name', rows: [] }), 'anything');
});

test('空值还空值,由渲染那一格的地方决定印什么', () => {
  for (const empty of [null, undefined, '']) assert.equal(relationLabel(empty, target), '');
});

test('目标行没有名字时退回原值,而不是印 undefined', () => {
  const nameless = { displayField: 'name', rows: [{ id: 'x', name: '' }] };
  assert.equal(relationLabel('x', nameless), 'x');
});

test('rowOf 找得到那一行,给需要跳过去的调用方', () => {
  assert.equal(relationRow('initial-supplier-2', target)?.name, 'Basra Diagnostics');
  assert.equal(relationRow('SUP-001', target)?.id, 'initial-supplier-1');
  assert.equal(relationRow('Baghdad Central Lab', target)?.id, 'initial-supplier-1');
  assert.equal(relationRow('nobody', target), null);
  assert.equal(relationRow('', target), null);
});

test('id 优先于同名的标识值 —— 两者撞上时按存的那一种解', () => {
  const collide = {
    displayField: 'name',
    primaryField: 'code',
    rows: [{ id: 'SUP-001', code: 'other', name: '按 id 命中' },
      { id: 'z', code: 'SUP-001', name: '按标识命中' }],
  };
  assert.equal(relationLabel('SUP-001', collide), '按 id 命中');
});
