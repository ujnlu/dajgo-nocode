// The destination column of a ToB console's shell: a search box over `ViewNav`, which
// still owns which destinations exist for this role, the QA markers on each one, and
// the coverage count. Nothing about *who may see what* is re-derived here — that
// question has exactly one answer in a generated app and it lives in `@/business`.
//
// Why a search box at all, rather than the plain scrolled column this replaced: a
// contract compiled from a real 59-module PRD routes 59 Views, and
// `assets/manus-web-dev/scripts/navigation-shape.mjs` names what a navigation past 12
// destinations owes its reader — a search input, grouped destinations, and a coverage
// count. All three are here now, and the third arrived exactly where this comment used
// to say it should: `NavigationContract` gained a `group`, and `ViewNav` renders a
// heading per run of it. 这段注释此前还写着「分组不在这里」,它已经过期了 —— 留着会让下一个
// 人以为侧栏没有分组能力,从而在这个文件里重造一遍。
//
// 契约一个组都没声明时(语料里 1,974 条导航条目只有 69 条带),`nav-fit.ts` 的
// `audienceGroups` 再补一层公开/管理 —— 那不是「把实体名聚成组」那种猜测,两层就写在授权里。
// 同样不在这个文件里:它对所有用 `ViewNav` 的外壳都成立,不只这一个侧栏。
//
// `collapse={false}` because this column scrolls. The overflow toggle `ViewNav` renders
// by default exists for a header row that physically cannot hold thirty links; in a
// sidebar it hides 47 of 59 destinations behind 更多 47 for no gain.
import { useState } from 'react';
import { ViewNav } from '@/business';
import { cn } from '@/lib/utils';
import { entityIcon } from './icons';
import { RAIL_CONTROL, RAIL_LINK, RAIL_MUTED_TEXT } from './design-system';
import { pick } from './copy';

const COPY = {
  search: pick({ in: 'Cari halaman', zh: '搜索页面', 'zh-TW': '搜索頁面', pt: 'Buscar páginas', ru: 'Поиск по страницам', en: 'Search pages', pl: 'Szukaj stron', fr: 'Rechercher des pages', de: 'Seiten durchsuchen', it: 'Cerca pagine', es: 'Buscar páginas', ja: 'ページを検索', ar: 'ابحث في الصفحات', ko: '페이지 검색', tr: 'Sayfalarda ara' }),
  noMatches: pick({ in: 'Tidak ada halaman yang cocok', zh: '没有匹配的页面', 'zh-TW': '沒有匹配的頁面', pt: 'Nenhuma página corresponde', ru: 'Подходящих страниц нет', en: 'No matching pages', pl: 'Brak pasujących stron', fr: 'Aucune page correspondante', de: 'Keine passenden Seiten', it: 'Nessuna pagina corrispondente', es: 'No hay páginas coincidentes', ja: '一致するページはありません', ar: 'لا صفحات مطابقة', ko: '일치하는 페이지가 없습니다', tr: 'Eşleşen sayfa yok' }),
};

// Both classes come from `design-system.ts`'s rail vocabulary rather than being spelled
// here, and that is not tidiness: this column sits on the rail's ink plane, and the
// classes it used to carry (`bg-background`, `text-muted-foreground`, `hover:bg-accent`)
// are the *page*'s colours. On ink they are a white box and grey-on-grey writing. The
// rail tokens are solved against the rail — see `deriveRailPalette` in compile-theme.mjs.
//
// 14px, not 12px, still: this is a control a person types into, and the template's own
// floor for body text and controls is 14px — 12px is for secondary metadata only.

// An icon per destination, matched on the destination's *own* label — the same open,
// falls-back-to-nothing table `entityIcon` uses for a card. A 23-item column of identical
// text rows is hard to scan and harder to remember; an icon gives each row a second
// handle. An unmatched destination gets a neutral dot rather than a wrong icon, for the
// reason stated in icons.tsx: an icon asserts something, and a wrong assertion is worse
// than none. The dot keeps the rows aligned, which is the other half of why this reads
// better — a column where only some rows are indented is worse than one with no icons.
function navLabel({ label }: { view: string; label: string }) {
  const Icon = entityIcon(label);
  return (
    <>
      {Icon
        ? <Icon className="me-2.5 size-4 shrink-0" aria-hidden="true" />
        // An invisible spacer, not a circle. The first cut drew a bordered dot "to keep
        // the rows aligned", and measured on a real support console **none** of eight
        // destinations matched the icon table — so the column rendered as eight empty
        // circles, which reads as a radio group nobody has selected. Alignment was the
        // right goal; a shape that looks like a control was the wrong way to get it.
        : <span className="me-2.5 size-4 shrink-0" aria-hidden="true" />}
      <span className="truncate">{label}</span>
    </>
  );
}

