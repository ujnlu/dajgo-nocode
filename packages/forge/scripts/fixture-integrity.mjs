// Whether the business data ever actually landed.
//
// This gate exists because of a run that shipped without it. `forge fixtures --apply`
// was blocked eight times over six minutes on a coverage bug the author could not
// satisfy from any file they controlled; the run gave up, moved on to authoring pages,
// and `forge verify` returned `status: "ok"` with fourteen gates passing over an app
// whose records were still the scaffold's seeds. The delivered menu rendered
// `菜品图片演示1`, `菜品图片演示2`, `菜品图片演示3` — `${label}演示${n}` from
// `fallbackFixtureValue`, which is what the bootstrap writes when nobody has written
// anything else. Four real dish photographs sat in `client/public/dishes/`, generated
// twenty minutes earlier, referenced by nothing.
//
// Every other gate reads the pages. This one reads the plan the pages render, and it is
// the only gate that can tell a finished product from an empty one.

import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { assetPaths } from './lib/assets.mjs';
import { readJson } from './read-json.mjs';

const CONTRACT = 'industry/final-app-definition.json';
const PLAN = 'industry/fixture-plan.json';
const RESPONSE = 'industry/planning-response.json';
const SURFACE_PROJECTION = 'industry/surface-projection.json';

// The bootstrap's own signatures, from `fallbackFixtureValue` and `nextIdentity` in
// `bootstrap-selection.mjs`. Matching the generator rather than guessing at what fake
// data looks like: everything here is a string this pipeline writes when an entity was
// never authored, and nothing here is a string a business would use.
const SEEDED = [
  [/演示\s*\d+\s*$/u, '`${label}演示${n}` — the bootstrap\'s text fallback'],
  [/^(?:demo|qa|sample|test|placeholder)[-_]/iu, 'a placeholder identity prefix'],
  [/[-_]state[-_]\d+\s*$/iu, '`${seed}-state-${n}` — the bootstrap\'s identity fallback'],
  [/@example\.(?:invalid|com)\s*$/iu, 'the bootstrap\'s fallback email domain'],
  [/^0{7}\d{4}$/u, 'the bootstrap\'s fallback phone number'],
];

export function seededValue(value) {
  if (typeof value !== 'string') return null;
  const found = SEEDED.find(([pattern]) => pattern.test(value.trim()));
  return found ? found[1] : null;
}

// A value that is just the field's own label, with a counter optionally stapled on --
// `排序号` labelled `排序号1`/`排序号2`/... — is the same failure as `${label}演示${n}`
// above, minus the `演示` that would have caught it. Nothing typed the field's declared
// label into the record; a fallback with nothing to say did.
//
// Anchored at the front *and* at the back, because the front alone let the shape through.
// Measured, by running this function over a delivered plan rather than by reading it: a
// 自由潜 site shipped fifteen cells reading `基础套餐·对应证书等级`, `出行团期3号·集合地点`,
// `学员评价1号·所学课程` — record name, separator, the field's own label — and `echoesLabel`
// returned false for every one, because `startsWith` was the only test and the label sits at
// the tail. The gate stayed true in the failure case, so `fixtures` reported `pass` over a
// consumer shopfront printing its own schema.
//
// The tail half insists on a separator rather than a bare suffix. `<something><sep><label>`
// is a shape a generator produces and a business does not; a bare suffix is not, and
// demanding one keeps a real 会员等级 of `白银等级` out of the report.
const LABEL_TAIL = /[·・:：|/／\\、,，\-–—~～]\s*$/u;

// 一对「对比列」读到同一个值,不是一个事实抄了两遍,是「没变」这个事实本身。
//
// `previousStatus` / `newStatus`、`旧状态` / `新状态`、`from` / `to`:这样一对列存在的意义就是被
// 拿来比,相等的那些行恰恰是产品要说「No changes」的行。实测一份审核监控台:12 条定时检查里 5 条
// 没变化,这条门把它们报成「一值两列」,而让它闭嘴的唯一办法是给没变的行编一个变了的旧状态 ——
// 为过门把数据改错。配对只认列名:一头在「前」词表、一头在「后」词表,其余部分相同(前缀式
// `previousX`/`newX`,后缀式 `X前`/`X后`,或整名 `from`/`to`)。
const BEFORE_MARKS = ['previous', 'prior', 'old', 'before', 'from', 'last', 'original', 'initial', 'prev',
  '旧', '原', '前', '变更前', '上次', '之前', '原始'];
const AFTER_MARKS = ['new', 'next', 'after', 'to', 'current', 'latest', 'updated', '新', '后', '变更后',
  '本次', '当前', '之后', '现'];
function markSide(word) {
  const w = String(word ?? '').toLowerCase().replace(/^[_\-\s]+|[_\-\s]+$/gu, '');
  if (w === '') return null;
  if (BEFORE_MARKS.includes(w)) return 'before';
  if (AFTER_MARKS.includes(w)) return 'after';
  return null;
}
export function comparisonPair(nameA, nameB) {
  const a = String(nameA ?? '').toLowerCase();
  const b = String(nameB ?? '').toLowerCase();
  if (!a || !b || a === b) return false;
  const opposite = (x, y) => { const sx = markSide(x); const sy = markSide(y); return Boolean(sx && sy && sx !== sy); };
  if (opposite(a, b)) return true;
  let suffix = 0;
  while (suffix < a.length && suffix < b.length && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) suffix += 1;
  if (suffix > 0 && opposite(a.slice(0, a.length - suffix), b.slice(0, b.length - suffix))) return true;
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix += 1;
  if (prefix > 0 && opposite(a.slice(prefix), b.slice(prefix))) return true;
  return false;
}

export function echoesLabel(value, label) {
  if (typeof value !== 'string' || typeof label !== 'string') return false;
  const trimmedValue = value.trim();
  const trimmedLabel = label.trim();
  if (!trimmedValue || !trimmedLabel) return false;
  if (trimmedValue === trimmedLabel) return true;
  if (trimmedValue.startsWith(trimmedLabel)) return /^\d+$/u.test(trimmedValue.slice(trimmedLabel.length));
  if (!trimmedValue.endsWith(trimmedLabel)) return false;
  const head = trimmedValue.slice(0, trimmedValue.length - trimmedLabel.length);
  if (!LABEL_TAIL.test(head)) return false;
  // 连字符、斜杠和波浪线也是真实商号里的连接符:一份德语药房台账的 `Bären-Apotheke`、`Rosen-Apotheke`
  // 被这里当成「<记录名>-<标签>」报了两条 fixtures 缺陷,而生成器造出来的那种尾巴前面总带着记录
  // 计数(`出行团期3号·`、`Apotheke No. 1 -`)。所以这几个分隔符只在头部含数字时算;`·`、`、`、`|`、
  // `:` 这些生成器专用的分隔符照旧无条件算。
  const joiner = head.trim().slice(-1);
  if ('-–—~～/／\\'.includes(joiner)) return /\d/u.test(head);
  return true;
}

