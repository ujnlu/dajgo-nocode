// The brief the model reads, as text rather than as JSON.
//
// JSON is the wrong wire format for a document whose reader is a language model.
// Measured on one agriculture-inspection brief: pretty-printed JSON is 17,543
// tokens, compact JSON is 11,582, and the same facts written as lines are 3,024.
// The difference is not compression -- nothing is dropped -- it is that JSON
// repeats `"name":`, `"label":`, `"type":`, `"optional":` once per value while a
// line format states each key once as a column header.
//
// brief.json stays on disk for tooling. brief.md is what enters context.
//
// The document is written in two halves, invariant first. Two briefs for completely
// different products -- an agriculture workbench and a clinic booking system --
// share 4,792 of their 8,674 tokens verbatim: the component inventory and the rules
// that never change. Put after the entities, that block is 55% of the brief that no
// prompt cache can ever reuse, because a cache matches prefixes. Put first, it is
// 55% that every run after the first gets for free. `renderInvariant` is
// precomputed at build time and copied in byte-for-byte; `renderVariable` is the
// part that is actually about this product.

// A closed option set, with the pack's copy where it has any.
//
// This printed `option.value` and dropped `option.label`, so 1,280 declared labels
// never reached an author. Worse where there is no label at all: 3,718 option values
// across the catalog are latin identifiers, 3,317 of them in packs named in Chinese,
// and an author handed `(draft|published|archived)` writes exactly that into a badge.
// Marked, because it is the most visible way a finished product reads as unfinished.
const LATIN_ID = /^[A-Za-z][A-Za-z0-9 _-]*$/u;

function optionText(field) {
  const options = Array.isArray(field.options) ? field.options : [];
  if (options.length === 0) return '';
  const printed = options.map(option => {
    const value = String(option?.value ?? option);
    const label = option?.label && String(option.label) !== value ? String(option.label) : null;
    return label ? `${value}=${label}` : value;
  });
  const unlabelled = options.every(option => {
    const value = String(option?.value ?? option);
    return LATIN_ID.test(value) && !(option?.label && String(option.label) !== value);
  });
  return `(${printed.join('|')}${unlabelled ? ' ← ids, not copy' : ''})`;
}

// The label, whenever it says something the name does not. A pack's own fields are
// English words that read as their own labels — `title`, `guestCount` — so the name
// alone carried the meaning and the label was never printed. A domain authored by
// `forge derive` from a Chinese PRD is the opposite: the identifier is ASCII because
// the schema requires it and every business word lives in the label. Without it this
// section reads `f1:text! f2:date`, the author has no way to know what the column is,
// and `forge/brief.md` is the one place the flow says to look. QA matches a field by
// its name *or its contract label*, so the label is load-bearing, not decoration.
export function fieldLine(field) {
  const required = field.required ? '!' : '';
  const options = optionText(field);
  const relation = field.relationEntity ? `->${field.relationEntity}` : '';
  const label = String(field.label ?? '').trim();
  const named = label && label !== field.name ? `〈${label}〉` : '';
  return `${field.name}:${field.type ?? 'text'}${required}${relation}${options}${named}`;
}

// A label that says nothing its target state does not already say.
//
// Two shapes, both measured in the shipped packs: the label *is* the state id, and the
// label is a generic transition verb glued to it -- `流转到Available`, `转为won`. 114 of
// 3,943 transitions across 44 packs. An app shipped a button reading `转为won` off
// exactly this, and forge's own fallback (`label ?? String(to)`) produces the first
// shape whenever a pack declares none.
//
// A state id that is itself copy is not the defect: `停用 -> 停用` is a Chinese label
// for a Chinese state, and marking it would make this noise. So the bare form is only
// flagged when the id is latin -- an identifier rather than a word the product speaks.
const TRANSITION_VERB = /^(转为|流转到|切换到|变更为|设为|标记为|move to|set to|go to|transition to)\s*$/iu;

function statelessLabel(transition) {
  const label = String(transition.label ?? '').trim();
  const to = String(transition.to ?? '').trim();
  if (!label || !to) return false;
  if (label === to) return /^[\x20-\x7E]+$/u.test(to);
  return TRANSITION_VERB.test(label.replace(to, ''));
}

function transitionLine(transition) {
  const from = (transition.from ?? []).join('/') || '*';
  const terminal = transition.terminalType ? ` [${transition.terminalType}]` : '';
  return `${from} -> ${transition.to}${
    transition.label ? ` (${transition.label}${statelessLabel(transition) ? ' ← state id, not copy' : ''})` : ''
  }${terminal}`;
}

