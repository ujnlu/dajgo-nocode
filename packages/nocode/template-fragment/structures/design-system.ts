// The pack compiles four visual axes. Until this file, the renderer read one.
//
// Measured against `compile-theme.mjs`, which emits a 157-line `business-theme.css` for
// every scaffold (identical line count across all 416 packs -- only the values differ):
//
//   colour      --business-color-*, --business-status-* ......... read (status-tone.tsx)
//   typography  --business-font-display / -body / -utility ...... display + utility unread
//   spacing     --business-space-inline / -stack / -region ...... unread
//   radius      --business-radius-control / -surface ............ control read, surface unread
//   elevation   --business-shadow-surface / -overlay ............ unread
//
// `--business-font-body` reaches the page through the compiled `body` rule and
// `--business-radius-control` through `--radius: var(--business-radius-control)`, which
// is what `rounded-md` / `rounded-lg` already resolve to. Everything else was compiled
// per pack and then ignored: 416 industry packs produced 416 typography pairings, 416
// spacing scales and 416 radius choices, and the renderer drew all of them with the same
// hardcoded `p-6 sm:p-8`, `space-y-5`, `rounded-lg`, `text-2xl` and no shadow at all.
//
// The other reason for this file is drift, and it is measurable. Parsed off the fragment
// as it stood: **26 controls in 17 distinct spellings**, of which the plain bordered
// button alone had five — `px-2`, `px-2.5`, `px-3`, with `inline-flex items-center`,
// with `shrink-0`, and with neither. The page shell was written out **11 times across 5
// files**, in five reading widths (`92rem`, `6xl`, `3xl`, `xl`, `md`) and three padding
// rhythms (`p-6 sm:p-8`, `p-8`, `px-6 py-14 sm:px-8`).
//
// None of that is visible while reading one file, which is the problem: "make the
// buttons calmer" was an 18-file edit that missed one every time.
//
// Three rules hold this together:
//
//  1. **A pack may loosen, never collapse.** Spacing reads as
//     `max(<floor>, var(--business-space-*))`. Running the compiler's own
//     `classifyDensity` over the library, **309 of 416 packs come out `compact`**
//     (inline/stack/region = 0.5/0.75/1rem) against 100 `spacious` and 7 `airy` -- so
//     binding page padding straight to `region` would hand three quarters of the library
//     a 1rem desktop gutter. The floor keeps the page legible; the token is still what
//     makes those 7 `airy` packs (1/1.5/2.5rem) breathe.
//  2. **Colour only through semantic tokens.** No `dark:` variant appears anywhere in the
//     renderer and none should: `business-theme.css` re-declares `--business-color-*`
//     under `:root:root.dark`, so `bg-card`, `text-muted-foreground` and `border` already
//     flip. A `dark:bg-slate-800` would pin one pack's idea of dark over all 416.
//  3. **Classes are complete literals.** Tailwind extracts candidates from raw file text,
//     so these constants compile; a class assembled at runtime does not exist in the CSS.
//     Compose with `cn()`, never with `+` or a template literal across a class boundary.

/* ------------------------------------------------------------------ focus */

// Every hand-rolled control in the renderer was keyboard-invisible. Measured across the
// eighteen files of the fragment: seven raw `<button>` elements, none of them carrying
// any focus style at all. The single focus declaration anywhere in it was
// `sidebar-nav.tsx`'s `focus-visible:ring-2` on the nav links — so the one control that
// did answer the keyboard drew 2px where the vendored `Button` draws 3px.
//
// This is that `Button`'s ring, verbatim, so a `<button className={SECONDARY_ACTION}>`
// and a `<Button variant="outline">` focus identically instead of the page holding two
// focus languages, one of which is silence.
export const FOCUS_RING = 'outline-none focus-visible:border-ring '
  + 'focus-visible:ring-ring/50 focus-visible:ring-[3px]';
// The same ring, drawn by a wrapper whose focusable element is nested inside it — a
// radio in its own label. The reader sees the label, so the label is what has to say it
// has focus; `:focus-visible` on the wrapper never fires, because the wrapper is not
// what the browser focused.
export const FOCUS_WITHIN_RING = 'has-[:focus-visible]:border-ring '
  + 'has-[:focus-visible]:ring-ring/50 has-[:focus-visible]:ring-[3px]';

/* --------------------------------------------------------------- controls */

// `min-h-11` is the 44px touch floor the browser-QA gate measures, not a preference —
// it belongs to the base so no control can be spelled without it.
const CONTROL_BASE = 'inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 '
  + 'rounded-md text-sm whitespace-nowrap transition-colors '
  + 'disabled:pointer-events-none disabled:opacity-50 ' + FOCUS_RING;

export const PRIMARY_ACTION = CONTROL_BASE
  + ' bg-primary px-4 font-medium text-primary-foreground hover:bg-primary/90';
export const SECONDARY_ACTION = CONTROL_BASE
  + ' border bg-background px-3 hover:bg-accent hover:text-accent-foreground';
export const DESTRUCTIVE_ACTION = CONTROL_BASE
  + ' border border-destructive/40 bg-background px-3 text-destructive hover:bg-destructive/10';