// The same defect one step further out: a value built from the record's own identity and
// the field's own label, with anything at all between them.
//
// `echoesLabel` above catches `基础套餐·对应证书等级` because the label ends it. It does not
// catch `潜点1号 的潜点介绍说明。`, which is the identical failure wearing a sentence — the
// longtext arm of the same fallback, and the reason a delivered FAQ answered every question
// with `常见问题1号 的解答说明。`. Naming both halves is what makes this safe to be this
// broad: a real value may well contain the record's name, and a real value may well contain
// a word from its column heading, and one carrying *both* is the generator talking about
// the record rather than the record saying anything.
//
// Never applied to the identity field itself, where holding the identity is the whole job.
export function echoesIdentityAndLabel(value, identity, label) {
  if (typeof value !== 'string' || typeof identity !== 'string' || typeof label !== 'string') return false;
  const [trimmedValue, trimmedIdentity, trimmedLabel] = [value.trim(), identity.trim(), label.trim()];
  if (!trimmedValue || !trimmedIdentity || !trimmedLabel) return false;
  if (trimmedValue.length <= trimmedIdentity.length) return false;
  if (!trimmedValue.startsWith(trimmedIdentity)) return false;
  return trimmedValue.slice(trimmedIdentity.length).includes(trimmedLabel);
}

// What the generator writes into a *required* field it cannot resolve. It is a marker, not
// a value, and it is exempt from the same-value-in-two-columns check below: that check asks
// whether one business fact was copied into two columns, and two columns that are both
// honestly empty are not that. See `UNRESOLVED_TEXT_ZH` in the generator's `fixtures.mjs`
// for why a required unresolved field gets a visible marker rather than a plausible value.
//
// Matched as a *prefix*, not by equality, and the difference is a bug this file already had
// for one commit: the generator grew a longer marker for required long-form fields
// (`待补充：此处为示例数据占位…`, so a testimonial body reads as a placeholder rather than as a
// cell that failed to load), an equality set did not recognise it, and three records each
// honestly empty in the same column came back as one business fact copied three times. A
// prefix rule covers every marker that opens with a known one, which is the shape any
// future variant will take — and forge cannot import the constant, because the gate must
// not depend on the generator it judges.
const UNRESOLVED_MARKERS = ['待补充', 'To be provided'];

// A relation column holds the *target record's* identity. A text column on the same row
// holding that same string is the foreign key written out -- a reconciliation result's
// 保单号 beside its 内部保单 relation, an order line's 订单号 beside its 订单 -- not one fact
// copied into two columns. So a pair with a relation on either side is never reported here.
// Measured: a delivered reconciliation console was failed on three such pairs (`police` /
// `policeNo` / `externalRecord`) on 10 of 11 records, none of them a defect.
const isReferenceField = field => {
  const type = String(field?.type ?? field?.logicalType ?? '').toLowerCase();
  return type === 'relation' || Boolean(field?.relationEntity) || Boolean(field?.relation);
};
const unresolvedMarker = value => UNRESOLVED_MARKERS.some(marker => value.startsWith(marker));

// Below this length a shared string is a plausible coincidence -- "是", "无", "-", a bare
// digit -- and this check leaves those alone regardless of how often they repeat. Above
// it, the length itself is not what clears a match: repetition across records is (see
// the pairing loop below) -- a three-character name is real enough to be `创建人` and
// `负责人` self-assigned once, and still worth naming if the same pair matches every time.
const MIN_SHARED_VALUE_LENGTH = 2;

// A row is this column's total when it equals the sum of the others, and the columns that
// can have a total are the ones a Dashboard would sum. `percent` is deliberately absent:
// a 占比 column adds to 100 and every row of one is a fraction of that, so including it
// would report the largest share of every ledger as a total.
const SUMMABLE_TYPES = new Set(['currency', 'number']);
// 日期这一族。`dateRange` 不在里面:它一格装着两个日子,`Date.parse` 读不出来。
const DATED_TYPES = new Set(['date', 'datetime', 'timestamp']);
// Floating point, and a spreadsheet's own rounding: the printed 合计 is the sum of the
// printed rows, each already rounded to the cent it displays.
const AGGREGATE_ROW_TOLERANCE = 0.005;
// Two columns agreeing, not one. A ledger of two rows where one happens to be the other is
// arithmetic, not a total, and a single column summing by chance is common enough on short
// numeric columns to be worth nothing.
const AGGREGATE_ROW_MIN_COLUMNS = 2;
const AGGREGATE_ROW_MIN_RECORDS = 4;
// 「数出来的」而不是「定出来的」数值。
//
// 一份菜单实测:`price` 声明 6–188,播出来是 8 / 10 / 12 / 14 / 16 —— 等差、步长恒定、占声明区间
// 的 5%。金牌佛跳墙 12 元。每一条都在区间内、都不为空、都过了现有的每一道检查,而整列没有一个
// 数字是关于它那道菜的:生成器在数数,不在定价。
//
// 判据是**等差**而不是「区间窄」:一家咖啡馆的价格真的可能全落在 20–40 里,那是真事实;而恒定
// 步长是计数器的签名。两条都满足才报,且只报 note —— 值本身合法,该做的是在 `--review` 里回答它。
const COUNTED_VALUES_MIN_RECORDS = 4;
const COUNTED_VALUES_MAX_SPAN_SHARE = 0.25;
// 没有声明区间的那一半 —— 原先整条 note 都够不到它们,而实测的三条全在这里:一份宴会产品的
// 销售排行榜 `订单数` 15/35/55/75/95/115、`排名` 17/37/57/77/97/117,服务任务的 `排序`
// 10/30/50/70/90/110。三列都没有声明 min/max,于是「占声明区间的百分之几」这条出口无从算起,
// 上面那段 `continue` 就把它们全放走了。
//
// 没有区间可占,判据就只剩步长本身,而步长为 1 的那一族必须放行:名次列的正解**就是** 1…N 的
// 一个排列,排序之后正是一条步长为 1 的等差数列 —— 报它等于报正确答案。楼层 1…6、期数 1…12
// 同理。所以这一支要求步长 ≥ 2:`10 * (index + 1)` 这种计数器跑不掉,而真的在数 1、2、3 的列
// 一条都不报。
const COUNTED_VALUES_MIN_UNDECLARED_STEP = 2;
// 日期列的同一个毛病。实测:服务任务的 `创建日期` 是 2026/8/28、8/26、8/24、8/22、8/20、8/18
// —— 步长恒为 -2 天。判据仍旧是**恒定步长**而不是「跨度窄」,出口是步长恰好一天:一份每天一条
// 的日志日期真的是连续的,那是事实不是缺陷;要拦的是「六条业务记录刚好每隔两天一条」。
const COUNTED_DATES_MIN_STEP_DAYS = 2;
const DAY_MS = 86_400_000;