// 「共 N 个页面」贴到轨道底部，而不是坐在搜索框和第一个目的地中间。
//
// 这行删不掉：浏览器 QA 对大导航要求页面上存在一个**可见**的、带 `data-navigation-total`
// 的元素，且它的文字里含那个数字（`browser-qa-collector.mjs` 的
// `navigationCountProjectionFailure`：缺了或不可见就进 `routeStateFailures`）。`ViewNav`
// 把它渲染在 `<nav>` 之前，对横向表头是对的——那里它解释的是「更多 N」折叠掉了什么。侧栏
// 传的是 `collapse={false}`，23 个目的地一个不少地列在这里并自己滚动，于是同一行变成了
// 一句解释着不存在的折叠的旁白，占着读者第一眼扫过的位置。
//
// 所以只改位置，不改元素：`countPlacement="end"` 让 `ViewNav` 把它渲染在 `<nav>` 之后，
// 分隔线与上边距让它读作列表末尾的页脚。QA 看到的还是同一个元素、同一个属性、同一个数字。
//
// 这里**不能**用 CSS `order` 从外面排，两次都量过才知道：`order-last` 的计算样式确实是
// `order: 9999`，元素却仍留在滚动内容顶部；而为了让 `order` 生效给这个滚动容器加上
// `flex flex-col`，又把 `<nav>` 变成了可收缩的 flex 子项——24 个链接的导航被压成 169px 高，
// 链接溢出到盒子外面继续画，计数行于是排在了「压扁后的 nav」之后，也就是列表中间。
// 顺序要在渲染它的组件里定，这个容器保持普通块级。
//
// 这些类名写成字面量而不是从 `design-system.ts` 拼出来，是因为 Tailwind 是静态扫源码文本
// 的：运行时拼接出来的类名它看不见，也就不会生成对应的 CSS。变量名与 `SHELL_RAIL` 用的是
// 同两个 token。
const COUNT_FOOTER = '[&>p[data-navigation-total]]:mt-2 '
  + '[&>p[data-navigation-total]]:border-t '
  + '[&>p[data-navigation-total]]:pt-2 '
  + '[&>p[data-navigation-total]]:bg-[var(--business-rail-surface,var(--card))] '
  + '[&>p[data-navigation-total]]:border-[var(--business-rail-border,var(--border))]';

export function SidebarNav({ plane, planeRole }: {
  plane?: 'open' | 'restricted';
  planeRole?: string;
} = {}) {
  const [query, setQuery] = useState('');
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="px-1">
        <input
          type="search"
          value={query}
          onChange={event => setQuery(event.target.value)}
          aria-label={COPY.search}
          placeholder={COPY.search}
          className={RAIL_CONTROL}
        />
      </div>
      {/* The scroll container is this inner div, not the aside: the search box has to
          stay put while the destinations move under it, which it cannot do if it
          shares one scrolling box with them.

          `overscroll-contain`: this column scrolls beside a page that also scrolls, and
          without it a wheel gesture that reaches the end of a 20-destination list keeps
          going into the page behind it — so scrolling the navigation moves the table you
          were reading. */}
      <div className={cn(
        'group min-h-0 flex-1 overflow-y-auto overscroll-contain [&>p]:px-3 [&>p]:pb-2',
        COUNT_FOOTER,
      )}>
        {/* `plane`:双壳产品里这一列只列管理面 —— 见 `ViewNav` 上那段。生成器传
            `"restricted"`,单壳产品什么都不传,行为一个字不变。 */}
        <ViewNav
          collapse={false}
          countPlacement="end"
          filter={query}
          plane={plane}
          planeRole={planeRole}
          className="flex flex-col gap-0.5"
          linkClassName={RAIL_LINK}
          renderLabel={navLabel}
        />
        {/* A search that matches nothing rendered an empty column under a count still
            reading 「共 20 个页面」 — `ViewNav`'s count is of the destinations this role
            can reach, deliberately, not of what the filter left. So the answer belongs
            here rather than in a second reading of who may see what: this line is shown
            whenever a query is typed and hidden by `:has(a)` the moment the navigation
            renders any link at all. It asks nothing of `ViewNav` and re-derives no
            permission — the DOM already knows whether a destination survived. */}
        {query.trim() !== '' && (
          <p className={cn(RAIL_MUTED_TEXT, 'pt-2 group-has-[a]:hidden')}>
            {COPY.noMatches}
          </p>
        )}
      </div>
    </div>
  );
}
