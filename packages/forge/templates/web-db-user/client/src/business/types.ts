// The shapes `contract.ts` is generated into.
//
// `contract.ts` is data with no behaviour, so its types live here rather than being
// inferred from an `as const` literal: a generated file that carries its own
// inferred types cannot be narrowed by hand when the generator is wrong, and every
// helper below would have to re-derive them.

// The three compound values a field can carry, lifted out of `FieldContract` rather than
// written inline inside it.
//
// Not a style preference — it is what makes the type readable, by a person and by a check.
// `FieldContract` is the list of keys `projectContract` is allowed to emit, and the
// cheapest way to read that list is from the head of the type to its closing `};`. An
// inline `{ … };` puts a closing brace *inside* the type, so anyone reading it that way
// stops at the first compound key and sees a truncated list.
//
// That is not hypothetical: it hid `generatedOnCreate` and `filledBy`, which are declared
// nineteen and thirty-four lines below where `templateSource` used to end the read. Both
// keys were present the whole time and a gate asserting they were declared still failed,
// which is the worse half — a truncated read reports missing keys that are not missing, so
// the repair it invites is adding a duplicate line to a type that was already correct.
export type TemplateSourceContract = {
  readonly entity: string;
  readonly fileField: string;
  readonly selectionField: string;
};

export type HighlightWhenContract =
  | { readonly operator: 'lt'; readonly value: number }
  | { readonly operator: 'beforeToday' };

export type FieldTranslationContract = {
  readonly source: string;
  readonly language: string;
  readonly style?: 'name' | 'text';
};

// The structured spelling of a `formula` -- `{ op: 'divide', left: 'spent', right: 'budget' }`.
// Its own type so the FieldContract block stays free of nested braces: the tests that read
// that block slice it at its closing brace.
export type FormulaSpecContract = { readonly op: string; readonly left: string; readonly right: string | number };

export type FieldContract = {
  readonly name: string;
  readonly label: string;
  readonly type: string;
  readonly required?: boolean;
  readonly relationEntity?: string;
  /** A declared query id over `relationEntity`; the picker offers only the rows it returns. */
  readonly relationQuery?: string;
  // Always plain strings. A pack declares them as `{ value, label, color, … }` and
  // `projectContract` flattens that to the values before writing `contract.ts`, so a
  // union here is a type describing a shape the generator never emits -- and every
  // consumer pays for it, since a `string | { value }` cannot be handed to anything
  // that wants a list of options without a narrowing nobody can fail.
  readonly options?: readonly string[];
  // The pack's own copy per option value, when it declared any. Absent means the
  // values are identifiers and the product has to say them itself -- rendering `Draft`
  // or `active` in a Chinese product is how a badge ends up speaking the wrong
  // language. `optionLabel()` in `@/business` reads this with the fallback.
  readonly optionLabels?: Readonly<Record<string, string>>;
  // The polarity each option value declares, by value. The pack writes `category` beside
  // each option and the flattening above drops it, so it travels here instead -- a parallel
  // map rather than a shape change, because `options` is read as `string[]` by every
  // consumer and a union would make all of them narrow.
  //
  // A closed four-value domain across the corpus (`open` / `active` / `done` / `cancelled`,
  // 3,620 instances), which is what makes reading it different from matching words:
  // `statusAppearance` maps exactly `done` -> success and `cancelled` -> danger, and a value
  // this file has never seen resolves to nothing rather than to a guess. `open` and `active`
  // are positions in a lifecycle rather than outcomes and keep the categorical colour.
  //
  // Absent means the pack stated no polarity -- the common case, and load-bearing: `derive`
  // and `prd-payload` author options as bare strings, so nothing is knowable there and
  // nothing is claimed.
  readonly optionCategories?: Readonly<Record<string, string>>;
  // 这一列的钱是哪一种,当它和产品的其余部分不是同一种时。ISO 4217 三字码。
  //
  // `CONTRACT.currency` 是一个产品一个答案,而有的产品的事实就是两种:一家巴格达实验室的
  // 列名分别写着 USD 和 IQD,而 `ar-SA` 的地区惯例推出了第三种 —— 验收记的是「金额虽标注
  // USD/IQD,却普遍显示沙特里亚尔符号」。`record-fields.tsx` 的 `fieldCurrency` 按
  // 列 > 产品 > 地区 三档读。
  readonly currency?: string;
  readonly tone?: 'danger';
  readonly templateSource?: TemplateSourceContract;
  readonly highlightWhen?: HighlightWhenContract;
  readonly translation?: FieldTranslationContract;
  // The server fills this on create — an `autonumber`, or a `record_created` workflow's
  // `update_record`. A create form that offers it as an input is offering to have the
  // input discarded.
  readonly generatedOnCreate?: boolean;
  // The server recomputes this on every save -- a 合计, a 人均, a 环比. Unlike
  // `generatedOnCreate`, which frees the field again on update, this one is never the
  // operator's: a form that collects it collects a value the next write discards.
  readonly derived?: boolean;
  // The arithmetic a derived column is computed from, over this record's own columns --
  // `"amount - spent"`, `"if(len(body) <= 70, 1, ceil(len(body) / 67))"`, or the structured
  // `{ op, left, right }` spelling. Forms preview it live; the server recomputes it on read.
  readonly formula?: string | FormulaSpecContract;
  // Required only while this formula over the record's own columns is 1 -- 「失败原因」 when
  // the outcome is a failure, a confirmation checkbox when the body runs past one segment.
  // The form marks the control required live; the server refuses the write without it.
  readonly requiredWhen?: string;
  // A transition edge stamps this column from a template (`{{ $now }}`, `{{ $user.subjectId }}`)
  // when it fires, so no form asks for it. Projected by `open-shell.mjs`'s `transitionOwnedFields`.
  readonly stampedByTransition?: boolean;
  // The transition dialogs that collect this column on the way through (their labels), so
  // the create form does not ask for a fact the record cannot have yet.
  readonly collectedByTransition?: readonly string[];
  readonly trackVisits?: boolean;
  readonly batchUpload?: boolean | 'records';
  readonly imageFit?: 'contain' | 'cover';
  // Somebody other than the creator fills this in -- a reviewer's verdict, a coach's
  // feedback. `projectContract` copies the payload's own `filledBy` through to
  // `contract.ts`, and `form-sections.ts` drops the field from the create form because
  // of it. Declared here because the projection emits it: without this line every
  // product whose payload uses the key -- a documented `derive` key -- failed `tsc` on
  // its own generated `contract.ts` with TS2353, twelve errors on one delivered app,
  // and the only repair from inside that app is editing a file the compiler rewrites.
  readonly filledBy?: string;
  // The bounds a numeric field declares. A pack writes `min`/`max` on a price, a rating or
  // a capacity, and until now `projectContract` dropped both on the way into `contract.ts`,
  // so nothing downstream could see them: the seed generator drew every currency column
  // from one band whatever the contract said (an acceptance review: 「预约价格达到
  // R$2,830-9,380，与服务价格 R$45-65 明显矛盾」), and the create form offered an unbounded
  // `<input type="number">` on a field whose range the contract had stated.
  readonly min?: number;
  readonly max?: number;
};

