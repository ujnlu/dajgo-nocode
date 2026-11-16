import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileDomainPlan } from '../../shared/scripts/domain-plan.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

// The shape the P0 was filed against: a ToB console with a narrow default role and an
// administrator beside it. `router.ts` resolves an unauthenticated request through
// `authorization.localDemoRole` whenever the server has no `OAUTH_SERVER_URL`, which is
// every `npm run dev`, every `nocode preview`, and every deployment nobody configured OAuth
// on. If that value is the administrator, an anonymous visitor holds all four verbs.
function console_(audience = 'tob') {
  return {
    audience,
    app: {
      id: 'security-desk',
      entities: [{ name: 'Vehicle', label: '车辆', primaryField: 'plate', fields: [{ name: 'plate', label: '车牌', type: 'text' }] }],
      roles: {
        defaultRole: 'guard',
        roles: {
          admin: { label: '管理员', access: '*' },
          guard: { label: '保安', entities: { Vehicle: { read: true, create: false, update: true, delete: false } } },
        },
      },
    },
  };
}

test('an unauthenticated request is the default role, not the administrator', () => {
  const plan = compileDomainPlan(console_('tob'));
  const admin = plan.policies.find(policy => policy.kind === 'role' && policy.definition?.access === '*');
  assert.equal(admin?.id, 'admin', 'the contract does declare an administrator');
  // The whole finding in one line: the role a nameless request gets must not be that one.
  assert.notEqual(plan.authorization.localDemoRole, admin.id);
  assert.equal(plan.authorization.localDemoRole, plan.authorization.defaultRole);
});

// Asserting the value alone would still pass if `defaultRole` itself happened to be the
// administrator. What must hold is that the answer never *depends* on which role carries
// `access: '*'` — that dependency was the defect.
test('the answer does not read the administrator grant at all', () => {
  const withAdmin = compileDomainPlan(console_('tob'));
  const noAdmin = structuredClone(console_('tob'));
  delete noAdmin.app.roles.roles.admin;
  assert.equal(
    compileDomainPlan(noAdmin).authorization.localDemoRole,
    withAdmin.authorization.localDemoRole,
    'removing the administrator changes nothing about who an anonymous request is',
  );
});

// The half the test above names and cannot reach: it holds the compiler to never *promote*
// a nameless request to the administrator, and a payload is free to declare the
// administrator as its default and get there anyway. The same delivered ko-KR console did,
// and its second acceptance review read the result off a cleared browser: 「清空浏览器状态后
// 直接访问 /dashboard 即呈现管理员角色与内部数据」.
function adminIsTheDefault() {
  const contract = console_('tob');
  contract.app.roles.defaultRole = 'admin';
  return contract;
}

test('a payload that names the administrator as its default still does not hand it out', () => {
  const plan = compileDomainPlan(adminIsTheDefault());
  assert.equal(plan.authorization.defaultRole, 'admin', 'the product still opens as admin for whoever chose it');
  assert.equal(plan.authorization.localDemoRole, 'guard', 'and a request that chose nobody is not admin');
});

// The other spelling of "everything". A payload writing all four verbs on every entity has
// said `access: '*'` in longhand, and reading only the shorthand would let the longhand
// through -- which is the exact shape of the first fix's own gap, one level down.
test('all four verbs on every entity is the same claim as `access: "*"`', () => {
  const contract = adminIsTheDefault();
  contract.app.roles.roles.admin = {
    label: '管理员',
    entities: { Vehicle: { read: true, create: true, update: true, delete: true } },
  };
  assert.equal(compileDomainPlan(contract).authorization.localDemoRole, 'guard');
});

// Nothing to fall back to is not a reason to invent one. A single-audience product's only
// role is its floor, and demanding a narrower one would be demanding a role the request
// never described.
test('a product with one role keeps it, unrestricted or not', () => {
  const contract = adminIsTheDefault();
  delete contract.app.roles.roles.guard;
  assert.equal(compileDomainPlan(contract).authorization.localDemoRole, 'admin');
});

// Digest-verified output (`DOMAIN_PLAN_DRIFT`), so the choice among several narrower roles
// has to be the same one on every compile -- fewest grants first, then by id.
test('the fallback is deterministic when several roles are narrower', () => {
  const contract = adminIsTheDefault();
  contract.app.roles.roles.auditor = { label: '审计', entities: { Vehicle: { read: true } } };
  contract.app.roles.roles.clerk = { label: '文员', entities: { Vehicle: { read: true } } };
  const first = compileDomainPlan(contract).authorization.localDemoRole;
  assert.equal(first, 'auditor', 'one grant each, so the id decides, and it decides the same way twice');
  assert.equal(compileDomainPlan(structuredClone(contract)).authorization.localDemoRole, first);
});

test('a consumer product answers the same way it always did', () => {
  const plan = compileDomainPlan(console_('toc'));
  assert.equal(plan.authorization.localDemoRole, 'guard');
});

// 同一个问题的两个分支,必须给同一个答案。
//
// `actorFor` 的结尾有两条「没有身份」的路:没配 IdP 的服务器走 `localDemoRole`,配了 IdP 但这个
// 请求没登录走 —— 曾经 —— `defaultRole`。上面那几条测试全都只压住了第一条,因为 preview、
// `npm run dev` 和这个仓库跑过的每一次浏览器验证都走第一条。第二条只在真实部署上执行,而它
// 恰恰是把 `defaultRole: admin` 交出去的那一条。
test('两条未登录分支读的是同一个键', async () => {
  const router = await readFile(
    path.join(ROOT, 'packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/router.ts'),
    'utf8',
  );
  const actorFor = router.slice(router.indexOf('function actorFor('), router.indexOf('\nconst entityInput'));
  const code = actorFor.replace(/^\s*\/\/.*$/gmu, '');
  assert.match(code, /!hasIdentityProvider/u, '两条分支都还在,这条测试才有意义');
  assert.doesNotMatch(code, /role: domainPlan\.authorization\.defaultRole/u,
    '一个没有身份的请求不该因为这台服务器配了 OAuth 就换一个角色');
  assert.equal(
    [...code.matchAll(/domainPlan\.authorization\.localDemoRole/gu)].length, 2,
    '两条分支各读一次,读的是同一个键',
  );
});

// Privilege has to come from choosing an identity. `MANUS_TEST_PERSONAS` is that choice's
// switch, it is already what `EvalSignIn` refuses to render without, and `npm run dev` sets
// it while `npm start` does not — so the door stays open locally and shut in production.
test('the persona door is the way up, and production does not open it', async () => {
  const adapter = path.join(ROOT, 'packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/router.ts');
  const router = await readFile(adapter, 'utf8');
  const persona = router.indexOf("MANUS_TEST_PERSONAS === '1'");
  const fallback = router.indexOf('OAUTH_SERVER_URL');
  assert.ok(persona !== -1 && fallback !== -1);
  assert.ok(persona < fallback, 'an explicitly chosen persona is answered before any fallback');

  const scripts = JSON.parse(await readFile(path.join(ROOT, 'packages/shared/templates/web-db-user/package.json'), 'utf8')).scripts;
  assert.match(scripts.dev, /MANUS_TEST_PERSONAS=1/u, 'dev opens the door');
  assert.doesNotMatch(scripts.start ?? '', /MANUS_TEST_PERSONAS/u, 'production does not');
});