// `SECONDARY_ACTION` at the width a card has, not the width a toolbar has.
//
// Named `_ACTION` deliberately: the floor guard in `tests/nocode.test.mjs` selects the
// controls it holds to 44px and a visible focus ring by that suffix, and a control token
// spelled any other way is one the guard silently skips.
//
// The frame is the whole point and the `px-3` is not: on a board, the framed control is
// the lifecycle step — the one thing that surface exists to do — and the card it sits in
// is 162px wide inside its padding on a five-column board (measured, 1440 desktop, five
// `xl:min-w-48` columns sharing the track). Two four-character steps at `px-3` come to
// 168px and wrap; the same two at `px-2` come to 152px and do not. That is the entire
// difference, and spelling it here rather than inline is the rule this file exists for:
// the plain bordered button was found in five paddings across the fragment before it.
export const CARD_ACTION = CONTROL_BASE
  + ' border bg-background px-2 hover:bg-accent hover:text-accent-foreground';
// The third button on a row already sits inside a bordered surface; a border there draws
// a box inside a box. Same height, same focus ring, no frame.
// The frameless look, split out so `ICON_ACTION` below can reuse it without either token
// spelling `CONTROL_BASE` away — the floor guard in `tests/nocode.test.mjs` requires every
// `*_ACTION` to start from it, and it is right to.
const QUIET_SURFACE = ' px-2 text-muted-foreground hover:bg-accent hover:text-accent-foreground';
export const QUIET_ACTION = CONTROL_BASE + QUIET_SURFACE;
// A 16px box you can actually hit.
//
// 一张表格里的复选框是 `size-4` —— 16x16 —— 而这个仓库量控件用的是 44px 的触控地板
// (`CONTROL_BASE` 的 `min-h-11`)。一份交付的事件控制台被验收在可读性/可达性那一项上记了
// 三条警告,第一条就是「16px table checkboxes」。
//
// 不是把方框画大:一个 44px 的复选框在一行 60px 高的数据行里会压掉整行的节奏,而验收要的是
// 「点得中」,不是「看得大」。所以当时放大的是**命中区**,用一个绝对定位的伪元素向外撑到 44px,
// 看得见的那个方框一个像素都不动,行高也不动 —— 这个取舍的方向是对的,做法错了(见下)。
//
// `before:` 而不是包一层 `<label>`:`table.tsx` 的 `[&>[role=checkbox]]:translate-y-[2px]`
// 和 `[&:has([role=checkbox])]:pr-0` 都按**直接子元素**选,包一层会把两条都打掉。
//
// ── 2026-09-10 实测推翻了上面那半个做法 ──────────────────────────────────────────
//
// 伪元素撑出来的命中区,**验收那道门看不见**。它读的是元素自己的 `getBoundingClientRect()`,
// `::before` 不进这个矩形。所以指针确实点得中(实测水平可达 43px),而矩形答的仍是 16 —— 这条被
// 计了三次 0.5:「行选择复选框命中区约 16x16px,低于 44px 建议值」。缓解措施做了,门没看到。
//
// 于是把矩形做实。四个变体在真实渲染里量过(`getBoundingClientRect()` / 行高 / 表头):
//
//   变体                        矩形     视觉框   行高    表头
//   A 现状 size-4 + inset-15    16x16     16     36.6    40
//   B 根撑到 size-11            44x44     20     61      49.1   ← 行高 +67%,首屏密度全丢
//   C 只抬到 size-5             20x20     20     38.6    40     ← 仍然 < 44,还是 0.5
//   D 44px + 负块向边距         44x44     20     36.6    40     ← 取这个
//
// D 的关键是 `-my-3.5`:44 − 28 = 16px 的布局高度,正好是今天那个 16px 盒占的位置,所以行高和
// 表头一个像素都不动,而矩形真的是 44x44。代价是相邻两行的矩形会叠 7px 左右;实测那一带命中的
// 是**下面**那一行且稳定(后绘制者赢),不会把上一行的勾偷走。
//
// 两个坑都是量出来的,不是推出来的:
//   1. `::before` 是绝对定位的,按绘制顺序压在静态子节点**之上** —— 勾会被那块填充盖掉。实测
//      勾中心处最上层是根元素而不是 svg,截图里只剩一个实心方块。所以 `[&>span]:relative`。
//   2. 基础组件带着 `dark:bg-input/30` 和 `dark:data-[state=checked]:bg-primary`。这两条带
//      variant,`bg-transparent` 在 tailwind-merge 里归不到同一个 key、盖不掉,暗色下会露出一个
//      44px 的方块。**不能用 `dark:` 去回答** —— 这个渲染器不许手写配色,包的 token 自己会翻。
//      所以用 important:它把根元素在所有配色下一次性取消掉,而不是对暗色多一种意见。
//
// 居中用 `before:inset-0 before:m-auto` 而不是 `left-1/2 + -translate-x-1/2`:后者里的
// `left-` 是物理边,`dir="rtl"` 下要换成 `start-`,而换了之后 `-translate-x` 又要跟着翻。
// 自动外边距两个方向都不用管。
export const CHECKBOX_TOUCH = 'relative size-11 -my-3.5 border-0 shadow-none bg-transparent!'
  + ' data-[state=checked]:border-transparent data-[state=checked]:bg-transparent!'
  + " before:absolute before:inset-0 before:m-auto before:size-5 before:content-['']"
  + ' before:rounded-[4px] before:border before:border-input'
  + ' data-[state=checked]:before:border-primary data-[state=checked]:before:bg-primary'
  + ' [&>span]:relative [&>span]:z-10';

