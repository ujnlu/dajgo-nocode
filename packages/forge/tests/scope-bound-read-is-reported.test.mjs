// 一条按分支切的数据，默认角色却能读全部。
//
// 「Personel 可以读写不相关分支的销售，并读到六个不相关分支的活动」—— 一份土耳其经销商销售
// 交付的 blocker。产品照契约执行得完全正确，错的是契约。
//
// 报告不是拒绝，而这个尺度是量出来的：语料 417 个包里 12 个声明了范围实体，那 12 个**全部**
// 存在某个角色无限定读它们（经理跨分支看通常是对的）；收紧到默认角色之后只剩 3 个（1%）。
import assert from 'node:assert/strict';
import test from 'node:test';
import { predictableRefusals } from '../scripts/derive-domain.mjs';

const payload = read => ({
  name: 'probe',
  entities: [
    { name: 'Branch', label: '分支', fields: [{ name: 'name', label: '名称', type: 'text' }] },
    { name: 'Sale', label: '销售', fields: [
      { name: 'code', label: '单号', type: 'text' },
      { name: 'branch', label: '分支', type: 'relation', relationEntity: 'Branch' },
    ] },
  ],
});
const roles = read => ({ staff: { entities: { Sale: { read, create: true } } } });
const run = read => predictableRefusals(payload(read), [], [], roles(read), 'staff').degrades
  .filter(item => item.rule === 'scope-bound-entity-read-unscoped');

test('默认角色无限定读一个按分支切的实体，报出来', () => {
  const [found] = run(true);
  assert.ok(found, '这正是那条 blocker 的形状');
  assert.equal(found.entity, 'Sale');
  assert.deepEqual(found.fields, ['branch']);
  // 建议要给得出可以照抄的那一行，而不是「请收紧权限」。
  assert.match(found.decide, /record\.branch == user\.tenantId/u);
});

test('写成行规则之后不再报', () => {
  assert.deepEqual(run('record.branch == user.tenantId'), []);
});

test('不指向范围实体的实体不报', () => {
  const p = payload(true);
  p.entities[1].fields = [{ name: 'code', label: '单号', type: 'text' }];
  assert.deepEqual(
    predictableRefusals(p, [], [], roles(true), 'staff').degrades.filter(i => i.rule === 'scope-bound-entity-read-unscoped'),
    [], '一个不按分支切的实体，谁都读得到是正常的');
});

test('access:* 的默认角色不报', () => {
  // 一个什么都能做的默认角色不是「越界」，是这个产品没有分权 —— 那是另一条信号的事。
  assert.deepEqual(
    predictableRefusals(payload(true), [], [], { staff: { access: '*' } }, 'staff').degrades
      .filter(i => i.rule === 'scope-bound-entity-read-unscoped'),
    []);
});
