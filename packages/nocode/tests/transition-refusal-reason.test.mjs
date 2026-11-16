// 服务端已经算出了正确的拒绝理由,然后把它丢掉。
//
// `transition-condition.ts` 的 `conditionRefusal` 是这套栈里唯一会说清「为什么这一步走不通」
// 的地方:它命名字段、说出字段现在的值、说出这条边要求它是什么 ——
// `Transition condition rejected: balance is 0, needs balance > 0`。那句话是为了让站在键盘前
// 的人知道**该先去改哪一列**才写的,它自己的注释就写着这个理由(「tells the person at the
// keyboard that something is wrong and not which column to go and fix」)。
//
// 而 `repository.ts` 的 `transitionRestrictionRefuses` 返回 `boolean`。五个各不相同的约束
// —— `allowedRoles`(角色不在名单)、`ownerOnly`(不是本人)、不认识的 `guard`、`guard` 不满足、
// `condition` 不满足、以及审批门 —— 全部折成同一个 `true`。于是调用点只剩一句能说的话:
//
//   `Role ${actor.role} may not move ${entityName}.${stateField} from ${from} to ${to}`
//   `Role is not allowed to run transition ${label} on ${entityName}`
//
// 两句都在讲**角色**。而真实原因可能与角色一个字都无关:余额没结清、座位不是你的、
// 审批还没签。用户读到的是「你的角色不行」,于是他去找管理员要权限 —— 而要来了也还是走不通,
// 因为要改的是那一列。这是一句把人指向错误方向的错误信息,比不给理由更贵。
//
// 交付评审里这条的形态:一个诊所控制台的「余额未结清不得交付」被判 D2.2,
// 拒绝文案讲的是角色;而契约里那条边写的是 `condition: { field: balance, operator: '<=', value: 0 }`。
//
// ## 修法的方向,以及不许走的那条路
//
// 目标是让 403 **带上真实原因**,而不是把它降级成 200。拒绝语义三档不许混:
// 400 是形状错、403 是授权拒绝、409 是版本冲突 —— 这一条动的只有 403 的**文案**。
//
// 而「带上原因」有一个必须钉住的边界:**真正的角色越权不许泄露内部条件**。
// 一个根本不在 `allowedRoles` 名单里的人,不该从拒绝文案里读到「这张单的余额是 2830」——
// 那是把错误信息变成信息泄露。所以理由分两档:
//
//   * 记录层面的条件(`condition` / `guard` / 审批)⇒ 说出来。请求者本来就能读这一行,
//     这些值他在详情页上看得到,说清楚只是省他一次猜。
//   * 角色层面的拒绝(`allowedRoles`)⇒ 保持笼统。他不该知道这条边的门槛是什么。
//
// ## 这个文件钉五条
//
//  1. 红:`condition` 不满足时,响应里要出现那句具体的拒绝(余额为零),不是笼统那句。
//  2. 守门:`allowedRoles` 越权时,响应里**只有**笼统那句,且不含记录里的任何值。
//  3. `ownerOnly` / 审批门各自保持笼统(同 2 的理由:都是身份层面的话)。
//  4. 判据仍然是那五个约束的**同一份**答案 —— 不许为了拿理由在调用点重抄一遍规则。
//  5. `draw` 侧(控件画不画)的答案一个字不变:理由是给按下去的人看的,不是给渲染器的。
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { pathToFileURL } from 'node:url';
import { sharedFile } from './paths.mjs';

const DOMAIN = await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain');
const condition = await import(pathToFileURL(path.join(DOMAIN, 'transition-condition.ts')).href);
// 边的角色名单从 c2aca069 起由 `state-move-authority.ts` 归一取出(载荷里 `roles` 与
// `allowedRoles` 两种拼写都认)。沙箱是按名字从 repository.ts 里抠函数源码拼起来的,抠不到
// 别的模块 —— 助手一搬走,`transitionRestrictionRefuses` 在沙箱里就 ReferenceError,这个
// 文件的六条行为断言**全部**变成运行时错误而不是判据不满足。和 `conditionRefusal` 同一条
// 路:import 出货的那一份本体放进沙箱,而不是在这里编一个替身。
const authority = await import(pathToFileURL(path.join(DOMAIN, 'state-move-authority.ts')).href);
const REPOSITORY = await readFile(path.join(DOMAIN, 'repository.ts'), 'utf8');

