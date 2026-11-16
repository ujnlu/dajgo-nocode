// The gate held every non-Latin product to one script: Latin. It caught `EDIT RECORD`
// left over a Chinese product because that was the one recorded incident, and it had
// nothing to say about a Chinese product's own knowledge base leaking into a product
// whose locale is neither Chinese nor Latin -- ar-SA, ja-JP, ko-KR, ru-RU. A Pioneer
// (locale ar-SA) build shipped a fully-translated Arabic hero panel over a sidebar whose
// sixteen navigation labels -- 运营仪表盘, 支付管理, 供应商付款 -- were the pack's own
// Chinese, copied straight out of `forge/brief.md`'s Views section into a
// `[[id, label]]` data array. `gate: locale` had never looked for Han characters and
// had never looked at `App.tsx` (only `client/src/pages`), so it passed clean on both
// counts. This file is that incident, held down as a fixture and a regression.

import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';

import { authoredLocaleGate, foreignChromeIn, homeScriptsFor } from '../scripts/authored-locale.mjs';

async function appRoot(files) {
  const root = await mkdtemp(path.join(tmpdir(), 'forge-authored-locale-'));
  for (const [file, body] of Object.entries(files)) {
    await mkdir(path.join(root, path.dirname(file)), { recursive: true });
    await writeFile(path.join(root, file), typeof body === 'string' ? body : JSON.stringify(body, null, 2));
  }
  return root;
}

test('an ar-SA product is held to Arabic, not merely to "not Latin"', () => {
  const findings = foreignChromeIn(
    "const navigationItems = [['dashboard', '运营仪表盘'], ['payments', '支付管理']];",
    homeScriptsFor('ar-SA'),
  );
  assert.deepEqual(findings.map(finding => finding.text), ['运营仪表盘', '支付管理']);
});

test('the reverse still holds: stray Latin in a zh-CN product is still caught', () => {
  const findings = foreignChromeIn('<button>EDIT RECORD</button><p>编辑食材</p>', homeScriptsFor('zh-CN'));
  assert.deepEqual(findings.map(finding => finding.text), ['EDIT RECORD']);
});

test('a native acronym in a zh-CN product is not flagged', () => {
  assert.deepEqual(foreignChromeIn('<p>PDF 导出</p>', homeScriptsFor('zh-CN')), []);
});

test('a Latin-locale product is skipped outright, same as before', () => {
  assert.deepEqual(homeScriptsFor('en-US'), ['latin']);
  assert.deepEqual(foreignChromeIn('<button>Export PDF</button>', ['latin']), []);
});

test('a label sitting in a plain data array is found, not only JSX text', () => {
  // `{label}` is an expression; its text comes from `navigationItems`, not from this
  // span. The array itself, scanned past JSX/prop boundaries, is where the label is.
  const source = "const navigationItems = [['payments', '支付管理']];\n"
    + '<ViewLink to={id}>{label}</ViewLink>;';
  const findings = foreignChromeIn(source, homeScriptsFor('ar-SA'));
  assert.deepEqual(findings.map(finding => finding.text), ['支付管理']);
});

test('the end-to-end gate scans App.tsx, not only client/src/pages', async () => {
  const root = await appRoot({
    'industry/final-app-definition.json': { app: { locale: 'ar-SA' } },
    'client/src/App.tsx': "const navigationItems = [['payments', '支付管理']];\n"
      + "function Shell() { return <a href='/login'>切换账号</a>; }",
    'client/src/pages/views/dashboard.tsx': "export default function Dashboard() { return <h1>لوحة التشغيل</h1>; }",
  });
  const result = await authoredLocaleGate(root);
  assert.equal(result.status, 'fail');
  const files = new Set(result.problems.map(problem => problem.file));
  assert.ok(files.has('client/src/App.tsx'), 'the shell is in scope now, not only the pages directory');
  const texts = result.problems.map(problem => problem.text);
  assert.ok(texts.includes('支付管理'));
  assert.ok(texts.includes('切换账号'));
});

