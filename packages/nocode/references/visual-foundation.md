# The shared visual foundation

> **Owns:** where a product's look is decided — `design-system.ts`'s 36 constants and three rules (loosen never collapse, semantic colour, literal classes).
> **Read when:** `preview` is open and layout — density, emphasis, grouping, media — is wrong for a `role × canonicalKind` pair.
> **Never:** never write a `dark:` or palette class, assemble a class at runtime, add to `VIEW_CHROME_CSS`, or treat `compose --review` as a CSS review.

Every generated app draws through one set of components, so there is exactly one place
where "what this product looks like" is decided. Until this change that place did not
exist: the look was 18 files each spelling a button, a card and a page shell in its own
words, over a theme the pack had compiled and nobody read.

`template-fragment/structures/design-system.ts` is that place now — 36 exported class
constants, imported by 12 of the 18 structure components and by `render-app.mjs` for the
app shell. It ships with no extra wiring: `copyStructures()` already copies every file in
`template-fragment/structures/`, and Tailwind already scans what lands there.

## What the pack compiles, and what the renderer read

`compile-theme.mjs` emits a 157-line `business-theme.css` for every scaffold — the same
157 lines for all 416 packs, only the values differ. It carries four visual axes. The
renderer read one.

| axis | tokens | before |
|---|---|---|
| colour | `--business-color-*`, `--business-status-*` | **read** (`status-tone.tsx`) |
| typography | `--business-font-display / -body / -utility` | `body` only, via the compiled `body{}` rule |
| spacing | `--business-space-inline / -stack / -region` | **unread** |
| radius | `--business-radius-control / -surface` | control only, via `--radius` |
| elevation | `--business-shadow-surface / -overlay` | **unread** |

Three of those had a consumer written for them and it never ran: `VIEW_CHROME_CSS`
(`compile-theme.mjs:421`) scopes every surface/space/radius rule under
`[data-visual-contract]`, an attribute that appears nowhere in this skill. So 416 packs
computed 416 spacing scales, 416 radius pairs and 416 typography pairings, and the
renderer drew all of them with a hardcoded `p-6 sm:p-8`, `space-y-5`, `rounded-lg`,
`text-2xl` and no shadow at all.

## The drift this replaced

Parsed off `a7bebad` with the same brace-aware opening-tag reader the focus regression
test uses — `git grep` alone under-counts, because most controls receive their class
through a multi-line `cn(...)` rather than a quoted string:

- **26 controls in 17 distinct spellings.** The plain bordered button alone had five:
  `px-2`, `px-2.5`, `px-3`, once with `inline-flex items-center`, once with `shrink-0`,
  once with neither. Its destructive sibling had three more.
- **The page shell written out 11 times across 5 files**, in five reading widths
  (`92rem`, `6xl`, `3xl`, `xl`, `md`) and three padding rhythms (`p-6 sm:p-8`, `p-8`,
  `px-6 py-14 sm:px-8`).
- **Seven raw `<button>` elements, zero focus styles between them.** The one
  `focus-visible` declaration in the whole fragment was `sidebar-nav.tsx`'s `ring-2` on
  the nav links — so the single control that answered the keyboard drew 2px where the
  vendored `Button` draws 3px, and every other one was silent.

None of that is visible while reading one file, which is the point: "make the buttons
calmer" was an 18-file edit that missed one every time.

## Three rules

**1. A pack may loosen, never collapse.** Every spacing class reads
`max(<floor>, var(--business-space-*, <fallback>))`. Running the compiler's own
`classifyDensity` over the library, **309 of 416 packs come out `compact`**
(inline/stack/region = 0.5/0.75/1rem) against 100 `spacious` and 7 `airy`. Binding page
padding straight to `region` would hand three quarters of the library a 1rem desktop
gutter. The floor keeps the page legible; the token is still what lets the 7 `airy` packs
(1/1.5/2.5rem) breathe. Industry theming stays possible in the direction it is useful.

**2. Colour only through semantic tokens.** No `dark:` variant appears anywhere in the
renderer. `business-theme.css` re-declares `--business-color-*`, the chart palette, the
status palette, `--destructive` and both shadows under `:root:root.dark`, so `bg-card`,
`text-muted-foreground`, `border` and every `var(--business-shadow-*)` flip on their own.
A `dark:bg-slate-800` would pin one pack's idea of dark over all 416 and defeat that.

