import { evalSessionRecovery } from './eval-session';
import { bindDomainSession } from './domain-session';
import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { publicProcedure, router } from '../_core/trpc';
import {
  resolveActorRole,
  resolveContractAdministratorRole,
  resolveLocalDemoActor,
  resolveTestPersona,
} from './actor-role';
import { ensureLocalInitialData, demoDefaultOwners, demoPersonaTenants, refreshDemoIdentityIfStale } from './demo-seed';
import { accountActorActive, accountSignInAvailable, evaluationAccountActor, resolveAccountSignIn, verifyAccountPasscode, hashAccountPasscode } from './account-sign-in';
import type { EvaluationAccount } from './account-sign-in';
import { mintEvalSession, resolveEvalSession, resolveEvalCredential, revokeEvalSession, lockedEvalSession, revokeEvalSessionsForCredential } from './eval-session';
import type { EvalCredentialPrincipal } from './eval-session';
// identity:产品自己的账号表(停用/自带口令)与登录第二步(TOTP)。两处挂钩,见 `evalSignIn`。
import { signInWithAccount, accountSessionVersion } from './users';
import { totpChallengeFor } from './totp';
import { CredentialStore } from './credential-store';
import { withSensitiveRequest, type SensitiveOperation } from './sensitive-operation';
import { domainDatabase } from './database';
import { buildRecordDocument, type DocumentSpec } from './document-model';
import { doorScopeOf, gatedRolesOf, personaAllowedBy } from './persona-authority';
import { visibleViewIdsForActor } from './contract-runtime';
import { getOutbox, listOutbox, retryOutbox, enqueueOutbox, type OutboxRow, type IntegrationDeclaration } from './integrations';
import { outboxVisibleTo, outboxRetryAllowed } from './outbox-access';
import { startOutboxSweep, sweepOutbox } from './outbox-sweep';
import { startScheduledJobs } from './scheduled-jobs';
import { DomainRepositoryError } from './error';
import { domainPlan } from './plan';
import { buildPeriodReport, type PeriodReportSpec } from './period-report';
import { templateTextFromUpload } from './upload-values';
import { translateFieldText } from './field-translation';
import { domainRepository } from './repository';
import type { DomainActor } from './types';
import { signInAttemptKey, signInRateLimiter } from './sign-in-rate-limit';
import { approvalNarrowedRoles } from './approval-policy';
import {
  assistantAvailable, assistantChat, executeProposal, executeMcpProposal, entityCapabilities, SERVER_WRITE_TOOLS,
} from './assistant';
import { deleteMcpServer, listMcpServers, mcpServerById, probeMcpServer, saveMcpServer } from './mcp-servers';
import { SKILL_LIMITS, deleteAssistantSkill, listAssistantSkills, saveAssistantSkill, skillsFor } from './assistant-skills';
import { ASSISTANT_PRESETS, testProviderConnection } from './assistant-provider';
import { isAdministrator, type ProcedureKit } from './administration';
// 特性路由:每一族能力自己一个文件,过程在这里汇进单入口。它们不 import 这个文件(会成环),
// 拿的是下面那只 `procedureKit`。
import { usersProcedures } from './users-router';
import { developerProcedures } from './developer-router';
import { engagementProcedures } from './engagement-router';
import { auditProcedures } from './audit-router';
import { platformProcedures } from './platform-router';
import {
  activeAssistantProfileId, deleteAssistantProfile, describeAssistantSettings, listAssistantProfiles, readAssistantSettings,
  saveAssistantProfile, selectAssistantProfile,
} from './assistant-settings';

// 服务端读一次,不每次请求重算。`domainPlan` 是启动时编译好的常量。
//
// 读在 `actorFor` 之前,因为它现在是这扇门开不开的判据,不只是登录表单的数据源。
const evalAccess = (domainPlan as {
  evalAccess?: {
    passcode?: string;
    passcodeHash?: string;
    accounts: EvaluationAccount[];
    scope?: 'all' | 'elevated';
    idleMs?: number;
    pinHash?: string;
    credentialAdminRoles?: string[];
  };
}).evalAccess ?? null;
// 共享的 `pinHash`,或任一账号自己的 `accounts[].pinHash`(U31:每个评测账号一个 PIN)。
// `domain-plan.mjs` 按同一对键决定 `idleMs` 的默认值,两边读的是同一份判据。
const pinRequired = Boolean(evalAccess?.pinHash) || Boolean(evalAccess?.accounts?.some(account => account.pinHash));
const credentialStore = evalAccess
  ? new CredentialStore(domainDatabase, evalAccess.accounts,
    evalAccess.passcodeHash ? { hash: evalAccess.passcodeHash } : evalAccess.passcode ?? '', evalAccess.pinHash,
    { hash: hashAccountPasscode, verify: verifyAccountPasscode }) : null;
const documents = (domainPlan.documents ?? []) as DocumentSpec[];

/**
 * Whether this role may fetch this printable layout.
 *
 * `documents[].roles` reads exactly like `reports[].roles` on the same contract, and until
 * this function existed only one of the two was enforced: `report` refuses a role outside
 * its list, `document` consulted nothing but the record's own read permission. Measured on
 * a de-DE Rezeptportal by declaring `roles: ["admin", "arzt"]` on its Arztbrief layout and
 * fetching it as the patient -- 200 either way, seven rows of the doctor's letter,
 * including the signing identity. `derive-precheck` had been telling authors to write the
 * key for exactly this ("每个读得到这张表的角色都取得到它") and adding it changed nothing.
 *
 * Absent or empty means unrestricted, so this is a no-op for every contract that does not
 * declare it: scanned over all 417 shipped packs, none declares `documents[]` at all.
 */
function documentRoleAllows(spec: DocumentSpec, role: string): boolean {
  return !Array.isArray(spec.roles) || spec.roles.length === 0 || spec.roles.includes(role);
}

// 谁都不是。
//
// 契约声明了 `evalAccess`,等于产品自己说了「进这里要凭账号和口令」。那句声明必须挡得住,
// 否则它比不说更糟 —— 一份交付的 ko-KR 车辆控制台被判了两条 blocker,两条都是这句声明没被
// 强制执行的两面:「清空浏览器状态后直接访问 /dashboard 即呈现管理员角色与内部数据」,以及
// 「保安可在角色选择器无密码切换到管理员并恢复新增和 26 个删除入口」。
//
// 这个角色 id 不是契约声明过的任何一个,所以 `permissionFor` 在它上面查不到 policy,四个动词
// 全为 false,`visibleViewIdsForActor` 返回空 —— 拒绝发生在**授权那一层**,不是靠前端不画按钮。
// 绕过界面直接打 tRPC 拿到的也是这个答案,这是「门」和「门的图片」的区别。
//
// 只在声明了 `evalAccess` 的产品上生效:没有门的产品(ToC 目录、演示环境)里,未登录访客读
// `localDemoRole` 仍然是对的,把他们也挡在外面等于把产品关掉。
//
// 而且只在门**开得了**的地方生效。`evalSignIn` 校验完口令返回的是一个角色,客户端拿它走
// `switchTo` 绑 persona,而 persona 只在 `MANUS_TEST_PERSONAS=1` 时被下面的 `actorFor` 认。
// 没开那个开关时这扇门本来就通不过(`EvalSignIn` 自己会渲染成「未开启演示身份」),此时再挡
// 人,产品就是彻底打不开而不是更安全 —— 那条路上的身份是 OAuth,走 `ctx.user`,一个字都没动。
const ANONYMOUS_ROLE = '__unauthenticated__';

// 这份构建有没有一扇门。
//
// 两个来源,任一即可:交付说明里印出来的那张静态评测账号表(`evalAccess`),以及产品自己创建的
// 账号 —— 契约里声明了 `subject` 的角色所对应的实体,只要那个实体既有登录标识又有口令字段
// (见 `account-sign-in.ts`)。第二个来源是补上的:一份私教 SaaS 的验收把「教练创建的客户
// 账号登不进去」判成了 blocker,而那条流程每一步都是产品自己的,只有门不认它。
function doorDeclared() {
  return Boolean(evalAccess) || accountSignInAvailable(domainPlan);
}

// 「谁能拿到哪个角色」搬去了 `persona-authority.ts`,连同它三次被判下来的来历。
// 这里只留调用点:判断本身要能被单测直接执行,而这个文件从 `plan.ts` 读一个编译期常量。
function doorScope() {
  return doorScopeOf(domainPlan);
}

function personaAllowed(role: string): boolean {
  return personaAllowedBy(domainPlan, role);
}

// 一扇 `'elevated'` 的门,对一个不带票据的请求算不算关着。
//
// 值和裸写 `pinRequired` 在调用点上是同一个:`pinRequired` 是「共享 `pinHash` 或任一账号的
// `pinHash`」,有 pinHash 就有 `evalAccess`,有 `evalAccess` 的 `doorScope()` 一定不是 null,而 `'all'` 那一档
// 在调用点的上一行已经返回了 —— 剩下的只可能是 `'elevated'`。所以这不是把强制放宽或收紧。
//
// 分出个名字是为了让**判据读的是门**这件事在调用点上看得见。这一处出过的缺陷恰恰是判据的形状:
// 把强制挂在 PIN 上,只有配了 PIN 的构建才被挡,而一份有账号表、有登录页、有票据、只是没配 PIN
// 的账单产品于是被判了唯一的 blocker。一行裸的 `if (pinRequired)` 保留着那个形状 —— 读到它的人
// 没有办法从这一行本身看出它其实已经读过门了,下一次「顺手放宽一点」就又从这里开始。
function doorRefusesUnticketed(): boolean {
  return doorScope() === 'elevated' && pinRequired;
}

// 这里曾经还有一个 `evalDoorEnforced()`,它在 `doorDeclared()` 之外还要求
// `MANUS_TEST_PERSONAS === '1'`。理由是「没开那个开关时这扇门本来就通不过,此时再挡人,产品
// 就是彻底打不开而不是更安全」—— 当时成立,现在不成立了。
//
// 变的是门自己:口令验完回来的是一张**服务端签发并登记**的票据(`eval-session.ts`),后来又
// 接上了产品自己的账号记录(`account-sign-in.ts`)。这两条都不依赖那个开关所防的东西 ——
// 开关防的是**客户端自己拼的**身份串,而票据是服务端自己发的,账号是库里真实存在的。门早就
// 能在 `npm start` 下开了,只是它的钥匙孔还锁在那个开关里。
//
// 代价是一份账单产品的验收把它读成了唯一的 blocker:「全新无会话浏览器可直接进入核心账单页、
// 读取全部数据并执行写操作,评测登录未形成访问控制边界」,复现路径 `http://127.0.0.1:3000/bills`
// —— 3000 是这个模板的默认端口,而 `npm start` 不设 `MANUS_TEST_PERSONAS`。登录页在,口令
// 校验在,票据也在;只有强制那一步被一个环境变量关掉了。

