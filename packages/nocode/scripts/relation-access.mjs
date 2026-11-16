// 契约这一侧的同一个问题：一个角色被授了 `create`，而它必须填的那一格选不了。
//
// 判据本体和它的标定在 `lib/relation-readability.mjs`；`derive-precheck` 用同一份代码问过
// payload 一次。这道门存在是因为 payload 不是唯一的入口：pack 路径一次 derive 都不跑，
// `extend` 又能在 scaffold 之后改授权和加实体，而契约是运行时真正读的那一份。
//
// **两份文件，各答一半，缺一份就少一半**：
//
//   `client/src/contract.ts` —— 授权，而且是**解析后**的。`openShell` 的 `grantsFor` 把
//     `access: '*'` 和 `inherits` 都展开成逐实体的布尔值，并把行级表达式记成 `true`
//     （「an expression means sometimes, and the server is the only place that can evaluate
//     it」）。所以在契约上 `false` 或缺席就是真的读不到——payload 侧要小心区分的那 733 格
//     误报，在这里已经被编译器化解掉了。
//   `industry/final-app-definition.json` —— `subject`。这个键**不在契约里**：投影只留
//     `id` / `label` / `entityPermissions`。而 `subject` 正是「这一列由服务端从登录身份写、
//     表单连控件都不画」的那个排除，读不到它就会把每个正常的本人绑定报成缺陷。所以这份文件
//     读不到时这道门只报不拦——一道判据缺了它的豁免条件还硬拦，拦掉的会是对的产品。
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { extractContract } from './render-app.mjs';
import {
  blockingRows, rolesFromContract, unreadableRelationTargets,
} from './lib/relation-readability.mjs';

const line = row => `${row.role} ${row.verb === 'create' ? '建' : '改'} ${row.entityLabel} 时`
  + `${row.required ? '必须填' : '可以填'}「${row.fieldLabel}」，`
  + `而它要选的 ${row.targetLabel} 这个角色读不到`
  + `（${row.grant === 'absent' ? '授权表里没有这一条' : `授权 ${row.grant}`}）`;

export async function relationAccessGate(appRoot) {
  let contract;
  try {
    contract = extractContract(await readFile(path.join(appRoot, 'client/src/contract.ts'), 'utf8'));
  } catch (error) {
    return {
      gate: 'relation-access',
      status: 'fail',
      detail: '读不出 client/src/contract.ts，无法核对必填关系字段的目标实体读得到读不到',
      problems: [String(error?.message ?? error).slice(0, 300)],
    };
  }
  // `subject` 与 `rules` 只在这份文件里。拿到就当豁免用，拿不到就把这道门降成只报不拦。
  let exemptions = null;
  try {
    const definition = JSON.parse(
      await readFile(path.join(appRoot, 'industry/final-app-definition.json'), 'utf8'));
    exemptions = definition?.app ?? definition;
  } catch {
    // 见文件头：豁免条件缺席时不拦。
  }
  const view = rolesFromContract(contract);
  if (exemptions) {
    const authored = exemptions?.roles?.roles ?? exemptions?.roles ?? {};
    const byId = Array.isArray(authored)
      ? new Map(authored.filter(role => role?.id).map(role => [role.id, role]))
      : new Map(Object.entries(authored).filter(([id]) => id !== 'defaultRole'));
    // 授权仍然读契约那一份（已解析），只有 `subject` 的绑定判定换成作者写的那一份。
    view.roles = view.roles.map(role => {
      const declared = byId.get(role.id);
      if (!declared || typeof declared !== 'object') return role;
      return {
        ...role,
        boundTo: rolesFromContract({ roles: [{ ...declared, id: role.id }] }).roles[0].boundTo,
      };
    });
    view.assigned = rolesFromContract(exemptions).assigned;
  }
  const rows = unreadableRelationTargets(view);
  const blocked = blockingRows(rows);
  const detail = rows.length === 0
    ? '每个能新建记录的角色，都读得到它必填关系字段要选的实体'
    : `${rows.length} 个关系字段的目标实体，对一个能写这条记录的角色不可读，`
      + `其中 ${blocked.length} 个是必填`;
  if (blocked.length > 0 && exemptions) {
    return {
      gate: 'relation-access',
      status: 'fail',
      detail,
      problems: [
        `${blocked.length} 条业务这些角色走不通：表单里那一格是个空的禁用框。`
        + '`useRelationOptions` 在发请求之前先问 `permissions[target].canRead`，读不到就不问'
        + '服务端；`missingRequiredChoices` 又故意不拦（按不动的控件不该把整张表单锁死），'
        + '于是提交发生、服务端以缺必填字段拒掉。',
        ...blocked.slice(0, 12).map(line),
        ...(blocked.length > 12 ? [`……另有 ${blocked.length - 12} 条`] : []),
        '三条修法：给这个角色补目标实体的读授权（行级表达式 `record.<field> == user.tenantId` '
        + '一样能选，只有 `false` 和缺席算读不到）；或者把这一列交给系统填——指向登录身份'
        + '自己那张表时写 `subject: { entity: "<目标实体>" }`，否则写一条 `assignment` 规则；'
        + '或者这个角色本来就不该新建这条记录，把 `create` 收掉。'
        + '`nocode extend <root> --stdin` 改授权，`redomain` 改实体。',
        ...(rows.length > blocked.length
          ? [`另有 ${rows.length - blocked.length} 个不阻断的（可选字段，或只有 update 授权）：`
            + `${rows.filter(row => !blocked.includes(row)).slice(0, 6).map(line).join('；')}`]
          : []),
      ],
    };
  }
  return {
    gate: 'relation-access',
    status: 'pass',
    detail: blocked.length > 0
      ? `${detail}——读不到 industry/final-app-definition.json，`
        + '`subject` 绑定这个豁免条件无从判断，所以只报不拦'
      : detail,
    ...(rows.length > 0 ? { problems: rows.slice(0, 8).map(line) } : {}),
  };
}