test('two generics on one line do not read as JSX text between them', () => {
  // `Record<string, unknown>, departmentNameById: Map<string, string>): string {` --
  // a real function signature that shipped a false `, departmentNameById: Map` finding
  // on a zh-CN product: no `;=()[]` between the first `>` and the second `<`, only the
  // colon a parameter's type annotation always carries.
  const source = 'function autoLabel(values: Record<string, unknown>, '
    + 'departmentNameById: Map<string, string>): string {\n  return "";\n}';
  assert.deepEqual(foreignChromeIn(source, homeScriptsFor('zh-CN')), []);
});

test('a genuinely bilingual ar-SA page passes clean', async () => {
  const root = await appRoot({
    'industry/final-app-definition.json': { app: { locale: 'ar-SA' } },
    'client/src/App.tsx': "const navigationItems = [['payments', 'إدارة المدفوعات']];\n"
      + "function Shell() { return <a href='/login'>تبديل الحساب</a>; }",
    'client/src/pages/views/dashboard.tsx': "export default function Dashboard() { return <h1>لوحة التشغيل</h1>; }",
  });
  const result = await authoredLocaleGate(root);
  assert.equal(result.status, 'pass');
});

test('一张 pick() 翻译表不是外语 chrome——它是本地化机制本身', () => {
  // 这个门抓的是「页面自己发明、然后没人读的那种文案」。`pick({ zh, pt, en, ko, tr })`
  // 正相反：按构造只有一支会被渲染，而渲染的正是这个产品自己的 locale。扫它的其余分支，
  // 等于把本地化机制报成本地化缺陷——而且是对**每一个** locale 都成立，因为表里的分支对
  // 除一种语言外的所有语言都是外语。谁被判有罪，取决于这张表恰好带了哪几种语言。
  //
  // `pick` 引入以来一直潜伏，且在所有分支都是拉丁或汉字时不可见：zh-CN 产品把 pt/en/tr
  // 读成原生拉丁、把 zh 读成母语，什么都不剩。直到 ko 被加进外壳自己的 NAV_COPY——
  // `tobShell()` 是把它作为源码文本写进 App.tsx 的——每一个 zh-CN 产品都开始在
  // 메뉴/닫기/페이지/내비게이션 上失败；而反方向上，ko-KR 产品在 菜单 上早就一直在失败。
  const table = "const NAV_COPY = {\n"
    + "  open: pick({ zh: '菜单', pt: 'Menu', en: 'Menu', ko: '메뉴', tr: 'Menü' }),\n"
    + "  close: pick({ zh: '收起', pt: 'Fechar', en: 'Close', ko: '닫기', tr: 'Kapat' }),\n"
    + "};";
  // 两个方向都要干净，否则修的只是这一次那个 locale。
  assert.deepEqual(foreignChromeIn(table, homeScriptsFor('zh-CN')), []);
  assert.deepEqual(foreignChromeIn(table, homeScriptsFor('ko-KR')), []);
  assert.deepEqual(foreignChromeIn(table, homeScriptsFor('ar-SA')), []);

  // 而门没有因此变瞎：同一份产品里，写在 pick 之外的谚文仍然是发现。这一条是本次豁免的
  // 边界——少了它，「跳过 pick」和「跳过整个文件」在测试上读起来是一样的。
  const loose = "const nav = ['pay', '메뉴'];";
  assert.equal(foreignChromeIn(loose, homeScriptsFor('zh-CN')).length, 1);
  // 也不会把 pick 之后的正文一起吞掉：非贪婪匹配必须停在这张表自己的 `})` 上。
  const after = "const t = pick({ zh: '菜单', ko: '메뉴' });\nconst stray = '닫기';";
  const findings = foreignChromeIn(after, homeScriptsFor('zh-CN'));
  assert.deepEqual(findings.map(f => f.text), ['닫기']);
});