export type EntityContract = {
  readonly lookup?: {
    readonly identityField?: string;
    readonly suffixLength?: number;
    readonly fields?: readonly string[];
    readonly priority?: { readonly field: string; readonly multiField?: string; readonly values: readonly string[] };
    readonly sort?: readonly { readonly field: string; readonly dir?: string }[];
    readonly flagField?: string;
    readonly flagLabel?: string;
    readonly history?: { readonly entity: string; readonly queryField: string; readonly countField: string; readonly atField: string; readonly actorField: string };
    readonly speech?: { readonly rules: readonly { readonly field: string; readonly equals: unknown; readonly text?: string; readonly silent?: boolean }[]; readonly defaultText?: string };
  };
  readonly createAggregate?: { readonly children: readonly { readonly entity: string; readonly via: string; readonly min?: number }[]; readonly equalTotals?: readonly { readonly left: string; readonly right: string }[] };
  readonly name: string;
  readonly label: string;
  readonly primaryField: string | null;
  readonly primaryFieldRepeats?: boolean;
  readonly stateField: string | null;
  // What this entity *is*, when the source says so: a record that happens in time, a
  // catalogue the product is configured with, or a projection to read. It decides whether
  // a surface may scope this entity to a month — a settings aggregate carrying a date
  // (桌台与区域's 锁定日期) has that date as an attribute, not as when the row exists, and
  // filtering by it drew 「共 0 条」 over five rows that were there. Absent on a pack that
  // never said; `null` means "no answer", never "domain entity".
  readonly kind: 'domain-entity' | 'settings-aggregate' | 'read-model' | null;
  // Which fields read this record when it is squeezed onto one line — the entity's own
  // answer to the question `summaryFields` answers per View, declared as `ui.compactFields`.
  //
  // The fourth projection this contract's allowlist dropped (`metrics`, `charts` and
  // `summaryFields` are the first three). Measured over the 416 packs: 96 instances across
  // 194 entities, and `rg -n compactFields -g '!*.json'` answered 0 — so every product
  // that named its compact fields on the entity rather than on a View had them ranked by
  // declared type instead. `declaredSummaryFields` in `field-render.tsx` reads this after
  // both View keys: a View's projection was written for one page and this one for all of
  // them, so the more specific declaration still wins.
  readonly compactFields?: readonly string[];
  readonly fields: readonly FieldContract[];
};

