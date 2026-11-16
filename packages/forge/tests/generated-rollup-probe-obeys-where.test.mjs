// 声明了 `where` 的 rollup,过不了自己生成的那条测试。
//
// 生成器建一条子行、断言合计跟着涨 10。子行的其余字段由 payloadFor 按字段自己的样例取值填,
// 而闭集字段取的是第一个选项——往往正是 `where` 排除掉的那一种。服务端按契约正确地不算它,
// 于是 `expected +0 to be 10`:产品是对的,测试是错的,`verify` 因 product-tests 直接 blocked。
//
// 实测一份会计台账:`Account.credit` 的 rollup 声明 `where: { field: 'posting',
// equals: 'posted' }`,生成的子行写的是 `"posting": "unposted"`。任何用 `equals` 过滤的
// rollup 都中这一条,而 `where` 是 payload 文档里写着的键。
import test from 'node:test';
import assert from 'node:assert/strict';
import { domainBehaviourModule } from '../../shared/scripts/compile-database-provider.mjs';

const plan = (where) => ({
  entities: [
    {
      name: 'Account',
      primaryField: 'code',
      fields: [
        { name: 'code', type: 'text', nullable: false },
        { name: 'credit', type: 'number', rollup: { entity: 'JournalLine', via: 'account', field: 'amount', aggregate: 'sum', ...(where ? { where } : {}) } },
      ],
    },
    {
      name: 'JournalLine',
      primaryField: 'memo',
      fields: [
        { name: 'memo', type: 'text', nullable: false },
        { name: 'account', type: 'relation', nullable: false },
        { name: 'amount', type: 'number', nullable: false },
        {
          name: 'posting',
          type: 'status',
          nullable: false,
          options: [{ value: 'unposted', label: '未过账' }, { value: 'posted', label: '已过账' }],
        },
      ],
    },
  ],
  policies: [{ kind: 'role', id: 'admin', definition: { access: '*' } }],
  stateMachines: [],
});

// 被计入的那一行所在的片段:从建子行到第一条 expect 为止。
function countedRow(source) {
  const start = source.indexOf('const opening = readBack();');
  assert.notEqual(start, -1, '生成器没有写出合计守恒这条测试');
  const end = source.indexOf('expect(readBack()).toBe(opening + countedValue)', start);
  return source.slice(start, end);
}

test('equals 过滤的 rollup,计入行满足 where', () => {
  const source = domainBehaviourModule(plan({ field: 'posting', equals: 'posted' }));
  const row = countedRow(source);
  assert.match(row, /"posting": "posted"/u, '计入行必须过 where,否则断言的是契约的反面');
  assert.doesNotMatch(row, /"posting": "unposted"/u, '样例取值把被排除的那一种填了进去');
  // 同一个字段不能在同一个对象字面量里出现两次。
  assert.equal(row.match(/"posting":/gu).length, 1);
});

test('notIn 过滤的 rollup,计入行避开名单上的值', () => {
  const source = domainBehaviourModule(plan({ field: 'posting', notIn: ['unposted'] }));
  const row = countedRow(source);
  assert.match(row, /"posting": "posted"/u, '闭集里挑一个不在 notIn 上的值');
  assert.equal(row.match(/"posting":/gu).length, 1);
  // 被排除的那一行仍然要被断言:合计不该因它而动。
  assert.match(source, /"posting": "unposted"[\s\S]{0,200}?expect\(readBack\(\)\)\.toBe\(opening \+ countedValue\)/u);
});

test('in 过滤的 rollup,计入行取名单里的值;排除那半段取闭集里不在名单上的值', () => {
  const source = domainBehaviourModule(plan({ field: 'posting', in: ['posted'] }));
  const row = countedRow(source);
  assert.match(row, /"posting": "posted"/u, '计入行必须落在 in 的名单里,否则服务端正确地不算它');
  assert.match(source, /"posting": "unposted"/u, 'in 的反面从闭集里挑,排除那半段照发');
});

test('没有 where 的 rollup 一如既往', () => {
  const source = domainBehaviourModule(plan(null));
  const row = countedRow(source);
  assert.match(row, /"amount": 10/u);
  assert.equal((row.match(/"posting":/gu) ?? []).length, 1, '无 where 时仍按样例取值填,不多不少');
});