// A control whose whole content is an icon. `CONTROL_BASE` sets the 44px floor on the
// *height*, and a button with no text is as wide as its padding: `px-2` around a `size-4`
// glyph is 32px, so the month stepper's arrows — the two controls that decide what every
// figure on a console's home page counts — were a 32x44 target. An acceptance review
// measured them and filed it: 「月份箭头宽度只有32px」. Width is not a second preference
// from height; it is the same floor on the other axis, so it belongs to the token rather
// than to the two call sites that happen to remember it.
export const ICON_ACTION = CONTROL_BASE + QUIET_SURFACE + ' min-w-11';
// Delete, at the weight delete deserves inside a row or a card.
//
// `DESTRUCTIVE_ACTION` above is a framed button in destructive red, and a table that draws
// it on every row makes the most dangerous control on the page the most visible one:
// measured on a delivered console, a five-row 宴会厅 table where 编辑 / 启用 / 删除 were
// three equally-framed buttons and the red one caught the eye first, on every row, five
// times. The frame is what does it — three boxes in a cell are three boxes whatever colour
// they are.
//
// So the row/card spelling has no frame and no resting fill. The red stays (a delete
// control that reads like every other control is the opposite mistake), and the surface
// arrives on hover and focus, where it confirms what is about to be clicked. The framed
// `DESTRUCTIVE_ACTION` is still right where delete is the *subject* — a confirmation
// dialog's own button — and that is now the only place it is used.
// The red arrives on hover, not at rest. Drawn in red at rest it is still the only
// coloured thing in the column — five rows of it, and the eye lands on 删除 before it
// lands on the record. The trash icon and the word already say what the control is; the
// colour's job is to confirm it at the moment of clicking, which is where it now appears.
export const QUIET_DESTRUCTIVE = CONTROL_BASE
  + ' px-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive'
  + ' focus-visible:text-destructive';
// A record title is the primary way into a record, so it has to look clickable and take
// focus — but it is text in a cell, not a button with a frame.
//
// `font-medium` and a real cap. The row's first cell is the record's name and every other
// cell is a detail of it; at one weight a seven-column row is seven equal things and the
// eye has nowhere to start. The cap was `max-w-full`, which inside a shrink-to-fit cell
// resolves against a used width the content itself set — a percentage of yourself is not
// a limit, and it truncated nothing in any column. `block` so the cap applies to the
// button's own box rather than to a line of inline text.
const RECORD_LINK_BASE = 'min-h-11 rounded-md px-1 '
  + 'text-start font-medium underline-offset-4 hover:text-primary hover:underline ' + FOCUS_RING;
export const RECORD_LINK = 'block max-w-[20rem] truncate ' + RECORD_LINK_BASE;
// The same link on a card, which is a box and not a cell: a product name of six words has
// a whole card's width to run into, and clipping it at one line throws away the half of
// the name that distinguishes it from its neighbour. Two lines, then an ellipsis — the
// cards in an `auto-fill` row only read as a grid while they agree on height.
//
// A separate export rather than `cn(RECORD_LINK, 'line-clamp-2')`, because that
// composition silently does nothing: tailwind-merge does not group `truncate` with
// `line-clamp-*`, so `truncate`'s `whitespace-nowrap` survives the merge and the text can
// never reach a second line. Verified against the vendored tailwind-merge, not assumed.
export const RECORD_LINK_CLAMP = 'line-clamp-2 ' + RECORD_LINK_BASE;

/* --------------------------------------------------------------- surfaces */

// Controls keep `--radius` (the pack's *control* radius, already wired). A card, a table
// frame and a panel are surfaces and take the pack's *surface* radius, which no file read
// before. `RADII` pairs them: sharp 0.25/0.375, small 0.375/0.5, medium 0.5/0.75,
// soft 0.75/1 — so surfaces are always the softer of the two and the difference is the
// pack's, not a number picked here.
// Module-private, like `CONTROL_BASE`: it is a part of a surface, not a surface. The
// exports of this file are the things a component asks for by name, and an export
// nobody imports is a second way to spell something that already has one.
export const SURFACE_RADIUS = 'rounded-[var(--business-radius-surface,0.75rem)]';
export const SURFACE = SURFACE_RADIUS + ' border bg-card';
// A frame that holds its own scroller (a table, a picker) must clip to its radius or the
// corners square off under the first row.
export const SURFACE_FRAME = SURFACE_RADIUS + ' overflow-hidden border bg-card';
// Chrome around content rather than content itself: a picker rail, a header strip.
export const SURFACE_QUIET = SURFACE_RADIUS + ' border bg-muted/30';

/* -------------------------------------------------------------- elevation */

// Nothing is raised at rest. The vendored `Card` dropped its blanket `shadow-sm` for the
// same reason: when every surface floats, none of them reads as raised, and the one card
// that *is* selected has no way left to say so.
//
// The single `shadow` in the renderer before this was a hardcoded `hover:shadow-md`,
// which is a fixed black at a fixed opacity — invisible on a dark canvas.
// `--business-shadow-surface` is re-declared under `:root:root.dark` (0.5/0.45 alpha
// against 0.04/0.035), so reading the token is also what makes elevation survive dark.
//
// Both are written as one unbroken literal each, and rule 3 is why. The first cut built
// them the way the rest of this file wraps a long class — `'hover:shadow-[' + SHADOW +
// ']'` — and Tailwind's own scanner (@tailwindcss/oxide 4.1.14, run over this file)
// extracted 534 candidates from it and neither of these two: a candidate has to be
// contiguous in the raw text, and a `+` inside a class name is a hole in it. Both
// constants compiled to nothing at all, silently, with no shadow on the page and no
// error anywhere. Wrapping *between* class names is fine — `PAGE_PAD` does it — because
// the break lands where a space already was.
//
// The pack-less fallbacks are single-layer rather than the compiled two-layer value, so
// each class fits one line and stays contiguous by construction. A pack always supplies
// the full value; the fallback only has to be a sane shadow for an app with no theme.
export const ELEVATION_ON_HOVER = 'transition-shadow '
  + 'hover:shadow-[var(--business-shadow-surface,0_8px_24px_rgb(0_0_0_/_0.06))]';