export type TransitionContract = {
  readonly requireFields?: readonly string[];
  // Which roles may drive this edge, when the payload narrowed it. Absent means every
  // role the entity's own `transitions` grant reaches. `evaluateTransitionConstraints`
  // checks it on the server *before* that grant, so an edge listed here refuses even an
  // actor granted `transitions: true` -- which is why the draw has to read it too.
  readonly allowedRoles?: readonly string[];
  readonly reauth?: { readonly kind: 'password' };
  readonly receipt?: { readonly title: string; readonly description?: string; readonly fields: readonly string[]; readonly closeLabel?: string };
  readonly from: readonly string[];
  readonly to: string;
  readonly label: string;
  // The other two names a transition answers to. A role's `transitions` grant is matched
  // against all four of `id`, `label`, `action` and `to` by `recordTransitionAllowed`, so
  // a contract carrying only `to` cannot reach the server's verdict. Measured over the
  // 416 packs: of 691 transition grants, 648 match a name other than `to` -- 634 by
  // `label`, 9 by `id`, 5 by `action`. Optional in the JSON, not optional in practice.
  readonly id?: string;
  readonly action?: string;
  // True when the pack declared no label and `label` is the state id itself. Rendering
  // it is how a button came to read `转为won`; write the copy this transition means.
  readonly labelIsStateId?: boolean;
  readonly terminal?: boolean;
};

// `lifecycle: false` is a classification -- a log level, a category. It has states
// and no transitions, and only needs to be shown. `lifecycle: true` has transitions,
// and those transitions are the application.
export type StateMachineContract = {
  readonly entity: string;
  readonly field: string;
  readonly fieldLabel: string;
  readonly lifecycle: boolean;
  readonly states: readonly string[];
  readonly transitions: readonly TransitionContract[];
};

export type ActionContract = {
  readonly reauth?: { readonly kind: 'password' };
  readonly id: string;
  readonly label: string;
  readonly entity: string | null;
  readonly type: string;
  // The state changes running this command performs, when it performs any: the
  // `set_state` steps of the workflows it triggers, or the `statusField`/`statusValue` it
  // declares itself. Absent for a command that moves no state.
  //
  // Carried so the surface drawing the button can decide what the server will decide.
  // Without it a catalogue offered Publish on an already-published record and the click
  // came back `400 Invalid action state transition` -- the server reads the workflow and
  // refuses an edge the machine does not declare, and the client had no way to know.
  //
  // A list, because an action can be bound to two workflows at once and one workflow can
  // `set_state` twice. The server runs every step and stops at the first illegal one, so
  // a reader that sees only the first move cannot tell whether the command will run.
  // Each `field` is already resolved against the entity's lifecycle: a step that names no
  // field is the entity's declared `stateField`, the same reading the server makes.
  readonly stateEffects?: readonly {
    readonly field: string;
    readonly to: string;
  }[];
  // 这条命令写进记录的字面值,当它做的事**只有**写字段时。
  //
  // `stateEffects` 之外的那一半:一个用 `update_record` 翻布尔位的命令没有状态边可判,
  // 于是「标记已付」和「取消已付」在每一行上同时画出,不论这条账单当前是不是已付。全部
  // 字面值都已经等于记录现在的值,就是一次什么都不会改的点击 —— 与迁移到自己已经在的
  // 状态是同一回事。含 `$now` 或模板洞的命令拿不到这个键:它每次运行都真的改了东西。
  readonly writeEffects?: readonly {
    readonly field: string;
    readonly to: unknown;
  }[];
  // True when those state changes are the whole of what running this command does --
  // every step of every workflow it triggers is a `set_state`, or it declares no workflow
  // and moves state through its own `statusValue`.
  //
  // Read by a surface that also draws the lifecycle stepper, to tell a duplicate control
  // from a distinct one. A catalogue drew `[Archive, Archive]` on a published product --
  // the stepper's `-> Archived` pill and a custom command whose entire workflow was that
  // same transition. Absent means the command does something else as well (creates the
  // order, navigates, writes another record), and such a command is never a duplicate of
  // a pill however exactly their state moves line up.
  readonly stateOnly?: boolean;
  // The record states this command declares itself available for. Absent on all but ten
  // corpus actions, and read by nothing until the runtime learned `create_related` — whose
  // whole availability rule this is, because it moves no state for `stateEffects` to gate.
  readonly showWhen?: {
    readonly field: string;
    readonly values: readonly string[];
  };
  // A `create_related`'s destination. The command's entire outcome is a record on this
  // other entity, so the surface that ran it has to be able to say which — the page the
  // button sits on does not show that entity, and a successful click is otherwise
  // indistinguishable from one that did nothing.
  readonly targetEntity?: string;
};

export type RoleContract = {
  readonly id: string;
  readonly label: string;
  readonly entityPermissions: Readonly<Record<string, {
    readonly read?: boolean;
    readonly create?: boolean;
    readonly update?: boolean;
    readonly delete?: boolean;
  }>>;
};