// 取出货源文本去型后在沙箱里跑 —— 与 `cross-scope-write.test.mjs` /
// `scope-conflict-projected-row.test.mjs` 同一条路,跑的是会出货的那一份判据本体。
function fnSource(name) {
  const body = REPOSITORY.match(
    new RegExp(`\\n(?:export )?function ${name}\\([\\s\\S]*?\\n\\}`, 'u'),
  )?.[0];
  assert.ok(body, `repository.ts 里找不到 \`${name}\``);
  return stripTypeScriptTypes(body.replace(/^\s*export /u, '\n'));
}

// 形状取自诊所/经销商那一族:一条边把交付卡在余额上。
// 断言不认识 'balance'/'Delivery' 这几个词本身 —— 它们只是这份契约的写法。
const BALANCE = 'balance';
const STATE = 'status';

const ENTITY = {
  name: 'Order',
  label: 'Order',
  primaryField: 'code',
  stateField: STATE,
  fields: [
    { name: 'code', label: 'code', sourceType: 'text', logicalType: 'text', nullable: false },
    { name: BALANCE, label: BALANCE, sourceType: 'number', logicalType: 'number', nullable: false },
    { name: 'ownerId', label: 'ownerId', sourceType: 'text', logicalType: 'text', nullable: true },
    { name: STATE, label: STATE, sourceType: 'status', logicalType: 'status', nullable: false },
  ],
};

// 五条边,每条只带一个约束,这样每条拒绝的来源都是唯一的。
const CONDITION_EDGE = {
  id: 'deliver', label: '交付', from: ['pending'], to: 'delivered',
  condition: { field: BALANCE, operator: '<=', value: 0 },
};
const ROLE_EDGE = {
  id: 'void', label: '作废', from: ['pending'], to: 'voided',
  allowedRoles: ['Manager'],
};
const OWNER_EDGE = {
  id: 'claim', label: '认领', from: ['pending'], to: 'claimed',
  ownerOnly: true,
};
const GUARD_EDGE = {
  id: 'release', label: '释放', from: ['pending'], to: 'released',
  guard: 'record.ownerId == user.id',
};

const MACHINE = {
  entity: 'Order',
  field: STATE,
  transitions: [CONDITION_EDGE, ROLE_EDGE, OWNER_EDGE, GUARD_EDGE],
};

// 这个角色被显式授予了全部迁移 —— 所以任何拒绝都只能来自边**自己**声明的约束,
// 不会与「没被授予这条迁移」混在一起。
const POLICIES = [{
  kind: 'role',
  id: 'Clerk',
  definition: {
    entities: {
      Order: { read: true, create: true, update: true, transitions: true },
    },
  },
}];

const ACTOR = { id: 'persona-clerk', role: 'Clerk' };

// 余额没结清的那一行。`_ownerId` 是别人的,`ownerId` 列也是别人的 ——
// 让 `ownerOnly` 与 `guard` 两条边各自有话可说。
const UNSETTLED = {
  id: 'initial-order-1',
  code: 'ORD-0001',
  [BALANCE]: 2830,
  ownerId: 'persona-somebody-else',
  _ownerId: 'persona-somebody-else',
  [STATE]: 'pending',
};

