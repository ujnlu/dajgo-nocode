# The generated shell: navigation, the ToB dashboard band, the ToC landing

> **Owns:** What `scaffold` draws around the pages: the per-audience navigation shell, the ToB dashboard summary band, and the single ToC landing composition.
> **Read when:** `preview` is open and the navigation shell, a ToB dashboard's header band or a `toc` landing page is wrong on screen.
> **Never:** Never invent an actor byline in `RecentUpdates` or set `KIND_CAPABILITIES.Dashboard.chart` true; ToC has one landing composition, not a gallery.

Read this when the navigation shell, a dashboard's header band, or a `toc` app's landing
composition is in question. Routed from SKILL.md's progressive context routing table.

## The shell is generated too, and differs by audience

`scaffold` writes `client/src/App.tsx`, so the navigation is this skill's to get right
rather than an author's. The two audiences get structurally different shells:

- **`toc`** — a header row sharing the landing hero's own tint, described under "ToC"
  below.
- **`tob`** — a sidebar column: brand, a search box, the destination list, and the role
  switcher on the last line. A console compiled from a real PRD routes 59 Views, and no
  amount of styling makes 59 destinations work as a header row — the shipped `ViewNav`
  collapses past 12 into "12 links + 更多 47", which is a shorter row of the same wrong
  thing. `assets/manus-web-dev/scripts/navigation-shape.mjs` names what a navigation
  past 12 owes its reader: a search input, grouped destinations, and a coverage count.
  Two of the three are here.

**Grouped, since `NavigationContract` grew a `group`.** This paragraph used to record the
opposite as a real gap — `{view, label, roles}` carried no notion of which capability
group a destination belonged to, and clustering entity names would have presented a guess
as structure. The fix landed where it belonged, on the contract: `navigation[].group` is
declared, `contract-translation.ts` translates it through `translations.navigationGroups`,
and `SidebarNav` draws the column under those headings.

**And the header row above the content prints that group, not the page's title.** The bar
is `[收起] <一行小字>`, and that small line was `CONTRACT.views…title` — the same words as
the `<h1>` 40px below it. Measured on a 餐饮 console at 1440: 顶栏「订单明细」/ H1「订单明细」,
one word twice on one screen. The `<h1>` cannot be the one to give way — it is the page's
only level-one heading, browser QA reads page identity off it, and the acceptance review
reads accessibility off it. So the bar takes the **parent** segment instead, which is the
half the `<h1>` cannot say: 「前厅」 over 「订单明细」 reads as a path, 「订单明细」 over
「订单明细」 reads as a repeat. A product that declares no groups falls back to
`CONTRACT.name`, which is what the collapsed-rail state (`desktopCollapsed`) needs anyway
— with the rail hidden that bar is the only place the product is named.