// `path` is the fact a route needs and `id` is the fact QA reads. They are kept
// separate because an in-page anchor never changes `location.pathname`, and every
// destination check reads exactly that.
export type ViewRegionContract = {
  readonly id: string;
  readonly actions?: readonly string[];
  readonly archetype: string | null;
  readonly title: string;
  readonly entity: string | null;
  // The states this region reads, when it reads a slice of its entity rather than all of
  // it: 「未处理队列」 and 「历史订单」 are two cards over one subject and differ only here.
  // Absent on a region that reads everything, which is most of them.
  readonly states?: readonly string[];
  // The fields this region's preview rows draw, as its pack declared them — and this is
  // where nearly the whole of that declaration lives. Of the 815 corpus Views declaring
  // `summaryFields` that survive pruning, 803 are regions and 2 are top-level Views: a
  // `CompositeView`'s `children[].inline` is the shape packs use to say "this card, these
  // four fields". See `summaryFields` on ViewContract for the other end of the same key.
  readonly summaryFields?: readonly string[];
  // A `TabContainerView`'s own panels: alternatives on one surface, not more cards beside
  // it. 386 of them across 92 composed Views, every one naming an entity, and the
  // container that holds them names none — so a renderer that reads only `entity` skips
  // the container and loses all of them. Nested rather than flattened into the region
  // list so the author's "these are tabs" survives the projection; see `summaryFields`
  // above for the other half of the same allowlist story.
  readonly tabs?: readonly {
    readonly id: string;
    readonly archetype: string | null;
    readonly title: string;
    readonly entity: string;
    readonly states?: readonly string[];
    readonly summaryFields?: readonly string[];
  }[];
};

export type ScheduleContract = {
  readonly dateField: string;
  readonly frequencyField?: string;
  readonly rules?: Readonly<Record<string, import('@shared/recurrence').RecurrenceRule>>;
  readonly amountField?: string;
  readonly categoryField?: string;
  readonly priorityValues?: readonly string[];
  readonly sortBy?: 'date' | 'monthDay';
  readonly expandDays?: readonly number[];
  readonly maxItemsPerDay?: number;
  readonly fitViewport?: boolean;
  readonly completion?: { readonly field: string; readonly period: 'month'; readonly setAction?: string; readonly clearAction?: string; readonly settingsEntity?: string; readonly timezoneField?: string };
  readonly transactions?: { readonly entity: string; readonly dateField: string; readonly amountField: string; readonly categoryField?: string; readonly kindField?: string; readonly expenseValue?: string };
};