/** 装载出货的判据。与本条无关的边一律「不拦」,所以拒绝只能来自被测的那五个约束。 */
function shipped({ policies = POLICIES, plan: extra = {} } = {}) {
  const domainPlan = {
    policies,
    entities: [ENTITY],
    stateMachines: [MACHINE],
    actions: [],
    ...extra,
  };
  const sandbox = {
    conditionRefusal: condition.conditionRefusal,
    domainPlan,
    ROLE_DEFINITIONS: new Map(),
    ENTITY_MACHINES: new Map(),
    ENTITY_PLANS: new Map(),
    businessRules: {},
    mutationAuthorized: base => base,
    accountManagementProblem: () => null,
    closedBy: () => null,
    machinesFor: () => [MACHINE],
    entityPlan: () => ENTITY,
    relationTargetOf: () => null,
    rowsOf: () => [],
    // 审批门:这份契约没有声明,所以恒为「没有政策」。
    approvalPolicyFor: () => undefined,
    approvalSubjectRefusal: () => null,
    scopeConflict: () => false,
    parentScopeAllowed: () => true,
    isScopedPermission: () => false,
    scopedGrantAllows: () => false,
    transitionAllowedRoles: authority.transitionAllowedRoles,
  };
  const source = [
    fnSource('roleDefinition'),
    fnSource('unrestrictedRole'),
    fnSource('namedApproverIs'),
    fnSource('approvalWouldRefuse'),
    fnSource('transitionRestrictionRefuses'),
    '({ transitionRestrictionRefuses })',
  ].join('\n');
  return runInNewContext(source, sandbox, { filename: path.join(DOMAIN, 'repository.ts') });
}

// 这个文件全部前提:那句具体的拒绝**已经被算出来了**。
// 它来自 `transition-condition.ts` 本体,不是这里编的。
const EXPECTED_REASON = condition.conditionRefusal(CONDITION_EDGE.condition, UNSETTLED);

test('前提:`conditionRefusal` 已经能说出余额那句话', () => {
  assert.ok(EXPECTED_REASON, '`conditionRefusal` 对余额没结清的行必须给出理由');
  assert.match(EXPECTED_REASON, /balance/u, '理由里要点名那一列');
  assert.match(EXPECTED_REASON, /2830/u, '理由里要说出这一行现在的值 —— 这才是「该去改哪儿」');
  assert.doesNotMatch(EXPECTED_REASON, /Role/u,
    '这句话与角色一个字都无关 —— 它讲的是记录的状态');
});

// ---------------------------------------------------------------------------------------
// 1. 红:具体理由必须能被调用点拿到

test('`condition` 不满足时,判据要把那句具体理由交出来,而不是一个 true', () => {
  const { transitionRestrictionRefuses } = shipped();
  const refusal = transitionRestrictionRefuses(
    domainPlanOf(), 'Order', CONDITION_EDGE, ACTOR, UNSETTLED,
  );

  // 修复前:`refusal === true`,一个 boolean,理由在函数内部被算出来又被丢掉。
  assert.notEqual(refusal, true,
    '折成 `true` 就是这条缺陷本身 —— `conditionRefusal` 算出的句子在这一行被丢掉,'
      + '调用点于是只能说「你的角色不行」,而真实原因是余额没结清');
  assert.ok(refusal, '这一行确实该被拒 —— 余额 2830,而这条边要求 <= 0');
  assert.equal(typeof refusal, 'string',
    '要携带理由,理由就得是一句话 —— 这是让 403 带上真实原因的最小形状');
  assert.match(refusal, /balance/u, '拒绝里要点名那一列');
  assert.match(refusal, /2830/u,
    '拒绝里要说出这一行现在的值 —— 用户读完就知道该去结清余额,而不是去要权限');
});

test('拒绝理由与 `conditionRefusal` 逐字一致 —— 不许在调用点另写一份措辞', () => {
  const { transitionRestrictionRefuses } = shipped();
  const refusal = transitionRestrictionRefuses(
    domainPlanOf(), 'Order', CONDITION_EDGE, ACTOR, UNSETTLED,
  );
  assert.equal(refusal, EXPECTED_REASON,
    '接线,不是重造:`transition-condition.ts` 已经是唯一说这句话的地方,'
      + '这里再写一份措辞就是这一族缺陷的下一次漂移');
});

// ---------------------------------------------------------------------------------------
// 2. 守门:角色越权不许泄露记录内部的值(这一条很重要)