// The second elevation the pack compiles and the renderer never used. An overlay is the
// one thing that *is* raised at rest, because it is covering page content and has to be
// read as being in front of it — a panel that only has a border reads as part of the
// page it is floating over. Darker and much softer than the surface shadow (0.16 vs
// 0.035 alpha, 48px vs 24px blur), and 0.7 under `.dark`.
export const ELEVATION_OVERLAY =
  'shadow-[var(--business-shadow-overlay,0_20px_48px_rgb(0_0_0_/_0.16))]';

/* ------------------------------------------------------------ page rhythm */

// Reading width. `92rem` is the working width for a table or a board; a quiet page (one
// short list, a form's context) reads better narrow, which is why both exist.
//
// Read through `--business-page-max` so the shell can narrow it, and unset — every ToB
// console — it is the same `92rem` it always was. The variable exists because the cap a
// page wants is not a fact about the page, it is a fact about the chrome around it, and
// only the shell knows which chrome that is. A sidebar console has no upper bound to
// agree with: the rail is the left edge and the table takes the rest. A consumer site's
// header *is* a capped, centred row, and a page wider than it puts the product's own
// name 144px to the right of every heading below it.
//
// That number is measured, not estimated, and it is the same 144px `SHELL_HEADER_TOC`
// was written to remove — removed on one page only. Column-scanning run7's ToC lane at
// 1440 (`bench-run7/lane-prd-1-toc-freediving/shots`), first ink per row band:
//
//                     header brand   page's own first heading
//   home (landing)         x=176            x=176   <- LANDING_BAND, agrees
//   departures             x=176            x=33
//   dive-sites             x=176            x=32
//   course-plans           x=176            x=32
//   trainee-reviews        x=176            x=32
//   common-questions       x=176            x=32
//
// The landing agrees because it is the one surface that does not use `PAGE_WIDE` — it
// draws in `LANDING_BAND`, whose `max-w-6xl` is the cap the header copied. Eight of the
// nine Views in that product disagreed with their own header, and the comment in
// `render-app.mjs` claiming the brand "starts exactly where every heading below it
// starts" was true of the screenshot it was measured on and of no other page.
//
// A variable and not `AUDIENCE === 'toc'` here: this file is the one fragment with no
// imports, and the cap is a paint-time fact a stylesheet can carry. `min()` is what
// keeps a pack from *widening* a console by setting it — the shell may narrow, not
// grow.
export const PAGE_WIDE = 'mx-auto max-w-[min(92rem,var(--business-page-max,92rem))]';
export const PAGE_QUIET = 'mx-auto max-w-5xl';
// What the ToC shell sets `--business-page-max` to: `LANDING_BAND`'s own `max-w-6xl`,
// restated as a length because a custom property holds a value and not a utility class.
// The two are one number and are asserted equal in `tests/nocode.test.mjs`.
export const SHELL_PAGE_MAX_TOC = '72rem';

// Gutter: `stack` on phones, `region` from `sm` up. Floors 1rem / 1.5rem.
export const PAGE_PAD = 'p-[max(1rem,var(--business-space-stack,1.5rem))] '
  + 'sm:p-[max(1.5rem,var(--business-space-region,2rem))]';
// Distance between a page's own blocks — header, toolbar, table.
export const PAGE_STACK = 'space-y-[max(1rem,var(--business-space-stack,1.25rem))]';
// Distance between peers in a grid or a stack of cards.
export const SECTION_GAP = 'gap-[max(1rem,var(--business-space-stack,1.25rem))]';
// Distance between things on one line, and the padding inside a card.
export const INLINE_GAP = 'gap-[max(0.5rem,var(--business-space-inline,0.75rem))]';
export const SURFACE_PAD = 'p-[max(0.75rem,var(--business-space-inline,0.75rem))]';
// A panel is a region, not a card: it holds a whole record's fields.
export const PANEL_PAD = 'p-[max(1rem,var(--business-space-stack,1.25rem))]';

// A landing page is read, not operated, so its bands breathe wider than a console page:
// the floors are one step up and the vertical rhythm is fixed rather than tokenised —
// a `compact` pack means compact *data*, not a marketing page with no air in it.
//
// Width and gutter only. The rhythm is a separate constant because the two do not always
// ride on the same element: a tinted or gradient band has to be full-bleed to reach the
// window's edges, so the *section* carries the paint and the band inside it carries the
// reading width — and a hero that opens the page wants an asymmetric rhythm (more above
// the fold's content than below it) that a single `py-` cannot express.
export const LANDING_BAND = 'mx-auto max-w-6xl '
  + 'px-[max(1.25rem,var(--business-space-stack,1.5rem))] '
  + 'sm:px-[max(1.5rem,var(--business-space-region,2rem))]';
export const LANDING_RHYTHM = 'py-16 sm:py-20';
export const LANDING_GAP = 'gap-[max(1.5rem,var(--business-space-region,2rem))]';