export type ViewContract = {
  readonly map?: {
    readonly geometryField: string;
    readonly labelField?: string;
    readonly categoryField?: string;
    readonly statusField?: string;
    readonly groupField?: string;
    readonly styleUrl?: string;
    readonly clusterThreshold?: number;
    readonly overlay?: { readonly entity: string; readonly geometryField: string; readonly labelField?: string; readonly color?: string };
    readonly categories?: readonly {value:string;color:string;shape?:'circle'|'square'|'triangle'}[];
    readonly statuses?: readonly {value:string;color:string;shape?:'circle'|'square'|'triangle'}[];
  };
  readonly dashboardTables?: readonly string[];
  readonly inlineFields?: readonly string[];
  readonly responsiveTable?: 'scroll';
  readonly periodicGrid?: {rowEntity:string;contextEntity:string;rowField:string;rowContextField:string;contextStartField:string;contextEndField:string;contextGroupField?:string;contextCopyFields?:string[];dateField:string;valueFields:string[];identityField:string;editableStates?:string[]};
  readonly schedule?: ScheduleContract;
  readonly integrationSettings?: string;
  /** Explicit all-time dashboards must not inherit a calendar-month filter. */
  readonly timeScope?: 'all' | 'month';
  /** Entities a Dashboard offers a create shortcut for without drawing them on the page. */
  readonly quickCreate?: readonly string[];
  readonly shareTargets?: readonly ('whatsapp' | 'facebook' | 'copy')[];
  readonly landing?: {
    readonly entity: string;
    readonly browseView?: string;
    readonly ctaLabel?: string;
    readonly collections?: readonly {
      readonly id: string;
      readonly entity: string;
      readonly title: string;
      readonly sortField?: string;
      readonly direction?: 'asc' | 'desc';
      readonly anniversaryField?: string;
      readonly limit?: number;
    }[];
  };
  readonly systemResource?: 'trash' | 'report';
  readonly reportId?: string;
  readonly afterCreate?: { readonly openRelated: string };
  readonly id: string;
  readonly path: string;
  // The record column this surface's keyed address names, where the View declared one.
  //
  // A Detail View answers at `<path>` and at `<path>/:<param>`, and until this key existed
  // that parameter was always spelled `record` and always resolved by scanning every string
  // field on the record for one equal to the segment. The scan is what made
  // `/memorial/joao-batista-da-silva` resolve at all, and it is a guess: on an entity whose
  // 墓穴编号 happens to hold that string first, the address opens the wrong record and
  // nothing on the page says so.
  //
  // Declared, never inferred, and refused unless the entity's own `primaryField` is that
  // column -- an address is an identity, so a product addressing records by a slug has to
  // say the slug is the identity. `contract-commands.mjs`'s `viewRouteParams` carries the
  // whole rule and `derive` prints every refusal.
  //
  // Absent on every product that declares nothing, and that path is byte-for-byte what
  // shipped before: `:record`, id first, then the field scan.
  readonly routeParam?: string;
  readonly title: string;
  // The archetype the industry pack declared for this view -- `KanbanBoard`,
  // `EntityList`, `CalendarView`. A reading of what the surface does, not a
  // component to import: nothing ships under that name any more.
  readonly archetype: string | null;
  readonly entities: readonly string[];
  /** Whether this surface explicitly includes the authorized cross-record audit feed. */
  readonly activity?: boolean;
  readonly inbox?: {
    readonly titleFields: Readonly<Record<string, string>>;
    readonly bodyFields: Readonly<Record<string, string>>;
    readonly readField: string;
    readonly dateField: string;
    readonly targetField: string;
    readonly targetView: string;
  };
  // The summary figures a Dashboard declares, when its pack authored any. Cross-entity by
  // nature — every pack in the catalogue that declares metrics puts at least one of them
  // on an entity other than the View's own, which is why a Dashboard cannot be summarised
  // from `entities` alone. `field` is present only for `sum` and `average`.
  readonly metrics?: readonly {
    readonly label: string;
    readonly entity: string;
    // `min`/`max` 是投影写进来的,不是编译器发的:当这条 metric 指名了一条 `queries[].measures[]`,
    // 服务端算完之后把那条声明的 aggregate 覆盖到这里,而 measure 的词表本来就有这两个
    // (见本文件下方 `aggregate: 'sum' | 'avg' | 'count' | 'min' | 'max'`)。窄成三个词的
    // 后果不是运行时少一种取值,而是读它的分支编译不过:`dashboard-summary.tsx` 里那条
    // 「min/max 印区间」的判断被 TS2367 判成不可能成立,于是每一个生成出来的 app 的
    // `verify` typecheck 都红 —— 类型比运行时窄的代价全落在下游。
    readonly aggregate: 'count' | 'sum' | 'average' | 'min' | 'max';
    readonly field?: string;
    // The declared query this figure is over, when it is not over every row. Same id space
    // as a View's own `query` and resolved by the same server procedure, so a dashboard
    // tile and the list page beside it cannot disagree about what "open" means.
    readonly query?: string;
    // That query's own label, carried so the tile can say it is filtered. Without it a
    // reader has a number and no way to know which rows it counted.
    readonly queryLabel?: string;
    // The figure this tile *is*, by the id `queries[].measures[].id` declares — present only
    // when the metric named one and the query it reads states it.
    //
    // Present means the number is not this tile's to compute: `executeDeclaredQuery` already
    // computed it server-side, after projection, and it arrives keyed by this id in the same
    // bundle the rows do. Absent is the whole back-compatible half — 220 metrics across the
    // catalogue name no measure, and they go on being summarised from `records` as before.
    //
    // `aggregate` and `field` beside it are then the measure's rather than the metric's: the
    // projection overwrites both from the declaration, so the 口径 line under the figure
    // cannot claim a 合计 over something the server averaged.
    readonly measure?: string;
  }[];
  // The axes a chart states for itself. `shipped-contract.mjs` has projected this for as
  // long as `metrics` beside it, and until now nothing read it: a View could declare
  // 「按月份看总花费」 and the page drew whatever `ChartView` guessed. A `Chart` View reads
  // its first entry — `xField` is the dimension, `yField` the measure, `aggregate` the
  // arithmetic — and falls back to guessing when it declares none, which is every one of
  // the 416 packs' Chart-shaped Views today.
  //
  // On a View that is *not* a chart it is inert, and `derive` says so rather than dropping
  // it: a dashboard that declares three charts is asking for three surfaces, and the way
  // to get them is three `Chart` Views.
  readonly filterFields?: readonly string[];
  readonly pageSize?: number;
  // 这一页每隔几秒自己重新读一次记录(标签在前台时),声明了「实时/无需刷新」的队列与看板用。
  // 读它的是 `entity-view-adapters.tsx` 与 `entity-list-view.tsx`,经 `useRecords` /
  // `useDeclaredQuery` 的 `refreshMs`。
  readonly refreshSeconds?: number;
  readonly charts?: readonly {
    readonly id?: string | null;
    readonly chartType?: string | null;
    readonly title?: string | null;
    readonly entity?: string | null;
    readonly xField?: string | null;
    readonly yField?: string | null;
    readonly aggregate?: string | null;
  }[];
  // The declared query this View is scoped to, by id — resolved server-side through
  // `manusDomain.query`. Absent means the whole entity. Two Views over one entity that
  // differ only by their query are otherwise indistinguishable here, and rendering the
  // unscoped list for both shows records the surface never claimed.
  readonly query?: string;
  // The `{field, value}` that query filters on, when it is a single-field equality —
  // what a create form on this surface must prefill so the record it makes actually
  // belongs to the page that made it. Absent when the query's `where` is anything this
  // cannot read exactly; see `queryScope` in open-shell.mjs for why a guess is worse
  // than nothing here.
  readonly queryScope?: { readonly field: string; readonly value: string | number | boolean };
  readonly actions: readonly string[];
  // This surface reads records something else maintains — an archive, a history page. The
  // three verbs above are absent on it *and* the compiler's own defaulter leaves them
  // absent, which `actions: []` alone cannot say: an empty list means "not decided" to
  // `view-actions.mjs`, which fills it in from the role grants. See
  // `ReadOnlySurfaceProvider` for what the renderer does with it.
  readonly readOnly?: boolean;
  readonly stateField: string | null;
  // Which of this surface's columns renders as a coloured chip, as the pack states it.
  //
  // The declaration `chipColumnStates` in `status-tone.tsx` reads: 87 instances across the
  // corpus, 66 naming `status`. It answers a question no rule about field *types* can:
  // `健康度` and `风险等级` are closed option sets carrying the signal a console is read
  // for, and `菜品分类` is a closed option set carrying none. With no `colorField` the
  // renderer's answer is byte-for-byte the one it already computed — the entity's lifecycle
  // column, or a column the contract's own naming calls a state — so this is additive.
  //
  // `chipColumnStates` reads the view through an index signature precisely because this line
  // did not exist: naming a key `ViewContract` does not declare would have been a compile
  // error on every generated app. That structural read may narrow to this type now.
  readonly colorField?: string;
  // The exact field projection browser QA holds an `EntityList` to. A visible column
  // outside this list fails as loudly as a declared one that is missing, so it is the
  // list to render — not every field the entity declares.
  readonly columns?: readonly string[];
  // A consumer page's own editorial content, as its pack wrote it: 158 `PageSection`
  // Views in the catalogue, all ToC, 157 of them navigated, carrying 130 heroes, 120
  // feature bands, 38 pricing tables, 34 stat rows and more. `toc-landing-view.tsx`
  // builds its body from entities and records that **157 of 164** landing Views end up
  // with zero content sections; this is the content those pages were missing.
  //
  // Copy, never behaviour. `actionLabels` is what a button should *say* — the landing
  // page resolves what it *does* from the consumer role's grants, and a control wired to
  // a label is the inert button every gate here exists to refuse.
  readonly sections?: readonly {
    readonly id?: string;
    // The pack's own word: `hero`, `features`, `pricing`, `stats`, `testimonials`,
    // `cta`, `gallery`, `lead-form`, … Open vocabulary, so a renderer matches the ones
    // it can draw and leaves the rest rather than asserting the list is closed.
    readonly kind: string | null;
    readonly title?: string;
    readonly subtitle?: string;
    readonly style?: string;
    readonly items?: readonly {
      readonly title?: string;
      readonly description?: string;
      readonly badge?: string;
    }[];
    readonly actionLabels?: readonly string[];
  }[];
  // The fields a *summary* surface draws — a board card, a calendar agenda row, a
  // card-grid summary, a dashboard preview row — as the pack declared them.
  //
  // Disjoint from `columns` by construction: across all 416 packs, 4,263 Views declare
  // one of the two and **none declares both**. A pack that names its table's columns is
  // making the exact-projection statement above; a pack that names `summaryFields` is
  // saying which few fields identify a record when there is no table. Reading them as
  // one key would put 2,936 Views under a per-column QA judgement written for the other.
  //
  // Absent means the renderer ranks its own by declared type (`summaryFieldsFor`), which
  // is what every one of those 2,936 Views got until this key was projected.
  readonly summaryFields?: readonly string[];
  // What `ViewRoot` puts on `data-domain-signature`; QA refuses a route without it.
  readonly domainSignature?: string;
  // How the industry pack decomposed this surface. Reference, not instruction:
  // merge the regions, split them, or drop them.
  readonly regions: readonly ViewRegionContract[];
};

