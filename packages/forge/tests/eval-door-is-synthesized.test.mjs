import test from 'node:test';
import assert from 'node:assert/strict';
import { compileDomainPlan, verifyDomainPlan } from '../../shared/scripts/domain-plan.mjs';

test('an explicitly hashed sign-in credential is retained without a plaintext fallback', () => {
  const passcodeHash = 'scrypt-v1$abcdefghijklmnopqrstuv$abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ';
  const plan = compileDomainPlan(console_({evalAccess:{passcodeHash,accounts:[{identifier:'admin@example.test',role:'admin'}]}}));
  assert.equal(plan.evalAccess.passcodeHash,passcodeHash);
  assert.equal(plan.evalAccess.passcode,undefined);
  assert.deepEqual(plan.evalAccess.accounts,[{identifier:'admin@example.test',role:'admin'}]);
  assert.throws(()=>compileDomainPlan(console_({evalAccess:{passcodeHash:'broken',accounts:[{identifier:'admin@example.test',role:'admin'}]}})),/passcodeHash/u);
});

// The door exists because the pipeline builds one, not because the request happened to
// print an account table.
//
// Everything downstream of `evalAccess` was written for a delivered ko-KR 車輛 console and
// keys on that one field: `router.ts` refuses the client-asserted persona string and hands
// a nameless request `ANONYMOUS_ROLE`, `RoleSwitcher` stops offering other roles,
// `EvalSignIn` asks for a passcode, and `smoke` / `judge` / browser QA sign in through it.
// That console's PRD carried an 「评测访问入口」 table. A request that never mentions one
// used to leave the whole apparatus dormant and ship the same two blockers -- anonymous
// reads every internal record, and the role menu promotes whoever opens the URL.
function console_(overrides = {}) {
  return {
    audience: 'tob',
    app: {
      id: 'security-desk',
      entities: [{
        name: 'Vehicle',
        label: '车辆',
        primaryField: 'plate',
        fields: [{ name: 'plate', label: '车牌', type: 'text' }],
      }],
      roles: {
        defaultRole: 'guard',
        roles: {
          admin: { label: '管理员', access: '*' },
          guard: { label: '保安', entities: { Vehicle: { read: true, create: false, update: true, delete: false } } },
        },
      },
      ...overrides,
    },
  };
}

test('an operator product that declares no accounts still gets a door', () => {
  const plan = compileDomainPlan(console_());
  assert.deepEqual(
    plan.evalAccess.accounts,
    [{ identifier: 'admin', role: 'admin' }, { identifier: 'guard', role: 'guard' }],
    'one account per declared role, identified by the role id the contract already spells',
  );
  assert.match(plan.evalAccess.passcode, /^[a-z2-9]{10}$/u);
  // No `i`/`l`/`1`/`o`/`0`: it is read off a handover note and typed by a reviewer.
  assert.doesNotMatch(plan.evalAccess.passcode, /[ilo01]/u);
});

test('the door is a function of the contract, so a rescaffold reopens the same one', () => {
  const contract = console_();
  const first = compileDomainPlan(contract);
  const second = compileDomainPlan(contract);
  assert.equal(first.evalAccess.passcode, second.evalAccess.passcode);
  // `verifyDomainPlan` recompiles and compares byte for byte (`DOMAIN_PLAN_DRIFT`), so a
  // passcode with any randomness in it would fail the app's own startup check rather than
  // this assertion.
  verifyDomainPlan(contract, first);

  const other = compileDomainPlan(console_({ id: 'fleet-desk' }));
  assert.notEqual(first.evalAccess.passcode, other.evalAccess.passcode,
    'two products must not share a passcode');
});