**3. Classes are complete literals.** Tailwind extracts candidates from raw file text, so
a class assembled at runtime does not exist in the compiled CSS. Compose with `cn()`,
never with `+` or a template literal across a class boundary.

Rule 3 is not theoretical. The first cut of the elevation constants wrapped them the way
the rest of the file wraps a long class — `'hover:shadow-[' + SHADOW + ']'` — and
Tailwind's own scanner (`@tailwindcss/oxide` 4.1.14, run over the file) extracted 534
candidates from the file as it then stood and neither of those two. Both compiled to nothing, silently, with no
shadow on the page and no error anywhere. Wrapping *between* class names is fine, because
the break lands where a space already was.

## Decisions, by axis

**Typography — a five-step ladder, not five font sizes.** `TITLE_HERO`, `TITLE_DISPLAY`,
`TITLE_PAGE`, `TITLE_SECTION`, `TITLE_CARD`. A surface picks its rank by how much of the
product it is; the family comes from `--business-font-display`, which no file read before,
so an editorial pack's display serif finally reaches a heading instead of everything
rendering in `body`. `UTILITY_FAMILY` is exported separately for figures —
`--business-font-utility` is a monospace stack in **416 of 416 packs**, which is what a
money column wants: same-width digits, aligned on the decimal by construction.

