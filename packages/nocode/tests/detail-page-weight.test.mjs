// A detail page's reading order, and its principal action.
//
// Both were reported by two independent products of the eight-PRD evaluation set, in
// different languages and different domains, with the same numbers — which is what makes
// them the renderer's rather than either contract's:
//
//   `sale-detail`     「最大字号仅为正文 1.43×（20px vs 14px）；22 个控件无一为实心主按钮」
//   `memorial-page`   「最大字号仅为正文的 1.43 倍（20px vs 14px）」
//                     「17 个控件全是描边样式，没有一个填充按钮压住页面」
//
// Reproduced with `visual-score`'s own probe against a running copy of the second product
// before any of this changed: `memorial-page` scored 80 at both 1440 and 390, with
// `typeScale.ratio` 1.43 (20px over 14px) and `primaryControls` empty. After: 100 at both,
// ratio 2.14, exactly one filled control. The other 32 page × viewport pairs of that
// product, and all 26 of a third, were unchanged.
//
// Neither number was a style choice anybody had made. The heading was `TITLE_SECTION`
// unconditionally — the *quiet* step of a ladder whose other users pick a step — and the
// filled tone existed on this surface only for a `create` entry, which a View that does
// not declare `create` never draws.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const structure = name =>
  readFile(path.join(ROOT, 'template-fragment/structures', name), 'utf8');
const stripComments = source =>
  source.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');

test('a detail page takes the same type step every other page kind takes', async () => {
  const detail = stripComments(await structure('entity-detail-view.tsx'));
  const h1 = /<h1 className=\{cn\(([\s\S]*?)\)\}/u.exec(detail)?.[1] ?? '';
  assert.ok(h1, 'the detail page no longer has an `h1` to check');
  // `text-sm` body against `text-xl` is 20/14 = 1.43, and `visual-score`'s `headingRatio`
  // floor is 1.5 — so the quiet step is not a smaller heading, it is a page with no
  // reading order. `TITLE_PAGE` is `text-2xl`, 24/14 = 1.71.
  assert.match(h1, /TITLE_PAGE/u, 'the default step has to clear the heading-ratio floor');
  assert.doesNotMatch(h1, /^\s*'flex items-center gap-2\.5',\s*TITLE_SECTION\s*$/u);

  // The same ladder `DashboardView` reads, so the two cannot disagree about what
  // `emphasis` means. Read from that file rather than restated here.
  const dashboard = stripComments(await structure('dashboard-view.tsx'));
  const ladder = /emphasis === 'primary' \? TITLE_DISPLAY : emphasis === 'quiet' \? TITLE_SECTION : TITLE_PAGE/u;
  assert.match(dashboard, ladder, 'the dashboard ladder moved; the detail page copies it');
  assert.match(h1, ladder, 'a detail page must resolve its heading step the same way');
});

test('a detail page reads the composition, which is the lever a run already reached for', async () => {
  // 「我试过流程内唯一的杠杆 `nocode compose`（`Detail: emphasis=primary, density=
  // comfortable`），实测落盘生效但两项指标分毫未动」 — it landed on disk and moved nothing
  // because this file never asked. `EntityListView` and `DashboardView` have both read it
  // since it existed.
  const detail = stripComments(await structure('entity-detail-view.tsx'));
  assert.match(detail, /import\s*\{[^}]*\bcompositionFor\b[^}]*\}\s*from\s*['"]@\/view-renderer\/view-registry['"]/u);
  assert.match(detail, /const composition = compositionFor\(view\.id\);/u);
  for (const file of ['entity-list-view.tsx', 'dashboard-view.tsx']) {
    assert.match(stripComments(await structure(file)), /compositionFor\(view\.id\)/u,
      `${file} is the precedent this follows`);
  }
});

test('the record\'s own first command carries the page, and the delete never does', async () => {
  const detail = stripComments(await structure('entity-detail-view.tsx'));
  const lead = /const leadCommand = ([\s\S]*?);\n/u.exec(detail)?.[1] ?? '';
  assert.ok(lead, 'nothing decides which control is the page\'s primary');

  // Edit first, then the first declared command. Both halves are asked with the grant and
  // the View's own declared verb, the same pair every other surface asks.
  assert.match(lead, /canUpdate && selected && recordCan\(selected, 'update'\)/u,
    'a per-record grant decides whether the edit is drawn at all, so it decides this too');
  assert.match(lead, /customActions\[0\]\?\.id/u,
    'a record with no edit still has commands, and one of them is what the page is for');
  // Not the delete, on any branch. A destructive control must not be what the eye lands
  // on — it is why the delete already sits at the far end of the bar in its own tone.
  assert.doesNotMatch(lead, /delete/u, 'a destructive control is never the page\'s primary action');

  // Exactly one control can be promoted: both call sites compare against the same single
  // value rather than each deciding for itself.
  const promoted = [...detail.matchAll(/leadCommand === ([^\s?]+) \? PRIMARY_ACTION : SECONDARY_ACTION/gu)]
    .map(match => match[1]);
  assert.deepEqual(promoted, ["'update'", 'customAction.id'],
    'the edit and the declared commands are the two candidates, and they share one decision');
});

