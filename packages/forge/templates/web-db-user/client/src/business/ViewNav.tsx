// Navigation over the Views this actor can reach.
//
// Unstyled, and in `App.tsx` from the first scaffold. Both are deliberate. Browser QA
// checks, on every route and for every role, that each View the role may see is
// reachable through a visible `data-view-target` -- a product whose routes exist but
// whose pages link to one another ad hoc fails `role-navigation-mismatch` with an
// empty `actual`, which is what a scaffold with no navigation at all produces.
//
// So it ships bare rather than absent: a list of links with no layout opinion, in a
// file the author owns. Restyle it, wrap it in a sidebar, replace it with something
// else entirely -- keep a visible destination per reachable View, and if it collapses
// behind a menu, put `data-navigation-toggle="true"` on the control that opens it,
// because that is the only marker QA will open a collapsed navigation through.
//
// A floor is not a navigation. Past `LARGE_NAVIGATION` destinations a row of
// undifferentiated links is the wrong answer however it is styled, and this file
// shipped verbatim is how a sixteen-View product delivered a header with sixteen
// links in it, admin surfaces among them. Group it, drawer it, search it -- QA asks
// that every destination stay reachable, never that they stay flat.

import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CONTRACT } from './localized-contract';
import type { NavigationContract } from './types';
import { useActor } from './actor';
import { ViewLink } from './markers';
import {
  audienceGroups, fitFromTops, fitFromWidths, navCountText, navOverflow, navSections,
  onFontsSettled,
} from './nav-fit';

// Same floor as the persona control, for the same reason: browser QA measures every
// interactive control, and a bare `<a>` in a nav is one.
//
// `whitespace-nowrap` is part of the floor, not a style opinion: without it, a nav this
// close to `LARGE_NAVIGATION` squeezes its last flex child down toward zero width before
// it squeezes anything else, and CJK text wraps at any character with nowhere else to
// break. A generated dealer-management app never restyled this file at all -- the whole
// component still opens with "Unstyled... Restyle it" above -- and its own overflow
// toggle, "更多 1", rendered as 更 / 1 / 多 stacked on three lines, unreadable, because
// nothing here ever told the browser not to wrap it. Unstyled is the floor this file
// promises; wrapped one character at a time is a different, worse thing than unstyled.
const TOUCH_FLOOR = 'inline-flex items-center min-h-11 px-3 whitespace-nowrap';

// The count line above the nav is the one piece of this file's own output that carries
// no className at all, so it gets the same guarantee inline rather than going unstyled
// into the same failure the button above was just given a floor against.
//
// A bare `<p>` inherits whatever font-size and weight its ancestors declare, and a
// sidebar shell is exactly the place a heading-level style sits one or two levels up --
// meant for a section title, not for this line. A recorded run's sidebar rendered "共 19
// 个页面" the same size and weight as the page title above it, colliding into "工作台"
// directly below with no room between them: legible only as a layout bug, on a line
// whose entire purpose is being a small aside next to the real navigation. `text-sm
// text-muted-foreground` are baseline tokens every generated app defines regardless of
// which industry pack or visual theme is compiled (`index.css`'s own `--muted-foreground`,
// already this codebase's idiom for a caption line -- see `ErrorBoundary.tsx`), so the
// floor holds without depending on anything pack-specific ever being authored.
//
// 和下面那行分组标题同一件事,而这一处是**第二个**调用点:改完分组标题之后,这条计数行
// 仍旧穿着页面的 muted 画在深色导轨上 —— 实测 `rgb(105,109,109)` 落在 `rgb(23,28,26)` 上
// 是 **3.29:1**,比修之前还低,因为 `--muted-foreground` 刚被加了对着**浅色** `--muted` 底
// 的地板,而这一行的底是深的。一个全局前景色对着一块底求解,就会在另一块底上更糟。
//
// 所以规则不是「把 muted 调暗」,是「画在导轨上的字读导轨的 token」。`--business-rail-muted`
// 是对着导轨解出来的(实测同一产物 `#8fa3a3`),回退保留页面 token,没编译主题的 app 不变。
const COUNT_FLOOR = 'text-sm whitespace-nowrap '
  + 'text-[var(--business-rail-muted,var(--muted-foreground))]';
// A group heading is a label over the links, never a link and never as loud as one.
// Smaller than `COUNT_FLOOR`'s `text-sm` on purpose: eleven headings down a rail set at
// link size read as eleven more destinations. The top padding is what separates one
// group from the previous group's last link; `first:pt-0` keeps the rail from opening
// with a gap.
//
// 颜色读的是**导轨自己的**弱化色,不是页面的。`--muted-foreground` 是对着浅色页面解出来的,
// 而这行字画在深色导轨上 —— `design-system.ts` 里那段注释逐字写着这件事:「a dark rail
// wearing the page's `--muted-foreground` is a dark box with unreadable writing in it」。
// `compile-theme.mjs` 的 `deriveRailPalette` 早就把 `--business-rail-muted` 对着导轨解好了
// (实测一份产物:导轨 `#171c1c`、rail-muted `#8fa3a3`、页面 muted `#6c7171`),
// `design-system.ts` 的 `RAIL_MUTED_TEXT` 也一直在读它 —— 只有这一行没跟上。
//
// 代价是量出来的:页面 muted 落在导轨上是 **3.48:1**,14px 正文,不到 WCAG AA 的 4.5。
// 而这行是分组标题,每一个声明了 `navigation[].group` 的产品、每一个视图上都有它,
// 于是它在每一页各贡献一条 belowAA。回退仍留着页面 token:没有编译主题的 app 逐字符不变。
const NAV_GROUP_HEADING = 'px-3 pt-4 pb-1 first:pt-0 text-xs font-medium uppercase tracking-wide '
  + 'text-[var(--business-rail-muted,var(--muted-foreground))]';