// 演示身份站在哪个租户里。票据/头里写了第三段就用它(QA 用第二个租户看过滤生效),没写就用
// 这批种子行算出来的那个 —— 否则 `record.<字段> == user.tenantId` 这类授权对每一行都为假,
// 页面全空,而每一道静态门都是绿的。真实登录不走这里。
function withDemoTenant(actor: DomainActor): DomainActor {
  if (actor.tenantId) return actor;
  const tenantId = demoPersonaTenants.get(actor.role);
  return tenantId ? { ...actor, tenantId } : actor;
}

// 演示身份**是**哪条记录。
//
// 与上面的租户同一个形状,答的是另一个口径:`record.<字段> == user.subjectId` 由服务端逐行判
// 定,而 `persona-<role>:<role>` 这个头里没有记录 id。少了这一步,一个「客户只看自己的计划」
// 的页面在演示身份下一行都不显示 —— 而每一道静态门仍然是绿的,因为契约、授权和过滤全都对。
//
// 自己带了就不动:从产品自己的账号记录登录进来的身份(`account-sign-in.ts`)说的是这个人真正
// 是哪条记录,一个演示映射不该盖掉它。真实 OAuth 登录同样不经过这里。
function withDemoSubject(actor: DomainActor): DomainActor {
  if (actor.subjectId) {
    // Seed relations use primary labels; newly authored relations use row ids. Refresh
    // the label from the bound row on each request, so a renamed account carries no stale alias.
    const subject = domainRepository.subject(actor);
    return { ...actor, subjectIdentity: subject?.id === actor.subjectId ? subject.label : undefined };
  }
  // Resolve the signed actor from existing subject records even when seeding is
  // disabled. A role alone never selects a record, and ambiguous ownership is
  // not an identity: fail closed instead of picking the earliest candidate.
  const subject = domainRepository.subject(actor);
  if (!subject) return actor;
  const owned = domainRepository.rows(subject.entity).filter(row => row._ownerId === actor.id);
  if (owned.length !== 1 || String(owned[0].id) !== subject.id) return actor;
  return { ...actor, subjectId: subject.id, subjectIdentity: subject.label };
}

/** 演示身份要补齐的两件事,按同一个顺序补给两条 persona 分支。 */
function withDemoIdentity(actor: DomainActor): DomainActor {
  return withDemoSubject(withDemoTenant(actor));
}

// 解析出来的身份,立刻绑在会话上。
//
// local-sqlite 上这是一次赋值。存在的理由在另一个后端:`supabase-postgres` 的适配器在每个
// 事务开头把它翻成 `SET LOCAL app.user_id / app.role / app.tenant_id`,Postgres 的行级策略
// 读的就是那三个 —— 「完整 RLS = 两端都拦」里的库那一端,身份是从这一行进去的。
//
// 包在**这里**而不是每个过程里:`actorFor` 是这个文件里每一条 `domainRepository.*` 之前的
// 那一步,共 40 多个调用点。逐个去绑,就是逐个都可能漏掉一个,而漏掉的那一个在库这一侧
// 会拿到服务态(见 `rls-session.ts` 的 `sessionPreamble`),没有任何东西会开口。
function actorFor(ctx: Parameters<typeof resolveActorForRequest>[0]): DomainActor {
  return bindDomainSession(resolveActorForRequest(ctx)) as DomainActor;
}

function resolveActorForRequest(ctx: {
  req: { headers: Record<string, string | string[] | undefined> };
  user: { openId: string; role: string } | null;
}): DomainActor {
  // 先问一句「行变过没有」再决定这个请求是谁。三张演示身份表(归属 / subject / 租户)由
  // demo-seed 从种子行算出来,而种子行可以在这个进程外面落地 —— `nocode preview` 特意排在
  // `fixtures --apply` 前面,于是启动时看到的是一份 pending 的计划,三张表全空;之后 apply /
  // smoke 把行重播进库,这里却一直把每个 persona 绑在「没有租户」上,`scope: "tenant"` 的读
  // 授权对每一行都为假,整个产品对每个角色都是空的,直到有人重启预览。实测一份 8 角色 62 页
  // 的酒店台就是这样交出去的。刷新是按库的指纹判断的,行没变时是几次聚合查询的代价。
  refreshDemoIdentityIfStale();
  const declaredRoles = domainPlan.policies
    .filter(policy => policy.kind === 'role')
    .map(policy => policy.id);
  const rawSessionHeader = ctx.req.headers['x-manus-test-persona'];
  const value = evalSessionValue(ctx.req, rawSessionHeader);
  {
    // 服务端自己发的票据先查。查到了,角色就是签发那一刻服务端决定的角色,不是这个请求
    // 带来的角色 —— 浏览器里把票据后面那截改成 `admin` 换不来 admin,因为查表只用冒号前
    // 那一段(见 `eval-session.ts`)。
    //
    // **不**看 `MANUS_TEST_PERSONAS`。那个开关防的是客户端自己拼得出来的身份串,而这一行读的
    // 东西客户端拼不出来:随机 32 字节,发出去之前先在服务端登记过。把票据关在开关里面,等于
    // 让唯一一把真钥匙只在开发模式下能插进去 —— `npm start` 的产品于是既进不了门,也不被门挡。
    const ticketed = value ? resolveEvalSession(value, localSessionOptions()) : null;
    if (ticketed) return withDemoIdentity(ticketed);
    // 没票据,而这份构建的门挡的是整个产品 —— 那就是「谁都不是」。
    //
    // 判据是**门自己**的 `doorScope()`,不是 `pinRequired`。后者只说这扇门要不要第二个因子
    // (`evalAccess.pinHash`),而一扇不要 PIN 的门照样是一扇门:声明了 `evalAccess` 的,以及产品
    // 自己创建的账号那条路(`accountSignInAvailable`),两者都由 `doorScope()` 认,一个都不带
    // `pinHash`。把强制挂在 PIN 上,等于只有配了 PIN 的构建才被挡 —— 而一份账单产品的验收正是
    // 这样被判了唯一的 blocker:「全新无会话浏览器可直接进入核心账单页、读取全部数据并执行写
    // 操作,评测登录未形成访问控制边界」,复现路径 `http://127.0.0.1:3000/bills`:那份构建有账号
    // 表、有登录页、也有票据,只是没配 PIN,于是这一支曾经把它放了过去。
    //
    // 只认 `'all'` ——「挡整个产品」的那种门。`'elevated'` 挡的是**提权**而不是浏览,把陌生人也
    // 挡在外面等于关掉一个本来就该对公众开着的目录;它那一档由下面的 `pinRequired`(配了 PIN 的)
    // 和 `personaAllowed()`(逐角色)接手。
    //
    // 外面那层 `withDemoIdentity` 是**恒等**的,不是给匿名者补身份:`__unauthenticated__` 不是
    // 契约声明过的角色,租户映射和 `actorSubject` 都按角色查,两边都查不到,原样返回。这样写是
    // 为了让「这个头解析出来的每一条身份都过那两段补齐」这条不变量在这一支上也照样成立。
    if (doorScope() === 'all') return withDemoIdentity({ id: 'anonymous', role: ANONYMOUS_ROLE });
    // PIN 那一档:剩下的是 `'elevated'` 且配了 PIN 的构建 —— 公开的那一半照旧对陌生人开着,而它
    // 一旦要求第二个因子,「不带票据也能拿到一个身份」就和那个要求自相矛盾了。它没有演示身份可
    // 补:`__unauthenticated__` 不是契约声明过的角色,租户映射和 `actorSubject` 都按角色查,两边
    // 都查不到,所以原样返回。
    //
    // 判据写成 `doorRefusesUnticketed()` 而不是裸的 `pinRequired`:两者在这一行上恒等(理由见
    // 那个函数),而写成前者,「门的强制读的是门自己」在这一行上就是看得见的 —— 这一处出过的
    // 缺陷正是判据的形状,不是它的值。
    if (doorRefusesUnticketed()) return { id: 'anonymous', role: ANONYMOUS_ROLE };
    // 老式 persona 串 —— 客户端自己拼的 `<id>:<role>`,服务端只检查角色声明过。它是身份
    // 选择器和浏览器 QA 用的那扇门,而它**恰恰**是一份交付被判 blocker 的那条路:
    // 「从保安会话把 role 改成 admin 刷新,CSV 导入、车辆登记、编辑、删除全部出现,不需要
    // 任何凭据」。所以它现在有条件:只有这份构建**没有**声明评测账号时才认。声明了账号的
    // 产品,口令是唯一的入口,而口令换回来的是上面那张票。
    //
    // 界面那一半在 `RoleSwitcher` 的 `gated`:门后的控件只显示「你现在是谁」,不再列出别人。
    // 两半分工是有意的 —— 界面收敛是为了不留下一个点了不生效的菜单,而**能不能换成别人**这个
    // 判断只在这里做。绕过界面直接打 tRPC 得到的是同一个答案,这是「门」和「门的图片」的区别。
    //
    // 条件按**角色**判,不按「有没有门」判。前一版是 `!doorDeclared()` —— 一个全有全无的判断,
    // 而它的「全无」那一档正是被判 blocker 的那条路:没有门的产品里,这一行把任何一个声明过
    // 的角色都发给任何一个写得出它名字的请求。
    const persona = process.env.MANUS_TEST_PERSONAS === '1' && value
      ? resolveTestPersona(value, declaredRoles)
      : null;
    // 拒绝就是**落空**,不是报错:请求继续往下走到 `ctx.user`,再走到没有身份的那一档。
    // 于是一个成员断言自己是所有者,拿到的是他不断言时本来就有的那个身份 —— 而不是所有者。
    if (persona && personaAllowed(persona.role)) return withDemoIdentity(persona);
  }
  if (ctx.user) {
    const contractAdministratorRole = resolveContractAdministratorRole(
      domainPlan.policies,
      domainPlan.authorization.defaultRole,
    );
    const role = resolveActorRole(
      ctx.user.role,
      declaredRoles,
      domainPlan.authorization.defaultRole,
      contractAdministratorRole,
    );
    return { id: ctx.user.openId, role };
  }
  // 没有身份提供方时的身份 —— 只给身份，不给权限。
  //
  // `localDemoRole` 是「一个没有身份的请求是谁」（见 domain-plan.mjs 上的长注释）：
  // 「服务端没配 OAuth」是部署配置，不是「来访者是管理员」这个断言，早先把前者读成后者，
  // 于是任何人打开 URL 不登录就拿到全部 CRUD。要更高权限走 persona 门
  // （MANUS_TEST_PERSONAS=1 + RoleSwitcher/EvalSignIn），那是 `npm run dev` 开、
  // `npm start` 不开的开关。
  //
  // 它**不**恒等于 `defaultRole`：一份载荷可以直接把全权角色写成 defaultRole，而
  // `domain-plan.mjs` 现在会在那种情况下把这个值落到更窄的角色上。两件事的区别是
  // 「产品为选定身份的人默认打开成什么样」和「一个谁也不是的请求能看到什么」。
  //
  // 这一行留着的是 id 和租户：没有 IdP 的服务器仍然需要一个稳定的 `_ownerId` 和一个租户，
  // 否则按行归属的读授权对每一行都为假。给的是身份，不是特权。
  //
  // 「这台服务器有没有身份提供方」不能只问 Manus 那一个变量。只配了飞书的部署
  // (`FEISHU_APP_ID`/`FEISHU_APP_SECRET`，见 `_core/feishu.ts`) 会被读成「没有 IdP」，
  // 于是每个没登录的访客都拿到 local demo 身份和 defaultRole 的全部权限 —— 而登录入口
  // 就在页面上。判据是「一个都没配」，不是「Manus 没配」。
  const hasIdentityProvider =
    Boolean(process.env.OAUTH_SERVER_URL) ||
    Boolean(process.env.FEISHU_APP_ID && process.env.FEISHU_APP_SECRET);
  // 门在前面。到这里就是「既没选身份,也没登录」,而这个产品声明过进来要凭账号。
  //
  // 只在门挡整个产品时。`elevated` 的门挡的是提权而不是浏览 —— 把陌生人也挡在外面等于
  // 关掉一个本来就该对公众开着的目录,而那正是 `hasPublicReader` 一路警告的事。
  if (doorScope() === 'all') return { id: 'anonymous', role: ANONYMOUS_ROLE };
  if (!hasIdentityProvider) {
    const localRole = domainPlan.authorization.localDemoRole;
    return resolveLocalDemoActor(localRole, {
      ownerId: demoDefaultOwners.get(localRole) ?? null,
      tenantId: demoPersonaTenants.get(localRole) ?? null,
    });
  }
  // 配了 IdP、但这个请求没登录。
  //
  // 这一行读的是 `defaultRole`,而它上面那一行读 `localDemoRole` —— 同一个问题的两个分支给了
  // 两个答案,差别只是这台服务器有没有配 IdP。「没有身份的请求是谁」不该由部署配置回答,而
  // 那正是上面整段注释在讲的那个错误,只是它当时只修到了另一个分支。
  //
  // 代价是具体的:声明了 `defaultRole: admin` 的控制台(评审见过的那一个就是),在配好 OAuth
  // 的部署上,未登录访客拿到的是管理员 —— 而 preview 和 `npm run dev` 走的是上面那一支,所以
  // 这一条在开发机上永远不会被看见。
  //
  // 两支都给 `localDemoRole`,差别回到它本来就该是的那一件事:上面那支还能给一个稳定的
  // `_ownerId` 和租户(按行归属的授权需要),这里给不出,因为这个请求确实谁也不是。
  return { id: 'anonymous', role: domainPlan.authorization.localDemoRole };
}

