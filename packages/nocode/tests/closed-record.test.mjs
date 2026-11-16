import assert from 'node:assert/strict';
import test from 'node:test';
import { sharedFile, allPacks } from './paths.mjs';

// 合同一直在说生命周期在哪儿结束（`terminalType`），但服务端从来没读过这句话：一张
// 已完成的工单、一份已归档的档案、一条已拒绝的申请，都还能像草稿一样被改。
//
// 这是 ERPNext 的 `docstatus`：提交之后的单据只读，要么作废要么修订，绝不原地编辑。
// 从 frappe/hrms 抽样的 21 个 doctype 里 15 个是 `is_submittable`，且都带 `amended_from`。
// 这条规律不止于 HR —— 语料里 395 个包都已经声明了终态，所以规则写在运行时，不写进某个包。
const { closedStatesOf, closedBy } = await import(
  await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/closed-record.ts'));

const machine = (transitions, field = 'status') => ({ entity: 'Order', field, transitions });

test('终态是「有终结迁移进来、且没有迁移出去」', () => {
  const closed = closedStatesOf(machine([
    { from: ['草稿'], to: '处理中' },
    { from: ['处理中'], to: '已完成', terminalType: 'completed' },
  ]));
  assert.deepEqual([...closed], ['已完成']);
});

// 语料里有 156 个终结迁移的落点仍然有出边——可以重开的「已取消」、可以再提交的「已拒绝」。
// 它们不是终态，不管标签怎么写。这一条是这个规则最容易被写错的地方。
test('还有出边的终结落点不算终态', () => {
  const closed = closedStatesOf(machine([
    { from: ['处理中'], to: '已取消', terminalType: 'terminated' },
    { from: ['已取消'], to: '处理中', label: '重新开启' },
  ]));
  assert.deepEqual([...closed], []);
});

test('from 是通配的机器不封任何状态', () => {
  const closed = closedStatesOf(machine([
    { from: ['*'], to: '已作废', terminalType: 'terminated' },
  ]));
  assert.deepEqual([...closed], []);
});

test('任何一条生命周期走完就算封闭', () => {
  const machines = [
    machine([{ from: ['待审'], to: '已驳回', terminalType: 'terminated' }], 'approvalStatus'),
    machine([{ from: ['受理'], to: '处理中' }], 'stage'),
  ];
  assert.deepEqual(
    closedBy(machines, { approvalStatus: '已驳回', stage: '受理' }),
    { field: 'approvalStatus', state: '已驳回' },
  );
  assert.equal(closedBy(machines, { approvalStatus: '待审', stage: '受理' }), null);
});

// 没有状态值的记录（没声明生命周期、或者字段还空着）不能被当成封闭的。
test('空状态不封闭', () => {
  const machines = [machine([{ from: ['a'], to: 'b', terminalType: 'completed' }])];
  assert.equal(closedBy(machines, {}), null);
  assert.equal(closedBy(machines, { status: '' }), null);
});

// 规则本身钉在语料上，而不是钉在这四个手写例子上：改了判据就会改这些数字，而这些数字
// 正是「值得为它写这个规则」的那份证据。
// 1273 -> 1307 台:两个包的 bundle 追上了自己的定义——`tob__smart-eldercare-platform`
// 79 -> 109、`tob__event-planning` 3 -> 7。它们的 `app-definition.json` 比索引新，重跑
// precompute 时走了 staleness 那条分支，从文件重建。判据没动，是语料不再落后于源。
test('语料标定：396 个包、824 台状态机、1258 个终态', async () => {
  const packs = await allPacks();
  let machines = 0; let withClosed = 0; let states = 0; const packsWith = new Set();
  for (const pack of packs) {
    for (const declared of pack.states ?? []) {
      machines += 1;
      const closed = closedStatesOf({
        entity: declared.entity,
        field: declared.field,
        transitions: declared.transitions ?? [],
      });
      if (closed.size === 0) continue;
      withClosed += 1;
      states += closed.size;
      packsWith.add(pack.pack);
    }
  }
  assert.equal(packs.length, 417);
  // 状态机总数含没有迁移的纯枚举列（`select` 也进 `states`），所以它比「有终态的机器」
  // 大得多，也更容易被一次改类型推动——真正钉住这条规则的是下面三个数。
  assert.equal(machines, 1307);
  assert.equal(withClosed, 824);
  assert.equal(states, 1258);
  assert.equal(packsWith.size, 396);
});