// The panel the overflow toggle opens, and the width this file positions it at.
//
// It used to open nothing: 「更多 N」 set `expanded` and the hidden destinations were
// appended to the row itself, which is the row that had just been measured as too narrow
// to hold them. On the wrapping desktop header that turned one row into three; on the
// `flex-nowrap overflow-x-auto` row the shell uses below `lg` it turned a scrollbar into
// a longer scrollbar. Reported on a delivered 18-View blog console as 「这样太难看了」,
// with the ask that the overflow go into a dropdown -- which is also what makes the count
// line stop occupying the header: it is the panel's own first line now, and the header at
// rest is the product's name and the destinations that fit.
//
// `position: fixed`, placed from the toggle's own `getBoundingClientRect()`, because the
// nav it hangs off is an overflow container below `lg` and an absolutely positioned child
// of a scroll box is clipped by it. Fixed is the one position that is not: it needs no
// `relative` ancestor, so this keeps working in a shell that never restyled anything --
// which is the shell this file promises to work in.
//
// A literal width rather than `w-fit`, because the placement arithmetic has to know it
// before layout runs, and a menu whose left edge moves with its longest label is worse
// than one that does not.
const MENU_WIDTH = 240;
const MENU_EDGE = 8;
const MENU_FLOOR = 'z-50 overflow-y-auto overscroll-contain rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md';
// No `display` utility on the panel above, deliberately: the closed panel is hidden with
// the `hidden` attribute so it stays in the DOM (browser QA opens a collapsed navigation
// through `data-navigation-toggle` and can only click it when the thing behind it exists
// to be found), and Tailwind's preflight `[hidden] { display: none }` is an attribute
// selector that any `display` utility class outranks. A `flex` here would leave the
// closed menu on screen.
const MENU_ITEM_FLOOR = 'flex w-full items-center min-h-11 rounded-md px-3 text-sm hover:bg-accent hover:text-accent-foreground';

// The count QA starts asking for. Above it, a navigation has to say how big it is.
//
// This is a count, and the real constraint is pixel width -- the two agree only by luck.
// A 12-entry contract (`稽核與報表`, `內容與政策`, ten more of the same length) rendered flat,
// no toggle, because `reachable.length > LARGE_NAVIGATION` reads 12 as "still fine" and
// this was exactly 12: the twelfth destination is the one this floor exists to catch, not
// the thirteenth. Restyled into a plain `flex` row sharing header space with a brand mark
// and a role switcher, twelve CJK labels at roughly 90-100px apiece need close to 1,200px
// on their own -- more than the row had left after the rest of the header, on an ordinary
// desktop viewport. Short English labels can crowd more destinations into the same space
// than long CJK ones before the row actually runs out of room, so `LARGE_NAVIGATION` is a
// floor calibrated on count alone and not a guarantee at any given count -- verify the
// rendered result at the product's real width once real labels are in it, the same way
// `design-pass.md`'s "first viewport is one composition" already asks for the hero.
const LARGE_NAVIGATION = 12;

// The floor below used to be `zh ? Chinese : English`, which is the same shape as the
// bug traced through `design-image-prompt.mjs` in the same session: one language named
// outright, every other one collapsed into a single fallback that is not its own
// language either. A medical-lab product for Iraq declared `locale: ar-SA`, its page
// bodies rendered correctly in Arabic, and this file's own count line and overflow
// toggle still read "14 destinations" / "More 2" -- English, in an Arabic product,
// because English was the only alternative this file knew.
//
// These entries are not authored here: they are the `ar`/`de`/`es`/`fr`/`it`/`ja`/`ko`/
// `pt`/`tr` entries of `SHELL_CHROME_COPY` in
// `assets/manus-web-dev/scripts/generation-locale.mjs`, copied rather than imported --
// this file ships into the browser bundle of every generated app and that one is a
// build-time Node script, so the words travel but the dependency cannot. Copied
// verbatim, including the noun ("features" where this file means "destinations"):
// reworking the wording without the ability to verify the result in each language would
// trade a real translation already reviewed once in this codebase for a guessed one
// that has not been.
const NAV_COPY: Record<string, { countTemplate: string; showAll: string; showFewer: string }> = {
  ar: { countTemplate: 'عرض {visible} من {total} وظيفة', showAll: 'كل الوظائف', showFewer: 'عرض أقل' },
  de: { countTemplate: '{visible} von {total} Funktionen', showAll: 'Alle Funktionen', showFewer: 'Weniger anzeigen' },
  es: { countTemplate: 'Mostrando {visible} de {total} funciones', showAll: 'Todas las funciones', showFewer: 'Mostrar menos' },
  fr: { countTemplate: 'Affichage de {visible} sur {total} fonctions', showAll: 'Toutes les fonctions', showFewer: 'Afficher moins' },
  it: { countTemplate: 'Visualizzate {visible} di {total} funzioni', showAll: 'Tutte le funzioni', showFewer: 'Mostra meno' },
  ja: { countTemplate: '{total} 件中 {visible} 件を表示', showAll: 'すべての機能', showFewer: '折りたたむ' },
  ko: { countTemplate: '전체 {total}개 중 {visible}개 표시', showAll: '전체 기능', showFewer: '접기' },
  pt: { countTemplate: 'Exibindo {visible} de {total} funções', showAll: 'Todas as funções', showFewer: 'Mostrar menos' },
  tr: { countTemplate: '{total} işlevden {visible} tanesi gösteriliyor', showAll: 'Tüm işlevler', showFewer: 'Daha az göster' },
};

// 推导出来的那两个组的标题,语言表与 `NAV_COPY` 覆盖同一批 locale,英文是兜底。
//
// 只有两个词,而且它们说的是页面的**读者**是谁,不是页面的功能是什么 —— 「公开页面 / 管理页面」
// 而不是「前台 / 后台」:后一对是实现说法,读它的人里有一半从不进后台。
const PLANE_COPY: Record<string, { open: string; restricted: string }> = {
  ar: { open: 'الصفحات العامة', restricted: 'صفحات الإدارة' },
  de: { open: 'Öffentliche Seiten', restricted: 'Verwaltungsseiten' },
  es: { open: 'Páginas públicas', restricted: 'Páginas de administración' },
  fr: { open: 'Pages publiques', restricted: 'Pages d\'administration' },
  it: { open: 'Pagine pubbliche', restricted: 'Pagine di amministrazione' },
  ja: { open: '公開ページ', restricted: '管理ページ' },
  ko: { open: '공개 페이지', restricted: '관리 페이지' },
  pt: { open: 'Páginas públicas', restricted: 'Páginas de administração' },
  tr: { open: 'Herkese açık sayfalar', restricted: 'Yönetim sayfaları' },
  zh: { open: '公开页面', restricted: '管理页面' },
};
const PLANE_LABELS = PLANE_COPY[String(CONTRACT.locale ?? '').split(/[-_]/u)[0].toLowerCase()]
  ?? { open: 'Public pages', restricted: 'Admin pages' };

