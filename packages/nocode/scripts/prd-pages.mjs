// The pages a prose request lists, so a draft does not hand the page tree back unwritten.
//
// `prd-payload.mjs` compiles a page tree already — `prdSurfaces` joins §6's route table to
// §5's module blocks and emits a View and a navigation entry per route. That reader is the
// tabular dialect's, and a prose request has neither table. So `--draft` shipped
// `views: []` and `navigation: []` on every request it read, and `derive` fell back to one
// `EntityList` per entity.
//
// Measured on the eight delivered runs of one evaluation set (医疗实验室 / 经销商销售 /
// 事件上报 / 健身教练 / 个人预算 / 家庭开支 / 数字纪念馆 / 车辆安保): the drafts carried
// **0 views and 0 navigation entries**, and the payloads that shipped carried **126 of
// each**, hand-written — 18.6% of the 170,596 payload bytes those eight runs authored, and
// the whole of the page-shape decision. That decision is also where the rework was: one
// run's first `verify` failed `surface-kind` because four requirements naming 仪表板 all
// bound to an `EntityList`, which is a second authoring turn plus a `redomain` for a page
// shape the request had named out loud.
//
// The requests state their pages. Six of the eight name them in an information-architecture
// section and seven in a module section, in five line shapes — a bold label with a colon, a
// label carrying its own route, an indented list under a surface heading, a `###`
// sub-heading per module, and one sentence enumerating every page. This reads those five,
// and nothing here knows an industry: a page is whatever the request lists in a section
// about its pages, and it survives only if it binds to an entity the request also declared.
//
// **Read liberally, bind strictly.** That is the whole safety argument. Every filter below
// is a shape (indentation, a colon, a length calibrated on the corpus) rather than a
// vocabulary of page names, because a vocabulary is what over-fits. What stops a rule
// sentence from becoming a page is not a blocklist — it is that `prdDraft` emits nothing
// for a label no declared entity answers, and reports it instead.
import { bareLabel, sectionByHeading, splitOutsideBrackets } from './prd-prose.mjs';
import { surfaceKindsNamed } from './surface-kind.mjs';

// The two sections that state pages, by what their heading says rather than by its number —
// same policy as `prd-prose.mjs`'s three readers, and English spellings for the same reason.
// `功能模块` requires both words so that `## 8. 非功能、体验与外部依赖` is not a module list.
const IA_HEADING =
  /(页面|信息架构|导航结构|information\s+architecture|site\s?map|screens?|pages?\b)/iu;
const MODULE_HEADING =
  /(功能模块|功能清单|功能列表|模块清单|模块列表|功能与模块|feature\s+modules?|functional\s+modules?|^modules?$|^features?$)/iu;