// Every session read consults the persistent version, including recovery and PIN unlock.
function localSessionOptions() {
  return {
    idleMs: pinRequired ? evalAccess?.idleMs ?? 120_000 : undefined,
    retainOnIdle: pinRequired,
    touch: !pinRequired,
    // `manus_accounts` 上停用的账号答 null(票立刻作废);自带口令的账号答那张表的版本;其余照旧。
    currentVersion: (principal: EvalCredentialPrincipal) => accountSessionVersion(principal.identifier, credentialStore?.getCredentialVersion(principal.identifier)),
    actorActive: (actor: DomainActor) => accountActorActive(domainPlan, actor, entityName => domainRepository.rows(entityName)),
  };
}

function evalSessionValue(
  req: { headers: Record<string, string | string[] | undefined> },
  rawHeader: string | string[] | undefined,
): string | undefined {
  // Local apps share host cookies across ports. A freshly issued explicit ticket
  // must not be shadowed by a stale cookie or OAuth mirror from another preview.
  // Signature and account validation still happen in actorFor.
  const explicit = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (process.env.NODE_ENV !== 'production' && explicit) return explicit;
  const authorization = req.headers.authorization;
  const bearer = /^Bearer\s+(\S+)$/iu.exec(Array.isArray(authorization) ? authorization[0] : authorization ?? '')?.[1];
  const headerValue = bearer ?? explicit;
  const cookieHeader = req.headers.cookie;
  const cookieText = Array.isArray(cookieHeader) ? cookieHeader.join(';') : String(cookieHeader ?? '');
  const cookie = cookieText.split(';').map(part => part.trim())
    .find(part => part.startsWith('manus_eval_session='))?.slice('manus_eval_session='.length);
  const decodedCookie = () => {
    try {
      return decodeURIComponent(cookie as string);
    } catch {
      return undefined;
    }
  };
  // In production the cookie wins. The comment above used to promise exactly this while the
  // code below returned the header unconditionally -- so a value the caller puts in a request
  // header outranked the HttpOnly cookie the server itself issued, on the one deployment where
  // the cookie is the server's own record and the header is whatever the caller typed.
  //
  // The shared-host reason for preferring an explicit ticket is a local-preview reason (one
  // browser, many ports, one cookie jar) and it is already served by the non-production branch
  // above. `actorFor` still checks signature, expiry and the server-side session for whichever
  // value comes back, so this decides which candidate gets checked, not whether it is trusted --
  // and letting the caller decide that is what made the boundary untestable.
  if (process.env.NODE_ENV === 'production' && cookie !== undefined) return decodedCookie();
  // A newly supplied ticket must not be shadowed by an older cookie for this origin.
  if (headerValue) return headerValue;
  if (cookie === undefined) return headerValue;
  return decodedCookie();
}


const entityInput = z.object({ entity: z.string().min(1) });

// How many of a surface's columns one search term is matched against, and why going over
// it is not an error.
//
// `fields` is the *scope* of a search: the columns the reader can see, so that a match is
// never a row that appeared for no visible reason. It is not a claim about the entity, and
// nothing downstream needs it to be complete -- `repository.list` intersects it with the
// entity's own declared fields and searches all of them when it arrives empty.
//
// It used to be `.max(16)`, which turned a seventeenth column into a **400 on every list
// request the page made**: no rows, no columns, and no create control, with every static
// gate green, because the contract is well-formed and it is the server that refuses. One
// delivered console reported that single mistake as 38 separate `did not bind declared
// field` findings plus a missing mutation surface. The generators cap their own column
// lists at this number (`prd-payload.mjs`'s `LIST_FIELDS_REQUEST_CAP`), but they are not
// the only way a contract gets written, and a client that prepends the record's identity
// to a full column list is one over the cap on its own -- which is exactly what
// `agendaFieldsFor(...)` plus `primary` does on every calendar and every timeline.
//
// So the bound stays and the failure mode does not: over the limit the search covers the
// first `LIST_FIELD_LIMIT` columns and the page still reads. Losing the tail of a search
// scope costs a reader nothing they can see; refusing the read costs them the page. The
// `.max()` left on the array is a payload guard rather than a projection rule -- no
// contract comes near it, and an array that long is not a surface's columns.
const LIST_FIELD_LIMIT = 16;
const listFields = z
  .array(z.string().min(1))
  .max(200)
  .optional()
  .transform(names => names?.slice(0, LIST_FIELD_LIMIT));

// The same rule on the term that the block above states for the scope: over the bound the
// search is truncated, not refused.
//
// `.max(200)` sat here too, and it fails the same way -- a pasted paragraph in the search
// box takes the rows, the columns and the create control off the page, because the server
// answers the whole `list` request with a 400. A term nobody could type is not a reason to
// stop showing somebody their records.
//
// Truncation is honest here only because the box agrees with it: every search input that
// reaches this procedure -- the four in the renderer's own fragments and the one
// `compile-contract-app` generates -- carries `maxLength={200}`, so a term this long never
// came from a person watching the results. It came from restored browser state or from a
// client that predates the cap, and those get a broader match rather than a dead page.
const SEARCH_TERM_LIMIT = 200;
const searchTerm = z
  .string()
  .trim()
  // Payload guard, not a product bound: a megabyte of text in a query string is abuse, and
  // nothing the product draws comes within an order of magnitude of it.
  .max(4000)
  .optional()
  .transform(term => term?.slice(0, SEARCH_TERM_LIMIT));

const listInput = entityInput.extend({
  query: searchTerm,
  fields: listFields,
});
const recordInput = entityInput.extend({ id: z.string().min(1) });

function executeRepositoryOperation<T>(operation: () => T): T {
  try {
    return operation();
  } catch (error) {
    if (error instanceof DomainRepositoryError) {
      // `business-rules.ts` 可以抛任何字符串码(`INVALID_ARGUMENT` 是最常见的手误);tRPC 只认自己那几个,
      // 不认的一律当 INTERNAL_SERVER_ERROR —— 一条写得对的业务拒绝到了浏览器就是 500,smoke 报
      // create-refused、前端把它画成崩溃。规则抛出的东西默认就是「这次写入不成立」:400。
      const known = new Set(['BAD_REQUEST', 'CONFLICT', 'FORBIDDEN', 'INTERNAL_SERVER_ERROR', 'NOT_FOUND', 'UNAUTHORIZED', 'PRECONDITION_FAILED', 'UNPROCESSABLE_CONTENT', 'TOO_MANY_REQUESTS']);
      const code = known.has(String(error.code)) ? error.code : 'BAD_REQUEST';
      throw new TRPCError({ code: code as never, message: error.message });
    }
    throw error;
  }
}