// The rule under a page title. A hairline on `--border` reads as structure in both
// schemes; a shadow there would not.
export const PAGE_HEADER = 'flex flex-wrap items-center justify-between '
  + 'gap-[max(0.5rem,var(--business-space-inline,0.75rem))] border-b '
  + 'pb-[max(0.75rem,var(--business-space-inline,1rem))]';

/* ------------------------------------------------------------------ shell */

// The app chrome `render-app.mjs` emits into `App.tsx`. It lives here rather than as a
// literal in the generator because it is the one surface every page is drawn inside:
// a header on a rhythm the pages below it do not share is the first thing that reads as
// two products stapled together. The bar and the rail now take the same `inline`/`stack`
// tokens `PAGE_PAD` does, one step tighter — chrome frames content, so it should be
// quieter than the content.
// The consumer header, which shares the landing hero's tint and draws no rule under
// itself, so nav and hero read as one top fold. There is deliberately no ToB
// counterpart: an operator's console is a sidebar column with no header row at all, and
// the generator's `audience === 'toc' ? … : 'border-b p-4'` ternary computed a bordered
// bar for a branch that never rendered one.
// Its gutter is `LANDING_BAND`'s, not the one step tighter the rail takes: the brand in
// this bar and the hero title directly under it are the first two things a visitor reads,
// and a 4px step between their left edges is visible on every width narrow enough for the
// band to be gutter-bound rather than centred. The *vertical* rhythm stays chrome-tight —
// a header is a short bar, and that is where being quieter than the content pays.
// `flex-wrap` and not `justify-between`: the row has three blocks and only two of them
// can shrink, so on a phone the nav wrapped *inside* its own cell and grew the bar
// downwards instead of the bar spilling onto a second line. Measured at 390px on a real
// product: 4 destinations produced a 212px header on an 844px viewport, and a
// 10-destination nav produced 500px — 59% of the first screen was chrome before the
// hero began. Wrapping at the header level instead gives the nav a full second row:
// 212 -> 124px at n=4 and 500 -> 220px at n=10, with every destination still onscreen
// (the horizontal-scroll variant reached 120px at n=10 but pushed 6 of 10 out of view
// with no affordance, so it was rejected). `justify-between` has to go with it — with
// wrapping on, it would spread a single wrapped child across the whole row; the role
// switcher carries `ml-auto` for that job instead, and drops it from `sm:` up.
//
// Two classes because the tint and the row want different widths. The tint is
// full-bleed — it has to be, since the hero underneath opens on the same `bg-muted/40`
// and any seam between them reads as a bar sitting on an unrelated page. The row inside
// it takes `LANDING_BAND`'s width, because it did not, and at 1440 the product's own name
// started 144px to the left of every heading below it while the nav overhung the body on
// the right by 64. Measured in the live page before and after: brand 32 → 176 against a
// first `h2` at 176, and nothing moves below 1152px, where the cap is not yet binding.
// The cap and the wrap are independent: `mx-auto max-w-6xl` bounds where the row's right
// edge is, and `ml-auto` still puts the role switcher on it.
//
// Same gutter values as `LANDING_BAND` on purpose, so the two agree at every width and
// not only past the cap.
export const SHELL_HEADER_TOC_BAR = 'bg-muted/40';
export const SHELL_HEADER_TOC = 'mx-auto flex w-full max-w-6xl flex-wrap items-center '
  + 'gap-x-6 gap-y-3 '
  + 'px-[max(1.25rem,var(--business-space-stack,1.5rem))] '
  + 'py-[max(0.75rem,var(--business-space-inline,1rem))] '
  + 'sm:px-[max(1.5rem,var(--business-space-region,2rem))]';
// One padding for all three blocks of the sidebar rail. It was `px-4 py-4` for the brand
// and `px-3 py-3` for the destinations and the role switcher, which is a 4px step nobody
// chose and everybody sees as a misaligned left edge down the column.
export const SHELL_RAIL_PAD = 'p-[max(0.75rem,var(--business-space-inline,1rem))]';

// The band that closes a consumer page. Measured on three generated ToC products: the
// document ended on the closing call to action with nothing under it, so the last thing
// on the page was a button and the page had no bottom edge — a scroll that runs out
// rather than a document that ends.
//
// Same tint as `SHELL_HEADER_TOC_BAR`, and that is the whole idea: the header opens the
// page on `bg-muted/40` and the hero's gradient fades out of it, so closing on the same
// value returns the reader to where they started instead of introducing a third surface
// colour at the last moment. `border-t` and not a gradient — a footer is a boundary, and
// the hero's fade exists to *hide* a seam the footer wants.
//
// ToC only. `tobShell`'s rail already carries the brand and the role switcher down the
// side of every route, so a console has no bottom edge to draw and nothing to put on it.
export const SHELL_FOOTER_TOC_BAR = 'mt-auto border-t bg-muted/40';
export const SHELL_FOOTER_TOC = 'mx-auto flex w-full max-w-6xl flex-col gap-2 '
  + 'px-[max(1.25rem,var(--business-space-stack,1.5rem))] '
  + 'py-[max(1.5rem,var(--business-space-region,2rem))] '
  + 'sm:px-[max(1.5rem,var(--business-space-region,2rem))]';

/* ------------------------------------------------------------------- rail */

