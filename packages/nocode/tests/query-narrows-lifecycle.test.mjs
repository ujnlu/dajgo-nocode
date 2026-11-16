// 切状态的查询不进首页的月份作用域。
//
// 「逾期款项合计」按月过滤出来的是「这个月到期的逾期款」：两条逾期应收全在上个月到期，
// 瓦片印「—」外加「本月没有，全部共 1 条」，账上却欠着 R$34,800。欠款不看哪个月到期。
import assert from 'node:assert/strict';
import test from 'node:test';

import { queryNarrowsLifecycle } from '../template-fragment/structures/month-window.ts';

const machines = [
  { entity: 'ContaReceber', field: 'status', lifecycle: true },
  { entity: 'ContaReceber', field: 'formaPagamento', lifecycle: false },
  { entity: 'Servico', field: 'status', lifecycle: true },
];
const queries = [
  { id: 'contas-vencidas', narrows: ['status'] },
  { id: 'por-pix', narrows: ['formaPagamento'] },
  { id: 'todas' },
];

test('narrows 落在生命周期列上的查询切的是状态', () => {
  assert.equal(queryNarrowsLifecycle(queries, machines, 'ContaReceber', 'contas-vencidas'), true);
});

test('切别的列、没有 narrows、没有查询、没有状态机，都不算', () => {
  assert.equal(queryNarrowsLifecycle(queries, machines, 'ContaReceber', 'por-pix'), false);
  assert.equal(queryNarrowsLifecycle(queries, machines, 'ContaReceber', 'todas'), false);
  assert.equal(queryNarrowsLifecycle(queries, machines, 'ContaReceber', undefined), false);
  assert.equal(queryNarrowsLifecycle(queries, machines, 'Cliente', 'contas-vencidas'), false);
  assert.equal(queryNarrowsLifecycle(undefined, machines, 'ContaReceber', 'contas-vencidas'), false);
});
