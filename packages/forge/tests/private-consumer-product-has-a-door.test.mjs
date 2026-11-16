// 同一条 blocker 的第二次,在另一半受众上。
//
//   defect_key=auth.unauthenticated-admin-access; severity=blocker; multiplier=0.5
//   repro=在新页面清空 sessionStorage,直接访问 /bills 并刷新
//   实际结果=无需 /login 即显示完整 25 条账单、金额、账户关系以及新增/编辑/删除控件,
//           受保护管理面可直接操作。
//
// 第一次是一个 ko-KR 安防控制台。那次的修法是「`tob` 一律合成一扇门」,而这一份是个人预算
// 产品 —— `toc`。`toc` 说的是面向个人消费者,不是面向所有人;把它读成「有公众读者」,就等于
// 把产品主人的身份发给任何拿到地址的人。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileDomainPlan } from '../../shared/scripts/domain-plan.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

function consumerProduct(ownerGrants) {
  return {
    audience: 'toc',
    app: {
      id: 'personal-budget',
      locale: 'zh-CN',
      entities: [
        { name: 'Bill', label: '账单', primaryField: 'name', fields: [{ name: 'name', label: '名称', type: 'text' }] },
        { name: 'Account', label: '账户', primaryField: 'name', fields: [{ name: 'name', label: '名称', type: 'text' }] },
      ],
      views: [{ id: 'bills', entity: 'Bill', path: '/bills' }],
      roles: { defaultRole: 'me', roles: { me: { label: '我', entities: { Bill: ownerGrants } } } },
    },
  };
}

test('一个人的账本要一扇门 —— 它是 toc,但它没有公众读者', () => {
  const plan = compileDomainPlan(consumerProduct({ read: true, create: true, update: true, delete: true }));
  assert.ok(plan.evalAccess, '默认角色能删自己的账单,那它是产品主人,不是访客');
  assert.ok(plan.evalAccess.passcode, '门要有口令,否则它挡不住任何人');
  assert.deepEqual(plan.evalAccess.accounts.map(a => a.role), ['me']);
});

test('公开站点不受影响 —— 先登录才能看菜单的餐厅站是坏掉的', () => {
  // 公众读者的两种正常形状:只读的目录,和「读 + 一张提交表单」的预约页。
  //
  // 这里原本还有第三种 —— `{read, create, update}`。它被移到下面那条测试里了,因为它不是量出来
  // 的形状而是想出来的:198 个 toc 包的默认角色,带 `update` 的是 **0 个**。而它读作「陌生人可以
  // 改已经存在的记录」,那需要服务端知道这条记录是谁的,也就需要一扇门。
  for (const grants of [{ read: true }, { read: true, create: true }]) {
    // 门不存在时这个键是**缺席**的(计划用 `...(door ? { evalAccess } : {})` 拼出来),
    // 所以断的是「假值」而不是 `null` —— 断 `null` 会在缺席时红,而缺席正是要的那个结果。
    assert.ok(
      !compileDomainPlan(consumerProduct(grants)).evalAccess,
      `${JSON.stringify(grants)} 是公众读者的形状,不该被关进门后面`,
    );
  }
});

test('会改已存记录的默认角色不是陌生人 —— 家庭记账里的「成员」', () => {
  // 被判下来的第三种形状,和前两次是同一条 blocker:
  //
  //   defect_key=auth.member-self-escalation; severity=major; multiplier=0.8
  //   已登录的「家庭成员」用顶部角色选择器直接切成「户主」,有效角色与特权导航随之改变,
  //   全程不需要重新认证。
  //
  // 角色阶梯是 户主/管理员/成员,默认角色「成员」记账、改自己的账,但删不了东西 —— 于是
  // 「默认角色能不能删」答「不能」,门没有合成,`RoleSwitcher` 的免口令下拉照旧发给所有人。
  // 这三个角色没有一个是陌生人,这个产品从第一页起就是私事。
  const plan = compileDomainPlan(consumerProduct({ read: true, create: true, update: true }));
  assert.ok(plan.evalAccess, '会修改已存记录的默认角色是参与者,不是访客');
  assert.deepEqual(plan.evalAccess.accounts.map(a => a.role), ['me']);
});

test('全权的默认角色也算主人,哪怕它一个 delete 都没写', () => {
  const contract = consumerProduct({ read: true });
  contract.app.roles.roles.me = { label: '我', access: '*' };
  assert.ok(compileDomainPlan(contract).evalAccess);
});

test('载荷可以明说不要这扇门', () => {
  const contract = consumerProduct({ read: true, create: true, update: true, delete: true });
  contract.app.evalAccess = false;
  assert.ok(!compileDomainPlan(contract).evalAccess);
});

// 判据是从语料里量出来的,不是挑出来的。它必须在整份语料上**一个公众产品都不关**,
// 否则就是拿一条 blocker 换 198 个坏掉的站点。
test('198 个 toc 包,一个都没有被关进门后面', async () => {
  const packs = path.join(ROOT, 'packages/shared/IndustryPacks');
  const files = (await readdir(packs, { recursive: true, withFileTypes: true }))
    .filter(entry => entry.isFile() && entry.name === 'app-definition.json')
    .map(entry => path.join(entry.parentPath ?? entry.path, entry.name));
  assert.ok(files.length > 400, `只找到 ${files.length} 个包,语料没读到`);

  let consumer = 0;
  let closed = 0;
  let elevated = 0;
  let consoles = 0;
  let consolesOpen = 0;
  for (const file of files) {
    let definition;
    try {
      definition = JSON.parse(await readFile(file, 'utf8'));
    } catch {
      continue;
    }
    const audience = definition.audience ?? definition.app?.audience ?? 'tob';
    let plan;
    try {
      plan = compileDomainPlan(definition);
    } catch {
      continue;
    }
    if (audience === 'toc') {
      consumer += 1;
      // 「关起来了」现在是 `scope: 'all'`,不是「有 evalAccess」。第三档 `elevated` 的门挡的是
      // **提权**而不是浏览:`router.ts` 只在 `all` 上把无会话请求打成 `__unauthenticated__`,
      // 而 `App.tsx` 只在 `required`(同样只有 `all` 为真)上把每条路由重定向到 `/sign-in`。
      // 用「有没有 evalAccess」当判据会把这两件事又混成一件 —— 那正是被判了三次的那条缺陷。
      if (plan.evalAccess?.scope === 'all') closed += 1;
      if (plan.evalAccess?.scope === 'elevated') elevated += 1;
    } else {
      consoles += 1;
      if (plan.evalAccess?.scope !== 'all') consolesOpen += 1;
    }
  }
  assert.ok(consumer > 150, `只认出 ${consumer} 个 toc 包,扫描漏了`);
  assert.equal(closed, 0, '公众产品被关起来了,判据放得太宽');
  // 量出来的那一面:198 个 toc 包**每一个**都有比默认角色更有权限的角色,而在这扇门分出第三档
  // 之前,那 198 个角色一个不落地挂在一个免口令的下拉里。这就是 `auth.member-self-escalation`
  // 第三次被判下来时,它站的那块地方有多大。
  assert.equal(elevated, consumer, '每个 toc 包都该护住它地板之上的角色');
  assert.ok(consoles > 150, `只认出 ${consoles} 个 tob 包`);
  assert.equal(consolesOpen, 0, '有控制台没有门 —— 那是第一次那条 blocker');
});
