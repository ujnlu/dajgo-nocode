// The rule behind a message, asked by the message.
//
// A measured run spent 18 tool calls reading this Skill's own source -- `sed -n` over
// `fixtures.mjs`, `extend-contract.mjs`, `open-shell.mjs`, `browser-qa-collector.mjs`,
// `authoring-contract.md` -- to answer three questions: how is an entity's identity
// field chosen, how many columns may a list show, and what is
// `data-manus-qa-selector-option`. Sixteen more went into `client/src/business` and
// `components/structures`, which the brief says not to open, for facts the brief
// already carries.
//
// The prohibition was not the problem. There was nowhere else to look: a gate names a
// rule, the brief summarizes it, and the only complete statement of it is in the code
// that enforces it. So the rules that gates name are written down here, keyed by the
// text a run actually sees, and reading one costs a command instead of five greps over
// a file with no lines.
//
// Each entry answers three things and stops: what the check looked for, why it is a
// rule at all, and what to change. Anything longer belongs in
// `references/authoring-contract.md`, which every entry can point at.

// What each command is for, one line each. Not a usage table -- `forge <command> --help`
// and `forge --help` own that -- just enough to end the question the reader asked.
const COMMANDS = {
  doctor: 'It answers whether this install can run at all.',
  brief: 'It matches an industry pack to the prompt and resolves the entities.',
  reconcile: 'It lists business nouns the prompt named that the domain does not carry.',
  derive: 'It authors the domain from a payload you write, for when no pack carries it.',
  extend: 'It adds an entity, field, View or command the pack lacked.',
  design: 'It draws four designs for this product and records the one the user picks.',
  payload: 'It prints the JSON shape `derive` or `extend` reads from stdin, with an example.',
  scaffold: 'It builds the database, domain API, contract, business layer and empty pages.',
  data: 'It profiles an attachment and compiles its rows into the seed.',
  fixtures: 'It asks for, and applies, the records the product opens with.',
  install: 'It materializes the primitives your pages import.',
  verify: 'It runs the static gates, then one browser QA pass.',
  repair: 'It groups the browser pass\'s findings by the file that has to change.',
  restore: 'It gives back pack Views that prompt-scope pruning removed.',
  drop: 'It removes an entity the domain carries and the product does not need.',
  menu: 'It lists the base primitives and structures.',
  facts: 'It shows the pack rows the brief summarized away.',
  cost: 'It reports what this run put in context and what it spent.',
  explain: 'It answers the rule behind a message a gate printed. You are using it now.',
  precompute: 'It rebuilds the offline projections. A build step, not a run step.',
  compare: 'It measures this pipeline against the compiler-led one.',
};

