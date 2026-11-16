// 免口令提权 —— 同一条缺陷第三次被判下来,这一次是 blocker。
//
//   defect_key=auth.member-self-escalation; severity=blocker; multiplier=0.5
//   成员账号可在演示身份菜单无口令切换为家庭所有者,服务端随即返回所有者导航与权限,
//   刷新后仍保持升权状态。复现:/login 用 member 账号登录 → 打开家庭成员菜单 →
//   选择家庭所有者 → 刷新。
//
// 前两次的修法都是把 `hasPublicReader` 收紧一格(先加 `delete`,再加 `update`)。这一份的
// 默认角色只有 `read` 和 `create`,按任何一版谓词它都是公众读者 —— 而且它确实是。所以这次
// 改的是那个谓词答的**题**:「有没有公众读者」决定不登录能看到什么,「地板之上能不能免口令
// 拿到」是另一件事,而被判下来的从来是后者。
//
// 两半都要执行,不是读源码:合成那一半在编译器里,强制那一半在服务端。
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileDomainPlan } from '../../shared/scripts/domain-plan.mjs';

const ADAPTER = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../shared/ProviderAdapters/local-sqlite/server/manus-domain',
);

// 打分报告里那个产品的角色阶梯,原样。成员能记账(read + create),不能改也不能删。
function household(audience = 'toc') {
  return {
    audience,
    app: {
      id: 'household-ledger',
      locale: 'zh-CN',
      entities: [
        { name: 'Expense', label: '支出', primaryField: 'title', fields: [{ name: 'title', label: '摘要', type: 'text' }] },
        { name: 'Budget', label: '预算', primaryField: 'name', fields: [{ name: 'name', label: '名称', type: 'text' }] },
      ],
      roles: {
        defaultRole: 'member',
        roles: {
          owner: { label: '家庭所有者', access: '*' },
          member: { label: '家庭成员', entities: { Expense: { read: true, create: true }, Budget: { read: true } } },
        },
      },
    },
  };
}

// 一个真正的公众目录:访客只读,店主全权。这一条是收紧谓词的那两版反复警告要保住的东西 ——
// 它必须仍然对陌生人开着。
function catalogue() {
  return {
    audience: 'toc',
    app: {
      id: 'bistro',
      entities: [{ name: 'Dish', label: '菜品', primaryField: 'name', fields: [{ name: 'name', label: '名称', type: 'text' }] }],
      roles: {
        defaultRole: 'visitor',
        roles: {
          owner: { label: '店主', access: '*' },
          visitor: { label: '访客', entities: { Dish: { read: true } } },
        },
      },
    },
  };
}

test('地板之上的角色进门后面,哪怕默认角色是公众读者', () => {
  const plan = compileDomainPlan(household());
  assert.ok(plan.evalAccess, '合成了一扇门 —— 从前这里是 null,于是提权免口令');
  assert.equal(plan.evalAccess.scope, 'elevated');
  assert.deepEqual(
    plan.evalAccess.accounts.map(account => account.role),
    ['owner'],
    '门后面只有所有者;成员是地板,他本来就有那个身份',
  );
});

test('公开浏览没有被这扇门关掉', () => {
  const plan = compileDomainPlan(household());
  // `required` 由 scope 决定(router.ts),而 scope 是 elevated —— 陌生人照旧读默认角色的产品。
  assert.equal(plan.evalAccess.scope, 'elevated');
  assert.equal(plan.authorization.localDemoRole, 'member', '没有身份的请求仍然是成员');
});

test('公众目录的店主也在门后面,而访客照旧免登录', () => {
  const plan = compileDomainPlan(catalogue());
  // 访客只读、店主全权 —— 店主同样是地板之上的一级,所以这里**也**该有一扇门。
  // 断言的是它挡的范围,不是它不存在:一个免口令就能变成店主的菜单是同一条缺陷。
  assert.equal(plan.evalAccess?.scope, 'elevated');
  assert.deepEqual(plan.evalAccess.accounts.map(a => a.role), ['owner']);
});

test('ToB 控制台照旧整扇门,一个角色都不留在门外', () => {
  const plan = compileDomainPlan({
    audience: 'tob',
    app: {
      id: 'ops',
      entities: [{ name: 'Ticket', label: '工单', primaryField: 'code', fields: [{ name: 'code', label: '编号', type: 'text' }] }],
      roles: {
        defaultRole: 'agent',
        roles: {
          admin: { label: '管理员', access: '*' },
          agent: { label: '客服', entities: { Ticket: { read: true, update: true } } },
        },
      },
    },
  });
  assert.equal(plan.evalAccess.scope, 'all');
  assert.deepEqual(plan.evalAccess.accounts.map(a => a.role).sort(), ['admin', 'agent']);
});