function sensitiveRequest<T>(
  ctx: Parameters<typeof actorFor>[0] & { req: { socket?: { remoteAddress?: string } } },
  operation: SensitiveOperation, reauth: { password: string } | undefined, work: () => T,
): T {
  const raw = evalSessionValue(ctx.req, ctx.req.headers['x-manus-test-persona']);
  const credential = !ctx.user && raw ? resolveEvalCredential(raw, localSessionOptions()) : null;
  return withSensitiveRequest({ ...operation, actor: actorFor(ctx),
    principal: credential ? `${credential.provider}:${credential.identifier}` : null,
    verify: () => {
      if (!raw || !credential || !credentialStore) return false;
      const keys = [signInAttemptKey(`sensitive:${credential.identifier}`, 'account'),
        signInAttemptKey(`sensitive:${credential.identifier}`, ctx.req.socket?.remoteAddress ?? '')];
      if (keys.some(key => !signInRateLimiter.allowed(key))) return false;
      const current = resolveEvalCredential(raw, localSessionOptions());
      let valid = false;
      try {
        valid = Boolean(current && current.provider === credential.provider
          && current.identifier === credential.identifier && current.version === credential.version
          && reauth?.password && credentialStore.verifyPassword(current.identifier, reauth.password));
      } catch { /* Never expose credential storage details. */ }
      keys.forEach(key => valid ? signInRateLimiter.succeeded(key) : signInRateLimiter.failed(key));
      return valid;
    },
  }, work);
}

ensureLocalInitialData();
// 到期提醒的那只手。进程内 60 秒一趟,理由见 `outbox-sweep.ts` —— 只挂在平台调度上的提醒
// 在验收机器上一次都不会响。
startOutboxSweep();
startScheduledJobs();

// 业务过程 —— 未认证的请求到不了这里。
//
// 「`server/manus-domain/router.ts` 将 actor/list/get/create/update/transition/action/remove
// 全部声明为 publicProcedure」—— 一份行政合同产品的验收,逐字读的是这个文件。它的判据写在
// 同一条里:「必须把评测登录变成服务端会话,并将所有业务读写过程改为**受保护过程**;匿名请求
// 应返回 401/403」。
//
// 授权层早就拒绝了未认证的写(四个动词全 false)。缺的是读:`list` 对一个查不到 policy 的角色
// 返回的是**200 加一个空数组** —— 而「200 加空」和「这里什么都没有」在客户端看来一模一样,
// 分不出「我没权限」和「库里没数据」。验收读到的 200 就是这个,而它要的答复是 401。
//
// 不是所有过程都受保护,而且这不是妥协:`actor` 是客户端用来知道「我没登录」的那一问,
// `evalSignIn` 是进门本身,`evalSignOut` 是出门,`contract` 是画那扇门要用的元数据。把它们
// 一起挡住,产品会变成一块连登录页都渲染不出来的白板。业务数据一条都不在这四个里面。
//
// `_core/trpc.ts` 里那个 `protectedProcedure` 答不了这道题:它要求 `ctx.user`,也就是 OAuth
// 登录,而这套东西的门是票据。用它会把每一个演示部署整个挡死。
// An evaluation account bound to a row *by its name* (`subject.id` = the primaryField value,
// the only handle a payload author has before seeding) must survive that row being renamed:
// the first update the smoke pass makes on a product is to the first row of the first list,
// and on a staff table that row is the administrator's own. Once the name changed, the
// identity lookup found nothing and the account was locked out for good. So the row id is
// written down the first time the binding resolves and tried second when the name no longer
// does -- through the same `evaluationAccountActor`, so role, active state and tenant are
// re-checked on the remembered row exactly as on a fresh one.
function rememberedEvaluationActor(account: NonNullable<typeof evalAccess>['accounts'][number]): DomainActor | null {
  const rowsOf = (entityName: string) => domainRepository.rows(entityName);
  let actor = evaluationAccountActor(domainPlan, account, rowsOf);
  if (!actor && account.subject) {
    const remembered = domainDatabase.prepare('SELECT entity, row_id FROM manus_eval_subjects WHERE identifier = ?')
      .get(account.identifier) as { entity: string; row_id: string } | undefined;
    if (remembered && remembered.entity === account.subject.entity) {
      actor = evaluationAccountActor(domainPlan, { ...account, subject: { ...account.subject, id: remembered.row_id } }, rowsOf);
    }
  }
  if (actor?.subjectId && actor.subjectEntity && account.subject) {
    domainDatabase.prepare('INSERT OR REPLACE INTO manus_eval_subjects (identifier, entity, row_id) VALUES (?, ?, ?)')
      .run(account.identifier, actor.subjectEntity, actor.subjectId);
  }
  return actor;
}

// 附件:图片按 data URL 送(单张 ≤ 6 MB 的 base64,最多 4 张);表格只有列名、样本行和总行数。
const assistantAttachmentInput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('image'), id: z.string().min(1).max(64), name: z.string().max(200), mime: z.string().regex(/^image\/[a-z0-9.+-]+$/u), dataUrl: z.string().regex(/^data:image\//u).max(8_000_000) }),
  z.object({ kind: z.literal('table'), id: z.string().min(1).max(64), name: z.string().max(200), header: z.array(z.string().max(200)).min(1).max(200), sampleRows: z.array(z.array(z.string().max(500)).max(200)).max(10), rowCount: z.number().int().min(0).max(100_000) }),
  z.object({ kind: z.literal('document'), id: z.string().min(1).max(64), name: z.string().max(200), text: z.string().max(60_000), truncated: z.boolean().optional() }),
  z.object({ kind: z.literal('file'), id: z.string().min(1).max(64), name: z.string().max(200), mime: z.literal('application/pdf'), dataUrl: z.string().regex(/^data:application\/pdf[;,]/u).max(8_000_000) }),
]);
const assistantMessageInput = z.discriminatedUnion('role', [
  z.object({ role: z.literal('user'), content: z.string().max(8000), attachments: z.array(assistantAttachmentInput).max(4).optional() }),
  z.object({
    role: z.literal('assistant'), content: z.string().max(20000),
    toolCalls: z.array(z.object({ id: z.string().min(1).max(200), name: z.string().min(1).max(64), arguments: z.record(z.string(), z.unknown()) })).max(16).optional(),
  }),
  z.object({ role: z.literal('tool'), toolCallId: z.string().min(1).max(200), name: z.string().min(1).max(64), content: z.string().max(60000) }),
]);

/** 管理员 = 契约里 `access: '*'` 的角色。MCP 服务器是产品级配置,只有他们能改。 */
function assistantAdministrator(actor: DomainActor): boolean {
  return domainPlan.policies.some(policy => policy.kind === 'role' && policy.id === actor.role && policy.definition.access === '*');
}
function requireAssistantAdministrator(ctx: Parameters<typeof actorFor>[0], what = 'MCP servers'): DomainActor {
  const actor = requireAssistant(ctx);
  if (!assistantAdministrator(actor)) throw new TRPCError({ code: 'FORBIDDEN', message: `Only an administrator may configure ${what}` });
  return actor;
}

/** 没有写授权的角色对助手的每一条过程都是 FORBIDDEN —— 和入口画不画同一条判据。 */
function requireAssistant(ctx: Parameters<typeof actorFor>[0]): DomainActor {
  const actor = actorFor(ctx);
  if (!assistantAvailable(actor)) throw new TRPCError({ code: 'FORBIDDEN', message: 'The assistant is available to roles that can change records' });
  return actor;
}

const businessProcedure = publicProcedure.use(({ ctx, next }) => {
  if (actorFor(ctx as Parameters<typeof actorFor>[0]).role === ANONYMOUS_ROLE) {
    throw new TRPCError({
      code: 'UNAUTHORIZED',
      message: 'Sign in before reading or writing business records.',
    });
  }
  return next();
});

// 特性路由(用户管理、开发者接口、平台运维、通知/审计/配额)拿到的工具包:它们不 import 这个文件,
// 这个文件把自己的 procedure 与身份判定递过去,再把它们返回的过程 `...` 进 manusDomain。
function requireSignedIn(ctx: Parameters<typeof actorFor>[0]): DomainActor {
  const actor = actorFor(ctx);
  if (actor.role === ANONYMOUS_ROLE) throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Sign in first.' });
  return actor;
}
function requireAdministrator(ctx: Parameters<typeof actorFor>[0], what = 'this'): DomainActor {
  const actor = requireSignedIn(ctx);
  if (!isAdministrator(actor)) throw new TRPCError({ code: 'FORBIDDEN', message: `Only an administrator may configure ${what}` });
  return actor;
}
const procedureKit: ProcedureKit = { businessProcedure, publicProcedure, actorFor, requireAdministrator, requireSignedIn };