export type NavigationContract = {
  readonly view: string;
  readonly label: string;
  readonly roles: readonly string[];
  /**
   * The capability this destination sits under, where the contract names one. Optional
   * because most do not: a shell groups when it is told to and draws one flat column
   * when it is not, which is the honest rendering of a contract that says nothing.
   */
  readonly group?: string;
};

export type SupportChecklistItem = {
  readonly id: string; readonly label: string; readonly entity: string; readonly view: string;
  readonly requiredFields?: readonly string[];
  readonly where?: Readonly<Record<string, readonly unknown[]>>;
};

/**
 * A declared query, by the id a View references it with — and the figures it declares.
 *
 * The `where` and the `sort` are deliberately absent: `manusDomain.query` resolves the
 * predicate server-side against the plan's own `queries`, so the client needs the handle
 * and nothing else to *read* rows (see `query` on ViewContract). What it could not read
 * was the arithmetic. `measures` is the half a page renders rather than sends.
 *
 * `executeDeclaredQuery` (server, `contract-runtime.ts`) computes exactly these and
 * returns them keyed by `id` in `{ records, measures }`, which `useDeclaredQuery` has
 * always resolved. Until this key existed the whole declaration was dead on arrival:
 * `CONTRACT.queries` was not in `projectContract`'s allowlist, so a browser could not ask
 * what a query's figures were, and the dashboard tile summed whichever money column came
 * first instead. A View titled 「预算与实际差异对比」 then carried no variance figure at
 * all — the difference was a declared measure, and nothing on the client could see it.
 *
 * The shape is the server's own (`QueryDefinition.measures`), not a second definition:
 * `aggregate` is the same five-word vocabulary `executeDeclaredQuery` switches on, and a
 * `count` carries no `field` because it counts rows.
 */