test('a page whose record offers no command promotes the first thing a reader can add', async () => {
  // `memorial-page` declares no `actions` at all — its calls to action are the related
  // sections (新建·照片 / 新建·记忆 / 新建·留言), and every one of them was outlined.
  const detail = stripComments(await structure('entity-detail-view.tsx'));
  // 页面这一半:谁被授予那份分量,以及只授一次 —— 跟着绑定走,不钉内联写法。
  //
  // 这条断言钉过 `mayLead={leadCommand === null && index === 0}`,而那个判断后来搬进了一个
  // 具名绑定,顺带修好了一处真缺陷:促销原先发给第一个**声明**的区块,哪怕读者在那儿根本
  // 建不了东西,于是一页上可能一个主行动都画不出来。要的是那两条性质本身。
  const passed = /mayLead=\{([^}]+)\}/u.exec(detail)?.[1] ?? '';
  assert.ok(passed, 'the related section is no longer offered the page\'s weight at all');
  // 标识符,不是任意 `\w+` —— 内联写法里 `index === 0` 的那个 `0` 会被当成绑定名,
  // 于是一条本该通过的老写法被判红。变异 A/B 抓到的正是这一处。
  const named = /index === ([A-Za-z_]\w*)/u.exec(passed)?.[1];
  const decision = named
    ? new RegExp(`const ${named} = ([\\s\\S]*?);\\n`, 'u').exec(detail)?.[1] ?? ''
    : passed;
  assert.match(decision, /leadCommand === null/u,
    'the fallback only applies when nothing above it is already the primary');
  assert.match(decision, named ? /findIndex|indexOf/u : /index === 0/u,
    'and only once — one index, not a list');

  // 区块那一半住在它自己的模块里 —— 跟着 import 走,不钉文件名。`RelatedRecords` 从这个页面
  // 抽出去时行为一个字没动,而这几条断言一起变红:它们读的是代码住在哪儿,不是产品做什么。
  const importer = await structure('entity-detail-view.tsx');
  const from = /import \{[^}]*\bRelatedRecords\b[^}]*\} from '\.\/([\w-]+)'/u.exec(importer);
  const sectionSource = stripComments(from ? await structure(`${from[1]}.tsx`) : detail);
  assert.match(sectionSource, /mayLead \? PRIMARY_ACTION : SECONDARY_ACTION/u,
    'the related section has to be able to carry the weight it is offered');
  // The section still asks its own grant, so a role that cannot contribute promotes
  // nothing rather than being handed a control it may not use.
  const section = /function RelatedRecords\(\{[\s\S]*?\n\}\n/u.exec(sectionSource)?.[0] ?? '';
  assert.ok(section, 'RelatedRecords no longer exists to check');
  // 钉行为,不钉表达式:区段自己问新增授权,而且问的是**这条宿主行**上的那一份
  // (`_createRelated`,经 `relatedCreateAllowed`),不是实体级的「有没有可能建」——
  // 后者对任何带作用域的授权都答 true,于是画出一个按下去 403 的按钮。
  assert.match(section, /relatedCreateAllowed\(\s*parent\b/u,
    '新增控件要问这条宿主行上的授权');
  assert.match(section, /permissions\.canCreate\b/u,
    '实体级授权仍是它的回落值');
  assert.ok(!/\{\s*permissions\.canCreate && \(/u.test(section),
    '实体级授权不能再直接当画不画按钮的判据');

  // Positional rather than hoisted, and that is a constraint: `usePermissions` is a hook
  // and `inboundRelationsTo` returns a different-length list per entity, so asking it once
  // per relation in the parent would change the hook count when one mounted
  // `EntityDetailView` is handed a different View.
  // 父层里不许有 per-relation 的 hook。区块搬走之后,父层就是整个页面文件。
  const parent = detail.slice(detail.indexOf('export function EntityDetailView'));
  // 要的是「hook 数不随关联条数变」,不是「附近不许出现 usePermissions」。父层现在**一次**
  // 批量取权限(`usePermissionsFor(列表)`)—— 那正是这条断言想要的写法,而按距离匹配把它
  // 读成了违规。判据改成:不许在遍历关联的回调里调 hook。
  // `[^)]*` 在参数列表的第一个右括号上就停了(`(relation, index)`),于是一条真的违规读不到 ——
  // 今天第二次踩这个坑,所以这里用有界的任意字符。
  assert.doesNotMatch(parent, /inboundRelations\.(?:map|forEach|flatMap)\([\s\S]{0,80}?use[A-Z]/u,
    'a hook per inbound relation in the parent breaks the hook count across Views');
});

test('the row under a time surface wraps on a phone instead of pushing the page', async () => {
  // Measured at 390 on a generated product: `activity-feed` pushed the document to 406px
  // and `visual-score` returned `overflow/blocker`, the one severity it reserves for a
  // phone. Two independent causes, both in this row, and each is a one-class fix that the
  // other one hides.
  const agenda = stripComments(await structure('record-agenda.tsx'));

  // 1. `flex-1` is `flex: 1 1 0%`, and a zero basis always "fits" — so the field pairs
  //    never wrapped below the title however narrow the row got. The title is capped at
  //    `max-w-[20rem]`, which at 390 leaves the list 11px.
  const list = /<dl className="([^"]*)"/u.exec(agenda)?.[1] ?? '';
  assert.ok(list, 'the row no longer draws a `dl` to check');
  assert.doesNotMatch(list, /\bflex-1\b/u, 'a zero flex-basis never wraps, however narrow the row');
  assert.match(list, /basis-\[/u, 'the pairs need a real basis to take their own line');
  assert.match(list, /\bgrow\b/u, 'and they still fill the row when there is space for them');

  // 2. A flex item's default `min-width: auto` refuses to shrink below its content, so
  //    `truncate` alone sets `overflow: hidden` on a box that is never narrower than the
  //    text it hides. The `dt` is `shrink-0` on purpose, so the value is the only thing on
  //    the row that can give.
  const value = /<dd\s+data-field-value=\{field\.name\}\s*\n\s*className=\{cn\('([^']*)'/u.exec(agenda)?.[1] ?? '';
  assert.ok(value, 'the row no longer draws a marked `dd` to check');
  assert.match(value, /\bmin-w-0\b/u, '`truncate` cannot shrink a flex item whose min-width is auto');
  assert.match(value, /\btruncate\b/u);
});