// How many distinct photographs a run can actually reach, above which a repeat stops
// being a decision anybody made.
//
// The media rule below is `distinct.size < filled.length` -- one photograph per record,
// no repeat tolerated -- and it was written for the catalogue it was found in: a menu of
// four dishes rendering `菜品图片演示1` on every card. At that size the rule is exactly
// right and the repair is available. It is arithmetically unreachable above the supply:
// the generator's `photo-library.mjs` holds 17 subject tags of 7-10 photographs each and
// a 7-photograph neutral pool, so an entity of 33 records cannot be given 33 distinct
// pictures however many rounds are spent on it, and an entity of 2194 imported rows
// cannot be given 2194. That is not hypothetical -- a 办公费用 console failed this gate on
// `ExpenseRecord.imageImport`: 2194 records share 7 image(s) and `OfficeAsset.image`: 33
// records share 7, with the only remaining moves being to hand-write two thousand URLs or
// to route around a failing gate.
//
// So the rule holds absolutely up to the floor of the supply and reports above it. Seven
// is that floor -- the smallest pool the library can answer with, `NEUTRAL_PHOTOS` and 11
// of its 17 tags -- and it is written here as a constant rather than read from the
// library, for the same reason `UNRESOLVED_MARKERS` is restated above: a gate that imports
// the generator it judges passes whatever the generator decided. A run that does worse
// than the smallest pool in the library had something else wrong with it, which is the
// defect this gate exists for; a run that exhausts the pool has a supply problem, and the
// supply is in a file `verify` cannot write.
const PHOTO_SUPPLY_FLOOR = 7;

// A cell as a number, with the shapes a spreadsheet export actually carries: `"1,980.00"`,
// `" 54 "`, `"¥1,731.71"`. `Number('')` is 0 and `Number(null)` is 0, and a column read that
// way would have its blanks counted as zeroes and its total found wherever the blanks fell.
function numeric(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/[\s,\u00a5$€£]/gu, '');
  if (cleaned === '') return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

// A field is media when a View names it as its image slot, or when the contract types
// it as one. The View-slot half alone is what `forge fixtures` asks about, and it missed
// the delivered case: `MenuItem.photo` is `type: "image"` and the page rendered it in an
// `<img>`, but no View declared an `imageField`, so nothing required a value.
export function mediaFieldsOf(definition) {
  const media = new Map();
  const add = (entity, field) => {
    if (!entity || !field) return;
    if (!media.has(entity)) media.set(entity, new Set());
    media.get(entity).add(field);
  };
  for (const view of definition?.app?.views ?? []) {
    for (const slot of [view?.imageField, view?.mediaField, view?.thumbnailField, view?.coverField]) {
      if (typeof slot === 'string' && slot.trim()) add(view.entity, slot.trim());
    }
  }
  for (const entity of definition?.app?.entities ?? []) {
    for (const field of entity?.fields ?? []) {
      // A `valueTemplate` image is computed on every read (a QR code built from the
      // record's own code and the public URL) and is never seeded, so a blank seed value
      // is the declaration working, not a photograph missing — the same shape as a
      // signature pad. Measured on an attendance product: 12 of 12 sessions "blank" on a
      // QR column every page drew.
      if (field?.type === 'image' && !isSignatureField(field) && field?.valueTemplate === undefined) add(entity.name, field.name);
    }
  }
  return media;
}

// A signature is typed `image` so the form draws a pad (`signature-pad.tsx` reads the same
// words), and it is captured by a person, never seeded: a 用户 directory whose 签名 was
// blank on all ten rows was reported here as ten missing photographs, and the only way
// to pass the gate was to deal stock pictures into a column that holds a handwritten mark.
// Same word list as the renderer's, deliberately — the two decide the same question.
const SIGNATURE_WORDS = /签名|签字|署名|signature|assinatura|서명|توقيع|imza/iu;
export function isSignatureField(field) {
  return SIGNATURE_WORDS.test(`${field?.label ?? ''} ${field?.name ?? ''}`);
}

// A column the provider will never fill.
//
// `buildPlannedFixtures` drops every field that is `sensitive` or typed `email`/`phone`
// before a record is written -- a demo does not open holding invented personal contact
// details, which is right. What was missing is that the View goes on declaring the column
// and the page goes on rendering it, so a delivered 预订管理 showed three reservation
// cards each reading `联系电话  –`. The plan on disk carried a phone number for every one
// of them; every gate read the plan and passed.
//
// Read from the same two facts the seeder reads -- the field's type and the surface's
// projected columns -- so the answer here and the answer at boot cannot drift apart.
export function providerStripsField(field) {
  return field?.sensitive === true || ['email', 'phone'].includes(field?.type);
}

// A value this pipeline's seed generator declines to invent, by type — a link somebody
// visits, a video somebody watches, an unrequired document.
//
// The same two facts `providerStripsField` reads, and here for the same reason: a
// fabricated locator is a control that lies about what it does (`field-render` draws the
// first as an anchor and the second as an embedded player), so the generator answers with
// nothing and the admin fills it through the form the contract already draws. That makes
// the emptiness a property of *this pipeline* rather than of the business, and the note
// below is written about the business.
//
// Reporting them here is what made honesty cost a score. `judge --business` folds three of
// those notes into one `major`, so the same product scored 75 with its download, watch and
// link columns hidden and 65 with them on the page — and hiding them is exactly what the
// paragraph above this gate's own note argues against.
//
// Kept as a literal here and in dajgo-nocode's `fixtures.mjs` (whose generator branch runs
// before any shared module is loaded), pinned identical by
// `tests/locator-columns-stay.test.mjs` — the same arrangement `SERVER_OWNED_TYPES` uses.
export function isUninventableValue(field) {
  const type = String(field?.type ?? '').toLowerCase();
  if (['url', 'video', 'link', 'website'].includes(type)) return true;
  return ['file', 'attachment', 'document'].includes(type) && field?.required !== true;
}

// The archetypes that do *not* draw rows: a form collects values, a detail page prints one
// record whole. Written as the exception rather than the rule so an unrecognised archetype
// keeps this gate's existing behaviour -- the open vocabulary is 152 names deep and only a
// handful of them are these two shapes.
const NOT_ROW_BEARING = /(?:^|[A-Za-z])(?:Form|Detail|Wizard|Survey|Profile|Customer360|AccountPlan)(?:View)?$/u;

/**
 * Whether `columns` on this View is a list projection -- a promise about what every row
 * shows -- rather than a field order on a surface with no rows.
 *
 * The distinction is the whole of the rule below: "a column no record fills" is a defect on
 * a table and the normal state of a create form, where an empty control is the point.
 */
