// 产物自带的那支行为测试，断言的是「结果」而不是「返回了 200」——但它有两个字面量形状的
// 缺陷，让最该被断言的那一类结果**一条都生成不出来**，而且是静默的。
//
// 一份交付的 D3 判词：「add high-value tests that assert expense, review-before-save,
// reporting, budget, and role outcomes」（0.48，占 15%）。角色、保存前校验、CRUD 回读三类
// 早就在生成器里；缺的是状态推进——而这条产品线被判下来最多的正是「点了没反应：返回 200
// 而库里没动」。
import test from 'node:test';
import assert from 'node:assert/strict';
import { domainBehaviourModule } from '../../shared/scripts/compile-database-provider.mjs';

// 状态与选项在 domain-plan 里的真实形状：对象，不是字符串。这是实测产物里抄下来的。
const plan = () => ({
  entities: [{
    name: 'Ticket',
    primaryField: 'ticketNo',
    fields: [
      { name: 'ticketNo', type: 'text', nullable: false },
      { name: 'priority', type: 'text', nullable: false, options: [{ value: 'normal', label: '常规' }, { value: 'urgent', label: '紧急' }] },
      { name: 'status', type: 'text', options: [{ value: 'submitted', label: '已报修' }] },
    ],
  }],
  policies: [{ kind: 'role', id: 'admin', definition: { access: '*' } }],
  stateMachines: [{
    entity: 'Ticket',
    field: 'status',
    states: [
      { value: 'submitted', label: '已报修' },
      { value: 'review', label: '预约诊断' },
      { value: 'done', label: '已完工' },
    ],
    transitions: [{ from: ['submitted'], to: 'review' }],
  }],
});

test('带生命周期的产品生成得出状态推进的断言', () => {
  const source = domainBehaviourModule(plan());
  // 从前 `machine.states[0]` 取到的是整个对象，拿它去 `from` 数组里 includes 永远为假，
  // 于是 reachable 恒空、两条状态测试一条都不写——而挑 machine 的守卫只看 states.length，
  // 状态机顺利入选然后悄悄什么也没产出。
  assert.match(source, /moves a record to a state the contract allows/u,
    '合法推进没有被断言：一次返回 200 而库里没动，正是这条产品线被判最多的缺陷');
  assert.match(source, /refuses a move the contract does not draw/u, '非法推进没有被断言');
  // 目标状态是状态值，不是它的对象或标签。
  assert.match(source, /domainRepository\.transition\("Ticket", created\.id, "review"/u);
  // 「拒绝了」和「拒绝了并且什么都没改」是两件事。
  assert.match(source, /\)\)\.toThrow\(\);[\s\S]{0,200}?\)\["status"\]\)\.toBe\("submitted"\)/u);
});