// `collapse` and `filter` are both opt-in and both default to exactly what this file
// did before they existed.
//
// `collapse={false}` is for a shell that has already solved the problem the collapse
// exists for. The overflow toggle answers "a row cannot hold thirty links" — true of a
// header, false of a sidebar column that scrolls, where hiding 47 of 59 destinations
// behind 更多 47 is strictly worse than letting the reader scroll to them. The count
// line stays either way: `navigation-shape.mjs` asks a large navigation to say how big
// it is regardless of whether anything is hidden, and that is still the reader's
// question.
//
// `filter` is the search half of the same file's own advice ("Group it, drawer it,
// search it"). The query lives in the caller — a sidebar owns its search box, its
// placeholder and its own locale copy — and the matching lives here, because which
// destinations exist for this role is this component's question and not the caller's.
// The one rule for "may this role open this View", exported because two places need it
// and they were answering it differently.
//
// `ViewNav` computed it inline; a route had no gate at all, so an integrator who needed
// one reached for the obvious name — `actor.visibleViewIds` — and gated every route on
// it. That list is **additive**: `visibleViewIdsForActor` returns only the Views an
// explicit `visibility` rule grants with `effect: {view, visible: true}`, and measured
// across the corpus **87 of 416 packs (21%) declare one at all**, so for the other 79% it
// is empty for every role including the administrator. The result was a console where
// every page read 「无权访问」 and the navigation beside it still listed them — reported
// from a delivered lab product, on a role the contract grants `read`.
//
// The comment this file already carried named that trap ("Filtering by the first emptied
// the navigation entirely") and it was three files away from where the gate got written.
// So the rule moves here, exported, and `ViewRenderer` calls the same function: navigation
// and routing now disagree only if this function is wrong, rather than by construction.
//
// The rule itself, in order:
//   1. an explicit visibility grant wins — that is what the additive list is *for*;
//   2. otherwise the navigation entry's own `roles`, when it declares any;
//   3. and *any* grant the role holds on one of the View's entities.
// A role with no `entityPermissions` at all is unrestricted (`access: "*"`), and a View
// that names no entity is chrome, not a record surface — both reachable.
//
// Step 3 was `read === true` and that hid the one page a consumer product exists for.
//
// A submission surface is `read: false, create: true` by design — a visitor may lodge a
// booking, an enquiry, a signing request, and must not browse everyone else's. That is
// not an edge case: **159 of 416 packs (38%) declare at least one such role/entity pair,
// 260 pairs in all** — `toc-experience-booking-marketplace`'s visitor × booking request,
// `signflow-document-signing-portal`'s visitor × lead. Every one of them routed to
// 「无权访问」 for the exact role the form was built for. Reproduced with a browser on
// `toc/toc-book-stay-pet-boarding`: the visitor landed on the home page, clicked
// 预约宠物寄养, and got the denial.
//
// `FormView` already had this right and said so in a comment — it deliberately does not
// wrap itself in `<ReadGate>`, because `canCreate` is a submission page's real question.
// The gate in front of it disagreed, so the component's own fix could never be reached.
// Route on *any* grant and let each surface ask its own narrower question: `FormView`
// checks `canCreate`, `EntityListView` still gates reads behind `<ReadGate>`, so a
// create-only role reaching a List surface is still refused there — by the component
// that knows what it is showing, rather than by a router that cannot tell a form from a
// table.
//
// A grant is `true` or an owner-scope expression string (`"record.ownerId == user.id"`),
// and `=== true` silently read every scoped grant as a denial too.
export function viewReachableBy(
  viewId: string,
  role: string,
  entryRoles?: readonly string[],
  explicitlyVisible: readonly string[] = [],
): boolean {
  if (explicitlyVisible.includes(viewId)) return true;
  if (entryRoles && entryRoles.length > 0 && !entryRoles.includes(role)) return false;
  const permissions = CONTRACT.roles.find(declared => declared.id === role)?.entityPermissions;
  if (!permissions || Object.keys(permissions).length === 0) return true;
  const view = CONTRACT.views.find(candidate => candidate.id === viewId);
  const entities = view?.entities;
  if (!entities || entities.length === 0) return true;
  const granted = (grant: unknown) => grant === true
    || (typeof grant === 'string' && grant.trim() !== '');
  // An EntityForm is the create operation itself. Letting a read-only or update-only
  // role into it produces a navigation destination whose body can only refuse or render
  // nothing; the contract-derived browser projection has always treated this kind as
  // `create`-only for that reason. Other structures can expose a read result and, for a
  // create-only role, the create-form fallback, so they keep the wider capability set.
  if (view?.archetype === 'EntityForm') {
    return entities.some(entity => granted(permissions[entity]?.create));
  }
  // A reading surface is reached by a role that may read it. The create-form fallback --
  // a create-only role admitted to a list, which then draws the create form for it -- is
  // kept only where the product declared no form over that entity: it is the one door such
  // a role has there. Where an EntityForm exists the list is a reading surface and the
  // role is steered to the form instead. Measured on a delivered delivery platform whose
  // visitor may only register: with the fallback unconditional the visitor reached both
  // approval queues, `smoke` filed the registration made there as 「保存了但没有落库」
  // (the row existed; the visitor may not read it back) and `judge --url` filed two
  // majors for a page that rendered no rows and no empty state.
  const formExistsFor = (entity: string) => CONTRACT.views.some(candidate =>
    candidate.archetype === 'EntityForm' && (candidate.entities ?? []).includes(entity));
  return entities.some(entity => {
    const grants = permissions[entity];
    if (!grants) return false;
    if (granted(grants.read)) return true;
    return (['create', 'update', 'delete'] as const).some(capability => granted(grants[capability]))
      && !formExistsFor(entity);
  });
}

