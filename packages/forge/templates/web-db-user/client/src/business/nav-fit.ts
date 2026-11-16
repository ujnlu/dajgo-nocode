// The two decisions behind the navigation row's collapse, in a file a test can run.
//
// `ViewNav.tsx` is TSX and node:test has no toolchain to compile it, so every rule in it
// has only ever been asserted as a regular expression over its source. That is enough to
// check a rule is *spelled* and cannot check it *decides* correctly, and the collapse had
// two defects a source-grep was structurally unable to see:
//
//   * Measurement was gated on `reachable.length > LARGE_NAVIGATION`, so a contract with
//     exactly twelve destinations -- the case the floor's own comment says it exists to
//     catch -- was never measured at all. Twelve long CJK labels need ~1,200px and the
//     row has 636px; they rendered flat, wrapped, two rows.
//   * The only re-measure trigger was a `ResizeObserver` on the container's width. A
//     webfont swapping in changes how wide the labels are and not how wide the box is,
//     so the row measured on the fallback face and kept that answer after the real face
//     made every label wider.
//
// Both are arithmetic over numbers the DOM reports. Splitting them out is what lets the
// tests hand those numbers in directly, so `tests/nav-fit.test.mjs` runs the real
// functions instead of reading the file they used to live in. `ViewNav.tsx` keeps every
// part that needs a browser: reading `offsetTop`, observing the box, holding the state.
//
// Plain TypeScript on purpose -- types only at the boundary, no React, no JSX -- which is
// what node's own type-stripping can load. This is the shape `hero-record.ts` already
// uses in the ToC fragments for the same reason.

/**
 * How many links the row can hold, from the vertical offset of each child.
 *
 * `tops` is every child of the nav in document order, as `offsetTop`; `hasToggle` says
 * whether the last of them is the "更多 N" button rather than a link. Returns `null` when
 * the row already fits -- meaning "nothing to take away", not "zero links fit".
 */
export function fitFromTops(tops: readonly number[], hasToggle: boolean): number | null {
  if (tops.length < 2) return null;
  const links = hasToggle ? tops.slice(0, -1) : tops;
  if (links.length === 0) return null;
  const top = tops[0];
  const onRow = links.filter(offset => offset === top).length;
  const toggleOnRow = hasToggle ? tops[tops.length - 1] === top : false;
  if (onRow === links.length && (!hasToggle || toggleOnRow)) return null;
  // The toggle has to stay on the row it opens: a "更多 12" that is itself on the second
  // line is a second line. When it is not rendered yet a slot is still reserved, because
  // returning a fit is exactly what causes it to render.
  const reserve = hasToggle && toggleOnRow ? 0 : 1;
  return Math.max(1, onRow - reserve);
}

/**
 * How many links the row can hold when it does not wrap, from the width of each child.
 *
 * `fitFromTops` above reads `offsetTop`, which only ever moves on a row that wraps. The
 * shipped consumer shell runs this component the other way below `lg` -- `flex-nowrap
 * overflow-x-auto` -- because wrapping a header that is too narrow turns it into a header
 * that is too tall (measured: 44% of a phone's first screen). Nothing wraps there, so
 * every child reports `offsetTop === 0`, `fitFromTops` returned `null`, and the row was
 * left to scroll sideways with 12 links and a 「更多 N」 button that was itself off the
 * right edge -- the one control that opens the rest, unreachable without first dragging
 * the row to find it.
 *
 * So the non-wrapping row is asked the same question by the only measurement it has:
 * widths against the box. `widths` is every child of the nav in document order, as
 * `offsetWidth`; `gap` is the row's computed `column-gap`; `available` is the nav's own
 * `clientWidth`, which is the *visible* width and not the scrollable one. `hasToggle`
 * says whether the last child is the toggle rather than a link, exactly as above.
 *
 * Returns `null` when everything already fits -- "nothing to take away". When it does not
 * fit, the toggle's own width comes out of the budget first, because a row whose overflow
 * control has itself overflowed is the failure this exists to end. While the toggle is not
 * rendered yet its width is not knowable and nothing is reserved; the pass after it appears
 * measures again and narrows, which terminates because the answer only ever decreases.
 */
export function fitFromWidths(
  widths: readonly number[],
  gap: number,
  available: number,
  hasToggle: boolean,
): number | null {
  if (widths.length < 2 || !(available > 0)) return null;
  const links = hasToggle ? widths.slice(0, -1) : widths;
  if (links.length === 0) return null;
  const span = widths.reduce((total, width) => total + width, 0) + gap * (widths.length - 1);
  // Sub-pixel layout against integer `offsetWidth`: a row that is within half a pixel of
  // its box has not overflowed, and treating it as if it had would collapse a row that fits.
  if (span <= available + 0.5) return null;
  const budget = hasToggle ? available - widths[widths.length - 1] - gap : available;
  let used = 0;
  let onRow = 0;
  for (const width of links) {
    const next = used === 0 ? width : used + gap + width;
    if (next > budget + 0.5) break;
    used = next;
    onRow += 1;
  }
  return Math.max(1, onRow);
}