export const manusDomainRouter = router({
  // 用户与安全、开发者接口、通知/配额、审计 —— 四族过程,定义在各自的 `*-router.ts` 里。
  // 展开在最前面:后面的键同名会覆盖它们,而不是反过来悄悄改掉产品既有的过程。
  ...usersProcedures(procedureKit),
  ...developerProcedures(procedureKit),
  ...engagementProcedures(procedureKit),
  ...auditProcedures(procedureKit),
  ...platformProcedures(procedureKit),
  templateText: businessProcedure.input(z.object({ entity: z.string(), field: z.string(), templateId: z.string().min(1), recordId: z.string().optional() }))
    .query(({ ctx, input }) => executeRepositoryOperation(() => {
      const actor = actorFor(ctx);
      const entity = domainPlan.entities.find(item => item.name === input.entity);
      const field = entity?.fields.find(item => item.name === input.field);
      const permissions = domainRepository.permissions(input.entity, actor);
      if (input.recordId) domainRepository.get(input.entity, input.recordId, actor);
      const writable = input.recordId ? permissions.canUpdate && (permissions.updatableFields === true || permissions.updatableFields.includes(input.field)) : permissions.canCreate;
      if (!writable) throw new DomainRepositoryError('FORBIDDEN', 'This field is not writable');
      const spec = field?.templateSource;
      const selection = entity?.fields.find(item => item.name === spec?.selectionField);
      const target = typeof selection?.relation === 'string' ? selection.relation : selection?.relation && typeof selection.relation === 'object' && 'entity' in selection.relation ? selection.relation.entity : null;
      const fileField = domainPlan.entities.find(item => item.name === spec?.entity)?.fields.find(item => item.name === spec?.fileField);
      if (!spec || target !== spec.entity || fileField?.sourceType !== 'file' || !['text', 'longText', 'string'].includes(field!.sourceType)) {
        throw new DomainRepositoryError('BAD_REQUEST', 'Invalid template declaration');
      }
      const template = domainRepository.get(spec.entity, input.templateId, actor);
      try { return { text: templateTextFromUpload(fileField, template[spec.fileField]), templateId: template.id, version: template.version }; }
      catch { throw new DomainRepositoryError('BAD_REQUEST', 'Upload a readable DOCX or UTF-8 TXT template (up to 50,000 text characters).'); }
    })),
  translateField: businessProcedure.input(z.object({entity:z.string(),field:z.string(),text:z.string().trim().min(1).max(300)}))
    .mutation(async({ctx,input})=>{
      const actor=actorFor(ctx);
      const entity=domainPlan.entities.find(item=>item.name===input.entity);
      const field=entity?.fields.find(item=>item.name===input.field);
      const permissions=domainRepository.permissions(input.entity,actor);
      if (!permissions.canCreate && (!permissions.canUpdate || (permissions.updatableFields!==true && !permissions.updatableFields.includes(input.field)))) {
        throw new TRPCError({code:'FORBIDDEN',message:'This field is not writable'});
      }
      if (!field?.translation || !entity?.fields.some(item=>item.name===field.translation!.source)) {
        throw new TRPCError({code:'BAD_REQUEST',message:'This field has no translation declaration'});
      }
      try { return {text:await translateFieldText(input.text,field.translation.language,field.translation.style)}; }
      catch { throw new TRPCError({code:'BAD_REQUEST',message:'Automatic translation is unavailable. Enter the spelling manually.'}); }
    }),
  // ---------- 数据助手 ----------
  //
  // 五条过程,全部 `businessProcedure` 再加一道 `requireAssistant`:没有任何写授权的角色
  // 404 不到这里,连状态都拿不到 —— 入口是不是画,由同一条判据决定(`assistantAvailable`)。
  // 凭证按 `actor.id` 存:key 是一个人的账单,跟着人走,不跟着角色走。
  assistantStatus: businessProcedure.query(({ ctx }) => {
    const actor = actorFor(ctx);
    const available = assistantAvailable(actor);
    if (!available) return { available: false as const };
    return {
      available: true as const,
      presets: ASSISTANT_PRESETS,
      settings: describeAssistantSettings(actor.id),
      profiles: listAssistantProfiles(actor.id),
      activeProfileId: activeAssistantProfileId(actor.id),
      // MCP 服务器只有管理员看得到配置;其他角色只知道有几台可用。
      mcp: assistantAdministrator(actor)
        ? { admin: true as const, servers: listMcpServers(), roles: domainPlan.policies.filter(policy => policy.kind === 'role').map(policy => ({ id: policy.id, label: typeof policy.definition.label === 'string' ? policy.definition.label : policy.id })) }
        : { admin: false as const, servers: listMcpServers().filter(server => server.enabled && (server.allowedRoles.length === 0 || server.allowedRoles.includes(actor.role))).map(server => ({ id: server.id, name: server.name })) },
      capabilities: entityCapabilities(actor).filter(capability => capability.read || capability.create || capability.update || capability.delete),
      // 技能(管理员写的规程):管理员看全文能改;其他角色只知道自己能用哪几条。
      skills: assistantAdministrator(actor)
        ? { admin: true as const, skills: listAssistantSkills() }
        : { admin: false as const, skills: skillsFor(actor.role).map(skill => ({ id: skill.id, name: skill.name, description: skill.description })) },
    };
  }),
  // ---------- 助手技能:只有管理员能改 ----------
  assistantSaveSkill: businessProcedure
    .input(z.object({
      id: z.string().min(1).max(64).optional(),
      name: z.string().trim().min(1).max(SKILL_LIMITS.name),
      description: z.string().trim().max(SKILL_LIMITS.description).optional(),
      body: z.string().trim().min(1).max(SKILL_LIMITS.body),
      enabled: z.boolean().optional(),
      allowedRoles: z.array(z.string().max(64)).max(50).optional(),
    }))
    .mutation(({ ctx, input }) => {
      requireAssistantAdministrator(ctx, 'assistant skills');
      try { return saveAssistantSkill(input); }
      catch (error) { throw new TRPCError({ code: 'BAD_REQUEST', message: error instanceof Error ? error.message : 'Could not save the skill' }); }
    }),
  assistantDeleteSkill: businessProcedure.input(z.object({ id: z.string().min(1).max(64) })).mutation(({ ctx, input }) => {
    requireAssistantAdministrator(ctx, 'assistant skills');
    deleteAssistantSkill(input.id);
    return { deleted: true as const };
  }),
  assistantSaveSettings: businessProcedure
    .input(z.object({
      // 带 id 是改已有的那套;不带是新加一套(新加的直接成为使用中)。
      id: z.string().min(1).max(64).optional(),
      name: z.string().trim().max(80).optional(),
      provider: z.string().min(1).max(64),
      protocol: z.enum(['openai', 'anthropic']),
      baseUrl: z.string().trim().min(1).max(500).url(),
      model: z.string().trim().max(200),
      // 空串 = 沿用已存的 key(改模型不必重抄一遍)。
      apiKey: z.string().max(4000),
    }))
    .mutation(({ ctx, input }) => {
      const actor = requireAssistant(ctx);
      try {
        return saveAssistantProfile(actor.id, input);
      } catch (error) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: error instanceof Error ? error.message : 'Could not save the assistant settings' });
      }
    }),
  assistantClearSettings: businessProcedure.input(z.object({ id: z.string().min(1).max(64) })).mutation(({ ctx, input }) => {
    const actor = requireAssistant(ctx);
    deleteAssistantProfile(actor.id, input.id);
    return { cleared: true as const, activeProfileId: activeAssistantProfileId(actor.id) };
  }),
  assistantSelectProfile: businessProcedure.input(z.object({ id: z.string().min(1).max(64) })).mutation(({ ctx, input }) => {
    const actor = requireAssistant(ctx);
    try {
      return selectAssistantProfile(actor.id, input.id);
    } catch (error) {
      throw new TRPCError({ code: 'NOT_FOUND', message: error instanceof Error ? error.message : 'No such model configuration' });
    }
  }),
  assistantTestSettings: businessProcedure
    .input(z.object({
      id: z.string().min(1).max(64).optional(),
      provider: z.string().min(1).max(64),
      protocol: z.enum(['openai', 'anthropic']),
      baseUrl: z.string().trim().min(1).max(500).url(),
      model: z.string().trim().max(200),
      apiKey: z.string().max(4000),
    }))
    .mutation(async ({ ctx, input }) => {
      const actor = requireAssistant(ctx);
      // 表单里 key 留空时,用已存的那份去测 —— 测的是「现在这套配置能不能用」。
      const apiKey = input.apiKey.trim() || (input.id ? readAssistantSettings(actor.id, input.id)?.apiKey : '') || '';
      if (!apiKey) return { ok: false as const, error: 'An API key is required' };
      return testProviderConnection({ ...input, apiKey });
    }),
  assistantChat: businessProcedure
    .input(z.object({ messages: z.array(assistantMessageInput).min(1).max(200) }))
    .mutation(async ({ ctx, input }) => {
      const actor = requireAssistant(ctx);
      const settings = readAssistantSettings(actor.id);
      if (!settings) throw new TRPCError({ code: 'PRECONDITION_FAILED', message: 'ASSISTANT_NOT_CONFIGURED' });
      try {
        return await assistantChat({
          actor, settings, messages: input.messages,
          locale: typeof domainPlan.locale === 'string' ? domainPlan.locale : undefined,
        });
      } catch (error) {
        if (error instanceof TRPCError) throw error;
        throw new TRPCError({ code: 'BAD_REQUEST', message: error instanceof Error ? error.message : 'The assistant could not answer' });
      }
    }),
  assistantExecute: businessProcedure
    .input(z.object({
      tool: z.enum([...SERVER_WRITE_TOOLS, 'mcp_call']),
      entity: z.string().min(1),
      id: z.string().min(1).optional(),
      data: z.record(z.string(), z.unknown()).optional(),
      to: z.string().min(1).optional(),
      actionId: z.string().min(1).optional(),
      mcpServer: z.string().min(1).max(64).optional(),
      mcpTool: z.string().min(1).max(200).optional(),
      mcpArgs: z.record(z.string(), z.unknown()).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const actor = requireAssistant(ctx);
      if (input.tool === 'mcp_call') {
        try { return await executeMcpProposal(input, actor); }
        catch (error) {
          if (error instanceof DomainRepositoryError) throw new TRPCError({ code: error.code as 'FORBIDDEN', message: error.message });
          throw new TRPCError({ code: 'BAD_REQUEST', message: error instanceof Error ? error.message : 'MCP call failed' });
        }
      }
      return executeRepositoryOperation(() => executeProposal({ ...input, tool: input.tool }, actor));
    }),
  // ---------- MCP 服务器配置:只有管理员 ----------
  assistantSaveMcpServer: businessProcedure
    .input(z.object({
      id: z.string().min(1).max(64).optional(),
      // http = 任意 Streamable HTTP 地址;composio = 一把 API key,地址按人建会话得来。
      kind: z.enum(['http', 'composio']).optional(),
      name: z.string().trim().min(1).max(80),
      // http 必填;composio 是 REST 基地址,空 = 官方地址。
      url: z.string().trim().max(500).optional(),
      // 不送 = 沿用已存的请求头;送了就整个替换。
      headers: z.record(z.string().max(100), z.string().max(4000)).optional(),
      // composio:不送/空 = 沿用已存的 key。
      apiKey: z.string().max(4000).optional(),
      toolkits: z.array(z.string().max(64)).max(100).optional(),
      scope: z.enum(['account', 'product']).optional(),
      enabled: z.boolean().optional(),
      allowedRoles: z.array(z.string().max(64)).max(50).optional(),
    }))
    .mutation(({ ctx, input }) => {
      requireAssistantAdministrator(ctx);
      if ((input.kind ?? 'http') === 'http' && input.url && !z.string().url().safeParse(input.url).success) throw new TRPCError({ code: 'BAD_REQUEST', message: 'An MCP server needs an http(s) URL' });
      try { return saveMcpServer(input); }
      catch (error) { throw new TRPCError({ code: 'BAD_REQUEST', message: error instanceof Error ? error.message : 'Could not save the MCP server' }); }
    }),
  assistantDeleteMcpServer: businessProcedure.input(z.object({ id: z.string().min(1).max(64) })).mutation(({ ctx, input }) => {
    requireAssistantAdministrator(ctx);
    deleteMcpServer(input.id);
    return { deleted: true as const };
  }),
  assistantTestMcpServer: businessProcedure
    .input(z.object({
      id: z.string().min(1).max(64).optional(),
      kind: z.enum(['http', 'composio']).optional(),
      url: z.string().trim().max(500).optional(),
      headers: z.record(z.string().max(100), z.string().max(4000)).optional(),
      apiKey: z.string().max(4000).optional(),
      toolkits: z.array(z.string().max(64)).max(100).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const actor = requireAssistantAdministrator(ctx);
      const saved = input.id ? mcpServerById(input.id) : null;
      const kind = input.kind ?? saved?.kind ?? 'http';
      const headers = kind === 'composio'
        ? (input.apiKey?.trim() ? { 'x-api-key': input.apiKey.trim() } : saved?.headers ?? {})
        : input.headers ?? saved?.headers ?? {};
      const url = (input.url?.trim() || saved?.url || '').trim();
      if (kind === 'http' && !z.string().url().safeParse(url).success) return { ok: false as const, error: 'An MCP server needs an http(s) URL' };
      const probe = await probeMcpServer({ kind, url, headers, toolkits: input.toolkits ?? saved?.options.toolkits ?? [] }, actor.id);
      return probe.ok
        ? { ok: true as const, tools: probe.tools.map(tool => ({ name: tool.name, description: tool.description ?? '', readOnly: tool.annotations?.readOnlyHint === true })) }
        : probe;
    }),
  actor: publicProcedure.query(({ ctx }) => {
    const actor = actorFor(ctx);
    const raw = evalSessionValue(ctx.req, ctx.req.headers['x-manus-test-persona']);
    const localRecovery = evalSessionRecovery(raw, localSessionOptions());
    // Match the authentication channel actorFor actually accepted. A stale local
    // cookie must not turn an authenticated OAuth visitor into a local sign-in.
    const authentication = localRecovery?.state === 'active' || (pinRequired && localRecovery)
      ? localRecovery : ctx.user ? {mode:'oauth' as const, state:'active' as const}
      : localRecovery ?? {mode:null, state:'unknown' as const};
    return {
      authentication,
      documents: documents.filter(spec => documentRoleAllows(spec, actor.role)
        && domainRepository.permissions(spec.entity, actor).canRead)
        // `familyOption` 而不是让客户端从 `kind` 猜:那个「包含家庭成员」的勾选框从前挂在
        // `kind === 'receipt'` 上,于是**每一张**收据式版式都印它 —— 一份招标机会的 PDF 报告
        // 上写着「包含家庭成员」,勾上什么也不会变,因为这份版式一个 `optional: includeFamily`
        // 的分组都没有。这个投影是白名单,客户端读不到 `groups`,所以判断只能在这一侧做完。
        .map(spec => ({
          id: spec.id, entity: spec.entity, label: spec.label, kind: spec.kind,
          familyOption: (spec.groups ?? []).some(group => group?.optional === 'includeFamily'),
        })),
      security: {
        pinRequired,
        pinIdleMs: pinRequired ? evalAccess?.idleMs ?? 120_000 : null,
        pinLocked: Boolean(pinRequired && raw && lockedEvalSession(raw, localSessionOptions())),
        canManageCredentials: Boolean(pinRequired && credentialStore && evalAccess?.credentialAdminRoles?.includes(actor.role)),
        canChangeOwnPassword: Boolean(credentialStore && raw && resolveEvalCredential(raw, localSessionOptions())),
      },
      role: actor.role,
      // 这个请求是不是经过了门。
      //
      // 客户端拿它决定把人放进产品还是送回门口,而**不是**靠 `role` 是否为空去猜 —— 一个
      // 前端自己推断出来的登录状态,和一个服务端说出来的,在被绕过时的表现完全不同。
      // 没有门的产品恒为 true:那里的「未登录」是产品的正常状态,不是被挡在外面。
      signedIn: actor.role !== ANONYMOUS_ROLE,
      // The record this actor *is*, when the contract says its role is one of an entity
      // it may not browse. `{ entity, id, label }` and nothing else: enough for a form to
      // show 下单会员 as a name instead of a dead select, and never a second person's row.
      // `null` for every role that picks its relations normally.
      subject: domainRepository.subject(actor),
      visibleViewIds: visibleViewIdsForActor(domainPlan.policies, actor),
      permissions: Object.fromEntries(
        domainPlan.entities.map(entity => [
          entity.name,
          domainRepository.permissions(entity.name, actor),
        ]),
      ),
      // 这扇门要不要口令,以及它认哪些登录标识。口令本身**不出现在这里**,也不出现在任何
      // 送到浏览器的东西里 —— 校验在下面的 `evalSignIn` 里做完。
      //
      // 标识是要送的:PRD 的评测表把它们印出来给审阅者照着输,而一个只说「输错了」的登录框
      // 在演示环境里除了浪费时间什么也不是。
      //
      // `required` 和 `gatedRoles` 是两句话,不是一句。`required` 说「不登录什么都看不到」,
      // 客户端拿它决定要不要把每条路由重定向到 `/sign-in`;`gatedRoles` 说「这几个身份要口令」,
      // `RoleSwitcher` 拿它决定下拉里列谁。一个公众目录两者分别是 false 和 ['admin'] ——
      // 少了后者,那个下拉就还是免口令的提权入口,而这正是被判下来的那条。
      evalSignIn: doorDeclared()
        ? {
          required: doorScope() === 'all',
          // 只印静态表那几个 —— 它们本来就印在交付说明上,补全是省事而不是泄露。产品自己
          // 创建的账号的标识**不列**:那是库里的真实邮箱,一个登录页不该把它们发出来。
          identifiers: evalAccess ? evalAccess.accounts.map(account => account.identifier) : [],
          // 全挡时,门后面是每一个角色 —— 包括产品自己创建的账号那条路解析出来的那些,
          // 它们没有写在 `evalAccess` 里,而它们同样不该被一个 persona 串换到。
          gatedRoles: gatedRolesOf(domainPlan),
          pinRequired,
        }
        : { required: false, identifiers: [], gatedRoles: [] },
      // 声明了评测账号时这份名单**照旧发**,而拒绝发生在 `actorFor`。
      //
      // 两件事分开:名单是「这个产品有哪些角色」,`RoleSwitcher` 拿它显示「你现在是谁」并把
      // 选项收敛成当前角色(见那个文件的 `gated`);而「能不能换成别人」是服务端的判断,上面
      // 那半已经把免口令的那条路关掉了。把名单清空会让身份显示一起消失,浏览器 QA 也会把
      // 控件的缺席报成 `role-switcher-not-usable` —— 那是用一个新缺陷换掉一个旧缺陷。
      testPersonas:
        process.env.MANUS_TEST_PERSONAS === '1'
          ? domainPlan.policies
              .filter(policy => policy.kind === 'role')
              .map(policy => ({
                id: policy.id,
                label:
                  typeof policy.definition.label === 'string'
                    ? policy.definition.label
                    : policy.id,
              }))
          : [],
    };
  }),
  // 评测入口:PRD 那张「登录标识 + 密码」的表,在服务端对一次。
  //
  // 这**不是**认证,页面上也仍然这么写。它换掉的是「谁都能从下拉里挑管理员」——一份交付的
  // 车辆控制台被同时判了两条:「指定评测账号无法按要求登录」和「未登录用户可能直接获得管理员
  // 能力」。第二条的修法在 `derive`(默认角色不该是全权角色),第一条在这里。
  //
  // 口令一步都不出服务端:它在 `domain-plan.json` 里,`projectContract` 的白名单上没有这个
  // 键,所以 `client/src/contract.ts` 里没有它。答复只有角色。
  //
  // 通过之后客户端做的事和身份选择器一模一样(`switchTo(role)`),所以 persona 仍然只在
  // `MANUS_TEST_PERSONAS=1` 时被服务端认,`npm start` 那扇门照旧不开。这一条的诚实说法是:
  // 演示入口现在要一句口令,不是产品有了认证。
  evalSignIn: publicProcedure
    .input(z.object({ identifier: z.string().trim().min(1).max(200), passcode: z.string().min(1).max(200), pin: z.string().regex(/^\d{4,12}$/).optional() }))
    .mutation(({ ctx, input }) => {
      if (!doorDeclared()) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'This build declares no evaluation accounts.' });
      }
      const remoteAddress = (ctx.req as { socket?: { remoteAddress?: string } }).socket?.remoteAddress ?? '';
      const attemptKey = signInAttemptKey(input.identifier, remoteAddress);
      if (!signInRateLimiter.allowed(attemptKey)) {
        throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: 'Too many sign-in attempts. Try again later.' });
      }
      // 产品自己的账号表先问一句(`users.ts`):停用的账号无论来源都在这里被拒;自带口令的账号
      // (接受过邀请、或被重置过口令)在这里发票。两者都不是就往下走静态表和记录账号那两条路。
      const own = signInWithAccount(input.identifier, input.passcode);
      if (own.kind === 'rejected') {
        signInRateLimiter.failed(attemptKey);
        throw new TRPCError({ code: 'UNAUTHORIZED', message: 'That identifier and passcode do not match an evaluation account.' });
      }
      if (own.kind === 'account') {
        if (pinRequired) {
          signInRateLimiter.failed(attemptKey);
          throw new TRPCError({ code: 'UNAUTHORIZED', message: 'This account has no configured PIN.' });
        }
        signInRateLimiter.succeeded(attemptKey);
        const challenge = totpChallengeFor(own.account.identifier, own.account.role, own.mint);
        if (challenge) return { role: own.account.role, session: '', totpChallenge: challenge };
        const session = own.mint();
        if (process.env.NODE_ENV === 'production') {
          ctx.res.setHeader('Set-Cookie', `manus_eval_session=${encodeURIComponent(session)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=43200`);
        }
        return { role: own.account.role, session: process.env.NODE_ENV === 'production' ? '' : session };
      }
      const account = evalAccess?.accounts.find(
        entry => entry.identifier.trim().toLocaleLowerCase('en') === input.identifier.toLocaleLowerCase('en'),
      );
      // 一条消息,不分「标识不存在」和「口令不对」:分开说等于把标识表白送出去,而那张表
      // 本来就印在 PRD 上——所以这里不是在防谁,只是不想让这扇门读起来像在防谁。
      // 回的是一张服务端签发的票据,不是一个角色名。这一行就是这道口令有没有分量的全部
      // 区别:角色名谁都写得出来,票据只有这里发得出来。在它之前,验完口令拿到的东西和
      // 不验口令自己拼的东西**一模一样**,于是这扇门验的是礼貌不是权限。
      if (account && credentialStore) {
        if (!(pinRequired ? credentialStore.verify(account.identifier, input.passcode, input.pin ?? '')
          : credentialStore.verifyPassword(account.identifier, input.passcode))) {
          signInRateLimiter.failed(attemptKey);
          throw new TRPCError({ code: 'UNAUTHORIZED', message: 'That identifier and passcode do not match an evaluation account.' });
        }
        const actor = rememberedEvaluationActor(account);
        if (!actor) {
          signInRateLimiter.failed(attemptKey);
          throw new TRPCError({ code: 'UNAUTHORIZED', message: 'That account is not available.' });
        }
        const mint = () => mintEvalSession(pinRequired
          ? { ...actor, id: `eval:${account.identifier.toLocaleLowerCase('en')}` } : actor,
        { credential: { provider: 'eval', identifier: account.identifier,
          version: credentialStore.getCredentialVersion(account.identifier)! } });
        // 启用了 TOTP 的账号:口令对了先不发票,回一枚挑战,`securityTotpVerify` 验完码再发。
        const challenge = totpChallengeFor(account.identifier, account.role, mint);
        if (challenge) {
          signInRateLimiter.succeeded(attemptKey);
          return { role: account.role, session: '', totpChallenge: challenge };
        }
        const session = mint();
        if (process.env.NODE_ENV === 'production') {
          ctx.res.setHeader('Set-Cookie', `manus_eval_session=${encodeURIComponent(session)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=43200`);
        }
        signInRateLimiter.succeeded(attemptKey);
        return {
          role: account.role,
          session: process.env.NODE_ENV === 'production' ? '' : session,
        };
      }
      // 产品自己创建的账号 —— 教练建的客户、报名进来的学员。契约里 `subject` 那条声明说了
      // 「这个角色就是那个实体的一条记录」,这里读的就是它。
      //
      // 在静态表**之后**:那张表是交付说明印出来的,评审照着输的就是它,它不该被库里一条恰好
      // 同名的记录改写。
      const holder = resolveAccountSignIn(
        domainPlan,
        input.identifier,
        input.passcode,
        entityName => domainRepository.rows(entityName),
        migration => { domainRepository.migrateAccountPasscode(migration); },
      );
      if (holder) {
        if (pinRequired) {
          signInRateLimiter.failed(attemptKey);
          throw new TRPCError({ code: 'UNAUTHORIZED', message: 'This account has no configured PIN.' });
        }
        const session = mintEvalSession(holder);
        if (process.env.NODE_ENV === 'production') {
          ctx.res.setHeader('Set-Cookie', `manus_eval_session=${encodeURIComponent(session)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=43200`);
        }
        signInRateLimiter.succeeded(attemptKey);
        return { role: holder.role, session: process.env.NODE_ENV === 'production' ? '' : session };
      }
      signInRateLimiter.failed(attemptKey);
      throw new TRPCError({ code: 'UNAUTHORIZED', message: 'That identifier and passcode do not match an evaluation account.' });
    }),
  evalTouch: publicProcedure.mutation(({ ctx }) => {
    const raw = evalSessionValue(ctx.req, ctx.req.headers['x-manus-test-persona']);
    const actor = actorFor(ctx);
    if (!raw || actor.role === ANONYMOUS_ROLE
      || !resolveEvalSession(raw, { ...localSessionOptions(), touch: true })) {
      throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Session requires unlock' });
    }
    return { ok: true };
  }),
  evalUnlock: publicProcedure.input(z.object({ pin: z.string().regex(/^\d{4,12}$/) }))
    .mutation(({ ctx, input }) => {
      const raw = evalSessionValue(ctx.req, ctx.req.headers['x-manus-test-persona']);
      const actor = raw && pinRequired && credentialStore ? lockedEvalSession(raw, localSessionOptions()) : null;
      // Only the already-validated locked ticket may bypass idle for reading its
      // server-owned principal. Do not touch it or manufacture one from actor.id.
      const credential = actor && raw ? resolveEvalCredential(raw, { ...localSessionOptions(), idleMs: null, touch: false }) : null;
      const identifier = credential?.identifier ?? '';
      const attemptKey = signInAttemptKey(`unlock:${identifier}`, ctx.req.socket?.remoteAddress ?? '');
      if (!signInRateLimiter.allowed(attemptKey)) throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: 'Try again later' });
      if (!actor || !raw || !identifier || !credentialStore?.verifyPin(identifier, input.pin)
        || !accountActorActive(domainPlan, actor, entityName => domainRepository.rows(entityName))) {
        signInRateLimiter.failed(attemptKey);
        throw new TRPCError({ code: 'UNAUTHORIZED', message: 'PIN does not match or the session expired' });
      }
      revokeEvalSession(raw);
      const session = mintEvalSession(actor, { credential: credential! });
      if (process.env.NODE_ENV === 'production') {
        ctx.res.setHeader('Set-Cookie', `manus_eval_session=${encodeURIComponent(session)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=43200`);
      }
      signInRateLimiter.succeeded(attemptKey);
      return { role: actor.role, session: process.env.NODE_ENV === 'production' ? '' : session };
    }),
  changeCredentials: businessProcedure.input(z.object({
    identifier: z.string().trim().min(1).max(200),
    password: z.string().min(8).max(200).optional(), pin: z.string().regex(/^\d{4,12}$/).optional(),
  })).mutation(({ ctx, input }) => {
    const actor = actorFor(ctx);
    if (!pinRequired || !credentialStore || !evalAccess?.credentialAdminRoles?.includes(actor.role)) {
      throw new TRPCError({ code: 'FORBIDDEN', message: 'Credential management is forbidden' });
    }
    try {
      credentialStore.change(actor, evalAccess.credentialAdminRoles, input.identifier, input);
    } catch (error) {
      throw new TRPCError({ code: 'BAD_REQUEST', message: error instanceof Error ? error.message : 'Credential change failed' });
    }
    revokeEvalSessionsForCredential('eval', input.identifier);
    return { ok: true };
  }),
  changeOwnPassword: businessProcedure.input(z.object({
    currentPassword: z.string().min(1).max(200),
    newPassword: z.string().min(8).max(200),
  })).mutation(({ ctx, input }) => {
    const raw = evalSessionValue(ctx.req, ctx.req.headers['x-manus-test-persona']);
    const credential = raw ? resolveEvalCredential(raw, localSessionOptions()) : null;
    if (!credentialStore || !credential) {
      throw new TRPCError({ code: 'FORBIDDEN', message: 'Password changes are unavailable for this sign-in method' });
    }
    const accountKey = signInAttemptKey(`password-change:${credential.identifier}`, 'account');
    const sourceKey = signInAttemptKey(`password-change:${credential.identifier}`, ctx.req.socket?.remoteAddress ?? '');
    const keys = [accountKey, sourceKey];
    if (keys.some(key => !signInRateLimiter.allowed(key))) {
      throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: 'Try again later' });
    }
    try {
      credentialStore.changeOwnPassword(actorFor(ctx), credential.identifier, input.currentPassword, input.newPassword);
    } catch {
      keys.forEach(key => signInRateLimiter.failed(key));
      throw new TRPCError({ code: 'BAD_REQUEST', message: 'Password change failed. Check the current password and choose a different new password.' });
    }
    keys.forEach(key => signInRateLimiter.succeeded(key));
    revokeEvalSessionsForCredential(credential.provider, credential.identifier);
    ctx.res.setHeader('Set-Cookie', 'manus_eval_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
    return { ok: true };
  }),
  // 出去的那扇门。进来的那扇门有了之后,它才有东西可关 —— 在票据存在之前,「退出」能做的
  // 只有清掉浏览器里的一个字符串,而那不是退出,那是把钥匙放回口袋。
  //
  // 一份交付的产品被验收记成「补齐可见、可验证的退出登录流程」:当时产品里唯一像出口的控件
  // 是角色切换器,而它换的是身份不是会话——按下去仍然是登录着的,只是换了个人。
  //
  // 票据从当前请求的 Cookie/兼容请求头上读,不从参数上读:让调用方指定要作废哪一张,等于给了任何人一个把别人踢下线
  // 的接口。这里只能作废你自己正拿着的那一张。
  //
  // 没有票据也返回成功。一个没登录的人按退出,得到的应该是「你已经退出了」,不是一个错误。
  evalSignOut: publicProcedure.mutation(({ ctx }) => {
    const value = evalSessionValue(ctx.req, ctx.req.headers['x-manus-test-persona']);
    if (value) revokeEvalSession(value);
    ctx.res.setHeader('Set-Cookie', 'manus_eval_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
    return { ok: true };
  }),
  contract: publicProcedure.query(() => ({
    digest: domainPlan.contractDigest,
    entities: domainPlan.entities,
    // Not `domainPlan.stateMachines` verbatim: an approval-gated edge carries the gate's role
    // half as `allowedRoles`, so the client refuses it in the one case the row stamps cannot
    // cover — a record in hand without `_transitions`. See `approvalNarrowedRoles`.
    stateMachines: domainPlan.stateMachines.map(machine => ({
      ...machine,
      transitions: machine.transitions.map(transition => {
        const admitted = approvalNarrowedRoles(domainPlan, machine.entity, transition.to);
        if (!admitted) return transition;
        const declared = transition.allowedRoles;
        return {
          ...transition,
          allowedRoles: Array.isArray(declared)
            ? declared.filter(role => admitted.includes(role))
            : [...admitted],
        };
      }),
    })),
  })),
  list: businessProcedure.input(listInput).query(({ ctx, input }) =>
    executeRepositoryOperation(() =>
      domainRepository.list(input.entity, actorFor(ctx), input.query, input.fields),
    ),
  ),
  query: businessProcedure
    .input(z.object({
      queryId: z.string().min(1),
      query: searchTerm,
      // The same scope, truncated the same way: a declared query is still a page somebody
      // has to find a record on, and it reaches the same `list` underneath.
      fields: listFields,
    }))
    .query(({ ctx, input }) =>
      executeRepositoryOperation(
        () => domainRepository.runQuery(input.queryId, actorFor(ctx), input.query, input.fields),
      ),
    ),
  get: businessProcedure.input(recordInput).query(({ ctx, input }) =>
    executeRepositoryOperation(() => domainRepository.get(input.entity, input.id, actorFor(ctx))),
  ),
  recordVisit: businessProcedure
    .input(recordInput.extend({ idempotencyKey: z.string().uuid() }))
    .mutation(({ ctx, input }) => executeRepositoryOperation(() =>
      domainRepository.recordVisit(input.entity, input.id, input.idempotencyKey, actorFor(ctx)),
    )),
  // 这条记录的流程历史。授权与 `get` 同一条判据 —— 读不到的记录,历史也读不到。
  history: businessProcedure.input(recordInput).query(({ ctx, input }) =>
    executeRepositoryOperation(() => domainRepository.history(input.entity, input.id, actorFor(ctx))),
  ),
  create: businessProcedure
    .input(entityInput.extend({ data: z.record(z.string(), z.unknown()) }))
    .mutation(({ ctx, input }) =>
      executeRepositoryOperation(() =>
        domainRepository.create(input.entity, input.data, actorFor(ctx)),
      ),
    ),
  writeBatch: businessProcedure.input(z.object({operations:z.array(z.object({entity:z.string().min(1),data:z.record(z.string(),z.unknown()),id:z.string().min(1).optional(),expectedVersion:z.number().int().positive().optional()})).min(1).max(256)})).mutation(({ctx,input}) => executeRepositoryOperation(() => domainRepository.writeBatch(input.operations, actorFor(ctx)))),
  createImageBatch: businessProcedure
    .input(entityInput.extend({ data: z.record(z.string(), z.unknown()) }))
    .mutation(({ ctx, input }) => executeRepositoryOperation(() =>
      domainRepository.createImageBatch(input.entity, input.data, actorFor(ctx)),
    )),
  update: businessProcedure
    .input(
      recordInput.extend({
        data: z.record(z.string(), z.unknown()),
        expectedVersion: z.number().int().positive(),
      }),
    )
    .mutation(({ ctx, input }) =>
      executeRepositoryOperation(() =>
        domainRepository.update(
          input.entity,
          input.id,
          input.data,
          input.expectedVersion,
          actorFor(ctx),
        ),
      ),
    ),
  transition: businessProcedure
    .input(
      recordInput.extend({
        to: z.string().min(1),
        expectedVersion: z.number().int().positive(),
        data: z.record(z.string(), z.unknown()).optional(),
        reauth: z.object({ password: z.string().max(200) }).strict().optional(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .mutation(({ ctx, input }) =>
      executeRepositoryOperation(() =>
        sensitiveRequest(ctx, { entity: input.entity, id: input.id, expectedVersion: input.expectedVersion,
          operation: `transition:${input.to}` }, input.reauth, () => domainRepository.transition(
          input.entity,
          input.id,
          input.to,
          input.expectedVersion,
          actorFor(ctx),
          input.data,
          input.idempotencyKey,
        )),
      ),
    ),
  action: businessProcedure
    .input(
      recordInput.extend({
        actionId: z.string().min(1),
        reauth: z.object({ password: z.string().max(200) }).strict().optional(),
        expectedVersion: z.number().int().positive(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .mutation(({ ctx, input }) =>
      executeRepositoryOperation(() =>
        sensitiveRequest(ctx, { entity: input.entity, id: input.id, expectedVersion: input.expectedVersion,
          operation: `action:${input.actionId}` }, input.reauth, () => domainRepository.runAction(
          input.entity,
          input.id,
          input.actionId,
          input.expectedVersion,
          actorFor(ctx),
          input.idempotencyKey,
        )),
      ),
    ),
  activity: businessProcedure
    .input(z.object({
      entities: z.array(z.string().min(1)).min(1).max(32).optional(),
      cursor: z.string().min(1).optional(),
      limit: z.number().int().min(1).max(100).optional(),
    }))
    .query(({ ctx, input }) =>
      executeRepositoryOperation(() => domainRepository.activity(input, actorFor(ctx))),
    ),
  remove: businessProcedure
    .input(recordInput.extend({ expectedVersion: z.number().int().positive() }))
    .mutation(({ ctx, input }) =>
      executeRepositoryOperation(() =>
        domainRepository.remove(
          input.entity,
          input.id,
          input.expectedVersion,
          actorFor(ctx),
        ),
      ),
    ),

  trash: businessProcedure.query(({ ctx }) => executeRepositoryOperation(() => domainRepository.trash(actorFor(ctx)))),
  report: businessProcedure.input(z.object({reportId:z.string().min(1),year:z.number().int().min(1900).max(2200),month:z.number().int().min(1).max(12).optional()}))
    .query(({ctx,input})=>executeRepositoryOperation(()=>{
      const actor=actorFor(ctx);
      const spec=((domainPlan.reports??[]) as PeriodReportSpec[]).find(item=>item.id===input.reportId);
      if (!spec) throw new DomainRepositoryError('NOT_FOUND','Report not found');
      if (!spec.roles.includes(actor.role)) throw new DomainRepositoryError('FORBIDDEN','This report is restricted');
      return buildPeriodReport(domainPlan,spec,input.year,input.month,{
        get:(entity,id)=>domainRepository.get(entity,id,actor),
        list:entity=>{
          if (!domainRepository.permissions(entity,actor).canRead) throw new DomainRepositoryError('FORBIDDEN','Report data is restricted');
          return domainRepository.list(entity,actor);
        },
      });
    })),
  document: businessProcedure.input(recordInput.extend({ layoutId: z.string().min(1), includeFamily: z.boolean().optional() }))
    .query(({ ctx, input }) => executeRepositoryOperation(() => {
      const actor = actorFor(ctx);
      const spec = documents.find(item => item.id === input.layoutId && item.entity === input.entity);
      if (!spec) throw new DomainRepositoryError('NOT_FOUND', 'Document layout not found');
      // The same gate `report` above applies, on the same key, for the same reason. Both
      // halves matter and the list one is not enough on its own: the chooser is drawn from
      // the actor query, and a layout id is a string a client can send without ever having
      // been offered it.
      if (!documentRoleAllows(spec, actor.role)) {
        throw new DomainRepositoryError('FORBIDDEN', 'This document is restricted');
      }
      return buildRecordDocument(domainPlan, spec, input.id, {
        get: (entity, id) => domainRepository.get(entity, id, actor),
        list: entity => {
          if (!domainRepository.permissions(entity, actor).canRead) throw new DomainRepositoryError('FORBIDDEN', 'Document data is restricted');
          return domainRepository.list(entity, actor);
        },
      }, input);
    })),
  restore: businessProcedure.input(recordInput).mutation(({ ctx, input }) =>
    executeRepositoryOperation(() => domainRepository.restore(input.entity, input.id, actorFor(ctx)))),
  purge: businessProcedure.input(recordInput).mutation(({ ctx, input }) =>
    executeRepositoryOperation(() => domainRepository.purge(input.entity, input.id, actorFor(ctx)))),

  // 发件箱:产品对外发过什么,发成了没有,失败的怎么再来一次。
  //
  // 一条集成如果只有「发出去」没有「看得见」,它交付时的样子和没做过一模一样 —— 评审按不出
  // 任何东西,也就没法判它到底连没连上。这三条过程是那个可看、可按的面。
  //
  // 受保护的,和别的业务读写一样:发件箱里写着标题和正文,那是记录内容。
  outbox: businessProcedure
    .input(z.object({ limit: z.number().int().positive().max(500).optional() }).optional())
    .query(({ ctx, input }) => {
      const actor = actorFor(ctx);
      return listOutbox(input?.limit ?? 100, message => visibleOutbox(message, actor));
    }),
  outboxRetry: businessProcedure
    .input(z.object({ id: z.string().min(1) }))
    .mutation(({ ctx, input }) => executeRepositoryOperation(() => {
      const actor = actorFor(ctx);
      const message = getOutbox(input.id);
      if (!message || !outboxRetryAllowed(message, actor, outboxAdministrator(actor), (entity, id) => canReadOutboxRecord(entity, id, actor))) {
        throw new TRPCError({ code: 'FORBIDDEN', message: 'Outbox operation is not permitted' });
      }
      return retryOutbox(input.id);
    })),
  outboxSweep: businessProcedure.mutation(({ ctx }) => {
    if (!outboxAdministrator(actorFor(ctx))) throw new TRPCError({ code: 'FORBIDDEN', message: 'Outbox operation is not permitted' });
    return sweepOutbox();
  }),
  integrationTest: businessProcedure.input(z.object({ integration: z.string().min(1), settingsRecord: z.string().min(1) })).mutation(async ({ input, ctx }) => {
    const integration = ((domainPlan as { integrations?: IntegrationDeclaration[] }).integrations ?? []).find(item => item.id === input.integration);
    if (!integration || typeof integration.config?.settingsEntity !== 'string') throw new TRPCError({ code: 'NOT_FOUND', message: 'No configurable integration' });
    const record = executeRepositoryOperation(() => domainRepository.get(String(integration.config!.settingsEntity), input.settingsRecord, actorFor(ctx)));
    if (!record || record._canUpdate !== true) throw new TRPCError({ code: 'FORBIDDEN', message: 'Configuration update permission required' });
    const id = enqueueOutbox([integration], { integration: integration.id, title: 'SMTP test / 邮件配置测试', body: 'SMTP connection test / 此邮件用于验证配置。', payload: { type: 'test' } });
    await sweepOutbox();
    const receipt = listOutbox().find(row => row.id === id);
    if (!receipt || receipt.status !== 'sent' || receipt.adapter === 'mock') throw new TRPCError({ code: 'BAD_REQUEST', message: receipt?.lastError ?? 'Email was not delivered' });
    return { sent: true, id };
  }),
});

function outboxAdministrator(actor: DomainActor): boolean {
  return domainPlan.policies.some(policy => policy.kind === 'role' && policy.id === actor.role
    && (policy.definition.access === '*' || policy.definition.manageIntegrations === true));
}
function canReadOutboxRecord(entity: string, id: string, actor: DomainActor): boolean {
  try { domainRepository.get(entity, id, actor); return true; } catch { return false; }
}
function visibleOutbox(message: OutboxRow, actor: DomainActor): boolean {
  return outboxVisibleTo(message, actor, outboxAdministrator(actor), (entity, id) => canReadOutboxRecord(entity, id, actor));
}
