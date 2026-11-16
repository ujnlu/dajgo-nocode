// 「HR 专员或用人经理可能通过普通编辑直接修改阶段，绕过正式 transition」 —— 一份交付后的
// HR 控制台的验收评审，状态机与审批那一项 9/15。
//
// 契约声明了五套状态机，`manusDomain.transition` 一直按机器查边、拒绝机器没声明的那些；
// `manusDomain.update` 从来不查——它把表单送来的字段整片合进记录，于是状态列对任何持有
// `update` 的角色都只是一个普通可写字段。声明的顺序、终态、两个状态之间那道审批闸门，全都
// 在「编辑」对话框里作废了。
//
// 两侧一起钉：服务端 `unreachableStateEdit` 拒边，客户端 `reachableStateFieldsFor` 不画。
// 只做一侧的话，要么是抓不到的越权，要么是保存之后才弹出的一条红字。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { sharedFile } from './paths.mjs';

const AUTHORITY = await sharedFile(
  'ProviderAdapters/local-sqlite/server/manus-domain/state-move-authority.ts');
const REPOSITORY = await sharedFile(
  'ProviderAdapters/local-sqlite/server/manus-domain/repository.ts');
const FORM_SECTIONS = path.join(import.meta.dirname, '../template-fragment/structures/form-sections.ts');

const { unreachableStateEdit } = await import(AUTHORITY);
const { reachableStateFieldsFor } = await import(FORM_SECTIONS);

// 招聘中要经过暂停才关闭不成立——两条边都直达关闭；这里用的是那份 PRD 的 Offer 机器：
// 草稿 → 审批中 → 已批准 → 已发放 → 已接受/已拒绝。
const OFFER = {
  stateMachines: [{
    entity: 'JobOffer',
    field: 'status',
    states: ['草稿', '审批中', '已批准', '已发放', '已接受', '已拒绝'],
    transitions: [
      { from: ['草稿'], to: '审批中' },
      { from: ['审批中'], to: '已批准' },
      { from: ['已批准'], to: '已发放' },
      { from: ['已发放'], to: '已接受' },
      { from: ['已发放'], to: '已拒绝' },
    ],
  }],
};

test('普通更新跳过审批的那一步，被按边拒掉', () => {
  const jump = unreachableStateEdit(OFFER, 'JobOffer', { status: '草稿' }, { status: '已批准' });
  assert.ok(jump, '草稿 → 已批准 越过了审批中，机器没有这条边');
  assert.equal(jump.field, 'status');
  // 拒绝里带着从这里走得到哪儿——一条只说「不行」的消息，操作员的下一步还是再点一次。
  assert.deepEqual(jump.reachable, ['审批中']);
});

test('机器声明了的那条边，普通更新照样走得通', () => {
  assert.equal(unreachableStateEdit(OFFER, 'JobOffer', { status: '草稿' }, { status: '审批中' }), null);
  assert.equal(unreachableStateEdit(OFFER, 'JobOffer', { status: '已发放' }, { status: '已接受' }), null);
});

test('三种情况本来就不是流转，一个都不拒', () => {
  // 表单原样回传它读到的值。
  assert.equal(unreachableStateEdit(OFFER, 'JobOffer', { status: '草稿' }, { status: '草稿' }), null);
  // 表单根本没提这一列。
  assert.equal(unreachableStateEdit(OFFER, 'JobOffer', { status: '草稿' }, { monthlySalary: 1 }), null);
  // 记录还没有状态：这是赋第一个值，不是从某个状态移走。
  assert.equal(unreachableStateEdit(OFFER, 'JobOffer', {}, { status: '已批准' }), null);
  // 只有 options 没有 transitions 的那种列是分类，不是生命周期。
  const taxonomy = { stateMachines: [{ entity: 'Dish', field: 'category', states: ['凉菜', '热菜'], transitions: [] }] };
  assert.equal(unreachableStateEdit(taxonomy, 'Dish', { category: '凉菜' }, { category: '热菜' }), null);
});

test('repository.update 真的问了这个判断，而且是在写之前', async () => {
  const source = await readFile(REPOSITORY, 'utf8');
  assert.match(source, /unreachableStateEdit\(domainPlan, entityName, current, accepted\)/u);
  // 在 `update` 这一个方法体里比先后：同一句 SQL 在 `persistActionUpdate` 里也有一份，
  // 拿整份文件的 indexOf 比的是另一处的位置。
  const body = source.slice(source.indexOf('\n  update('), source.indexOf('\n  transition('));
  const asked = body.indexOf('const jump = unreachableStateEdit');
  const written = body.indexOf("'UPDATE manus_records SET data = ?");
  assert.ok(asked > 0, 'update 方法体里问过这个判断');
  assert.ok(written > asked, '判断必须在 UPDATE 语句之前');
});

test('编辑表单只画机器从这里走得到的那几个状态', () => {
  const fields = [
    { name: 'status', label: '状态', type: 'status', options: ['草稿', '审批中', '已批准', '已发放', '已接受', '已拒绝'] },
    { name: 'monthlySalary', label: '月薪', type: 'currency' },
  ];
  const narrowed = reachableStateFieldsFor(fields, 'status', OFFER.stateMachines[0].transitions, '草稿');
  const status = narrowed.find(field => field.name === 'status');
  // 自己这一个要留着——一份什么都没改的表单得能原样交回去。
  assert.deepEqual(status.options, ['草稿', '审批中']);
  // 其余字段一个不动。
  assert.deepEqual(narrowed.find(field => field.name === 'monthlySalary'), fields[1]);
});

test('没有状态、没有机器、没有声明的这三种，整份字段表照旧', () => {
  const fields = [{ name: 'status', label: '状态', type: 'status', options: ['草稿', '审批中'] }];
  assert.deepEqual(reachableStateFieldsFor(fields, 'status', OFFER.stateMachines[0].transitions, undefined), fields);
  assert.deepEqual(reachableStateFieldsFor(fields, 'status', [], '草稿'), fields);
  assert.deepEqual(reachableStateFieldsFor(fields, null, OFFER.stateMachines[0].transitions, '草稿'), fields);
});
