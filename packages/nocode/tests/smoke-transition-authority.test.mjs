// 流转授权的**双向**门禁 —— 契约说走得通的角色必须走得通，说走不通的必须走不通。
//
// 这一族缺陷在三轮评测里方向来回翻，而每一轮补的门禁都只堵住了当轮那一侧：
//
//   2026-09-01（run a9cc29c6）10/10 因权限**太松**丢 D0（未登录可读写、无口令切高权角色）
//     → 补了 signed-out / forged-persona 两个探针。
//   2026-09-08（run be2d990b）方向**反过来**变成收得太紧
//     （`core.payment.personel-create-forbidden`、
//     `core.workflow.security-assignment-unavailable`）→ 补了 `goldenWrites`。
//   2026-09-14（run b2fcb06e）又回到太松：`auth.personel.sale-transition-unauthorized`
//     ——「点击 Teslim Edildi Olarak İşaretle 并确认，请求返回 200，刷新后状态为 delivered」，
//     根因逐字是「仓库权限策略同时向 Personel 授予 sale-deliver 和 transitions」。
//
// 所以这一条一条判据管两侧：`transitionAuthority` 把服务端 `recordTransitionAllowed` 那两个
// 声明（边上的 `allowedRoles` × 角色那一侧的 `transitions` 授权）转写成一个契约级答案，
// `transitionAuthorityFlows` 按这个答案挑一对角色 —— 一个该走得通、一个该走不通 —— 各按一次。
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  transitionAuthority, transitionAuthorityFlows, transitionEdgesOf,
} from '../scripts/smoke.mjs';

// `frappe-complex-03` 那一份的形状：销售有 draft → delivered 一条边，Personel 建单、
// 管理员交付。判词的根因是这份契约把 `transitions` 也给了 Personel。
const contract = ({ personelTransitions = undefined, edgeRoles = undefined, rules = undefined } = {}) => ({
  app: {
    audience: 'tob',
    entities: [{
      name: 'Sale',
      fields: [
        { name: 'total', type: 'number' },
        {
          name: 'status',
          type: 'status',
          transitions: [{
            from: ['pending'], to: 'delivered', label: 'Teslim Edildi Olarak İşaretle',
            ...(edgeRoles === undefined ? {} : { allowedRoles: edgeRoles }),
          }],
        },
      ],
    }],
    ...(rules ? { rules } : {}),
    roles: {
      defaultRole: 'admin',
      roles: {
        admin: { entities: { Sale: { read: true, create: true, update: true, transitions: true } } },
        personel: {
          entities: {
            Sale: {
              read: true, create: true,
              ...(personelTransitions === undefined ? {} : { transitions: personelTransitions }),
            },
          },
        },
      },
    },
    views: [{ id: 'sales', type: 'List', entity: 'Sale', route: '/sales', actions: ['create'] }],
  },
});

const edgeOf = payload => transitionEdgesOf(payload)[0].edge;

// ---------------------------------------------------------------------------------------
// 判据本体：`transitionAuthority` 是 `recordTransitionAllowed` 那一句的转写。

test('没有 transitions 授权就是走不通 —— 服务端 `explicitlyGranted` 那一半', () => {
  const payload = contract();
  const verdict = transitionAuthority(payload, 'Sale', edgeOf(payload), 'personel');
  assert.equal(verdict.allowed, false);
  assert.equal(verdict.by, 'grant');
  assert.match(verdict.why, /没有 transitions 授权/u);
});

test('`transitions: true` 就是走得通 —— 这正是评测那一幕的根因', () => {
  const payload = contract({ personelTransitions: true });
  assert.equal(transitionAuthority(payload, 'Sale', edgeOf(payload), 'personel').allowed, true);
});