function drawsRows(view) {
  return !NOT_ROW_BEARING.test(String(view?.archetype ?? view?.type ?? 'EntityList'));
}

async function foregroundedFieldsByEntity(root, definition) {
  const { identifyingColumn, projectedColumns } = await import(
    path.join((await assetPaths()).scripts, 'surface-projection.mjs')
  );
  const projection = await readJson(path.join(root, SURFACE_PROJECTION));
  const byEntity = new Map();
  for (const view of definition?.app?.views ?? []) {
    if (!view?.entity) continue;
    // This gate's own sentence — 「it renders a heading with an empty cell on every row」 —
    // is a claim about a table, and a form has no rows. A column no seeded record fills is
    // exactly the value a create form exists to collect. Measured on a product console whose
    // add page declares the eleven fields its request spells out: `description`,
    // `hepsiburada` and `trendyol` are free text no seed vocabulary invents, so three
    // 「column no record fills」 notes were filed against `product-form` and
    // `judge --business` turned them into a `major` — about three controls sitting on a form,
    // empty, waiting to be typed into, which is what a create form looks like. The mirror
    // rule is `NARROWABLE_KINDS` in dajgo-nocode's `narrowEmptyColumns`.
    if (!drawsRows(view)) continue;
    const columns = projectedColumns(view, projection);
    if (columns.length === 0) continue;
    // The column a surface is identified by, carried alongside the surface that
    // foregrounds it. It is the one column `projectedColumns` re-adds to every narrowing
    // and `providerDeadColumnProjection` refuses to write away, so it is the one column
    // this gate may not ask anybody to narrow. Reading it from the same module keeps the
    // two answers from drifting, the same reason `providerStripsField` is shared.
    const identity = identifyingColumn(view);
    if (!byEntity.has(view.entity)) byEntity.set(view.entity, new Map());
    for (const column of columns) {
      const seen = byEntity.get(view.entity).get(column);
      const here = { view: view.id, identity: column === identity };
      // First surface wins, except that a surface where the column can be narrowed away
      // replaces one where it cannot: a defect is reported against the page something can
      // be done about, not against whichever page happened to be declared first.
      if (!seen || (seen.identity && !here.identity)) byEntity.get(view.entity).set(column, here);
    }
  }
  return byEntity;
}

// `/dishes/smoked-fish.jpg` is a path into `client/public`. A `http(s)` URL is somebody
// else's server and not this gate's to resolve; a `data:` URI carries its own bytes.
async function mediaLands(root, value) {
  if (/^(?:https?:|data:)/iu.test(value)) return true;
  if (!value.startsWith('/')) return true;
  return stat(path.join(root, 'client/public', value.slice(1))).then(() => true, () => false);
}