test('a product that means to open for a stranger keeps its open door', () => {
  // A consumer front door is supposed to answer an anonymous reader; `router.ts` only
  // withholds the default role where `evalAccess` says the product asked to be closed.
  //
  // 这里要的是一个**真的**临街门面:读目录,提交一次询价,不改任何已经存在的记录。以前这一行
  // 写的是 `{ ...console_(), audience: 'toc' }` —— 把上面那个保安控制台改一个标签,而它的默认
  // 角色是能修改车辆记录的保安。那不是一扇临街的门,那是同一个控制台挂到了公网上,正是这套
  // 机制第一次要挡的东西。判据改成「陌生人不修改已存的记录」之后它才被读了出来。
  //
  // 「开着」现在读的是 `scope`,不是「有没有 evalAccess」。临街门面的访客照旧免登录 ——
  // `router.ts` 只在 `all` 上把无会话请求打成未认证 —— 而门后面站着的管理员要口令,
  // 因为一个免口令就能变成管理员的下拉是同一条 blocker 的第三种形状。
  const storefront = compileDomainPlan({
    ...console_({
      roles: {
        defaultRole: 'visitor',
        roles: {
          admin: { label: '管理员', access: '*' },
          visitor: { label: '访客', entities: { Vehicle: { read: true, create: true } } },
        },
      },
    }),
    audience: 'toc',
  });
  assert.equal(storefront.evalAccess.scope, 'elevated', '门挡的是提权,不是浏览');
  assert.deepEqual(storefront.evalAccess.accounts.map(account => account.role), ['admin']);
  // 真的只有一层权限时,连那扇门都不长 —— 没有可提的权,口令就是纯粹的摩擦。
  assert.equal(compileDomainPlan({
    ...console_({
      roles: {
        defaultRole: 'visitor',
        roles: { visitor: { label: '访客', entities: { Vehicle: { read: true } } } },
      },
    }),
    audience: 'toc',
  }).evalAccess, undefined);
  // And the explicit refusal, for an operator product that wants none.
  assert.equal(compileDomainPlan(console_({ evalAccess: false })).evalAccess, undefined);
  // Nothing to put on it.
  assert.equal(compileDomainPlan(console_({ roles: {} })).evalAccess, undefined);
});

test('a request that printed its own account table keeps it verbatim', () => {
  const plan = compileDomainPlan(console_({
    evalAccess: { passcode: 'Sec#2026', accounts: [{ identifier: 'reviewer01', role: 'admin' }] },
  }));
  assert.deepEqual(plan.evalAccess, {
    passcode: 'Sec#2026',
    accounts: [{ identifier: 'reviewer01', role: 'admin' }],
    // 自己印了账号表的产品要的是整扇门,`scope` 把这句话说出来给 `router.ts` 读。
    scope: 'all',
  });
});

test('an authored idle timeout survives compilation for server-side session expiry', () => {
  const plan = compileDomainPlan(console_({
    evalAccess: {
      passcode: 'Sec#2026',
      idleMs: 15 * 60 * 1000,
      accounts: [{ identifier: 'reviewer01', role: 'admin' }],
    },
  }));
  assert.equal(plan.evalAccess.idleMs, 15 * 60 * 1000);
});

test('an account naming a role nobody declared is not a door onto nothing', () => {
  // The authored table is rejected as a whole rather than half-honoured: what is left is
  // the synthesized door, which at least opens.
  const plan = compileDomainPlan(console_({
    evalAccess: { passcode: 'Sec#2026', accounts: [{ identifier: 'reviewer01', role: 'auditor' }] },
  }));
  assert.deepEqual(plan.evalAccess.accounts.map(account => account.role), ['admin', 'guard']);
});

// tob 也可以有一块公众地板 —— 只要作者写下 `evalAccess.scope: 'elevated'`，并且地板不删不改。
//
// 101 份请求里 28 份写着「公共区域提交」「无需登录」；一份桌椅租赁台的黄金流程第二步是
// 「客户通过公共区域提交预算请求」，后台四个模块都在门后。`hasPublicReader` 对 tob 一律答否
// （ko-KR 安防控制台那条 blocker 要的），于是作者写的账号表把提交表单也关进了门后。
test('an authored elevated scope opens the floor of an operator product, but never a floor that edits', () => {
  const rental = roles => compileDomainPlan(console_({
    roles,
    evalAccess: { passcode: 'EvalOnly!2026', accounts: [{ identifier: 'eval.role1@example.test', role: 'admin' }], scope: 'elevated' },
  }));
  const open = rental({
    defaultRole: 'visitor',
    roles: {
      admin: { label: '管理员', access: '*' },
      visitor: { label: '访客', entities: { Vehicle: { read: true, create: true, scope: 'own' } } },
    },
  });
  assert.equal(open.evalAccess.scope, 'elevated', '作者说地板是公众的，地板又不改东西，就照写');
  assert.deepEqual(open.evalAccess.accounts.map(account => account.role), ['admin']);
  // 会改已存记录的地板不是陌生人：作者写了 elevated 也合成 all。
  const editingFloor = rental({
    defaultRole: 'guard',
    roles: {
      admin: { label: '管理员', access: '*' },
      guard: { label: '保安', entities: { Vehicle: { read: true, update: true } } },
    },
  });
  assert.equal(editingFloor.evalAccess.scope, 'all');
  // 没写这个键的 tob 产品照旧整扇门。
  const silent = compileDomainPlan(console_({
    roles: {
      defaultRole: 'visitor',
      roles: { admin: { label: '管理员', access: '*' }, visitor: { label: '访客', entities: { Vehicle: { read: true, create: true } } } },
    },
    evalAccess: { passcode: 'EvalOnly!2026', accounts: [{ identifier: 'eval.role1@example.test', role: 'admin' }] },
  }));
  assert.equal(silent.evalAccess.scope, 'all');
});