/**
 * Whether the row shows overflow chrome, and how many links it shows.
 *
 * Two independent reasons to collapse: more destinations than the count floor allows, or
 * a measurement saying the ones there are do not fit. Keeping them separate is the point.
 * Lowering `LARGE_NAVIGATION` to 11 would have caught the twelve-CJK row and would also
 * have put a count line and a toggle on every twelve-link row that fits perfectly well --
 * which is why that change was written once and reverted. A row of twelve short English
 * labels measures no wrap, and gets no chrome.
 */
export function navOverflow(total: number, fit: number | null, floor: number): {
  readonly overflowing: boolean;
  readonly cap: number;
} {
  const cap = Math.min(floor, fit ?? floor);
  return { overflowing: total > floor || (fit !== null && fit < total), cap };
}

/** The subset of `document.fonts` this module uses, so a test can supply its own. */
export type FontSetLike = {
  readonly ready?: Promise<unknown>;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
};

/**
 * Run `settled` once the page's webfonts have loaded, and again whenever more finish.
 *
 * A measurement taken before the real face arrives is a measurement of the fallback face.
 * `ready` covers the fonts in flight at mount; `loadingdone` covers any that start later,
 * which is what a lazily-referenced display face does. Returns an unsubscribe that also
 * stops a `ready` still in flight from firing after the component is gone.
 */
export function onFontsSettled(fonts: FontSetLike | null | undefined, settled: () => void): () => void {
  if (!fonts) return () => {};
  let live = true;
  const fire = () => { if (live) settled(); };
  void Promise.resolve(fonts.ready).then(fire, () => {});
  fonts.addEventListener?.('loadingdone', fire);
  return () => {
    live = false;
    fonts.removeEventListener?.('loadingdone', fire);
  };
}

/** What a locale supplies for the count line — `NAV_COPY`'s entry, minus what this never reads. */
export type NavCountCopy = {
  readonly countTemplate: string;
  readonly showAll: string;
};

/**
 * The sentence the count line renders, from the two numbers behind it.
 *
 * A ratio only says something while something is hidden. `collapse={false}` — the sidebar
 * column, which scrolls rather than collapsing — renders every destination it has, and the
 * localized template then reads `17 işlevden 17 tanesi gösteriliyor`: *showing 17 of 17*,
 * a line of the rail spent stating a non-fact. Reported from a delivered Turkish console
 * with exactly that sentence over a 17-link sidebar and no toggle anywhere near it.
 *
 * The line itself is not the defect and does not go away: `navigation-shape.mjs` asks a
 * large navigation to say how big it is whether or not anything is hidden, and QA reads
 * the number off the element carrying it. The sentence was the defect, and two of the
 * three branches here already had it right — `共 N 个页面` and `N destinations` are both
 * totals. Only the nine-locale table was a ratio, so a product in one of those nine
 * languages got the one broken path, and a Chinese or untranslated one never could.
 *
 * The total form composes `showAll` with the number instead of translating a new sentence.
 * Those words are reviewed copy lifted from `SHELL_CHROME_COPY`, and `ViewNav` already
 * writes `${showAll} (${hidden})` on its own toggle — so the shape is the file's own, not
 * invented here. Authoring nine new sentences is precisely what the note above `NAV_COPY`
 * says not to do.
 *
 * A typed filter is the case that keeps the ratio: `shown` is then what survived the query
 * out of everything the role can reach, both numbers are real, and *3 of 17* is the answer
 * the reader is looking for.
 *
 * Which is the sentence directly above, and the two branches that returned early never
 * reached it. 「共 30 个页面」 with one search result on screen is what an acceptance review
 * of a delivered 智慧养老 console recorded — 「搜索结果只剩一项时，界面仍显示"共30个页面"」 —
 * and the note that these two were "never wrong" was written from the collapse case alone,
 * where a total is fine, without the query case that shares the function. So they take the
 * ratio too, and only when there is one: `shown >= total` still returns the plain total, so
 * an unfiltered rail reads exactly as it did. The Chinese form keeps 「共 N 个页面」 as its
 * head both because ja/ko's own reviewed copy is shaped that way ("{total} 件中 {visible}
 * 件を表示") and because browser QA reads the total out of this element's text
 * (`navigationCountProjectionFailure` asks only that the number be legible in it).
 */