// The operator's rail, as the one surface in the product that is not on the page.
//
// It used to be `bg-muted/30` on the aside and `text-muted-foreground` on the links,
// which is the page's own vocabulary spoken one shade quieter — and `--muted` is
// `color-mix(border 30%, surface)`, so at 30% alpha over the body's canvas the rail
// resolved back to the canvas. A console drawn that way has one plane: chrome, page and
// cards all within a percent of each other, and nothing on screen says which is which.
// Measured across the 416 packs, canvas and surface are 1.05–1.20:1 apart — a real step,
// and the only one the console had.
//
// `compile-theme.mjs` now solves a `--business-rail-*` family per pack and per scheme
// (see `deriveRailPalette`): the plane is the canvas taken one step deeper *in the same
// scheme* — a light page gets a light-grey rail, a dark page an inked one — and
// foreground, muted, hairline and accent are each solved *against that plane* rather
// than inherited from the page's. That is the part a class cannot do — a rail wearing
// the page's `--muted-foreground` is a box with unreadable writing in it. It used to be
// ink on every palette, which left a light product with a black column down its left
// edge and a theme switch that only repainted the page (reported: 「左边黑色 右边白色
// 太难看了 最好一致」); the rail is chrome, and chrome follows the scheme the reader chose.
//
// Every class here reads a rail token and falls back to the page token it replaced, so
// an app compiled without a theme renders exactly what it rendered before rather than
// losing its navigation to a colour that does not exist.
//
// Rule 2 of this file still holds and is why the fallbacks are `var()`s and not hexes:
// the rail flips with the pack under `.dark` because `deriveRailPalette` is run twice,
// once per scheme, not because anything here spells a second palette.
const RAIL_SURFACE = 'bg-[var(--business-rail-surface,var(--card))]';
const RAIL_TEXT = 'text-[var(--business-rail-foreground,var(--card-foreground))]';
const RAIL_HAIRLINE = 'border-[var(--business-rail-border,var(--border))]';
// The ring too: `FOCUS_RING` reads `--ring`, which is the page accent solved against the
// page's *light* surface, and on the ink plane that is the one colour guaranteed to be
// hard to see. `--business-rail-accent` is the same accent solved against the rail.
const RAIL_FOCUS_RING = 'outline-none '
  + 'focus-visible:border-[var(--business-rail-accent,var(--ring))] '
  + 'focus-visible:ring-[var(--business-rail-accent,var(--ring))] focus-visible:ring-[3px]';

// The column. `SHELL_RAIL_PAD` still sets its rhythm; this only sets its plane.
//
// `[--muted-foreground:…]` rebinds the page's own muted token **inside the rail**, and that
// last clause is the whole point: `--muted-foreground` is `color-mix(text 66%, surface)`,
// solved by `compile-theme.mjs` against the *page's light surface*, and the rail is ink.
// Every caption inside it — `ViewNav`'s 「共 N 个页面」 count line, its group headings, the
// role switcher's 「所有角色 (15)」 — reads `text-muted-foreground` and lands at 3.1:1 on
// `#111419`. Measured on a delivered console: 47 text runs below WCAG AA, 11 views × 3
// viewports of `contrast/major`, every one of them this one pair.
//
// Rebinding the variable rather than swapping the class in each component is what keeps it
// correct: `ViewNav` renders in the rail *and* in the horizontal header of the dual shell,
// so a component-level swap to `RAIL_MUTED_TEXT` would fix the rail and break the header.
// A scoped custom property inherits to exactly the subtree that has the dark plane under
// it, and to nothing else. The fallback keeps a pack that solved no rail palette on the
// page value it already had.
export const SHELL_RAIL = RAIL_SURFACE + ' ' + RAIL_TEXT + ' ' + RAIL_HAIRLINE
  + ' [--muted-foreground:var(--business-rail-muted,var(--muted-foreground))]';
// Any rule drawn *inside* the rail — under the brand, over the role switcher. Without
// it those hairlines keep `--border`, which is a page value chosen to separate a card
// from a canvas and is invisible on ink.
export const RAIL_DIVIDER = RAIL_HAIRLINE;
export const RAIL_BRAND = 'block text-sm font-semibold leading-snug ' + RAIL_TEXT;
export const RAIL_BRAND_SUB = 'mt-1 block text-xs leading-snug '
  + 'text-[var(--business-rail-muted,var(--muted-foreground))]';

// A destination. Three states, and the middle one is the reason this is not one class
// with a hover: at rest a destination is quiet, because twenty of them at full strength
// is a wall; the current one is the accent, because that is the single fact the reader
// needs from the column. `aria-current="page"` is `ViewLink`'s own marker, so the styling
// hangs off the same attribute the browser pass reads rather than a second source of
// truth for "you are here".
export const RAIL_LINK = 'flex min-h-11 w-full items-center rounded-md px-3 py-2.5 '
  + 'text-sm leading-snug text-[var(--business-rail-muted,var(--muted-foreground))] '
  + 'transition-colors hover:bg-[var(--business-rail-hover,var(--accent))] '
  + 'hover:text-[var(--business-rail-foreground,var(--accent-foreground))] '
  + 'aria-[current=page]:bg-[var(--business-rail-active,var(--accent))] '
  + 'aria-[current=page]:font-medium '
  + 'aria-[current=page]:text-[var(--business-rail-accent,var(--primary))] '
  + RAIL_FOCUS_RING;

// A control the reader types into or opens, on the rail: the destination search and the
// role switcher's trigger. `bg-transparent` and not a surface — a white box on ink is a
// hole in the column; the hairline is what makes it a field.
export const RAIL_CONTROL = 'min-h-11 w-full rounded-md border bg-transparent px-3 text-sm '
  + RAIL_TEXT + ' placeholder:text-[var(--business-rail-muted,var(--muted-foreground))] '
  + 'border-[var(--business-rail-input,var(--input))] hover:bg-[var(--business-rail-hover,var(--accent))] '
  + RAIL_FOCUS_RING;

