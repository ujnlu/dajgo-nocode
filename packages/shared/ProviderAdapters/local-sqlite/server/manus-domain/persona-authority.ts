// 客户端断言得出来的身份,能不能换到这个角色。
//
// 演示身份是一个**客户端写得出来的字符串** —— `switchTo` 往 sessionStorage 写 `<id>:<role>`,
// 请求把它原样带成 `x-manus-test-persona`。所以「谁能拿到哪个角色」这个判断只能在服务端做,
// 而它做在哪一层决定了它能不能被绕过:界面上不画那一项是「门的图片」,这个文件是门。
//
// 从前这个判断只有一格 —— `evalAccess` 在不在。在,persona 串一律不认;不在,每一个声明过的
// 角色都发给任何一个写得出它名字的请求。而「在不在」由 `domain-plan.mjs` 的 `hasPublicReader`
// 决定,它问的是「这个产品有没有公众读者」。两个问题被一个布尔量回答,于是同一条缺陷被判了三次,
// 最后一次是 blocker:
//
//   defect_key=auth.member-self-escalation; severity=blocker; multiplier=0.5
//   成员账号可在演示身份菜单无口令切换为家庭所有者,服务端随即返回所有者导航与权限,
//   刷新后仍保持升权状态。
//
// 那个产品的默认角色「家庭成员」只有 `read` 和 `create` —— 按任何一版 `hasPublicReader` 它都是
// 公众读者,而且它**确实是**:成员记一笔账和访客提交一张预约表是同一个形状。前两次的修法都是
// 把那个谓词收紧一格,而收到第三格会把真正的公众站点关进门后面。
//
// 所以这里答的是另一道题:**这个角色是不是比地板更有权限**。地板对陌生人开着(一个公众目录
// 必须如此),地板之上的每一级要口令。两道题分开之后,两边都能对。
import { accountSignInAvailable } from './account-sign-in';
import type { DomainPlan } from './types';

type EvalAccess = {
  readonly passcode: string;
  readonly accounts: ReadonlyArray<{ identifier: string; role: string }>;
  /** `all` = 不登录什么都看不到;`elevated` = 公开浏览照旧,只有提权要口令。 */
  readonly scope?: 'all' | 'elevated';
};

function evalAccessOf(plan: DomainPlan): EvalAccess | null {
  return (plan as { evalAccess?: EvalAccess }).evalAccess ?? null;
}

/** 这份构建里所有声明过的角色 id。 */
export function declaredRolesOf(plan: DomainPlan): string[] {
  return plan.policies.filter(policy => policy.kind === 'role').map(policy => policy.id);
}

/**
 * 这扇门挡的是整个产品,还是只挡地板之上那几个角色,还是根本没有门。
 *
 * 产品自己创建的账号那条路(`account-sign-in.ts`)一律算 `all`:一个能登录的账号表意味着
 * 产品自己说了「进来要凭身份」,而它没有「公开的那一半」这个概念。
 */
export function doorScopeOf(plan: DomainPlan): 'all' | 'elevated' | null {
  const access = evalAccessOf(plan);
  if (access) return access.scope === 'elevated' ? 'elevated' : 'all';
  return accountSignInAvailable(plan) ? 'all' : null;
}

/**
 * 门后面的那几个角色 —— 客户端自己拼的 persona 串换不到它们中的任何一个。
 *
 * 全挡时是**每一个**声明过的角色,而不只是 `evalAccess.accounts` 里列出来的那些:一份手写
 * 的载荷可以只给五个角色里的两个印账号,而剩下三个同样不该被一个字符串换到。
 */
export function gatedRolesOf(plan: DomainPlan): string[] {
  const scope = doorScopeOf(plan);
  if (scope === null) return [];
  if (scope === 'all') return declaredRolesOf(plan).slice().sort();
  // 地板角色永远不在门后面,哪怕协议表给它印了一个评测账号:那只是给评审一条可重放的进门路,
  // 陌生人不带票据本来就站在这一层。把它列进门后,`RoleSwitcher` 会为它要口令,而 `smoke`
  // 会把一个匿名打开公开表单的读者记成「拿到了被门挡的角色」。
  const floor = plan.authorization?.defaultRole ?? null;
  return [...new Set((evalAccessOf(plan)?.accounts ?? []).map(account => account.role)
    .filter(role => role !== floor))].sort();
}

/**
 * 客户端断言的这个角色,允不允许不带票据就拿到。
 *
 * 拒绝的语义是**落空**而不是报错:调用方让请求继续往下走,于是一个成员断言自己是所有者,
 * 拿到的是他不断言时本来就有的那个身份。
 */
export function personaAllowedBy(plan: DomainPlan, role: string): boolean {
  return !gatedRolesOf(plan).includes(role);
}