test('守门:真正的角色越权仍然返回笼统拒绝,不泄露任何记录值', () => {
  const { transitionRestrictionRefuses } = shipped();
  // `Clerk` 不在 `['Manager']` 名单里 —— 这是身份层面的拒绝。
  const refusal = transitionRestrictionRefuses(
    domainPlanOf(), 'Order', ROLE_EDGE, ACTOR, UNSETTLED,
  );
  assert.ok(refusal, '不在名单里就是拒');

  const text = String(refusal);
  // 记录里的每一个值都不许出现在这句话里。
  for (const leaked of ['2830', 'ORD-0001', 'persona-somebody-else', 'initial-order-1']) {
    assert.ok(!text.includes(leaked),
      `角色越权的拒绝里出现了记录内容 \`${leaked}\` —— 一个无权的人不该从错误信息里`
        + '读到这一行的余额、单号或归属。把 403 的文案变详细不许变成信息泄露');
  }
  // 也不许把那条边的门槛说出来 —— 门槛本身就是内部信息。
  assert.ok(!/<=|>=|operator/u.test(text),
    '连这条边的比较符都不该给无权者看见');
});

test('守门:`ownerOnly` 与不满足的 `guard` 同样保持笼统', () => {
  const { transitionRestrictionRefuses } = shipped();
  for (const [name, edge] of [['ownerOnly', OWNER_EDGE], ['guard', GUARD_EDGE]]) {
    const refusal = transitionRestrictionRefuses(
      domainPlanOf(), 'Order', edge, ACTOR, UNSETTLED,
    );
    assert.ok(refusal, `${name}:这一行不是这个人的,该拒`);
    const text = String(refusal);
    for (const leaked of ['2830', 'ORD-0001', 'persona-somebody-else']) {
      assert.ok(!text.includes(leaked),
        `${name} 的拒绝里出现了记录内容 \`${leaked}\` —— 「这一行不是你的」是身份层面的话,`
          + '说完就够了,不该把行里的值一起给出去');
    }
  }
});

// ---------------------------------------------------------------------------------------
// 3. 放行侧一个字不变

test('条件满足时照旧放行', () => {
  const { transitionRestrictionRefuses } = shipped();
  const settled = { ...UNSETTLED, [BALANCE]: 0 };
  const refusal = transitionRestrictionRefuses(
    domainPlanOf(), 'Order', CONDITION_EDGE, ACTOR, settled,
  );
  assert.ok(!refusal,
    '余额结清了就该放行 —— 目标是让 403 带上原因,不是把它降级成 200,也不是反过来多拒一条');
});

test('契约没声明任何约束的边,一个字都不说', () => {
  const { transitionRestrictionRefuses } = shipped();
  const bare = { id: 'bare', label: '推进', from: ['pending'], to: 'next' };
  assert.ok(!transitionRestrictionRefuses(domainPlanOf(), 'Order', bare, ACTOR, UNSETTLED),
    '契约没写限制的边,这里不许长出新的拒绝 —— 语料里绝大多数边是这一档');
});

// ---------------------------------------------------------------------------------------
// 4. 判据来源:仍是同一份答案