// 一个产品的公开面,以及它到底有没有公开面这回事。
//
// 起因是一份交付的纪念馆产品的验收,一条评语点了两样东西:「管理侧栏无公共/管理分组标题,
// 快照显示共 16 个页面」,以及「公开纪念页还显示状态工作流和全体逝者切换器,角色与数据范围
// 层级不够清楚」。两样都不是画错了 —— 在控制台里它们都对 —— 而是产品的两层没有在任何地方
// 被表示出来:渲染器过去只问「当前这个人够不够得着这一页」,从来没问过「这一页公众读不读得到」。
//
// 判断读的是 `CONTRACT.defaultRole` 而不是当前登录者,这一点和 `toc-landing-view.tsx` 里
// 那个 `consumerReaches` 的理由相同:一个产品提供什么是产品的属性。运营者打开公开页,
// 应该看见访客看见的那一页,而不是另一页。
//
// 走 `viewReachableBy` 而不是只读导航条目的 `roles`,是因为完整的规则不止那一条:一个条目
// 可以不声明任何角色(于是「谁都能进」),而它的实体默认角色根本读不到。只看名单会把这种页
// 判成公开的。
function reachableByDefaultRole(viewId: string): boolean {
  return viewReachableBy(viewId, CONTRACT.defaultRole ?? '', navigationRolesFor(viewId));
}

// 缺了这一问,整条规则会在纯控制台产品上反噬。
//
// 一个 ToB 后台的 `defaultRole` 就是运营者本人,于是每一页都「公众可读」,凡是挂在
// `isPublicSurface` 上的抑制会在**所有**页面生效 —— 那不是修好泄漏,那是把产品的主干删掉。
// 只有当至少存在一个默认角色够不着的页面时,「公开」才有对立面,才谈得上有东西漏出去。
//
// 契约是静态导入的,一次生成的应用里这个答案不会变,所以算一次即可。
let restrictedPlane: boolean | null = null;
export function hasRestrictedPlane(): boolean {
  if (restrictedPlane === null) {
    restrictedPlane = CONTRACT.navigation.some(entry => !reachableByDefaultRole(entry.view));
  }
  return restrictedPlane;
}

/** 这一页要不要按公开面来画:产品分了层,且这一页落在公众那一侧。 */
export function isPublicSurface(viewId: string): boolean {
  return hasRestrictedPlane() && reachableByDefaultRole(viewId);
}

// The navigation entry's declared roles for a View, when the contract has one. A View
// with no entry is not in the navigation and carries no per-entry role list of its own.
export function navigationRolesFor(viewId: string): readonly string[] | undefined {
  return CONTRACT.navigation.find(entry => entry.view === viewId)?.roles;
}

// How many destinations the row can actually hold, measured.
//
// `LARGE_NAVIGATION` decides *whether* to collapse and its own comment concedes it
// cannot decide *how far*: "this is a count, and the real constraint is pixel width --
// the two agree only by luck". They did not agree. Measured on a generated coffee
// product with 18 reachable Views, at both 1280 and 1440:
//
//     nav slot          636px      (the header is `max-w-6xl`-capped, so this is the
//                                   same 636px at every desktop width above 1152)
//     12 links + toggle 1202px     natural, `whitespace-nowrap`, CJK labels
//
// 1.89x, which is two rows, which is the cramped double-row header in the delivered
// screenshot. The collapse fired correctly and then handed the row a payload it still
// could not fit, because twelve is a number and the row is a width. No count works
// here: the same twelve labels in English fit, and thirteen 4-character CJK ones do
// not, so the constant was never going to be right for both.
//
// So the row is asked. `offsetTop` says which children ended up on the first line;
// everything past it is what the toggle takes. This only ever narrows what the count
// floor already chose -- a navigation under `LARGE_NAVIGATION` never enters here, and
// one whose twelve links do fit measures no wrap and changes nothing.
//
// Wrapping mode only, from the row's own computed `flex-wrap`. The shipped shell runs
// this component two different ways: a wrapping row from `lg` up, and below that a
// `flex-nowrap overflow-x-auto` row that deliberately shows *every* destination and
// scrolls -- 44% of a phone's first screen was navigation before that, and hiding
// two thirds of a scrolling row behind a toggle would undo it. `flex-wrap` is the
// shell telling this hook which of the two it is, without a prop that could disagree
// with the class that actually laid the row out.
function useMeasuredFit(navRef: { current: HTMLElement | null }, active: boolean) {
  const [fit, setFit] = useState<number | null>(null);
  const width = useRef<number | null>(null);
  // The webfont subscription is the one thing here that must not be re-established per
  // render, and putting it in the effect below did exactly that. `document.fonts.ready` is
  // a promise that stays resolved: every new subscriber is told "settled" on the next
  // microtask, whether or not a face actually swapped. Each telling reset the row, which
  // rendered, which re-subscribed, which was told again. The chain has no fixed point --
  // on the delivered page it re-measured about 5,900 times a second, for as long as the tab
  // was open, while looking entirely correct in a screenshot and in a font-swap A/B.
  //
  // So it is mounted once, and it counts rather than re-arms. `fontEpoch` advances only on
  // a real font lifecycle -- the first settle, and every `loadingdone` after it -- and a
  // re-render subscribes to nothing.
  const [fontEpoch, setFontEpoch] = useState(0);
  useEffect(
    () => onFontsSettled(typeof document === 'undefined' ? null : document.fonts,
      () => setFontEpoch(epoch => epoch + 1)),
    [],
  );
  const measuredEpoch = useRef(fontEpoch);
  // No dependency array: it has to re-measure after the render its own `setFit` caused,
  // because narrowing the row relabels the toggle ("更多 6" -> "更多 12") and the wider
  // label can wrap in turn. `fit` only ever decreases within one width and is bounded
  // below by 1, so the sequence terminates -- at most `LARGE_NAVIGATION` passes.
  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav || !active) return undefined;
    const measure = () => {
      const style = getComputedStyle(nav);
      // Only a flex row is measured, and which of the two measurements it gets is the
      // row's own `flex-wrap` -- the shell telling this hook how it laid the row out,
      // without a prop that could disagree with the class that did it. Anything else
      // (the bare, unstyled `<nav>` the first scaffold ships, a grid, a block that lets
      // its inline links reflow) is left alone: neither measurement describes it, and
      // guessing produced a collapse on a row that was never in trouble.
      const flexRow = style.display === 'flex' || style.display === 'inline-flex';
      if (!flexRow) {
        setFit(current => (current === null ? current : null));
        return;
      }
      const children = Array.from(nav.children) as HTMLElement[];
      // Whether the row is currently carrying a toggle is a question about the DOM, not an
      // assumption: no count gates the measurement any more, so the first pass on any row
      // runs before a toggle exists and the second has to see the one it caused.
      const hasToggle = children[children.length - 1]?.hasAttribute('data-navigation-toggle') ?? false;
      // A wrap and a scroll are not the same evidence, so they do not get the same answer.
      // A row that wrapped is broken at any length -- eight long CJK labels in a 636px
      // header wrap exactly as twelve do -- so no count gates the measurement any more.
      //
      // A `flex-nowrap overflow-x-auto` row is a different question. It is measured the
      // only way it can be, by width, but the answer no longer collapses it: below `lg`
      // the shell shows every destination and scrolls sideways, and hiding two thirds of
      // that behind a toggle is the thing the scroll was chosen instead of. `wrapping` is
      // what carries that to the collapse decision below.
      const wraps = style.flexWrap === 'wrap';
      const next = wraps
        ? fitFromTops(children.map(child => child.offsetTop), hasToggle)
        : fitFromWidths(
          children.map(child => child.offsetWidth),
          Number.parseFloat(style.columnGap) || 0,
          nav.clientWidth,
          hasToggle,
        );
      if (next === null) return;
      setFit(current => (current === null || next < current ? next : current));
    };
    // A swap invalidates the whole previous answer rather than narrowing it: the real face
    // can be wider than the fallback *or* narrower, and `measure` only ever narrows within
    // a pass. So the answer is discarded and the render that discarding causes measures the
    // full row. With no answer to discard the row is already whole, and this pass measures
    // it directly. Either way the epoch is consumed here, so it costs at most two passes
    // per real font event and nothing at all per render.
    if (measuredEpoch.current !== fontEpoch) {
      measuredEpoch.current = fontEpoch;
      width.current = null;
      if (fit !== null) {
        setFit(null);
        return undefined;
      }
    }
    measure();
    // The container's width, not the nav's own box. Narrowing the row changes the nav's
    // *height*, and an observer watching that would see its own effect, reset, re-wrap
    // and reset again forever. Width is what the answer depends on and the one thing
    // this hook cannot change, so a callback that arrives at the same width is ignored.
    const box = nav.parentElement ?? nav;
    const observer = new ResizeObserver(entries => {
      const next = Math.round(entries[0]?.contentRect.width ?? 0);
      if (next === width.current) return;
      width.current = next;
      setFit(null);
    });
    observer.observe(box);
    return () => observer.disconnect();
  });
  return { fit };
}

