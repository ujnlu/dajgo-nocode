// engagement 那三个面的客户端形状:外壳侧栏的通知铃铛、审计日志、套餐与用量。
//
// 服务端那一半在 `new-sKills/tests/adapter-engagement.test.mjs` 里**执行**过。这里钉的是
// 静态判据能守住而运行时守不住的四件事:
//   1. 铃铛是外壳里的控件 —— 它必须接住外壳给的 `className`,否则侧栏给的宽度全丢。
//   2. 「没有」的三种说法只有一种是对的:不画。不是灰的,不是空弹层。
//   3. 审计导出走的是那条流式 Express 路由,而且**带着当前筛选** —— 导出全量是这一族最
//      安静的错:按钮点得动、文件下得来、内容不是屏幕上那些行。
//   4. 无上限的那一条不画进度槽 —— 一条永远填不满的槽读起来像「快满了」。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sharedFile } from './paths.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// 开标签要按花括号深度扫到真正的 `>`。非贪婪的 `<button[\s\S]*?>` 会在属性表达式里的
// `count > 0` 上提前收口 —— `inert-controls.mjs` 早就为这一条改过一次,这里不再重犯:
// 截断之后读到的是半个标签,而焦点环通常写在后半截。
function openingTags(code, tag) {
  const tags = [];
  for (const open of code.matchAll(new RegExp(`<${tag}(?=[\\s/>])`, 'gu'))) {
    let index = open.index + open[0].length; let depth = 0; let quote = null; let end = -1;
    while (index < code.length) {
      const character = code[index];
      if (quote) { if (character === '\\') index += 1; else if (character === quote) quote = null; }
      else if (character === '"' || character === "'") quote = character;
      else if (character === '{') depth += 1;
      else if (character === '}') depth = Math.max(0, depth - 1);
      else if (character === '>' && depth === 0) { end = index; break; }
      index += 1;
    }
    if (end !== -1) tags.push(code.slice(open.index, end + 1));
  }
  return tags;
}

const read = file => readFile(path.join(ROOT, 'template-fragment/structures', file), 'utf8');
const bell = await read('notifications-bell.tsx');
const audit = await read('audit-admin.tsx');
const quota = await read('quota-admin.tsx');
const adapter = await sharedFile('ProviderAdapters', 'local-sqlite', 'server', 'manus-domain');
const engagementRouter = await readFile(path.join(adapter, 'engagement-router.ts'), 'utf8');
const auditRouter = await readFile(path.join(adapter, 'audit-router.ts'), 'utf8');
const auditModule = await readFile(path.join(adapter, 'audit.ts'), 'utf8');

const ALL = [['notifications-bell.tsx', bell], ['audit-admin.tsx', audit], ['quota-admin.tsx', quota]];

test('三个组件的签名固定,管理节非管理员不画,铃铛未登录不画', () => {
  // 签名钉的是「接住外壳给的类名、并且答得出不画」,不是当时那一对括号里恰好只有一个 prop:
  // `render-app.mjs` 一直在传 `triggerClassName`(与助手、我的数据、系统设置同名同义),而这个
  // 组件从来没接过它 —— 生成出来的每个产品都在 `App.tsx` 上停在 TS2322。逐字的旧签名把那个
  // 缺口钉在了原地,所以这里改成按名字要这两个 prop。
  // `iconOnly` 是第三个 prop,理由和上面那两个同一条:轨道底部那一层收成一排图标按钮之后,
  // 铃铛在那里只画铃铛。签名照旧按**名字**要 prop,不按当时那一对括号里恰好有几个。
  assert.match(bell, /export function NotificationsBell\(\s*\{ className, triggerClassName, iconOnly, panelClassName \}: \{ className\?: string; triggerClassName\?: string; iconOnly\?: boolean; panelClassName\?: string \},?\s*\): JSX\.Element \| null \{/u);
  // 第四个 prop 同理:铃铛坐在轨道最后一行时面板必须往上开,而往哪边开只有调用方知道。
  assert.match(bell, /'start-0 top-full', panelClassName\)/u, '接住了却不往面板上放,和没接一样');
  // 藏掉文字不等于删掉名字:`aria-label` 在开标签上,`sr-only` 在阅读流里,两条都要在。
  assert.match(bell, /iconOnly \? 'sr-only' : 'min-w-0 flex-1 truncate text-start'/u);
  assert.match(bell, /className=\{cn\(QUIET_ACTION, [^)]*triggerClassName\)\}/u,
    '接住了却不往按钮上放,和没接一样');
  assert.match(audit, /export function AuditAdminSection\(\): JSX\.Element \| null \{/u);
  assert.match(quota, /export function QuotaAdminSection\(\): JSX\.Element \| null \{/u);
  for (const [name, source] of ALL) {
    assert.match(source, /type JSX \} from 'react'/u, `${name}: React 19 没有全局 JSX 命名空间`);
  }
  for (const [name, source] of [['audit-admin.tsx', audit], ['quota-admin.tsx', quota]]) {
    assert.match(source, /const administrator = status\.data\?\.administrator === true;/u, name);
    assert.match(source, /if \(!administrator\) return null;/u, name);
  }
  // 铃铛的三条:没登录、还不知道是谁、这个产品没有这条过程 —— 都是不画。
  assert.match(bell, /if \(!signedIn \|\| loading \|\| unread\.isError\) return null;/u);
  assert.match(bell, /retry: false,/u, '过程不可用时不要重试到超时,一次拒绝就够判断了');
});