const TOPICS = [
  {
    id: 'database-provider',
    triggers: [
      'DATABASE_CAPABILITY_REQUIRED', 'DATABASE_TARGET_CONFLICT', 'DATABASE_LOCAL_INTENT_REQUIRED',
      'DATABASE_CAPABILITY_INVALID', 'DATABASE_TARGET_INVALID', 'database provider', 'sqlite',
      'supabase', 'mysql', 'postgres', 'which database', 'local-sqlite',
    ],
    title: 'Which database a generated app gets, and when that is decided',
    rule:
      'The request decides, at `scaffold`, and `forge scaffold <root> --database-tool '
      + 'execute_sql|supabase_execute_sql` (or `--runtime local|remote`) overrides it. A request '
      + 'that names MySQL/MariaDB gets MySQL; one that names Supabase/Postgres gets Supabase '
      + 'Postgres with row-level security; one that names no database gets SQLite in '
      + '`generated-app/.data/app.sqlite`, which is the default and the common case. It is '
      + 'decided once, at `scaffold`, and a later run against a different provider fails '
      + '`DATABASE_TARGET_CONFLICT`. Changing it means a fresh scaffold.',
    why:
      'Until the request was wired to it, the prompt did not choose the database and the flag '
      + 'did — `resolveDatabaseTarget` refuses to default at all (no requested provider and no '
      + 'visible database capability is `DATABASE_CAPABILITY_REQUIRED`), `local-sqlite` separately '
      + 'demands explicit local-only provenance (`DATABASE_LOCAL_INTENT_REQUIRED`), and both were '
      + 'satisfied by `--runtime` resolving to `local`. So a request asking for Supabase in as '
      + 'many words shipped on SQLite, and no gate could say so. `database-request.mjs` now reads '
      + '`forge/user-prompt.md` and supplies the requested provider; a request naming none still '
      + 'takes the same path it always did, byte for byte. A request naming two is refused '
      + '(`DATABASE_REQUEST_AMBIGUOUS`) rather than guessed at, because the target is fixed at '
      + 'scaffold. Supabase is not only a storage swap either — it moves `runtimeAuthority` from '
      + "the server's domain layer to database row-level security.",
    fix:
      'Wanted SQLite and the request named no database: nothing to do, that is what you have. '
      + 'Wanted a platform database: say so in the request, or rerun `forge scaffold` on a fresh '
      + 'root with `--database-tool execute_sql` (MySQL) or `--database-tool supabase_execute_sql` '
      + '(Supabase). Already scaffolded and want to switch: scaffold again somewhere new; the '
      + 'target is not editable in place, and hand-patching `selection.json` is overwritten by '
      + 'the next run. `<root>/database-target.json` says which provider this run chose, out of '
      + 'which sentence of the request.',
    where: '`forge --help` lists both flags under `scaffold`.',
  },
  {
    id: 'identity-field',
    triggers: [
      'identities must be unique', 'identityField', 'identity field', 'is missing',
      'repeats one record', 'differ in nothing else',
    ],
    title: 'How an entity\'s identity field is chosen, and what makes two records the same',
    rule:
      'The entity\'s `primaryField`, when that field is usable. Usable means: not a relation, '
      + 'a `createdTime`, an `updatedTime`, an image, a file or a boolean, and not a closed '
      + 'option set -- a status or a select cannot identify a record, because every record '
      + 'shares its values. When `primaryField` is not usable or is not declared, it falls to '
      + 'the first usable field that is `required`, then to the first usable field, then to '
      + '`id`, which is synthesized and unique by construction.',
    why:
      'Two checks sit on it, and they are not the same check. Identities must be unique, or the '
      + 'seed writes one record where the plan meant several. And the records must differ in '
      + 'something *besides* the identity: a synthesized key is unique by construction, so it '
      + 'would otherwise hide three byte-identical rows behind three different ids.',
    fix:
      'Vary the fields that carry meaning -- who or what each record is about, and when. Do not '
      + 'add a field the entity does not declare, and do not invent a value outside a declared '
      + 'option set. If the entity genuinely has no natural identity, that is what the '
      + 'synthesized key is for; give the other fields real spread.',
    where: 'assets/manus-web-dev/scripts/generation-governance.mjs — fixtureIdentityField, validateFixturePlan',
  },
  {
    id: 'fixture-rounds',
    triggers: [
      'FIXTURE_PLAN_INVALID', 'FIXTURES_INVALID', 'fixtures', 'planning-response',
      // The problem strings themselves, because they arrive inside a `problems` array as
      // often as behind the code, and a reader who pastes one line should land here.
      'pending entities', 'missing entity', 'mode must be initial-data',
      'requires at least two initial records', 'repeats one record', 'missing states',
      'reuse the same tuple', 'use empty-state', 'requires initial records',
      'requires non-empty media', 'requires distinct media',
      'requires coverage', 'unknown source record', 'unknown target record',
      'invalid date or time values',
    ],
    title: '`forge fixtures` reports every problem in the plan, not the first',
    rule:
      'One `fixtures --apply` validates the whole plan and returns every violation it found, as '
      + '`problems`. A single violation is returned as `detail` instead, in the same wording. '
      + 'Each one names an entity and a rule; `decodes` below says what to change for each '
      + 'shape of message.',
    // What each message asks for, because the message says what is wrong and not what to
    // write. A run that could not place `pending entities RestaurantStore, DiningTable,
    // MealPeriod` asked this command, got the paragraph above about reporting problems in
    // one pass, and went back to guessing -- the topic was right about the round shape and
    // silent about the sentence in front of it.
    decodes: {
      '<E>.mode must be initial-data or empty-state':
        'the entry is still `pending`, which is the unanswered state. `initial-data` for '
        + 'anything a page lists; `empty-state` only where the validator refuses records.',
      'pending entities <E>, <E>':
        'the plan carries those entities and the response answered none of them. On an older '
        + 'install it also fired for an entity the response named that the plan did not carry '
        + '-- unrecoverable, since no answer could clear it; `forge fixtures <root>` now asks '
        + 'for relation targets too, and a name the contract does not declare is reported as '
        + '`notInThisContract` rather than blocking.',
      'missing entity <E>':
        'the plan carries it and the response has no entry for it at all. Every entity the '
        + 'request lists needs an entry, `empty-state` included.',
      '<E> requires at least two initial records':
        'one record is a placeholder, not a data set: lists, filters and sorts all read as '
        + 'broken over a single row. Write at least two that differ.',
      '<E> repeats one record: <id> A and B differ in nothing else':
        'the identity values differ and nothing else does. Vary what the record is about -- '
        + 'who, what and when -- rather than renaming one row.',
      '<E> missing states <s>':
        'a declared state has no record in it, so the surface that shows that state opens '
        + 'empty. One record per state in the machine.',
      'heterogeneous entities reuse the same tuple: <A>, <B>':
        'two different entities carry a record with identical values. They are different '
        + 'things and their records have to read as different things.',
      '<E> is a private or transactional ToC entity that the local provider does not seed; use empty-state':
        'this entity holds what a person submits -- a booking, a lead, an application. '
        + 'Shipping invented ones ships fabricated personal records. `empty-state`, with a '
        + '`reason` saying why.',
      '<E>.<f> is a contact channel, and the local provider strips those':
        'the identity column is a phone number or an email, and the provider drops those from '
        + 'every seeded record, so the rows would have nothing to name them. Which answer is '
        + 'right depends on the table: a back-office one the product ships rows of moves its '
        + '`primaryField` to a column the provider keeps (a name, a code) and keeps its records; '
        + 'a private archive of what a visitor submitted about themselves is `empty-state` with '
        + 'a `reason`. Choosing `empty-state` for the first kind leaves every relation column '
        + 'pointing at it unresolvable and fails `seed-coverage`.',
      'publicly readable directory entity <E> requires initial records':
        'the opposite direction -- this one is a public catalogue and `empty-state` ships a '
        + 'product whose main page is empty. `initial-data`.',
      'operational resource entity <E> requires non-sensitive initial records':
        'a room, a table, a bed, a capacity: the product cannot be operated without them, and '
        + 'they carry nobody\'s personal data. `initial-data`.',
      '<E>.<f> requires non-empty media for every initial record':
        'a View renders that field as an image, so a blank one is a broken tile. Every record '
        + 'needs a value -- a path under the app is safest, since the browser pass fetches it.',
      '<E>.<f> requires distinct media across initial records':
        'one image repeated across a gallery reads as a rendering bug. One per record.',
      'relationship <k> requires coverage':
        'the relationship needs at least one `{sourceRecordId, targetRecordId}` link, written '
        + 'with the two records\' *identity values*, not ids. An `empty-state` source is exempt '
        + 'and must declare none.',
      'relationship <k> has unknown source record / unknown target record':
        'a coverage link names an identity value that no record in that entity carries. Usually '
        + 'a record renamed on one side and not the other.',
      'invalid date or time values in <E.f>, <E.f>; date uses YYYY-MM-DD and datetime uses ISO 8601':
        'a field declared (or named like) `date` holds something other than `YYYY-MM-DD`, or one '
        + 'declared `datetime` holds something other than full ISO 8601 (`YYYY-MM-DDTHH:mm:ss.sssZ`'
        + '). A localized string (`2025年4月15日`), a bare year, or a `date` value with a time '
        + 'component all fail this the same way. One line per plan, every offending `entity.field` '
        + 'pooled into it -- fix every one named before rerunning.',
    },
    why:
      'It used to stop at the first. A recorded run spent 17 minutes and 39 tool calls on eight '
      + 'sequential rounds -- one entity\'s identities, then another\'s duplicates, then the '
      + 'same entity again -- regenerating its whole fixture script each time for one line of '
      + 'feedback. Every one of those problems was in the plan on the first run.',
    fix:
      'Fix all of them, then rerun once. If the plan comes from a generator you wrote, fix the '
      + 'generator for all of them before running it again. `forge fixtures <root>` reprints the '
      + 'request with every entity still pending, its identity field, its declared states and '
      + 'its closed option sets -- which is what a value gets rejected over.',
    where: 'new-sKills/scripts/fixtures.mjs — pendingState, applyFixtures; '
      + 'assets/manus-web-dev/scripts/generation-governance.mjs — validateFixturePlan.',
  },
  {
    id: 'stray-action',
    triggers: [
      'strayActions', 'unreachableEntities', 'gate: actions', 'does not declare',
      'NO VIEW RENDERS THIS', 'no View renders', 'action `@/contract` does not declare',
    ],
    title: 'A command the contract never declared, or an entity no page can reach',
    rule:
      'An action marker names a command `@/contract` declares — a View\'s own `actions` or '
      + 'an entity\'s `actions[].id`, plus the runtime vocabulary (`create`, `update`, '
      + '`delete`, `transition`, `open-form`, `navigate`, `search`, `filter`, `export`). An '
      + 'id outside that set is a promise nothing backs. The mirror of it is an entity in '
      + 'the contract that no View renders and no page reads or writes: real in the schema, '
      + 'absent from the product.',
    why:
      'They are one failure from either end. A delivered memorial product carried '
      + '`MemorialTribute` — the candles and the flowers — with no View and no declared '
      + 'action, and the page answered that with `Acender vela`, a button marked with an '
      + 'invented id that opened a toast and wrote nothing. `fields` had asked the same '
      + 'question about field names since the first release; nobody had asked it about '
      + 'actions.',
    fix:
      'For a stray id: use the declared one, or `forge extend <root> --stdin` to declare the '
      + 'command on the entity it writes to, or remove the control. For an unreachable '
      + 'entity: reach it from a page that already exists — `useCreateRecord(\'<Entity>\')` '
      + 'and `useRecords(\'<Entity>\')` need no View of its own, which is what a counter or a '
      + 'guestbook wants — or give it a surface with `forge extend`, or leave it unused on '
      + 'purpose. It warns rather than blocks, because leaving a pack supplement alone is a '
      + 'legitimate decision and inventing a control for it is not.',
    where: 'new-sKills/scripts/authored-actions.mjs',
  },
  {
    id: 'announce-only-command',
    // Not `inert` on its own and not `business-command-missing-contract-marker`: both
    // already belong to entries that answer them better, and a trigger broad enough to
    // win those steals the answer rather than adding one.
    triggers: [
      'announceOnly', 'only announces', 'toast is not a result', 'the result rule',
      'render and can do nothing', 'no handler, no href', 'gate: inert', 'produced no result',
      'unverifiedBusinessActionTargets',
    ],
    title: 'A control that does nothing: no handler, or a handler that only announces',
    rule:
      'A visible business command must produce a persistent, query, navigation, disclosure '
      + 'or download result bound to its declared action. A toast, a label and an active '
      + 'state are announcements about a result, not the result. The `inert` gate reads both '
      + 'halves of that: a raw control with no handler, no href, no submit and no spread '
      + '(`problems`), and a resolvable handler whose every call is a toast, an alert or a '
      + 'console line, the empty handler included (`announceOnly`).',
    why:
      'A delivered memorial product rendered `Acender vela`, `Oferecer flores` and '
      + '`Visitar história` down a sidebar; clicking the first opened `Vela acesa com '
      + 'carinho` and wrote no tribute, moved no count and changed no state. Nothing caught '
      + 'it: the static check read attributes and stopped at `onClick=`, and the browser '
      + 'pass only collects a control as a command when its label matches a verb it knows in '
      + 'English or Chinese — which `Acender vela` does not. Marked controls are now '
      + 'collected in any language, and the handler is read before the browser opens.',
    fix:
      'Give the command its result. `useRunAction`, `useCreateRecord`, `useUpdateRecord`, '
      + '`useRemoveRecord` and `useTransitionRecord` from `@/business` are the persistent '
      + 'ones; a route change is navigation; an overlay is disclosure. Keep the toast beside '
      + 'the result rather than instead of it. If the contract declares no action behind the '
      + 'control, the control is the thing to remove — or `forge extend <root> --stdin` adds '
      + 'the action and the entity it writes to, and then the button is real. A control with '
      + 'no handler at all is the same decision one step earlier: wire it or remove it, and '
      + '`disabled` is the honest third answer when the product genuinely does not have it '
      + 'yet.'
      + ' `unverifiedBusinessActionTargets` has a second reading that is not this one, and '
      + 'reaching for a handler is the wrong move under it: the control may be wired and '
      + 'simply never exercised, because the flow that would have exercised it failed first. '
      + 'A `<view>:update:<label>` target reported alongside `missing update entry` or '
      + '`missing update form` on the same View is that case -- one defect, printed twice. '
      + 'Fix the entry (`forge explain "missing update entry"`) and the target clears with '
      + 'it; wiring a handler that already exists closes neither.',
    where: 'new-sKills/scripts/inert-controls.mjs — announceOnlyCommandsIn',
  },
  {
    id: 'loading-forever',
    triggers: [
      'loading with no absence branch', 'gate: absence', 'loads forever', 'notFound',
      '正在加载', '加载中', 'permanent spinner', 'no such record',
    ],
    title: 'A detail page that renders its loading state for a record that is not there',
    rule:
      'A record read has three answers -- the record, still arriving, and no such record -- '
      + 'and a page that resolves one record from the URL has to draw all three. `useRecord` '
      + 'returns `notFound` beside `data` and `isLoading`: true when the id matches no record, '
      + 'and true when the route arrived without an id at all. The `absence` gate reads the '
      + 'authored pages for the shape that answers the third with the second.',
    why:
      "A delivered product's report route was `正在加载尽调报告...` and nothing else, at every "
      + 'reload. Nothing was slow: the URL carried the 报告编号 the reader is given rather than '
      + 'a stored id, and the page had a branch for "no record yet" and none for "no such '
      + 'record". Every other gate passed -- it typechecks, the route answers, '
      + 'the markers are right, and the browser pass asks whether clicking a row changed the '
      + 'URL, not whether the destination resolved.',
    fix:
      'Draw the third answer as a screen: what was looked for, and the way back to the list. '
      + '`const { data, isLoading, notFound } = useRecord(entity, id)` is the direct form; a '
      + 'page that resolves its record by hand has the same state in `find` returning '
      + '`undefined` once the list has loaded. Note also that the id may be either one: the '
      + 'domain API resolves a record by its stored id and by the value of its `primaryField`, '
      + 'so `/reports/BG-HD-2026-0815` is a working URL and does not need the uuid.',
    where: 'new-sKills/scripts/loading-resolution.mjs — unresolvedLoadingIn; '
      + 'templates/web-db-user/client/src/business/records.ts — useRecord',
  },
  {
    id: 'business-photographs',
    triggers: [
      'gate: photographs', 'no page renders an image', 'business image', 'no pictures',
      '业务图片', '照片', 'imagery', 'image field', 'photographs:',
      'one image repeated', 'image path names no file', 'mediarequired',
      'more records than photographs', 'no column for', 'media field with no value',
    ],
    title: 'The photographs: which products have them, and why a page shows none',
    rule:
      'A picture in the product is a chain of four. The contract declares a field typed '
      + '`image`; `forge fixtures --apply` seeds one URL per record into it and '
      + '`fixture-integrity` refuses a blank one or the same image repeated; the page '
      + 'renders it; and the `photographs` gate fails an entity whose records carry one that '
      + 'no page of that entity shows. The brief prints `photographs:` per product — the '
      + 'fields it has, or `none`. Both fixture rules stop where the run stops being able to '
      + 'answer them. The repeat rule asks for one photograph per record only up to the '
      + 'smallest pool the generator holds (seven); past that the pictures do not exist and it '
      + 'reports `more records than photographs` instead of failing. The blank rule splits on '
      + 'where the rows came from: blank on every row of an *imported* entity means the '
      + 'attachment has no column for the field, which is a field to delete rather than data '
      + 'to find.',
    why:
      'A delivered product of 35 entities and 59 Views shipped without a single `<img>`, and '
      + 'nothing in the flow could have said so: no entity declared an image field, so '
      + 'fixtures never asked for a photograph, no page had one to render, and every gate was '
      + 'green over a catalogue of dishes and tables. Two things kept it invisible — a '
      + 'derived domain never got asked for the field (`forge derive` documented every field '
      + 'type but that one, and wrote no `imagery` block into its pack), and '
      + '`references/design-pass.md` said "there is no network and no image file anywhere in '
      + 'this flow", which is true of the offline comp renderer and false of the product.',
    fix:
      'Read the brief\'s `photographs:` line first. It names fields: render them where the '
      + 'record is shown, at the size the picture is worth — `<img src={String(record.values.'
      + '<field>)} alt={...} loading="lazy" />`, with a fixed aspect so a slow remote image '
      + 'does not move the layout. It reads `none` and the product presents things a person '
      + 'looks at: the missing piece is a contract field, so `forge extend <root> --stdin` '
      + 'with `{"name":"photo","label":"照片","type":"image"}` on that entity, then `forge '
      + 'fixtures --apply` seeds an https URL on images.unsplash.com or images.pexels.com per '
      + 'record. A records-only back office legitimately has none, and draws the pack\'s '
      + '`imagery.fallback` instead — and a page bound to no entity at all (a welcome screen, '
      + 'a process explainer) is not limited to that fallback either: the same https URL on '
      + 'the same two hosts is open there too, chosen for what the product itself is rather '
      + 'than for a record, when a real photograph reads better than a drawn mark does. '
      + 'One case is not this gate\'s at all: a field the contract declares and the seed '
      + 'leaves blank on every record. The gate defers it (`deferred`, with the entity named) '
      + 'because rendering an absent value draws a broken tile per row, and `fixtures` already '
      + 'reports the blank by name — answer that one, and the photograph then has something '
      + 'to show. Answering it can mean deleting it. `an image field the attachment has no '
      + 'column for` is `fixtures` saying the rows came off an attachment and not one of them '
      + 'fills this field, so there is nothing to seed it from: the payload wrote the field '
      + 'rather than the data carrying it, which is what a request sentence about *uploading* '
      + 'pictures turns into when it is read as a picture on every record. Drop it '
      + '(`nocode redomain <root> --stdin`, or `forge extend`), or map the attachment column '
      + 'that holds the picture in `industry/data-mapping.json`. A line-item ledger is read, '
      + 'not looked at, and is one of the products that legitimately has no photographs at '
      + 'all.',
    where: 'new-sKills/scripts/unrendered-media.mjs — unrenderedMediaGate; '
      + 'new-sKills/scripts/fixture-integrity.mjs — mediaFieldsOf; '
      + 'new-sKills/references/design-pass.md — When there is nothing to photograph',
  },
  {
    id: 'authored-locale',
    triggers: [
      'gate: locale', 'authored string', 'Latin words', 'written in Latin',
      'english in a chinese product', '英文', 'authoredLocaleGate', 'chrome',
    ],
    title: 'The pages speak the product\'s language, including the words the contract never gave them',
    rule:
      'A product whose own language is not written in Latin script fails `forge verify` on '
      + 'any authored string written in a script that is not its own — an eyebrow, an empty '
      + 'state, a button, a column header that is not a field label, or a label sitting in a '
      + 'plain `[[id, label]]` navigation array in `App.tsx`. Held per script, not per "Latin '
      + 'or not": an ar-SA product is checked against Arabic, so Chinese chrome is exactly as '
      + 'reportable there as Latin chrome is in a zh-CN product. Units, file formats and the '
      + 'acronyms a language reads as native (PDF, VIP, API, kg) are not reported, and a '
      + 'product whose own language is Latin is skipped entirely.',
    why:
      'A delivered zh-CN restaurant opened its edit dialog with `EDIT RECORD` set in Latin '
      + 'caps over 编辑食材, and nothing in the flow could have said so. `localizationGap` '
      + 'translates the *contract* — entity and field labels, View titles, navigation, states, '
      + 'roles — and it only runs when the pack\'s own language differs from the product\'s, so '
      + 'a zh-CN product derived from a zh-CN request skips it outright. Every string the pages '
      + 'invent afterwards had no reader at all. The cost was not one English phrase: one '
      + 'dialog got the Latin eyebrow and the others did not, which is the house style reading '
      + 'as two products through the one channel no gate covered.\n\n'
      + 'That first incident shaped the gate around one direction — Latin left in a non-Latin '
      + 'product — and every industry pack\'s own knowledge base is itself largely Chinese, so '
      + 'the far more common exposure went unheld: a Pioneer build (locale ar-SA) shipped a '
      + 'correctly-Arabic login hero over a sixteen-item sidebar copied straight out of '
      + '`forge/brief.md`\'s Views section — 运营仪表盘, 支付管理, 供应商付款 — and passed '
      + '`gate: locale` clean, because the check only ever looked for Latin letters and only '
      + 'ever read `client/src/pages`, never `App.tsx`. A navigation table is data, not JSX '
      + 'text, so even a page-scoped Han check would have missed it.',
    fix:
      'Write it in the product\'s language. A label that belongs to the contract — an entity, '
      + 'a field, a View title, a state — is not authored at all: read it from `@/contract` and '
      + 'it stays translated when the contract is. The gate prints the file, the line and the '
      + 'string, and now reads `App.tsx` alongside every page.',
    where: 'new-sKills/scripts/authored-locale.mjs — authoredLocaleGate, foreignChromeIn, homeScriptsFor',
  },
  {
    id: 'dead-column',
    triggers: [
      'column the provider never fills', 'never fills', 'renders empty on every row',
      'phone column', 'empty column', '–', 'sensitive column',
      // The actual `detail` string starts here (`providerStripsField`'s message,
      // fixture-integrity.mjs) — a query built by pasting the front half of the printed
      // text, rather than the tail these triggers above were written around, scored 0
      // against every topic and fell through to blocked even though this is the topic.
      'local provider drops it from every seeded record', 'and the local provider drops it',
      'identifying column the provider never fills', 'is identified by it',
      'cannot repair this', 'surface never gives away the column it is identified by',
      // The neighbouring rule, which lands here because a reader who pastes either message
      // is asking the same question about the same column. Without these it scored against
      // an unrelated design topic. See `fix` for what separates them.
      'column no record fills', 'has no value on any of the',
      'renders a heading with an empty cell on every row',
    ],
    title: 'A column the demo can never fill renders a dash on every record',
    rule:
      '`buildPlannedFixtures` drops every field that is `sensitive` or typed `email`/`phone` '
      + 'before a record reaches the database — a demo does not open holding invented personal '
      + 'contact details. `fixture-integrity` fails when a surface foregrounds one of those '
      + 'fields anyway, because that column is empty on every row the product will ever hold — '
      + 'except where the stripped column is the one the surface is identified by, which is '
      + 'reported and does not fail. Nothing may take that column away: `projectedColumns` '
      + 'adds it back to any narrowing that leaves it out, and `providerDeadColumnProjection` '
      + 'never writes it away, deliberately, because a waitlist keyed by `email` is a product '
      + 'decision and not a seeding accident.',
    why:
      'A delivered 预订管理 rendered three reservation cards, each reading `联系电话  –`. '
      + 'Nothing was wrong with the page and nothing was wrong with the plan: the plan carried '
      + 'a phone number for every reservation, and the provider dropped it on the way in. Every '
      + 'gate read the plan, saw the numbers, and passed.',
    fix:
      'Two rules print about an empty column and they are not the same rule. This one '
      + '(`column the provider never fills`) is about a value that is thrown away at the door, '
      + 'so it fails: nothing anyone writes can ever fill it. `column no record fills` is the '
      + 'other one — the value *could* land and nobody has written it — and that one is '
      + 'reported, never failed, and the column stays on the page: a heading with an empty cell '
      + 'says the fact is unknown, and no heading at all says the product does not track '
      + 'something its own form still collects. `forge fixtures <root> --review` is the pass '
      + 'that fills it if these records should carry the fact.\n'
      + 'The repair for *this* one is on the surface, not on the records — authoring a value '
      + 'cannot help, because the value is stripped. Narrow the View in '
      + '`industry/surface-projection.json` with a reason, or drop the column from the View. An '
      + 'entity that legitimately ships empty is `empty-state` in the fixture plan and is not '
      + 'reported.\n'
      + 'For the identifying column the projection file is the one file that cannot carry it, '
      + 'and telling anyone to edit it there is how a run ends up hand-editing the compiled '
      + 'contract instead: measured over the 416 shipped packs, every dead-column finding left '
      + 'after the automatic narrowing was that column. Declare a column the provider keeps — a '
      + 'name, a title — ahead of it on the View (`forge extend`, or the `views` entry in a '
      + '`derive` payload), and the automatic narrowing takes the stripped one away by itself.',
    where: 'new-sKills/scripts/fixture-integrity.mjs — providerStripsField; '
      + 'ProviderAdapters/local-sqlite/server/manus-domain/demo-fixtures.ts — buildPlannedFixtures',
  },
  {
    id: 'fold-carries-no-work',
    triggers: [
      'first screen carries no business surface', 'full-viewport hero', 'above the fold',
      'fold', 'hero', '首屏', '英雄区', '落地页', 'landing page', 'announcing the product',
    ],
    title: 'The first screen announces the product instead of showing it',
    rule:
      'On desktop, the first viewport of every contract View has to carry something the '
      + 'reader can act on — a record, a bound field value, a form control, a search box, '
      + 'a declared empty state, a map — or a real body of reading (240+ visible '
      + 'characters), which is what a help or document View leads with. A title, a '
      + 'subtitle, badges, navigation buttons and an illustration are all *about* the '
      + 'product; they are not counted against the floor.',
    why:
      'A delivered resource library reproduced its comp\'s hero band — eyebrow, title, '
      + 'four markers, the line-art illustration — and delivered it as 100% of the first '
      + 'viewport, with the search, categories and resource cards the comp draws pushed '
      + 'below the fold behind a 浏览资源目录 button. The band fills 20% of the comp\'s '
      + 'frame. The house style carried perfectly, which is exactly why the page read as '
      + 'designed while showing nothing, and every gate passed: density reads the whole '
      + 'surface, fold included or not, and the fidelity numbers report after the fact.',
    fix:
      'Keep the hero honest about its own height — it earns the space it takes when the '
      + 'work is visible under it, not merely announced by it. Bring the primary surface '
      + 'into the first viewport: the search and the first records on a catalogue, the '
      + 'table on a management View, the form on a submission View. If the View is '
      + 'genuinely a reading page, let it read — the floor is characters, not markers.',
    where: 'assets/manus-web-dev/scripts/browser-qa-collector.mjs — foldAudit, foldFailure',
  },
  {
    id: 'design-carries-to-every-page',
    triggers: [
      'design carries to every page', 'carry less than', 'carries to every page',
      'carryToEveryPage', 'oneScreen', 'fills', 'of its frame', 'sparse', 'empty page',
      '其他页面', '没学到', '页面太空', '只有首页', 'improvised',
    ],
    title: 'One View got the attention and the rest were improvised, or none of them got enough',
    rule:
      'Two checks, both pixel-measured on a 32x24 grid, both from `browser-qa-collector.mjs`. '
      + '`densityShortfalls` compares every delivered View against the product\'s own richest '
      + 'page and reports any record-bearing View carrying less than 55% of what that page '
      + 'carries -- relative, no absolute target, because the richest page is the proof the '
      + 'product could do better. `primaryViewFillShortfall` catches what that one cannot: a '
      + 'product uniformly thin has no richer page to compare against, so it measures the '
      + 'View the product opens on against `fillTarget` -- this pack\'s own compiled fill '
      + 'number, carried over from its former reference image (`--business-density-fill` in '
      + '`business-theme.css`) -- and reports it at under 60% of that.',
    why:
      '`oneScreen` has said "finishing one page and improvising the rest is the failure '
      + 'this exists to prevent" for as long as the pass has existed, and `houseStyleDisagreements` '
      + 'reads *agreement*, which a product satisfies perfectly by being uniformly plain -- '
      + 'neither catches a product that is consistently, generously empty rather than '
      + 'inconsistently so. A delivered restaurant console gave its dish catalogue a stat '
      + 'row, photography and a live-order rail, then gave every other View a two-column '
      + 'grid of four-line cards on an empty field -- `densityShortfalls`\' case. A delivered '
      + 'memorial console read as a header, a hero and generous whitespace on every page '
      + 'alike, agreeing with itself perfectly, nowhere near how full this industry\'s own '
      + 'material actually runs -- `primaryViewFillShortfall`\'s case, and the reason it '
      + 'exists: a page can be consistent with the rest of its own product and still be '
      + 'consistently emptier than this industry\'s own material calls full.',
    fix:
      'Not by matching one page\'s composition onto another it does not fit -- a shift '
      + 'calendar is not a dish list, and a calendar drawn as a dish list is the same '
      + 'defect facing the other way. What carries is that the regions are filled: the '
      + 'page leads with something other than its own title, a record shows at rest '
      + 'roughly as much as the richest View\'s records show at rest -- rather than three '
      + 'fields and a chip -- and the context the View has -- counts, states, times, the '
      + 'related records, the image field the entity already declares -- is on the page '
      + 'instead of one click away. `forge facts <root>` has the rows the brief summarized '
      + 'away, and the entity\'s own declared fields are the cheapest honest density there '
      + 'is. If the page really holds four short records, it is the empty state that needs '
      + 'authoring, not filler: `forge explain "empty state"`. Where the field this adds is '
      + 'an image, the pack\'s own `imagery.treatment` line -- printed in `forge/brief.md`\'s '
      + '"Visual direction" section, the same one this whole fix is chasing density from -- '
      + 'already says how to crop it; forcing a portrait into a short full-bleed strip to '
      + 'raise the fill number is the density floor being satisfied by clipping the subject '
      + 'out of the frame, which reads as broken rather than as a photograph. A recorded '
      + 'run added a `h-36 object-cover` band across every `MemorialDeceased` card to close '
      + 'exactly this finding and delivered faces cropped at the mouth on every one of them.',
    where: 'assets/manus-web-dev/scripts/browser-qa-collector.mjs — renderedDensity, '
      + 'densityShortfalls, primaryViewFillShortfall, loadContractExpectations; '
      + 'assets/manus-web-dev/scripts/compile-theme.mjs — the --business-density-fill token.',
  },
  {
    id: 'house-style',
    triggers: [
      'houseStyle', 'holdEveryPageToThese', 'house style', 'pages look different',
      'inconsistent', '不统一', '各做各的', 'pageTitle', 'recordFrame',
      'disagrees with itself', 'the face a page title', 'the frame around a record',
      'the shape of a command', 'the face body text',
    ],
    title: 'Four decisions every page is held to agree with the others on',
    rule:
      'The browser pass measures four decisions on every rendered View surface from '
      + 'computed style: `pageTitle` (face, weight, transform), `body` (face), `recordFrame` '
      + '(radius, border, shadow, ground) and `command` (radius, transform, weight, ground, '
      + 'ink) — then fails the product when a page disagrees with the majority of the '
      + 'others: `the product disagrees with itself about <decision>: <answer> (pages) vs '
      + '<answer> (pages)`, naming the majority and the odd page out. It compares the face '
      + 'a title is set in and not its size — a dashboard heading and a detail heading may '
      + 'differ in scale — and stays silent under three measured pages, or where a page '
      + 'answers a decision with nothing. There is no external target to check against; '
      + 'the pages are the standard for each other.',
    why:
      '`references/design-pass.md` has named these as decisions worth holding constant '
      + 'across a product, and nothing enforced it for a long time: a run wrote page one '
      + 'with a certain typeface and frame, then re-decided all four on pages two through '
      + 'fifteen. A delivered restaurant shipped a sans-serif page title on one surface and '
      + 'a serif on the next, square buttons here and rounded there — fifteen pages that '
      + 'read as fifteen products.',
    fix:
      'When the browser pass reports a disagreement, the named minority page is the one to '
      + 'change — not the majority, and not the check: two pages of one product that '
      + 'disagree read as two products, which is louder than any single page being plainer '
      + 'than it could be. Pick a typeface, a frame radius/border/shadow treatment and a '
      + 'command shape early and reuse them literally — the same class names or the same '
      + 'shared component — rather than re-deciding per page, since nothing else in this '
      + 'flow catches drift before this gate does.',
    where: 'assets/manus-web-dev/scripts/browser-qa-collector.mjs — renderedHouseStyle, '
      + 'houseStyleDisagreements',
  },
  {
    id: 'localization-coverage',
    triggers: [
      'LOCALIZATION_COVERAGE_MISSING', 'LOCALIZATION_COVERAGE_COPIED_THROUGH',
      'stage: localization', 'localization', 'have no translation',
      'localizationCopiedThrough', 'copiedThrough', 'copied-through', 'map to themselves',
      'GENERATION_LOCALE', 'half-translated',
    ],
    title: 'The pack is written in one language and the product speaks another',
    rule:
      'The contract carries every visible string — entity and field labels, View titles, '
      + 'navigation, state and role names — and the scaffold compiles them into `@/contract`, '
      + 'the pages and the database. When the pack\'s language is not the product\'s, every '
      + 'one of them needs a translation before anything is compiled, because nothing '
      + 're-reads the file afterwards. A value equal to its own key is only accepted where '
      + 'the two languages genuinely agree on it — a brand name, a currency code, a unit. '
      + 'A label copied back unchanged in a different script is rejected the same as an '
      + 'empty one.',
    why:
      'A delivered Brazilian memorial back-office shipped Portuguese page titles and '
      + 'navigation over list headers reading `逝者姓名 | 主照片 | 出生日期`, with an `ACTIONS` '
      + 'column in English because that word is on the chrome list and `Ações` is not. That '
      + 'much is `localizationCopiedThrough` — reported, because a run needs to see what it '
      + 'left. What it used to leave *un*reported was the same shape a run gets from pasting '
      + 'every source string back as its own translation: the coverage check read non-empty, '
      + 'not different, so a Pioneer build (locale ar-SA) shipped a fully-Arabic login hero '
      + 'over a sidebar still carrying the pack\'s own Chinese — 支付管理, 患者管理 — because '
      + '`forge/localization.json` mapped each of those labels to itself and every key had a '
      + 'value. `copiedThroughOffLocale` is what closed it: a copied-through entry that reads '
      + 'as prose (`isProseString`) in a script that is not the product\'s own '
      + '(`scriptForLocale`) is now a hard block, `LOCALIZATION_COVERAGE_COPIED_THROUGH`, '
      + 'both at `forge scaffold` and inside `createViteApp`\'s own compile step — a proper '
      + 'noun or a unit surviving translation as itself still passes, because it is not prose '
      + 'and not evidence of anything skipped.',
    fix:
      '`forge scaffold` writes `forge/localization.json` with every source string and an '
      + 'empty value, and blocks with `stage: localization`. Fill the values in the product\'s '
      + 'language and run it again. `LOCALIZATION_COVERAGE_COPIED_THROUGH` names the specific '
      + 'keys that still read as the pack\'s own language — translate those for real; the file '
      + 'is rewritten with exactly those blanked back to empty and everything already '
      + 'genuinely translated left alone, so re-filling is not starting over. A header may '
      + 'then be written in the product\'s language as long as the `th` carries '
      + '`data-column="<field>"`, and a row-actions header as long as it carries '
      + '`data-column-role="actions"`.',
    where: 'new-sKills/scripts/stages.mjs — localizationGap; '
      + 'assets/manus-web-dev/scripts/generation-locale.mjs — assertLocalizationCoverage, '
      + 'copiedThroughOffLocale',
  },
  {
    id: 'declared-columns',
    triggers: [
      'unexpected visible fields', 'did not render declared field', 'declared column',
      'columns', 'column limit', 'did not bind declared field',
    ],
    title: 'An EntityList renders exactly the columns its View declares — no more, no fewer',
    rule:
      'There is no column *limit*. There is an exact set: `views[].columns` in `@/contract`, '
      + 'narrowed only by an entry the surface itself declares in `industry/surface-projection.json`. '
      + 'The browser pass fails a column it did not expect (`has unexpected visible fields`) as '
      + 'loudly as one that is missing (`did not render declared field`), and a header has to be '
      + 'bound to a value in its column, not just present.',
    why:
      'Which fields a surface shows is a product decision and the pack made it. A Brazilian '
      + 'memorial listed a plot code and an operational status to grieving families because its '
      + 'View declared five columns and the page rendered all five.',
    fix:
      'Read the View\'s `columns` from `@/contract` and render those. `序号`, `操作`, `选择` and '
      + 'their English equivalents are chrome and are not counted; anything else you add to the '
      + 'header row will be reported. To show fewer, add a `surface-projection.json` entry with '
      + 'a reason — it may narrow the declared columns and may not invent one. '
      + 'The header text itself is not the contract: `<th data-column="deceasedName">Nome do '
      + 'falecido</th>` is matched on the attribute and its text is never read, so a product '
      + 'that does not speak the pack\'s language translates its headers rather than shipping '
      + 'them in Chinese. The row-actions heading needs `data-column-role="actions"` before it '
      + 'can be written in any other language.',
    where: 'assets/manus-web-dev/scripts/surface-projection.mjs, browser-qa-collector.mjs — unexpectedProjectionFields',
  },
  {
    id: 'form-projection',
    triggers: [
      'missing update fields', 'unexpected update fields', 'missing create entry',
      'missing update form', 'missing create form', 'formProjectionFailures', 'missing update entry',
      // The create half of the pair. Both were missing while every `update` variant was
      // here, so a run that pasted `menu-gallery:missing create fields:...` -- the exact
      // string the gate prints -- got the topic list instead of this entry, read
      // `entity-form.tsx` to work it out, and reached this topic only by guessing its id.
      'missing create fields', 'unexpected create fields',
      // `page-projection.mjs` — the static gate, before a browser ever opens — prints
      // neither of the two phrases above. Its own sentence is `<view>'s <create|update>
      // form has to project N field(s); a, b, c appear nowhere in this file`, and a run
      // that pasted that verbatim (the only text it had) got the topic catalogue back
      // instead of this entry, because `score()` only matches a trigger that is a
      // substring of the pasted query.
      'has to project', 'appear nowhere in this file',
    ],
    title: 'What a mutation form has to project',
    rule:
      'Every field the entity declares that the server does not own — not `autonumber`, '
      + '`createdTime`, `updatedTime`, `createdBy`, `updatedBy`, `formula`, not a field marked '
      + '`readOnly`, and not one an `EntityForm` View supplies through `initialValues`. If the '
      + 'contract declares an `EntityForm` View with its own `fields`, that list narrows it. '
      + 'The pass reads each control by `data-qa-field` or `name`.',
    why:
      'QA fills the form by walking the entity\'s declared fields. A field the form does not '
      + 'show cannot be filled, the submit is incomplete, and the command reports as unverified '
      + 'on a page that looked finished.',
    fix:
      'Project the full list. `create` additionally needs an entry point the pass can click: '
      + '`data-business-action="create"`, a create-mode `EntityForm`, or a button whose text '
      + 'reads as one. `forge verify` reports all of this statically now — before the browser.'
      + ' Where the form *lives* is not constrained -- a dialog, sheet or drawer passes as an '
      + 'inline form does; `forge explain "form placement"` has that.'
      + ' `update` has an entry point too, and it is the half that has cost the most rounds: '
      + '`recordEntryProps(recordId)` on the row wrapper, `data-business-action="update"` on '
      + 'the button, on an ancestor of it, or a `[data-update-entry-picker="true"] select`. '
      + 'All four are matched, and the pass clicks the control inside the wrapper rather than '
      + 'the wrapper -- so a `flex justify-end` row whose centre is empty space is no longer '
      + '`missing update form`, and the exercised label is read off the button, so closing '
      + 'the form failure also closes `unverifiedBusinessActionTargets` for that command. If '
      + 'those two alternate across rounds on the same View, the install predates that fix.',
    where: 'assets/manus-web-dev/scripts/browser-qa-collector.mjs — mutationViews, requiresUpdateFormProjection',
  },
  {
    id: 'contract-columns-missing',
    triggers: [
      'declares no columns', 'columnlessListViews', 'no columns', 'exactFieldProjection',
      'contract-defects', 'hand-edit', 'final-app-definition',
    ],
    title: 'An EntityList with no declared columns, and why editing the JSON is not the fix',
    rule:
      'A list View must declare `columns`. The browser pass turns on an exact field '
      + 'projection for every `EntityList`, so an empty declared set does not mean "anything '
      + 'goes" -- it means every column the page renders is unexpected. No page satisfies it, '
      + 'and `forge verify`\'s `contract-defects` gate blocks on it by name.',
    why:
      'All 416 shipped packs declare columns on every list, so this only reaches a run '
      + 'through `derive` or a hand-written `extend`. A measured run met it, diagnosed the '
      + 'empty list correctly, and then hand-edited `industry/final-app-definition.json`. '
      + 'That desynchronised the compiled contract: `domainSignature` is '
      + '`entity|query|type|columns|cardFields|stateField|actions`, baked into '
      + '`client/src/contract.ts` at scaffold time, so the next pass reported `domain '
      + 'signature does not match the contract` on five views instead. Five more browser '
      + 'passes, four minutes each.',
    fix:
      '`forge extend <root> --stdin` with the columns. It rewrites the contract, recompiles '
      + '`@/contract` and the signature together, and grants nothing it should not. Never '
      + 'edit `industry/final-app-definition.json` by hand -- the JSON is one of two things '
      + 'that have to move, and it is the one nothing reads at runtime.',
    where: 'new-sKills/scripts/contract-defects.mjs, derive-domain.mjs — synthesizedColumns',
  },
  {
    id: 'fixture-relationships',
    triggers: [
      'coverage link', 'needs at least one coverage link', 'is not a', 'sourceRecordId',
      'targetRecordId', 'must declare no coverage', 'relationships', 'FIXTURES_INVALID',
      // The upstream validator's own wording for both ends of the same rule. Only forge's
      // phrasing was listed, so a run that pasted what it was actually handed --
      // `empty-state source Order cannot declare relationship coverage` -- got the
      // thirteen-topic list from the topic that answers it.
      'cannot declare relationship coverage', 'cannot be relationship coverage',
    ],
    title: 'The coverage links a relationship needs, and what an identity is',
    rule: 'Every relationship whose source entity ships records needs at least one entry in '
      + '`fixtures.relationships[].coverage`, written as '
      + '`{"sourceRecordId": "<the source record\'s identity value>", "targetRecordId": '
      + '"<the target record\'s identity value>"}`. Both values are *identity field* values, '
      + 'not ids and not labels: the fields `forge fixtures` names as `sourceRecordIdField` '
      + 'and `targetRecordIdField` on that relationship. A source entity set to '
      + '`empty-state` is exempt and must declare none.',
    why: 'The link is what makes a seeded child point at a seeded parent. Without it the '
      + 'product opens with a reservation whose store is a string nobody can resolve, which '
      + 'renders as a blank cell on every View that shows the relation.',
    fix: '`forge fixtures <root>` prints the relationship rows with the two identity field '
      + 'names already filled in — copy that shape. `sourceRecordId "X" is not a <Entity> '
      + 'record` means X is not among the identity values of the records **in the plan**: '
      + 'read them back with `forge fixtures <root> --entity <Entity>` rather than from the '
      + 'response you wrote, because a previous `--apply` may have seeded different ones. '
      + 'The plan is what the validator reads.',
    where: 'new-sKills/scripts/fixtures.mjs — validateFixturePlan',
  },
  {
    id: 'domain-signature',
    triggers: [
      'domain signature does not match', 'domainSignature', 'data-domain-signature',
      'did not produce a distinct domain result', 'has no domain result signature',
    ],
    title: 'The domain signature, and what desynchronises it',
    rule:
      'It is `entity|query|type|columns|cardFields|stateField|actions`, computed from the '
      + 'contract at scaffold time and written into `client/src/contract.ts`; `ViewRoot` '
      + 'attaches it as `data-domain-signature`. You never author it. Two Views that sign '
      + 'the same string are one View to the pass, reported as `did not produce a distinct '
      + 'domain result`.',
    why:
      '`does not match the contract` means the compiled signature and the contract JSON have '
      + 'drifted, which in every recorded case means the JSON was edited by hand after '
      + 'scaffold. The page is not involved and cannot fix it.',
    fix:
      'Put the change through `forge extend`, which recompiles both. If the contract was '
      + 'already hand-edited, `forge extend` over the intended shape restores the pair. To '
      + 'separate two Views that collide, give them distinct `columns`, a `stateField`, or '
      + 'their own `query` -- in the contract, not the page.',
    where: 'new-sKills/scripts/derive-domain.mjs — signatureCollisions, open-shell.mjs — writeClientContract',
  },
  {
    id: 'qa-markers',
    triggers: [
      'data-manus-qa-selector-option', 'selector-0-0', 'data-business-action', 'data-view-id',
      'data-view-target', 'data-role-switcher', 'markers', 'business-command-missing-contract-marker',
      'unverifiedBusinessActionLabels', 'inertActionFailures',
    ],
    title: 'The markers QA locates a page by',
    rule:
      '`data-view-id` on the View root, `data-view-target` on a control that navigates to '
      + 'another View, `data-business-action` plus `data-business-action-label` on a control '
      + 'that runs a declared command, and `data-role-switcher` with `data-active-role` on the '
      + 'role control. `data-manus-qa-selector-option="selector-<group>-<index>"` is written by '
      + 'the shipped selector primitives, not by you — a `selector-0-0` timeout means the '
      + 'control rendered as something the pass cannot click, most often a `<button role='
      + '"checkbox">` where the form declared a text field.',
    why:
      'They are the pass\'s entire API. A control carrying none of them is not checked by '
      + 'anything, which is how a full operations shell shipped with inert chrome and passed '
      + 'every gate.',
    fix:
      'Use the helpers in `@/business` — their signatures are in `forge/brief.md` under *What '
      + 'the scaffold leaves you*, which is the answer instead of opening `markers.tsx`. A '
      + 'command whose label the pass saw but could not tie to a contract action is '
      + '`business-command-missing-contract-marker`: the button needs the action marker, not a '
      + 'different label.',
    where: 'references/authoring-contract.md, forge/brief.md',
  },
  {
    id: 'role-capability-mismatch',
    triggers: [
      'role-create-action-mismatch', 'role-update-action-mismatch', 'role-navigation-mismatch',
      'identityFailures',
      'BROWSER_QA_IDENTITY_FAILURES', 'expected=true:actual=false', 'data-business-capability',
      'persona sees the same page', 'create button not found', '角色', '看不到新建',
    ],
    title: 'A role the contract grants create or update to, on a page where QA found no such control',
    rule:
      'Browser QA renders the app once per role. For each one it takes the FIRST VISIBLE '
      + '`[data-view-id]` element in document order, calls that the active View, and looks '
      + '*inside that element* for a visible `<button>` or `[role="button"]` that either '
      + 'carries `data-business-capability="create"` (or `"update"`) or whose text or '
      + '`aria-label` matches one of nine words — 新建, 新增, 添加, 创建, create, add, new, '
      + 'book, reserve — and the edit set for update. It compares what it found against the '
      + 'roles the contract grants that capability to for the View\'s entity. '
      + '`role-create-action-mismatch:<role>:view=<id>:expected=true:actual=false` means the '
      + 'contract grants it and the DOM did not show it.',
    why:
      'Every other way a persona could differ is invisible to a static gate: the roles compile, '
      + 'the page renders, the handler exists, and the control the role is entitled to is simply '
      + 'not on the screen. This is the only check that opens the page as that person and looks.',
    fix:
      'Four causes, in the order they actually occur. **The control is outside the View root** — '
      + 'a create button in a page header or toolbar that is a sibling of `[data-view-id]` rather '
      + 'than a descendant is not searched at all; move it inside. **The label is domain '
      + 'language** — 登记, 发起, 录入, 办理, 报名 are all correct copy and none of them are in '
      + 'the word list, so put `data-business-capability="create"` on the control and stop '
      + 'depending on wording; that attribute is the signal that survives translation and is what '
      + 'to reach for first on a non-English product. **It is not a button** — an `<a>`, or a '
      + 'clickable `<div>` without `role="button"`, is invisible here. **It is not visible on '
      + 'arrival** — behind a tab, a collapsed panel or a closed dialog counts as absent. '
      + 'When one View fails for EVERY role on BOTH capabilities, it is placement or markup, '
      + 'never permissions — do not go and edit the roles.',
    warning:
      'This failure set is reported whole on every round, so an unchanged list across two rounds '
      + 'means the page did not change, not that the check is flaky. A measured run carried the '
      + 'same eight of them through seven browser passes over 48 minutes, spending the time '
      + 'reading `browser-qa-collector.mjs` to decode the string instead of adding one attribute '
      + 'to one button. Re-running `verify` is not a fix; if two rounds report the identical set, '
      + 'open the failing View file and check the four causes above in order.',
    where: 'assets/manus-web-dev/scripts/browser-qa-collector.mjs — the per-role projection '
      + 'around `role-create-action-mismatch`; new-sKills/scripts/repair.mjs carries the same '
      + 'token into a repair round.',
  },
  {
    id: 'read-access-leak',
    triggers: [
      'read-access-leak', 'read-access-check-failed', 'readAccessFindings', 'records-visible',
      'canRead', 'usePermissions', 'ReadGate', '无权查看', '权限隔离', '访客也能访问',
    ],
    title: 'A role the contract denies `read` to, navigated straight to a View by URL, and saw real records',
    rule:
      'A role\'s own navigation only ever lists the Views it is meant to reach — correctly '
      + 'hiding a link says nothing about what typing the URL directly still returns. This '
      + 'check does exactly that: for every View whose entity has a role with `read: false` in '
      + 'the contract, it activates that role and `page.goto`s the View\'s own URL directly, '
      + 'skipping the menu entirely. `read-access-leak:<role>:<viewId>:<entity>:records-'
      + 'visible=<N>` means real `[data-record-id]` elements rendered on a surface that role '
      + 'has no declared right to read. `read-access-check-failed:<role>:<error>` is the other '
      + 'shape — the check itself broke (a navigation timeout, a missing view root) before it '
      + 'could answer either way; a real failure in verification, not a leak finding.',
    why:
      '`usePermissions(entity).canRead` (`@/business`) has existed since before this check did, '
      + 'computed and served by the actor query on every load — but nothing forced a View to '
      + 'read it. A delivered four-view back office (a booking queue, an audit log, a content '
      + 'table, a capacity calendar) checked `canRead` in none of them, `canCreate`/`canUpdate` '
      + 'in three — so the create/edit buttons were correctly hidden from an unauthorized role '
      + 'while the underlying records rendered anyway. This is **report-only**: it is a newer '
      + 'question than the role/navigation checks around it, and this pipeline does not know '
      + 'whether the platform\'s own domain API refuses the read server-side — a real gap either '
      + 'way, but not yet promoted to a blocking gate the way `primaryViewFillShortfall` was '
      + 'after its own report-only period.',
    fix:
      'Wrap the View\'s whole return in `<ReadGate entity="EntityName">...</ReadGate>` '
      + '(`@/business`), near `<ViewRoot>`. It reads `usePermissions(entity).canRead` and renders '
      + 'a denial in place of `children` when the current role should not see the entity, `null` '
      + 'while the actor query is still resolving so a fast browser pass never reads a transient '
      + 'denial as the real answer. Do not gate individual buttons instead — `permissions.'
      + 'canCreate`/`canUpdate` already answer "should the mutation controls render", a separate '
      + 'question from "should this role see the data at all".',
    where: 'assets/manus-web-dev/scripts/browser-qa-collector.mjs — readAccessLeakFinding, '
      + 'inspectContractReadAccess, expectations.readRestrictedViews; new-sKills/templates/'
      + 'web-db-user/client/src/business/actor.tsx — ReadGate.',
  },
  {
    id: 'visual-floor',
    triggers: [
      'visual-floor-text-too-small', 'visual-floor-control-contrast-low', 'visualFloorFindings',
      'font too small', 'contrast too low', 'text below 12px', 'contrast ratio',
    ],
    title: 'An absolute floor under type size and control contrast — the one thing `house-style` never checks',
    rule:
      'Every page in a product is measured against `getComputedStyle()` for two things a '
      + 'sibling skill (static-product-ui) checks and this pipeline did not: visible text '
      + 'rendering below 12px, and a visible, enabled control whose foreground/background '
      + 'WCAG contrast ratio is under 3.0. `visual-floor-text-too-small:<selector>:<size>px` '
      + 'and `visual-floor-control-contrast-low:<selector>:<ratio>` are the two shapes, each '
      + 'capped at 40 per route so one uniformly-undersized page cannot flood a report.',
    why:
      '`house-style` (`forge explain "gate: house style"`) compares a product against '
      + 'itself — a minority of pages disagreeing with the majority on title face, body '
      + 'face, record-frame treatment or command shape. Nothing compares it against an '
      + 'absolute floor, so a product that is uniformly 10px body text or uniformly '
      + 'low-contrast buttons passes exactly as cleanly as one that is not; internal '
      + 'agreement is exactly what a consistently-wrong product has. Compared directly '
      + 'against static-product-ui, which has both floors as real machine checks.',
    warning:
      'Report-only, the same way `read-access-leak` was introduced: findings sit in '
      + '`visualFloorFindings`, present even when empty, and are deliberately absent from '
      + '`BLOCKER_FIELDS` (`browser-qa-evidence.mjs`) — a run reading this finds real '
      + 'undersized or low-contrast elements, not a reason `forge verify` failed. Promoting '
      + 'either floor to blocking risks surfacing pre-existing findings across the '
      + 'catalogue\'s 416 packs all at once and waits on real hit-rate data first.',
    fix:
      'For `visual-floor-text-too-small`: the element is rendering at its inherited or '
      + 'default size rather than an explicit one — give it a `text-sm` (14px) floor or '
      + 'larger unless it is genuinely secondary metadata, where 12–13px is the reserved '
      + 'range. For `visual-floor-control-contrast-low`: raise the foreground/background '
      + 'pair\'s contrast — usually a muted-foreground token paired with a light surface, or '
      + 'vice versa in dark mode — until `(L1+0.05)/(L2+0.05) >= 3.0` on the two relative '
      + 'luminances. Neither is a `visualSystem` token bug by default; check the specific '
      + 'className before assuming the compiled palette itself is wrong.',
    where: 'assets/manus-web-dev/scripts/visual-floor-signal.mjs — inspectVisualFloor; '
      + 'assets/manus-web-dev/scripts/browser-qa-collector.mjs — visualFloorAudit, '
      + 'visualFloorFindings.',
  },
  {
    id: 'duplicate-role-projection',
    triggers: [
      'role-product-projection-did-not-change', 'same-projection', 'duplicateRoleProjections',
      'render the same product', 'two personas see exactly the same product',
      'personas produced byte-identical answers',
    ],
    title: 'Two roles render the same product, and whether that is the contract or the page',
    rule:
      'QA renders the product once per persona and compares the pages each can reach, the '
      + 'records each sees and whether create/update are on screen. Two personas coming out '
      + 'byte-identical is only a defect if the contract grants them differently -- '
      + '`duplicateRoleProjections` (`new-sKills/scripts/contract-defects.mjs`) asks that '
      + 'question first, statically, from the same three capabilities: reachable navigation '
      + 'and read/create/update per entity. A pair it finds identical there is filed under '
      + '`notYours` in `forge verify`\'s own output and excluded from `forge repair`\'s plan by '
      + 'name -- no arrangement of pixels makes two identical grants look different, and a plan '
      + 'that keeps handing the same unreachable fix to `App.tsx` every round is why two of five '
      + 'rounds in a measured run made zero net progress.',
    why:
      'A repair loop that cannot tell "you wrote this wrong" from "this cannot be written '
      + 'right" does not converge. `Kurucu` (老板) and `Developer` (管理员) sharing full access '
      + 'is not a rendering bug when the request itself said they should -- it is the product '
      + 'working as specified, and the fix (if the request really did mean two different '
      + 'products) is a contract change: give one of them a narrower grant somewhere real, not '
      + 'a page edit that has nothing to bind to.',
    fix:
      'Check `forge verify`\'s own `notYours`/`contract-defects` output for the exact role pair '
      + 'before touching a page. Listed there: this is expected, stop -- the request wanted '
      + 'these roles to be the same product, or the contract needs a real grant difference '
      + '(`entityPermissions`, a scoped `read`/`update` expression, a narrower navigation list) '
      + 'for one of them, never a page-level change with no contract behind it. Not listed '
      + 'there despite looking identical: the contract *does* declare them differently and the '
      + 'page is failing to honour it -- that is a real bug, and the fix is wherever that grant '
      + 'is supposed to change what renders.',
    warning:
      'The role list in the message is not guaranteed to already be sorted the same way as the '
      + 'one `notYours` uses to name the same pair -- a role tested before another whose name '
      + 'sorts earlier produced `...:kurucu,developer` from the browser pass against '
      + '`...:developer,kurucu` in the exclusion set, an exact-string check that never matched, '
      + 'so a pair `verify` had already filed under `notYours` kept reaching `repair` as a '
      + 'fresh, unfiled `identityFailures` entry every round regardless. Fixed at the source '
      + '(both sides sort before joining now); an install that predates the fix can still hit '
      + 'this, and the check above (does `notYours` name this pair at all, under either order) '
      + 'holds either way.',
    where: 'new-sKills/scripts/contract-defects.mjs — duplicateRoleProjections, '
      + 'unrepairableMessages; assets/manus-web-dev/scripts/browser-qa-collector.mjs — '
      + 'duplicateRoleProjectionFailures; new-sKills/scripts/repair.mjs — the `same-projection` '
      + 'CHECKS entry and its `unrepairable` filter.',
  },
  {
    id: 'mutation-form-placement',
    triggers: [
      'dialog', 'modal', 'sheet', 'drawer', 'popover', 'form placement', 'where to put the form',
      'stacked forms', 'form at the bottom', 'inline form',
      'create-form-not-in-an-overlay', 'create form not in an overlay', 'overlay', '弹出', '弹窗',
      'update-form-not-in-an-overlay', 'update form not in an overlay', '编辑表单', '编辑弹窗',
      'create-form-pinned-over-its-own-list',
    ],
    title: 'Where a create or update form may live — a list View opens both in an overlay',
    rule:
      'Both mutation checks are click-then-look. QA finds the entry control, clicks it, and '
      + 'waits up to two seconds for a visible `[data-view="EntityForm"][data-mode="create"]` '
      + 'or `[data-mode="update"]` holding a visible input and a visible submit. On a View that '
      + 'lists records both forms have to open *over* the page -- a `Dialog`, `Sheet` or '
      + '`Drawer`, each of which gives its content `role="dialog"`, which is what the check '
      + 'reads. The update half was unchecked on both sides until an edit form shipped below '
      + 'the table it was editing; it is now read statically and by this probe, as '
      + '`update-form-not-in-an-overlay`. An editor in the row is still the other correct '
      + 'answer and does not trip it. Update entries are located as `[data-action="select"]`, '
      + '`[data-business-action="update"] button`, or a `[data-update-entry-picker="true"] '
      + 'select`; `recordEntryProps(recordId)` on the row wrapper attaches the first.',
    why:
      'Left to taste, the cheapest thing to write is `{showForm && <EntityForm mode="create"/>}` '
      + 'under the table, so that is what kept shipping: eight blank fields wedged between the '
      + 'header and the records the reader came for. It was reported over and over in these '
      + 'words -- 新建要弹出组件，非得给我塞到当前页面里 -- and every gate passed each time. A '
      + 'delivered contract-management page went further and stacked its edit form and its '
      + 'create form in one column below the table, so editing one record meant scrolling past '
      + 'both.',
    fix:
      'Wrap the create form in `Dialog`/`DialogContent`, `Sheet`/`SheetContent` or '
      + '`Drawer`/`DrawerContent` from `components/ui`. Keep the two markers '
      + '(`data-view="EntityForm"`, `data-mode`) on the form inside it, keep the submit and the '
      + 'first input visible once it opens, and keep the entry control opening it: an entry that '
      + 'opens nothing is `missing create form`. A page whose only job is creating one record '
      + 'has no list to cover and keeps its form on the route. An update form may be an overlay '
      + 'or an editor in the row; what it may not be is a second form stacked under the table.',
    where: 'new-sKills/scripts/page-projection.mjs (static), assets/manus-web-dev/scripts/browser-qa-collector.mjs — inlineCreateFormFailure and inlineUpdateFormFailure; references/authoring-contract.md',
  },
  {
    id: 'repair-plan-error',
    triggers: ['REPAIR_PLAN_ERROR', 'repair failed', 'repairPlan', 'not iterable'],
    title: '`repair` failed to build a plan — the diagnostic, not the run',
    rule:
      '`repair` reads `.manus/browser-observation.json` and groups it by file. When the grouping '
      + 'itself fails, the observation is still there and still complete: every finding the '
      + 'browser pass produced is in that file, under `desktop` and `mobile`, one array per '
      + 'category. Fix from it this round, then `forge verify` as usual.',
    why:
      'A measured run met an unguarded `TypeError` here -- a contract whose View carried a '
      + 'non-array `columns` -- read the stack as "the Skill is broken", and abandoned the '
      + 'verify/repair loop entirely. It spent its remaining 36 minutes hand-driving a dev '
      + 'server and a browser, and closed none of the three findings it started with. One '
      + 'command failing costs a round; concluding the flow is broken costs the run.',
    fix:
      'Read the observation file. `forge doctor <root>` says whether the run is otherwise '
      + 'intact -- it almost always is, since every other stage reads the contract the same '
      + 'way and none of them threw. Switching to a hand-built app is never the recovery.',
    where: 'new-sKills/forge.mjs — the repair branch; new-sKills/scripts/repair.mjs — repairPlan',
  },
  {
    id: 'static-verify',
    triggers: ['--static', 'static-ok', 'browser pass is', 'verify is slow', 'too many verify'],
    title: '`verify --static` is the edit/typecheck loop; the browser pass is not',
    rule:
      '`forge verify <root> --static` runs the static gates and stops -- typecheck, build, '
      + 'markers, library, coverage, routes, inert, absence, photographs, contract, '
      + 'projection, fields, actions, '
      + 'inventory -- and '
      + 'reports `static-ok`. That is ~9s. The full `verify` adds one browser QA pass, which '
      + 'is ~50-60s and is the expensive stage of the whole flow.',
    why:
      '`static-ok` is not a pass and a run may not report browser QA as done from it. The flag '
      + 'exists so that the rule above it -- fix every file in one pass, verify once -- is '
      + 'keepable: a measured run without it paid the full browser pass eleven times, six of '
      + 'them to watch a type error or a missing marker that no browser is needed to see.',
    fix:
      'Loop on `--static` while the static gates are red. Run the full `verify` when they are '
      + 'green and you have finished the round\'s edits, then `forge repair` on what it found.',
    where: 'new-sKills/scripts/stages.mjs — verify',
  },
  {
    id: 'preview',
    triggers: [
      'preview', 'port', 'pnpm dev', 'dev server', 'shiftedFromRequestedPort',
      'PREVIEW_SERVER_EXITED', 'PORT_IN_USE',
    ],
    title: '`forge verify` owns the preview server',
    rule:
      '`verify` starts the app itself, reads back the URL the server actually bound, and reports '
      + 'it as `preview.url`. The port moves when the requested one is taken, and '
      + '`shiftedFromRequestedPort` says which one it wanted. Do not start a second one. A '
      + 'server started by hand does not move: a `PORT` you name is the port a browser was '
      + 'pointed at, so a collision exits with `PORT_IN_USE` instead of serving one port over.',
    why:
      'A recorded run started `PORT=4310 pnpm dev` beside a `verify` whose preview was already '
      + 'on 4312, then spent seven minutes and fifteen tool calls on `lsof`, `ps` and browser '
      + 'reloads against a port nothing was listening on.',
    fix:
      'Read `preview.url` out of the `verify` result and open that. The app pins a pnpm version '
      + 'corepack will not switch to, so a hand-started dev server is also the wrong pnpm. On '
      + '`PORT_IN_USE`, what holds the port is almost always a preview an interrupted run left '
      + 'behind — `lsof -ti:<port> | xargs kill`, then start it again.',
    where: 'new-sKills/scripts/stages.mjs — verify, startPreview',
  },
  {
    id: 'state-markers',
    triggers: [
      'state-value-unreadable', 'no-record-in-a-declared-from-state', 'state-transition',
      'missing-control', 'data-state-field',
    ],
    title: 'The transition audit reads the state before it looks for the control',
    rule:
      'The audit needs to know which state each record is in before it can tell which transition '
      + 'is legal from it. It reads `[data-field-name="<state>"] [data-field-value]`, '
      + '`[data-state-field="<state>"]`, or `[data-column-id="<state value>"]` on the column a card '
      + 'sits in — and the value has to be the contract\'s state id, not its label.',
    why:
      'A recorded run spent 57 minutes on `state-transition:order-kanban:missing-control` with the '
      + 'control already on screen: the cards carried none of those three markers, so every record '
      + 'read back as null and nothing matched a transition with a concrete `from`. It ended by '
      + 'adding a raw state `<select>` beside the 确认出餐 button that already ran the transition — '
      + 'which passed, because the select is also one of the markers. The product shipped with two '
      + 'controls for one command.',
    fix:
      'Project the state onto the record and leave the control alone. `state-value-unreadable` is '
      + 'the marker; `no-record-in-a-declared-from-state` is the data, and `forge fixtures <root>` '
      + 'writes one record per declared state; `missing-control` is the only one of the three that '
      + 'asks for a control.',
    where: 'assets/manus-web-dev/scripts/browser-qa-collector.mjs — inspectStateTransitionControls',
  },
  {
    id: 'undefined-class',
    triggers: [
      'class with no rule behind it', 'a control the theme cannot reach', 'styles', 'meter', 'progress',
    ],
    title: 'A class no stylesheet defines renders as nothing',
    rule:
      'The `styles` gate reads the built stylesheet — `dist/public/assets/*.css`, which carries '
      + 'both this product\'s CSS and every utility Tailwind generated for it — and fails a class '
      + 'the JSX asks for that is in neither. It also refuses `<meter>` and `<progress>`, which '
      + 'paint themselves in the browser\'s colours and cannot be themed.',
    why:
      'A delivered 门店管理 page rendered as label-above-value text on white while every other page '
      + 'in the product was laid out: its one container was `<div className="ops-store-grid">` and '
      + 'no stylesheet had that rule. The run found it itself with `rg`, 19 minutes in, and moved '
      + 'on — nothing in the flow treated it as a defect. A 顾客满意度 page drew every rating with '
      + 'a `<meter>`, green on grey, inside a wine-and-gold product.',
    fix:
      'Write the rule, or use classes that exist. For a bar: a div whose width comes from the '
      + 'record and whose colour comes from the theme tokens. Files that came with the template '
      + 'are exempt — the gate only reads what this run wrote.',
    where: 'new-sKills/scripts/style-integrity.mjs',
  },
  {
    id: 'shared-renderer',
    triggers: [
      'one page wearing many names', 'pages with no markup of their own', 'authorship',
      'an axis typed into the page', 'records typed into the page',
    ],
    title: 'Every View is a page, and a header over a shared surface is not one',
    rule:
      'Two shapes fail `authorship`: five or more Views whose whole body is `return <Something />`, '
      + 'and five or more Views that render no element of their own — no div, no section, no list — '
      + 'only components. A shared primitive is fine; a shared page is not. An axis typed into the '
      + 'file (`const days = [\'22\', \'23\', …]`) fails for the same reason a typed-in record does.',
    why:
      'A run refused for twenty-one identical delegates re-authored fifteen of them, left six, and '
      + 'passed — the old rule only fired when the shared renderer was more than half the product. '
      + 'The fifteen it "re-authored" were a header plus one of four shared surfaces, so the '
      + 'calendar, the survey and the store page were still one renderer: seven hard-coded columns, '
      + 'a `<meter>`, and a container class nobody styled.',
    fix:
      'Compose each page: its own regions, its own copy, its own empty state, its own axis derived '
      + 'from the records. Share primitives and styles, not the page.',
    where: 'new-sKills/scripts/page-authorship.mjs',
  },
  {
    id: 'authoring-a-page',
    triggers: ['author', 'page', 'write', 'stub', 'placeholder', 'data-forge-placeholder'],
    title: 'The page files already exist before you write them',
    rule:
      '`scaffold` writes one `client/src/pages/views/<view-id>.tsx` per View, each a short stub '
      + 'carrying the View\'s id, its entities, its actions and the pack\'s reading of the '
      + 'surface as comments. Authoring replaces the body.',
    why:
      'A harness that requires a file be read before it is overwritten rejects the first write '
      + 'to each of them. A recorded run learned this three files in, having regenerated '
      + '`App.tsx`, a 14k-character list page and another in full — the whole file re-emitted '
      + 'for a guard that a 30-line read would have satisfied.',
    fix: 'Read the stub first — it is 20-30 lines — then write. The comment block in it is the '
      + 'pack\'s reading of the surface, and it is worth the read on its own.',
    where: 'new-sKills/scripts/open-shell.mjs — the views directory',
  },
  {
    id: 'requirement-gap',
    triggers: [
      'REQUIREMENT_INTERACTION_GAP', 'REQUIREMENT_VIEW_GAP', 'REQUIREMENT_DOMAIN_GAP',
      'REQUIREMENT_AUTH_GAP', 'REQUIREMENT_CONTRACT_GAP', 'REQUIREMENT_SURFACE_GAP',
      'REQUIREMENT_WORKFLOW_GAP', 'REQUIREMENT_NAVIGATION_GAP', 'REQUIREMENT_DOMAIN_COLLAPSE',
      'REQUIREMENT_SOURCE_GAP', 'REQUIREMENT_SOURCE_NOT_ACCEPTED', 'requirement-gap',
      'PRD leaf', 'contract mapping', 'stage: preflight', 'prompt-',
    ],
    title: 'Preflight blocked: a clause of the request that the contract does not answer',
    rule:
      'Before it compiles anything, `scaffold` runs preflight, which splits the prompt into '
      + 'leaf requirements and asks the contract to answer each one. A leaf with no mapping '
      + 'blocks, named by what is missing: `VIEW_GAP` names a surface no View renders, '
      + '`INTERACTION_GAP` a command no action or workflow performs, `DOMAIN_GAP` a leaf that '
      + 'reaches a View and nothing else, `AUTH_GAP` a sign-in or permission the roles do not '
      + 'declare, `CONTRACT_GAP` a key nothing declares, `SURFACE_GAP` a prompt with no page '
      + 'at all. The leaf id — `prompt-8f7b1e540b9a` — is a hash of the requirement\'s own '
      + 'text.',
    why:
      'It is the pack being narrower than the request, one clause deep, and it is worth '
      + 'knowing before a page exists rather than after thirty. `forge scaffold` already '
      + 'answers this in its own output: the blocked result carries `recovery.requirements` '
      + 'with the id, the code, the requirement quoted, its `contractKeys`, and one line '
      + 'saying which of the two things is missing — read that before anything else, because '
      + 'it names the actual clause and this entry cannot.',
    fix:
      'Add what the leaf needs to the contract, over the entity in its `contractKeys`: a View '
      + 'and its navigation entry for a `VIEW_GAP`, an `actions` or `workflows` entry for an '
      + '`INTERACTION_GAP`, the entity or field for a `DOMAIN_GAP`, a role or an entity '
      + 'permission for an `AUTH_GAP`. Before scaffold that is the pack\'s own '
      + '`app-definition.json` — or `forge derive` if the pack is authored — and after it, '
      + '`forge extend <root> --stdin`. `forge payload derive` and `forge payload extend` '
      + 'print the shapes, including `actions` and `workflows`, which is what an '
      + '`INTERACTION_GAP` almost always wants. What is never the fix: rewording '
      + '`forge/user-prompt.md`, or hand-patching `selection.json`. The leaf id is a hash of '
      + 'the requirement text, so every reword moves the gap to a new id instead of closing '
      + 'it — one recorded run did that six times, six ids, and shipped a prompt that no '
      + 'longer said what was asked for — and the next `brief` regenerates `selection.json` '
      + 'over any edit.',
    where: 'new-sKills/scripts/stages.mjs — REQUIREMENT_GAP_FIX, requirementGapRecovery; '
      + 'assets/manus-web-dev/scripts/requirement-coverage.mjs',
  },
  {
    id: 'attachment-not-imported',
    triggers: [
      'ATTACHMENT_NOT_IMPORTED', 'ATTACHMENT_NOT_PROFILED', 'SAMPLES_SHIPPED_AS_DATA',
      'never imported', 'forge data', '--apply', 'attachment', 'data gate', 'rows seeded',
      'offline-data', 'data-mapping', 'sample rows', 'only 3 records', '3 条记录',
      'rows missing', 'seed is short',
      // The blockers `--apply` itself returns. Pasting one used to reach `preview`, which
      // is a different command answering a different question.
      'TABULAR_IMPORT_INVALID', 'TABULAR_MAPPING_INVALID', 'neither mapped nor skipped',
      'repeat a value of', 'the mapping imports rows the fixture plan would reject',
      'not in `fieldMap`', 'lacks',
    ],
    title: 'The three sample rows are for reading; `forge data --apply` is what ships the data',
    rule:
      '`forge data <root> <file>` copies the source under `industry/offline-data/input/` and '
      + 'profiles it, printing at most three redacted sample rows per file. `forge data <root> '
      + '--apply` reads the mapping you write from that profile and imports every row, gating '
      + 'itself on the count so summary rows, source rows and materialized rows are one number. '
      + '`forge fixtures` authors records for what no attachment covers, and refuses while a '
      + 'profiled attachment has not been imported.',
    why:
      'The samples exist so the mapping can be written -- which column is the identity, what its '
      + 'values look like -- and three is enough for that. A run read them, authored three '
      + 'plausible records in `fixtures`, and delivered an employee directory reading `共 3 条'
      + '记录` over an 83-row source. Every gate passed, because each was asking a different '
      + 'question: the plan was filled, the records looked real, three rows rendered. Nothing '
      + 'compared the source to the seed until this refusal did.',
    fix:
      'Write `industry/data-mapping.json` from the profile — one `sources` entry per file to '
      + 'import, one `skip` entry per file this product does not model, so a file left out is a '
      + 'decision rather than an accident — then `forge data <root> --apply`. Rerun `forge '
      + 'fixtures` afterwards for the entities the attachment does not cover. '
      + 'When `--apply` blocks, fix everything it printed before rerunning: the importer stops '
      + 'at the first offending row, and the `problems` list beside that message is every file '
      + 'whose columns the mapping misses and every row that has no identity, scanned across '
      + 'the whole attachment. A measured run took eleven rounds and about fifty-eight turns '
      + 'over a 24-file attachment by fixing one line per round — and three of those rounds '
      + 'were one duplicate identity value at a time, which is why every repeated value is now '
      + 'named at once.',
    where: 'new-sKills/scripts/fixtures.mjs — unimportedAttachment; '
      + 'new-sKills/scripts/data-parity.mjs — dataParity, unprofiledDataFiles; '
      + 'new-sKills/scripts/ingest.mjs — ingestRequest, applyIngest.',
  },
  {
    id: 'empty-state',
    triggers: [
      'missing empty state', 'data-empty-state', 'empty state', '暂无数据', 'no rows',
    ],
    title: 'Every list owes an empty state, and it is a screen rather than two grey words',
    rule:
      'An `EntityList` View renders a `data-empty-state` region, and `forge verify` fails a '
      + 'list that has none. The marker is what the browser pass reads it by; what goes '
      + 'inside it is yours — a mark, a sentence in the product\'s own voice, and the single '
      + 'action that would fill it.',
    why:
      'It is the screen a new product shows most and designs least. A filter that matches '
      + 'nothing, a tenant with no rows yet, a first run before any record exists — all of '
      + 'them land there, and a table head over white space is what they get. `暂无数据` '
      + 'centred in grey is the answer that keeps shipping, which is why the marker is held '
      + 'by a gate and the content by the design pass.',
    fix:
      'Mark the region — `<div data-empty-state="<view-id>">` — and draw what is in it: the '
      + 'one control that would create the first record, or clear the filter that matched '
      + 'nothing. `references/design-pass.md` is the long form; it is the one part of that '
      + 'file a gate enforces.',
    where: 'new-sKills/scripts/page-projection.mjs — missing empty state; '
      + 'new-sKills/references/design-pass.md',
  },
  {
    id: 'pack-coverage',
    // The one message in the flow with a banner of its own and no entry here. A measured
    // run pasted it verbatim -- which is exactly what this command asks for -- and got
    // the catalogue of thirty topics back, so the decision the banner exists to force was
    // made from the banner alone.
    triggers: [
      'industry pack under-covers', 'under-covers this request', 'undercovers',
      'no industry pack matched', 'content_only_pack', 'contentonly',
      'namedentities', 'noun floor', 'business nouns', 'wrong pack',
    ],
    title: 'The coverage block: whether the pack that matched is the pack this request needs',
    rule:
      'Exactly one coverage block ships with a brief, and it is a measurement of the '
      + "prompt's own business nouns against the pack: how many of them the pack accounts "
      + 'for (`covered` of `total`, as `ratio`), and how many of the pack\'s entities the '
      + 'prompt names at all (`namedEntities`). The alarm is **relative**: it compares that '
      + "ratio against what an *arbitrary* pack covers of the same request (all 417 packs' "
      + 'median), and fires under 1.5x — "this pack is no better informed about this request '
      + 'than one picked at random". It reads `WARNING: INDUSTRY PACK '
      + 'UNDER-COVERS THIS REQUEST` with the numbers under `underCovers`; over it, the '
      + 'leftovers ship as `coverage.candidates`, which are candidates and never decisions. '
      + '`confidence` is a different number and does not measure this — a wrong pack matches '
      + 'confidently and covers nothing.',
    why:
      'A request that declared four entities in so many words — 法拍房源, 尽调报告, 客户线索, '
      + '服务订单, each with its fields and its state machine — resolved to a toC marketplace '
      + 'pack because 服务订单 scored against 服务请求. That single fuzzy hit took '
      + '`namedEntities` off zero, the brief printed the healthy branch over a pack covering '
      + '6 of the request\'s 55 business nouns, and the run was told to scaffold and extend a '
      + 'domain that was never going to fit. Measured on four *short* prompts, a right pack '
      + 'covers 58-67% of what its request talks about; that one covered 11%. Those figures '
      + 'are for short prompts only, and reading them as a target is what made this block '
      + 'look broken on every run: across 98 written specifications the best of all 417 '
      + 'packs reaches 58% for none of them, and the pack that actually matches covers 21% '
      + 'at the median. A written request has more words no entity model can cover -- '
      + 'document scaffolding, the product\'s own name, format templates, audience nouns -- '
      + 'and every one of them lands in the denominator. That is why the alarm compares '
      + 'against an arbitrary pack rather than against a fixed percentage.',
    fix:
      'Declaring the domain is the ordinary path, not a failure state. Measured across 98 '
      + 'written specifications, the best pack available covers about 30% of what the request '
      + 'talks about and the matched one about 21% — so `forge derive` with the request\'s own '
      + 'entities is what most real requests need, and a corpus rerun of 19 cases that took '
      + 'that route averaged +2.69 on the delivery score. Read this block as "which of these '
      + 'three", not as "something went wrong".\n\n'
      + 'Three outcomes, and the cheap one expires at `scaffold`. **Wrong industry** — `forge '
      + 'derive <root> --stdin` with the entities, fields and state machines taken from the '
      + 'request; it authors the pack and briefs from it in one step, and doing it before '
      + 'scaffold means nothing has been built from the wrong domain. **Right industry, '
      + 'missing pieces** — scaffold, then `forge extend <root> --stdin` for each one. **False '
      + 'alarm** — the prompt names its domain in words no pack uses; proceed. Two neighbours '
      + 'change the answer: `CONTENT_ONLY_PACK` means the pack declares no entities on '
      + 'purpose (nine of the 416 are single authored pages, and several forbid inventing a '
      + 'domain around them) — derive only the one entity a real submission needs; `WARNING: '
      + 'NO INDUSTRY PACK MATCHED` means nothing matched at all, and everything the brief '
      + 'says about entities and lifecycles comes from a generic fallback.',
    where: 'new-sKills/scripts/brief.mjs — underCovers, contentOnly; '
      + 'new-sKills/scripts/reconcile.mjs — coverageReport, COVERAGE_QUESTION; '
      + 'new-sKills/SKILL.md — "Act on `brief`\'s coverage block before `scaffold`"',
  },
  {
    id: 'prompt-scope',
    triggers: [
      'uncoveredbycontract', 'promptscoperestored', 'promptscopeanchored',
      'contract_layer_invalid', 'pruning', 'dropped view', 'droppedshowcases',
    ],
    title: 'What scaffold pruned, what it put back, and which of the two answers you need',
    rule:
      "`scaffold` prunes the pack down to this request, and it protects the prompt's own "
      + 'scope while doing it: one surface per prompt-named entity is anchored before '
      + 'pruning (`promptScopeAnchored`) and a pruned View is handed back after it where '
      + 'anchoring could not (`promptScopeRestored`). What neither saved is reported as '
      + '`uncoveredByContract` — business nouns from the request that the shipped contract '
      + 'does not answer — and the two remedies are not the same one.',
    why:
      'The mapper prunes on under-finds, and unguarded it once cut 16 Views to 2 and kept '
      + 'two that referenced a third it had removed: `CONTRACT_LAYER_INVALID`, no app at all. '
      + 'The other direction is quieter and worse — a product that scaffolds cleanly with the '
      + "half of the request the pack happened to carry, and a brief that never says which "
      + 'half is missing.',
    fix:
      'Read which case it is. The pack has that surface under a label the anchor did not '
      + 'match — `forge restore <root> <Entity...>` gives back a View the pack authored, and '
      + 'it never invents one. The pack has no View for that entity at all — `forge extend '
      + '<root> --stdin`, before `fixtures`, so the new entities are in what fixtures asks '
      + 'you to seed. Neither, because the leftovers are adjectives and fragments — say so '
      + 'and proceed. `CONTRACT_LAYER_INVALID` out of scaffold is the third case: the '
      + 'contract references a View that pruning removed, and the recovery is the restore '
      + 'above rather than hand-editing `industry/final-app-definition.json`.',
    where: 'new-sKills/scripts/stages.mjs — uncoveredByContract, droppedShowcases; '
      + 'new-sKills/scripts/anchor-prompt-scope.mjs; new-sKills/scripts/restore-prompt-scope.mjs',
  },
  {
    id: 'undeclared-surface',
    triggers: [
      'a surface no view declares', 'no view declares', 'undeclared surface', 'andfortheundeclared',
      'fake page', 'invented page', 'capability showcase',
    ],
    title: 'A page the product offers and the contract has never heard of',
    rule:
      'Every View the product routes has to be declared in `industry/final-app-definition.json`. '
      + 'The `routes` gate reconciles both directions: a declared View nothing routes is a link '
      + 'that lands on `NotFound`, and a routed pathname or a `pages/views/<id>.tsx` no View '
      + 'declares is a surface with nothing behind it. `/` is the scaffolded redirect, and a '
      + 'parameterised path or one under a declared View\'s own path is a detail surface owned by '
      + 'that View; those three are exempt and nothing else is.',
    why:
      'A page with no View behind it has no entity, no fields, no actions, no permissions and no '
      + 'seeded records, so every value on it is invented — and it is invented in the product\'s '
      + 'own voice, which is what makes it indistinguishable from the real pages to the person '
      + 'reading it. It also cannot be caught downstream: every other gate walks outward from the '
      + 'contract and the browser pass builds its plan from `app.navigation`, so a page neither '
      + 'knows about is never enumerated and never opened. Delivered: a 餐厅管理 product whose '
      + 'navigation opened on 导入向导, 全局搜索, 批量调整, 预订网格, 班次计划 and 顾客旅程 — an '
      + 'import wizard mapping `dish_name`, `food_cost` and `guest_rating` onto a contract that '
      + 'holds none of them. They were the pack\'s `--enterprise--` capability showcases, all ten '
      + 'over `MenuItem` because it was the entity to hand. 214 of the 416 packs carry them, 2121 '
      + 'Views in total; `open-shell` now drops them at scaffold, and this gate is the class '
      + 'rather than that one source.',
    fix:
      'Two answers and no third. The product needs that surface — `forge extend <root> --stdin` '
      + 'puts it in the contract over the right entity with the right actions, and what comes '
      + 'back is a page with fields, permissions and seeded records behind it, which is a '
      + 'different page than the one standing there. It does not — delete the route from '
      + '`client/src/App.tsx` and delete the file. Do not author around it: a page kept because '
      + 'it renders is the defect, not the fix.',
    where: 'new-sKills/scripts/route-reachability.mjs — undeclaredSurfaces; '
      + 'new-sKills/scripts/open-shell.mjs — projectContract, droppedShowcases',
  },
  {
    id: 'derive',
    triggers: [
      'derive', 'forge derive', 'DERIVE_INVALID', 'EXTEND_INVALID', 'author the domain',
      'authored domain', 'no pack carries', 'local-packs', 'payload', 'PAYLOAD_UNKNOWN',
      'what JSON', '--stdin',
    ],
    title: '`forge derive` authors the domain the catalogue did not carry',
    rule:
      '`forge derive <root> --stdin` takes one JSON payload -- entities and their fields, and '
      + 'optionally roles, views, navigation, actions, queries, workflows and rules -- and writes '
      + 'a pack under `local-packs/<audience>/<slug>/` that `scaffold` then reads like any '
      + 'catalogue pack. It runs before `scaffold` and refuses a root that has already been '
      + 'scaffolded; `forge extend` is the command for adding to a domain that exists. '
      + '`forge payload derive` prints the exact shape, with an example and the shapes of '
      + '`actions`, `workflows` and `queries`.',
    why:
      'A pack is the only thing scaffold builds from. When `brief` matches nothing that carries '
      + 'the product -- which is what `derive` exists for -- the domain has to come from the '
      + 'request itself, in one payload rather than in per-command fragments that each get '
      + 'validated against a domain that is not there yet.',
    fix:
      'Send the whole domain in one payload: every view it references must name a declared '
      + 'entity, every navigation entry a declared view, every `"query"` a declared query. It '
      + 'validates all of them and reports every violation, so a rejected payload is fixed once '
      + 'rather than round by round. See [[derive-audience]] for the one refusal that is not '
      + 'about the payload\'s own references.',
    where: 'new-sKills/scripts/derive-domain.mjs, scripts/payload-help.mjs — `forge payload derive`',
  },
  {
    id: 'derive-audience',
    triggers: [
      'audience', 'toc', 'tob', 'in so many words', 'LOCAL_PACK_AUDIENCE_MISMATCH',
      'B端', 'C端', 'resolves to audience',
    ],
    title: 'Who the product is for: a payload that declares outranks an audience that was scored',
    rule:
      '`"audience"` in the payload is taken as written. `brief.json` also carries a resolved '
      + 'audience, but that one is `cueScore` over keyword lists unless the request said `toB`, '
      + '`toC`, `B端` or `C端` outright -- and a score does not overrule a declaration. Omit '
      + '`"audience"` and the resolved one is used. The one refused pair is two *declarations* '
      + 'in conflict: the request says `toC` in so many words and the payload says `tob`.',
    why:
      'The scored audience was computed to rank the catalogue packs that `derive` is being run '
      + 'because none of them fit. A recorded run authored a customer table-booking domain -- '
      + '顾客订座, 我的订座, 「顾客仅能读取和操作手机号属于自己的订座」 -- and the cues scored '
      + '`tob` off 门店 and 审批. Refusing the author\'s `"toc"` left two remedies: ship a '
      + 'back-office product to diners, or reword the request until the classifier agrees, which '
      + 'this Skill already records costs a run six rounds and a product nobody asked for.',
    fix:
      'Declare the audience the product actually has and keep going -- `bootstrap-selection` '
      + 'takes the pack\'s audience over a scored one too, so nothing downstream refuses it. If '
      + 'the message says the *request* declares the other one, only you can settle it: change '
      + 'the payload\'s `"audience"`, or drop the toB/toC wording from the request.',
    where: 'new-sKills/scripts/derive-domain.mjs, assets/manus-web-dev/scripts/bootstrap-selection.mjs',
  },
  {
    id: 'runtime-modules',
    triggers: [
      '@/business', '@/contract', 'records.ts', 'markers.tsx', 'actor.tsx', 'RoleSwitcher',
      'entity-form', 'structures', 'components/ui', 'ViewRoot',
    ],
    title: 'What the scaffold left you, without opening it',
    rule:
      '`@/business`, `@/contract`, `components/structures` and `components/ui` are ~850 lines '
      + 'per app, and their whole public surface — every hook, every marker helper, with '
      + 'signatures — is in `forge/brief.md` under *What the scaffold leaves you*.',
    why:
      'A recorded run read `records.ts`, `markers.tsx`, `actor.tsx`, `RoleSwitcher.tsx`, '
      + '`types.ts` and a structure in full, twice, for facts the brief already carried. '
      + 'Sixteen tool calls.',
    fix:
      'Read the brief section — `forge facts <root> --section "What the scaffold leaves you"` '
      + 'reprints that one section and nothing else. Open a runtime file only when a gate '
      + 'names it. `@/contract` is the one worth naming separately: it is generated per '
      + 'product and was 7,133 lines in a measured one, so a run that opens it for an '
      + "entity's fields is reading a serialized database to answer a question the brief's "
      + '*Entities* section answers in three lines — and `entityFields`, `fieldContract`, '
      + '`viewColumns` and `stateMachineFor` answer at runtime without reading anything. For '
      + 'a fact the brief summarized away, `forge facts <root>` queries the pack: bare for '
      + 'the section catalogue, `--section` or `--search` for rows.',
    where: 'forge/brief.md, SKILL.md — Boundaries',
  },
  {
    id: 'status-tone-collision',
    triggers: [
      'status-tone-collision', 'render with the exact same color', 'render with the exact same',
      'same tone', 'cannot tell them apart', 'tone classifier', 'declared as different values of the same field',
    ],
    title: 'A status column whose values collapse to one color because the classifier never saw them coming',
    rule:
      'The pass reads every visible table column whose cells wrap their value in a dedicated '
      + 'element with a real (non-transparent) background color — a bare 1-2 letter token '
      + '(avatar initials) and a purely numeric or currency token (a bucketed metric) are '
      + 'excluded up front. Within a column, it groups the distinct rendered text values by the '
      + "resolved `color`+`backgroundColor` pair and fails when two or more of a field's own "
      + 'declared values share the exact same pair — a reader cannot tell them apart by color, '
      + 'which is the entire point of coding a status.',
    why:
      'Traced from a `StatusChip` that derived its tone from `text.includes(\'取消\')`, '
      + '`text.includes(\'批准\')` and a handful of other literal Chinese substrings: '
      + '`Yönetici`/`Kurucu`/`Developer`/`Personel` — none containing any keyword the '
      + 'classifier knew — rendered as the identical neutral pill, while a genuinely-coded '
      + 'column two rows down showed three distinct colors as intended. The failure is silent '
      + 'because an unrecognised value degrades to "no color", never to an error.',
    fix:
      "Map each of the field's declared options to its own tone up front, keyed by the "
      + "option's *value* — never sniffed from substrings of its rendered label. That way an "
      + 'option nobody happened to write a keyword for still gets a color no other option in '
      + 'the field has, instead of falling through to the shared default every unrecognised '
      + 'value shares.',
    where: 'assets/manus-web-dev/scripts/browser-qa-collector.mjs — statusToneCollisionFailures, '
      + 'collectStatusToneColumns, inspectStatusToneCollisions',
  },
  {
    id: 'selector-result-unchanged',
    triggers: [
      'result-did-not-change', 'selection-did-not-change', ':selector:', 'selector group',
      'selector-group', 'result did not change', 'selection did not change',
      'period-did-not-change', 'search-result-region-missing', 'data-search-target',
      'data-search-results', 'temporal-control',
    ],
    title: 'A row of options QA clicks through one at a time, and what has to move when it does',
    rule:
      'Any cluster of ≥2 same-shaped clickable controls near each other is a candidate — '
      + 'explicit via `role="tablist"` or `data-result-selector-group`, otherwise inferred from '
      + 'the group\'s own descriptor (tab/filter/date/category/segment/switch/pill/chip/筛选/'
      + '过滤/分类/日期/餐段/事件), a lone visually-distinct "selected" option, or ≥2 labels '
      + 'drawn from a closed status vocabulary (全部/待.../已.../进行中/本月/...). Business-action '
      + 'buttons (`data-business-action/-capability/-utility`), the role switcher, and nav links '
      + 'are excluded outright, and so is a group whose options are each their own repeated '
      + 'record — wrapped in `article`/`li`/`[role="listitem"]` or carrying `data-record-id` — '
      + 'unless the group explicitly declares itself a selector. For every surviving group, the '
      + 'pass clicks each option in turn and snapshots the nearest `[data-result-region]` (or '
      + 'else the nearest `section`/`article`/`[data-view-id]`/`[data-contract-view]`/`main` '
      + "ancestor): the option's own selected-state attribute has to flip when the group behaves "
      + 'like a tablist (`selection-did-not-change` if not), and the snapshot — record rows, a '
      + 'tabpanel, an empty-state, an alert, or a named input\'s value, excluding the group\'s '
      + 'own text — has to differ from the previous one (`result-did-not-change` if not).',
    why:
      'This is a heuristic reading a DOM shape, not a declared contract, and it fails the same '
      + 'way in two opposite directions. A real filter or tab bar that never actually narrows '
      + 'what is shown elsewhere is a control that looks wired and is not. A row of per-record '
      + 'items that each merely open or represent themselves — a month, a card, a calendar '
      + 'entry — gets misread as a shared filter over some *other* region when nothing marks '
      + 'the items as records, and every click reports `result-did-not-change` for the same '
      + 'reason a real dead filter would: nothing else on the page moved.',
    fix:
      'Decide which one it is before touching the click handler. If each option genuinely is '
      + 'its own record rather than a filter over something else, mark it as one — '
      + '`data-record-id` on the control, or wrap it in `article`/`li`/`[role="listitem"]` — '
      + 'and the check excludes the whole group once ≥2 options resolve to distinct record '
      + 'owners. If it is meant to filter or switch what a different region shows, wire that '
      + "region's content to the selection so its rendered rows/tabpanel/empty-state/inputs "
      + 'actually change per option, and add `data-result-region` on that container if the '
      + "default ancestor search would otherwise land on the wrong one — the group's own text "
      + 'is excluded from the snapshot, so the fix has to move content, not labels.',
    decodes: {
      'search-result-region-missing': 'A `[data-search-target]` input exists but no '
        + '`[data-search-results="<the same name>"]` region does. The pass never gets to test '
        + 'whether typing changes anything — pair the two attributes, on the input and its '
        + 'results container, with matching values.',
      'search-result-did-not-change': 'The pair above exists, but typing a value guaranteed to '
        + "match nothing left the results region's fingerprint identical to before. Same failure "
        + 'as `result-did-not-change`, narrower cause: the input is not actually filtering '
        + 'anything inside `[data-search-results]`.',
      'period-did-not-change': 'A prev/next/previous-day-style control (label matched against '
        + '前/后/上/下 一 天/日/周/月/年, 明日/昨日/上一页/下一页, previous/next) was clicked, and '
        + 'the nearest `[data-temporal-period]`/`[data-current-period]`/`<time>`/'
        + '`[aria-current="date"]` text read identically before and after. Advance whichever of '
        + 'those the surrounding region carries, from the same handler that moves the data.',
    },
    where: 'assets/manus-web-dev/scripts/browser-qa-collector.mjs — inspectResultSelectors, '
      + 'inspectSearchBindings, inspectTemporalControls',
  },
  {
    id: 'role-switcher-availability',
    triggers: [
      'missing-role-switcher', 'role-switcher-not-usable', 'role-switcher-missing-options',
      'role-switch-failed', 'role-navigation-count-missing', 'role-navigation-count-mismatch',
      'missing-active-role-projection', 'data-active-role', 'data-navigation-total',
    ],
    title: 'The switcher a multi-role product needs before any per-role check can run at all',
    rule:
      'Whenever the contract grants more than one role, two things have to exist before QA can '
      + "even ask what a role can see: something visible carries `[data-active-role]` (or it's "
      + '`missing-active-role-projection`), and a control matching the role-switcher selector is '
      + 'both visible and enabled — absent is `missing-role-switcher`, present but disabled or '
      + 'off-screen is `role-switcher-not-usable`. Once found, its options (a `<select>`\'s '
      + '`option[value]`s, or `[data-role-option]` elements) have to cover every declared role — '
      + 'anything short is `role-switcher-missing-options`. Switching a role that throws mid-flow '
      + '(the switcher scrolled out, the click never registered) is `role-switch-failed`. Separately, '
      + 'a role whose expected navigation has more than 12 entries needs a visible '
      + '`[data-navigation-total]` surface reporting the correct count — missing is '
      + '`role-navigation-count-missing`, wrong is `role-navigation-count-mismatch`.',
    why:
      'Every check downstream of this one — `role-capability-mismatch` included — assumes the '
      + 'pass can already switch roles and read which one is active. A product that renders '
      + 'correctly per role but never exposes a way to *become* that role in the browser fails '
      + 'here first, before any capability is ever compared, and the failure reads as a missing '
      + 'control rather than as the real gap: nobody can reach the roles the product was built for.',
    fix:
      'Render `[data-active-role]` on something visible whenever more than one role exists — a '
      + 'header badge, the switcher itself. Give the switcher an option (`<select>` or '
      + '`[data-role-option]`) per declared role, matching the role\'s own key. If the expected '
      + 'navigation for a role legitimately exceeds 12 items, add `[data-navigation-total]` '
      + 'somewhere visible carrying the true count as its own attribute value, not just as text — '
      + 'the check reads the attribute first and the element\'s text as a fallback signal only.',
    where: 'assets/manus-web-dev/scripts/browser-qa-collector.mjs — the identityFailures block '
      + 'around `missing-role-switcher`, and `inspectContractRoles`',
  },
  {
    id: 'nav-control',
    triggers: [
      'nav-control', 'has no reachable navigation control', 'no reachable navigation control',
      'if it sits behind a menu or drawer', 'data-navigation-toggle',
      'data-all-navigation-toggle', 'collapsed navigation', 'hamburger', '折叠导航', '导航打不开',
    ],
    title: 'Why a destination behind a collapsed mobile menu is still unreachable after clicking it',
    rule:
      'For every declared destination, the pass re-navigates to the app\'s single entry URL, '
      + 'then looks for a directly visible `[data-view-target="<id>"]`; failing that, it presses '
      + 'EVERY visible `[data-navigation-toggle="true"]` in DOM order, checking after each one '
      + 'and stopping at the first that reveals the destination; failing that, it does the same '
      + 'with `[data-all-navigation-toggle="true"]`. `<view> has no reachable navigation '
      + 'control` means all of that came up empty, and the message now says how many marked '
      + 'controls were in the DOM and how many of them this pass could press. Read those two '
      + 'numbers first — `0 of 3` is a visibility problem, `3 of 3` is a wiring one. Two things '
      + 'that are still easy to miss: the entry view is itself a declared destination, so the '
      + 'nav needs a link *back to the page you are already on*, not only links to the other '
      + 'views; and a control already reporting `aria-expanded="true"` is skipped, because '
      + 'pressing an open menu closes it.',
    why:
      'A destination inside a drawer is reachable to a person and invisible to this audit unless '
      + 'the control that opens it carries the marker the collector clicks — there is no other '
      + 'way for a script to know a hamburger icon is a menu toggle.',
    fix:
      'Two checks, in this order, before touching any component. First: read the count in the '
      + 'message — the pass reports it so nobody has to `rg` for it. A second or third element '
      + 'carrying the marker (a hero CTA, an in-page "back to menu" link, anything that is '
      + 'really a `ViewLink` to another page) no longer costs the rest of the run: the pass '
      + 'presses it, notices the page navigated, returns to the entry URL and says so in the '
      + 'failure — `one of those presses navigated the whole page away, so that marker is on a '
      + 'link rather than on a menu control`. That message names the element class to fix. The '
      + 'marker still belongs on exactly one element, and it must be a genuine menu-opening '
      + 'control, never a navigation link — every extra one is a click on every destination and '
      + 'one more place the marker, the handler and the CSS have to agree. Second, if the '
      + 'message says it pressed 0 of the markers it found, every one of them was invisible: '
      + 'read every CSS rule that touches their selector, including every `@media` block, at '
      + 'the audited mobile width — not just the component that renders them. A base rule of '
      + '`display: none` (correct — hidden above the breakpoint) paired with a `max-width` '
      + 'media-query override that also says `display: none` (a copy-paste of the base state '
      + 'instead of an override) makes the button permanently invisible in every viewport, and '
      + '`.isVisible()` will correctly, silently, treat it as absent forever — no rewrite of the '
      + 'surrounding component changes that, because the component was never the problem. Once '
      + 'both are clean: keep exactly one canonical toggle for the whole app — reuse the '
      + 'scaffold\'s own header pattern rather than inventing a second or third component, each '
      + 'new one being one more place the marker, the handler and the CSS all have to agree — '
      + 'make sure that nav also links back to the entry/home view itself, not only to the '
      + 'others, and keep the panel mounted, switching it with `hidden`/a conditional class '
      + 'rather than conditionally unmounting it, the same reasoning `RoleSwitcher.tsx`\'s own '
      + 'header comment gives for why its option panel stays mounted rather than disappearing.',
    warning:
      'A real run rewrote its mobile navigation through three unrelated component architectures '
      + '— the header toggle, a standalone fixed bottom bar, a per-page local component — across '
      + '23 verify rounds and 924 seconds of browser time chasing this exact message, on every '
      + 'one of which the same four destinations failed the same way, and never once called '
      + '`forge explain` on it. What had actually gone wrong the entire time, on every '
      + 'architecture: a hero CTA and three in-page links had picked up the marker as a round-20 '
      + 'workaround and sat ahead of the real button in the DOM, *and* the real button\'s own '
      + '`@media (max-width: 900px)` rule read `display: none` — a copy of its own default state '
      + 'rather than an override — so it was invisible in every viewport from the very first '
      + 'round onward, through every rewrite. Neither fact was visible from inside any of the '
      + 'three components being rewritten; both were found only by grepping for the marker\'s '
      + 'every occurrence and reading the button\'s own CSS cascade, which is the two-step fix '
      + 'above. If this message survives two rounds of edits, run those two checks before writing '
      + 'a fourth architecture — the same as `role-capability-mismatch`\'s own warning, for the '
      + 'same reason.',
    where: 'assets/manus-web-dev/scripts/browser-qa-collector.mjs — inspectContractNavigation, '
      + 'the routeStateFailures push after the toggle/all-toggle fallback; '
      + 'client/src/business/ViewNav.tsx\'s own header comments document the same toggle '
      + 'contract for the scaffold-provided nav.',
  },
  {
    id: 'chart-observability',
    triggers: [
      'missing-visible-chart', 'missing-observable-numeric-points', 'invalid-chart-values',
      'chart-values-not-observable', 'data-chart-type', 'data-chart-point-count', 'data-chart-value',
    ],
    title: 'A chart is read off its own attributes, never off the pixels it draws',
    rule:
      'For every View the contract declares a chart on, the pass looks for `[data-chart-type]` — '
      + 'absent or hidden is `missing-visible-chart`. On it, `data-chart-point-count` has to be a '
      + 'positive integer — anything else is `missing-observable-numeric-points`. '
      + '`data-chart-invalid-count` (defaulting to 0) has to actually be 0 — a positive count is '
      + '`invalid-chart-values`. And at least `pointCount` descendants have to carry '
      + '`data-chart-value` with a finite number — fewer is `chart-values-not-observable`.',
    why:
      'A canvas or SVG chart library draws pixels the pass cannot read as data, so the contract '
      + 'the check enforces is entirely attribute-based: the chart has to *say* how many points it '
      + 'is showing and *carry* each one as a value the DOM exposes, independent of whatever '
      + 'renders visually on top.',
    fix:
      'Put `data-chart-type="<kind>"` on the chart\'s own root element. Set '
      + '`data-chart-point-count="<n>"` to the number of points actually plotted — not the '
      + 'dataset size before filtering. Give each plotted point\'s DOM node (bar, dot, cell — '
      + "whatever the library renders per point) `data-chart-value=\"<number>\"`, and count how "
      + 'many failed to parse into `data-chart-invalid-count` rather than silently dropping them. '
      + 'All four are markers the framework primitives do not add for you automatically for every '
      + 'charting library — verify they land on the actual rendered nodes, not a wrapper div that '
      + 'never receives them.',
    where: 'assets/manus-web-dev/scripts/browser-qa-collector.mjs — the chartFailures block',
  },
  {
    id: 'map-view-interaction',
    triggers: [
      'unreachable-geographic-map-view', 'unsupported-map-provider', 'map-provider-not-ready',
      'missing-authorized-map-points', 'ready-without-rendered-basemap', 'provider-instance-not-attested',
      'marker-not-reachable', 'marker-selection-not-observed', 'pan-or-zoom-not-observed',
      'map-provider-not-interactable', 'data-map-provider', 'data-map-point-count',
    ],
    title: 'A declared map View: reachable, a real provider, a marker that selects, a map that pans',
    rule:
      "First, the pass has to be able to navigate to the View at all — through the nav, a mobile "
      + 'drawer toggle, or a result-selector option — or it fails `unreachable-geographic-map-view` '
      + 'before any of the checks below ever run. Once visible: `[data-map-provider]` has to read '
      + '`google-maps` or `openstreetmap` (with `data-map-basemap="openstreetmap"`) or it is '
      + '`unsupported-map-provider`; `data-map-status` has to be `"ready"` '
      + '(`map-provider-not-ready`); `data-map-point-count` has to be ≥1 '
      + '(`missing-authorized-map-points`); the actual basemap tiles/`.gm-style` have to be in the '
      + 'DOM (`ready-without-rendered-basemap`); a Google Maps provider additionally needs a real '
      + '`google.maps.Map` instance attested on the element (`provider-instance-not-attested`). '
      + "Then it clicks the first marker (found via `data-map-first-marker-label`) and expects "
      + '`data-map-selection-revision` to advance or `[data-map-selection]` to appear — '
      + '`marker-not-reachable` if there is no marker to find, `marker-selection-not-observed` if '
      + 'clicking (then keyboard-activating) it never does. Finally it drags and zooms the map and '
      + 'expects `data-map-pan-revision`/`data-map-zoom-revision` to both advance — '
      + '`pan-or-zoom-not-observed` if they do not.',
    why:
      'A map is a third-party canvas the DOM cannot read pixels from, so — the same shape as the '
      + 'chart check — every fact has to be surfaced as an attribute the provider integration '
      + 'updates itself: which provider is mounted, whether it finished loading, how many points '
      + 'it was given, and a revision counter that bumps on selection, pan and zoom so the pass can '
      + 'tell an interaction landed without parsing map internals.',
    fix:
      "Use one of the two supported providers and set `data-map-provider` accordingly (Google Maps "
      + 'needs the real map instance reachable off the element for attestation; OpenStreetMap '
      + 'needs `data-map-basemap="openstreetmap"` and a `[data-map-tile="openstreetmap"]` node). '
      + 'Flip `data-map-status="ready"` once initialised, keep `data-map-point-count` in sync with '
      + 'however many authorized points are plotted, and set `data-map-first-marker-label` to the '
      + "title of one real marker so the pass has something to click. Bump "
      + '`data-map-selection-revision` on marker select and both `data-map-pan-revision` / '
      + '`data-map-zoom-revision` on any pan or zoom, from the provider\'s own move/zoom events — '
      + 'not from the click handler, which fires whether or not the map actually moved.',
    where: 'assets/manus-web-dev/scripts/browser-qa-collector.mjs — inspectMapInteraction, '
      + 'inspectGeographicMapViews',
  },
  {
    id: 'wraps-per-character',
    triggers: [
      'wraps-per-character', 'page-title-wraps-per-character', 'business-content-wraps-per-character',
      'trapped-in-grid-column', 'verticalized',
    ],
    title: 'A container too narrow for its own text, one character per line',
    rule:
      "Purely geometric, no text content read: an element's rendered height divided by its own "
      + 'line-height is compared against how many lines its text could possibly need. A page '
      + 'title under 120px wide with 4+ characters and a height/line-height ratio ≥3.5 is '
      + '`page-title-wraps-per-character`. A business content region at ≥45% of the viewport '
      + 'width containing any block whose own ratio clears the same bar is '
      + '`business-content-wraps-per-character`. The general form — any candidate control or '
      + 'label narrower than 112px with a height/line-height ratio ≥3 — is the bare '
      + '`wraps-per-character` `controlLayoutFailures` entry. A sibling check on the same data, '
      + '`active-view-trapped-in-grid-column`, fires when a ≥6-column grid at half the viewport '
      + "width or more gives its direct children so little width that the active view's own "
      + 'content is squeezed to fit one of those columns.',
    why:
      'A CJK label in a column sized for a short English one does not overflow or truncate — it '
      + 'wraps to one character per line and reads as a vertical column of glyphs, which passes '
      + 'every other check (the text is present, the element is visible, nothing is clipped) '
      + 'while being unreadable. Explicit vertical writing mode is excluded up front as a design '
      + 'choice; this only fires on text that wrapped by accident.',
    fix:
      "Widen the container, not the font. A grid column, a title slot or a control sized for a "
      + 'short label breaks the moment real (often Chinese) content is longer than the design '
      + 'was tried with — give the element a minimum width the actual label needs, so it wraps '
      + 'across two or three lines of normal width instead of one character per line '
      + '(a wider `minmax()` track in the grid, or a `min-width` on the title slot). If the '
      + "whole view is being crushed into one column of a dense grid, the fix is the grid's own "
      + "track sizing, not the view's internal layout.",
    where: 'assets/manus-web-dev/scripts/browser-qa-collector.mjs — workspaceGridLayoutFailures, '
      + 'the controlLayoutFailures block',
  },
];