// 轨道底部那一层实用控件 —— 通知、导出我的数据、系统设置、数据助手、搜索、提醒收件箱。
//
// 它们此前是六个 `RAIL_CONTROL`：每个占满一整行，等宽、等重、同样描边，自上而下摞在导轨
// 最下面。量过一份宴会控制台，1440×1000：那一摞从 y=700 铺到 y=990，**290px，整条导轨的
// 29%**，而导轨存在的理由（14 条目的地，两个分组）被压在上半截 y=120–600 里。六个等重的
// 盒子里没有主角，读者要逐行读完才知道哪一个是自己要的，而其中一个还只画了一个放大镜、
// 什么字都没有 —— 一个空盒子和一个满盒子一样宽、一样重。
//
// 一排 44px 的图标按钮是同一批控件、同一份可达性，占两行以内。省下的高度回到目的地清单，
// 而这一段里唯一还带描边的东西变成「你现在是谁」那一格 —— 描边到那时才是一个层级信号，
// 而不是六个盒子共有的背景噪音。
//
// 无边框，而不是把 `RAIL_CONTROL` 的宽度改掉：六个描边方块横过来排，仍然是六个等重的盒子。
// `size-11` 是 44px 的**两条边**，不是只有高度：`CONTROL_BASE` 的 `min-h-11` 只答了一半，
// 而一个只剩图标的按钮最容易掉的正是宽度那一边（`ICON_ACTION` 的注释量过同一件事，月份
// 箭头 32×44）。`flex-none` 而不是 `shrink-0`：调用方的基底里有 `flex-1`（助手的主按钮），
// 只挡收缩挡不住拉伸，一个 44px 的方块会被拉成半行宽。
//
// 图标本身:20px、拿轨道的**正文**色而不是 muted。
//
// 「图标不明显」是一份 HR 产物的截图上第一眼的反应,而它有两个成因,这里各答一半。
// 一是尺寸:这些控件在整行盒子里时,16px 的图标旁边有一行字带着它,读者认的是字;文字进了
// `sr-only` 之后,16px 的线稿是这一格**唯一**的信息,而 44px 的命中区里它只占 13%。
// 二是颜色:muted 是给一行字旁边的装饰性图标用的,当图标成了唯一的内容,它就是正文。
// `[&_svg]:size-5` 写在容器上而不是逐个改组件:这一排六个控件的图标各自写在自己的文件里
// (有的还是 `ICON` 展开),在容器上统一一次,新加进这一排的控件不必再记得这条。
export const RAIL_ICON_CONTROL = 'inline-flex size-11 flex-none items-center justify-center '
  + 'rounded-md border-0 bg-transparent p-0 [&_svg]:size-5 '
  + RAIL_TEXT + ' '
  + 'transition-colors hover:bg-[var(--business-rail-hover,var(--accent))] '
  + 'hover:text-[var(--business-rail-foreground,var(--accent-foreground))] '
  + RAIL_FOCUS_RING;

// 一格控件上面的那行小字：说这一格答的是什么问题。
//
// 角色切换器是这个外壳里唯一一个「当前值」型的控件 —— 它读起来必须像身份，不像动作。一份
// 交付的验收把它读成了后者：轨道底部一摞同样描边的整行盒子里，「酒店管理员」那一格和它上面
// 的「导出我的数据」一模一样，于是一个陈述句被读成了一个祈使句。控件本身不能改（`RoleSwitcher`
// 在模板里，是浏览器 QA 的身份契约），能改的是它周围：一行小字把这一格从「按我」变成
// 「你是」，这是表单里一个 label 对一个 field 做的同一件事。
//
// `text-xs` + 导轨的 muted：和 `RAIL_BRAND_SUB` 同一对值，`compile-theme.mjs` 把
// `--business-rail-muted` 解到 6.5:1 以上，所以这行小字不是又一处 belowAA。
export const RAIL_CAPTION = 'mb-1 block px-1 text-xs font-medium leading-snug '
  + 'text-[var(--business-rail-muted,var(--muted-foreground))]';

