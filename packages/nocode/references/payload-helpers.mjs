// derive 载荷的可复制开头 —— 把每跑重打一遍的样板收在这里。
//
// 用法：`cp` 到 <root>/forge/ 旁边，在自己的生成脚本里 `import` 它，写完
// `writeDomain(domain, out)`，再 `nocode derive <root> --stdin < domain.json`。
// 它不是运行时的一部分，生成的 app 不读它。
//
// 存在的理由是量出来的：2026-09-06 一份 49 实体的载荷手写了 736 行、1m40s，其中前 ~40 行
// 与领域无关；同一跑还付了三次 derive 被拒，三条全在 `payload derive` 的帮助里写着。所以
// 这个文件带的不只是构造函数，还有那三道**在写盘前就报**的检查 —— 一次 derive 往返是
// 20~40s 加一个模型回合，而这里报出来是 0s。
//
// 每加一条检查请写清它挡的是哪一次真实退出码，别加没见过的。
//
// 生成脚本的最后一句就是 `writeDomain(domain, 'domain.json')`。它自己打印摘要行
// （实体 / 视图 / 角色 / 导航条数），**不要在后面再补一行 console.log** ——
// 2026-09-08 一份 546 行的脚本在 writeDomain 之后手写了
// `console.log('written:', entities.length, views.length, roles.length)`，`roles` 从没提到
// 顶层，ReferenceError 把 `node build.mjs && nocode payload-lint …` 整条链断在写盘之后：
// 文件已经落盘，lint 却一次没跑。

import { writeFileSync } from 'node:fs';

const RESERVED = new Set(['id', 'version', 'createdAt', 'updatedAt', 'ownerId', 'tenantId']);
const CATEGORIES = new Set(['positive', 'negative', 'warning', 'pending', 'info', 'neutral']);

const field = (type) => (name, label, extra = {}) => ({ name, label, type, ...extra });

export const text = field('text');
export const longText = field('longText');
export const number = field('number');
export const currency = field('currency');
export const percent = field('percent');
export const date = field('date');
export const datetime = field('datetime');
export const boolean = field('boolean');
export const email = field('email');
export const url = field('url');
export const phone = field('phone');
export const file = field('file');
export const image = field('image');
export const video = field('video');

export const required = (f) => ({ ...f, required: true });

export const relation = (name, label, relationEntity, extra = {}) =>
  ({ name, label, type: 'relation', relationEntity, ...extra });

/**
 * `options` 的每个取值都要 `category` —— 这是 `derive` 唯一因缺失而**拒绝**的键
 * （NOCODE_DECLARATION_STRUCTURAL_GAP）。缺了不是变灰，是按声明顺序上色：「已取消」排第三
 * 就渲成第三种颜色，静态门全绿而没有读者能发现。
 */
export const status = (name, label, values, transitions = []) => {
  const options = values.map(([value, category]) => {
    if (!CATEGORIES.has(category)) {
      throw new Error(`status ${name}.${value} 的 category「${category}」不在闭集里：` +
        [...CATEGORIES].join(' | '));
    }
    return { value, category };
  });
  return { name, label, type: 'status', options, transitions };
};

export const entity = (name, label, fields, extra = {}) => {
  if (!/^[A-Z][A-Za-z0-9]*$/.test(name)) throw new Error(`实体名必须是 PascalCase ascii：${name}`);
  for (const f of fields) {
    if (RESERVED.has(f.name)) {
      throw new Error(`${name}.${f.name} 撞上系统列（${[...RESERVED].join(', ')}）——` +
        '存得进去、读出来被系统值盖掉。改名保留 label。');
    }
  }
  const primaryField = extra.primaryField ?? fields[0].name;
  const primary = fields.find(f => f.name === primaryField);
  if (primary?.options) {
    throw new Error(`${name}.${primaryField} 是 primaryField 却带 options —— ` +
      '闭集会循环取值，两条记录同名，播种器硬拒。');
  }
  return { name, label, primaryField, fields, ...extra };
};

/** `IoTDevice` → `io-t-device`，`HISSync` → `his-sync`；朴素写法给的是 `io-tdevice`。 */
export const kebab = (name) => name
  .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
  .replace(/([a-z\d])([A-Z])/g, '$1-$2')
  .toLowerCase();

