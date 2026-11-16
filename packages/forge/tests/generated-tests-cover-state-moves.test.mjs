import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const { domainBehaviourModule } = await import(pathToFileURL(path.join(
  ROOT, 'packages/shared/scripts/compile-database-provider.mjs',
)).href);

// 「测试覆盖 API 错误上报、契约一致性、登出和 SDK 启动,**未覆盖患者到收据、医生批准、财务
// 对账等关键业务路径**」—— 一份医疗实验室交付的验收,D3 被扣到 0.57,而这句判词在五轮评审里
// 反复出现(0.44 / 0.57 / 0.57 / 0.69 / 0.57)。
//
// 授权拒绝和 CRUD 往返答的是「记录能不能存」。「医生批准」是一次**状态推进** —— 契约里声明得
// 清清楚楚,却一条测试都没有。这一组钉的是那条路径被生成出来。
function labPlan() {
  return {
    entities: [{
      name: 'LabResult', label: '检验结果', primaryField: 'code',
      fields: [
        { name: 'code', label: '编号', logicalType: 'text', nullable: false },
        { name: 'status', label: '状态', logicalType: 'text', nullable: true },
      ],
    }],
    policies: [{ kind: 'role', id: 'admin', definition: { access: '*' } }],
    stateMachines: [{
      entity: 'LabResult', field: 'status', lifecycle: true,
      states: ['待检验', '医生批准', 'Delivered'],
      transitions: [
        { from: ['待检验'], to: '医生批准' },
        { from: ['医生批准'], to: 'Delivered' },
      ],
    }],
  };
}

test('合法推进被生成,而且断言在读回来的状态上', () => {
  const out = domainBehaviourModule(labPlan());
  assert.match(out, /moves a record to a state the contract allows/u);
  assert.match(out, /domainRepository\.transition\("LabResult", created\.id, "医生批准"/u);
  // 断言写在 readback 上,不是写在「transition 没抛」上 —— 一次返回 200 而库里没动,正是
  // 验收记下来的那类缺陷。
  assert.match(out, /expect\(domainRepository\.get\("LabResult", created\.id, author\)\["status"\]\)\.toBe\("医生批准"\)/u);
});

test('从开局到不了的状态被生成成一条拒绝,而且拒绝之后状态没被改坏', () => {
  const out = domainBehaviourModule(labPlan());
  assert.match(out, /refuses a move the contract does not draw/u);
  // `Delivered` 声明过,但从 `待检验` 出不去 —— 这比编一个不存在的状态名更接近验收会按的地方。
  assert.match(out, /created\.id, "Delivered", created\.version, actor,\n\s*\)\)\.toThrow\(\)/u);
  assert.match(out, /\.toBe\("待检验"\)/u, '拒绝的一半是「什么都没发生」');
});

test('每一步都通的状态机不生成那条拒绝', () => {
  // 没有非法目标就没有那条断言。硬写一个会变成一条永远为真的空测试。
  const plan = labPlan();
  plan.stateMachines[0].transitions = [{ from: ['*'], to: '医生批准' }, { from: ['*'], to: 'Delivered' }];
  const out = domainBehaviourModule(plan);
  assert.match(out, /moves a record to a state the contract allows/u);
  assert.doesNotMatch(out, /refuses a move the contract does not draw/u);
});

test('服务端自己赋值的状态字段,这两条一条都不生成', () => {
  // 显式给一个 serverAssigned 字段开局值会被拒,那会把生成器的问题伪装成产品的缺陷。
  const plan = labPlan();
  plan.entities[0].fields[1].serverAssigned = true;
  const out = domainBehaviourModule(plan);
  assert.doesNotMatch(out, /moves a record to a state/u);
  assert.doesNotMatch(out, /refuses a move the contract does not draw/u);
});

test('没有状态机的契约,输出和从前一个字不差', () => {
  const plan = labPlan();
  plan.stateMachines = [];
  const out = domainBehaviourModule(plan);
  assert.doesNotMatch(out, /a state the contract allows/u);
  assert.match(out, /carries one record through create, read, update and delete/u);
});

