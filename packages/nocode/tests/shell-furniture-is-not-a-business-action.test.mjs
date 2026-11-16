// 外壳自己的家具不许进业务动作审计。
//
// 浏览器 QA 按**标签里的动词**收集「这个产品能做的事」（`browser-qa-collector.mjs` 的
// `businessActionPattern`：`导出` / `export` / `新建` / `确认` …），然后要求每一条都有一次
// 被按下、且按下之后页面上有可观测结果的证据。外壳画的通知铃、助手入口、系统设置、导出按钮
// 不是这个产品声明的命令——它们的证据不可能出现在任何一轮探针里，而载荷侧压根声明不到它们。
// 采集器给了唯一的出口：`data-business-utility`，它自己的注释把没带这个标记的后果叫做
// 「a permanent blocker with nothing to repair」（`UNREPORTED_COMMAND_ANCESTOR_SELECTOR`）。
//
// 这条判据是补的，不是想出来的。`MyDataExportButton`（`导出我的数据`）从来没带过这个标记：
// 一次交付里它把 `unverifiedBusinessActionLabels` 钉在 1、`unverifiedBusinessActionTargets`
// 钉在 2，跨 5 轮浏览器验证、2 小时 10 分纹丝不动，而那 5 轮每一轮跑 6 分钟。同一排上通知、
// 助手、提醒、主题、字号早就带着它——漏的只有这一个，而没有任何判据会开口。
//
// 名单从外壳**推**出来而不是手写：手写的名单只守得住写它那天的控件。下一个加进外壳的控件
// 会自动落进这里，要么带上标记，要么在下面的豁免表里写明为什么不需要。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const STRUCTURES = path.join(ROOT, 'template-fragment/structures');

// 不需要标记的，逐个写明理由——「今天碰巧不命中动词表」不是理由，那是把判据锚在会变的
// 参照物上；下面四条说的都是采集器**结构上**够不着它们。
const EXEMPT = new Map([
  ['EvalSignIn', '登录页本身。`登录` / `sign in` 不在 businessActionPattern 里，而这是一个页面，不是外壳工具条上的一格。'],
  ['LanguageSwitcher', '一个 `<select>`。采集器只查 `button, a[href], [role="button"]`，选择框从来不在它的结果里。'],
  ['SidebarNav', '导航，链接由 `@/business` 的 `ViewNav` 画并带 `data-view-target`；采集器整棵排除这个子树。'],
  ['ToCLandingView', '产品自己的落地面，不是外壳家具。它的主按钮是导航，而导航本身就是一个可观测结果。'],
]);

const shell = await readFile(path.join(ROOT, 'scripts/render-app.mjs'), 'utf8');

// 注释里提到这个标记不算带上了它。
//
// 这不是假想:本文件补的那次修复，在 `platform-admin.tsx` 里写了一段解释为什么要
// `data-business-utility` 的注释，于是「文件里有没有这个字符串」这条检查在标记被撤掉之后
// 依然全绿——判据被它要守的那段说明满足了。所以先去掉注释再问。
function withoutComments(source) {
  return source
    .replace(/\{\/\*[\s\S]*?\*\/\}/gu, '')
    .replace(/\/\*[\s\S]*?\*\//gu, '')
    .split('\n')
    .filter(line => !/^\s*(?:\/\/|\*)/u.test(line))
    .join('\n');
}

// 写成属性,不只是出现过:`data-business-utility` 后面要跟 `=`、空白、`/` 或 `>`。
const carriesMarker = source => /data-business-utility(?:=|[\s/>])/u.test(withoutComments(source));

// 组件名 -> 定义它的文件。按名字找定义，不按 import 路径解析：外壳从 `@/business`、
// 从 `@/components/structures/...`、以及大括号里带模板变量的形式三种都写过，按 import
// 解析会静默漏掉后两种（实测漏 3 个），而漏掉的那个正是这条判据要守的东西。
const definedIn = new Map();
for (const file of await readdir(STRUCTURES)) {
  if (!file.endsWith('.tsx') && !file.endsWith('.ts')) continue;
  const source = await readFile(path.join(STRUCTURES, file), 'utf8');
  for (const match of source.matchAll(/export (?:function|const) ([A-Z][A-Za-z0-9]*)/gu)) {
    if (!definedIn.has(match[1])) definedIn.set(match[1], file);
  }
}

const renderedByShell = [...new Set(
  [...shell.matchAll(/<([A-Z][A-Za-z0-9]*)(?![A-Za-z0-9_])/gu)].map(match => match[1]),
)].filter(name => definedIn.has(name)).sort();

test('外壳渲染的 structures 组件真的被找出来了', () => {
  // 空集合会让下面那条测试无条件变绿——正则改坏、目录挪走、渲染写法变了，都长这个样子。
  // 先证明这次扫描确实看见了东西，再去断言它们的性质。
  assert.ok(renderedByShell.length >= 10,
    `只解析出 ${renderedByShell.length} 个外壳组件，这条判据已经不知道自己在守什么：${renderedByShell.join(', ')}`);
  for (const known of ['NotificationsBell', 'MyDataExportButton', 'SettingsEntry', 'AssistantLauncher']) {
    assert.ok(renderedByShell.includes(known), `${known} 应当在外壳渲染的组件里`);
  }
});

test('外壳家具都带 data-business-utility，没带的要在豁免表里写明理由', async () => {
  const missing = [];
  for (const name of renderedByShell) {
    const source = await readFile(path.join(STRUCTURES, definedIn.get(name)), 'utf8');
    if (carriesMarker(source)) continue;
    if (EXEMPT.has(name)) continue;
    missing.push(`${name} (${definedIn.get(name)})`);
  }
  assert.deepEqual(missing, [],
    '这些外壳控件会被浏览器 QA 读成产品的业务命令，而载荷侧无法为它们提供证据 —— '
    + '要么在控件（或它的容器）上写 data-business-utility，要么在本文件的 EXEMPT 里写明为什么够不着');
});

test('豁免表里没有已经不存在的条目', () => {
  // 豁免是欠条，不是许可证。控件删了、改名了，条目留在这里只会让下一个人以为它还被守着。
  const stale = [...EXEMPT.keys()].filter(name => !renderedByShell.includes(name));
  assert.deepEqual(stale, [], '豁免表里这些组件外壳已经不渲染了，删掉它们');
});

test('导出按钮带的是采集器读得懂的那个标记', async () => {
  // 这条判据的由来就是它。单独钉一次：上面那条只问「文件里有没有这个字符串」，
  // 而这里问的是它有没有写在**那个 `<a download>` 上**——写在文件别处一样能骗过上面那条。
  const platform = await readFile(path.join(STRUCTURES, 'platform-admin.tsx'), 'utf8');
  const anchor = platform.match(/<a href="\/api\/me\/export\.json"[^>]*>/u);
  assert.ok(anchor, '找不到「导出我的数据」那个下载锚点');
  assert.ok(carriesMarker(platform), 'platform-admin.tsx 里没有任何一处把它写成属性');
  assert.match(anchor[0], /data-business-utility=/u,
    '少了它，`导出我的数据` 每一轮都进 unverifiedBusinessActionLabels，而没有任何产物侧的改法消得掉');
});