test('数组授权按边的四个名字之一命中 —— label 也算，与服务端 `names` 同一份', () => {
  const payload = contract({ personelTransitions: ['Teslim Edildi Olarak İşaretle'] });
  const verdict = transitionAuthority(payload, 'Sale', edgeOf(payload), 'personel');
  assert.equal(verdict.allowed, true, '`label` 在 `recordTransitionAllowed` 的 names 里');
  // 目标状态 `to` 也是那四个名字之一。
  const byTo = contract({ personelTransitions: ['delivered'] });
  assert.equal(transitionAuthority(byTo, 'Sale', edgeOf(byTo), 'personel').allowed, true);
});

test('数组授权里没有这条边的任何名字时走不通', () => {
  const payload = contract({ personelTransitions: ['cancelled'] });
  const verdict = transitionAuthority(payload, 'Sale', edgeOf(payload), 'personel');
  assert.equal(verdict.allowed, false);
  assert.match(verdict.why, /只有 cancelled/u);
});

test('`allowedRoles` 在授权之前判 —— 边上排除了，`transitions: true` 也走不通', () => {
  // 服务端 `transitionRestrictionRefuses` 在 `transitionPermissionsFor` 之前跑，
  // 所以一条点名了角色的边拒得动一个 `transitions: true` 的角色。
  const payload = contract({ personelTransitions: true, edgeRoles: ['admin'] });
  const verdict = transitionAuthority(payload, 'Sale', edgeOf(payload), 'personel');
  assert.equal(verdict.allowed, false);
  assert.equal(verdict.by, 'allowedRoles', '拒的是边，不是授权 —— 修法不一样，所以要分得清');
});

test('`allowedRoles` 只会排除，从不授予 —— 列了名字而没有授权仍然走不通', () => {
  // 这一句是 `derive-domain.mjs` 的 `grantDeclaredTransitions` 存在的理由：
  // 那边在生成时把 `allowedRoles` 的名字补成 `transitions` 授权，而判据这一侧
  // 必须照服务端读，否则一份没跑过那道修复的契约会被判成绿的。
  const payload = contract({ edgeRoles: ['admin', 'personel'] });
  const verdict = transitionAuthority(payload, 'Sale', edgeOf(payload), 'personel');
  assert.equal(verdict.allowed, false);
  assert.equal(verdict.by, 'grant');
});

test('`access: "*"` 走得通，而边上的 `allowedRoles` 仍然压得住它', () => {
  const star = {
    app: {
      entities: [{ name: 'Sale', fields: [{ name: 'status', type: 'status', transitions: [{ from: ['a'], to: 'b' }] }] }],
      roles: { roles: { root: { access: '*' }, clerk: { entities: { Sale: { read: true } } } } },
      views: [],
    },
  };
  assert.equal(transitionAuthority(star, 'Sale', edgeOf(star), 'root').allowed, true);
  const narrowed = structuredClone(star);
  narrowed.app.entities[0].fields[0].transitions[0].allowedRoles = ['clerk'];
  assert.equal(transitionAuthority(narrowed, 'Sale', edgeOf(narrowed), 'root').allowed, false,
    '`transitionRestrictionRefuses` 在 `access: "*"` 之前跑');
});

test('审批规则点名的审批人算被授了那个状态 —— `transitionPermissionsFor` 并进来的那一半', () => {
  // 少读这一条，一个被 `rules.approval` 点名的审批人会被判成「走不通」而服务端放行 ——
  // 那是这道门自己制造的一条假红。
  const payload = contract({
    rules: [{
      type: 'approval', entity: 'Sale',
      effect: { approverRoles: ['personel'], approvedState: 'delivered' },
    }],
  });
  const verdict = transitionAuthority(payload, 'Sale', edgeOf(payload), 'personel');
  assert.equal(verdict.allowed, true);
});

test('实体上一条授权都没有的角色走不通', () => {
  const payload = contract();
  payload.app.roles.roles.visitor = { entities: {} };
  const verdict = transitionAuthority(payload, 'Sale', edgeOf(payload), 'visitor');
  assert.equal(verdict.allowed, false);
  assert.match(verdict.why, /一条授权都没有/u);
});