test('铃铛接住外壳给的 className,并且不是右下角的固定浮层', () => {
  assert.match(bell, /className=\{cn\('relative', className\)\}/u,
    '外壳侧栏给的是宽度与外边距,合并不了就等于没给');
  assert.doesNotMatch(bell, /fixed bottom-/u, '右下角那个锚点已经被启动器和改密按钮占了');
  // 弹层宽度跟着视口收,窄屏不横滚。
  assert.match(bell, /w-\[min\(22rem,calc\(100vw-2rem\)\)\]/u);
});

test('未读数每 30 秒问一次;列表只在打开时拉;点条目标已读并跳链接', () => {
  assert.match(bell, /notificationsUnread\.useQuery\(undefined, \{[\s\S]{0,240}refetchInterval: 30_000,/u);
  assert.match(bell, /notificationsList\.useQuery\(\{ limit: 20 \}, \{ enabled: open, retry: false \}\)/u,
    '关着的铃铛不该替读者付一次查询');
  assert.match(bell, /if \(!item\.readAt\) markRead\.mutate\(\{ ids: \[item\.id\] \}\);/u);
  assert.match(bell, /if \(item\.link\) navigate\(item\.link\);/u);
  assert.match(bell, /import \{ useLocation \} from 'wouter';/u);
  assert.match(bell, /data-business-utility="notifications-mark-all"/u);
  assert.match(bell, /data-notifications-unread=\{count\}/u);
  // 写完两个读都要重来:角标和列表是同一份事实的两个投影。
  assert.match(bell, /utils\.manusDomain\.notificationsUnread\.invalidate\(\), utils\.manusDomain\.notificationsList\.invalidate\(\),/u);
  for (const mutation of ['notificationsMarkRead', 'notificationsMarkAllRead']) {
    assert.match(bell, new RegExp(`${mutation}\\.useMutation\\(\\{ onSuccess: \\(\\) => \\{ void refresh\\(\\); \\} \\}\\)`, 'u'), mutation);
  }
});

test('审计筛选栏的选项来自 facets,不是硬编码的清单', () => {
  assert.match(audit, /trpc\.manusDomain\.auditFacets\.useQuery/u);
  for (const facet of ['entities', 'actions', 'actors']) {
    assert.match(audit, new RegExp(`options\\.${facet}\\.map`, 'u'), `${facet} 的下拉要用服务端给的取值`);
  }
  assert.match(auditRouter, /auditFacets: kit\.businessProcedure\.query/u);
  assert.match(auditModule, /export function auditFacets\(\): \{ entities: string\[\]; actions: string\[\]; actors: string\[\] \}/u);
  // 三种来源都能选,和服务端的枚举一字不差。
  assert.match(auditRouter, /source: z\.enum\(\['records', 'security', 'all'\]\)/u);
  for (const value of ['all', 'records', 'security']) {
    assert.match(audit, new RegExp(`<option value="${value}">`, 'u'), `少了来源 ${value}`);
  }
});

test('导出走那条流式路由,而且和屏幕上看到的是同一份筛选', () => {
  assert.match(audit, /href=\{exportHref\(applied\)\}/u, '导出的是**已应用**的条件,不是输入框里还没提交的草稿');
  assert.match(audit, /'\/api\/audit\/export\.csv'/u);
  // 一份条件,两个出口:过程入参与导出查询串读的是同一个函数。
  assert.match(audit, /for \(const \[key, value\] of Object\.entries\(queryFrom\(filter\)\)\)/u);
  assert.match(audit, /\{ \.\.\.queryFrom\(applied\), limit: 50, \.\.\.\(cursor \? \{ cursor \} : \{\}\) \}/u);
  // 路由这一端认得住这些键。
  assert.match(auditModule, /app\.get\('\/api\/audit\/export\.csv'/u);
  for (const key of ['entity', 'action', 'actorId']) {
    assert.match(auditModule, new RegExp(`${key}: text\\('${key}'\\)`, 'u'), `路由不认 ${key}`);
  }
  assert.match(auditModule, /from: number\('from'\), to: number\('to'\)/u);
  // 鉴权是登录时种下的那张 cookie —— 普通导航会带上它。
  assert.match(auditModule, /manus_eval_session=/u);
});

test('审计按游标翻页,换条件时回到第一页', () => {
  assert.match(audit, /const run = \(next: Filter\) => \{ setApplied\(next\); setCursor\(null\); setTrail\(\[\]\); \};/u,
    '换了条件还留在旧游标上,读到的是另一份结果的中间');
  assert.match(audit, /data-business-utility="audit-older"/u);
  assert.match(audit, /data-business-utility="audit-newer"/u);
  assert.match(auditModule, /nextCursor: merged\.length > normalized\.limit && last \? `\$\{last\.at\}:\$\{last\.id\}` : null/u);
});

test('三条用量:无上限不画槽,超限画成破坏色并说出原因', () => {
  assert.match(quota, /<UsageBar label=\{COPY\.seats\} usage=\{usage\.users\}/u);
  assert.match(quota, /<UsageBar label=\{COPY\.records\} usage=\{usage\.records\}/u);
  assert.match(quota, /<UsageBar label=\{COPY\.storage\} usage=\{usage\.storage\} format=\{bytes\}/u);
  assert.match(quota, /\{limited \? \(/u, '无上限的那一条不画进度槽');
  assert.match(quota, /role="progressbar"/u);
  assert.match(quota, /aria-valuenow=\{percent\}/u);
  assert.match(quota, /style=\{\{ width: `\$\{Math\.max\(2, percent\)\}%` \}\}/u);
  assert.match(quota, /over \? 'bg-destructive' : 'bg-primary'/u);
  assert.match(quota, /\{over && <p className="text-sm text-destructive">\{COPY\.overLimit\} — \{usage\.message\}<\/p>\}/u);
  // 服务端的三条口径就是这三个键。
  assert.match(engagementRouter, /quotaStatus: kit\.businessProcedure\.query/u);
  for (const kind of ['users', 'records', 'storage']) {
    assert.match(quota, new RegExp(`usage\\.${kind}`, 'u'), `少了 ${kind} 这一条`);
  }
});

test('mock 适配器停在待确认时,确认与取消两个出口都在', () => {
  assert.match(quota, /data-quota-pending=\{pending\.confirmationId\}/u);
  assert.match(quota, /confirm\.mutate\(\{ confirmationId: pending\.confirmationId \}/u);
  assert.match(quota, /abandon\.mutate\(undefined/u);
  assert.match(quota, /data-business-utility="confirm-plan-change"/u);
  assert.match(quota, /data-business-utility="cancel-plan-change"/u);
  // 停在确认上是 mock 适配器的形状,不是错误。
  assert.match(engagementRouter, /quotaConfirmChange: kit\.businessProcedure/u);
  assert.match(engagementRouter, /quotaCancelChange: kit\.businessProcedure\.mutation/u);
  assert.match(quota, /onSuccess: result => \{ if \(result\.status === 'applied'\) setNote\(COPY\.applied\); \}/u,
    'manual 适配器立刻生效,那时候不该还停在待确认的说法上');
  assert.match(quota, /utils\.manusDomain\.quotaStatus\.invalidate\(\)/u);
});

test('客户端叫的每一个过程名,服务端逐条都在', () => {
  const exposed = new Set([
    ...[...engagementRouter.matchAll(/\n    ([A-Za-z]+): kit\.businessProcedure/gu)].map(match => match[1]),
    ...[...auditRouter.matchAll(/\n    ([A-Za-z]+): kit\.businessProcedure/gu)].map(match => match[1]),
    // 铃铛与两个管理节都靠 identity 的这条过程回答「你是不是管理员」。
    'usersStatus',
  ]);
  assert.ok(exposed.size >= 12, `服务端只读出 ${exposed.size} 条过程`);
  for (const [name, source] of ALL) {
    for (const match of source.matchAll(/trpc\.manusDomain\.([A-Za-z]+)\.use(?:Query|Mutation)/gu)) {
      assert.ok(exposed.has(match[1]), `${name} 叫了服务端没有的 ${match[1]}`);
    }
  }
});

test('控件的地板:每个 button 带焦点环,没有一个是灰的,文案十五门齐全', () => {
  for (const [name, source] of ALL) {
    assert.doesNotMatch(source, /disabled=\{/u, `${name}: disabled 控件会让 Playwright 等到超时`);
    assert.doesNotMatch(source, /className="[^"]*\brounded\b(?!-)/u, `${name}: 裸 rounded 不在词表里`);
    const code = source.replace(/^\s*\/\/.*$/gmu, '');
    const buttons = openingTags(code, 'button');
    assert.ok(buttons.length >= 2, `${name} 只找到 ${buttons.length} 个按钮`);
    for (const tag of buttons) {
      assert.match(tag, /PRIMARY_ACTION|SECONDARY_ACTION|QUIET_ACTION|QUIET_DESTRUCTIVE|FOCUS_RING/u,
        `${name} 里这个按钮没有焦点环:\n${tag.slice(0, 160)}`);
    }
    const tables = [...source.matchAll(/pick\(\{([\s\S]*?)\}\)/gu)];
    assert.ok(tables.length >= 5, `${name} 文案表太少: ${tables.length}`);
    for (const [, body] of tables) {
      for (const locale of ['zh', 'en', "'zh-TW'", 'ja', 'ko', 'ar', 'tr', 'de', 'fr', 'es', 'pt', 'it', 'ru', 'pl', 'in']) {
        assert.match(body, new RegExp(`(^|[{,\\s])${locale}\\s*:`, 'u'), `${name} 缺 ${locale}: ${body.slice(0, 60)}`);
      }
    }
  }
});