test('选项字段写的是值，不是整个选项对象', () => {
  const source = domainBehaviourModule(plan());
  assert.match(source, /"priority": "normal"/u, '枚举字段要给一个值');
  // 这个才是缺陷本身：`JSON.stringify(options[0])` 把 {value,label} 整个塞进字段。
  assert.doesNotMatch(source, /"priority": \{/u, '整个选项对象漏进了字段值');
  assert.doesNotMatch(source, /"status": \{/u);
});

test('显式写出的状态字段不会在同一个对象里出现两次', () => {
  const source = domainBehaviourModule(plan());
  const block = source.slice(
    source.indexOf("it('moves a record"),
    source.indexOf('domainRepository.transition'),
  );
  assert.equal((block.match(/"status":/gu) ?? []).length, 1,
    '状态字段被 payloadFor 和调用方各写了一次——重复键，后者恰好赢了所以一直没被发现');
});

test('状态写成裸字符串的包也照样生成', () => {
  // 语料里两种形状都有；按其中一种写死，另一种就静默无输出。
  const bare = plan();
  bare.stateMachines[0].states = ['submitted', 'review', 'done'];
  bare.stateMachines[0].transitions = [{ from: 'submitted', to: 'review' }];
  const source = domainBehaviourModule(bare);
  assert.match(source, /moves a record to a state the contract allows/u,
    'from 写成单个字符串（不是数组）时也要认');
});

// —— 必填探针不能挑生命周期列 ——————————————————————————————————————
//
// `create` 在载荷不带状态列时会盖上机器的开局状态 —— 这是对的，一条记录从哪个状态开始是
// 契约的事，不是创建者的事。于是删掉那一列的探针在断言一个永远不会来的 throw，整道
// `product-tests` 门在一个毫无问题的产品上变红。实测于一份 POS 域：`Caja.estado` 带两条
// transitions，缺省时回来的记录是 `Pendiente`；而 `Producto.categoria` 是没有 transitions
// 的闭集列，缺省时照样抛 `is required` —— 所以判据是 transitions，不是「是不是状态列」。
test('the required-field probe skips a lifecycle column and picks one the server will refuse', () => {
  const source = domainBehaviourModule({
    entities: [{
      name: 'Caja',
      primaryField: 'folio',
      fields: [
        { name: 'folio', type: 'text', nullable: false, sourceType: 'autonumber' },
        { name: 'estado', type: 'text', nullable: false, options: [{ value: 'Pendiente' }, { value: 'Abierta' }] },
        { name: 'montoApertura', type: 'currency', nullable: false },
      ],
    }],
    policies: [{ kind: 'role', id: 'admin', definition: { access: '*' } }],
    stateMachines: [{
      entity: 'Caja', field: 'estado', id: 'caja-estado',
      states: [{ value: 'Pendiente' }, { value: 'Abierta' }],
      transitions: [{ from: 'Pendiente', to: 'Abierta', label: 'Abrir Caja' }],
    }],
  });
  const probe = source.slice(source.indexOf('rejects a create missing a required field'));
  assert.ok(probe, '这支探针本身要还在');
  assert.match(probe, /delete values\["montoApertura"\]/u, '要删的是服务端不会补的那一列');
  assert.doesNotMatch(probe.slice(0, probe.indexOf('});')), /delete values\["estado"\]/u,
    '生命周期列缺省时服务端补开局状态，删它断言不出拒绝');
});

// 没有 transitions 的闭集列不受影响：它仍然是探针的合法人选。
test('a closed-set column with no transitions stays eligible for the probe', () => {
  const source = domainBehaviourModule({
    entities: [{
      name: 'Producto',
      primaryField: 'sku',
      fields: [
        { name: 'sku', type: 'text', nullable: false },
        { name: 'categoria', type: 'text', nullable: false, options: [{ value: 'Plomería' }] },
      ],
    }],
    policies: [{ kind: 'role', id: 'admin', definition: { access: '*' } }],
    stateMachines: [{ entity: 'Producto', field: 'categoria', id: 'p-cat', states: [{ value: 'Plomería' }], transitions: [] }],
  });
  const probe = source.slice(source.indexOf('rejects a create missing a required field'));
  assert.match(probe, /delete values\["sku"\]/u, 'primaryField 仍然优先');
});

// 依赖行由「契约里真正持有 create 的那个角色」建 —— 但那个角色在**这张表上**不能有一列绑在
// 他自己身上。`actorFields: ["host"]` 的授权让服务端把那一列盖成 actor 的 subject，而探针身份
// 没有 subject，盖进去的是空：探针明明填了 host，写入却答 `Space.host is required`，
// product-tests 红在一个按请求配对得完全正确的授权上（한국 공간 대여 플랫폼 실측）。
function rentalPlan() {
  return {
    entities: [
      { name: 'Member', primaryField: 'name', fields: [{ name: 'name', type: 'text', nullable: false }] },
      {
        name: 'Space', primaryField: 'name',
        fields: [
          { name: 'name', type: 'text', nullable: false },
          { name: 'host', type: 'relation', relation: 'Member', nullable: false },
        ],
      },
      {
        name: 'Reservation', primaryField: 'code',
        fields: [
          { name: 'code', type: 'text', nullable: false },
          { name: 'space', type: 'relation', relation: 'Space', nullable: false },
          { name: 'paid', type: 'currency', derived: true, rollup: { entity: 'Payment', via: 'reservation', aggregate: 'sum', field: 'amount' } },
        ],
      },
      {
        name: 'Payment', primaryField: 'code',
        fields: [
          { name: 'code', type: 'text', nullable: false },
          { name: 'reservation', type: 'relation', relation: 'Reservation', nullable: false },
          { name: 'amount', type: 'currency' },
        ],
      },
    ],
    policies: [
      { kind: 'role', id: 'operator', definition: { access: '*' } },
      {
        kind: 'role',
        id: 'host',
        definition: {
          subject: { entity: 'Member' },
          entities: {
            Space: { read: true, create: true, actorFields: ['host'] },
            Member: { read: true, create: true },
            Reservation: { read: true, create: true, update: true, delete: true },
            Payment: { read: true, create: true },
          },
        },
      },
    ],
  };
}

test('依赖行的创建者跳过「这张表上有一列绑在他身上」的角色', () => {
  const out = domainBehaviourModule(rentalPlan());
  const map = /const relatedCreatorRole: Record<string, string> = (\{[^}]*\})/u.exec(out);
  assert.ok(map, '生成的文件里应有 relatedCreatorRole');
  const creators = JSON.parse(map[1]);
  assert.equal(creators.Space, 'operator', 'host 的 Space 授权把 host 列绑在自己身上，探针没有 subject');
  assert.equal(creators.Member, 'operator', '第一个不绑列的角色');
});

test('显式 actorFields: [] 是退出声明，那个角色照旧可以建依赖行', () => {
  const plan = rentalPlan();
  plan.policies = plan.policies.filter(role => role.id !== 'operator');
  plan.policies[0].definition.entities.Space.actorFields = [];
  const creators = JSON.parse(/const relatedCreatorRole: Record<string, string> = (\{[^}]*\})/u.exec(domainBehaviourModule(plan))[1]);
  assert.equal(creators.Space, 'host', '空数组说的就是「这张表不绑我」');
});

test('人人都被绑住时退回原来的选择，让失败照旧说出缺的那一条前提', () => {
  const plan = rentalPlan();
  plan.policies = plan.policies.filter(role => role.id !== 'operator');
  const creators = JSON.parse(/const relatedCreatorRole: Record<string, string> = (\{[^}]*\})/u.exec(domainBehaviourModule(plan))[1]);
  assert.equal(creators.Space, 'host');
});