const BULLET = /^(\s*)(?:[-*+•]|\d+[.、)])\s+(.*)$/u;
const SUBHEADING = /^(#{3,6})\s+(.+?)\s*$/u;
// `（/categories/）` / `(/admin/photos)` / a bare `/bills` the label opens or closes with.
// Only a path, never a URL: a request that links out to `https://…` is not routing a page.
const PARENTHESISED_ROUTE = /[（(]\s*(\/[A-Za-z0-9\-_/]*)\s*[）)]/u;
const BARE_ROUTE = /(?:^|\s)(\/[A-Za-z0-9\-_]+(?:\/[A-Za-z0-9\-_]+)*\/?)(?:$|\s)/u;

// How long a page title gets to be, calibrated on the 4,951 view titles the 416 shipped
// packs authored: CJK titles run to 21 characters (p99 = 14), latin to 35 (p99 = 28). A
// label past its script's own ceiling is a sentence, and a sentence that happens to contain
// an entity's label — 「删除练习时，若被训练计划引用，显示警告…」 contains 练习 — would
// otherwise bind and ship as a page. This is the one filter the bind step cannot do for us.
const CJK = /[一-鿿぀-ヿ가-힯]/u;
const CJK_TITLE_CEILING = 21;
const LATIN_TITLE_CEILING = 35;

// A page that says every record gets an address of its own is a single-record page, whatever
// its title is called.
//
// This exists because the title vocabulary cannot reach the case the renderer was built for.
// `render-app.mjs`'s `paramRoutes` quotes 「每个逝者一个独立 URL，形如
// `/memorial/joao-batista-da-silva`」 verbatim as its reason to exist, and emits
// `/<path>/:record` for every Detail surface — and that code had never once run on the prose
// path, because 「个人纪念馆页」 does not contain the word 详情 and so no page ever arrived
// carrying `Detail`. The renderer's half was finished and the reading half was missing, the
// same shape as R16's `compileField` allowlist copying every key but `lookupField`
// (`02eeffa8`), which left that column showing `—` forever.
//
// Deliberately not a route guess. This says *what kind of surface the page is*, and nothing
// about where it lives: a wrong `kind` ships a detail page the request asked for, while a
// guessed route ships a link nobody can follow. The route still has to be stated — L34's
// backticked `/memorial/joao-batista-da-silva` is a journey step, not a page declaration, so
// this page keeps `route: null` and takes `/<id>` like every other page that states none.
//
// Measured: 1 line matches across the 5 evaluation PRDs and the 32 prose documents in
// `requirements/`, `references/` and `bench/` — the one it was written for — and 0 lines
// match that are not per-record pages. One instance is thin, which is why the pattern
// insists on all three parts of the claim (每 + 独立/单独/专属/唯一 + URL/链接/页面) instead
// of keying on any one of them.
const PER_RECORD_ADDRESS =
  /每(?:个|一个|条|位)?[^，。；,;]{0,12}?(?:一个|各有|都有|拥有)?\s*(?:独立|单独|专属|唯一)\s*(?:的)?\s*(?:URL|url|网址|链接|页面|地址|页)/u;

/** `/categories/` -> `/categories`; `/` stays `/`. The form `viewRoutePaths` compares. */
function normalizeRoute(value) {
  const path = String(value ?? '').trim();
  if (!path.startsWith('/')) return null;
  const trimmed = path.replace(/\/+$/u, '');
  return trimmed === '' ? '/' : trimmed;
}

/**
 * The first `：` that is not inside a bracket, so `主页（/）：显示仪表盘摘要` splits after
 * the parenthesis rather than never (there is no colon before it) or in the wrong place.
 */
function splitLabel(body) {
  let depth = 0;
  const characters = [...String(body ?? '')];
  for (let index = 0; index < characters.length; index += 1) {
    const character = characters[index];
    if ('（(【[「『'.includes(character)) depth += 1;
    else if ('）)】]」』'.includes(character)) depth = Math.max(0, depth - 1);
    else if (depth === 0 && (character === '：' || character === ':')) {
      return [characters.slice(0, index).join(''), characters.slice(index + 1).join('').trim()];
    }
  }
  return [String(body ?? ''), ''];
}

// 「客户管理模块」 is a section of the request, not the name of a page. Dropped from the
// title only when something is left of it, so an entry that is *only* the word survives to
// be reported rather than vanishing.
const SECTION_SUFFIX = /(?:模块|模組|module)$/iu;

/**
 * `**事件列表（按状态过滤）**` -> `事件列表`.
 *
 * The parenthetical goes with `bareLabel`, the same reader `prd-prose.mjs` uses on an
 * entity label and for the same reason: what is in the brackets is a gloss on the name, and
 * a navigation entry reading 「仪表板（事件计数卡片）」 prints the gloss into the sidebar.
 */
function cleanLabel(value) {
  const label = bareLabel(String(value ?? '')
    .replace(/\*+/gu, '')
    .replace(/`/gu, '')
    .replace(/^[\s、,]+|[\s。．.，,；;、:：]+$/gu, ''))
    .replace(/^[\s、,]+|[\s。．.，,；;、:：]+$/gu, '')
    .trim();
  const trimmed = label.replace(SECTION_SUFFIX, '').trim();
  return trimmed === '' ? label : trimmed;
}

// A page title that narrows its subject rather than naming it: one record (详情 / 表单 /
// 新建), or the reader's own rows (我的 / my). Both are real pages and neither is the
// collection surface.
//
// This used to say the renderer had no single-record kind to give the first, "`RAW_TYPE`
// carries no `Detail` or `Form`". That was true of `RAW_TYPE` and false of the renderer,
// and it stayed written down here long enough to read as a design decision. `Detail` is
// `CANONICAL_KINDS[2]`, `supportsKind` returns true for it unconditionally, and
// `render-app.mjs` answers a Detail view with **two** routes — `/<path>` and
// `/<path>/:record`. `RAW_TYPE` now carries `Detail`, so a title that says 详情 gets that
// surface and the keyed route with it. `Form` is still absent and still just a table.
//
// The keyed half is `:record` and the prose path still cannot name it otherwise. Which
// column an address resolves against is `routeParam` on the View, declared in the payload and
// never inferred from a title — the three prose criteria for guessing a slug out of a PRD
// line were measured and refused (see R19-G), so a page derived from prose gets `:record` and
// the field scan behind it, which is what it got before. An author who needs
// `/memorial/:slug` writes it; nothing here reads the slug out of the sentence.
//
// Being qualified is still what loses a *contested* surface: a qualified page does not get
// to claim an entity's one drawn collection while an unqualified page for the same entity
// stands behind it — 「我的事件」 titled the incident console's only incident page until
// this, with 「事件管理」 three lines below it. That contest is per (entity, kind), and a
// Detail page no longer contends with a List page for the same entity because they are now
// two different kinds.
const QUALIFIED_PAGE =
  /详情|详细|明细|表单|新建|创建|添加|录入|编辑|申请单|^我的|我的$|\b(?:detail|form|create|new|add|edit|my)\b/iu;

/** Whether this title narrows a collection rather than naming it. */
export function isQualifiedPage(label) {
  return QUALIFIED_PAGE.test(String(label ?? ''));
}

/** The one test that says a token is a page title rather than a clause. See the ceilings. */
export function isPageLabel(value) {
  const label = String(value ?? '').trim();
  if (label.length === 0) return false;
  // A title is one clause. Sentence punctuation inside it means the line is prose about a
  // page rather than the page's name.
  if (/[。；;]/u.test(label)) return false;
  const length = [...label].length;
  return length <= (CJK.test(label) ? CJK_TITLE_CEILING : LATIN_TITLE_CEILING);
}

/** The route the label or its tail states, if either does. */
function routeOf(body) {
  const parenthesised = PARENTHESISED_ROUTE.exec(body)?.[1];
  if (parenthesised) return normalizeRoute(parenthesised);
  const bare = BARE_ROUTE.exec(body)?.[1];
  return bare ? normalizeRoute(bare) : null;
}

// One sentence naming every page. Two forms, one on each side of the noun:
//
//   `应用包含以下UI页面：Landing Page、Login、…、Settings。`   the lead-in announces them
//   `提供仪表盘、车牌查询、…和搜索历史九个工作页面。`          the count closes them
//
// Both appear once in the eight-request set. What keeps this from eating an ordinary
// descriptive bullet — 「客户见证模块：在落地页展示客户见证，包含前后对比照片、星级评分、
// 引用语…」 is a list of six things and none of them is a page — is that the *sentence
// itself* has to announce that it is enumerating pages. A page noun appearing anywhere in
// the line is not that announcement, and reading it as one turned one request's twelve
// modules into 39 fragments (创建, 编辑, 删除, 角色, 星级评分).
const PAGE_NOUN = /(?:页面|页|模块|screens?|pages?)\s*$/iu;
const ENUMERATION_LEAD = /(?:包含|包括|含有|有|以下|如下|共|分为|提供|列出)/u;
// 「…和搜索历史九个工作页面」 — a counting phrase closing the list, which can only attach to
// the last item. `提供仪表盘` — an enumeration verb opening it, which can only attach to the
// first. Both are trimmed off the item they landed on.
const TRAILING_COUNT = /[一二三四五六七八九十百千\d]+个?[^、，,]{0,6}(?:页面|页|模块)$/u;
const LEADING_VERB = /^(?:提供|包含|包括|含有|设有|支持|列出|共有|应用|系统)(?:以下|如下)?(?:的)?/u;
const ENUMERATION_MINIMUM = 3;

// Form 3: `- <模块>：<页面>、<页面>、<页面>` — the module names the group and the tail names
// its pages. The two forms above both require the line to announce itself (a page noun plus
// a lead-in, or a trailing count), and this shape announces nothing: it is what a §6 page
// list looks like when somebody writes one by hand.
//
// Both requests measured here write it. On the 智慧医养 procurement request the section
// reads 「- 报表中心：入住统计、费用汇总、床位入住率」 over nine such lines, and the reader
// returned **six** pages — the module labels — and not one of the 40 pages under them. The
// three report pages never existed, so nothing bound a chart, and the navigation shipped
// flat, which `derive` then reported as `NOCODE_NAVIGATION_UNGROUPED`: the request had
// stated its groups and the compiler had dropped them.
//
// The guard is what keeps a *field* list out. 「- 床位管理：床位编号、房号床号、床位等级」 is
// the same shape one section earlier, so a majority of the items has to carry a word that
// names a surface rather than a column. Measured on both requests: every module line
// passes, and every field line in §3 fails.
const SURFACE_WORD =
  /(管理|记录|统计|汇总|中心|看板|列表|报表|查询|配置|设置|档案|申请|登记|计划|审批|首页|台账|分析|监控|大屏)/u;

// A tail that describes what one page holds rather than naming its siblings. 「- 设置页面
// （/settings/）：包含SMTP配置、警报配置、应用设置和提醒历史」 is one page with four things
// on it, and reading it as a group cost that page its stated route.
const CONTENTS_LEAD = /^(?:包含|包括|含有|提供|支持|设有|展示|显示|用于)/u;

function groupedPages(line) {
  const [head, tail] = splitLabel(line);
  const group = cleanLabel(head);
  if (tail === '' || !isPageLabel(group)) return null;
  // A head that states its own URL is a page, whatever its tail lists.
  if (routeOf(line)) return null;
  if (CONTENTS_LEAD.test(tail.trim())) return null;
  const items = splitOutsideBrackets(tail.replace(/[。．.]\s*$/u, ''), '、，,;；')
    .map(item => cleanLabel(item))
    .filter(item => item !== '' && isPageLabel(item));
  if (items.length < 2) return null;
  const surfaces = items.filter(item => SURFACE_WORD.test(item)).length;
  return surfaces * 2 > items.length ? { group, items } : null;
}

/** The items, when the line announces itself as an enumeration of pages. Otherwise none. */
function enumeratedPages(line) {
  const [head, tail] = splitLabel(line);
  // Form 1: the lead-in ends in a page noun and says it is about to list them.
  const announced = PAGE_NOUN.test(head) && ENUMERATION_LEAD.test(head) && tail !== '';
  const body = announced ? tail : line;
  // Form 2: the sentence closes with `<count> 个 … 页面`.
  if (!announced && !TRAILING_COUNT.test(body.replace(/[。．.]\s*$/u, '').trim())) return [];
  const items = splitOutsideBrackets(body.replace(/[。．.]\s*$/u, ''), '、，,;；')
    .flatMap(item => item.split(/和|及|与/u))
    .map((item, index) => cleanLabel(
      (index === 0 ? item.replace(LEADING_VERB, '') : item).replace(TRAILING_COUNT, ''),
    ))
    .filter(item => isPageLabel(item));
  return items.length >= ENUMERATION_MINIMUM ? items : [];
}

/**
 * Every page the request lists, in document order, deduplicated by label.
 *
 * `{ label, route, group, kind, source }` — `kind` is the canonical surface the page names
 * out loud, read with `surface-kind.mjs`'s own vocabulary so there is one list of the words
 * that mean 仪表盘 rather than two. The title is asked first and the whole bullet second:
 * 「主页（/）：显示仪表盘摘要」 names the shape in its description rather than in its name,
 * and `surface-kind` will hold the delivered product to it either way. `group` comes only
 * from indentation under a bullet that states no content of its own: that shape is
 * unambiguous, and a bold line above a list is not (a request whose §7 opens `**页面列表**`
 * would ship 「页面列表」 as a sidebar group).
 */
export function prdProsePages(text) {
  const pages = [];
  const seen = new Set();
  const push = (label, { route = null, group = null, statement = '', source }) => {
    const clean = cleanLabel(label);
    if (!isPageLabel(clean) || seen.has(clean)) return;
    seen.add(clean);
    // The title gets the single-record vocabulary; the surrounding sentence does not.
    // 「销售管理:销售添加、销售列表、销售详情、销售编辑…」 is a module's operation list, and
    // the module page is not a detail page because 详情 appears among its verbs — measured
    // 0/2 on the statement side against 111/111 on the title side. See `SINGLE_RECORD_KINDS`.
    //
    // The per-record-address claim is read from the raw text rather than the cleaned title,
    // because `cleanLabel` strips the very parenthesis that carries it:
    // 「个人纪念馆页（公共，每个逝者一个独立 URL）」 -> 「个人纪念馆页」. It is checked before
    // the title vocabulary because it is the more specific statement of the two — a page that
    // says both is still one page per record.
    const perRecord = PER_RECORD_ADDRESS.test(String(label ?? ''))
      || PER_RECORD_ADDRESS.test(String(statement ?? ''));
    const kind = (perRecord ? 'Detail' : null)
      ?? surfaceKindsNamed(clean, { singleRecord: true })[0]
      ?? surfaceKindsNamed(statement)[0]
      ?? null;
    pages.push({ label: clean, route, group, kind, qualified: isQualifiedPage(clean), source });
  };

  for (const [source, heading] of [['ia', IA_HEADING], ['modules', MODULE_HEADING]]) {
    const lines = sectionByHeading(text, heading);
    // A bullet with no content of its own, whose children are indented under it, is a
    // grouping — `- **移动端**：` over five destinations. Held per indent level so a list
    // that returns to the outer level leaves the group behind.
    let group = null;
    let groupIndent = -1;
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      if (line.trim() === '' || line.trim().startsWith('|')) continue;
      const subheading = SUBHEADING.exec(line);
      if (subheading) {
        group = null;
        groupIndent = -1;
        push(subheading[2], { source });
        continue;
      }
      const bullet = BULLET.exec(line);
      if (!bullet) {
        // A bare line in a page section is prose unless it enumerates. `**公共区域**` and
        // the rest of the bold separators land here and reset the grouping, which is what
        // they mean.
        group = null;
        groupIndent = -1;
        for (const label of enumeratedPages(line.trim())) push(label, { source });
        continue;
      }
      const indent = bullet[1].length;
      if (indent <= groupIndent) { group = null; groupIndent = -1; }
      const [head, tail] = splitLabel(bullet[2]);
      const label = cleanLabel(head);
      if (tail === '' && !/[（(]/u.test(head)) {
        // Nothing after the colon and nothing routed: a heading for whatever indents under
        // it — but only if something does. `- 通知` on its own is a page.
        const next = lines.slice(index + 1).find(candidate => BULLET.test(candidate));
        if (next && (BULLET.exec(next)?.[1].length ?? 0) > indent && isPageLabel(label)) {
          group = label;
          groupIndent = indent;
          continue;
        }
      }
      // The tail may enumerate rather than describe — `应用包含以下UI页面：A、B、C`.
      const enumerated = enumeratedPages(bullet[2]);
      if (enumerated.length > 0) {
        for (const item of enumerated) push(item, { group, source });
        continue;
      }
      // …or enumerate its own module's pages, with the module as their heading.
      const grouped = groupedPages(bullet[2]);
      if (grouped) {
        for (const item of grouped.items) push(item, { group: grouped.group, source });
        continue;
      }
      push(label, { route: routeOf(bullet[2]), group, statement: bullet[2], source });
    }
  }
  return pages;
}