**Spacing — six roles, one rhythm.** `PAGE_PAD` (gutter, `stack` on phones and `region`
from `sm`), `PAGE_STACK` (between a page's own blocks), `SECTION_GAP` (between peers),
`INLINE_GAP` (things on one line), `SURFACE_PAD`, `PANEL_PAD`. A landing page gets its own
pair — `LANDING_BAND`, `LANDING_GAP` — with floors one step up and a fixed vertical
rhythm, because a `compact` pack means compact *data*, not a marketing page with no air.

**Surfaces and borders — one radius decision, taken from the pack.** Controls keep
`--radius` (the control radius, already wired); cards, table frames and panels take
`--business-radius-surface`, which nothing read before. `RADII` pairs them — sharp
0.25/0.375, small 0.375/0.5, medium 0.5/0.75, soft 0.75/1 — so a surface is always the
softer of the two and the difference is the pack's, not a number picked here. Three
surfaces exist because they behave differently, not because they look different: `SURFACE`,
`SURFACE_FRAME` (clips to its radius, for a frame holding its own scroller) and
`SURFACE_QUIET` (chrome around content — a picker rail, a header strip).

**Elevation — nothing is raised at rest.** When every surface floats, none of them reads
as raised and a selected card has no way left to say so; the vendored `Card` dropped its
blanket `shadow-sm` for the same reason. `ELEVATION_ON_HOVER` is the only surface shadow
and it is a transition, not a resting state. `ELEVATION_OVERLAY` is the exception: an
overlay covers page content and has to read as being in front of it. Both read the pack's
compiled shadows, which is also what makes them survive dark mode — the single `shadow`
in the renderer before this was a hardcoded `hover:shadow-md`, a fixed black at a fixed
opacity, invisible on a dark canvas.

**行与卡片上的动作 — 通用动词只画图标,业务动词带字。** 一张列表行、一张看板卡、一张画廊
卡上都是同一组控件:`查看` / `编辑` / `删除` 三个通用 CRUD 动词,加上这个产品自己的生命周期
步骤与声明命令。三个通用动词走 `ICON_ACTION`(眼睛 / 铅笔 / 垃圾桶,`title` + `aria-label`
两条路都留着字,44x44 的命中区一点没动),业务动词保留文字。判据是层次那一条:操作不是数据,
它该占一行的 10% 而不是三成。实测本仓一份餐饮产物在 1440 下,改之前订单明细的操作列
**342px / 表宽 1199px = 28.5%**,而滚动容器只有 1134px —— 表格溢出 65px,`删除` 有一段落在
容器外;员工表 450/974 = 46%,菜品表 412/1134 = 36%。看板那一侧更贵:一张 223px 高的卡上,
四个带字按钮换行成两排占掉 70px。换成图标之后订单明细的表宽回到 1134,溢出归零,数据列各自
变宽;看板四个控件回到一排。三个动词的可见文字没有消失,只是从静止态挪到了指针停下来的时候
——`nameless`/`小于 44px` 两项在六个页面上实测都是 0。

**页头 — 命令、数据搬运、筛选是三层,不是一排。** 一张列表页的页头此前是一个 `flex-wrap`,
里面平铺着这一页的全部控件。实测(餐饮产物,订单明细):1440 下十一个等重控件折成两排、页头
109px,而**主操作「新建」落在第二排**;390 下四排、301px。改成三层之后是 57px / 2 个控件 /
一排,390 是 149px。层的划分不是重排,是问「这个控件改的是什么」:主操作写这张表(留在页头
行尾,`ms-auto` + `shrink-0`),导出与批量导入搬的是数据(收进「更多」的折叠区),状态筛选片
改的是看哪些行(挪到页头那条规则**下面**,和记录在一起)。批量条同理,画在表格正上方。
一条随之而来的判据:**折叠区要么渲染要么不渲染,不许 `hidden`** —— 看不见却还在 DOM 里的按钮
对数控件的门是存在的,对 Playwright 是点不动的。

**表单的错误落在字段上,不只落在顶上那段汇总里。** 汇总是一份交付被验收点名要来的东西
(「Submitting an empty required form focused the first invalid control but did not display
a prominent validation summary」),它留着;但实测提交一张空表单时,四个被点名的字段本身
**没有任何标记** —— 没有 `aria-invalid`,没有红框,读的人拿着一份名单回表单里逐个找。现在
七种控件(文本、长文本、数字、选项、关系、多选组、文件、日期区间、复选框)都接同一个
`invalid`:红边、`aria-invalid`、`aria-describedby` 指向控件正下方那一行。**写成一个常量而
不是逐分支重复** —— 这一格里控件种类很多,漏接一种就是「有的字段标红有的不标」,比一个都不标
更难读。

**Focus — one ring, the vendored `Button`'s.** `FOCUS_RING` is that ring verbatim, so a
`<button className={SECONDARY_ACTION}>` and a `<Button variant="outline">` focus
identically. `FOCUS_WITHIN_RING` is the same ring drawn by a wrapper whose focusable
element is nested inside it (a radio in its own label), where `:focus-visible` on the
wrapper never fires because the wrapper is not what the browser focused. The 44px touch
floor lives in the module-private `CONTROL_BASE` that all four action constants extend, so
no control can be spelled without it.

## Traps worth not re-discovering

- **`object-[var(--business-image-fit)]` emits `object-position`, not `object-fit`.** The
  arbitrary-property form `[object-fit:var(...)]` is the one that works. It is moot here:
  `--business-image-fit` is the literal constant `"cover"` at `compile-theme.mjs:384` for
  every pack, so reading it would buy nothing and cost a token that looks per-pack and
  is not. Deliberately unread.
- **`[data-visual-contract]` scoping is dead in this pipeline** (see the table above).
  Anything added to `VIEW_CHROME_CSS` will not reach a nocode app.
- **窄视口的列表不是表格了,但表宽还是表格算法算的。** `record-table.tsx` 在 `lg` 以下把行
  摊成块、把格摊成 flex(`STACK_ROW` / `STACK_CELL`),列宽从那一刻起不表达任何东西 —— 可
  自动表格算法仍然在算它。实测 390 视口的订单明细:「菜品明细」那一格贡献
  56(标签)+ 16(间距)+ 288(`max-w-[18rem]` 的值)+ 24(内边距)= **384px**,而滚动容器
  只有 356px,于是**每一行的每个值都在右边缘被切掉**(`ORD-000`、`¥25.0`、`2026/8/28 09:0`)。
  值那一侧带着 `truncate`(`overflow:hidden`)本该让 flex 收缩,可收缩发生在表宽定下来之后。
  答案是 `max-lg:table-fixed`:表宽钉回容器的 100%。同一趟里勾选格的 `w-10` 也要收进
  `lg:` —— 摊开之后那一格是一整行「选择这条记录 ▢」,144px 的内容被 40px 的宽度提示夹住。
- **原生控件自己画的那些字,说的是浏览器的语言,不是产品的。** 一份 zh-CN 产品的每一个
  日期字段上印着 `mm/dd/yyyy`、每一个日期时间字段上印着 `mm/dd/yyyy, --:-- --`、每一个
  文件字段上印着 `Choose File` `No file chosen`。这四句**换不掉**:逐个试过 —— `lang="zh-CN"`
  写在 `<html>` 上、写在 `<input>` 自己身上、chromium 起 `--lang=zh-CN`、Playwright context
  `locale: 'zh-CN'`,四样一起上,渲染出来一个字都没变(评测用的正是这个 headless chromium,
  它只带 en-US 那一份资源)。`::file-selector-button` 只能改按钮的**样子**,而「没有选择文件」
  根本不是那个按钮的一部分。
  两个答案都是「产品自己画一个」:文件选择器把原生 input 收进一个包裹 `<label>` 的 `sr-only`
  里,按钮与读数自己画(`id`/`name`/`data-qa-field`/`required`/`accept`/`multiple` 全留在原来
  那个 input 上,所以 `setInputFiles` 与 `checkValidity()` 一个字没变);日期控件在**空着且
  没有焦点**时把自己的字涂成 `text-transparent`,让一块 `pointer-events-none` 的本地化占位
  露出来,聚焦或填上值就让位 —— 正在编辑的人需要看见 chromium 的分段编辑器。占位文案在
  `entity-form-copy.ts` 的 13 语区表里(`datePlaceholder` / `timePlaceholder`),中日韩阿用
  单位词(年 / 月 / 日),拉丁语区用各自的掩码(de `JJJJ-MM-TT`、fr `AAAA-MM-JJ`)。
- **`SHELL_HEADER_TOB` does not exist and should not.** `render-app.mjs` had an
  `audience === 'toc' ? … : 'border-b p-4'` ternary computing a bordered header bar for a
  branch that never rendered one — a ToB console is a sidebar column with no header row.

## How this is held

`tests/nocode.test.mjs`. Six of its tests are this foundation, and each was
mutation-tested — the defect was introduced, the test was confirmed to fail with the right
message, the defect was reverted:

| test | fails when |
|---|---|
| every class is a literal Tailwind can find | a constant is assembled with `+` across a class boundary |
| a pack can loosen but never collapse | a `var(--business-*)` loses its fallback, or a spacing token escapes its `max()` floor |
| nothing hardcodes a colour or a colour scheme | a `dark:` variant or a Tailwind palette class (`bg-slate-800`) enters the renderer |
| every hand-rolled control takes focus visibly | a `<button>` is added without a focus ring or an action constant |
| the 44px touch floor cannot be spelled out | an action constant stops extending `CONTROL_BASE`, or loses `min-h-11` / `ring-[3px]` |
| no export nobody imports | a constant is left in the vocabulary with no caller |

The first test is the load-bearing one, because a class that fails to compile fails
silently: it imports the module, splits all 36 exports into their 97 distinct classes and
requires every one to appear verbatim in the file's own comment-stripped source. Node 24
strips TS types natively, so this asserts the module's real runtime values rather than a
regex over its text.

Reproduce:

```bash
cd no-code/dajgo-nocode
node --test 'tests/*.test.mjs'            # the whole suite, ~5s
```

The whole vocabulary was also checked against the real extractor rather than by reasoning
about it — `@tailwindcss/oxide` 4.1.14's `Scanner`, pointed at the file: 600 candidates,
0 of the 97 classes missing. That check is what caught the two dead elevation constants.

## The visual half: one pass, and what it may not touch

`nocode compose <root> --review` is the same offer for layout that `fixtures --review` is
for data: it reports the distinct `role × canonicalKind` pairs this product actually has,
the Views under each, the pack's own sentence about them (`viewPresentation[].composition`
on a shipped pack, `entityPresentation` on a derived one), the settings currently in force,
and the closed vocabulary an answer may use — `density`, `emphasis`, `grouping`, `media`.
Answer it with `nocode compose <root> --stdin`.

No sharding here and none needed: the decision space is the number of pairs, not the number
of pages — 4 on a 62-View hotel console, 9 on an 18-View support console.

**This is not a CSS review, and there is no honest way to make it one.** Colour, typography,
spacing, radius and elevation are compiled per pack into `business-theme.css`; the class
vocabulary that reads them is `structures/design-system.ts`, shared by every generated app
and held by its own tests and forge's `styles` gate. Neither is a per-product decision. A
derived product's palette and type pairing are authored upstream, in `derive`'s own
`visualSystem`.