// The half that is identical for every product forge will ever build. Rendered once
// at build time into `precomputed/component-menu.md` and prepended verbatim, so the
// bytes are stable against Map iteration order as well as against content drift.
export function renderInvariant(componentMenu) {
  const out = [];
  const push = (...lines) => out.push(...lines);

  push('# Forge brief');
  push('');
  push('## Rules that do not change');
  push('');
  push('**Yours completely.** Every page, and everything on it: composition, layout,');
  push('hierarchy, responsive behaviour, copy, tone, colour, density, and the');
  push('information architecture. The routing shell too — `App.tsx` is a working');
  push('starting point, not a frozen surface. Nothing composes a page for you.');
  push('');
  push('**Not yours: business truth.** The entities, their fields, the state machines');
  push('and their transitions, the actions, and the roles with their entity');
  push('permissions. Render them any way you like; do not silently drop or invent');
  push('them. A product that shows a state field as free text and loses the');
  push('transition is not a cheaper version of the application — it is a wrong one.');
  push('');
  push('**Not yours: a finished record.** A state a `terminalType` transition lands on,');
  push('and that no transition leaves, closes the record: the server refuses `update` on');
  push('it and `_canUpdate` comes back false, so no surface should draw an edit control');
  push('for one. Reads, deletes and the record\'s own history are unaffected. This is the');
  push('shape ERPNext calls a submitted document — an approved leave request is not a');
  push('draft with a different label — and it is computed from the transitions the');
  push('contract already declares, never from a state\'s name. Say so on the page: a');
  push('record whose lifecycle is over reads as one, rather than as a row whose buttons');
  push('mysteriously went missing.');
  push('');
  push('**Not yours: who signs.** Whoever filed a record cannot approve it, and an');
  push('approval policy naming an `approverField` routes to the person that field holds.');
  push('Both are refused by the server and are already absent from `_transitions` and');
  push('`_actions`, so a page that draws from those two draws the right controls.');
  push('');
  push('**Not yours: observable markers.** Browser QA reads these, not your source.');
  push('');
  push('- `data-view-id` — on the node rendering each View. Without it the View is');
  push('  invisible to QA, which at delivery time is indistinguishable from missing.');
  push('- `data-view-target` — on every navigation destination.');
  push('- `data-business-action` — on every visible business command.');
  push('- `data-role-switcher` / `data-role-option` / `data-active-role` — on the');
  push('  persona control of a multi-role product.');
  push('');
  push('`ViewRoot`, `ViewLink`, `ActionButton`, `RoleSwitcher` and `recordEntryProps`');
  push('attach these and a few more you never have to name, and the `viewProps` /');
  push('`viewTargetProps` / `actionProps` / `fieldProps` helpers spread onto your own');
  push('markup when those wrappers are the wrong shape. None of them decides a pixel.');
  push('');
  push('**Not yours: field binding.** QA counts a declared field as rendered when a');
  push('visible `[data-field-name]`, `[data-column]`, `th`, `dt` or `label` carries');
  push('its name or contract label, and as *bound* only when a visible value sits');
  push('with it — `dt`→`dd`, `th`→a cell in that column, `[data-field-name]`→a nested');
  push('`[data-field-value]`. Restating the value as text in a `div` satisfies');
  push('neither. `FieldPair` and the `fieldProps` / `fieldValueProps` helpers do it by');
  push('construction; a table of `th` headers and `td` cells already does it.');
  push('');
  push('**Not yours: a create and an update path.** A View that declares the `create`');
  push('or `update` action needs a real form behind its entry control, not a button that');
  push('only marks itself. QA clicks the control and waits for the form — and on a View');
  push('that lists records **the create form opens over the page**: a `Dialog`, `Sheet` or');
  push('`Drawer` from `components/ui`, never a panel inside the page that pushes the rows');
  push('down. A page whose only job is creating one record keeps its form on the route; an');
  push('update form may be an overlay or an in-row editor, but not a second form stacked');
  push('under the table: 编辑 on row one opening a form under row twenty reads as a click');
  push('that did nothing. A static gate reports both — `create/update form not in an');
  push('overlay`. A form `label` is not a marked field, so a form never');
  push('collides with the column projection above.');
  push('');
  push('Routing pushes one distinct pathname per View. An in-page anchor never');
  push('changes `location.pathname` and fails every destination check.');
  push('');
  push('**Not yours: looking clickable.** An element styled `cursor: pointer` that holds no');
  push('control is a promise the page cannot keep, and QA reports it as');
  push('`pointerInertControls`. A generated app shipped a 通知中心 of bordered, hover-lit');
  push('待处理提醒 cards that did nothing when clicked; every other check passed, because');
  push('the labels were nouns rather than commands. Make it a control or stop styling it as');
  push('one — and do not invent a surface that promises behaviour the product does not have.');
  push('');
  push('**Not yours: the result rule.** Every visible business command must produce an');
  push('observable result — a persistent write, a query, a navigation, a disclosure,');
  push('or a download — bound to its declared action. A label, an active state, or a');
  push('toast is not a result. `forge verify` reads the handler: a command whose every');
  push('call is a toast, an alert or a console line fails the `inert` gate before a');
  push('browser opens. `Acender vela` shipped opening `Vela acesa com carinho` and');
  push('writing nothing — the mutation hooks below are what makes it a command.');
  push('');
  push('**Not yours: the empty state.** Every `EntityList` renders a `data-empty-state`');
  push('region — a filter that matches nothing, a tenant with no rows, a first run before');
  push('any record exists all land there, and `forge verify` fails a list that has none.');
  push('What goes inside it is yours, and typing `暂无数据` is the answer that gets');
  push('shipped: it is the most-seen and least-designed screen in a new product. Draw it,');
  push('and name the one action that would fill it.');
  push('');
  push('**Not yours: who gets to read it.** `usePermissions(entity).canRead` answers a');
  push('different question than `.canCreate`/`.canUpdate` — whether this role should see');
  push('the entity at all, not whether its mutation buttons render, and nothing checks it');
  push('for you. A delivered four-view back office (a booking queue, an audit log, a');
  push('content table, a capacity calendar) checked `canRead` in none of them and shipped');
  push('every operational record, every draft and disabled entry, to any visitor who');
  push('navigated there directly — only the create/edit buttons were ever hidden. Wrap a');
  push('View whose entity is not universally readable in `ReadGate` (`@/business`), once,');
  push('near `<ViewRoot>`, rather than trusting every render path inside it to check');
  push('permissions individually.');
  push('');
  push('**Not yours: a progress indicator that lies.** A stepper, a progress bar, a "step');
  push('N of M" label — anything claiming a position in a sequence — has to be driven by');
  push('state that actually gates the sequence. A delivered application form declared');
  push('five steps and rendered a stepper where every item read `done` unconditionally,');
  push('while all five sections sat expanded in one scrolling form with no per-step');
  push('validation and no current-step state. A single-page form is a legitimate shape; a');
  push('single-page form wearing a progress indicator that always reads "complete" is');
  push('not — it tells the reader something false about where they are. Build the steps');
  push('for real (gate each on the one before it validating, track which one is current)');
  push('or drop the indicator and keep the numbered sections.');
  push('');
  push('**Yours: the empty half of the page.** Not every product has photographs — 202');
  push('of the catalogue\'s 1,453 entities carry an `image` field and the rest carry');
  push('none — and a surface with nothing to photograph is not a surface with nothing to');
  push('draw. Inline SVG, a domain mark, labelled geometry, a typographic plate, an');
  push('illustration in an empty state, a chart at real size: the pack says which in');
  push('`imagery`, every reference image in the catalogue uses one, and a product of bare');
  push('tables is a choice you did not have to make. Each stays secondary to the content,');
  push('not a replacement for it: a process explainer whose real content was three words');
  push('shipped a full-viewport concentric mark as its entire first screen, a domain mark,');
  push('a watermark and a process diagram fused into one because none of the three named a');
  push('size. A mark earns the space its page\'s own content earns it, not the screen. The');
  push('one line decoration may not cross is data: it must never read as a record, a count');
  push('or a state, because a drawn number is a fabricated number.');
  push('');
  push('**Where a photograph comes from.** The half above is the surface with nothing to');
  push('photograph. A record that declares an `image` field has something: fill it with an');
  push('https URL on images.unsplash.com or images.pexels.com, one per record, chosen for');
  push('what that record is. Browser QA tolerates those two hosts being unreachable, so a');
  push('sandbox without DNS costs the picture and not the release. Drawing the photograph');
  push('instead is what produces a menu of geometric plates.');
  push('');
  push('A page bound to no entity — a welcome screen, a process explainer, anything the');
  push('mark above might otherwise have filled — gets the same option, not only the');
  push('geometry: the same https URL on the same two hosts, chosen for what the product');
  push('itself is rather than for a record, when a real photograph reads better there than');
  push('a drawn mark does. Neither is the default over the other — a divider, a chart or a');
  push('domain mark still wants to stay a mark, not become a photo hunting for a subject.');
  push('');
  push('**A floor under type, not a ceiling.** Ordinary UI text — controls, table cells,');
  push('form labels, navigation, body copy — reads at 14px or larger. 12–13px is for');
  push('secondary metadata alone, never a component default, and nothing on the page goes');
  push('below 12px. `--business-font-body`/`-display`/`-utility` are the pack\'s actual');
  push('typeface; this is the size floor underneath whichever one is in play, not a font');
  push('choice. The same floor holds for inner padding: an ordinary table cell keeps roughly');
  push('12–16px of horizontal padding, a card more, so content never sits against its own');
  push('edge. `--business-space-inline`/`-stack`/`-region` are already compiled per pack —');
  push('reach for those before inventing a second, parallel spacing scale.');
  push('');
  push('**The first viewport is one composition, not regions checked in isolation.** A');
  push('banner, the navigation, a hero or media block, the page background and the first');
  push('row of real content either agree — on colour, on where one surface ends and the');
  push('next begins — or the seam between two of them reads as a bug even when each one');
  push('individually looks fine. Resolve that relationship on the first key page at its');
  push('working width before reusing the same composition down the rest of the product;');
  push('finding it once and copying it is cheaper than re-deciding it per page and drifting.');
  push('');
  push('**A floor under contrast too.** A visible, enabled control clears a 3.0 WCAG');
  push('contrast ratio between its foreground and its effective background — a');
  push('muted-foreground token on a light surface, or the reverse in dark mode, is the');
  push('usual way this slips. Type and this both have a report-only check behind them');
  push('(`forge explain "visual-floor"`) that finds real violations without failing');
  push('`forge verify` over them yet.');
  push('');
  push('**Not yours: language.** The knowledge base is largely Chinese. The product');
  push('speaks the language of the user prompt, including navigation headings and');
  push('empty states. A half-translated page is a defect, not a partial win.');
  push('');
  // Hoisted out of the packs, not written here from nothing. 72 sentences appearing in
  // 15 to 74 of the 416 industry packs said these things 3,823 times between them --
  // `roles`, `applicationStates`, `authorityChecks`, `industryAntiPatterns`,
  // `responsivePrinciples`, `privacy` and `permissions` are the sections that repeat. A
  // rule that holds for a hotel, an audit log and a personal blog alike is not industry
  // knowledge, and 74 copies of it crowded out the sentences that were. Deleted from the
  // packs in the same change, so there are never two copies to drift apart. What stayed
  // in the packs is what names their own views, entities, roles and rule ids.
  push('**Not yours: the other four states.** The empty state above is one of five. Every');
  push('core region also has a loading, an error, a ready and a permission-denied state,');
  push('and each says what happened, keeps the business context it had, and offers a next');
  push('step this role is allowed to take. A denial is explicit and leaks nothing about the');
  push('record it is protecting — not a blank page, not a silent redirect.');
  push('');
  push('**Not yours: where authority is decided.** `app.auth`, `app.roles` and `app.rules`');
  push('are the source of truth. Read, create, update, delete, transition and export are');
  push('adjudicated together by authentication, role, record scope and business rules;');
  push('front-end visibility never substitutes for one. Validation, unique constraints,');
  push('transition guards, action permissions and relation integrity hold in the contract');
  push('or they do not hold: a flow that exists only in what the page renders is the');
  push('failure this names. Every change goes through a declared action or transition and');
  push('keeps the reason when it fails.');
  push('');
  push('**Not yours: what a role sees.** A role\'s duties and visible scope come from the');
  push('declared permissions, and hiding a button never widens them. Verify by switching:');
  push('guest, logged-in user, and each declared role in turn — navigation visibility,');
  push('record scope, field read and write, actions and transitions all follow what was');
  push('declared, and every denial comes from a real check. A default role and an');
  push('administrator role both exist with explicit access rules, every business-rule group');
  push('is present even when it is empty, and administrative entries are role-restricted.');
  push('');
  push('**Not yours: public against personal.** A public catalogue is read-only by default.');
  push('Personal, booking, order, payment, application and message records are read and');
  push('changed only after login and only within owner scope, and search, detail and export');
  push('inherit the same field- and record-level permissions. This holds with no sensitive-');
  push('field tag anywhere: an unlabelled personal record is not a public one. Demo records');
  push('exist for acceptance in isolation — never presented as production fact, and never a');
  push('reason to invent a private or transactional record for a public page.');
  push('');
  push('**Not yours: what a page may not show.** No decorative metric that supports no');
  push('decision and no next step. No internal entity name, field name, identifier or UUID');
  push('in front of a user. No empty card, and no placeholder with no business next step.');
  push('And not a recoloured generic SaaS dashboard — a uniform brand bar, a large hero,');
  push('a row of KPI cards and a generic list, in place of the topology this product\'s own');
  push('task actually has.');
  push('');
  push('**Not yours: the two viewports.** Narrow is one reading order: a queue you drill');
  push('into, with the filter, the current state and the next authorized action adjacent.');
  push('Dense tables become prioritized rows or cards, secondary actions move into an');
  push('overflow menu, and the next authorized action stays visible. Wide uses the width');
  push('for task context and related objects without diluting the primary content and');
  push('action, and without large dead space. In neither does a core field or action');
  push('require horizontal scroll to reach. Walk the same critical flow twice — real mouse');
  push('and keyboard, and real touch at 390 x 844 — checking collapse order, reachable');
  push('actions, overlays, forms, back paths and horizontal overflow. A desktop layout');
  push('zoomed out is not a mobile pass.');
  push('');
  push('## What the scaffold leaves you');
  push('');
  push('`forge scaffold` builds the runtime and stops. It paints nothing.');
  push('');
  push('- **`@/contract`** — `CONTRACT`, the business truth above as typed data:');
  push('  entities and fields, state machines with their transitions, roles with');
  push('  their entity permissions, declared actions, and the Views with their');
  push('  `archetype` and `regions`. Those two are the industry pack\'s reading of the');
  push('  surface — reference, not instruction. Nothing ships under an archetype name.');
  push('- **`@/business`** — the only behaviour that is not yours to reimplement.');
  push('  `useRecords` / `useRecord` / `useCreateRecord` / `useUpdateRecord` /');
  push('  `useRemoveRecord` / `useRunAction` for data, `usePermissions`,');
  push('  `useTransitions` and `useRecordActions` for what this actor may do to this');
  push('  record, `useActor` and `RoleSwitcher` for personas, and the marker');
  push('  components above. Permissions');
  push('  and transitions come from the server on every call, so a role switch');
  push('  recomputes the visible records and the available commands rather than the');
  push('  labels.');
  push('');
  push('  A detail page shows the record **and its chain**. `useRelatedRecords(entity,');
  push('  record)` gives every batch of rows that points at this one — the patient\'s tests');
  push('  and payments, the order\'s lines — and `useRecordTrail` gives the way back up for');
  push('  a breadcrumb. Both read the contract\'s relations, which are declared one way only,');
  push('  so the downstream direction has to be computed and no page can hand-write it forty');
  push('  times. Leaving them out is what an acceptance review reads as 「跨实体任务需自行');
  push('  寻找同名记录，缺少上下文交接」 and scores as a failed core journey: every entity is');
  push('  reachable and none of them leads anywhere.');
  push('');
  push('  Print a relation column through `useRelationLabels(fields).labelOf(name, value)`,');
  push('  never `record[name]` directly. That column holds two kinds of value — a form');
  push('  writes the target\'s id, seeding writes its identity — so printing it raw gives a');
  push('  list where the seeded rows read as names and the ones an operator just created');
  push('  read as `initial-supplier-1`. An acceptance review filed exactly that against a');
  push('  delivered console. `rowOf` gives the whole target row when the cell links to it.');
  push('');
  push('  Draw a record\'s commands from `useRecordActions(entity, record)`, never by');
  push('  filtering `CONTRACT.actions` on `entity` yourself. The hook drops the commands');
  push('  this record cannot be the subject of — a later approval node pressed from an');
  push('  earlier one, a state move onto the state it already holds, a command whose');
  push('  literals the row already carries — and keeps the ones this *role* may not run,');
  push('  marked `allowed: false` so you can draw them disabled. The two refusals are');
  push('  different sentences: hiding a role refusal reads as a shorter product, and');
  push('  drawing a record refusal is how a delivered console let an operator skip an');
  push('  approval step the contract declared.');
  push('');
  push('  The signatures, because reading them off the modules is 850 lines of source a');
  push('  run should never have to spend context on. `record` below is the whole record');
  push('  object, not its id: the domain API is optimistic-concurrency checked and reads');
  push('  `version` off it.');
  push('');
  push('  ```');
  push('  useRecords(entity, {query?, fields?}) -> {data: Record[], isLoading}   query = a declared query id');
  push('  useRecord(entity, id) -> {data, isLoading, notFound}   id = record.id, or the value of its primaryField');
  push('  useDeclaredQuery(queryId) -> {data}');
  push('  useCreateRecord(entity)   -> {create(data), isPending}');
  push('  useUpdateRecord(entity)   -> {update(record, data), isPending}');
  push('  useRemoveRecord(entity)   -> {remove(record)}');
  // 一张单加它的 N 条明细,一次提交。
  //
  // 这一行以前不在这张卡上,而它不在这里的代价是两份交付的核心写入:一份收银被判
  // `partial-composite-result`(父落了库,第二条明细被拒,屏幕上是红字、库里是一张没有明细
  // 的单),一份销售系统三条商品行的表单填得出来、提交进不去 —— 后者一个人连带 D1 八条、
  // D4、D6、D8 一起判了 0。两份都是因为作者只看到 `create`,于是写了个 for 循环。
  push('  useWriteRecordBatch()     -> {write([{entity,data}, {entity,id,data,expectedVersion}, ...])}');
  push('                               One server transaction: any refused row writes nothing at all.');
  push('                               A later row points at an earlier row\'s new id by using');
  push('                               `$new.<index>` as that field\'s WHOLE value — `{entity:"SaleItem",');
  push('                               data:{sale:"$new.0", product, qty}}` hangs off write #0.');
  push('                               This is how a header plus its operator-entered line items save in');
  push('                               one submit. Do not loop `create` for that: the loop is not a');
  push('                               transaction, and half a document is worse than a refusal.');
  push('  useRunAction(entity)      -> {run(record, actionId)}          actionId = a declared action');
  push('  useTransitionRecord(ent)  -> {transition(record, to, data?)}  to = a declared target state');
  push('  useTransitions(entity, record) -> [{from, to, label, allowed}]  the steps legal from this record\'s state');
  push('  useRecordActions(entity, record) -> [{id, label, allowed}]     the declared commands worth drawing on it');
  push('  useRelationLabels(fields) -> {labelOf(field, value), rowOf(field, value)}   a relation column, in words');
  push('  useRelatedRecords(entity, record) -> [{entity, entityLabel, field, records, loading}]  its downstream rows');
  push('  useRecordTrail(entity, record)    -> [{entity, entityLabel, label, row}]              its upstream, for a breadcrumb');
  push('  useOutbox(limit?)         -> {messages: [{id,adapter,title,status,attempts,lastError}], outstanding, declared}');
  push('  useOutboxRetry()          -> {retry(id)}      useOutboxSweep() -> {sweep()}');
  push('  usePermissions(entity)    -> {canRead, canCreate, canUpdate, canDelete, transitions}');
  push('  useActor()                -> {role, personas, loading, switchTo(personaId)}');
  push('  useTheme()                -> {theme, toggleTheme, switchable}');
  push('  entityFields(entity) / fieldContract(entity, field) / optionLabel(entity, field, value)');
  push('  stateMachineFor(entity, field?) / viewColumns(viewId) / viewPath(viewId)');
  push('  <ViewRoot viewId> <ViewLink to> <ActionButton action onAction> <FieldPair field label>');
  push('  <ReadGate entity fallback?> — wraps a View whose entity is not universally readable; renders `fallback`');
  push('    (or a default denial) instead of `children` when `usePermissions(entity).canRead` is false');
  push('  <RoleSwitcher className triggerClassName panelClassName optionClassName> <ViewNav className linkClassName>');
  push('  viewProps / viewTargetProps / actionProps / fieldProps / fieldValueProps  — spread onto your own markup');
  push('  recordEntryProps(recordId) — spread onto the *wrapper* of the row\'s edit control, never onto the button');
  push('  selectedSurfaceProps(selected) — spread onto the one `Card` that should carry a shadow; see below');
  push('  ```');
  push('');
  push('  `<Card>` (`@/components/ui/card`) carries no shadow by default — border and the');
  push('  surface-vs-canvas contrast already tell it apart from the page under it. Most');
  push('  packs\' own `elevation` field reserves the shadow token for one active/current');
  push('  surface among several rather than handing it to every card, so `selectedSurfaceProps`');
  push('  is how a page opts one Card into it; leaving every card unmarked is correct on a');
  push('  page with nothing to single out.');
  push('');
  push('  That is the whole of it. There is no `EmptyState`, `StatusBadge`, `Metric` or');
  push('  `LoadingBlock` here and no plan to add one — an empty state, a status pill and a');
  push('  KPI are compositions, and compositions are yours. A run that assumed otherwise');
  push('  wrote three pages against invented names before its first typecheck.');
  push('');

  // The state a detail page forgets it has. A delivered app's report route rendered
  // `正在加载尽调报告...` and never anything else: one of the three answers was drawn and
  // the other two arrived at the same screen.
  push('  **A record read has three answers, and a detail page draws all three.** `notFound`');
  push('  is the third — the id in the URL matches no record, or the route arrived without');
  push('  one. Rendering the loading branch for those is a page that loads forever, which is');
  push('  what the reader and the browser pass both see. Draw absence as a screen of its own:');
  push('  what was looked for, and the way back.');
  push('');

  // The actor chain and the field mapping, for the same reason the hook signatures
  // above are here: a measured run derived both by reading seven server files and
  // `entity-form.tsx`, and spent ~220k characters of reasoning on facts that are
  // fixed, short, and identical for every product.
  push('  **Who the actor is, and why a signed-in user is not automatically a `member`.**');
  push('  Three facts decide the role every permission check reads:');
  push('');
  push('  ```');
  push('  MANUS_TEST_PERSONAS=1 + x-manus-test-persona -> that persona verbatim   (browser QA, RoleSwitcher)');
  push('  a signed-in user  -> resolveActorRole(user.role, declaredRoles, defaultRole, adminRole)');
  push('  no user, no OAUTH_SERVER_URL -> authorization.localDemoRole');
  push('  ```');
  push('');
  push('  `resolveActorRole` returns `user.role` when the contract declares a role by');
  push('  that name, the `access: "*"` role when it is `admin`, and `defaultRole`');
  push('  otherwise. The catch is upstream: `db.ts` reads the stored role back as');
  push('  `row.role === \'admin\' ? \'admin\' : \'user\'`, so **every non-admin user arrives');
  push('  as `user`** — a name no contract declares — and lands on `defaultRole`. A');
  push('  signed-in persona meant to be `member` is a contract change (`defaultRole`,');
  push('  or `forge extend`), never a page edit and never a role name invented in the');
  push('  database.');
  push('');
  push('- **Field `type`, and what `EntityForm` makes of it.** `fieldContract(entity,');
  push('  field)` answers per field; the mapping is fixed, and none of it is a style');
  push('  opinion:');
  push('');
  push('  ```');
  push('  options[] present (any type, a state field included) -> Select of those options, labelled by optionLabels');
  push('  relationEntity present  -> Select over relationOptions[field]; without them, a disabled Input');
  push('  boolean                 -> Checkbox');
  push('  richText|longText|textarea|markdown -> Textarea rows=4');
  push('  number|integer|decimal|float|currency|money|percent|rating|duration');
  push('                          -> Input type=number, and onChange hands you a Number');
  push('  date / datetime|timestamp / time    -> Input type=date / datetime-local / time');
  push('  email / url             -> Input type=email / url');
  push('  anything else, `phone` included     -> Input type=text');
  push('  ```');
  push('');
  push('  `renderField(field)` replaces any one branch and keeps the rest. Every branch');
  push('  above already carries `data-qa-field`, which is what binds the field.');
  push('');
  push('- **`client/src/pages/views/<view-id>.tsx`** — one empty page per View, each');
  push('  carrying its route, its marker and its contract facts in a comment. Replace');
  push('  the body. `forge verify` fails while any placeholder is left.');
  push('');
  // The other half of "what is yours", on the server. A delivered console put its
  // cross-row rules in `repository.ts` -- rewritten from the provider adapter with
  // `force: true` on every scaffold -- and kept them across two rebuilds only by copying
  // the file out and back by hand. Every static gate passed either way, because the rules
  // are not in the contract and nothing measures them.
  push('- **`server/manus-domain/business-rules.ts`** — the rule the contract cannot');
  push('  state, and the one file in that directory the compiler never rewrites (every');
  push('  other one is copied out of the provider adapter on each scaffold). It ships');
  push('  empty. `repository.ts` calls eight hooks:');
  push('');
  push('  ```');
  push('  beforeCreate(input, ctx) -> values?   derive or refuse; runs after the permission check');
  push('  afterCreate(record, ctx)             side effects on other records; the row is re-read after');
  push('  beforeUpdate(input, ctx) -> values?   same, with ctx.record carrying the stored row');
  push('  afterUpdate(record, ctx)             ordinary update persisted; record is new, ctx.record is old; before transitioned-record workflows');
  push('  beforeRemove(record, ctx)            authorization passed, referential check not yet run: release the dependents a rule created for this row (delete/detach the ones that never started), or throw to refuse');
  push('  afterRemove(record, ctx)             ordinary remove succeeded; record/ctx.record are the deleted row');
  push('  These two hooks are synchronous and transactional: throw to roll back the main write and same-database effects; queue external work, never start async work. Internal workflow/action/transition writes are not covered.');
  push('  afterDelete(record, ctx)             existing deletion hook, retained after afterRemove');
  push('  beforeTransition(ctx)                ctx.to is the target state; called from BOTH doors —');
  push('                                       `transition` and a command whose workflow moves the state,');
  push('                                       plus ordinary update of the primary state field');
  push('  afterTransition(record, ctx)         the move is persisted');
  push('  ```');
  push('');
  push('  Refuse with `throw new DomainRepositoryError(code, message)` — the code is the');
  push('  status (`CONFLICT` for a double booking, `FORBIDDEN`, `BAD_REQUEST`). Put here');
  push('  only what no payload can say: a refusal that reads other rows, a value derived');
  push('  from a related record, a side effect on a different one. Anything the payload');
  push('  already declares — permissions, state machines, assignment, workflow steps —');
  push('  stays declared: a rule written here is invisible to `verify`.');
  push('');
  push('## Components');
  push('');
  push(`${componentMenu.counts.primitives} base primitives, imported from `
    + `\`${componentMenu.importRoots.primitive}\`.`);
  push('');
  push('**These are primitives, not surfaces.** Reach for one when it carries the');
  push('meaning — `table` for a dense comparison, `badge` for a status, `chart` for a');
  push('series — and write the markup yourself when none does. Neither is a defect.');
  push('');
  push('### structures');
  push('');
  // Counted, not written down. It said "Three" while listing seven, in a file every
  // run reads and nothing re-checks; a number the reader can disprove by looking at
  // the list under it costs more than it says.
  push(`${componentMenu.structures.length}, from \`${componentMenu.importRoots.structure}\`, for the arithmetic an`);
  push('author would get wrong rather than merely find slow. Everything else is');
  push('composition, and composition is yours.');
  push('');
  for (const line of componentMenu.structures ?? []) push(line.replace('\t', '  '));
  push('');
  // The props, for the same reason the hooks above carry signatures: a run that has to
  // open `schedule-calendar.tsx` to learn it wants `{id, date, label}` has spent 130
  // lines of context on seven, and there are seven of these files.
  push('```');
  push('KanbanBoard      columns=[{id,label}] items=[] columnOf=(item)=>id keyOf renderItem onMove?=(key,to)=>{}');
  push('GanttChart       tasks=[{id,label,start,end}] from? to? ticks? renderLabel? onSelect?');
  push('ScheduleCalendar records=[{id,date,label}] month? weekStartsOn? renderRecord? onSelectDay?');
  push('RecordFields     fields=[{name,label,type?}] record={} renderValue? emptyValue?');
  push('EntityForm       mode="create"|"update" fields=[{name,label,type,options?,required?}] values={} onChange onSubmit? relationOptions?');
  push('LifecycleStepper states=[] current available?=[{to,label}] onTransition?=(to)=>{}');
  push('RecordTable      columns=[{field,label,render?,numeric?}] records=[] title=(r)=>node titleField? titleLabel? onSelect? actions?=(r)=>node empty?');
  push('MapView          see @/components/Map');
  push('```');
  push('');
  push('Any list of records with more than two or three columns is `RecordTable`, not a');
  push('hand-written `<table>`. It is the dense comparison at `md` and up and one card per');
  push('record below it, with the same `data-record-id` / `data-field-value` markers in');
  push('both — so a field check cannot pass on desktop and fail at 390px. A hand-rolled');
  push('wide table is the finding an acceptance review keeps filing against delivered');
  push('products: 「移动端应将合同与资产宽表改为关键字段卡片或冻结操作列，减少横向滚动」.');
  push('Pass `columns` in the order the contract names them (`viewColumns(viewId)`); the');
  push('card draws every one of them as its own line. It used to keep the first three,');
  push('which a review filed in the word that matters: 「the 390px patient table');
  push('**silently** removes core name/date/doctor columns」. Order is a fact the contract');
  push('carries, priority is not, and the column a renderer guesses away is the one');
  push('people came to read.');
  push('');
  push('Omit the callback (`onMove`, `onTransition`, `onSelectDay`) and the surface renders');
  push('read-only, which is the honest rendering of a board whose moves this actor may not');
  push('make. None of them takes `permissions`, `state` or `actions` — those come from');
  push('`@/business`, which reads them from the server.');
  push('');
  push('They take data and render structure. None takes `permissions`, `state`,');
  push('`fields` or `actions` — those come from `@/business`, which reads them from');
  push('the server. Pass `onMove` / `onSelect` / `onSelectDay` only when this actor may');
  push('act; omitted, the surface renders read-only, which is the honest rendering of');
  push('a board whose moves they cannot make.');
  push('');
  push('**Write the import, then run `forge install ./app`.** The scaffolded app ships');
  push('with only what its runtime imports; install copies each primitive the product');
  push('reaches for. `forge verify` fails on an import that resolves to nothing.');
  push('');
  // The failure this replaces is not reading too much -- it is asking too often. A run
  // that had stopped reading the runtime modules in full started confirming them one
  // symbol per shell call instead: 390 calls in an hour, 85 of them `lucide-react` icon
  // names, `usePermissions` eight times for a signature printed above. Seven pages
  // authored in 49 minutes. Every one of those questions is answered, in a batch, by the
  // typecheck the run has to do anyway -- so the rule has to say that, next to the
  // import instruction, and not merely forbid the reading it already forbade.
  push('**Write it — do not go and confirm it first.** Not an icon name, not a');
  push('`recharts` export, not a hook signature from the list above. One');
  push('`forge verify ./app --static` typechecks every page in ~9s and names every');
  push('import that resolves to nothing, all of them together; a `grep` answers one');
  push('and costs a whole round-trip. A symbol you are unsure of is cheaper written');
  push('than checked. Finish the page.');
  push('');
  push('### base primitives');
  for (const line of componentMenu.primitives) push(line.replace('\t', '  '));
  push('');
  return `${out.join('\n')}\n`;
}