// —— `where` 问的那一列不长在子行上的那一半 ————————————————————————————————
//
// 「只统计已批准**单据**下的行项」是条件聚合里最常见的一种，而单据的状态住在子行指向的那一
// 行上：子行上一个 `derived` 列带 `lookupField`，服务端每次读时取过来。往子行写那一列是一次
// 无声的空写，于是计入行过不了 `where`、合计不动、`expected 0 to be 10` —— 同一个失败，
// 换了一扇门进来。
//
// 实测一份会计台账**躲过了**它，而躲过的理由是运气：`probeRelated` 建的那条分录恰好从种子里
// 抄到了 `approved`。种子里第一条是 draft 的产品就会红，而红的是测试不是产品。
const hopPlan = (where) => ({
  entities: [
    {
      name: 'Account',
      primaryField: 'code',
      fields: [
        { name: 'code', type: 'text', nullable: false },
        { name: 'credit', type: 'number', rollup: { entity: 'JournalLine', via: 'account', field: 'amount', aggregate: 'sum', where } },
      ],
    },
    {
      name: 'JournalLine',
      primaryField: 'memo',
      fields: [
        { name: 'memo', type: 'text', nullable: false },
        { name: 'account', type: 'relation', nullable: false, relation: 'Account' },
        { name: 'entry', type: 'relation', nullable: false, relation: 'JournalEntry' },
        { name: 'amount', type: 'number', nullable: false },
        { name: 'entryApproval', type: 'text', derived: true,
          lookupField: { entity: 'JournalEntry', via: 'entry', field: 'approvalStatus' } },
      ],
    },
    {
      name: 'JournalEntry',
      primaryField: 'entryNo',
      fields: [
        { name: 'entryNo', type: 'text', nullable: false },
        { name: 'approvalStatus', type: 'status', nullable: false,
          options: [{ value: 'draft', label: '草稿' }, { value: 'approved', label: '已批准' }] },
      ],
    },
  ],
  policies: [{ kind: 'role', id: 'admin', definition: { access: '*' } }],
  stateMachines: [],
});

test('隔一跳的 where：计入行指向一条状态对的关联记录，而不是往 derived 列空写', () => {
  const source = domainBehaviourModule(hopPlan({ field: 'entryApproval', equals: 'approved' }));
  const row = countedRow(source);
  assert.doesNotMatch(row, /"entryApproval":/u, 'derived 列写进去也读不回来，写了等于没写');
  assert.match(row, /"entry": probeRelated\("JournalEntry", actor, \{ "approvalStatus": "approved" \}\)/u);
  // 被排除的那一半：第二条关联记录，状态相反。
  const excluded = source.slice(source.indexOf('expect(readBack()).toBe(opening + countedValue)'));
  assert.match(excluded, /"entry": probeRelated\("JournalEntry", actor, \{ "approvalStatus": "draft" \}\)/u);
});

test('覆盖值进缓存键 —— 否则两条关联记录塌成一条，测试的两半互相抵消', () => {
  const source = domainBehaviourModule(hopPlan({ field: 'entryApproval', equals: 'approved' }));
  assert.match(source, /const key = JSON\.stringify\(\[entityName, actor\.id, actor\.role, actor\.tenantId, overrides \?\? null\]\)/u);
  assert.match(source, /domainRepository\.create\(entityName, \{ \.\.\.values, \.\.\.\(overrides \?\? \{\}\) \}, author\)/u);
});

test('隔一跳而挑不出两个取值时整条测试不发 —— 恒红的自带测试会堵死 product-tests', () => {
  const single = hopPlan({ field: 'entryApproval', equals: 'approved' });
  single.entities[2].fields[1].options = [{ value: 'approved' }];
  const source = domainBehaviourModule(single);
  assert.doesNotMatch(source, /rows it sums/u);
});

test('不隔跳的老路一如既往', () => {
  const source = domainBehaviourModule(plan({ field: 'posting', equals: 'posted' }));
  assert.match(countedRow(source), /"posting": "posted"/u);
});