// ---------------------------------------------------------------------------------------
// 两侧各一条流程 —— 这道门「双向」的那一半。

test('两侧各造一条流程：该走得通的和该走不通的', () => {
  const flows = transitionAuthorityFlows(contract());
  assert.equal(flows.length, 2, `期望正反各一条，拿到 ${JSON.stringify(flows.map(f => f.role))}`);
  const [allowed, refused] = flows;
  assert.equal(allowed.expects, 'allowed');
  assert.equal(allowed.role, 'admin', 'admin 持有 transitions: true');
  assert.equal(refused.expects, 'refused');
  assert.equal(refused.role, 'personel', 'personel 一条 transitions 授权都没有');
  for (const flow of flows) {
    assert.equal(flow.kind, 'transition-authority');
    assert.equal(flow.verb, 'transition');
    assert.equal(flow.entity, 'Sale');
    assert.equal(flow.to, 'delivered');
    assert.equal(flow.edgeLabel, 'Teslim Edildi Olarak İşaretle');
    assert.deepEqual(flow.from, ['pending']);
  }
});

test('契约把 transitions 也给了 Personel 时，这条边就没有对照可按了', () => {
  // 评测那一幕的形状：两个角色都走得通 ⇒ 没有「不该走的人」。这条边被跳过，而**这正是**
  // 缺陷本身 —— 所以下面那条测试要求这种契约至少在别处被说出来（见 `coverage` 那一支）。
  assert.deepEqual(transitionAuthorityFlows(contract({ personelTransitions: true })), []);
});

test('每个人都走不通的边也没有对照 —— 没有正例，压不出「已授权却 403」那一侧', () => {
  const payload = contract();
  payload.app.roles.roles.admin.entities.Sale.transitions = false;
  assert.deepEqual(transitionAuthorityFlows(payload), []);
});

test('登不进去的角色不参与挑选 —— 拿一个没有账号的角色去证明拒绝，证明不了授权的事', () => {
  // 与边界流程同一个约定：一个没有账号的角色打开的是空页，而空页与拒绝是同一张截图。
  const payload = contract();
  assert.deepEqual(transitionAuthorityFlows(payload, { signable: new Set(['admin']) }), [],
    'personel 登不进去 ⇒ 反例那一侧没人可派 ⇒ 整条边跳过');
  const both = transitionAuthorityFlows(payload, { signable: new Set(['admin', 'personel']) });
  assert.equal(both.length, 2);
});

test('挑边和挑角色可复现 —— 同一份契约每次跑挑出同一对', () => {
  const payload = contract();
  payload.app.entities[0].fields[1].transitions.unshift({ from: ['*'], to: 'cancelled', label: '取消' });
  const first = transitionAuthorityFlows(payload);
  const again = transitionAuthorityFlows(payload);
  assert.deepEqual(first, again);
  assert.equal(first[0].to, 'cancelled', '按声明顺序取第一条有对照的边');
});

test('编译后的整台机器与字段折叠式两种承载都读得出边', () => {
  const compiled = {
    app: {
      stateMachines: [{
        entity: 'Sale', field: 'status',
        transitions: [{ from: ['pending'], to: 'delivered', label: '交付' }],
      }],
      entities: [{ name: 'Sale', fields: [{ name: 'status', type: 'status' }] }],
      roles: {
        roles: {
          admin: { entities: { Sale: { read: true, transitions: true } } },
          personel: { entities: { Sale: { read: true } } },
        },
      },
      views: [],
    },
  };
  const flows = transitionAuthorityFlows(compiled);
  assert.equal(flows.length, 2);
  assert.equal(flows[0].field, 'status');
});

test('没有状态机的契约不造流程', () => {
  assert.deepEqual(transitionAuthorityFlows({ app: { entities: [{ name: 'Sale', fields: [] }], roles: {}, views: [] } }), []);
  assert.deepEqual(transitionAuthorityFlows({}), []);
});
