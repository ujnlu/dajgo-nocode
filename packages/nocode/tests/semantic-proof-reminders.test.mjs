// 「到期时通知/提醒」这一族的可执行物是 `reminders`,不是 action。
//
// 实测一份律所控制台(EXPCONTROL):载荷声明了两条 reminders(当天 / 前一天),服务端每分钟扫、
// 壳里的 ReminderInbox 露出来,产品真的会响 —— 而 workflow 分支只认 `action:` 键与生命周期,
// 六条「到期在应用内通知成员」需求全判 needs-ai,`judge --business` 据此 disqualified,
// `repair` 的包对它无话可答:没有 action 可补。声明即执行,和 `effect.refuse` 同一个道理。
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSemanticProofLedger } from '../scripts/lib/semantic-proof.mjs';

const base = {
  entities: [
    { name: 'Task', label: '待办事项', fields: [
      { name: 'description', label: '事项描述', type: 'text' },
      { name: 'dueOn', label: '日期', type: 'date' },
      { name: 'status', label: '状态', type: 'status', options: ['待处理', '已完成'],
        transitions: [{ from: '待处理', to: '已完成', label: '完成' }] },
    ] },
    { name: 'Member', label: '成员', fields: [{ name: 'name', label: '姓名', type: 'text' }] },
  ],
  views: [
    { id: 'tasks', type: 'EntityList', entity: 'Task', columns: ['description', 'dueOn'] },
    { id: 'members', type: 'EntityList', entity: 'Member', columns: ['name'] },
  ],
  integrations: [{ id: 'inapp', kind: 'in_app', label: '应用内通知' }],
};
const withReminders = { app: { ...base, reminders: [
  { id: 'task-due-today', entity: 'Task', dateField: 'dueOn', offsetDays: 0, integration: 'inapp', title: '待办到期:{{description}}' },
] } };
const withoutReminders = { app: base };

const row = (id, text, contractKeys) => ({ id, source: 'user', text, contractKeys });

test('a reminder declared on the requirement\'s own entity proves the due-date notification', () => {
  const ledger = buildSemanticProofLedger([
    row('r1', '在某个待办事项的指定日期，系统向成员发送应用内通知提醒', ['entity:Task', 'field:Task.dueOn']),
  ], withReminders, {});
  assert.equal(ledger.requirements[0].state, 'proved', ledger.requirements[0].reason);
  assert.match(ledger.requirements[0].reason, /task-due-today/u);
});

test('the notification surface is shared, so a row filed on an entity with no date column still reads the contract\'s reminders', () => {
  const ledger = buildSemanticProofLedger([
    row('r2', '成员在应用内查看通知，了解需要处理的事项', ['view:members', 'entity:Member']),
  ], withReminders, {});
  assert.equal(ledger.requirements[0].state, 'proved', ledger.requirements[0].reason);
});

test('without a reminder the same sentence stays needs-ai — nothing was loosened', () => {
  const ledger = buildSemanticProofLedger([
    row('r3', '在某个待办事项的指定日期，系统向成员发送应用内通知提醒', ['entity:Task', 'field:Task.dueOn']),
  ], withoutReminders, {});
  assert.equal(ledger.requirements[0].state, 'needs-ai');
});

test('a workflow sentence that is not about notifying is untouched by the reminder branch', () => {
  const ledger = buildSemanticProofLedger([
    row('r4', '待办事项的状态流转：待处理到已完成', ['entity:Task', 'field:Task.status']),
  ], withReminders, {});
  assert.equal(ledger.requirements[0].state, 'needs-ai');
  assert.doesNotMatch(ledger.requirements[0].reason ?? '', /reminder/u);
});

test('a child entity\'s reminder proves the parent\'s pending-item notification — the mapping lands on the parent', () => {
  // 「为每个案件记录待办及其日期,并在相应日期通知」映射到 Case;提醒在 Task 上,Task.case → Case。
  const def = { app: { ...base,
    entities: [
      { ...base.entities[0], fields: [...base.entities[0].fields, { name: 'case', label: '所属案件', type: 'relation', relationEntity: 'Case' }] },
      base.entities[1],
      { name: 'Case', label: '案件', fields: [{ name: 'title', label: '案件名称', type: 'text' }, { name: 'openedOn', label: '立案日期', type: 'date' }] },
    ],
    reminders: withReminders.app.reminders,
  } };
  const ledger = buildSemanticProofLedger([
    row('r6', '为每个案件记录尚待完成的事项及其日期，并在相应日期通过产品内通知提醒成员处理', ['entity:Case', 'field:Case.openedOn']),
  ], def, {});
  assert.equal(ledger.requirements[0].state, 'proved', ledger.requirements[0].reason);
});

test('a reminder on another entity does not lend its receipt to a row whose own entity is watched by none', () => {
  // Task 有提醒,Member 没有;一条只落在 Task 之外、且 Task 本身**有**提醒的行,不该借到别处的证据。
  // 这里两实体都在 keys 里:Task 自己就有,所以是 proved;把 Task 换成一个自己有日期列却没声明
  // 提醒的实体,就得回 needs-ai。
  const def = { app: { ...base,
    entities: [...base.entities, { name: 'Case', label: '案件', fields: [{ name: 'openedOn', label: '立案日期', type: 'date' }] }],
    reminders: withReminders.app.reminders,
  } };
  const ledger = buildSemanticProofLedger([
    row('r5', '案件立案日期当天通知负责人', ['entity:Case', 'field:Case.openedOn']),
  ], def, {});
  assert.equal(ledger.requirements[0].state, 'needs-ai', ledger.requirements[0].reason);
});