test('同一份契约编译两次得到同一扇门（domain-plan.json 是按摘要校验的）', () => {
  assert.deepEqual(
    compileDomainPlan(household()).evalAccess,
    compileDomainPlan(household()).evalAccess,
  );
});

// 强制那一半。合成一扇门而服务端不认它,等于把一张门的图片挂在洞口上。
test('服务端按角色拒绝客户端断言的 persona,而不是按“有没有门”', async () => {
  // 无扩展名的相对导入(`./account-sign-in`)要靠这个解析钩子,和 `adapter-behaviour` 同一条。
  register('./adapter-resolver.mjs', import.meta.url);
  const { doorScopeOf, gatedRolesOf, personaAllowedBy } =
    await import(path.join(ADAPTER, 'persona-authority.ts'));
  const plan = compileDomainPlan(household());
  assert.equal(doorScopeOf(plan), 'elevated');
  assert.deepEqual(gatedRolesOf(plan), ['owner']);
  // 复现路径的最后一步,在服务端答的那个答案。
  assert.equal(personaAllowedBy(plan, 'owner'), false, '成员断言自己是所有者 —— 换不到');
  assert.equal(personaAllowedBy(plan, 'member'), true, '地板照旧,否则公开浏览就没了');

  const tob = compileDomainPlan({
    audience: 'tob',
    app: {
      id: 'ops',
      entities: [{ name: 'Ticket', label: '工单', primaryField: 'code', fields: [{ name: 'code', label: '编号', type: 'text' }] }],
      roles: { defaultRole: 'agent', roles: { admin: { access: '*' }, agent: { entities: { Ticket: { read: true } } } } },
    },
  });
  assert.equal(doorScopeOf(tob), 'all');
  assert.equal(personaAllowedBy(tob, 'agent'), false, '全挡时连默认角色也要走门');
});

// —— 目录实体的 CRUD 默认 ——
//
// 同一份评分卡的另一条：「在仪表盘增加真正的快速新增区」（0.69，权重 20%）。那份产品的
// 类别页和预算页没有任何新建入口，而它的角色对两者都授予了四个动词。
//
// 成因是 `viewActionDefaults` 用「有没有生命周期」回答了「是不是一份读出来的投影」。语料上
// 这两件事差得很远：309 个实体坐在一个**已经声明自己是维护型集合**的 view type 上被这条挡下，
// 其中只有 2 个读起来像投影。
import { readsAsProjection, viewActionDefaults } from '../scripts/view-actions.mjs';

const catalogueContract = {
  app: {
    entities: [
      { name: 'Dish', label: '菜品', primaryField: 'name', fields: [{ name: 'name', label: '名称', type: 'text' }] },
      { name: 'SalesPerformanceView', label: '销售业绩', primaryField: 'period', fields: [{ name: 'period', label: '期间', type: 'text' }] },
    ],
    views: [
      { id: 'dishes', type: 'EntityList', entity: 'Dish' },
      { id: 'performance', type: 'EntityList', entity: 'SalesPerformanceView' },
    ],
    roles: { defaultRole: 'admin', roles: { admin: { access: '*' } } },
  },
};

test('没有状态机的目录实体拿回它被授予的动词', () => {
  const defaults = viewActionDefaults(catalogueContract);
  const dishes = defaults.find(entry => entry.view === 'dishes');
  assert.ok(dishes, '菜品是人建出来并维护的，它只是没有状态要走');
  assert.deepEqual(dishes.actions, ['create', 'update', 'delete']);
});

test('读出来的投影仍然不长出新建按钮', () => {
  // 这条是原来那个判据真正在防的东西，注释里点名的五个投影都是 `…View` 结尾。
  const defaults = viewActionDefaults(catalogueContract);
  assert.equal(defaults.find(entry => entry.view === 'performance'), undefined);
  for (const name of ['SalesPerformanceView', 'CustomerRankingView', 'ServiceExecutionView',
    'BanquetAnalyticsView', 'PlatformAnalyticsView']) {
    assert.equal(readsAsProjection({ name, label: name }), true, `${name} 应当被读成投影`);
  }
  // 而一个普通的目录实体不该被它碰到。
  for (const label of ['菜品', '技师', '护理项目', '可预约时段', '婚礼回执', '订单明细']) {
    assert.equal(readsAsProjection({ name: label, label }), false, `${label} 不是投影`);
  }
});
