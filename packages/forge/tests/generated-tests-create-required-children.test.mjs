// `requiresChildren` 的实体:生成的状态推进测试要先建满子记录再推。
//
// 一份会计台账的 JournalEntry 声明 `requiresChildren: [{ entity: 'JournalLine', via: 'entry' }]`,
// 生成的 domain.behaviour 测试直接 `transition(…, 'Submitted')`,服务端答「分录行: 0/1」,
// product-tests 门红 —— 生成器的问题被写成产品的缺陷。与 `requireFields` 的 `fillNeeded` 同理。
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const { domainBehaviourModule } = await import(pathToFileURL(path.join(
  ROOT, 'packages/shared/scripts/compile-database-provider.mjs',
)).href);

function ledgerPlan(min = 1) {
  return {
    entities: [
      {
        name: 'JournalEntry', label: '分录', primaryField: 'entryNo',
        requiresChildren: [{ entity: 'JournalLine', via: 'entry', min }],
        fields: [
          { name: 'entryNo', label: '编号', logicalType: 'text', nullable: false },
          { name: 'approvalStatus', label: '状态', logicalType: 'text', nullable: true },
        ],
      },
      {
        name: 'JournalLine', label: '分录行', primaryField: 'description',
        fields: [
          { name: 'description', label: '摘要', logicalType: 'text', nullable: false },
          { name: 'entry', label: '分录', logicalType: 'relation', sourceType: 'relation', relation: 'JournalEntry', nullable: false },
          { name: 'debit', label: '借', logicalType: 'number', nullable: true },
        ],
      },
    ],
    policies: [{ kind: 'role', id: 'admin', definition: { access: '*' } }],
    stateMachines: [{
      entity: 'JournalEntry', field: 'approvalStatus', lifecycle: true,
      states: ['Draft', 'Submitted', 'Approved'],
      transitions: [{ from: ['Draft'], to: 'Submitted' }, { from: ['Submitted'], to: 'Approved' }],
    }],
  };
}

test('the generated move creates the required child, pointed at the parent, before it moves', () => {
  const out = domainBehaviourModule(ledgerPlan());
  const create = out.indexOf('domainRepository.create("JournalLine", {');
  const move = out.indexOf('domainRepository.transition("JournalEntry", created.id, "Submitted"');
  assert.ok(create > 0, 'child create missing');
  assert.ok(move > create, 'child must be created before the move');
  assert.match(out.slice(create, move), /"entry": created\.id,/u, '子记录要指向刚建的父记录');
  assert.doesNotMatch(out.slice(create, move), /"entry": probeRelated/u, 'via 那一列不该再去造一个别的父记录');
});

test('min is honoured: three required lines are three creates', () => {
  const out = domainBehaviourModule(ledgerPlan(3));
  // 按用例数,不按整模块数:多段状态机现在还会多发一条走完整条链的用例,它同样要先把必需的
  // 子行建出来,于是整模块里这一句会出现两次。要问的是「每一条需要子行的用例都建满 min 条」,
  // 而不是「整个文件里一共出现三次」—— 后者会随着别处多一条用例就红,红得没有意义。
  const cases = out.split(/^  it\(/mu).filter(part => part.includes('domainRepository.create("JournalLine", {'));
  assert.ok(cases.length > 0, '没有一条用例建子行');
  for (const one of cases) {
    const creates = one.match(/domainRepository\.create\("JournalLine", \{/gu) ?? [];
    assert.equal(creates.length, 3, `这条用例只建了 ${creates.length} 条子行,min 是 3`);
  }
});

test('an entity without requiresChildren generates no child create', () => {
  const plan = ledgerPlan(); delete plan.entities[0].requiresChildren;
  assert.doesNotMatch(domainBehaviourModule(plan), /domainRepository\.create\("JournalLine"/u);
});