// 从轨道最后一行开出来的浮层,朝上、贴起始侧。
//
// 一个绝对定位、既没有 `top` 也没有 `bottom` 的面板,退回的是触发器的静态位置 —— 也就是
// 往下开。这在页面顶部的工具条上是对的,在一条满高导轨的最后一行上就是掉出视口:
// `RoleSwitcher` 的面板注释里量过一次(1440x900,170px 的面板有 158px 在折下),而轨道底部
// 现在不止一个控件会开面板 —— 通知、搜索、提醒收件箱各一个。实测通知那一个:铃铛在 y=896,
// 面板 y 944–1026,26px 在折下。同一件事量到第三遍,就该是一个名字而不是三份字符串。
//
// `top-auto mt-0` 是**撤销**,不是装饰:这些组件自己的默认值是 `top-full mt-1`(那是它们在
// 头部那一排的正确答案),tailwind-merge 只在同一组里让后者赢,所以要盖掉就得同组写出来。
// `start-0 end-auto` 是另一半:钉住结束侧的面板会从屏幕侧边长出去,贴起始侧才是往内容区长。
// 逻辑属性,`ar-SA` 那种轨道在右的产品自动镜像。
export const RAIL_PANEL_UP = 'bottom-full top-auto mb-1 mt-0 start-0 end-auto';
// The brand mark at the head of the column. A console rail opens on the product name and
// nothing else, which at 14px semibold is a line of text where every other product a
// reader has open puts a lockup. The mark is the accent solved for the rail, so it is the
// one saturated thing in the column and it is the pack own accent rather than a colour
// chosen here. Same shape the sign-in door already draws its monogram in, so the two
// front doors of the product agree.
// 徽标是字母组合，不是一个填色方块：底是导轨自己的悬浮色加一圈分隔线，字用导轨前景色，
// 最后一个字母走强调色（`RAIL_MONOGRAM_ACCENT`）。此前是强调色实底、导轨色的字——在实底上
// 没有第二种颜色可用，请求点名「其中一个字母用品牌色」时画不出来。字母怎么取见 `brand-mark.ts`。
export const RAIL_MONOGRAM = "inline-flex size-9 shrink-0 items-center justify-center gap-px "
  + "rounded-[var(--business-radius-surface,0.75rem)] text-sm font-bold tracking-tight "
  + "bg-[var(--business-rail-hover,var(--muted))] ring-1 ring-inset "
  + "ring-[var(--business-rail-border,var(--border))] "
  + "text-[var(--business-rail-foreground,var(--foreground))]";
export const RAIL_MONOGRAM_ACCENT = 'text-[var(--business-rail-accent,var(--primary))]';

export const RAIL_MUTED_TEXT = 'text-sm text-[var(--business-rail-muted,var(--muted-foreground))]';

/* ------------------------------------------------------------- typography */

// `display` and `body` are separately chosen per pack — an editorial toc pack pairs a
// display serif with a text sans, and before this both roles rendered in `body` because
// only the compiled `body { font-family }` rule was ever read. `inherit` as the fallback
// means a pack-less app is unchanged rather than forced onto a stack picked here.
// Private for the same reason `SURFACE_RADIUS` is: a heading picks its rank from the
// ladder below, never a bare font family. `UTILITY_FAMILY` *is* exported, because a
// numeric table cell wants the figures without wanting a title's size or weight.
const DISPLAY_FAMILY = 'font-[family-name:var(--business-font-display,inherit)]';
// `utility` is a monospace family in all 416 packs. It is what a figure column wants:
// same-width digits, so a money column aligns on the decimal by construction.
export const UTILITY_FAMILY = 'font-[family-name:var(--business-font-utility,inherit)]';

// The ladder a page climbs by how much of the product it is: a landing hero, a primary
// home, an ordinary page, a section inside one, a card. Five steps, one per role, so a
// surface picks its rank instead of picking a font size.
// The hero is the one rung with a single consumer — the consumer landing page — and it
// is deliberately more than one step above the rest of the ladder. What shipped was h1
// `text-3xl`, h2 `text-xl`, card `text-base`: three steps inside one octave, on a surface
// whose entire job is telling a first-time reader what matters most. A consumer hero is
// the largest thing in the product.
export const TITLE_HERO = DISPLAY_FAMILY
  + ' text-4xl font-semibold tracking-tight text-balance sm:text-5xl lg:text-6xl';
export const TITLE_DISPLAY = DISPLAY_FAMILY + ' text-3xl font-semibold tracking-tight';
export const TITLE_PAGE = DISPLAY_FAMILY + ' text-2xl font-semibold tracking-tight';
export const TITLE_SECTION = DISPLAY_FAMILY + ' text-xl font-semibold tracking-tight';
export const TITLE_CARD = DISPLAY_FAMILY + ' text-base font-semibold';
// Column heads, field labels, counts — the layer that names data without being data.
export const MICRO_LABEL = 'text-xs font-medium tracking-wide text-muted-foreground';
// A table header addressed through a descendant variant, so one class on the row styles
// every `<th>` under it. Spelled out rather than derived from MICRO_LABEL: a variant
// prefix glued onto another constant at runtime is a class Tailwind never compiled.
// A header should read as a header — stronger tint, small caps-weight labels, and no
// hover, because it is not a row you can act on.
export const TABLE_HEAD_ROW = 'bg-muted/50 hover:bg-muted/50 [&_th]:h-11 [&_th]:text-xs '
  + '[&_th]:font-semibold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-muted-foreground';
// A number the page is *about* (a dashboard count), as opposed to a number in a row.
export const FIGURE = UTILITY_FAMILY + ' tabular-nums';
// The headline figure on a summary card, which is the largest thing on a console page
// after its title and was spelled three times -- `cn(FIGURE, 'text-3xl font-semibold
// leading-none')` in two files and once more with `text-primary` glued on. Three
// spellings of one rank is how the ladder drifts: the next person to make the tiles
// calmer edits two of them. `text-primary` stays at the call site, because whether the
// card's number is the page's anchor or one of four equal tallies is that card's
// question, not the ladder's.
export const FIGURE_LEAD = FIGURE + ' text-3xl font-semibold leading-none';
export const BODY_MUTED = 'text-sm text-muted-foreground';

/* ------------------------------------------------------------------ state */

// The one place in the renderer where colour carries meaning rather than structure. The
// three colours themselves come from `--business-status-*` through an inline `style`
// (see status-tone.tsx) because the tone is chosen at runtime and a class name cannot
// be; this is only the shape it is drawn in, kept here so the chip is spelled once.
export const STATUS_CHIP = 'inline-flex items-center rounded-full border px-2.5 py-1 '
  + 'text-xs font-medium';