Three template changes this depends on, all in dajgo-forge's own
`templates/web-db-user/client/src/business`, all additive with defaults that leave every
existing forge app rendering exactly what it rendered before: `ViewLink` sets
`aria-current="page"` on the link matching the current route (the current route lives in
wouter's state, so nothing else gives a stylesheet a handle on "you are here"), and
`ViewNav` takes `collapse` and `filter`. **They reach a packaged install only after
dajgo-forge's own dist is rebuilt and this skill is repackaged over it** — until then a
zip install renders the sidebar without its active-destination highlight.

## ToB: what a dashboard's header band draws

`DashboardView` used to open on its entity grid — a card per entity holding a count and
three preview rows. `dashboard-summary.tsx` puts three panels above it, and each one is
gated on data the contract actually has rather than on a shape that looks good empty:

* **`SummaryTiles`** — up to four tiles, one per entity on the View. The headline is the
  sum of the entity's measure field (a money type first, then any numeric), and the count
  of records when it has neither, which is always true and always meaningful. The line
  under it is the lifecycle's first declared state with its count, or `共 N 条` when the
  entity declares no lifecycle. 70% of the corpus's entities carry a numeric field, 98% a
  lifecycle.
* **`TrendCard`** — a recharts area over the first entity's date field, bucketed by day,
  measured by the same field the tile totals. **It returns null below two distinct days.**
  A card headed 走势 drawn over a single column is a claim the data does not support, and
  fixtures land on one day often enough that this is the common case, not the edge one.
* **`RecentUpdates`** — five records by `updatedAt` descending, each with a relative
  time (`Intl.RelativeTimeFormat`, so the locale decides the wording) and a `ViewLink` out
  to the rest of them. `createdAt`/`updatedAt` reach the client on every record of every
  product, so the panel itself has no precondition at all. **The link does** —
  `recordExitView` (`view-destinations.ts`) takes the first View that is not this page,
  holds this entity, is reachable by this actor, and is a records surface (`List` first,
  then `Gallery`/`Board`/`Calendar`/`Timeline`; never a `Form`, `Chart`, `Detail` or
  another `Dashboard`). A product with no such View gets no link. Do not go back to
  `CONTRACT.views.find(v => v.entities.includes(entity))`: a Dashboard names its own
  primary entity, so the first match is this page and the link points at itself.

**It names no actor**, and that is the one thing to preserve when extending it. The
generic store writes `manus_audit` but exposes no read path, so "李明 更新了 SAL-0002" is
a sentence this skill cannot source — it could only be invented, and an invented byline
on a real record is the same defect class as an invented field value.

`KIND_CAPABILITIES.Dashboard.chart` stays `false` despite the area chart: the audit's
chart precondition is weaker than `TrendCard`'s own, so claiming it would silence
`intent-unrendered` on the date-less Views where the card draws nothing.

### 页面的排法,以及「同一份分布只画一次」

自上而下:**读数带 → hero + 最近更新 → 构成 → 待办 → 经营日历 → 实体卡**。这不是口味,是
Stripe / Linear / Vercel 那类后台仪表盘收敛出来的同一个形状 —— 先回答「一切还好吗」,再
回答「生意怎么样」,细节靠下钻,而不是把细节塞进卡里。

* **读数带** — `MetricTiles` / `SummaryTiles`。列数跟着读数的个数走(`kpiBandColumns`),
  四个读数排四列,不再是写死的三列加一个孤儿。口径那行小字(`实体 · 列 · 聚合`)只在它说得出
  标题里没有的东西时才画;一个纯计数的 metric 底下不再印「订单 · 计数」,那句话挂在瓦片的
  `title` 上。
* **hero** — 页面声明过趋势型图(`chartType` 不是 `pie`/`donut`)时,那些图占 1.7fr 的主栏,
  `TrendCard` **不画**:渲染器自己猜的走势和作者声明的走势是同一根时间轴上的同一列金额。
  没有声明时才回到 `TrendCard`。右边 1fr 是 `RecentUpdates`。
* **构成** — 声明的环/饼图,加上声明图没有覆盖到的生命周期实体的 `LifecycleBreakdown`
  (仍然上限二),加上 `CompositionCard`。三者都不画时整格 `empty:hidden`。
* **经营日历** — 见下一段。
* **实体卡** — 记录行是**一行一条**:主字段 + 一两个关键字段 + 状态芯片,数字等宽右对齐。
  主卡 6 行、次卡 5 行(`perCard` / `perSecondaryCard`)。

**同一个「实体 × 状态字段」的分布,整页只画一次。** 实测一份餐饮门店产物,它被画了四遍:
顶部声明的环图、环图卡里的文字版百分比 + 漏斗行、「待办与风险」的芯片行、底部实体卡卡头上的
芯片行 —— 再加上页面中段第二张同实体的环图,一屏里同一句话说五遍。判据由
`distributionsDrawnBy`(`chart-series.ts`)在页面上算一次,往下发:

| 画在哪 | 出处 | 现在 |
| --- | --- | --- |
| 声明的环图 | `DeclaredDashboardCharts` → `ChartPanel` | **留下**,并且长出了自己的图例(色点 + 名字 + 数与份额) |
| 环图卡里的百分比行 | `ChartPanel` 卡底的 `ul[data-share-percent]` | 变成上面那个图例;不再是卡底第二段文字 |
| 环图卡里的漏斗行 | `ChartPanel` 的 `ol[data-funnel]` | 首页不画(`compact`);Chart 页照旧 |
| 每张图表卡的导出 | `ChartPanel` 的 `TabularExport` | 首页不画 —— 页头已有整页导出;Chart 页照旧 |
| 「待办与风险」芯片 | `ActionQueue` → `EntityQueue` | 分布画过的实体只剩逾期与数据缺口;一条都不剩时整块不画 |
| 实体卡卡头芯片 | `EntityCard` 的 `stateBreakdown` | 分布画过的实体不再画;状态回到每一行自己的芯片上 |
| 第二张同实体的环图 | `LifecycleBreakdown` | 只补声明图没有画到的实体 |

### 列表页页头是三层,不是一排十一个控件

`entity-list-view.tsx` 的 `PAGE_HEADER` 曾经是一个 `flex-wrap`,里面平铺着这一页的**所有**
控件。实测一份餐饮产物的订单明细:

| | 改前 | 改后 |
|---|---|---|
| 1440 页头高 / 控件数 / 排数 | 109px / 11 / 2 | **57px / 2 / 1** |
| 1440 主操作「新建」的位置 | **第二排**(y=140,第一排在 y=88) | 第一排行尾(y=88) |
| 390 页头高 / 排数 | 301px / 4 | **149px / 1** |

那十一个是:六个状态筛选片、导出 CSV、复制为文本、导出 Excel、批量导入、新建。它们全是
`SECONDARY_ACTION` 的邻居,只有最后一个是 `PRIMARY_ACTION` —— 而在 1440 上它被前面十个挤到了
第二排去。分层不是把它们重排,是承认它们不是同一类东西:

1. **命令层**(页头那条规则**以上**,`ms-auto` 钉在行尾):`更多` + 主操作。`shrink-0` 保证
   主操作在任何视口下都在第一排的最后一个位置。
2. **数据搬运层**(`更多` 的折叠区,`w-full`,默认合上):导出 CSV / 复制为文本 / 导出 Excel /
   导出 PDF / 批量导入,以及剪贴板写不进去时那块兜底文本。
3. **筛选层**(规则**以下**,和记录在一起):状态筛选片、存下来的筛选、「保存筛选」。规则是
   页头的收口 —— 上面是这一页是什么、能对它做什么,下面是正在看的是哪一批。

批量条(勾了行才出现)也从页头搬到了表格正上方:它作用的是下面那些行,而留在页头里的代价是
选中之后「已选 N 条」和 N 个转换按钮又一次把「新建」推到第二排。

**折叠区是条件渲染,不是 `hidden`** —— 一个看不见却还在 DOM 里的按钮,对数控件的门是一个存在的
控件,对 Playwright 又是点不动的,两边都会读错。代价落在证据那一侧,而且两端一起改了:
`scripts/smoke.mjs` 的 `observeExports` 按 `button[data-export-capability=…]` 在页面上数导出
按钮,所以它现在先按 `[data-toolbar-more]` 再数。`tests/toolbar-more-both-ends.test.mjs` 同时
读渲染器和探针 —— 这个仓库为「约定只写了一端」付过账,不想再付第二次。

### 记录页开头那条带子:芯片给状态,条子给份额,中间不再夹一行字

`CollectionSummary`(`collection-summary.tsx`)是每一张列表 / 画廊 / 看板页开头的那张卡,
它存在的理由写在文件顶上(`visual-judge` 的 `whitespace`,60 个页面里 31 个不过,而不过的
全是「只画记录、不画第二区」的那三种页面)。它画三样东西:一个度量的标题数、一排状态芯片、
一条分段的份额条。

**芯片和条子之间不再有一行「分布」。** 那一行是给**图形**命名而不是给**主题**命名 —— 读者
从上面那排芯片已经知道这是哪几个状态、各几条,而「分布」两个字只说了下面那条彩带是一张分布
图,正是基线里 chartjunk 那一条点名的东西。员工表最能说明问题:那张卡上没有度量,整卡的内容
就是三个芯片、一行「分布」、一条没有任何刻度的彩带。现在条子直接贴在芯片行下面,成了它们
自己的色带 —— 芯片给状态与条数,条子给份额,颜色一眼对得上(段的颜色本来就取自芯片的
`statusSwatch`,不是按序取图表色板)。那个词挂在条子的 `title` 上。每张记录页省掉一行字
加一段间距,实测 40px。

### 经营日历:太密不画,太稀不摊开

`MonthGridBand` 早就有上限 —— 最忙的一天超过 `LEGIBLE_ENTRIES_PER_DAY`(6)就整块不画。
现在有下限:整月不足 `GRID_EARNS_ITS_SCREEN`(30,约每天一条)时网格**默认收起**成一行
「2026年8月 · 12 条记录 · 订单」。网格与议程仍然在 DOM 里(记录、`data-record-id`、点开详情
一个不少),只是不再为十二条订单在 42 个格子里占掉 600px。判据是条数,不是读者点过什么。

## ToC: one landing composition, not yet a gallery

`render-app.mjs` reads `industry/final-app-definition.json`'s `audience` at scaffold
time and bakes it into `view-registry.ts` beside the canonicalKind decision.
`ViewRenderer` uses it for exactly one branch: a `toc` app's `Dashboard`-kind View
(almost always its home page) renders through `ToCLandingView` — a hero (product
name, subtitle, a CTA to whatever View lets the current role create the product's
primary entity) plus content-teaser cards for the rest — instead of `DashboardView`'s
per-entity stat grid. Verified with a headless browser against a real scaffolded app,
not just typechecked: the hero, the CTA's navigation, and the destination form's
create-and-persist all confirmed working end to end.

**What this is not yet**: a gallery matched by industry vertical and visual style
(the plan this started from). One composition, applied by audience alone — every
`toc` app's home page has the same hero-then-sections skeleton; only the copy, the
data, and the pack's own compiled color/type tokens differ. Three principles were
pulled from `static-product-ui` (a sibling skill built for hand-authored, per-route,
image-generated static products — a different, slower paradigm that was evaluated
and rejected as a "polish pass" on top of this one, precisely because it assumes no
real backend and authors each route with a model; see its `references/visual-*.md`)
and turned into fixed rules, not per-app creative decisions:

- The header shares the hero's own tint and drops the border between them on `toc`
  apps, so navigation and hero read as one top-fold surface instead of a plain admin
  bar sitting above an unrelated section (`tob` keeps the plain bordered bar — an
  operator's tool has no hero to blend into).
- Every control and body-text default is 14px or larger; a 12px CTA button found by
  this audit was the one violation in the whole template fragment.
- Each content entity gets its own titled, alternating-tint section instead of every
  entity's records sharing one undifferentiated card grid — closer to a narrative
  sequence than a single content dump, still driven entirely by `@/contract` data.

What was *not* pulled in: real image generation and per-route asset placement (the
single biggest reason `static-product-ui` output looks finished, and the one thing
that cannot be added without reintroducing a model round trip per page — the exact
cost this skill exists to avoid).

Two real bugs surfaced only by actually loading the page in a browser, both fixed:

- `findActionableView` first matched the CTA's *own* Dashboard View (which commonly
  lists its primary entity among `view.entities`) before ever finding the real
  destination — a button that linked to the page it was already on. Fixed by
  excluding the current View's own id from the search.
- `FormView` wrapped its whole content in `<ReadGate>`, which gates on `canRead` —
  and a public submission form (visitor may create, may not read others' submissions:
  `read: false, create: true`, the same shape the shipped packs' own
  `_submission_scope` rules write) showed "no permission" instead of the form it
  exists to show. `canCreate`, already checked above it, is this page's real
  authorization question; `FormView` no longer asks `canRead` as well.

## The data assistant: a chat panel for whoever may change records

`AssistantLauncher` (`components/structures/assistant-panel.tsx`) sits in both shells —
the ToB rail above the record search, the ToC header before it — and **draws nothing for
a role without a write grant**: read-only roles, visitors and signed-out readers get no
button, not a disabled one. The client pre-checks `useActor().permissions`; the server
answers the same question in `manusDomain.assistantStatus` and refuses every other
assistant procedure with FORBIDDEN, so a role that cannot change records cannot reach the
model through the API either.

What the panel does, and where each half lives:

- **Chat with tools** (`server/manus-domain/assistant.ts`). The model gets one tool per
  verb — `list_records`, `get_record`, `describe_entity`, `create_record`,
  `update_record`, `delete_record`, `transition_record`, `run_action` — and each tool's
  `entity` parameter is an enum of the entities *this role* holds that verb on. Every
  tool calls `domainRepository.*` with the real actor, so row scope, tenant columns,
  approval policies, state machines, business rules and the audit table all apply
  unchanged. There is no second permission model.
- **Writes are two-phase.** A read runs at once. A write stops at a `proposal`; the panel
  draws it as a confirmation card (verb, entity, record, the fields that change) and
  only `assistantExecute` on 「执行」 writes — re-reading the record's version first, so a
  row someone else edited in between is refused as CONFLICT. Decline is also a tool
  result, so the model knows the change did not happen. One write per step: a reply
  carrying two write calls proposes the first and answers the second as skipped.
  The card offers 「以后这类改动直接执行，不再询问」, remembered per verb × entity in the
  browser's `localStorage` for that role (an authorization, not a secret); a later
  proposal of the same kind executes at once and is marked 「已自动执行」. Deletion is never
  offered. The settings dialog lists every remembered kind with 撤销 / 全部撤销.
- **Keys are per account, several per account** (`server/manus-domain/assistant-settings.ts`).
  The gear button beside the launcher opens a separate settings dialog (not a tab inside
  the chat — a user asked for exactly that) listing the account's saved model
  configurations (`manus_assistant_profiles`, one of them in use; a legacy single-row
  `manus_assistant_settings` migrates on first read) with add / edit / use / delete, and a
  select on the chat input row switches the one in use. Each configuration offers presets — OpenAI (GPT / Codex), Anthropic (Claude), DeepSeek, and two
  proxy rows for any OpenAI- or Anthropic-compatible gateway — plus base URL, model and
  key. The key is AES-256-GCM encrypted with a key derived from `JWT_SECRET` (or a
  random secret the app stores on first use when none is configured), keyed by
  `actor.id`, and the client only ever reads back the last four characters. Saving with
  an empty key keeps the stored one. A deployment that sets `BUILT_IN_FORGE_API_KEY`
  works without any per-account key; the panel says so.
- **Attachments.** The paperclip takes images, CSV/TXT and Excel. `.xlsx` is read by
  SheetJS when the product installed the `import.xlsx` capability package and otherwise by
  `xlsx-lite.ts`, a dependency-free reader (zip via `DecompressionStream`, first worksheet,
  shared and inline strings; other worksheets are named in a notice); `.xls` needs SheetJS. A table is parsed in the
  browser; the model receives its columns, the first five rows and the row count, and
  can answer with `import_table(entity, attachmentId, mapping)` — a proposal the card
  shows as column → field; on 「执行」 the browser validates every row through the same
  `planImport` the import dialog uses (labels of closed options are accepted) and writes
  in transactional batches of 256 through `writeBatch`. The rows never reach the model
  or the assistant endpoint. An image goes to the model as a vision part (OpenAI
  `image_url`, Anthropic `image` block; a text-only model refuses it) and can be stored
  into an image field by the value `{{attachment:<id>}}`, which the browser replaces
  with the storable data URL (file name + SHA-256) before executing. Image bytes are
  not persisted in `sessionStorage`; after a reload the transcript keeps the text only.
- **MCP servers** (`server/manus-domain/mcp-servers.ts`, `mcp-client.ts`). An
  administrator (a role with `access: "*"`) can register external MCP servers in the
  settings dialog: name, Streamable HTTP URL, request headers (stored encrypted, read
  back as names only), enabled, and the roles allowed to use it (none checked = every
  role that has the assistant). Their tools join the model's tool table as
  `mcp__<server>__<tool>`; a tool the server annotates `readOnlyHint: true` runs at
  once, every other one stops at the same confirmation card as a write. The client is a
  dependency-free JSON-RPC implementation of the Streamable HTTP transport (JSON or SSE
  responses); stdio is deliberately not offered — it would let the person configuring
  it start processes on the product's host. An unreachable server is reported in the
  system prompt and never silences the rest of the assistant.
- **Documents.** Besides images and tables the paperclip takes Word (`.docx`),
  PowerPoint (`.pptx`), Markdown and JSON — their text is extracted in the browser
  (`office-lite.ts`, dependency-free, first 40k characters) and sent as an attached
  document; a multi-sheet workbook reads the first sheet and says so in a muted note,
  not an error. A PDF is not parsed in the browser: it is passed whole to the model
  (OpenAI `file` part, Anthropic `document` block, ≤ 5 MB), so a provider without PDF
  reading (DeepSeek) refuses it and the refusal is shown. PDF bytes, like image bytes,
  are not kept in `sessionStorage`.
- **Skills** (`server/manus-domain/assistant-skills.ts`) are procedures the administrator
  writes in the settings dialog: a name, one sentence on when to use it, the steps, and
  the roles allowed to see it. The system prompt lists only names and descriptions; the
  model calls the read tool `load_skill` (never confirmed, like any read) to get the
  steps when a task matches, then carries them out with the ordinary tools — a skill
  describes how, it grants nothing the repository refuses. Other roles see the names of
  the skills available to them in their settings dialog.
- **Composio** (`server/manus-domain/mcp-composio.ts`) is the one-click way to reach
  Gmail, Slack, Notion, GitHub and the other thousand-odd apps Composio wraps. The
  administrator pastes a Composio API key (from dashboard.composio.dev → Settings →
  API keys), optionally limits it to a few app slugs, and chooses who the connected
  accounts belong to: *each person* (default — the product creates one Composio
  session per account, `user_id` = the account id, so everyone authorises their own
  mailbox) or *the whole product* (one shared session, authorised once). Sessions are
  created through `POST /api/v3.1/tool_router/session` and stored in the server row;
  a session Composio no longer knows (404/410) is rebuilt once. The session's MCP
  exposes Composio's meta tools: `COMPOSIO_SEARCH_TOOLS`, `COMPOSIO_GET_TOOL_SCHEMAS`,
  `COMPOSIO_MANAGE_CONNECTIONS` and the wait tools run at once (searching and handing
  out an authorisation link change nothing); `COMPOSIO_MULTI_EXECUTE_TOOL` and the
  sandbox tools stop at the confirmation card. The system prompt tells the model the
  three-step flow (search → connect link → execute) and to give the link as Markdown.
  Only Composio's REST base URL is configurable (for a proxy); the MCP URL comes from
  Composio and is used as returned.
- **Conversations are not stored on the server.** The transcript lives above the dialog
  in the launcher's state and in this tab's `sessionStorage`, so closing the dialog, a
  trip to settings or a reload keeps it; the server receives the whole thing on every
  turn and keeps none of it. The person's own message is drawn before the model is
  called. Replies render through Streamdown (tables, lists, code, ```mermaid), which is
  why the template's `index.css` names `node_modules/streamdown/dist/index.js` in an
  `@source` line — without it the markdown is unstyled.

Cost per turn is the system prompt (entity catalogue; fields inlined while the compact
form stays under 6 KB, otherwise the model calls `describe_entity`) plus the tool
schema — 2–4k input tokens on a typical contract, up to ~12k on the largest packs.
`assistantChat` returns the provider's token usage with every turn.

Not covered: the frontend-only delivery (`frontend-runtime/`) has no server to hold a
key and ships no assistant; declare it as simulated AI there, as
[frontend delivery](frontend-delivery.md) already requires. A transition or command
declared with `reauth` cannot be run by the assistant — the repository refuses it without
the password round-trip the ordinary UI performs — and the model is told to say so.


## Running one of these: files, health, errors, retention, containers

Everything below is in every generated app with a server, whether or not the request
asked for it. None of it needs configuration to work; each piece names the environment
variable that changes its mind.

- **Attachments leave the database** (`server/manus-domain/file-storage.ts`). Up to this
  point an `image`/`file` column held the whole `data:<mime>;name=…;sha256=…;base64,…`
  string, which means the file itself lived inside `manus_records.data` — every `list`
  response carried a 4 MB contract scan, and one backup copied every attachment again.
  The repository now swaps that value at the **write** point for `/api/files/<id>`,
  stores the bytes by their SHA-256 through an adapter, and records one row in
  `manus_files` (entity, record, field, who uploaded it). Reading is `GET /api/files/:id`,
  which first asks whether this request's identity can read the record that references it
  — the uploader and an administrator are the fallback, and a file no record references
  has only that fallback. Two adapters ship: the local disk (`APP_DATA_DIR/files`,
  default) and any S3-compatible bucket, signed with a dependency-free SigV4 (the AWS SDK
  is in the template's manifest, but a deployment that has not configured S3 should not
  pay its start-up cost). Because the repository's writes are synchronous, bytes always
  land in the local spool first and an S3 adapter moves them up after the transaction
  commits; reads accept either location. Existing `data:` values in an older database are
  left untouched and keep rendering — they migrate when the record is next saved. There is
  no bulk migration, because that has to run in a window with no requests and a module
  should not decide that for whoever operates the app.
  `FILE_MAX_BYTES` (default 10 MB), `FILE_ALLOWED_MIMES` (comma-separated; the default
  list is images, PDF, Office and CSV), `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY`,
  `S3_SECRET_KEY`, `S3_REGION` (default `us-east-1`), `S3_PATH_STYLE` (default on),
  `S3_PREFIX` (default `files/`). All four of the first S3 variables are required
  together; any missing one means "not configured", and the local adapter stays.
- **`GET /api/health`** (`health.ts`) answers what a load balancer asks. "The process is
  up" is not health: a process that returns 200 may be holding a read-only database
  because a disk filled or a volume mounted wrong, so the probe **writes a row and reads
  it back** and the endpoint is 503 when that fails. It also reports the version from
  `package.json`, uptime, the outbox backlog, the webhook backlog when that table exists,
  and which storage adapter is live. Unauthenticated on purpose — it is probed by
  orchestration, and nothing it answers is record content.
- **Errors reach someone** (`observability.ts`). `reportError(error, context)` is the one
  entry point. With `SENTRY_DSN` set it posts a Sentry **envelope** over HTTP — three
  NDJSON lines, no SDK, since `@sentry/node` is 3 MB of transitive dependencies to perform
  one POST; a delivery that fails falls back to the local log rather than losing the error.
  Without a DSN it appends to `APP_DATA_DIR/errors.log`, rotated daily to
  `errors-YYYY-MM-DD.log` and kept for seven days. `installProcessHandlers()` reports
  `uncaughtException` and `unhandledRejection` and **does not exit**: Node's default would
  let a rejection inside a background sweep take away the form someone is filling in, and
  that sweep's failure is nothing to them. `trpcErrorHook(error, path)` skips the expected
  refusals (FORBIDDEN, NOT_FOUND, a quota ceiling) — reporting those buries the real
  defects. `metricsMiddleware()` times every request to `finish`, and `GET /api/metrics`
  returns request counts, per-path p50/p95 (paths are normalised, so `/api/files/<id>` is
  one row and not ten thousand), 5xx counts and the last error's timestamp.
  `SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `SENTRY_RELEASE`, `ERROR_LOG_DAYS` (default 7),
  `METRICS_TOKEN` (unset = `/api/metrics` is open like `/api/health`; set = it requires
  `Authorization: Bearer <token>`), `MANUS_EXIT_ON_UNCAUGHT=1` (restore Node's default
  for a deployment that runs under an auto-restarting orchestrator).
- **Data leaves on a schedule** (`retention.ts`). `manus_retention` holds one row: how
  many days the recycle bin, the audit tables, finished outbox rows, the error logs and
  unreferenced attachments are kept (90 / 365 / 90 / 7 / 30 by default). **0 means never
  clean** — a regulated product may be required to keep its audit forever, and that should
  not require an edit to the code. A sweep runs daily in-process (`startRetentionSweep()`,
  written like `outbox-sweep.ts`, because an app started with `npm start` on a review
  machine gets no platform heartbeat) and an administrator can run one on demand. Order
  is deliberate: the recycle bin is emptied first and attachments second, in the same
  pass, because a record's attachment only becomes an orphan once its snapshot is gone —
  restoring from the bin has to bring its files back with it. Only *finished* outbox rows
  (`sent`/`failed`) are removed; a pending retry is an undelivered notification, and age
  is not a reason not to send it. `GET /api/me/export.json` hands the signed-in person
  their own data — profile, the records they own or created, their audit rows — read
  through `domainRepository` with their identity, so a column their role may not read is
  absent from the export too.
  `MANUS_RETENTION_SWEEP=0` turns the daily timer off (for a deployment that drives the
  sweep from outside).
- **A container and a backup** (`Dockerfile`, `.dockerignore`, `docker-compose.yml`,
  `scripts/backup.mjs`, `scripts/restore.mjs`). Two stages on `node:22-slim` — Node 22 is
  not a taste, `node:sqlite` is a built-in and is unflagged from v22.13 — building with
  `npm ci` and running `node dist/index.js` as an unprivileged user. Everything the app
  keeps is under one directory, `/app/.data` (database and WAL, uploaded files, the
  generated session secret, `errors.log`, backups); it is declared as a volume, and a
  container started without one starts empty every time, which reads as "the app forgot
  everything" rather than as a missing mount. The healthcheck curls `/api/health`.
  `npm run backup` takes a consistent copy **while the app runs** — SQLite's own online
  backup (`backup()` from `node:sqlite`, `VACUUM INTO` on an older runtime), never a file
  copy: in WAL mode part of the committed state is in `app.sqlite-wal`, so `cp` produces a
  torn database that opens fine and is missing the last transactions. Attachments are
  hard-linked into the backup (content-addressed bytes are never rewritten in place), so
  the second backup of 4 GB of files costs kilobytes. `npm run restore -- <stamp>` reports
  what it would do and needs `--yes` to act; it parks the current database and files
  beside the new ones rather than deleting them. Stop the app first — a restore under a
  running process is overwritten by that process's own open handle.
  `APP_DATA_DIR` (default `.data`), `BACKUP_KEEP` (default 7), plus the template's
  existing `PORT` and `JWT_SECRET` (set it in production, the same value on every replica;
  absent, each instance generates one into the data directory and says so).

**Local SQLite is the default, and it is the right default** — no service to run beside
the app, an atomic backup, a restore that is one file. It is not the only option any
more: a request that names MySQL or Supabase gets that database, and the section at the
end of this file says how. What stays true is that the choice is made once, at scaffold,
from the request — never by handing a delivered SQLite product a connection string and
hoping. The backup and restore commands above are SQLite's own and exist only on that
target; on a server-class database, backups belong to whoever runs the server.

## Accounts, the developer surface, notifications, audit and the plan

The five capabilities a delivered product is asked for the week after it is delivered,
in every generated app with a server. Their administrator is the role the contract gives
`access: "*"`; every other role sees exactly the parts that belong to it.

- **Accounts of its own** (`users.ts`, `users-router.ts`). The evaluation accounts named
  in the delivery notes are how a reviewer gets in; they are not how a business runs. A
  product now carries `manus_accounts`: invite (a one-time token, a link, and an email
  queued through the outbox when the address is known), accept (the invited person sets
  their own password), disable, re-enable, reset to a one-time temporary password, change
  role, delete. Sign-in reads both sources, so the seeded accounts keep working. A
  disabled account cannot sign in **and its open tickets stop being honoured** — the
  session carries a version that the account row bumps. Every one of these lands in
  `manus_security_audit`.
- **Single sign-on, and a second step** (`oidc.ts`, `totp.ts`). Any OpenID Connect
  provider works from four variables — `OIDC_ISSUER`, `OIDC_CLIENT_ID`,
  `OIDC_CLIENT_SECRET`, optionally `OIDC_SCOPES` and `OIDC_DEFAULT_ROLE` — through
  discovery, authorization code with PKCE, and a mapping from the verified email to an
  account. Unset, the button is absent rather than broken. SAML is deliberately not
  offered: it needs certificate rotation and metadata exchange that no generated product
  can operate on its own. Two-factor sign-in is TOTP (RFC 6238) computed with
  `node:crypto`, enrolled by the person themselves from a manual key and an `otpauth://`
  link, with eight single-use recovery codes; an administrator can lift it for somebody
  who lost their phone, and that lift is audited.
- **A public interface** (`api-keys.ts`, `rest-api.ts`). `/api/v1/<entity>` speaks
  ordinary REST — list with paging and a text query, read, create, update, delete,
  transition, run an action — and `/api/v1/openapi.json` describes exactly the entities
  the calling key's role may reach. A key authenticates with `Authorization: Bearer`, is
  stored as a SHA-256 (the plaintext is shown once, at creation), carries a role, an
  optional expiry, and its own per-minute rate limit. The key **is** an identity: every
  call goes through the same repository as the UI, so row scope, approval, the state
  machine and the audit trail apply without a second implementation.
- **Outbound events** (`webhooks.ts`). A subscription is a URL, a secret, and a list of
  `<entity>.<action>` patterns. The sweep reads new rows of `manus_audit` — the same
  ledger the audit page reads, so an event cannot exist without a record of what caused
  it — signs each delivery `X-Signature: sha256=…` over the body with `X-Event-Id` and
  `X-Timestamp`, and retries on 1m/5m/30m/2h/12h. Twenty consecutive failures pause the
  subscription and notify the administrators, because a dead endpoint that is retried
  forever is how a product ends up rate-limited by somebody else. Every attempt is kept
  and any one of them can be replayed.
- **Notifications in the product** (`notifications.ts`). An outbox message addressed to
  an account is mirrored to a bell in the shell, as is an approval waiting on a role.
  Unread count polls every thirty seconds; opening an item marks it read and navigates to
  the record. Nothing here replaces the outbox — it is the same event, reachable without
  leaving the product.
- **The audit page** (`audit.ts`, `audit-router.ts`). Both ledgers, filtered by source,
  entity, action, actor and date, paged by cursor, and exported at
  `GET /api/audit/export.csv` with the filter the screen is showing. The export quotes to
  RFC 4180 and prefixes a cell starting `=`, `+`, `-` or `@` with an apostrophe, because a
  CSV of audit rows is opened in a spreadsheet by definition.
- **A plan and its ceilings** (`quota.ts`). `manus_plans` and `manus_subscription` carry
  seats, record count, attachment bytes and feature switches; a `free` and a `pro` plan
  are seeded. `quotaCheck` is asked at the two places a limit is real — creating a record
  and inviting a person — and refuses with `PRECONDITION_FAILED` and a sentence naming
  the plan. Payment is an adapter: `manual` (an administrator switches the plan) and
  `mock` (a two-step confirmation, so the flow is demonstrable) ship; a real processor is
  a third adapter and not a rewrite. A product delivered to one customer can ignore all
  of it — the seeded plan has no ceilings that a single-tenant install will reach.
- **One page for all of it** (`admin-settings.tsx`, routed at `/system-settings`, entered
  from the shell's rail or header by `settings-entry.tsx`). Six tabs: users, my security,
  developer, audit, plan, platform. The tab lives in the query string so an administrator
  can send a colleague a link to what they are looking at. The entry is drawn only when
  the server says this identity administers the product — absent, not greyed. "My
  security" is the one tab that belongs to everyone, and `/invite/:token` is outside the
  door entirely, because the person opening it does not have an account yet.

## The MySQL target: what changes, what does not, and what it costs

A request that asks for MySQL gets MySQL. `scripts/database-target.mjs` reads the intent
out of the user's prompt and resolves a target; `installDatabaseProvider` lays down the
`local-sqlite` adapter whole and then copies `ProviderAdapters/mysql/` over the top of it.
That overlay is three files, and it is small on purpose — everything else, all four
thousand lines of `repository.ts` and every router beside it, is the same code running on
the same contract. A fix to the domain layer reaches the MySQL build for free, and a file
that existed in both directories would be a file somebody had to remember to fix twice.

**What does not change.** The server is still the runtime authority. Approval, the state
machine, row and tenant scope, field-level permissions and the audit trail are decided in
`repository.ts` exactly as they are on SQLite, and they are decided before any SQL is
sent. The domain layer stays synchronous: `mysql2` is asynchronous and lives in a worker
thread, with the main thread waiting on `Atomics.wait`, so nothing above `database.ts`
knows the driver changed. Records still live in one `manus_records` table with a JSON
`data` column, and filtering, sorting, search and rollups still happen in JavaScript over
the rows that table returns — which is why the port is an adapter and not a rewrite.

**What changes, and why it is not cosmetic.** MySQL disagrees with SQLite about what
several of these declarations *mean*, and none of the disagreements are syntax errors:

- `TEXT PRIMARY KEY` is not a key. InnoDB refuses a TEXT column in any index without a
  prefix length, so every keyed column is `VARCHAR(191)` — wide enough for the ids this
  product mints, narrow enough that the composite keys stay inside InnoDB's index limit.
- **Collation decides identity.** MySQL's default utf8mb4 collation folds case, so `id`
  and `ID` would be one primary key, and `WHERE tenant_id = 'Branch-North'` would return
  every row of `branch-north` — a tenant boundary failing open. Every key, id and
  identifier column is therefore `COLLATE utf8mb4_bin`, matching SQLite's BINARY
  comparison. Free text keeps the case-insensitive default, which is what SQLite's `LIKE`
  does anyway, so search behaves the same.
- **`rowid` is a real column.** The webhook sweep replays the audit log with
  `SELECT rowid … WHERE rowid > ? ORDER BY rowid ASC`; MySQL has no implicit rowid, so
  `manus_audit` declares one as `BIGINT AUTO_INCREMENT` with its own unique key.
- **`FOUND_ROWS` is what makes optimistic locking mean the same thing.** By default MySQL
  reports rows *changed* for an UPDATE, so a write that matches the row and stores identical
  values comes back as zero — and `repository.ts` reads zero as "someone else got there
  first". The connection sets the flag so it reports rows *matched*, as SQLite does.
- SQLite's partial unique index (`… WHERE dedupe_key IS NOT NULL`) needs no equivalent:
  MySQL treats NULLs in a unique key as distinct, which is the same rule.
- **DDL commits an open transaction.** Several domain modules open a transaction and then
  declare their table inside it. On MySQL that would commit the transaction out from under
  the caller, so a failure halfway through would leave half the rows behind. The platform
  DDL is created up front instead, and those statements are dropped rather than translated.

**Environment.** `DATABASE_PROVIDER=mysql` selects the target at boot. The connection comes
from `DATABASE_URL` (`mysql://user:password@host:3306/database`) or from `MYSQL_HOST` /
`MYSQL_PORT` / `MYSQL_USER` / `MYSQL_PASSWORD` / `MYSQL_DATABASE`; the URL wins where both
are set. Missing configuration is refused at startup with the variable names that would fix
it, never silently fallen back to a local file. TLS is not configurable on this target yet —
the connection uses whatever the driver negotiates by default, so put the app and the
database on a trusted network, or terminate TLS in front of the database.

**`npm run db:push` is mandatory, and it is a deploy step.** On SQLite the schema appears
the first time the app imports `database.ts`. On MySQL the database is somebody else's, and
`server/manus-domain/migrate.ts` is what creates the thirty-two platform tables in MySQL's
own dialect and then reads `information_schema` back to name any that are missing. Run it
against a fresh database before the first boot and again after an upgrade. The manifest at
`.manus/provider-manifest.json` records `provisioningRequired: true` and the command, so
the delivery note can say it without a human remembering to.

**Not available on this target.** `npm run backup` and `npm run restore` are SQLite's
online-backup APIs and do nothing useful against a remote server — backups belong to
whoever operates the database. The container image's data volume still holds attachments,
the session secret and `errors.log`, but no longer the records. And the schema assumes a
server new enough to have `information_schema` column defaults and CHECK constraints
honoured: MySQL 8.0 or MariaDB 10.4 and up. It is exercised against MariaDB 10.11.

## Which database a product gets, and where that decision is recorded

The three targets above are not a flag somebody remembers to pass. They are read out of
the request, at `scaffold`, once — and this section is the whole of that mechanism,
because it was the missing half for most of this repo's life.

**What was wrong.** `scripts/database-target.mjs` has carried `local-sqlite`, `mysql` and
`supabase-postgres`, their dialects, their migration executors and a `resolveDatabaseTarget`
that refuses to guess, since before either pipeline existed. Nothing called it. A grep for
`resolveDatabaseTarget` or `installDatabaseProvider` across `no-code/dajgo-nocode/**` and
`new-sKills/**` returned one test and two comments. What actually decided the database was
one pair of literals in forge's `scaffold`:

    '--database-tool', String(flag?.('database-tool') ?? 'auto'),
    '--runtime',       String(flag?.('runtime') ?? 'auto'),

`--runtime auto` resolves to `local`, `local` resolves the tool to `local-sqlite`, and
`bootstrap-selection` then writes the `databaseIntent: {mode: 'local-runtime'}` that
satisfies the local-only provenance check. Every step is correct in isolation. Together
they meant a request saying "store the data in Supabase" in as many words was delivered on
SQLite, and no gate could report it — `verify` re-derives the expected target from the
artifact's own capabilities file, so an artifact that asked for nothing and got SQLite is
internally consistent with itself.

**How it is chosen now.** `new-sKills/scripts/database-request.mjs` reads
`forge/user-prompt.md` — the request as typed, which is on disk from `brief` onward — and
classifies it sentence by sentence, in both scripts. `MySQL` / `MariaDB` selects the MySQL
target; `Supabase` / `Postgres` / `PostgreSQL` selects the Supabase target. A sentence that
*refuses* a database ("不要用 MySQL", "do not use Supabase") and a sentence that disclaims
one ("不作为需求验收项", "out of scope") are not requests, and neither selects anything. A
request naming **two** databases is refused outright with `DATABASE_REQUEST_AMBIGUOUS`
rather than silently resolved, because the choice is fixed at scaffold and unrecoverable
afterwards (`DATABASE_TARGET_CONFLICT`). An explicit `forge scaffold <root>
--database-tool execute_sql|supabase_execute_sql` outranks the text, and is the answer to
that refusal.

**A request that names no database changes nothing.** That branch returns the same two
strings the line above always passed, `auto` and `auto`, so the selection, the target, the
provider manifest and every byte of the generated app are what they were. This is pinned
executably, not promised: `tests/database-target-wiring.test.mjs` reconstructs the
pre-wiring target from `bootstrap-selection`'s own source lines and asserts the wired one
is deep-equal to it.

**Where the decision is written.** Two files, for two readers:

- `generated-app/.manus/database-target.json` and `.manus/provider-manifest.json` are the
  artifact's own record, written by `create-vite-app` and `installDatabaseProvider`, and
  they are what `verify` validates against. They say *what*.
- `<root>/database-target.json` — beside `selection.json` and `brief.md`, written by
  `scaffold` — says *why*: the provider, whether it came from the request or a flag, the
  sentence it was read out of, the SHA-256 of the request text, the environment variables
  this target needs, and the manifest that was actually installed. It is written on every
  scaffold including the default one, because a file that appears only when something
  unusual happened is a file nobody learns to read.

**Where it is reported.** `nocode verify` grows a `database-target` gate. It reports on
every product, including the default one — `pass`, naming the SQLite file — because
`observation-evidence.mjs` checks a verdict by requiring `results` to line up one-for-one
with `STATIC_GATES + OWN_GATES`, and a gate that is sometimes there is wrong in both
directions: registered, every SQLite product's report is short a row; unregistered, every
MySQL product's report has one too many. Either way `judge --business` answers `unscored`
while `verify` itself is green. The gate does not read `provider-manifest.json`'s own
`provider` field to decide whether the adapter is there: that field is copied from the target, so it says `mysql` whether or not anything
MySQL-shaped was installed, and a check reading it would go green on a product that runs
on SQLite. It reads the runtime facade instead — whether
`server/manus-domain/database.ts` dispatches on `DATABASE_PROVIDER` and carries a backend
for this driver — and fails when it does not, because that is the difference between a
delivery on the requested database and a delivery that quietly is not. Required
environment variables that are absent on the machine running `verify` are a `warn`, not a
failure: a dev box legitimately has no `DATABASE_URL`, and what matters is that the
delivery note names them. The handover note (`nocode handover`) prints the same three
things — which database, why, and what to set — under **这个产品的数据库**.

**What is not available on a non-SQLite target** is listed per target in the two sections
above. The one thing common to both: the choice cannot be changed after `scaffold`. There
is no migration path from a scaffolded SQLite product to a MySQL one — say it in the
request, or scaffold again.

## How a synchronous domain layer runs on an asynchronous driver

The two sections above say which database a product gets. This one says how it reaches it,
because the answer is not "swap the driver" and the shape of it constrains what a fix to
`repository.ts` is allowed to look like.

**The domain layer is synchronous, and stays that way.** There are 221
`domainDatabase.prepare(...).get()` call sites across `manus-domain/`, and not one of them
awaits. `node:sqlite`'s `DatabaseSync` blocks the event loop for the duration of every
query, and the whole runtime — approval, the state machine, row and tenant scope, the
audit trail — is written in that style. `mysql2` and `pg` are promise-based. Rewriting
four thousand lines of `repository.ts` around promises is rewriting the product, so the
driver is made to look synchronous instead.

**`server/manus-domain/database.ts` is a facade over three backends.** It reads
`DATABASE_PROVIDER` (`local-sqlite`, the default, plus `mysql` and `supabase-postgres`) and
exports the same `domainDatabase` it always did, with the same three members: `exec(sql)`,
`prepare(sql)` returning `{run, get, all}`, and `isTransaction`. No file above it changes.
**Unset, nothing in the second branch runs**: no SQL is translated, no worker starts, and
the exported object is the `node:sqlite` handle itself — a product that said nothing about
databases behaves exactly as it did before the file grew a branch.

**The driver runs in a worker thread.** `sql-bridge.ts` starts `sql-worker.mjs`, hands it
one half of a `MessageChannel` and a `SharedArrayBuffer`, then for each statement posts the
request and parks in `Atomics.wait` until the worker stores a flag and notifies; the answer
is collected with `receiveMessageOnPort`, which does not need the main thread's event loop
to have run. The event loop is blocked either way — that is what `DatabaseSync` already
does — so the genuinely new cost is one thread handoff, which a network database's latency
dwarfs. A worker that dies mid-statement wakes the main thread instead of stranding it, and
a statement with no answer is abandoned at `SQL_BRIDGE_TIMEOUT_MS` (default 30s) rather than
hanging the process. A driver package that is not installed is reported as
`DATABASE_DRIVER_MISSING` naming the package, not as a resolution stack.

**`sql-dialect.ts` translates, statement by statement.** It is pure and unit-tested
(`new-sKills/tests/adapter-sql-dialect.test.mjs`) against the SQL harvested out of the
adapter's own source, so a rewrite that stops matching the real corpus fails. It covers the
constructs this codebase actually writes:

- `?` becomes `$1, $2 …` for PostgreSQL — after every other rewrite, and never inside a
  string literal, a comment or a quoted identifier, which are masked before anything runs.
- `INSERT OR IGNORE` becomes `INSERT IGNORE` / `ON CONFLICT DO NOTHING`; `INSERT OR REPLACE`
  becomes `REPLACE INTO` / an `ON CONFLICT (pk) DO UPDATE`. PostgreSQL has no upsert that
  does not name its conflict target, so the translator learns each table's primary key from
  the `CREATE TABLE` that went past, and **refuses** rather than guessing when it has none.
- `ON CONFLICT(x) DO UPDATE SET a = excluded.a` becomes `ON DUPLICATE KEY UPDATE
  a = VALUES(a)`. Assignments that are not reading `excluded` — `version =
  manus_records.version + 1`, the optimistic-locking bump — are left exactly as written.
- `PRAGMA table_info(t)` becomes the `information_schema` query it really is, aliased so
  callers still read `.name`. `PRAGMA integrity_check` still answers `ok`, because
  `migrate.ts` refuses to start otherwise. `journal_mode`, `busy_timeout` and
  `foreign_keys` are local-file concerns and are dropped, not translated.
- `INTEGER` becomes `BIGINT` on both targets. Every timestamp here is a millisecond
  `Date.now()`, which passed 2^31 twenty-four days after the epoch; a 32-bit column takes
  the write and hands back a different number.
- `TEXT` is sized when something indexes it. MySQL cannot key or index a `TEXT` column
  without a prefix length, so a column named by a `PRIMARY KEY`, a `UNIQUE`, a `DEFAULT` or
  a `CREATE INDEX` gets `VARCHAR(255)` and everything else keeps `LONGTEXT`. The index is
  usually a separate statement from its table, which is why the unit of translation is the
  whole `exec()` script rather than one statement.
- `INTEGER PRIMARY KEY AUTOINCREMENT`, `json_extract` (wrapped in `JSON_UNQUOTE` for MySQL,
  which otherwise returns the value with its quotes still on), `||` (rewritten to `CONCAT`,
  because MySQL reads the operator as OR unless the server runs `PIPES_AS_CONCAT`),
  `strftime`, and `COLLATE NOCASE`.
- `BEGIN IMMEDIATE` becomes `START TRANSACTION` / `BEGIN`; `RELEASE x` and `ROLLBACK TO x`
  gain the `SAVEPOINT` keyword both servers require. The facade also reproduces SQLite's
  rule that a bare `SAVEPOINT` outside a transaction opens one and that releasing the
  outermost savepoint commits — PostgreSQL rejects a savepoint outside a transaction block,
  and without this the demo seeder and every SAVEPOINT-wrapped test would fail there.

A construct outside that list is refused as `SQL_DIALECT_UNSUPPORTED`, naming it. That is
deliberate: SQL that means *almost* the same thing on another server is the failure mode
worth spending a hard error on.

**What the translator cannot paper over.** `MySQL`'s `affectedRows` counts rows *changed*
where SQLite's `changes` counts rows *matched*, so an update that stores identical values
reports zero — which `repository.ts` reads as a lost optimistic lock. The MySQL adapter
sets `FOUND_ROWS` on the connection to close that gap; it is a connection setting, not a
statement rewrite, and nothing in `sql-dialect.ts` can substitute for it. `CREATE INDEX IF
NOT EXISTS` is MariaDB and PostgreSQL syntax that MySQL 8 does not accept. And DDL commits
an open transaction on MySQL, which is why the platform schema is created up front rather
than lazily inside whatever transaction happens to be running.

## The Supabase target: the contract compiled into row level security

The MySQL target above changes the driver and nothing else — the server is still the only
thing that decides who may read a row. The Supabase target changes that, because a
Supabase product ships an anon key to the browser and `supabase-js` talks to PostgREST
directly. A rule that lives only in `repository.ts` is not a rule on that path.

So the contract is compiled twice. **Both ends enforce, and they enforce the same thing.**

**The server end is unchanged.** `repository.ts` still runs approvals, state moves, the
audit ledger, `requiresChildren`, field projection and every row scope. It has to: an
approval reads three tables and writes two, in an order that matters, and no `USING`
clause expresses that.

**The database end is new.** `scripts/compile-rls-policies.mjs` reads the accepted domain
plan and writes `.manus/platform-database.sql`: every table the adapter creates, `enable
row level security` **and** `force row level security` on all of them, and one policy per
role × entity × verb. A grant of `true` compiles to `using (true)`; `scope: "own"` compiles
through the same `scopedPermissionValue` fold the server uses, so the policy reads
`coalesce(owner_id, data->>'<ownerField>') = manus_current_user_id()`; `scope: "tenant"`
compiles to a tenant comparison; and the expression grammar
(`record.<field> == user.id | user.subjectId | user.tenantId | "literal" | true | 42`)
compiles clause by clause. A grant this compiler cannot translate **withholds the policy**
and records why in `.manus/rls-policies.md` — a refusal that cannot be expressed must not
become a permission.

`.manus/rls-policies.md` is the same table for a person to read: role, entity, and the four
verbs, with `—` where there is no policy. `—` means refused; PostgreSQL denies by default,
so nothing in the generated SQL is a `deny`.

**How the identity gets in.** Every policy reads three functions the same SQL defines:

| session | role | user | tenant |
| --- | --- | --- | --- |
| server (`DATABASE_URL`, direct) | `SET app.role` | `SET app.user_id` | `SET app.tenant_id` |
| browser (`supabase-js` → PostgREST) | JWT `app_role` | JWT `sub` | JWT `app_tenant_id` |

On the server, `router.ts`'s `actorFor` — the one place every procedure resolves an
identity — hands the actor to `bindDomainSession`, and the Supabase overlay's
`domain-session.ts` writes it onto the connection before the next statement. Session scope
rather than `SET LOCAL`: most domain reads are a single `SELECT` with no explicit
transaction, and `SET LOCAL` outside a transaction is a warning that changes nothing —
which would leave every such read evaluated as the contract's `defaultRole`, silently.
`app.service = on` marks the transactions that have no operator (migration, seeding,
retention sweeps); PostgREST cannot set `app.*` at all, so no client can reach that branch.

**Field-level authorization, and where it stops.** `readFields` compiles into
`manus_records_readable`, a `security_invoker` view that strips the keys a role may not read
out of `data` — the rows are still chosen by the policies, the view only narrows the
document. The client module reads through that view. `updateFields` compiles into a
`before update` trigger that compares old and new key by key and raises `42501`
(`MANUS_FIELD_NOT_UPDATABLE`); a `WITH CHECK` clause sees the new row but not which keys
moved, so this half cannot be a policy. The same trigger refuses a change to `owner_id` or
`tenant_id`: handing a row to another owner is one write that moves it out of scope while
every policy still passes.

**What the database cannot enforce**, and therefore still depends on the server:
approvals, transitions, the audit trail and idempotency keys; `sensitive` / `restricted`
masking, which `publicRecord` decides from the reader's relationship to the record rather
than from the role; and `parentScope`, where a child's visibility follows its parent's.
A product that must mask columns from its own users should not ship an anon key.

**Two failure modes that leave no trace, and what is done about them.**

- **A superuser connection.** PostgreSQL skips every policy for a superuser, for a role
  with `BYPASSRLS`, and for the tables' owner — no error, no warning. Point `DATABASE_URL`
  at a superuser and the whole of the above is inert while every gate stays green. The
  generated SQL creates a `manus_server` role for exactly this connection, `force row level
  security` closes the owner half, and the adapter probes `pg_roles` on its first statement
  and logs `MANUS_RLS_NOT_ENFORCED` when the connection can walk through.
- **A `defaultRole` that holds `access: "*"`.** An anonymous PostgREST request compiles to
  that role's policies. The compiler records it in `.manus/rls-policies.md` and in the
  provider manifest rather than quietly narrowing the contract.

**Environment.** `DATABASE_URL` (postgres://, the `manus_server` role) for the server;
`SUPABASE_URL` / `SUPABASE_ANON_KEY` (and their `VITE_`-prefixed twins, which are what
reaches the browser) for the client; `SUPABASE_SERVICE_ROLE_KEY` only for provisioning —
it carries `BYPASSRLS` and must never be shipped to a page. `DATABASE_PROVIDER=supabase-postgres`
selects the backend. `npm run db:push` applies `.manus/platform-database.sql`; it is
idempotent and is the only thing that creates the schema, because a product whose tables
exist but whose policies do not is the worst of the three possible states.

**One install caveat.** `pg` is not in the template's `pnpm-lock.yaml` — nothing has ever
depended on it — so a Supabase product needs one install that is allowed to update the
lockfile. The provider manifest says so under `requiresInstall`.

**How this is known to work rather than believed to.**
`new-sKills/tests/adapter-supabase-rls.test.mjs` applies the compiled SQL to a real
PostgreSQL 16, connects as a role that is neither superuser nor owner, and asserts on rows
returned and SQLSTATEs raised — never on the text of the generated SQL. Its centre is one
pair: the same `SELECT`, run twice, differing only in `SET LOCAL app.role`. It skips, with
its reason, when no database is reachable.