export type QueryContract = {
  readonly id: string;
  readonly label: string;
  /**
   * The columns the query's `where` narrows on — names only, never the predicate. A
   * query narrowing on the entity's lifecycle column counts rows *standing in a state*,
   * which a month scope must not cut (see `queryNarrowsLifecycle`).
   */
  readonly narrows?: readonly string[];
  /** The entity the query reads, so a figure can name what it is over. */
  readonly source?: string;
  /**
   * Absent rather than empty when the query declares none. The two are different facts —
   * "this query states no figures" and "this query states figures and there are none" —
   * and a reader that cannot tell them apart falls back to guessing for both.
   */
  readonly measures?: readonly {
    readonly id: string;
    readonly label: string;
    readonly aggregate: 'sum' | 'avg' | 'count' | 'min' | 'max';
    /** Absent for `count`, which is over rows rather than over a column. */
    readonly field?: string;
  }[];
};

export type AppContract = {
  readonly support?: {
    readonly notice: string;
    // `view` is a View id; `url` an external http(s) address (WhatsApp, a phone line, a
    // mail form) opened in a new tab. One of the two; `url` wins when both are present.
    readonly feedback?: { readonly label: string; readonly view?: string; readonly url?: string };
    readonly guide?: { readonly label: string; readonly roles: readonly string[]; readonly items: readonly SupportChecklistItem[] };
    /**
     * The strip under every page: opening hours, where the place is, how to reach it, and
     * the links a reader looks for at the bottom rather than in the navigation (social,
     * privacy, terms).
     *
     * A records console does not need one and does not get one — it is absent unless the
     * payload writes it. A product with a public half does: two delivered sites were
     * scored on exactly its absence («无页脚（无营业时间/社交/隐私链接分区）» and
     * «푸터 회사 정보 미구현»), and neither had anywhere to put the facts.
     */
    readonly footer?: {
      readonly about?: string;
      readonly hours?: string;
      readonly address?: string;
      readonly phone?: string;
      readonly email?: string;
      readonly links?: readonly { readonly label: string; readonly url: string }[];
      readonly legal?: string;
    };
  };
  readonly roleLandingViews?: Readonly<Record<string, string>>;
  readonly id: string;
  readonly name: string;
  readonly subtitle: string | null;
  readonly locale: string | null;
  /**
   * A second set of labels, by locale -- present only when the request named more than one
   * interface language.
   *
   * One `locale` still decides direction, month names and number formatting; this is what
   * lets the reader switch which language the *labels* are in, and it is what the shell
   * reads to decide whether to draw a language switcher at all. Absent on a single-language
   * product, and the switcher is then not drawn: a select with one option promises a choice
   * the product does not have.
   *
   * Not here, on purpose: state option values (the string the server stores and every record
   * already carries) and the records themselves. Switching a language must not rewrite data.
   */
  readonly translations?: Readonly<Record<string, {
    readonly name?: string;
    readonly subtitle?: string;
    readonly entities?: Readonly<Record<string, {
      readonly label?: string;
      readonly fields?: Readonly<Record<string, string>>;
      readonly optionLabels?: Readonly<Record<string, Readonly<Record<string, string>>>>;
    }>>;
    readonly views?: Readonly<Record<string, string>>;
    readonly navigation?: Readonly<Record<string, string>>;
    /** Keyed by the declared navigation group label. */
    readonly navigationGroups?: Readonly<Record<string, string>>;
    readonly roles?: Readonly<Record<string, string>>;
    readonly actions?: Readonly<Record<string, string>>;
    readonly transitions?: Readonly<Record<string, string>>;
    readonly metrics?: Readonly<Record<string, string>>;
    readonly queries?: Readonly<Record<string, string>>;
    readonly charts?: Readonly<Record<string, string>>;
    /** Report id, then stable column/snapshot keys; presentation copy only. */
    readonly reports?: Readonly<Record<string, {
      readonly label?: string;
      readonly columns?: Readonly<Record<string, string>>;
      readonly snapshots?: Readonly<Record<string, string>>;
    }>>;
  }>>;
  // The three-letter code this product's money is in, when its domain declares one.
  // Absent is the ordinary case (21 of 416 packs declare it); `formatFieldValue` then
  // falls back to the locale's own region convention rather than to a hardcoded `CNY`.
  readonly currency?: string;
  readonly entities: readonly EntityContract[];
  readonly stateMachines: readonly StateMachineContract[];
  readonly actions: readonly ActionContract[];
  // 这个产品往哪儿发东西,和它盯着哪些日期列。
  //
  // 两个都可选:绝大多数产品一条都不声明,而把它们写成必填会让每一份既有 `contract.ts`
  // 编译不过。`config` 不在这里 —— 那是环境变量名,是部署的事,不该打包进浏览器。
  readonly integrations?: readonly {
    readonly id: string;
    readonly kind: string;
    readonly label: string;
  }[];
  readonly reminders?: readonly {
    readonly id: string;
    readonly entity: string;
    readonly dateField: string;
    /** 有符号,按日历日:`-7` 是到期前一周,`3` 是逾期三天。 */
    readonly offsetDays: number;
    readonly integration: string;
    readonly label: string;
  }[];
  readonly defaultRole: string | null;
  readonly roles: readonly RoleContract[];
  readonly views: readonly ViewContract[];
  /**
   * The declared queries, by the ids `ViewContract.query` and `metrics[].query` name.
   *
   * Absent on a product that declares none, which is why it is optional: making it
   * required would fail to compile every `contract.ts` written before this key existed.
   */
  readonly queries?: readonly QueryContract[];
  readonly navigation: readonly NavigationContract[];
};