// Leripe 实测:边点名 `["titular", "admin"]`,titular 的 read 是行级表达式,探针演员没有 subjectId,
// 推边前的读答「Role is not allowed to read Convite」。读得到整张表的角色先上。
test('边点名了几个角色时,读得到整张表的那个先推;行级授权的角色只有在没别人时才上', () => {
  const plan = labPlan();
  plan.policies = [
    { kind: 'role', id: 'admin', definition: { access: '*' } },
    { kind: 'role', id: 'titular', definition: { entities: { LabResult: { read: 'record.titular == user.subjectId', create: true, transitions: true } } } },
  ];
  plan.stateMachines[0].transitions[0].allowedRoles = ['titular', 'admin'];
  const out = domainBehaviourModule(plan);
  assert.match(out, /const actor = \{ id: 'probe-state', role: "admin" \}/u, 'admin 读得到整张表,先上');
  plan.stateMachines[0].transitions[0].allowedRoles = ['titular'];
  const alone = domainBehaviourModule(plan);
  assert.match(alone, /const actor = \{ id: 'probe-state', role: "titular" \}/u, '只点名了它,就还是它');
});

// 工地平台(JobbrLink)实测:能推 Employee 的 owner/manager 都是 `read: "record.company == user.tenantId"`,
// 没有一个读整张表的可退;探针演员没有租户,推边前的那次读答 `Role is not allowed to read Employee`,
// 红在一个被授权的角色身上。演员要带上这条记录在那一列的值;建记录、读回来的作者要读得到整张表。
test('点名的角色全按行收窄时,推边的演员带上记录在那一列的值,作者换成读整张表的人', () => {
  const plan = labPlan();
  plan.entities.push({ name: 'Company', label: '公司', primaryField: 'name', fields: [{ name: 'name', label: '名称', logicalType: 'text', nullable: false }] });
  plan.entities[0].fields.push({ name: 'company', label: '公司', logicalType: 'relation', relation: 'Company', nullable: false });
  plan.policies = [
    { kind: 'role', id: 'admin', definition: { access: '*' } },
    { kind: 'role', id: 'owner', definition: { entities: {
      LabResult: { read: 'record.company == user.tenantId', create: true, update: 'record.company == user.tenantId', transitions: true },
      Company: { read: 'record.id == user.tenantId' },
    } } },
    { kind: 'role', id: 'manager', definition: { entities: {
      LabResult: { read: 'record.company == user.tenantId', create: true, transitions: true },
      Company: { read: 'record.id == user.tenantId' },
    } } },
  ];
  plan.stateMachines[0].transitions[0].allowedRoles = ['owner', 'manager'];
  const out = domainBehaviourModule(plan);
  assert.match(out, /const actor = \{ id: 'probe-state', role: "owner" \}/u, '点名的第一个还是推边的人');
  assert.match(out, /const author = \{ id: 'probe-state:author', role: "admin" \}/u, '作者换成读整张表的 admin');
  assert.match(out, /const mover = \{ \.\.\.actor, tenantId: String\(created\["company"\] \?\? ''\) \}/u, '演员带上记录的 company');
  assert.match(out, /domainRepository\.transition\("LabResult", created\.id, "医生批准", created\.version, mover\)/u);
  assert.match(out, /created\.id, "Delivered", created\.version, mover,\n\s*\)\)\.toThrow\(\)/u, '非法推进也是同一个演员');
  // 没收窄的角色照旧:一个 `mover` 都不出现。
  plan.policies[1].definition.entities.LabResult.read = true;
  assert.doesNotMatch(domainBehaviourModule(plan), /mover/u);
});

// 产品自己的规则可以把 CPF 钉成 000.000.000-00：生成器不知道格式，种子行知道。文本列在运行时从
// 同实体的种子行读骨架取值；主字段、有选项的列不走这条。
test('自由文本列的样本在运行时按种子行的骨架取值，helper 只在用到时才写进文件', () => {
  const plan = labPlan();
  plan.entities[0].fields.push({ name: 'cpf', label: 'CPF', logicalType: 'text', nullable: false });
  const out = domainBehaviourModule(plan);
  assert.match(out, /"cpf": shapedSample\("LabResult", "cpf", 'domain-behaviour-probe'\)/u);
  assert.match(out, /function shapedSample\(entityName: string, field: string, fallback: string\): string/u);
  assert.doesNotMatch(out, /"code": shapedSample/u, '主字段照旧用字面量，探针要靠它认回自己那一行');
  assert.doesNotMatch(domainBehaviourModule(labPlan()), /function shapedSample/u, '没有文本列就不写 helper');
});