export const listView = (e, { columns, group, actions = ['create', 'update', 'delete'] } = {}) => ({
  id: kebab(e.name),
  title: e.label,
  type: 'EntityList',
  entity: e.name,
  actions,
  columns: columns ?? e.fields.slice(0, 8).map(f => f.name),
  ...(e.fields.some(f => f.type === 'status') ? { colorField: 'status' } : {}),
  ...(group ? { __group: group } : {}),
});

export const grants = (names, verbs = ['*']) =>
  Object.fromEntries(names.map(n => [n, verbs]));

/**
 * 一条命令 = 一个 action + 一个 workflow + 目标状态上的一条 transition + 至少一个 View 画它。
 * 四处缺一处都不报错，缺 transition 时命令只会答 `400 Invalid action state transition`。
 */
export const command = ({ id, label, entity: entityName, field: stateField, to }) => ({
  action: { id, label, entity: entityName, type: 'run_workflow', workflowId: `${id}-workflow` },
  workflow: {
    id: `${id}-workflow`,
    label,
    enabled: true,
    trigger: { type: 'record_command', entity: entityName, actionId: id, label },
    steps: [{ id: `${id}-set-state`, type: 'set_state', field: stateField, to }],
  },
});

/** 写盘前把 derive 会拒的形状先报出来。返回问题清单，空数组即通过。 */
export function auditDomain(domain) {
  const problems = [];
  const byName = new Map(domain.entities.map(e => [e.name, e]));
  const viewActions = new Set(
    (domain.views ?? []).flatMap(v => (v.actions ?? []).map(a => a)));

  for (const e of domain.entities) {
    for (const f of e.fields) {
      if (f.type === 'relation' && !byName.has(f.relationEntity)) {
        problems.push(`${e.name}.${f.name} 指向未声明的实体 ${f.relationEntity}`);
      }
    }
  }
  for (const a of domain.actions ?? []) {
    if (!viewActions.has(a.id)) {
      problems.push(`action ${a.id} 没有任何 View 画它 —— 会抬高 needsAi 而不是降低`);
    }
    const wf = (domain.workflows ?? []).find(w => w.id === a.workflowId);
    if (!wf) { problems.push(`action ${a.id} 的 workflow ${a.workflowId} 不存在`); continue; }
    for (const step of wf.steps ?? []) {
      if (step.type !== 'set_state') continue;
      const e = byName.get(a.entity);
      const sf = e?.fields.find(f => f.name === step.field);
      const reachable = (sf?.transitions ?? []).some(t => t.to === step.to);
      if (!reachable) {
        problems.push(`${a.id} 要把 ${a.entity}.${step.field} 推到「${step.to}」，` +
          '而这个字段没有一条 transition 到得了 —— 命令只会答 400');
      }
    }
  }
  const landings = Object.values(domain.roleLandingViews ?? {});
  const viewIds = new Set((domain.views ?? []).map(v => v.id));
  for (const id of landings) {
    if (!viewIds.has(id)) problems.push(`roleLandingViews 指向不存在的视图 ${id}`);
  }
  if (domain.roles?.length && domain.defaultRole) {
    const dflt = domain.roles.find(r => r.id === domain.defaultRole);
    if (dflt && Object.values(dflt.permissions ?? {}).some(v => v.includes('*'))) {
      problems.push(`defaultRole ${domain.defaultRole} 持有全部动词 —— 匿名访客即管理员`);
    }
  }
  return problems;
}

export function writeDomain(domain, outPath) {
  const problems = auditDomain(domain);
  if (problems.length) {
    throw new Error('载荷在写盘前就未通过：\n  - ' + problems.join('\n  - '));
  }
  const views = (domain.views ?? []).map(({ __group, ...v }) => v);
  const navigation = (domain.views ?? []).map(v => ({
    view: v.id, ...(v.__group ? { group: v.__group } : {}) }));
  const out = { ...domain, views, navigation: domain.navigation ?? navigation };
  writeFileSync(outPath, `${JSON.stringify(out, null, 2)}\n`);
  // 摘要从写出的对象读，不从调用方作用域读：脚本里没有的变量在这里也不会被引用。
  console.log(summarizeDomain(out, outPath));
  return out;
}

/** `writeDomain` 打印的那一行；单独导出是为了让测试钉住它的形状。 */
export function summarizeDomain(out, outPath) {
  const n = (xs) => (Array.isArray(xs) ? xs.length : 0);
  return `${outPath} written: ${n(out.entities)} entities, ${n(out.views)} views, ` +
    `${n(out.roles)} roles, ${n(out.navigation)} navigation`;
}