// What the server says this actor may do, per entity. `transitions` is `true` for an
// unrestricted role and the list of reachable target states otherwise.
export type EntityPermissions = {
  readonly canRead: boolean;
  readonly canCreate: boolean;
  readonly canUpdate: boolean;
  readonly canDelete: boolean;
  // Named record commands are an authority of their own. `canUpdate` does not imply
  // this list: an editor may change fields without being allowed to approve, publish or
  // run a workflow on the record.
  readonly actions: true | readonly string[];
  readonly transitions: true | readonly string[];
  /** Which declared fields may be rendered for this role. */
  readonly readableFields: true | readonly string[];
  // Which fields of this entity the role may write — `true` unless the contract narrowed
  // them with `updateFields` on its own entity grant.
  //
  // The four verbs above are per entity, and "may edit *part* of a record" is the shape
  // they cannot express. A security console needed it (保安只能加临时备注，不能改车辆本身),
  // so the rule lived in `business-rules.ts` where nothing on the client could see it: the
  // shared renderer read `canUpdate` and drew the whole form, and the server refused the
  // save. Read this before deciding which fields an update form projects, and let the
  // server stay the authority — it refuses the same list by name.
  readonly updatableFields: true | readonly string[];
  /** Server-declared allowed choices for constrained account management fields. */
  readonly writableOptions?: Readonly<Record<string, readonly string[]>>;
  readonly boundRelationFields?: readonly string[];
  /** Credentials omitted from reads; blank updates retain their stored values. */
  readonly secretFields?: readonly string[];
};

export type DomainRecord = Record<string, unknown> & {
  id: string;
  version: number;
  createdAt: number;
  updatedAt: number;
  // What this actor may do to *this row*, decided by the server with the same function
  // the mutation itself goes through.
  //
  // `usePermissions(entity)` answers per entity, which is the wrong question wherever a
  // role's grant is a row scope: `"record.spender == user.id"` — how a payload says
  // 「members manage their own expenses」 — is one boolean by the time it reaches the
  // client, so every row drew 编辑 and 删除 and the server refused the ones that were not
  // the reader's. Read `recordCan(record, 'update', canUpdate)` rather than these
  // directly: it falls back to the entity answer for a record that carries neither.
  _canUpdate?: boolean;
  _canDelete?: boolean;
  // The same answer for the entity's lifecycle and its declared commands: which target
  // states and which action ids this actor may run *on this row*. Absent for an entity
  // that declares neither, which is why every reader falls back to the entity answer.
  _transitions?: readonly string[];
  _actions?: readonly string[];
};