// The half that is actually about this product.
export function renderVariable(brief) {
  const out = [];
  const push = (...lines) => out.push(...lines);
  const { domain, knowledge, authoringContract, budget } = brief;

  push('## This product');
  push('');
  push(`pack: ${domain.selectedPacks.join(', ')} | audience: ${domain.audience}`
    + ` | locale: ${domain.generationLocale?.locale ?? '?'}`
    + ` | currency: ${domain.generationLocale?.currency ?? '?'}`);
  push(`prompt: ${domain.prompt.chars} chars`
    + `${domain.prompt.sparse ? ' (sparse — entities supplemented from the pack)' : ''}`);
  if (domain.weakMatch) {
    push('');
    push('> **No industry pack matched this prompt.** You are reading a generic');
    push(`> fallback: \`${domain.weakMatch.pack}\`, ${domain.weakMatch.entityCount} entit`
      + `${domain.weakMatch.entityCount === 1 ? 'y' : 'ies'}, `
      + `${domain.weakMatch.lifecycleCount} lifecycle state machine`
      + `${domain.weakMatch.lifecycleCount === 1 ? '' : 's'}.`);
    push('>');
    push('> Everything below — entities, state machines, actions, workflows, rules —');
    push('> comes from that pack, so on a fallback there is almost nothing of it.');
    push('> If the product only presents content, that is fine. If it has to persist');
    push('> and progress business records, this brief cannot describe it: stop and');
    push('> author a local pack from the request (`forge brief --help-pack`).');
    push('');
  }
  if (domain.requestGap) {
    push('');
    push('> **Part of the request has no home in this pack.**');
    push(`> ${domain.requestGap.unmapped.join('、')}`);
    push('>');
    push('> Nothing below models these. If they are incidental wording, ignore this;');
    push('> if the product must record or act on them, the pack cannot express the');
    push('> request and a local pack should add them.');
    push('');
  }
  push(domain.scopeSource === 'scaffolded-contract'
    ? 'scope: the scaffolded contract — these are the views the app actually routes'
    : 'scope: PROVISIONAL (pack-derived). Rerun after `forge scaffold` for the real one.');
  push(`stateful fields you may not flatten: `
    + `${authoringContract.notYours.statefulFields.join(', ') || '(none)'}`);
  // What this product has to photograph, named per product rather than left to the
  // invariant half's rule about it.
  //
  // A delivered app -- 35 entities, 59 Views -- shipped without a single `<img>`. Not one
  // entity declared an `image` field, so `fixtures` never asked for a photograph, no page
  // had one to render, and every gate passed over a product whose records are dishes and
  // tables. The absence is invisible while authoring precisely because nothing anywhere
  // says the word.
  const photographs = (domain.entities ?? []).flatMap(entity => (entity.fields ?? [])
    .filter(field => field.type === 'image')
    .map(field => `${entity.name}.${field.name}`));
  if (photographs.length > 0) {
    push(`photographs: ${photographs.join(', ')} — one image URL per record, seeded by `
      + '`fixtures` and rendered by the page that shows the record.');
  } else {
    push('photographs: none — no entity here declares an `image` field, so no page can show '
      + 'one. If this product presents things a person looks at (a listing, a dish, a room, '
      + 'a vehicle, a memorial), add the field before authoring — `forge extend <root> '
      + '--stdin` with `{"name":"photo","label":"照片","type":"image"}` on that entity — and '
      + '`forge fixtures --apply` then seeds a URL per record. A records-only back office '
      + 'legitimately has none.');
  }
  push('');

  // 产品对外说话的那一面,按产品点名 —— 与上面的 photographs 同一个理由:一个没被任何一句话
  // 提到的能力,在写页面的时候是看不见的。
  //
  // 一份行政合同产品的验收把「外部集成与可扩展性」判了 0.46。运行时的适配器、发件箱、退避
  // 重试和 mock 全都在,而产品里一条都没有 —— 载荷以前说不出这句话,现在说得出了,于是这里
  // 必须把它说给写页面的人听,否则它就是下一个「编译出来、没人读」。
  const integrations = domain.integrations ?? [];
  const reminders = domain.reminders ?? [];
  if (integrations.length > 0 || reminders.length > 0) {
    const named = integrations.map(item => `${item.label ?? item.id}(${item.kind})`).join('、');
    const watched = reminders
      .map(item => `${item.entity}.${item.dateField} ${item.offsetDays > 0 ? '+' : ''}${item.offsetDays}天`)
      .join('、');
    push(`outbound: ${named || 'none'}`
      + (watched ? ` — 到期提醒 ${reminders.length} 条:${watched}` : ''));
    push('  Draw the outbox. `useOutbox()` / `useOutboxRetry()` / `useOutboxSweep()` are the');
    push('  page behind these declarations, and without one the integration is invisible at');
    push('  acceptance — a reviewer can press nothing and therefore cannot tell a working');
    push('  channel from an absent one. An unconfigured integration resolves to the `mock`');
    push('  adapter and the row says so, so the whole chain demonstrates with no credentials.');
  } else {
    push('outbound: none — this product declares no `integrations` and no `reminders`, so it '
      + 'tells nothing outside itself and nothing watches its date columns. If the request '
      + 'asks for 飞书待办 / 到期提醒 / 预警 / 超期通知, that is a payload gap rather than a '
      + 'page to write: declare them (`forge payload-help` carries both shapes) and re-derive. '
      + 'A date column with nothing watching it is a report, not a reminder.');
  }
  push('');

  // 这份领域是一条链还是一堆表,按产品点名 —— 与 photographs / outbound 同一个理由。
  //
  // 反向关系现在算得出来了(`useRelatedRecords`),但一个实体如果两个方向都没有关系,那个 hook
  // 对它返回空表,详情页就还是一张孤立的表。作者看得见这一行才知道该不该去补那条关系。
  const relationCount = (domain.entities ?? []).reduce((total, entity) => total
    + (entity.fields ?? []).filter(field => field.type === 'relation' && field.relationEntity).length, 0);
  const pointed = new Set((domain.entities ?? []).flatMap(entity => (entity.fields ?? [])
    .filter(field => field.type === 'relation' && field.relationEntity)
    .map(field => String(field.relationEntity))));
  const points = new Set((domain.entities ?? [])
    .filter(entity => (entity.fields ?? []).some(field => field.type === 'relation' && field.relationEntity))
    .map(entity => entity.name));
  const isolated = (domain.entities ?? [])
    .map(entity => entity.name)
    .filter(name => !pointed.has(name) && !points.has(name));
  push(`chain: ${relationCount} relation(s) across ${(domain.entities ?? []).length} entities`
    + (isolated.length > 0 ? ` — standing alone: ${isolated.join('、')}` : ' — every entity is on it'));
  if (isolated.length > 0) {
    push('  A detail page over one of those shows the record and nothing else, because nothing');
    push('  points at it and it points at nothing — `useRelatedRecords` has nothing to return.');
    push('  If the request describes a chain through them (a visit, an order, a case), the');
    push('  relation is missing from the contract rather than from the page: `forge extend');
    push('  <root> --stdin` with a `relation` field on whichever side holds the reference.');
    push('  A settings table or a lookup legitimately stands alone.');
  }
  push('');

  push('## Entities');
  push('');
  push('`name:type` — `!` required, `->Entity` relation, `(a|b)` closed options,');
  push('`〈…〉` the field\'s contract label: what the page shows and what QA also matches on.');
  push('`[prompt]` the user asked for it; `[pack-supplement]` the pack supplied it');
  push('because the prompt was sparse, and it may be dropped for a reason.');
  push('');
  // The pack is a floor, not a ceiling, and a bounded scope reported as a whole one
  // is what makes it read like the second. Named here so the reader can ask for more.
  if (domain.boundedScope) {
    push(`> **This is not the pack's whole catalogue.** ${domain.boundedScope.reason}.`);
    push(`> Not included: ${domain.boundedScope.notIncluded.join('、')}.`);
    push(`> ${domain.boundedScope.recover}`);
    push('');
  }
  push('**The entities below are a floor, not a ceiling.** If the request needs one');
  push('the industry pack does not carry, `forge extend` adds it to the contract, the');
  push('domain API and `@/contract` — the storage layer is entity-generic, so nothing');
  push('has to be migrated. Adding is expected; dropping what is declared is not.');
  push('');
  for (const entity of domain.entities) {
    const facts = knowledge.perEntity?.[entity.name] ?? {};
    push(`### ${entity.name} — ${entity.label} [${entity.provenance}]`);
    const identity = [
      entity.primaryField ? `primary=${entity.primaryField}` : null,
      entity.stateField ? `state=${entity.stateField}` : null,
    ].filter(Boolean).join(' ');
    if (identity) push(identity);
    // The flag the contract has carried all along and the brief never printed. An entity
    // no View renders is real in the schema, real in the domain API and absent from every
    // page — and an author who reads it here, with no surface listed under `## Views to
    // build`, invents one. A delivered memorial product answered `MemorialTribute` — the
    // candles and the flowers, declared with no View and no action — with a button that
    // opened a toast and wrote nothing.
    if (entity.rendered === false) {
      push('NO VIEW RENDERS THIS. It is in the contract and in the domain API and on no');
      push('page. `useCreateRecord`/`useRecords` reach it from a page that already exists —');
      push('a counter or a guestbook wants exactly that and no View of its own. `forge extend`');
      push('gives it a surface if it needs one. Leaving it unused is allowed; a control that');
      push('pretends to reach it is not.');
    }
    push(`fields: ${entity.fields.map(fieldLine).join('  ')}`);
    for (const machine of facts.stateMachines ?? []) {
      if (machine.lifecycle) {
        push(`lifecycle ${machine.field}: ${machine.states.join(' | ')}`);
        for (const transition of machine.transitions) push(`  ${transitionLine(transition)}`);
      } else {
        push(`classification ${machine.field}: ${machine.states.join(' | ')}`);
      }
    }
    for (const relation of facts.relations ?? []) {
      if (relation.direction !== 'outgoing') continue;
      push(`rel ${relation.field} -> ${relation.to}`);
    }
    for (const action of facts.actions ?? []) {
      push(`action ${action.id} (${action.type})${action.label ? ` — ${action.label}` : ''}`);
    }
    for (const flow of facts.workflows ?? []) {
      const targets = flow.stateTargets?.length > 0 ? ` => ${flow.stateTargets.join(',')}` : '';
      push(`workflow on ${flow.trigger}: ${flow.steps.join(' + ')}${targets}`);
    }
    for (const rule of facts.rules ?? []) {
      const roles = rule.roles?.length > 0 ? ` roles=${rule.roles.join('/')}` : '';
      const effect = rule.effect ? ` ${JSON.stringify(rule.effect)}` : '';
      push(`rule ${rule.type}${roles}${effect}`);
    }
    push('');
  }

  push('## Roles');
  push('');
  for (const role of knowledge.roles ?? []) {
    const permissions = Object.entries(role.entityPermissions ?? {})
      .map(([entity, permission]) => `${entity}=${
        typeof permission === 'string' ? permission : JSON.stringify(permission)
      }`)
      .join(' ');
    push(`- ${role.id} (${role.label})${role.access ? ` access=${role.access}` : ''}`
      + `${role.isDefault ? ' [default]' : ''}${permissions ? ` ${permissions}` : ''}`);
  }
  push('');

  if (domain.shippedViews) {
    push('## Views to build');
    push('');
    push('Every one of these is routed and carries a `data-view-id` region browser QA');
    push('looks for. How each looks is yours; that they exist is not.');
    push('');
    push('`chart` and `metric` lines are the pack\'s, and their numbers come from the');
    push('entity and aggregate named on the line — `reads: MemorialTribute.kind.count` is a');
    push('count of that entity grouped by that field, computed from the records the app');
    push('holds. A tile whose number you invented is the defect this exists to prevent: a');
    push('delivered product answered four declared metrics with `当前记录 4 条`, `本月待办');
    push('12 项`, `完成率 86.5%` and `影响客户 358 人`, none of which any record produced.');
    push('A chart carries `data-chart-type`, `data-chart-point-count` (>0) and');
    push('`data-chart-invalid-count="0"` on its root — that is how the browser pass sees it');
    push('at all, and a `ChartView` without them fails as `missing-visible-chart`. Compose');
    push('them however you like; `recharts` is in the app already.');
    push('');
    push('The declared `chartType` is a floor, not a shape you are held to. Nothing compares');
    push('it to what you render — the pass reads the three markers and the numbers behind');
    push('them — so a sankey for a flow, a treemap for a composition, a small-multiple for');
    push('a comparison the pack wrote as one bar chart are all yours to draw, as long as');
    push('the aggregate is the declared one. The catalogue\'s own vocabulary is eight');
    push('shapes (donut, bar, funnel, line, ranking, area, gauge, treemap) because that is');
    push('what its generator had, not because it is the whole of what a question can look');
    push('like.');
    push('');
    push('`actions:` is what the View lets a person do, and it is binding in both');
    push('directions. Every verb on that line has to reach the DOM as a control — `create`');
    push('as an entry that opens a form in an overlay, `update` as an editor over an');
    push('existing record, `delete` as a removal — and `forge verify` reports the absent');
    push('ones as `missing create entry`, `missing update fields` and `missing delete');
    push('control` before a browser opens. What makes each one a command is the mutation');
    push('hook, not the label: `useCreateRecord`, `useUpdateRecord`, `useRemoveRecord`.');
    push('`usePermissions` is what decides whether *this* actor sees it, so a role without');
    push('the grant renders the page without the control rather than with a dead one. A');
    push('View printed with no `actions:` line is a reading surface, and a command invented');
    push('on one is `strayActions`.');
    push('');
    push('`cols:` is the **exact** field projection for an `EntityList`. QA fails a marked');
    push('field outside that list — `has unexpected visible fields:...` — as loudly as a');
    push('declared one that is missing. It reads `data-field-name` / `data-column` and bare');
    push('`th`, so a form label is free and a `FieldPair` in a detail panel is not: show');
    push('the other fields unmarked. Views without `cols:` are not held to a projection.');
    push('');
    // Whether the labels printed below are in a language this product does not speak.
    // The contract's labels come from the pack and the packs are largely Chinese; the
    // product speaks the prompt's language. An author who reads `〈逝者姓名〉` beside an
    // exact-projection rule does the safe thing and renders `逝者姓名`, and a delivered
    // Portuguese memorial shipped four list pages of Chinese headers over Portuguese
    // records, with an `ACTIONS` column in English because that word is on the chrome
    // list and `Ações` is not. Both are free to translate and neither is obvious, so the
    // note is printed exactly when the two languages disagree.
    let foreignLabels = false;
    for (const view of domain.shippedViews) {
      const entities = view.entities?.length > 0 ? ` {${view.entities.join(',')}}` : '';
      const actions = view.actions?.length > 0 ? `  actions: ${view.actions.join(',')}` : '';
      const labelOf = new Map((domain.entities.find(item => item.name === (view.entities ?? [])[0])?.fields ?? [])
        .map(field => [field.name, String(field.label ?? '').trim()]));
      const columns = view.columns?.length > 0
        ? `  cols: ${view.columns.map(column => {
            const label = labelOf.get(column);
            if (label && label !== column && /\p{Script=Han}/u.test(label)) foreignLabels = true;
            return label && label !== column ? `${column}〈${label}〉` : column;
          }).join(',')}`
        : '';
      push(`- ${view.id} ${view.type}${entities} — ${view.title}${actions}${columns}`);
      // What the surface shows rather than lists. Its own line when there is one, because
      // the id, the entity and the aggregate are what make it buildable, and none of that
      // fits after `cols:`. Rare — 105 Views in the catalogue declare charts and 88
      // declare metrics — so the packs that say nothing here pay nothing.
      for (const chart of view.charts ?? []) {
        const reads = [chart.entity, chart.xField, chart.aggregate].filter(Boolean).join('.');
        push(`  chart ${chart.chartType ?? '?'} ${chart.title ?? chart.id}`
          + `${reads ? `  reads: ${reads}` : ''}${chart.id ? `  id: ${chart.id}` : ''}`);
      }
      for (const metric of view.metrics ?? []) {
        const reads = [metric.entity, metric.field, metric.aggregate].filter(Boolean).join('.');
        push(`  metric ${metric.label ?? metric.id}${reads ? `  reads: ${reads}` : ''}`);
      }
    }
    push('');
    if (foreignLabels && !/^zh/iu.test(String(domain.generationLocale?.locale ?? ''))) {
      push('The `〈…〉` labels above are the contract\'s, in the pack\'s language, and this');
      push('product does not speak it. Translate them: a half-translated page is a defect,');
      push('not a partial win. The projection survives it as long as the header still says');
      push('which column it is — `<th data-column="deceasedName">Nome do falecido</th>` is');
      push('matched on the attribute and its text is not read at all. The row-actions header');
      push('takes `data-column-role="actions"` and may then be written in any language;');
      push('without it, only the English and Chinese words for *actions* count as chrome.');
      push('');
    }
    // The archetype is reference for layout and instruction for four of them. Saying
    // "reference, not instruction" and leaving it there cost a browser pass:
    // `visit-calendar declares calendar task topology without a visible date grid`.
    // Mirrors the collector's own `taskTopology` derivation rather than a looser
    // pattern: `Kanban|Board` only earns the resource rule when its entity is a
    // resource too, so `care-plan-board` is a board with no teeth and listing it as
    // constrained would be a false rule, which is worse than a missing one.
    const topologyOf = view => {
      const type = String(view.type ?? '');
      const entity = String(view.entities?.[0] ?? '');
      if (/Calendar|Schedule/iu.test(type)) return 'calendar';
      if (/Risk|Triage/iu.test(type)) return 'risk-worklist';
      if (/Resource|Capacity|Matrix/iu.test(type)
        || (/Kanban|Board/iu.test(type) && /Bed|Room|Resource|Asset|Capacity/iu.test(entity))) {
        return 'resource-matrix';
      }
      return null;
    };
    const topologies = domain.shippedViews
      .map(view => [view.id, topologyOf(view)])
      .filter(([, topology]) => topology);
    if (topologies.length > 0) {
      push('**Some archetypes are instruction, not reference** — the rest are yours to');
      push('reshape freely. QA checks for the surface the archetype implies:');
      push('`calendar` needs a visible `[role="grid"]` date grid inside');
      push('`[data-view="CalendarView"]`, `risk-worklist` needs a risk surface, and');
      push('`resource-matrix` needs at least two `[data-record-id]` occupancy facts.');
      push('In this product:');
      for (const [id, topology] of topologies) push(`- ${id} — ${topology}`);
    }
    push('');
    push('Navigation the shell hands you (role-scoped):');
    for (const entry of domain.navigation ?? []) {
      push(`- ${entry.view} — ${entry.label} [${entry.roles.join('/') || 'all'}]`);
    }
    push('');
    // Said here, before the nav is written, because the alternative is learning it from
    // a browser failure forty minutes in. A measured run shipped the scaffolded
    // `ViewNav` verbatim, met `role-navigation-count-mismatch` on round one, and was
    // still chasing it on round four -- by which point it was patching rather than
    // designing, and the delivered header was sixteen links in one row with 管理仪表盘
    // among them. The rule is cheap to design for and expensive to retrofit.
    const largestRoleNavigation = Math.max(
      0,
      ...(knowledge.roles ?? []).map(role => (domain.navigation ?? [])
        .filter(entry => entry.roles.length === 0 || entry.roles.includes(role.id))
        .length),
      (domain.navigation ?? []).filter(entry => entry.roles.length === 0).length,
    );
    if (largestRoleNavigation > 12) {
      push(`**${largestRoleNavigation} destinations reach one role, and that is past the flat-row limit.**`);
      push('Browser QA stops accepting an undesigned navigation above 12 and asks for two');
      push('things, both of which are design decisions you should make now rather than');
      push('patch later:');
      push('');
      push('- **A shape.** Groups, a drawer, a rail, a search — yours entirely. What QA');
      push('  needs is that every destination is *reachable*, not that it is *flat*: if it');
      push('  collapses, mark the control that opens it `data-navigation-toggle="true"`,');
      push('  which is the only marker QA will open a collapsed navigation through, and');
      push('  mark a further "show everything" control `data-all-navigation-toggle="true"`.');
      push('- **A legible count.** One visible element carrying');
      push(`  \`data-navigation-total={${largestRoleNavigation}}\` **and rendering that number as text** —`);
      push('  `共 16 个页面`, `16 destinations`, whatever this product says. The attribute');
      push('  alone fails: QA reads the element\'s text too, because the count exists for a');
      push('  reader. An `sr-only` span holding the digits passes the string check and');
      push('  serves no one, and a run that settles for it has spent the round for nothing.');
      push('');
      push('The scaffolded `ViewNav` renders the count and nothing else — it is a floor that');
      push('passes, not a navigation that ships. A product with this many destinations that');
      push('delivers the floor verbatim delivers a row of undifferentiated links, admin');
      push('surfaces included, which is the shape this note exists to prevent.');
      push('');
    }
    const pruned = (knowledge.referenceViews ?? [])
      .filter(view => !domain.shippedViews.some(shipped => shipped.id === view.id));
    if (pruned.length > 0) {
      push(`The pack declares ${pruned.length} further views that prompt-scope pruning`);
      push('left out of this product. They are not yours to re-add — the contract above');
      push('is what QA counts.');
      push('');
    }
  } else {
    push('## Reference views');
    push('');
    push("The pack's own information architecture. Reference, not instruction — merge,");
    push('split, or drop them.');
    push('');
    for (const view of knowledge.referenceViews ?? []) {
      const entities = view.entities?.length > 0 ? ` {${view.entities.join(',')}}` : '';
      push(`- ${view.id} ${view.type}${entities} — ${view.title}`);
    }
    push('');
  }

  if (knowledge.themeTokens) {
    push('## Theme');
    push('');
    push(knowledge.themeTokens);
    push('');
  }

  const absent = [];
  for (const [heading, facts] of [
    ['Industry knowledge', knowledge.industryFacts],
    ['Visual direction', knowledge.visualFacts],
  ]) {
    // An empty section is a heading and nothing else, and the reader still pays for it
    // and still has to read far enough to find out. Measured on a toC pack:
    // `## Industry knowledge` rendered at 6 tokens -- the two words -- while
    // `## Visual direction` beside it took 911, so a fifth of that brief was visual
    // strategy and none of it was the industry knowledge the section is named for.
    // Content-shaped packs simply carry no state machines, and the brief should say
    // that in one line rather than open a door onto an empty room.
    const entries = Object.entries(facts ?? {})
      .filter(([, lines]) => (lines ?? []).length > 0)
      .filter(([section]) => !NOISE.test(section));
    if (entries.length === 0) {
      absent.push(heading);
      continue;
    }
    push(`## ${heading}`);
    push('');
    // `layoutTopology.navigation`, `layoutTopology.desktop`, `viewPresentation.viewId`,
    // `viewPresentation.role` … arrive pre-flattened, one key per dotted path, and were
    // rendered as one `**bold**` header plus a blank line each. On a toC pack that put
    // 911 tokens under `## Visual direction` -- a fifth of the whole brief -- most of it
    // the shape of the list rather than anything in it. Regrouped under the object they
    // came from, the values are unchanged and the scaffolding is paid once.
    const grouped = new Map();
    for (const [section, lines] of entries) {
      const dot = section.indexOf('.');
      const group = dot === -1 ? section : section.slice(0, dot);
      const leaf = dot === -1 ? null : section.slice(dot + 1);
      grouped.set(group, [...(grouped.get(group) ?? []), [leaf, lines]]);
    }
    for (const [group, members] of grouped) {
      push(`**${group}**`);
      for (const [leaf, lines] of members) {
        for (const line of lines) push(leaf ? `- ${leaf}: ${line}` : `- ${line}`);
      }
      push('');
    }
  }
  if (absent.length > 0) {
    // Named, not silently dropped: "the pack carries none" is a fact about the product
    // -- a content site really does have no approval gates -- and a reader who notices
    // a missing heading would otherwise wonder what went wrong.
    push(`> This pack carries no ${absent.join(' and no ').toLocaleLowerCase('en')}.`);
    push('');
  }

  if (budget) {
    push('---');
    push(`Variable half measured at ${Math.ceil(Buffer.byteLength(out.join('\n')) / 4)} tokens.`);
  }
  return `${out.join('\n')}\n`;
}

// Facts that cost tokens and answer nothing an author asks.
//
// `businessCapabilityDigest: fnv1a32:ba92a8c8` is a cache key. `sourceName`,
// `audience` and `industry` are already on the `## This product` line, three sections
// earlier and in fewer words.
const NOISE = /(?:^|\.)(?:[A-Za-z]+Digest|sourceName|audience|industry)$/u;

// The whole document, invariant prefix first. `invariantText` is the precomputed
// block when one exists; rendering it here is the fallback for an unbuilt checkout.
export function renderBrief(brief, invariantText = null) {
  return `${invariantText ?? renderInvariant(brief.componentMenu)}\n${renderVariable(brief)}`;
}