export function navCountText(total: number, shown: number, copy: NavCountCopy | null, zh: boolean): string {
  if (zh) return shown >= total ? `共 ${total} 个页面` : `共 ${total} 个页面，显示 ${shown} 个`;
  if (!copy) return shown >= total ? `${total} destinations` : `${shown} of ${total} destinations`;
  if (shown >= total) return `${copy.showAll} (${total})`;
  return copy.countTemplate.replace('{visible}', String(shown)).replace('{total}', String(total));
}

// The destinations of one navigation, clustered under the headings the contract names.
//
// `navigation-shape.mjs` names three things a navigation past twelve owes its reader — a
// search input, a coverage count, and grouped destinations. The row shipped the first two
// and drew the third only where the contract states a `group`, which is right: clustering
// entity names into groups nobody wrote would be a guess presented as structure.
//
// Here rather than inline in the row because the row is not the only surface that needs
// it, and the surface that needs it most was getting the opposite. A collapsing header
// hands everything past the measured cap to the overflow panel, and the panel drew them as
// one flat list — so the products whose navigation is large enough for grouping to matter
// are exactly the ones whose grouping was discarded. Measured on a delivered 家庭记账
// product: 18 destinations declaring 5 groups, of which the desktop row held 6 and the
// panel held 12 with no heading in it, and the acceptance review scored 识别优于记忆 2/4
// over 「12–16 个入口藏在『更多』中」. Re-measured on this repo at six destinations, the
// row already reads 「家庭仪表盘 + 更多 5」: the collapse is solved against the row's width,
// not against the twelve-entry floor, so on a ToC header it is close to unconditional.
//
// Order is first appearance, never alphabetical: the contract's order is the request's own
// reading order. An entry with no group keeps its position in that order rather than being
// swept to the end — 首页 is the first entry of a document and the first link of its shell,
// and a rule that pushed the ungrouped to the bottom would bury it under eleven headings.
// So an ungrouped entry between two groups opens a run of its own instead of rejoining the
// previous one, and a group interrupted by one is rejoined rather than reopened.
export function navSections<T extends { readonly group?: string | null }>(
  entries: readonly T[],
): { group: string | null; entries: T[] }[] {
  const ordered: { group: string | null; entries: T[] }[] = [];
  for (const entry of entries) {
    const group = typeof entry.group === 'string' && entry.group !== '' ? entry.group : null;
    const last = ordered[ordered.length - 1];
    const existing = group === null ? null : ordered.find(section => section.group === group);
    if (existing) existing.entries = [...existing.entries, entry];
    else if (last && last.group === group) last.entries = [...last.entries, entry];
    else ordered.push({ group, entries: [entry] });
  }
  return ordered;
}

// 契约一个组都没声明时,导航自己还能不能说出结构来。
//
// 上面那段注释立的规矩是对的:把实体名聚成组是把猜测当成结构。但它把「契约没写组」当成了
// 「无组可分」,而这两件事不一样 —— 一个同时有公开页和管理台的产品,它的两层就写在授权里,
// 读出来不是猜。一份交付的纪念馆产品的验收记的是「管理侧栏无公共/管理分组标题,快照显示共
// 16 个页面」:16 个入口里公开纪念页和后台维护页平铺在一起,而分哪一层这件事,契约每一条
// 导航条目都已经答过了。
//
// 三个不做的条件,每一个都是一种把事情弄得更糟的方式:
//
//   契约已声明组   作者写下的结构压过推导出来的。哪怕只有一条声明了,也不碰。
//   一层都没有     没有任何条目落在公众侧(纯控制台),或全部都落在公众侧(纯公开站)。
//                  两种情况下这份名单都只有一层,给它扣一个标题是凭空多一行字。
//   —— 注意这两个计数读的是**传进来的这份名单**,不是整份契约。名单是当前这个人看得见的
//   那些页,标题描述的也正是他眼前这条轨道:管理员看见 16 项里 6 项公开,得到两个标题;
//   访客只看得见那 6 项,`openCount === entries.length`,一个标题都不出现,正确。
//
// `isOpen` 以函数入参而不是在这里读契约:这个文件是纯的,判定住在 `ViewNav` 里(它要
// `viewReachableBy` 的完整规则,包括实体授权),而「什么时候该分、分了叫什么」是这里的决定,
// 于是它可以被合成名单直接跑,不必靠正则读组件源码。
export function audienceGroups<T extends { readonly view: string; readonly group?: string | null }>(
  entries: readonly T[],
  isOpen: (viewId: string) => boolean,
  copy: { readonly open: string; readonly restricted: string },
): readonly T[] {
  if (entries.some(entry => typeof entry.group === 'string' && entry.group !== '')) return entries;
  const openCount = entries.reduce((count, entry) => count + (isOpen(entry.view) ? 1 : 0), 0);
  if (openCount === 0 || openCount === entries.length) return entries;
  return entries.map(entry => ({
    ...entry,
    group: isOpen(entry.view) ? copy.open : copy.restricted,
  }));
}
