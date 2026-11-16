// 一份交付的三条判语，三处源码。
//
//   D2  Add dashboard-native quick actions, an actual theme switch, and mobile table
//       alternatives …
//   D8.4.2  The full dashboard extends roughly 4721px and repeats similarly sized rounded
//       sections with limited changes in hierarchy.
//   D8.4.4  Receipt, SMS, categories, vendors, budgets, and related pages repeat nearly
//       identical New/Import/Export/filter/table structures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fragment = (...parts) => readFile(path.join(ROOT, 'template-fragment', ...parts), 'utf8');

test('暗色调色板有一个按得到的开关，而不只是编译在产物里', async () => {
  const theme = await fragment('structures', 'theme.ts');
  // `index.css` 的变体是 `@custom-variant dark (&:is(.dark *))`，也就是说除非有人给根元素
  // 加上这个类，否则每个包各自编出来的那一整套 `.dark { … }` token 一行都用不上。
  assert.match(theme, /classList\.toggle\('dark'/u, '暗色靠根元素上的 dark 类，别的写法点不亮它');
  // 浏览器自己画的那些东西（滚动条、原生 select 的面板）不读 Tailwind 的类。
  assert.match(theme, /style\.colorScheme = theme/u, '少了它，暗色页面上挂着亮白滚动条和亮白的语言下拉');
  // 首帧之前贴上，否则读者先看到一帧浅色再被翻过去。
  assert.match(theme, /^if \(typeof document !== 'undefined'\) applyTheme\(activeTheme\(\)\);/mu,
    '模块级副作用：留给外壳记得调一次的那一步，迟早有一个外壳会忘');
  // 存过的选择 > 系统偏好 > 浅色。存过就不再跟随系统 —— 明确挑了浅色的人不该在天黑时被翻过去。
  assert.match(theme, /storedTheme\(\) \?\? \(systemPrefersDark\(\) \? 'dark' : 'light'\)/u);
});

test('开关是界面控件而不是业务命令，并且够得着 44px', async () => {
  const control = await fragment('structures', 'theme-switcher.tsx');
  // 浏览器 QA 点每一个可见控件再问「产生领域结果了吗」，没有的报 result-did-not-change。
  // 换主题不动任何一条记录，`RoleSwitcher` 因为同一件事带着同一个标记。
  assert.match(control, /data-business-utility="true"/u, '换主题不是业务动作，不加这个标记会被判成死控件');
  // 只有图标的按钮，两个轴上的触达地板都在 ICON_ACTION 里 —— 此前正是被验收量出来过的那一类。
  assert.match(control, /className=\{cn\(ICON_ACTION, className\)\}/u);
  // 图标画的是「按下去会变成什么」，`aria-label` 说的也是同一句；两者反了，读屏和眼睛就打架。
  assert.match(control, /const label = next === 'dark' \? COPY\.toDark : COPY\.toLight;/u);
  assert.match(control, /next === 'dark' \? <Moon[\s\S]{0,60}?: <Sun/u);
});

test('两种外壳都挂了它，导入无条件所以不会被 noUnusedLocals 判红', async () => {
  const shell = await readFile(path.join(ROOT, 'scripts/render-app.mjs'), 'utf8');
  const toc = shell.slice(shell.indexOf('function tocShell'), shell.indexOf('function tobShell'));
  const tob = shell.slice(shell.indexOf('function tobShell'));
  assert.match(toc, /<ThemeSwitcher/u, 'toc 外壳没挂开关');
  assert.match(tob, /<ThemeSwitcher/u, 'tob 外壳没挂开关');
  assert.match(shell, /import \{ ThemeSwitcher \} from '@\/components\/structures\/theme-switcher';/u);
});

test('仪表盘的尾巴有上限 —— 4721px 里最长、最没层级的那一段', async () => {
  const dashboard = await fragment('structures', 'dashboard-view.tsx');
  // 兜底那一格是渲染器在替作者猜（没有 regions 时才走），八个实体就是八张长得一样的卡片。
  assert.match(dashboard, /\{entities\.slice\(0, 4\)\.map\(\(entity, index\) => \(/u,
    '按实体逐个铺卡片的兜底分支必须有上限');
  // 4 是 SummaryTiles 为同一个问题挑过的那个数；同一个问题只该有一个答案。
  const summary = await fragment('structures', 'dashboard-summary.tsx');
  assert.match(summary, /entities\.slice\(0, 4\)/u, '两处上限必须是同一个数，不然是两条规则');
  // 占比卡此前对每个实体都画一张，而环早就封顶两个。
  assert.match(dashboard, /<CompositionCard key=\{entity\} entity=\{entity\} \/>\)\.slice\(0, 2\)/u);
  // 作者自己声明过的 sections 一个都不截 —— 那是作者的组合，不是渲染器的猜测。
  const composed = dashboard.slice(dashboard.indexOf('{sections.length > 0 ?'), dashboard.indexOf(') : ('));
  assert.doesNotMatch(composed, /sections\.slice\(/u, '声明过的 regions 不该被截断');
});

test('批量工具不再画在每一页上', async () => {
  const list = await fragment('structures', 'entity-list-view.tsx');
  // 粘一份 CSV 进来是运维动作。此前它画在每个有新建权限的列表上，不管产品给谁用。
  assert.match(list, /\{canCreate && AUDIENCE === 'tob' && \(\s*<RecordImportDialog/u,
    'CSV 导入要跟 audience 走，否则六个页面因此长得一样');
  // 公众阅读面（toc 且一个动词都没授权）上的「导出 CSV」，是把产品自己的内容做成表格递给陌生人。
  assert.match(list, /\{records\.length > 0 && !publicReadingSurface && \(/u,
    '公众阅读面不该有导出');
  // 自己拥有记录的读者仍然导得出 —— 判据是「这个面有没有授权动词」，不是「是不是 toc」。
  assert.match(list, /const publicReadingSurface = AUDIENCE === 'toc'\s*\n\s*&& !\(\['create', 'update', 'delete'\] as const\)\.some/u,
    '判据必须仍然是「一个动词都没授权」，收紧成按 audience 会连自己的账单也导不出');
});

test('主题的存储键与 forge 外壳的 ThemeContext 是同一个', async () => {
  // 外壳 `<ThemeProvider>` 挂载时读自己的键并按自己的状态加/摘 `dark` 类。两边键不同时，
  // 切换后刷新：本模块先贴上 dark，外壳按「没存过 → light」再摘掉——存的是 dark、页面是浅色。
  // 实测一份个人财务台正是这样丢掉「主题切换后刷新保持」这一条。
  const { templateFile } = await import('./paths.mjs');
  const theme = await fragment('structures', 'theme.ts');
  const context = await readFile(await templateFile('client', 'src', 'contexts', 'ThemeContext.tsx'), 'utf8');
  const key = theme.match(/const STORAGE_KEY = '([^']+)';/u)?.[1];
  assert.equal(key, 'theme', '主题键必须是外壳读的那一个');
  assert.match(context, new RegExp(`localStorage\\.getItem\\("${key}"\\)`, 'u'),
    '外壳 ThemeContext 读的必须是同一个键');
  assert.match(context, new RegExp(`localStorage\\.setItem\\("${key}", theme\\)`, 'u'));
  // 旧键只读不写：已经存过选择的浏览器不该在升级后突然回到跟随系统。
  assert.match(theme, /localStorage\.getItem\(LEGACY_STORAGE_KEY\)/u);
  assert.doesNotMatch(theme, /setItem\(LEGACY_STORAGE_KEY/u);
});