export function ViewNav({ className, linkClassName, collapse = true, countPlacement = 'before', filter, viewIds, renderLabel, plane, planeRole }: {
  className?: string;
  linkClassName?: string;
  collapse?: boolean;
  // 只列这一层的目的地。
  //
  // 一个产品同时有店面和后台时,两个外壳画的是同一份导航 —— 权限上没错(运营者当然读得了公共
  // 页),分组上是错的:管理侧栏于是把公共页和管理页一起列出来。一份交付的纪念门户被验收记在
  // 信息架构上:「公共导航拆成大量实体 CRUD 页面，管理侧栏又混入公共入口」。
  //
  // 判据就是 `audienceGroups` 用来分组的那一个,不是第二套 —— 「默认角色读不读得到」。所以
  // 这里不是新增一层猜测,是把已经算出来的那条线用在过滤上,而不只是用在标题上。
  //
  // 缺省不过滤:单壳产品里两层都在同一个导航里,这一条不该动它们。只有生成器知道自己画的是不
  // 是双壳,所以由它来传。
  plane?: 'open' | 'restricted';
  /** The role whose reachability defines the public side of a dual-shell product. */
  planeRole?: string;
  // Which side of the navigation the count line lands on when nothing is collapsed.
  //
  // `'before'` is what this file has always done and is right for a header row: the line
  // explains what 「更多 N」 folded away, so it belongs above the row it describes. A
  // sidebar that passes `collapse={false}` folds nothing — every destination is listed and
  // the column scrolls — so the same line arrives as an aside about a collapse that is not
  // happening, sitting in the first place the reader looks. `'end'` puts it after the list.
  //
  // Placement only. The element, its `data-navigation-total`, its `aria-live` and its text
  // are unchanged, because browser QA requires a *visible* element carrying that attribute
  // whose text contains the number (`browser-qa-collector.mjs`'s
  // `navigationCountProjectionFailure`), and that requirement is not about where it sits.
  //
  // A caller cannot do this with CSS `order` from outside: measured on a real 24-destination
  // rail, `[&>p[data-navigation-total]]:order-last` reported `order: 9999` in computed style
  // and still left the element at the top of the scrolled content — at rest a `sticky
  // bottom-0` hid that by pinning it to the scrollport edge, and scrolling to the end of the
  // list made it vanish upward instead of sitting at the end.
  countPlacement?: 'before' | 'end';
  filter?: string;
  /** An explicit navigation subset, still filtered by the actor's permissions. */
  viewIds?: readonly string[];
  // What goes *inside* each link. `className` and `linkClassName` reach the box; nothing
  // reached the contents, so a caller could style a destination and not put an icon in
  // it. Same opt-in shape as `collapse`/`filter` above: absent, every link renders the
  // label exactly as it always did.
  renderLabel?: (entry: { view: string; label: string }) => ReactNode;
}) {
  const { role, visibleViewIds } = useActor();
  // Typed as the contract's own shape rather than inferred. A contract with no
  // navigation falls back to one entry per View, and an object literal written here
  // infers *without* whatever the contract has since gained -- `group` was added and the
  // union of the two branches silently lost it, so `entry.group` stopped compiling on
  // the branch that always had it. Naming the type makes the next optional field a
  // compile error here instead of a missing feature at runtime.
  const entries: readonly NavigationContract[] = CONTRACT.navigation.length > 0
    ? CONTRACT.navigation
    : CONTRACT.views.map(view => ({ view: view.id, label: view.title, roles: [] }));
  // The contract's own per-entry role list, not the server's `visibleViewIds`. Those
  // are two different questions and only one of them is this one: `visibleViewIds`
  // returns the views an explicit *visibility rule* grants -- an additive list, empty
  // for the ordinary case -- while an entry with no `roles` is reachable by everyone.
  // Filtering by the first emptied the navigation entirely, which browser QA read as
  // every route being unreachable.
  //
  // The second filter is the role's own read grant on the View's entity. QA derives the
  // navigation it expects from `entityPermissions` -- "data-navigation-total is 59, but
  // the contract authorizes 24 navigation leaves" -- and this file only ever read the
  // per-entry `roles` list, which a contract that scopes by entity leaves empty. So the
  // moment a run answers `duplicateRoleProjections` by giving the personas different
  // grants, every role fails `role-navigation-count-mismatch` on a navigation that is
  // correct by the only rule this file knew about. A role with no `entityPermissions`
  // at all is unrestricted, which is what `access: "*"` means.
  //
  // `visibleViewIds` is passed here for the same reason `ViewRenderer` passes it: the two
  // call sites have to hand `viewReachableBy` the same facts or they answer differently by
  // construction, which is the defect this function was extracted to end. It is *additive*
  // — step 1 of the rule above — so a View an explicit `visibility` rule grants this role
  // now appears in the navigation as well as opening from the address bar, and nothing a
  // role could reach before stops being listed.
  // 契约没写组时,按「谁读得到」补上两个 —— 见 `nav-fit.ts` 的 `audienceGroups`。
  //
  // 在这里而不是在 `shown` 上:这份名单往下会分成行内的和溢出面板里的两半,两半各自
  // `navSections` 一次。补在分家之前,两个面上看到的是同一套标题;补在分家之后,同一个
  // 页面会在行里叫一个名字、在面板里叫另一个,或者一边有标题另一边没有。
  const planeAudienceReaches = (viewId: string) => viewReachableBy(
    viewId,
    planeRole ?? CONTRACT.defaultRole ?? '',
    navigationRolesFor(viewId),
  );
  const allReachable = entries.filter(entry =>
    (!viewIds || viewIds.includes(entry.view))
    && viewReachableBy(entry.view, role, entry.roles, visibleViewIds));
  const onPlane = allReachable.filter(entry =>
    // 过滤在分组之前:先决定这个外壳负责哪些目的地,再给它们起标题。反过来会让一个只剩一层的
    // 列表仍然顶着「公开 / 管理」两个标题里的一个。
    plane === undefined || planeAudienceReaches(entry.view) === (plane === 'open'));
  const reachable = audienceGroups(onPlane, planeAudienceReaches, PLANE_LABELS);
  // A staff member standing on the public side still needs one deliberate way into the
  // rooms they are authorized to use. Keep those destinations out of the flat consumer
  // row and put them behind the same “all navigation” control the measured-overflow path
  // already exposes. Visitors have no such entries, so their storefront is unchanged;
  // an administrator gets a compact management gateway rather than a mixed header.
  const otherPlane = plane !== undefined
    ? audienceGroups(
      allReachable.filter(entry => planeAudienceReaches(entry.view) !== (plane === 'open')),
      planeAudienceReaches,
      PLANE_LABELS,
    )
    : [];
  // Matched against the label the reader can actually see, and case-folded, so a Latin
  // query behaves and a CJK one — which has no case — is unaffected. An empty or absent
  // query is not a filter: `matching` is `reachable` itself, so nothing about the
  // no-search-box case changes.
  const query = String(filter ?? '').trim().toLowerCase();
  const matching = query
    ? reachable.filter(entry => String(entry.label ?? '').toLowerCase().includes(query))
    : reachable;
  const matchingOtherPlane = query
    ? otherPlane.filter(entry => String(entry.label ?? '').toLowerCase().includes(query))
    : otherPlane;
  const totalReachable = reachable.length + matchingOtherPlane.length;
  // The count QA reads off a large navigation, and both halves of it. The attribute is
  // one half; the other is that the element carrying it renders the number as text,
  // because the count exists for a reader looking at a navigation too big to take in.
  //
  // Carrying only the attribute is what this file used to do, and it failed every
  // product it applied to: `data-navigation-total` sat on a `<nav>` whose text is link
  // labels, the run met a mismatch whose own message said the numbers were equal, and
  // it settled on an `sr-only` span -- passing the string check, serving nobody. So the
  // floor renders a real count, on its own element, and the author writes the copy.
  // Above the floor the rest goes behind one control rather than into a longer row.
  //
  // A scaffold that ships thirty flat links is the shape QA refuses, and the author's
  // usual answer -- rewrite this file -- loses the count with it: a measured run wrote
  // `data-navigation-total={15}` by hand into `App.tsx` and failed every role, because
  // the number is per-role (admin 14, manager 13) and a literal cannot be two numbers.
  // So the floor ships the shape *and* the count, and there is nothing left to hand-write.
  const [expanded, setExpanded] = useState(false);
  const navRef = useRef<HTMLElement | null>(null);
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [anchor, setAnchor] = useState<{ left: number; top: number; maxHeight: number } | null>(null);
  // Measuring and collapsing are two different questions, and tying them together is what
  // let a twelve-destination row through. `> LARGE_NAVIGATION` gated the measurement, so
  // exactly twelve long CJK labels -- the case the floor's comment says it exists to catch
  // -- were never measured; they wrapped into the two-row header that shipped.
  //
  // The gate is gone entirely now, not lowered. Any count gate leaves the same hole one
  // number down: eight labels of `稽核與報表` length need roughly 760px and the header's
  // nav slot is 636px, so an eight-entry navigation wraps into two rows with no toggle
  // and nothing measures it. The earlier note here argued a lower floor would put a count
  // line on twelve-link English navs that were fine, and that was true of a *count* floor
  // -- `overflowing` was reading `total > floor`. It is not true of a measurement: a row
  // that fits measures `fit === total`, `navOverflow` returns `overflowing: false`, and
  // the count line is rendered under `overflowing`. The row that fits gets no chrome at
  // any length, and the row that does not gets a toggle at any length.
  //
  // `LARGE_NAVIGATION` still holds its other job, in `cap`: past twelve destinations a
  // flat row is the wrong shape even when the pixels allow it.
  // Not gated on `expanded`. The toggle opens a panel beside the row and no longer
  // pours the hidden destinations back into it, so the row is the same row open or
  // closed -- and stopping the measurement while the panel is open would have thrown
  // away the answer that decided what the panel holds.
  const measuring = collapse && !query;
  const { fit } = useMeasuredFit(navRef, measuring);
  const { overflowing, cap } = navOverflow(reachable.length, fit, LARGE_NAVIGATION);
  // Also what decides where the count line renders: a collapsed row is a row with a
  // panel, and the panel is what the line moved into. `collapse={false}` -- the sidebar
  // column, which scrolls instead of collapsing -- has neither, and keeps it where it was.
  // A row collapses because it does not fit, however it was laid out. `wrapping === false`
  // used to suppress this: below `lg` the shell sets `flex-nowrap overflow-x-auto`, and the
  // argument was that hiding two thirds of a phone header behind a toggle is the thing the
  // scroll was chosen instead of.
  //
  // That was written when the collapse was count-based -- twelve links and 「更多 N」, which
  // is indeed still a wall on a 390px phone. It is width-measured now (`fitFromWidths`), so
  // the same row collapses to *what fits* plus a toggle, which on a phone is two or three
  // destinations and a way to the rest. The shell's own comment beside those classes has
  // said so since («the scroll is now the fallback rather than the answer... the
  // destinations that do not fit go into the panel behind 「更多 N」 instead of off the right
  // edge»), and this guard is why it was not true: the two files disagreed and the stale
  // half won silently. Measured on the delivered 海淀法拍房 site at 390px — the row showed
  // its first few destinations, the rest sat off the right edge with no scrollbar, and no
  // toggle anywhere, reported as 「导航只显示前几项，也没有菜单入口」.
  //
  // The scroll classes stay exactly as they were measured, as the fallback the shell says
  // they are: before the first measurement, and on any row this hook declines to measure,
  // `fit` is `null`, nothing collapses, and every destination is still reachable by
  // dragging the row. `collapse={false}` — the sidebar column — is unaffected either way.
  const planeGateway = plane !== undefined && matchingOtherPlane.length > 0;
  const rowCollapsed = collapse && !query && overflowing;
  const collapsing = !query && (rowCollapsed || planeGateway);
  // The count floor first, the measured width second. `LARGE_NAVIGATION` still decides
  // that this navigation is too large to lay flat; the measurement decides how much of
  // it the row in front of the reader actually holds, and can only take away.
  const shown = rowCollapsed ? matching.slice(0, cap) : matching;
  // Thirty destinations in one flat column, and the reader's only way in is to read all
  // thirty. `assets/manus-web-dev/scripts/navigation-shape.mjs` names three things a
  // navigation past twelve owes its reader — a search input, a coverage count, and
  // grouped destinations — and this file shipped the first two. The third was missing
  // for a stated reason: `NavigationContract` carried no group, and clustering entity
  // names into groups would have been a guess presented as structure.
  //
  // So it is drawn only where the contract states one. A PRD that writes its own tree
  // (「宴会管理 > 宴会订单管理；报表中心 > 宴会预订明细；…」) compiles 55 of its 60 entries
  // into 11 groups; 69 of the corpus's 1,974 pack entries carry one; everything else has
  // no group and falls into one unheaded run, which is what this rendered before.
  //
  // Group order is first appearance, not alphabetical: the contract's order is the
  // request's own reading order, and re-sorting it would replace one authored structure
  // with another. An entry with no group keeps its position in that order rather than
  // being swept to the end — 首页 is the first entry of this document and the first link
  // of its shell, and a rule that pushed the ungrouped to the bottom would bury it under
  // eleven headings.
  //
  // Not applied to a collapsing row. A header navigation is measured against its own
  // width by `useMeasuredFit`, and inserting headings into that row changes what fits
  // while saying nothing a horizontal row can use.
  const sections = useMemo(
    () => (rowCollapsed ? [{ group: null as string | null, entries: shown }] : navSections(shown)),
    [rowCollapsed, shown],
  );
  // The other half of the same rule, and the half that was missing. Everything past the
  // measured cap goes into the panel, which is a *vertical list* -- the one shape a group
  // heading was designed for, and the shape the row above is not. The reasoning that kept
  // headings out of a collapsing row ("inserting headings into that row changes what fits
  // while saying nothing a horizontal row can use") is about the row and was applied to
  // both, so the destinations that ended up in the panel arrived with their structure
  // stripped -- on a large navigation, that is most of them.
  const overflowSections = useMemo(
    () => navSections([...matching.slice(shown.length), ...matchingOtherPlane]),
    [matching, matchingOtherPlane, shown],
  );
  const hidden = totalReachable - shown.length;
  const language = String(CONTRACT.locale ?? '').split(/[-_]/u)[0].toLowerCase();
  const zh = language === 'zh';
  const covered = NAV_COPY[language] ?? null;
  // Which sentence, given how many of the reachable destinations are actually on screen,
  // is arithmetic over two numbers and belongs beside the other two decisions this row
  // makes. It moved for the reason the rest of `nav-fit.ts` moved: a ratio that read
  // "17 of 17" in a `collapse={false}` sidebar was spelled correctly in every source
  // grep and still wrong, and only a test that runs the function can tell those apart.
  const countText = navCountText(totalReachable, shown.length, covered, zh);
  const showFewerText = zh ? '收起' : covered ? covered.showFewer : 'Show less';
  const showMoreText = zh ? `更多 ${hidden}` : covered ? `${covered.showAll} (${hidden})` : `More ${hidden}`;
  // Where the panel goes, from the control it hangs off, clamped to the viewport it is
  // positioned against. Its right edge lines up with the toggle's, which is the ordinary
  // shape for a menu at the end of a header row -- and it is arithmetic over the rect the
  // browser reports rather than a `right-0` class, so a right-to-left product places it
  // from wherever its own toggle actually ended up instead of against a physical edge that
  // is the wrong one there.
  //
  // Recomputed on resize and on any scroll, capture-phase, because a `position: fixed`
  // panel does not travel with the header the way an absolutely positioned one would --
  // a sticky header that moves, or the page scrolling under a static one, both move the
  // control out from under an already-placed menu.
  useLayoutEffect(() => {
    if (!expanded) return undefined;
    const place = () => {
      const button = toggleRef.current;
      if (!button) return;
      const rect = button.getBoundingClientRect();
      const left = Math.max(
        MENU_EDGE,
        Math.min(rect.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - MENU_EDGE),
      );
      const top = Math.min(rect.bottom + MENU_EDGE, Math.max(MENU_EDGE, window.innerHeight - MENU_EDGE));
      setAnchor({ left, top, maxHeight: Math.max(0, window.innerHeight - top - MENU_EDGE) });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [expanded]);
  // A menu that only closes through the button that opened it is a menu that stays open:
  // the reader's own way out is Escape, or clicking anywhere else. `pointerdown` in the
  // capture phase, so it closes before whatever was clicked underneath begins to react,
  // and following a destination closes it through `ViewLink`'s `onNavigate` below.
  useEffect(() => {
    if (!expanded) return undefined;
    const dismiss = (event: Event) => {
      const target = event.target as Node | null;
      if (target && (panelRef.current?.contains(target) || toggleRef.current?.contains(target))) return;
      setExpanded(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExpanded(false);
    };
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('keydown', escape);
    };
  }, [expanded]);
  // Both halves QA reads: the attribute, and the number rendered as text on the element
  // carrying it. The count exists for a reader looking at a navigation too big to take
  // in, so it is a sentence rather than a bare digit. One element, rendered in one of two
  // places -- inside the overflow panel when there is one, and inline when there is not.
  const countLine = (
    <p aria-live="polite" className={COUNT_FLOOR} data-navigation-total={totalReachable}>
      {countText}
    </p>
  );

  return (
    <>
      {overflowing && !collapsing && countPlacement === 'before' && countLine}
      <nav className={className} ref={navRef}>
        {/* `section.group` is unique among the *named* groups — the loop above merges an
            entry into the section already open for its group — and is `null` for every
            ungrouped run, of which there can be many: an ungrouped entry between two
            groups opens a run of its own rather than joining the previous one, which is
            what keeps the contract's declared order. Keyed on the group alone, every one
            of those runs claimed the same `''`. Measured on a delivered 60-destination
            console whose request groups 56 of them and leaves 首页, the two workbenches and
            the entity fallbacks loose: 39 duplicate-key errors in the browser console, one
            React reconciliation bug wearing 39 hats. The index disambiguates the runs and
            leaves a named group's key exactly what it was. */}
        {sections.map((section, index) => (
          <Fragment key={section.group ?? `ungrouped-${index}`}>
            {/* A heading only where the contract named one. `aria-hidden` and no
                `<h*>`: the destinations under it are the content, and a screen reader
                walking a nav wants links, not eleven headings interleaved with them. */}
            {section.group !== null && (
              <p aria-hidden="true" className={NAV_GROUP_HEADING}>{section.group}</p>
            )}
            {section.entries.map(entry => (
              <ViewLink key={entry.view} to={entry.view} className={linkClassName ?? TOUCH_FLOOR}>
                {renderLabel ? renderLabel({ view: entry.view, label: entry.label }) : entry.label}
              </ViewLink>
            ))}
          </Fragment>
        ))}
        {collapsing && (
          // `data-navigation-toggle` is the only marker QA opens a collapsed navigation
          // through, and `data-all-navigation-toggle` is the "show everything" control
          // it looks for beside it. One button is both: it opens the rest and it is the
          // way to everything.
          //
          // It is the nav's last child on purpose -- `useMeasuredFit` reads that to know
          // whether the row it is measuring is already carrying its own overflow control,
          // and reserves the room it needs. The panel is not a child of this element: the
          // row is a scroll box below `lg`, and a menu inside a scroll box is a menu you
          // have to scroll sideways to read.
          <button
            type="button"
            ref={toggleRef}
            data-navigation-toggle="true"
            data-all-navigation-toggle="true"
            aria-expanded={expanded}
            aria-haspopup="true"
            className={TOUCH_FLOOR}
            onClick={() => setExpanded(current => !current)}
          >
            {expanded ? showFewerText : showMoreText}
          </button>
        )}
      </nav>
      {overflowing && !collapsing && countPlacement === 'end' && countLine}
      {collapsing && (
        // Rendered whether or not it is open, and hidden with the `hidden` attribute
        // rather than by not existing. Browser QA finds the count element first and only
        // then looks for something to click: `page.locator('[data-navigation-total]')`
        // that matches nothing skips the toggle click entirely and reports the count as
        // missing. A menu that unmounts when closed -- which is what every popover
        // primitive does by default -- fails that audit while being perfectly usable by
        // a person, so this one stays in the DOM and goes `display: none`.
        // `role="navigation"`, and it is not decoration. This panel is a *sibling* of the
        // `<nav>` above -- deliberately, because the row is a horizontal scroll box below
        // `lg` and a menu inside one is a menu you scroll sideways to read -- and browser
        // QA's role audit reads navigation through
        // `nav [data-view-target], [role="navigation"] [data-view-target],
        // [data-result-selector-group="business-navigation"] [data-view-target]`.
        // A panel outside `<nav>` carrying none of those three matched nothing, so every
        // destination that overflowed into it was invisible to the audit even with the
        // panel open: measured on three bench lanes, `role-navigation-mismatch` for every
        // role whose entries overflowed, with `actual` equal to exactly the leading run
        // that fit the rail (admin 7 of 18, storeManager 6 of 10). The audit opens the
        // panel first -- `expandRoleNavigation` presses `data-all-navigation-toggle` --
        // so what was missing was never the click, only the marker.
        //
        // The landmark over `data-result-selector-group`: a second labelled navigation
        // landmark is valid ARIA and true about this element, and the collector's
        // selector-group scan skips anything inside `nav, [role="navigation"]` -- so this
        // also keeps a menu of links from being read as a filter chip group and clicked
        // through option by option.
        <div
          ref={panelRef}
          role="navigation"
          hidden={!expanded}
          aria-label={showMoreText}
          className={MENU_FLOOR}
          style={{
            position: 'fixed',
            width: MENU_WIDTH,
            left: anchor?.left ?? 0,
            top: anchor?.top ?? 0,
            maxHeight: anchor?.maxHeight,
          }}
        >
          <div className="px-3 py-2">{countLine}</div>
          {overflowSections.map((section, index) => (
            <Fragment key={section.group ?? `ungrouped-${index}`}>
              {/* Same heading as the rail's, same rule: drawn only where the contract
                  named a group, `aria-hidden` because the destinations under it are
                  already links a screen reader walks. */}
              {section.group !== null && (
                <p aria-hidden="true" className={NAV_GROUP_HEADING}>{section.group}</p>
              )}
              {section.entries.map(entry => (
                <ViewLink
                  key={entry.view}
                  to={entry.view}
                  className={MENU_ITEM_FLOOR}
                  onNavigate={() => setExpanded(false)}
                >
                  {/* `min-w-0` is what lets the ellipsis happen at all: a flex item's default
                      `min-width: auto` is its content, so an over-long label widens the row
                      instead of truncating and the panel grows a horizontal scrollbar. */}
                  <span className="min-w-0 flex-1 truncate">
                    {renderLabel ? renderLabel({ view: entry.view, label: entry.label }) : entry.label}
                  </span>
                </ViewLink>
              ))}
            </Fragment>
          ))}
        </div>
      )}
    </>
  );
}