test('五个约束仍由这一个函数回答 —— 调用点不许重抄规则', () => {
  const body = REPOSITORY.match(
    /\n(?:export )?function transitionRestrictionRefuses\([\s\S]*?\n\}/u,
  )?.[0] ?? '';
  assert.ok(body, 'repository.ts 里找不到 `transitionRestrictionRefuses`');

  // 五个约束逐个仍在这个函数里被问到。
  //
  // 边的角色名单从 c2aca069 起由 `transitionAllowedRoles(transition)` 归一取出(载荷里
  // `roles` / `allowedRoles` 两种拼写都认),判定 `!edgeRoles.includes(actor.role)` 仍在
  // 这个函数体里。判据要保证的是「这个约束由这一个函数回答」,不是「它的字面量长什么样」——
  // 钉在拼写上,助手一抽就假红:`transitionAllowedRoles` 里的 `AllowedRoles` 前面是词字符,
  // `\ballowedRoles\b` 不匹配,而规则一个字没变。所以这一条同时认字面量与那只助手的调用。
  const CLAUSE_SHAPES = {
    allowedRoles: /\ballowedRoles\b|\btransitionAllowedRoles\s*\(/u,
    ownerOnly: /\bownerOnly\b/u,
    guard: /\bguard\b/u,
    condition: /\bcondition\b/u,
  };
  for (const [clause, shape] of Object.entries(CLAUSE_SHAPES)) {
    assert.match(body, shape,
      `\`${clause}\` 不再由这个函数回答了 —— 五个约束必须留在同一处,`
        + '拆散到调用点就是让它们下一次各自漂移');
  }
  assert.match(body, /approvalWouldRefuse/u, '审批门仍走同一条');
  assert.match(body, /conditionRefusal/u,
    '`condition` 的理由要从 `transition-condition.ts` 取,而不是在这里重新判断');

  // 实体名 / 字段名一个都不许出现在可执行代码里。
  const code = body.replace(/\/\/[^\n]*/gu, '').replace(/\/\*[\s\S]*?\*\//gu, '');
  for (const word of ['Order', 'balance', 'status', 'Clerk', 'Manager']) {
    assert.ok(!new RegExp(`['"\`]${word}`, 'u').test(code),
      `判据里写下了 \`${word}\` —— 约束要由契约的声明说,不许有白名单`);
  }
});

test('两个调用点都把理由说出去', () => {
  // `update` 碰状态列的那一处,和 `transition` 那个动词的那一处。两处修复前
  // 各自拼一句只讲角色的话,而理由就在手边。
  const callsites = [...REPOSITORY.matchAll(/transitionRestrictionRefuses\(/gu)];
  assert.ok(callsites.length >= 2,
    `只找到 ${callsites.length} 个调用点 —— 期望 update 与 transition 两侧都在`);

  // 修复后:调用点必须把返回的理由用掉。判据是「拒绝分支里出现了承接理由的变量」,
  // 而不是某个具体措辞 —— 措辞属于实现。
  const refusalCallsites = [...REPOSITORY.matchAll(
    /(?:const|let)\s+(\w+)\s*=\s*transitionRestrictionRefuses\(/gu,
  )];
  assert.ok(refusalCallsites.length >= 1,
    '至少有一个调用点要把 `transitionRestrictionRefuses` 的返回值接住并用作拒绝文案 —— '
      + '直接写在 `if (...)` 里丢掉返回值,就是这条缺陷本身');
});

// ---------------------------------------------------------------------------------------
// 5. draw 侧不变:理由是给按下去的人看的

test('`recordTransitionAllowed` 仍然只答是/否', () => {
  const body = REPOSITORY.match(
    /\n(?:export )?function recordTransitionAllowed\([\s\S]*?\n\}/u,
  )?.[0] ?? '';
  assert.ok(body, 'repository.ts 里找不到 `recordTransitionAllowed`');
  assert.match(body, /transitionRestrictionRefuses/u,
    'draw 侧继续走同一个判据 —— 画不画和按下去成不成必须同一个答案');
  // 它的返回值被渲染器当布尔用(控件画不画),所以这个函数自己必须仍然返回布尔。
  assert.match(body, /return\s+explicitlyGranted\s*&&/u,
    '`recordTransitionAllowed` 的返回值是给渲染器的布尔 —— 理由不该顺着这条路漏进控件层');
});

/**
 * 沙箱里那份 `domainPlan`。
 *
 * `transitionRestrictionRefuses` 收 plan 作参数(共享模块按 plan 分桶的那个理由),
 * 而这里三处调用要传的是同一份 —— 与沙箱里 `domainPlan` 同一个对象形状。
 */
function domainPlanOf() {
  return { policies: POLICIES, entities: [ENTITY], stateMachines: [MACHINE], actions: [] };
}