function score(topic, query) {
  const normalized = query.toLocaleLowerCase();
  if (topic.id === normalized) return 1000;
  let best = 0;
  for (const trigger of topic.triggers) {
    const lowered = trigger.toLocaleLowerCase();
    if (normalized.includes(lowered)) best = Math.max(best, 100 + lowered.length);
    else if (lowered.includes(normalized) && normalized.length >= 4) best = Math.max(best, 40);
  }
  if (normalized.length >= 4 && topic.title.toLocaleLowerCase().includes(normalized)) {
    best = Math.max(best, 30);
  }
  return best;
}

// The catalogue is the answer to no argument, for the same reason `forge facts` returns
// section names: a run that asks "what is in here" and gets every entry has paid for
// something it did not choose.
export function explain(query = '') {
  const trimmed = String(query ?? '').trim();
  if (trimmed.length === 0) {
    return {
      status: 'ok',
      topics: TOPICS.map(topic => ({ id: topic.id, title: topic.title })),
      next: 'forge explain "<the message a gate printed>" — the text is the key; a paste of the '
        + 'failure works as well as the topic id.',
    };
  }
  const ranked = TOPICS
    .map(topic => ({ topic, rank: score(topic, trimmed) }))
    .filter(entry => entry.rank > 0)
    .sort((a, b) => b.rank - a.rank);
  if (ranked.length === 0) {
    // A command name is the most natural thing to type here and the one thing this
    // cannot answer. `forge explain "forge derive"` returns thirteen unrelated topics
    // and no hint that the key is a *message*, so the reader's next move is to read them
    // all. Say what the command is and where its usage lives, in one line, instead.
    const command = COMMANDS[trimmed.replace(/^forge\s+/u, '').split(/\s+/u)[0].toLowerCase()];
    if (command) {
      return {
        status: 'blocked',
        detail: `"${trimmed.slice(0, 60)}" is a command, and this explains messages. ${command}`,
        next: `\`forge ${trimmed.replace(/^forge\s+/u, '').split(/\s+/u)[0]} --help\` for what it takes; `
          + '`forge --help` for the flow. Paste a message a gate printed to use this command.',
      };
    }
    return {
      status: 'blocked',
      detail: `nothing here explains "${trimmed.slice(0, 120)}".`,
      hint: 'The key is the text a gate printed, not a command name or a concept — paste the '
        + 'failure verbatim.',
      topics: TOPICS.map(topic => ({ id: topic.id, title: topic.title })),
      next: 'If a gate printed it, the gate\'s own `check` and `evidence` are the fuller answer; '
        + '`references/authoring-contract.md` is the long form.',
    };
  }
  const { topic } = ranked[0];
  return {
    status: 'ok',
    topic: topic.id,
    title: topic.title,
    rule: topic.rule,
    why: topic.why,
    fix: topic.fix,
    // Emitted because it was being written and not shown. Two entries carried a
    // `warning` -- the one saying a sketch is not a catalogue reference, and the one
    // saying not to reword the prompt to close a requirement gap -- and this function
    // named six fields, so both were dropped silently by the thing they were written
    // for. A field an author can set and a reader can never see is worse than no field.
    ...(topic.warning ? { warning: topic.warning } : {}),
    // Same rule as `warning` above: written and not emitted is worse than not written.
    // This one is a map from the shape of a message to what to change for it, and it is
    // the half a reader who pasted one line actually came for.
    ...(topic.decodes ? { decodes: topic.decodes } : {}),
    where: topic.where,
    ...(ranked.length > 1 ? { related: ranked.slice(1, 4).map(entry => entry.topic.id) } : {}),
  };
}

export const EXPLAIN_TOPIC_IDS = TOPICS.map(topic => topic.id);