export async function fixtureIntegrityGate(appRoot) {
  const root = path.resolve(appRoot);
  const definition = await readJson(path.join(root, CONTRACT));
  if (!definition) return { gate: 'fixtures', status: 'skip', detail: 'no shipped contract' };
  const plan = await readJson(path.join(root, PLAN));
  const problems = [];
  // Findings whose repair is not in this stage's files. Reported beside `problems`, and
  // never counted into the failure — see the identifying-column branch below.
  const notes = [];

  // Authored and never applied. `--apply` deletes the response on success, so a
  // response still on disk is a fixture set that exists only as a file nothing reads.
  const unapplied = await readFile(path.join(root, RESPONSE), 'utf8').then(() => true, () => false);
  if (unapplied) {
    problems.push({
      what: 'fixtures authored but never applied',
      detail: `${RESPONSE} is still on disk. \`--apply\` consumes it on success, so this run `
        + 'wrote the records and the app never received them.',
    });
  }

  if (!plan) {
    problems.push({ what: 'no fixture plan', detail: `no ${PLAN}. \`forge fixtures <root>\` was never run.` });
  }

  const media = mediaFieldsOf(definition);
  const foregrounded = await foregroundedFieldsByEntity(root, definition);
  const fieldsOf = new Map((definition?.app?.entities ?? [])
    .map(entity => [entity.name, new Map((entity.fields ?? []).map(field => [field.name, field]))]));
  for (const entry of plan?.entities ?? []) {
    if (entry?.mode === 'pending' || !entry?.mode) {
      problems.push({
        entity: entry?.entity,
        what: 'never authored',
        detail: 'still `pending` in the plan, so the app opens on this entity\'s bootstrap seeds.',
      });
      continue;
    }
    const records = entry.records ?? [];
    if (entry.mode === 'empty-state') continue;
    // A surface that foregrounds a field the provider strips renders a column of dashes
    // on every record it will ever hold. Reported once per column, with the surface that
    // asked for it, because the repair is on the surface and not on the records.
    for (const [column, surface] of foregrounded.get(entry.entity) ?? []) {
      const field = fieldsOf.get(entry.entity)?.get(column);
      if (!providerStripsField(field)) continue;
      const stripped = `\`${column}\` is ${field.sensitive === true ? 'marked sensitive' : `typed \`${field.type}\``}, `
        + `and the local provider drops it from every seeded record — a demo does not open `
        + `holding invented contact details. `;
      // Two shapes, because only one of them has a repair.
      //
      // `industry/surface-projection.json` is where this finding used to send everybody,
      // and for the column a surface is identified by it provably cannot help:
      // `projectedColumns` re-adds that column to any narrowing that leaves it out, and
      // `providerDeadColumnProjection` never writes it away — deliberately, because a
      // waitlist keyed by `email` is a product decision and not a seeding accident.
      // Measured over the 416 shipped packs: after the automatic narrowing, 18 of the 18
      // remaining findings were exactly that column, so on every product that still had
      // one, the only advice this gate gave was advice nobody could take. A recorded run
      // met it, hand-edited the compiled contract to get out, broke `contract.ts`, and
      // looped until it was killed. So this half is reported and does not fail: the repair
      // is on the View, in a file this stage does not own.
      if (surface.identity) {
        notes.push({
          entity: entry.entity,
          what: 'identifying column the provider never fills',
          detail: `${stripped}\`${surface.view}\` is identified by it, so its records render `
            + `with nothing to name them. \`${SURFACE_PROJECTION}\` cannot repair this: a `
            + `surface never gives away the column it is identified by. Declare a column the `
            + `provider keeps — a name, a title — ahead of it on this View, and the automatic `
            + `narrowing takes this one away by itself.`,
        });
        continue;
      }
      problems.push({
        entity: entry.entity,
        what: 'column the provider never fills',
        detail: `${stripped}\`${surface.view}\` foregrounds it anyway, so that `
          + `column renders empty on every row. Narrow the surface in `
          + `\`${SURFACE_PROJECTION}\` with a reason, or drop the column from the View.`,
      });
    }
    if (records.length === 0) {
      problems.push({ entity: entry.entity, what: 'no records', detail: 'declares initial data and ships none.' });
      continue;
    }
    const fields = fieldsOf.get(entry.entity);
    // The same defect the loop above catches, arriving by the other road: a foregrounded
    // column that no record fills for a reason that has nothing to do with the field's
    // type.
    //
    // The check above only knows the *type*-driven half -- `sensitive`, `email`, `phone`,
    // the fields `buildPlannedFixtures` strips on the way in. But a generated record can
    // simply arrive without a field, and by design: `valueForField` returns `undefined`
    // for any non-required field whose label matches no vocabulary pattern, on the stated
    // ground that absence is honest and `${identity}·${label}` is the column heading
    // printed inside the column. That rule is right, and it has an edge nobody was
    // reading -- a *declared column* is the one place absence is not quiet. The reader
    // gets a heading and a dash on every row, which says the product is broken rather
    // than that one fact is unknown.
    //
    // Measured on a generated 物流仓储 console: 仓库管理 declares 城市 and 仓库经理, three
    // seeded warehouses, six dashes, and every gate passed. Across four generated products
    // it is 3 of 42 declared columns -- rare enough to be a defect and common enough that
    // one shipped in the first product looked at.
    //
    // Same repair as above and the same reason for reporting it per column: either the
    // records carry the fact (`fixtures --review` is the pass that writes it) or the
    // surface should not be promising it.
    for (const [column, surface] of foregrounded.get(entry.entity) ?? []) {
      const field = fields?.get(column);
      if (!field || providerStripsField(field)) continue;
      // A column the generator *declined* to fill is not a column no record fills.
      //
      // `isUninventableValue` names the types this pipeline refuses to fabricate -- a link,
      // a video, an unrequired document -- because a made-up locator is a control that lies
      // about what it does. Their emptiness is this pipeline's property, not the business's,
      // and reporting it here is what made honesty cost a `major`: `judge --business` turns
      // three such notes into one, so a product that keeps its download, watch and link
      // columns on the page scored below the same product with them hidden.
      if (isUninventableValue(field)) continue;
      const filled = records.filter(record => {
        const value = record?.[column];
        if (value === undefined || value === null) return false;
        if (typeof value === 'string') return value.trim() !== '';
        return !Array.isArray(value) || value.length > 0;
      });
      if (filled.length > 0) continue;
      // Reported, not failed — a product decision, made 2026-09-01 and recorded here rather
      // than in a commit message, because this paragraph is the only thing standing between
      // the rule above and somebody restoring it as a failure.
      //
      // The rule read an empty column as 「data that failed to load」. Its owner reads it as
      // 「nobody has written this yet」, which is what an empty 部门说明 on a ten-department
      // roster actually is: the field is declared, the form offers it, and no department has
      // one. Both readings are available to a person looking at the page and only one of them
      // is available to this gate, so the gate does not get to pick. The measured case that
      // produced the rule (仓库管理 with 城市 and 仓库经理 empty across three warehouses) is
      // still worth saying out loud, and it is still not worth failing a run over.
      //
      // What did not change: the column stays on the surface. Hiding it was the other half of
      // the old answer and it is the half that loses information — a heading with nothing
      // under it says the fact is unknown; no heading at all says the product does not track
      // it. `narrowEmptyColumns` in dajgo-nocode's `fixtures.mjs` was changed in the same
      // pass, so both halves now say the same thing.
      notes.push({
        entity: entry.entity,
        what: 'column no record fills',
        detail: `\`${column}\` (labelled "${field.label ?? column}", typed \`${field.type}\`) has no value on `
          + `any of the ${records.length} seeded record(s), and \`${surface.view}\` declares it as a column — `
          + 'so it renders a heading with an empty cell on every row. That is the honest '
          + 'rendering of a fact nobody has written yet, and it is reported rather than failed: '
          + 'the column stays. If these records *should* carry the fact, '
          + '`forge fixtures <root> --review` is the pass that writes it; if the surface should '
          + `not promise it at all, narrow it in \`${SURFACE_PROJECTION}\` with a reason and `
          + 'leave the field on the create and edit forms.',
      });
    }
    // Which field-pairs shared an identical value, and on how many records — collected
    // per entity rather than reported per record, because one record with two people
    // fields matching is a plausible coincidence and the same pair matching on every
    // record is not. See `MIN_SHARED_VALUE_LENGTH` above for the report below.
    const pairMatches = new Map();
    for (const [index, record] of records.entries()) {
      const filled = [];
      const identity = record?.[entry.identityField];
      for (const [field, value] of Object.entries(record ?? {})) {
        const seeded = seededValue(value);
        if (seeded) {
          problems.push({
            entity: entry.entity,
            what: 'bootstrap seed value',
            detail: `record ${index + 1}, \`${field}\` = ${JSON.stringify(value)} — ${seeded}.`,
          });
        }
        const label = fields?.get(field)?.label;
        if (label && echoesLabel(value, label)) {
          problems.push({
            entity: entry.entity,
            what: 'value is its own field\'s label',
            detail: `record ${index + 1}, \`${field}\` (labelled "${label}") = `
              + `${JSON.stringify(value)} — the value is the field's own label, not a business `
              + 'value. This is what a fallback writes when nothing tells it what a real one '
              + 'looks like.',
          });
        }
        if (label && field !== entry.identityField
          && echoesIdentityAndLabel(value, identity, label)) {
          problems.push({
            entity: entry.entity,
            what: 'value is the record\'s name plus the field\'s label',
            detail: `record ${index + 1}, \`${field}\` (labelled "${label}") = `
              + `${JSON.stringify(value)} — the record's own identity `
              + `(${JSON.stringify(identity)}) with the column heading after it. That is the `
              + 'generator naming the cell it could not fill, printed in the cell. Fill it '
              + 'with a value, or leave the field out of the record and off the surface.',
          });
        }
        if (typeof value === 'string' && value.trim().length >= MIN_SHARED_VALUE_LENGTH
          && !unresolvedMarker(value.trim())) {
          filled.push([field, value.trim()]);
        }
      }
      for (let a = 0; a < filled.length; a += 1) {
        for (let b = a + 1; b < filled.length; b += 1) {
          const [fieldA, valueA] = filled[a];
          const [fieldB, valueB] = filled[b];
          if (valueA !== valueB) continue;
          // Written as an escape, not as the byte. As a literal it made this file
          // `data` to `file(1)` and binary to `grep`, which then printed nothing at all
          // for it — not a match, not a "binary file matches" line. The one gate that
          // reads the records behind the pages was invisible to every repo-wide sweep
          // that did not know to pass `-a`. Identical at runtime.
          const key = [fieldA, fieldB].sort().join('\u0000');
          if (!pairMatches.has(key)) pairMatches.set(key, []);
          pairMatches.get(key).push({ record: index + 1, value: valueA });
        }
      }
    }
    for (const [key, hits] of pairMatches) {
      if (hits.length < 2) continue;
      const [fieldA, fieldB] = key.split('\u0000');
      if (comparisonPair(fieldA, fieldB)) continue;
      const meta = fieldsOf.get(entry.entity) ?? new Map();
      if (isReferenceField(meta.get(fieldA)) || isReferenceField(meta.get(fieldB))) continue;
      // Rows that came off a real ledger are noted, never failed.
      //
      // This check asks whether a *generator* put one business fact in two columns, and it
      // is the right question about generated records. It is the wrong one about imported
      // ones, where the repetition is the source data: 价格 == 单价 on a quantity-of-one
      // purchase, 入职日期 == 领用日期 for someone issued a laptop on their first day. On a
      // measured 24-file import it reported 21 such pairs, none of them a defect, and the
      // run spent four `redomain` rounds and most of a 24-minute wall clock on them --
      // finally passing by prefixing the values (`单价原值：36.47`), which is the gate being
      // satisfied by making the product worse. `forge data --apply` marks what it wrote.
      if (entry.source === 'imported') {
        notes.push({
          entity: entry.entity,
          what: 'two imported columns hold the same value',
          detail: `\`${fieldA}\` and \`${fieldB}\` read the identical string on ${hits.length} of `
            + `${records.length} imported records — e.g. record ${hits[0].record}: both `
            + `${JSON.stringify(hits[0].value)}. These rows came from the attachment, so this is `
            + 'reported rather than failed: the source says so. Worth a look only if the mapping '
            + 'points two fields at one column.',
        });
        continue;
      }
      problems.push({
        entity: entry.entity,
        what: 'one value copied into two fields',
        detail: `\`${fieldA}\` and \`${fieldB}\` read the identical string on ${hits.length} of `
          + `${records.length} records — e.g. record ${hits[0].record}: both `
          + `${JSON.stringify(hits[0].value)}. Different fields hold different facts about a `
          + 'record; the same string landing in both, repeatedly, is one value copied into two '
          + 'columns rather than two.',
      });
    }
    // A 合计 row imported as if it were a detail row.
    //
    // Every check above reads one cell or one pair of cells. This one reads a *column*, and
    // it is the only defect in this family that a reader sees on the home page rather than
    // in a table: a spreadsheet's own 合计 / 总计 / Total row is a row like any other to
    // `forge data --apply`, so it lands beside the twelve months it sums, and every
    // `aggregate: "sum"` tile over that column then counts the year twice.
    //
    // Measured on a delivered 行政运营 console: two 月度费用 ledgers, one per year, each
    // carrying its own 合计 and 占比 rows under the twelve months. 32 records seeded, every
    // static gate green, `judge` scoring the page 100 — and the home page's 总花费 read
    // ¥435,990 against a true ¥217,895, its 月均在职人数 24.56 against 43.67, and every
    // category's share recomputed off the doubled base. The acceptance review opened with
    // it: 「首页核心指标计算错误 ... 明细行、年度合计行和占比行被同时参与了汇总」.
    //
    // Arithmetic rather than a name test, because the name is in the row's *identity*, in
    // whatever language and shape the source used (合计, 总计, Total, 汇总, or the blank cell
    // this one actually had), while the property that makes it a total is checkable: its
    // value is what the other rows add up to. Two columns have to agree before it is
    // reported — one column summing by coincidence is a coincidence, two is a total row —
    // which is what keeps it off a ledger holding a genuine large row.
    //
    // A note, never a failure, and for the same reason the pair check above is one: the row
    // is in the attachment and the operator may want it. What it cannot be is invisible.
    // 等差的数值列:生成器在数数,不在定价(见上面的常量)。对每种来源都问,不只是导入的。
    if (records.length >= COUNTED_VALUES_MIN_RECORDS) {
      for (const [field, meta] of fields ?? []) {
        if (!SUMMABLE_TYPES.has(String(meta?.type ?? '').toLowerCase())) continue;
        const low = Number(meta?.validation?.min ?? meta?.min);
        const high = Number(meta?.validation?.max ?? meta?.max);
        const declared = Number.isFinite(low) && Number.isFinite(high) && high > low;
        const values = records.map(record => numeric(record?.[field]));
        if (values.some(value => value === null)) continue;
        const sorted = [...values].sort((a, b) => a - b);
        const step = sorted[1] - sorted[0];
        if (step <= 0) continue;
        const arithmetic = sorted.every((value, index) => index === 0 || value - sorted[index - 1] === step);
        if (!arithmetic) continue;
        const span = (sorted[sorted.length - 1] - sorted[0]) / (high - low);
        // 两支出口,一支一条:声明了区间的按「占区间的比例」放行(咖啡馆的价格真的可能都在
        // 22–39),没声明区间的按「步长 1」放行(名次列的正解就是 1…N)。
        if (declared ? span > COUNTED_VALUES_MAX_SPAN_SHARE : step < COUNTED_VALUES_MIN_UNDECLARED_STEP) {
          continue;
        }
        notes.push({
          entity: entry.entity,
          what: 'a numeric column was counted, not chosen',
          detail: `\`${field}\` holds ${sorted.join(' / ')} — an arithmetic run of step ${step}`
            + (declared ? ` spanning ${Math.round(span * 100)}% of the declared ${low}–${high}` : '')
            + '. Every value is legal and none of them is about the record it sits on. Answer the '
            + 'column in `fixtures --review`, then `--apply --reviewed`.',
        });
      }
    }
    // 等差的**日期**列。上面那段只读数值,而同一个计数器也在发日期:实测一份宴会产品的服务任务
    // 看板,`创建日期` 是 8/28、8/26、8/24、8/22、8/20、8/18 —— 步长恒为两天,六条业务记录刚好
    // 每隔两天创建一条。
    //
    // 三条出口,每一条都对着一种「恒定步长是真事实」的形状:
    //   - 步长恰好一天:一份每天一条的日志、一张按天的排期,日期本来就是连续的。
    //   - `imported`:附件里的日期是那门生意自己的日期。一份周报台账每隔七天一行是真的,而这条
    //     判据分不出「每周一行的台账」和「生成器每隔七天发一条」—— 分不出的时候按来源放行,与
    //     上面成对判据对 `imported` 的处理同一条理由。
    //   - 少于 4 条(`COUNTED_VALUES_MIN_RECORDS`)或有重复的日子:两三条等距是巧合,不是签名。
    //
    // 落到天上比,不落到毫秒上:一列 `datetime` 的钟点各不相同(那是对的),但日子仍旧可能每隔
    // 两天一条,而读者看见的是日子。
    if (entry.source !== 'imported' && records.length >= COUNTED_VALUES_MIN_RECORDS) {
      for (const [field, meta] of fields ?? []) {
        if (!DATED_TYPES.has(String(meta?.type ?? '').toLowerCase())) continue;
        const days = records.map(record => {
          const at = Date.parse(String(record?.[field] ?? ''));
          return Number.isFinite(at) ? Math.floor(at / DAY_MS) : null;
        });
        if (days.some(day => day === null)) continue;
        const sorted = [...days].sort((a, b) => a - b);
        const step = sorted[1] - sorted[0];
        if (step < COUNTED_DATES_MIN_STEP_DAYS) continue;
        if (!sorted.every((day, index) => index === 0 || day - sorted[index - 1] === step)) continue;
        const printed = sorted.map(day => new Date(day * DAY_MS).toISOString().slice(0, 10));
        notes.push({
          entity: entry.entity,
          what: 'a date column was counted, not chosen',
          detail: `\`${field}\` holds ${printed.join(' / ')} — an arithmetic run of exactly `
            + `${step} day(s) across ${records.length} records. A daily log really is consecutive, `
            + 'and that is why a one-day step is left alone; a fixed multi-day gap between every '
            + 'pair of business records is the generator counting rather than the business '
            + 'happening. Answer the column in `fixtures --review`, then `--apply --reviewed`.',
        });
      }
    }
    // 一整列只有一个取值的闭集列。
    //
    // 实测:六张客户卡的 `性别` 全是「男」。每一行都合法,而这一列在每一张卡上占掉一行却什么都
    // 没说。成因通常不在取值公式本身,而在它和状态列同周期 —— 分组之后每一组都只剩一个取值。
    //
    // 出口在**声明**这一头,不在这里:一列只声明了一个选项时,整列同值是它唯一的合法答案
    // (「产品只服务一种客群」是真的),那一支连问都不问。所以这条判据只对「声明了两个以上选项、
    // 却一个都没用上第二个」的列开口,而且只报 note —— 值合法,该做的是在 `--review` 里回答它。
    if (records.length >= COUNTED_VALUES_MIN_RECORDS) {
      for (const [field, meta] of fields ?? []) {
        const options = (meta?.options ?? [])
          .map(option => (typeof option === 'string' ? option : option?.value ?? option?.label))
          .filter(option => option !== undefined && option !== null && String(option) !== '');
        if (options.length < 2) continue;
        const held = records.map(record => record?.[field]);
        if (held.some(value => value === undefined || value === null || String(value).trim() === '')) continue;
        const distinct = new Set(held.map(value => String(value)));
        if (distinct.size !== 1) continue;
        notes.push({
          entity: entry.entity,
          what: 'a closed-set column holds one value on every record',
          detail: `\`${field}\` reads ${JSON.stringify(held[0])} on all ${records.length} records, `
            + `and the field declares ${options.length} options (${options.join(' / ')}). The column `
            + 'takes a line on every card and detail page and tells the reader nothing. If the '
            + 'business really only has one, drop the other options from the declaration; otherwise '
            + 'answer the column in `fixtures --review`, then `--apply --reviewed`.',
        });
      }
    }
    if (entry.source === 'imported' && records.length >= AGGREGATE_ROW_MIN_RECORDS) {
      const summing = new Map();
      for (const [field, meta] of fields ?? []) {
        if (!SUMMABLE_TYPES.has(String(meta?.type ?? '').toLowerCase())) continue;
        const values = records.map(record => numeric(record?.[field]));
        if (values.some(value => value === null)) continue;
        const total = values.reduce((sum, value) => sum + value, 0);
        for (const [index, value] of values.entries()) {
          // The row is half the column's total exactly when it equals the sum of the rest.
          // Zero is excluded outright: a column of zeroes makes every row "the sum of the
          // others" and says nothing about any of them.
          if (value === 0 || Math.abs(total - 2 * value) > Math.abs(value) * AGGREGATE_ROW_TOLERANCE) {
            continue;
          }
          if (!summing.has(index)) summing.set(index, []);
          summing.get(index).push({ field, value });
        }
      }
      for (const [index, columns] of summing) {
        if (columns.length < AGGREGATE_ROW_MIN_COLUMNS) continue;
        const identity = records[index]?.[entry.identityField];
        notes.push({
          entity: entry.entity,
          what: 'an imported row sums the rows beside it',
          detail: `record ${index + 1} (${JSON.stringify(identity ?? null)}) holds the total of `
            + `every other record on ${columns.length} column(s): `
            + `${columns.map(column => `\`${column.field}\` = ${column.value}`).join(', ')}. `
            + 'That is a 合计 / Total row imported as a detail row. It is a real row of the '
            + 'attachment, so this is reported rather than failed — but every Dashboard metric '
            + `declaring \`aggregate: "sum"\` over these columns counts ${entry.entity} twice, `
            + 'and a metric averaging one counts a total as a member. Either give the summary '
            + 'rows their own entity in `industry/data-mapping.json`, or list them under `skip` '
            + 'and let the Dashboard do the adding.',
        });
      }
    }
    // The media half. Every record needs a value, the values have to differ, and a
    // path has to name a file that is actually there.
    for (const field of media.get(entry.entity) ?? []) {
      // 一个 `batchUpload: true` 的 image 列存的是**一组**地址，不是一个。
      //
      // 这一段原来只认 `typeof value === 'string'`，于是一个 `["…jpg","…jpg","…jpg"]`
      // 被数成空白 —— 报的是「9 of 9 records are blank」，而九条记录每条有三张真图。
      // `payload derive` 的 `batchUpload` 帮助把这个键写成「图片（多张）」这类请求的正解
      // （原文逐字引了「图片字段支持上传多张图片」），所以任何照它写的产品都会撞上这道门，
      // 而门的文案会把作者指向「删掉这个字段」——正好是反的。
      //
      // 展平之后后面两条判据（重复、必须是照片）读到的是每一张图，语义不变：
      // 一条记录带三张一模一样的图仍旧算重复。
      const flatten = value => (Array.isArray(value) ? value : [value]);
      const values = records.flatMap(record => flatten(record?.[field]));
      const blank = records.filter(record => flatten(record?.[field])
        .every(value => typeof value !== 'string' || value.trim() === '')).length;
      // Blank on *every* imported row is a different defect from blank on some of them,
      // and it is the one nobody can fill.
      //
      // The rows came off an attachment, so a column that fills none of them is a column
      // the attachment does not have -- the field was not read out of the data, it was
      // written into the payload. Measured on a 办公费用 console: `ExpenseRecord` carried
      // 2194 imported expense lines and an `imageImport` field, its name still holding the
      // sentence it came from (the request asked for 「图片上传、CSV、Excel上传进行批量信息
      // 录入」, a way of *entering* records, and it arrived as a photograph slot on every
      // record entered). `payload-help` presses hard for `image` fields, for a good reason
      // -- a derived product once shipped 35 entities with no pictures at all -- and this
      // is where that pressure lands wrong: a line-item ledger is read, not looked at.
      //
      // Said as its own finding because the generic message sends the reader the wrong way.
      // 「N of N records are blank」 reads as data that failed to load and invites filling
      // it, and filling it is what produced the two thousand rows of unrelated stock
      // photography this gate then reported from the other side. There is no column to
      // fill it from; the repair is one field shorter.
      if (blank === records.length && entry.source === 'imported') {
        problems.push({
          entity: entry.entity,
          what: 'an image field the attachment has no column for',
          detail: `\`${field}\` is typed as an image and is blank on all ${records.length} `
            + 'imported record(s), so the attachment carries no column that fills it. A field '
            + 'nothing in the data feeds is a field the payload added rather than one the '
            + 'business has — usually a request sentence about *uploading* pictures read as a '
            + 'picture *on every record*. Nothing can fill this: seeding it deals stock '
            + 'photographs to rows that have no photograph, and leaving it renders a grey box '
            + 'on every row. Drop the field (`nocode redomain <root> --stdin` without it, or '
            + '`forge extend`), or — if these records really do each have a picture — map the '
            + 'attachment column that holds it in `industry/data-mapping.json`.',
        });
      } else if (blank > 0) {
        problems.push({
          entity: entry.entity,
          what: 'media field with no value',
          detail: `\`${field}\`: ${blank} of ${records.length} records are blank, and this field is `
            + 'rendered as an image — a View names it as its image slot, or the contract types it as '
            + 'one. A blank renders as a grey box with the alt text sitting in it.',
        });
      }
      const filled = values.filter(value => typeof value === 'string' && value.trim() !== '');
      const distinct = new Set(filled.map(value => value.trim()));
      // See `PHOTO_SUPPLY_FLOOR`: a repeat below the smallest pool in the library is a
      // defect with a repair, and a repeat above it is arithmetic with none.
      const reachable = Math.min(filled.length, PHOTO_SUPPLY_FLOOR);
      if (filled.length > 1 && distinct.size < reachable) {
        problems.push({
          entity: entry.entity,
          what: 'one image repeated',
          detail: `\`${field}\`: ${filled.length} records share ${distinct.size} image(s). A catalog `
            + 'where every card shows the same photograph reads as unfinished. '
            + `${reachable} distinct photograph(s) clears this — one per record, or the whole of `
            + 'the smallest pool the generator can answer with, whichever is fewer.',
        });
      } else if (filled.length > 1 && distinct.size < filled.length) {
        notes.push({
          entity: entry.entity,
          what: 'more records than photographs',
          detail: `\`${field}\`: ${filled.length} records share ${distinct.size} image(s), which is `
            + 'the whole pool. One photograph per record is what this gate asks for and it is not '
            + `reachable here: ${filled.length} distinct pictures do not exist to be dealt, so this `
            + 'is reported rather than failed. The three answers are all supply-side, and the '
            + 'first is usually the right one: drop the image field from an entity whose pictures '
            + 'the request never asked for (a line-item ledger renders fine without one, and it '
            + 'hands the whole pool to the entity the request did ask about); add a tag whose keys '
            + 'reach this subject in the generator\'s photo library; or write real photograph URLs '
            + 'for these records by hand, which is only realistic for a short catalogue.',
        });
      }
      // The shape that shipped: every dish in a restaurant menu pointing at a local
      // `.svg` the run drew itself minutes earlier -- a plate ellipse, a red blob, a gold
      // circle -- because the flow asked for one image per record and named no source for
      // one. Drawn art is a legitimate answer for a mark or a diagram, and it is not an
      // answer for a photograph slot, which is what a media field is. All of them rather
      // than any of them: a single drawn stand-in beside real photographs is a choice,
      // and a gallery of them is the defect.
      const drawn = [...distinct].filter(value => /^\/.*\.svg$/iu.test(value.trim()));
      if (drawn.length > 0 && drawn.length === distinct.size) {
        problems.push({
          entity: entry.entity,
          what: 'drawings in a photograph slot',
          detail: `\`${field}\`: all ${distinct.size} values are local .svg files `
            + `(${drawn.slice(0, 3).join(', ')}${drawn.length > 3 ? ', …' : ''}), so the surface that `
            + 'renders this field shows geometry where it promises a photograph. Fill it with an '
            + 'https URL on images.unsplash.com or images.pexels.com, one per record — browser QA '
            + 'tolerates those two hosts being unreachable, so a sandbox without DNS costs the '
            + 'picture and not the release.',
        });
      }
      for (const value of distinct) {
        if (!(await mediaLands(root, value))) {
          problems.push({
            entity: entry.entity,
            what: 'image path names no file',
            detail: `\`${field}\` = ${JSON.stringify(value)}, and there is no `
              + `\`client/public${value}\`. The record points at nothing and the page renders a broken image.`,
          });
        }
      }
    }
  }

  if (problems.length === 0 && notes.length === 0) {
    return { gate: 'fixtures', status: 'pass', entities: (plan?.entities ?? []).length };
  }
  // Reported, not failed. Every note here names a defect whose repair is in a file this
  // stage does not write, so failing on it would be a gate nobody can clear.
  if (problems.length === 0) {
    return {
      gate: 'fixtures',
      status: 'warn',
      entities: (plan?.entities ?? []).length,
      detail: `${notes.length} finding(s) reported rather than failed — a column the provider `
        + 'strips that no surface projection can take away, two imported columns the '
        + 'attachment itself repeats, or more records than there are photographs to give them. '
        + 'The records are otherwise sound; read the entries.',
      notes,
    };
  }
  return {
    gate: 'fixtures',
    status: 'fail',
    detail: `${problems.length} defect(s) in the data the product renders. Every other gate reads `
      + 'the pages; this one reads the records behind them, and a delivered app passed all '
      + 'fourteen of the others while its menu showed `菜品图片演示1`.',
    decide:
      '`forge fixtures <root>` prints what to write and `--apply` lands it. A blocked `--apply` '
      + 'is not something to route around: the run that did shipped the bootstrap\'s seeds. '
      + 'Every record needs its own image, and an `image` field is a photograph: an https URL '
      + 'on images.unsplash.com or images.pexels.com, picked for what the record is — browser '
      + 'QA tolerates those two hosts being unreachable. A local file under `client/public` is '
      + 'still legal for a mark or a diagram; a drawn plate standing in for a photograph is '
      + 'not, and it is what a run reaches for when nothing tells it where photographs come '
      + 'from.',
    problems: problems.slice(0, 30),
    ...(problems.length > 30 ? { omitted: problems.length - 30 } : {}),
    ...(notes.length > 0 ? { notes } : {}),
  };
}
