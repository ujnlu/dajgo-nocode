// Deterministic seed data, so the fast path never waits on a model round trip the way
// `forge fixtures` normally does (forge's own README lists this as a known gap: "the
// pack declares each entity's states; somebody has to write records plausible for the
// business"). This generates content, not just validates it — the honest limit is
// that "plausible for the business" is a semantic judgment this cannot make, so it
// aims only at forge's own structural gate (`fixtures --apply`'s PLACEHOLDER regex,
// closed-option values, one record per declared state, relationship coverage) and
// reports anything it could not safely fill rather than guessing at it. The richer,
// browser-driven `PLACEHOLDER_ENTITY_RECORD` check lives in `verify-generated-app.mjs`
// and is only reached by a browser QA pass this fast path deliberately skips.
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { resolveAppRoot } from './lib/app-root.mjs';
import { assetPaths } from './lib/assets.mjs';
import { parseForgeJson, runForge } from './lib/run-forge.mjs';
import { extractContract } from './render-app.mjs';
import { NEUTRAL_PHOTOS, photosFor as rawPhotosFor, recordPhotosFor } from './photo-library.mjs';
import { sampleFromPattern } from './lib/pattern-sample.mjs';
import { reconcileFixtureRelations } from './fixture-relation-coherence.mjs';
// 作用域维度用哪一列答,由那道门的词表说 —— 见 `tenantStampFor` 上面那段。
import { scopeDimensionField, tenantScopedGrantsDeclared } from './row-visibility.mjs';
import {
  derivationOf, isDerivedColumn, READ_TIME_DERIVATIONS, seedSkippedColumns, stripSeedDerivedValues,
} from './lib/derived-columns.mjs';
import { canonicalKindFor } from './archetype-map.mjs';

// The landing hero's photograph, held back from the records.
//
// `scaffold` bakes one page-level photograph into `view-registry.ts` (PAGE_HERO_PHOTO) and
// takes it from the *end* of the pool, so the records dealing from the front normally
// never reach it. "Normally" stopped being true the moment E1's contended-pool ceiling let
// two entities take three photographs each: six records over a six-photo pool is the whole
// pool, last id included, and the hero then showed the same dog as a catalogue card two
// bands below it.
//
// So the hero's id is removed from every pool this file deals from — one photograph
// reserved out of the tag, before the floors and the ceilings are computed against it.
// Cheaper than the alternative, which is teaching `pick` to skip an id and then teaching
// every count that depends on pool size about the hole it leaves.
let RESERVED_PHOTO = null;

export function reservePhoto(url) {
  const match = /\/(photo-[A-Za-z0-9_-]+)/u.exec(String(url ?? ''));
  RESERVED_PHOTO = match ? match[1] : null;
  return RESERVED_PHOTO;
}

function photosFor(...args) {
  const result = rawPhotosFor(...args);
  if (!RESERVED_PHOTO || !result?.photos?.length) return result;
  const photos = result.photos.filter(id => id !== RESERVED_PHOTO);
  // Never to zero: a pool of one whose only photograph is the hero's would leave every
  // record blank, and a blank image field renders as a broken tile. One shared picture
  // beats six missing ones.
  return photos.length > 0 ? { ...result, photos } : result;
}
import {
  IDENTITY_CAPACITY_CEILING,
  faqEntity, faqFieldSide, identityCapacity, identityValue, requiredFallbackValue, snapshotHead,
  vocabularyPattern, vocabularyValue,
  VOCABULARY_LANGUAGES,
} from './value-vocabulary.mjs';

const PLACEHOLDER = /^(?:demo|qa|sample|test|placeholder)[-_]|[-_]state[-_]\d+$/iu;
const CLOSED_TEXT_FALLBACK = '记录';

// Unsplash photo ids that resolve, checked with a real request rather than assumed.
// Deliberately generic and few: this list is a floor under "the image renders at all",
// not an attempt at art direction, and a longer list would only spread the same wrong
// assumption (that a stock photo can stand in for the record's own subject) over more
// pictures. `forge fixtures --apply`'s own guidance names images.unsplash.com and
// images.pexels.com as the two hosts it accepts.
// A per-entity starting offset, so two entities on one page do not walk the same photos
// in the same order. Measured: a landing page whose 照护承诺 and 服务区域 sections both
// showed the same three pictures, in the same sequence, one directly under the other —
// the repetition read as a bug even though each individual picture was fine. A stable
// string hash keeps it deterministic (the same entity gets the same photos on every run)
// without needing any state.
export const IMAGE_FIELD_TYPES = new Set(['image', 'photo', 'picture']);

// A lifecycle fixture has one record per declared state. That can be more records than
// the subject tag has photographs: ContentTask has seven states while the people tag its
// product resolves to has three photos. Cycling that pool is deterministic, but forge's
// fixture gate correctly rejects the result as an unfinished gallery.
//
// Preserve every subject match first, then fill only the shortage with the library's
// deliberately non-assertive textures. A texture says "placeholder" rather than claiming
// a coffee cup is a content task, and existing short runs remain byte-for-byte unchanged.
// If even subject + neutral cannot cover the run, returning the bounded pool is honest:
// the fixture gate will report the remaining shortage instead of this generator silently
// reaching into an unrelated industry's photographs.
export function photoPoolForCount(photos, count) {
  const pool = [...new Set(photos ?? [])];
  if (pool.length >= count) return pool;
  for (const photo of NEUTRAL_PHOTOS) {
    if (!pool.includes(photo)) pool.push(photo);
    if (pool.length >= count) break;
  }
  return pool;
}

function photoOffset(entity) {
  let hash = 0;
  for (const char of String(entity ?? '')) hash = (hash * 31 + char.codePointAt(0)) % 100003;
  return hash;
}

// Where each image field on one entity starts reading its pool. Two properties have to
// hold at once, and the shared cursor alone delivers only the first:
//
//   1. Consecutive entities drawing on one pool consume disjoint runs, so a repeat lands
//      a section away rather than directly below its first showing.
//   2. Two image fields on one *record* hold different photographs.
//
// The cursor was advanced by `(start + count) % photos.length`, which is `0` whenever the
// record count is a multiple of the pool size — measured on the furniture catalogue,
// where `Product` seeds 3 records from the 3-photo retail tag: `heroImage` took start 0,
// the cursor advanced to `3 % 3 === 0`, and `galleryImage` restarted the identical run.
// Both fields read the same URL on all three records and forge's fixtures gate failed it
// as "one value copied into two fields". `Lookbook.coverImage`/`styledPhoto` was the same
// arithmetic on the same pool. The dropped `slot` had been holding property 2 up on its
// own (offsets 0 and 1 into a 3-photo pool never collide), so the defect arrived with the
// cursor rather than being uncovered by it.
//
// A constant shift like `slot` is not enough to restore it: it cannot see *which*
// photographs a run actually yields, so two fields matching different-but-overlapping
// pools still collide wherever the pools share an id at the same offset. This compares
// the ids themselves, and keeps the cursor's value whenever it is already collision-free
// — which is every entity with a single image field, i.e. the case 98a2954 measured.
export function dealPhotoStarts(pools, count, photoCursor = new Map()) {
  const dealt = [];
  for (const photos of pools) {
    if (!photos?.length) {
      dealt.push({ photos: [], start: 0 });
      continue;
    }
    const poolKey = photos.join('|');
    const base = photoCursor.get(poolKey) ?? 0;
    const start = firstUncontestedStart(photos, base, count, dealt);
    // Not reduced mod `photos.length`: `pick` takes that modulo anyway, and a running
    // total keeps the *next* entity reading on from where this field stopped even when
    // the field had to step off the cursor to clear a collision.
    //
    // Carrying a set of photographs earlier entities already used was tried here and
    // removed: it changed no measured arrangement. When the pool still has room the cursor
    // alone already avoids the overlap; when it does not — nine records over six
    // photographs — every candidate collides and the set only re-derives the same
    // fewest-collision answer. Cross-entity repetition at that point is a supply fact, not
    // a dealing one; see `seedFloorFor`.
    photoCursor.set(poolKey, start + count);
    dealt.push({ photos, start });
  }
  return dealt.map(entry => entry.start);
}

// The cursor's own start first, then one step at a time around the pool. A pool with no
// alternative to offer — one photograph, or every rotation contested — falls back to the
// fewest-collision candidate, deterministically and with the lowest offset winning ties:
// two fields on a single-photo pool must repeat, and the honest answer is to repeat
// rather than to invent an id that 404s.
function firstUncontestedStart(photos, base, count, dealt) {
  let best = base;
  let fewest = Infinity;
  for (let step = 0; step < photos.length; step += 1) {
    const candidate = base + step;
    let collisions = 0;
    for (let index = 0; index < count; index += 1) {
      const id = photos[(candidate + index) % photos.length];
      for (const prior of dealt) {
        if (prior.photos.length > 0 && prior.photos[(prior.start + index) % prior.photos.length] === id) {
          collisions += 1;
        }
      }
    }
    if (collisions === 0) return candidate;
    if (collisions < fewest) {
      fewest = collisions;
      best = candidate;
    }
  }
  return best;
}

// `WorkOrder` -> `WO`, `ServiceTicket` -> `ST`, `invoice` -> `INV`. Initials when the
// name is CamelCase and carries at least two words, because that is the abbreviation a
// person would already use; the first three letters otherwise. Two entities can still
// land on the same prefix (`ServiceTask` and `ServiceTicket` are both `ST`), which is a
// cosmetic collision across two different lists and never a uniqueness failure: the
// validator's identity sets are per entity.
function autonumberPrefix(entityName) {
  const name = String(entityName ?? '').replace(/[^A-Za-z]/gu, '');
  if (!name) return 'NO';
  const initials = name.match(/[A-Z][a-z]*/gu) ?? [];
  if (initials.length >= 2) return initials.map(part => part[0]).join('').slice(0, 4).toUpperCase();
  return name.slice(0, 3).toUpperCase();
}

// The declared types a human-readable identity string is a legal value for. Anything
// else — a datetime, a number, a boolean, a relation — takes a value generated for its
// own type instead; see the identity branch in `planFixtures`.
const TEXTUAL_IDENTITY_TYPES = new Set([
  'text', 'string', 'longtext', 'richtext', 'textarea', 'markdown', 'email', 'url', 'phone',
]);

function isChineseLocale(locale) {
  return String(locale ?? '').split(/[-_]/u)[0].toLowerCase() === 'zh';
}

// Which vocabulary a product may be written in. `zh` and `en` are the two this generator
// holds; every other locale gets the language-free half (codes, times, colours) and the
// identity-anchored fallback for the rest, because a value in a language the product does
// not speak is wrong however plausible it reads — the half of the 佛跳墙 defect that had
// nothing to do with the industry.
export function vocabularyLanguage(locale) {
  const base = String(locale ?? '').split(/[-_]/u)[0].toLowerCase();
  // Whatever `value-vocabulary.mjs` holds a table for — not a list restated here. This
  // used to read `zh || en` while that file had grown pt and tr tables, so a pt-BR product
  // seeded 「Membro No. 1」 on every row with both tables sitting unused beside it.
  return VOCABULARY_LANGUAGES.includes(base) ? base : null;
}

// An identity that is a *code* when the field holding it is a code.
//
// The identity is chosen from the entity's label — `Patients / المرضى` is a person, so it
// gets a person's name — and then written into whatever field forge picked as the
// identity. On an entity whose first field is `patientId` (label `PMP ID`) that produced
// `patientId: "Mariam Saleh"`: a person's name in an id column, on every row, in the
// first column of every list. Measured on a 17-entity product; three of its entities are
// keyed by a reference number.
//
// The entity's own name is the prefix, so two entities cannot collide in a relation pool,
// and the counter keeps records distinct without inventing a date or a checksum that
// would read as meaning something. The *format* a particular product wants — `PMP` plus
// a date plus a serial, say — is stated in its request and nowhere in the contract, so
// that part is still the review's; what this fixes is handing an id field a name.
const IDENTITY_CODE_FIELD = /(?:^|[^a-z])(?:id|no|code|number|ref|reference|serial|sn)(?:[^a-z]|$)|编号|编码|代码|单号|工号|卡号|流水号/u;

// 声明了 `autonumberFormat` 的那一列,种子按**它自己**的形状生成。
//
// 之前这里只看实体名的首字母:一列声明了
// `{ prefix: "V", date: "YYYYMM", padding: 4, separator: "-" }` 的单号,种子写的是
// `VEN-0001`,而服务端新建一条写的是 `V-202609-0001` —— 同一列并排两种格式,读的人第一眼
// 就看得出这批数据不是这个系统产生的。更要紧的是第二层:`autonumberIdentity` 靠
// **前缀相同**才把已有的行数进序列,格式对不上时新建的那条从 1 重新开始,于是编号还会撞。
//
// 这里逐字照 `autonumber-format.ts` 的拼法来 —— 前缀与日期段用 `separator` 连接,末尾再
// 一个 `separator`,然后是补零的序号。两边任何一处改了,种子和运行时就又会分叉,所以这段
// 注释指名它。
export function autonumberIdentity(format, index, now = new Date()) {
  // 字符串模板（`"ETA-{YYYYMM}-{0000}"`）在这里会安静地退化成一个光的补零序号：
  // `format?.padding` 是 undefined、`format?.prefix` 也是，于是拼出来是 `0001`。
  // `derive` 的 `NOCODE_AUTONUMBER_FORMAT_NOT_AN_OBJECT` 已经在上游拦它，而这个函数是
  // 导出的、调用方不止一处，所以形状在这里也说一次。
  if (!format || typeof format !== 'object' || Array.isArray(format)) return null;
  const padding = Number.isInteger(format?.padding) ? format.padding : 4;
  if (padding < 1 || padding > 12) return null;
  if (format?.date && !['YYYYMMDD', 'YYYYMM', 'YYYY'].includes(format.date)) return null;
  const date = now.toISOString().slice(0, 10).replaceAll('-', '');
  const dateLength = format?.date === 'YYYY' ? 4 : format?.date === 'YYYYMM' ? 6 : 8;
  const separator = format?.separator ?? '';
  // 前缀自带分隔符时不再叠一个 —— 与 `autonumber-format.ts` 同一条规则，同一个理由：
  // `{ prefix: "REQ-", separator: "-" }` 曾把种子和运行时一起写成 `REQ--202609-0001`。
  const declaredPrefix = format?.prefix ?? '';
  const trimmedPrefix = separator && declaredPrefix.endsWith(separator)
    ? declaredPrefix.slice(0, -separator.length)
    : declaredPrefix;
  const parts = [trimmedPrefix, format?.date ? date.slice(0, dateLength) : ''].filter(Boolean);
  // 既没有前缀也没有日期段时,服务端给的是一个**光的补零序号**(`prefix` 拼出来是空串),
  // 而不是「没有格式」。这里跟着它 —— 早一版在这种形状上返回 null,于是种子退回
  // `REC-0003` 而运行时是 `0003`,又是同一列两种格式,只是换了个方向。
  const prefix = parts.length > 0 ? parts.join(separator) + separator : '';
  return `${prefix}${String(index + 1).padStart(padding, '0')}`;
}

function codeIdentity(entityName, index, identityField = null) {
  const declared = identityField?.autonumberFormat ?? identityField?.format ?? null;
  const formatted = declared ? autonumberIdentity(declared, index) : null;
  if (formatted) return formatted;
  const capitals = String(entityName ?? '').match(/[A-Z]/gu) ?? [];
  const prefix = capitals.length >= 2
    ? capitals.join('')
    : String(entityName ?? '').slice(0, 3).toUpperCase();
  return `${prefix || 'REC'}-${String(index + 1).padStart(4, '0')}`;
}

// The same argument as `IDENTITY_CODE_FIELD`, for the other field an analytics entity is
// keyed by. `identityValue` reads the *entity's* label, so 「宴会经营分析」 matched 宴会
// and every row of the banquet analytics table was identified as 周岁答谢宴 / 谢师宴 —
// under a column headed 统计周期. The entity's name carries the domain word; the identity
// field's own label is what says the row is a period, and a period is a period in every
// industry (the bar this file sets for reading a label at all).
//
// Deliberately narrow: bare 周期 is left out because a 保养周期 or a 回访周期 is a
// duration, not a reporting window, and only the spellings that cannot be one are here.
const IDENTITY_PERIOD_FIELD = /统计周期|统计期间|账期|期间|月份|季度|periodlabel|reportperiod|period_label/u;

function periodIdentity(index, zh) {
  const month = new Date();
  month.setDate(1);
  month.setMonth(month.getMonth() - index);
  const year = month.getFullYear();
  const number = month.getMonth() + 1;
  return zh ? `${year}年${number}月` : `${year}-${String(number).padStart(2, '0')}`;
}

// Exported beside `valueForField` and for the same reason: the identity is the most
// visible generated string in the product and its rules are not observable from
// `planFixtures`, which needs a scaffolded app and a forge round trip to say anything.
// What the two regexes above read. The name is offered twice -- as written and with its
// camel humps opened -- because they are ascii word-boundary matchers and lowercasing
// `plateNumber` yields `platenumber`, in which `number` has no boundary in front of it.
// The raw spelling stays in the haystack so the run-together forms the period matcher
// names on purpose (`periodlabel`, `reportperiod`) still match; adding the split form can
// only widen. Measured over the eight acceptance products: 6 of 80 identity fields matched
// as code before, 7 after -- and the one it gains is the only lever there is on a product
// whose locale has no vocabulary at all (`vocabularyLanguage('ko-KR')` is null, so every
// name family is empty and the label half of this haystack is Korean).
function identityShape(identityField) {
  const name = String(identityField?.name ?? '');
  const split = name.replace(/([a-z0-9])([A-Z])/gu, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/gu, '$1 $2');
  return `${identityField?.label ?? ''} ${name} ${split}`.toLowerCase();
}

export function identityFor(label, index, zh, language = zh ? 'zh' : null, identityField = null, entityName = '') {
  // 声明了格式的编号列,先走声明 —— 在标签匹配之前。
  //
  // `IDENTITY_CODE_FIELD` 认的是 id/no/code/number/编号 这一族词,而一列叫 `folioVenta`
  // (西语的「单号」)一个都不沾,于是主字段走到最后的兜底,种子写成 `VEN-0001`,
  // 而服务端新建那条按声明写成 `V-202609-0001`。同一列并排两种格式,而且 
  // `autonumberIdentity` 靠前缀相同才把已有行数进序列,前缀对不上时新建的从 1 重来。
  // 声明本身比任何标签词表都确定,所以它排在最前面。
  const declaredFormat = identityField?.autonumberFormat ?? null;
  if (declaredFormat) {
    const formatted = autonumberIdentity(declaredFormat, index);
    if (formatted) return formatted;
  }
  if (identityField && IDENTITY_CODE_FIELD.test(identityShape(identityField))) {
    return codeIdentity(entityName, index, identityField);
  }
  if (identityField && IDENTITY_PERIOD_FIELD.test(identityShape(identityField))) {
    return periodIdentity(index, zh);
  }
  // The *unwidened* haystack for the name lookup below. `identityShape` opens camel humps
  // so an ascii word-boundary matcher can see them, which is right for the two regexes and
  // wrong here: `identityValue` seeds its offset off the string it is handed, so widening
  // it would silently deal every entity a different name than the run before.
  const shape = `${identityField?.label ?? ''} ${identityField?.name ?? ''}`.toLowerCase();
  // The identity field's own label, before the entity's — the same order the two branches
  // above already read them in, generalized from "is it a code / a period" to "what is it".
  //
  // `identityValue` reads the entity label, and an entity label carries the *domain* while
  // the identity field carries the *subject*: 销售业绩分析 matched 分析 and handed
  // `staffName` — a column headed 销售员 — the value 「2026年Q3 销售业绩」, a report title
  // where a person's name belongs. The field says 员工姓名 and that is the more specific
  // fact of the two. Falls through to the entity label whenever the field's own words match
  // nothing, which is the ordinary case (`name`, `title`, `subject` name no family).
  // The field-shape match seeds its offset off the *entity* label as well as the shape:
  // two entities both keyed by 「Nome completo」 (a Member and a Novo convertido, a Barber
  // and a Client) would otherwise open on the same name and read as one table copied twice
  // — measured, both lists led with the same person. The shape alone still decides the
  // family; only where in the family this entity starts now differs per entity.
  const named = language
    ? identityValue(shape, index, language, `${label} ${shape}`) ?? identityValue(label, index, language)
    : undefined;
  const value = named ?? (zh ? `${label}${index + 1}号` : `${label} No. ${index + 1}`);
  if (PLACEHOLDER.test(value)) {
    // Only reachable for a pack whose own label happens to start with one of the
    // guarded words (english "test"/"sample" as a real business noun) — fall back to
    // a word the regex cannot match rather than fail the whole entity over it.
    return zh ? `${label}条目${index + 1}` : `${label} Entry ${index + 1}`;
  }
  return value;
}

// A generic-text fallback must clear two structural checks in forge's own
// `fixture-integrity.mjs` (`echoesLabel`, and the same-value-in-two-columns pairing
// loop): it must not start with the field's own label followed only by digits, and it
// must not collide with another field's value on the same record. Anchoring every
// fallback in the record's own already-generated identity value satisfies both by
// construction — the identity never equals or starts any field's label.
//
// What follows the identity used to be the field's English `name`, chosen because it is
// unique per entity and cannot be the label. In a Chinese product that ships columns
// reading 菜品1号-mnemonicCode and 菜品1号-category: unique, structurally valid, and
// visibly not data. The field's own `label` is the word a reader of that column expects,
// and `echoesLabel` only fires on a value that *starts* with the label — this one starts
// with the identity, so the label is safe in the tail position, where the `name` was
// never needed for safety, only for uniqueness. `readableNames` restores that uniqueness
// guarantee: on the rare entity that declares the same label twice, both of those fields
// keep the `name`, because two identical labels would put one string in two columns.
// Exported for the test that reproduces a real defect: this is where a field's value is
// decided, and the two rules it now carries — Chinese values only in a Chinese product,
// and no domain-shaped value behind a domain-neutral label — are not observable from
// `planFixtures`, which needs a scaffolded app and a forge round trip to say anything.
// Where a date field lands, as a shift from today, and the one rule that has to hold
// between two of them on the same record: a range ends after it starts.
//
// Every date used to be placed from its own label and its own `slot` and nothing else, and
// `slot` walks each further date of an entity *backwards* — which is fine for two unrelated
// dates and wrong for a pair. Measured on a delivered 自由潜 site: `出发日期` took slot 0 and
// `返程日期` slot 1, so all three departures returned eleven days before they left, and the
// booking page showed a calendar entry on 8/26 beside 「返程日期 2026/8/15」. No gate looked
// across two fields of one record, so nothing caught a contradiction a visitor sees at a
// glance.
//
// The repair is to place an end *from its own start* rather than from its slot: same base,
// plus a positive duration. That keeps the pair inside one temporal band — a range on a
// finished record stays in the past, a range on an upcoming one stays ahead — which placing
// ends in a fixed forward band would not, and it makes the ordering hold by construction
// instead of by arithmetic that happens to come out right.
//
// A `date` range is measured in days and a `datetime` range in hours, because that is what
// the two kinds of range are: 出发/返程 spans days, 开始时间/结束时间 spans a shift. Both
// durations are strictly positive, so `end > start` is a property of the formula and not of
// the numbers it happens to produce.
//
// `rangeStart` is attached in `planFixtures` (see `dateRangePairs`) and carries the partner
// field's own label and slot, which is all `dateShift` needs to recompute where the start
// landed. A lone end field with no partner keeps the ordinary placement — there is nothing
// for it to be inconsistent with.
// 生日 followed by an event noun is not a date of birth. A banquet console declares
// 生日宴 beside 婚宴 / 寿宴 / 升学宴 — how many birthday banquets a salesperson booked —
// and one scrape row typed it `date`, so this seeded the 24-to-60-years-back band and the
// column printed a date of birth. The review recorded it as 「"生日宴"列实际展示出生日期」.
// `prd-payload` now refuses that declared type as well (`NOT_A_MOMENT`), and both halves
// are kept: a pack can declare the same field by hand, and this is the half that decides
// what goes *in* it. 生日提醒 / 生日月份 keep the band — the exclusion is event nouns only.
// `期` 和 `程` 是同一条排除的另一半，而且是更贵的那一半：`发`**`生日`**`期` 里的「生日」
// 是「发生」的尾字接上「日期」的首字，一次子串碰撞。实测代价——一份人员成本台账把
// `发生日期` 判成出生日期，于是四条费用明细被播到 2002、1995、1988、1981 年；`openingMonth`
// 于是把首页开在 1981 年 3 月，那个月一条记录都没有，四张指标瓦片全印 ¥0.00，构成卡因为
// 不足两项直接不画。整页是空的，而每一道静态门都是绿的。
//
// 语料标定：416 个包里这条正则只命中 4 个不同字段（出生日期、出生年份、入职日期、生日），
// 四条都对，加上这两个字符一条都不掉——误判只长在派生出来的域里，因为语料里的作者不会
// 把「发生日期」写进一个包。
const BIRTH_DATE = /出生|生日(?!宴|会|派对|蛋糕|套餐|活动|礼|期|程)|birth(?!day\s*(?:party|event))|dob|nascimento|nacimiento|naissance|geburt|nascita|doğum|dogum|生年月日|생년월일|誕生日/u;
// The record whose date of birth is decades further back than anybody else's. Narrow on
// purpose: 老人 / 长者 / 居民 / 院民 name the person, and a 老年活动 or a 敬老院合同 is a
// record *about* them rather than one of them — which is why the entity's label decides
// and the field's does not.
const ELDER_SUBJECT = /老人|长者|長者|院民|养老院居民|resident|elder(?:ly)?|senior/iu;
// 入职 was in the band above, and the comment above counted it among the four fields the
// regex hits and called all four correct. It is not: 24-to-60 years back is a lifetime, and
// a roster whose every employee joined between 1966 and 2002 is not a roster. Measured on a
// delivered HR console, where it landed on the first column of 员工档案 — and on rows the
// same record says are 待入职, so the acceptance review read a person who has not started
// yet and joined in 1974: 「示例数据严重失真：1966–2002 年入职日期」.
//
// Its own band because it is its own fact. Tenure is 0-to-12 years, which is what a company
// staffed by people is, and the same `% 53` day walk keeps two colleagues off one date. The
// corpus hits one field (入职日期) and the derived domains that state one; nothing else moves.
const TENURE_DATE = /入职|到岗|转正|\bhire[ds]?\b|\bhiring\s*date\b|\bjoined?\b|\bonboard/iu;
const EXPIRY_DATE = /到期|有效期|截止|失效|expiry|expires|expiration|due|valid.?until|deadline/u;
// A third family, and the last one that clears the same bar the two above set: a date
// somebody *booked* has not happened yet.
//
// 预约日期, 手术日期 scheduledDate, 预计到港, 计划开工, 面试时间, 开庭时间 — 75 fields
// across the 416 packs once `EXPIRY_DATE` has taken the `dueDate` half, spread over 33
// distinct labels, and not one of them reads as a record of something past. Seeded into
// the recent past like everything else, a clinic showed appointments it had already
// missed and a port showed vessels due to arrive last week.
//
// The negative half is doing real work: 最近预订 `lastBookingAt` is a booking and is the
// most recent *past* one, which is the one shape in this family that runs the other way.
const SCHEDULED_DATE = /预约|预订|预定|预计|计划|排期|档期|到店|开席|scheduled|booked|planned|appointment|reservation|\betd?a?\b/iu;
const ALREADY_HAPPENED = /最近|上次|上一次|最后|last|previous|recent/iu;

// The same question asked of the record rather than of the field, because on the entities
// this is about the field cannot answer it.
//
// `开始时间` / `startAt` says a range opens; it does not say when. So an `Appointment`
// declaring 预约日期 + startAt + endAt got its date from the future family and its own
// start and end from the past one -- one record, two temporal bands, and a reviewer read
// it off the screen as 「appointmentDate 显示9月，但实际 startAt 是8月」. An
// `AvailabilitySlot`, whose whole purpose is a moment somebody can still book, has no
// scheduled-sounding field at all and seeded every opening into last week: 「可预约时段
// 已经早于当前日期」. Both were the default recent-past band, correctly applied to a
// record it is wrong for.
//
// Read off the entity's own words, and narrowly. Calibrated over the 416 packs: this
// moves a date on 24 entities and every one of them is a record about a moment that has
// not happened yet -- 可预约时段, 订座申请, 探视预约, 坞期, 出行日期, 排练日程, 期望试驾日期.
// The wider draft that also read `session` and `shift` reached 33 and pulled in
// `ShiftHandover(交班记录)` and `ChargingSession(充电会话)`, which are logs of something
// past; `PAST_LOG_ENTITY` is what keeps a 记录 out even when its label also says 排班.
const SCHEDULED_ENTITY = /预约|预订|预定|订座|排班|排期|档期|时段|坞期|appointment|booking|reservation|slot|availability|schedule|itinerary/iu;
const PAST_LOG_ENTITY = /记录|日志|历史|handover|交班|history|audit/iu;
// What stays in the past even on a record about the future: a row is created and updated
// before it is looked at, never after. Without this, `Appointment.createdAt` would be
// stamped next week on a booking made today.
const AUDIT_DATE = /创建|更新|修改|登记|提交|录入|操作|created|updated|modified|logged|recorded|submitted|registered/iu;

function scheduledRecord(field) {
  return SCHEDULED_ENTITY.test(`${field?.ownerLabel ?? ''} ${field?.ownerEntity ?? ''}`)
    && !PAST_LOG_ENTITY.test(`${field?.ownerLabel ?? ''} ${field?.ownerEntity ?? ''}`);
}

// Which way `slot` walks, and how far.
//
// `slot` exists to keep two date fields on one record off the same value, and it used to
// do that by putting each further field 11 days *further into the past*. That is an
// ordering, and it is the reverse of the only ordering the contract states. Read off a
// delivered banquet console, one 收款记录 row: 收款时间 today, 就餐时间 twelve days before
// it, 宴会日期 ten days before that, 签约日期 eleven before that — the deposit collected,
// then the meal eaten, then the banquet held, then the contract signed, each in turn
// earlier than the last. The reviewer read it as 「就餐时间早于收款时间/宴会日期」.
//
// Declaration order is the signal, and it is the one `dateRangePairs` below already
// calls strong for exactly this reason: a contract writes 收款时间 then 就餐时间, 开始
// then 结束. So the walk runs *forward* through the slots, and the record is anchored far
// enough back that the last slot still lands on or before today. The span is measured,
// not chosen: the most same-kind date fields any one entity declares is 3 across the 416
// packs and 5 on the PRD-derived contract above, so five steps is the anchor. Past that
// the walk folds back the other way rather than crossing into the future, which keeps a
// sixth and seventh date field distinct without shipping a 已付款 dated next week.
//
// What this does not claim is that declaration order *is* causal order. It is not
// derivable from a label — 就餐时间 is ahead of 收款时间 on a deposit and behind it on a
// history page, same field name, same type. This only stops the generator manufacturing
// the opposite of the one order the document does state.
const DATE_SLOT_STEP_DAYS = 3;
const DATE_SLOTS_MAX = 5;
const DATE_SLOT_SPAN_DAYS = DATE_SLOTS_MAX * DATE_SLOT_STEP_DAYS;

function slotWalk(slot) {
  return slot <= DATE_SLOTS_MAX
    ? slot * DATE_SLOT_STEP_DAYS
    : -(slot - DATE_SLOTS_MAX) * DATE_SLOT_STEP_DAYS;
}
export const RANGE_START_DATE = /开始|起始|起飞|出发|启程|入住|签到|生效|开课|开工|开赛|上映|start|begin|from|depart|check.?in|onset/u;
export const RANGE_END_DATE = /结束|终止|返程|回程|归来|离店|退房|完成|结课|收工|闭幕|截止时间|end|finish|return|complete|check.?out|until/u;

// What time of day a `datetime` lands on, and how long a range of them lasts.
//
// Neither used to be decided at all. The time of day was `new Date()` offset by a whole
// number of hours, so every generated instant carried the minute and second of the build
// clock and its hour was 「when the generator happened to run」: a barbershop scaffolded at
// 14:11 shipped every appointment at :11 past, and an acceptance review of it read
// 「部分时段横跨数小时，周六排班出现 21:00-07:00」. Reproduced here before it was touched,
// on an `AvailabilitySlot` with 开始时间/结束时间:
//
//     开始时间 2026-09-05 14:11   结束时间 2026-09-05 20:11     (6 hours)
//     开始时间 2026-09-06 15:11   结束时间 2026-09-07 02:11     (11 hours, crosses midnight)
//     开始时间 2026-09-08 17:11   结束时间 2026-09-09 02:11     (9 hours, crosses midnight)
//
// Two separate causes with one symptom. The span was `1 + ((index + slot) * 5) % 12`
// *hours*, which is a duration nothing in the domain asked for — an appointment is not
// six hours long — and nothing bounded it against the start, so a late start ran into the
// next day. And the start itself was the wall clock, which is why the same contract
// scaffolded twice produces two different products.
//
// So a datetime is placed on the business day rather than offset from now: an opening hour
// off a half-hour ladder, minutes and seconds zeroed, and the ladder shortened by the span
// so a range that starts late still closes before the business does. `end > start` and
// `end` on the same calendar day are both properties of the arithmetic now, not of the
// numbers it happens to produce.
const DAY_OPENS_AT = 9;
const DAY_CLOSES_AT = 19;
// The one duration a label can actually distinguish. A 排班 is a working day and a 预约 is
// an hour, and shipping either as the other is visibly wrong; everything else in between
// is a guess, so the rest of the file's datetimes take the appointment-shaped ladder.
const SHIFT_ENTITY = /排班|班次|值班|轮班|\bshifts?\b|\broster\b|\bduty\b/iu;

function spanMinutes(field, index, slot) {
  const owner = `${field?.ownerLabel ?? ''} ${field?.ownerEntity ?? ''}`;
  if (SHIFT_ENTITY.test(owner)) return 8 * 60;
  return [30, 45, 60, 90, 120][(index + slot) % 5];
}

// A start on the half hour, late enough to be open and early enough to still close.
function businessClock(index, slot, minutes) {
  const opens = DAY_OPENS_AT * 60;
  const rungs = Math.max(1, Math.floor((DAY_CLOSES_AT * 60 - minutes - opens) / 30) + 1);
  const at = opens + ((index * 3 + slot * 5) % rungs) * 30;
  return { hour: Math.floor(at / 60), minute: at % 60 };
}

// Exported for the suite: the birth band is decided here and a test that could only reach
// it through a whole seeded plan would be asserting the plan, not the rule.
// 日期这一族的行号。
//
// 和数值列是同一个毛病、同一条判据:`days: -SPAN - index + slotWalk(slot)` 让六条记录的创建
// 日期刚好每隔一天(看板上隔行取样就是每隔两天)。`dateShiftAt` 里每一支 —— 出生、入职、到期、
// 预约的钟点、区间的时长 —— 都是 `index` 的算术,所以只要在入口把行号打散一次,下面全部跟着
// 不规则,不必逐支去改。
//
// 池子比常见的种子行数(4–16)宽得多,这是关键:池子若只有行数那么宽,打散出来的仍旧是
// {0…N-1} 这个集合,排序之后照样是一条步长为 1 的等差数列 —— 那条 note 是**排序之后**才看
// 步长的,单纯重排骗不过它,也骗不过读者。45 天让十二行的间距长得各不相同,又不至于把
// 「最近发生的事」推到半年前。
//
// 边界一条都没动:行号只往前推,`slotWalk` 最多往后推 `DATE_SLOT_SPAN_DAYS` 天,所以「最后
// 一个槽位仍落在今天或今天以前」照旧成立;区间两端共用同一个行号,end 仍旧在 start 之后。
const DATE_ROWS = 45;
function dateRow(index) {
  return fixtureShuffle(index % DATE_ROWS, DATE_ROWS, SHUFFLE_DATE);
}

export function dateShift(field, index, slot, type) {
  return dateShiftAt(field, dateRow(index), slot, type);
}

function dateShiftAt(field, index, slot, type) {
  const when = `${field?.label ?? ''} ${field?.name ?? ''}`.toLowerCase();
  const start = field?.rangeStart;
  if (start) {
    // The owner travels with the recursion. Without it the start was recomputed as a
    // field belonging to no entity, so a range on a scheduled record resolved its start
    // in the past band and then placed the end a few hours after it -- the pair stayed
    // internally consistent and the whole pair sat in the wrong band.
    // `dateShiftAt` 而不是 `dateShift`:行号在入口已经打散过一次了,再打一次两端就不再是
    // 同一行,区间会当场散架。
    const base = dateShiftAt({
      label: start.label,
      name: start.name,
      ownerEntity: field?.ownerEntity,
      ownerLabel: field?.ownerLabel,
    }, index, start.slot ?? 0, type);
    // Strictly positive, varied so three records are not three identical spans — and off
    // the ladder every other dated field stands on, which is the part that was missing.
    //
    // The span was `1 + ((index + slot) * 5) % 12`: a free sweep through a 12-day window,
    // while every non-range dated field sits at `slotWalk(slot)` — a multiple of
    // `DATE_SLOT_STEP_DAYS` off the same per-index baseline. A sweep across fixed positions
    // lands on one of them, and it does so *systematically* rather than by luck: the window
    // is 12 wide and the gap is constant in `index`, so the end coincides with a named
    // neighbour once every twelve records, forever. Measured on a scaffolded project
    // console: `Milestone.endDate` equalled `Milestone.targetDate` on 1 of 8 records and 2
    // of 16 — the same 12%, with the count the only thing that changed, and
    // `fixture-quality` reports it as `one value copied into two fields` the moment the
    // sample is large enough to show it twice. The generator was not copying anything; two
    // walkers crossed.
    //
    // So the span steps in threes off a `+1`: 1, 4, 7 or 10 days. Every plain dated field is
    // ≡ 0 (mod `DATE_SLOT_STEP_DAYS`) from the baseline and a range end is now ≡ 1, so the
    // two can no longer be equal by construction rather than by a wider window. Four spans
    // rather than twelve is the cost, and a 1/4/7/10-day range still reads as four different
    // ranges.
    if (type === 'date') {
      const spans = 1 + DATE_SLOT_STEP_DAYS * (((index + slot) * 5) % 4);
      return { ...base, days: base.days + spans };
    }
    // The end keeps the start's day and takes the start's own clock plus the span, so the
    // pair is one appointment on one afternoon rather than two independent draws.
    const minutes = spanMinutes(field, index, slot);
    const from = base.clock.hour * 60 + base.clock.minute + minutes;
    return { ...base, clock: { hour: Math.floor(from / 60), minute: from % 60 } };
  }
  const clock = businessClock(index, slot, spanMinutes(field, index, slot));
  const hours = -index - slot * 13;
  if (BIRTH_DATE.test(when)) {
    // 24 to 60 years back, and a real day rather than today's day-of-year in an
    // earlier year, so two people are not all born on the same date.
    //
    // …except where the record says who it is about. An 老人档案 roster came back with
    // 出生日期 1974–2002 beside its 护理等级 column — a 24-year-old resident of a care
    // home, on the page whose whole subject is that they are not. The band is the one
    // thing a date rule can know here, and the owner's own label is what says which band:
    // 65 to 95 for a resident, unchanged for everybody else.
    const elderly = ELDER_SUBJECT.test(`${field?.ownerLabel ?? ''} ${field?.ownerEntity ?? ''}`);
    return {
      years: elderly
        ? -(65 + ((index + slot) * 7) % 31)
        : -(24 + ((index + slot) * 7) % 37),
      days: -(((index + slot) * 53) % 365),
      hours,
      clock,
    };
  }
  if (TENURE_DATE.test(when)) {
    // Never today, and never a decade of it. The floor is a month rather than zero because
    // the first record of a roster is a colleague, not somebody who joined this morning; the
    // ceiling is twelve years, which is a long tenure rather than a lifetime.
    return {
      years: -(((index + slot) * 5) % 12),
      days: -(30 + ((index + slot) * 97) % 335),
      hours,
      clock,
    };
  }
  if (EXPIRY_DATE.test(when)) return { years: 0, days: 30 + index + slot * 11, hours, clock };
  const ahead = { years: 0, days: 7 + index + slot * DATE_SLOT_STEP_DAYS, hours: -hours, clock };
  if (SCHEDULED_DATE.test(when) && !ALREADY_HAPPENED.test(when)) return ahead;
  // The record says what the field does not. See `SCHEDULED_ENTITY`.
  if (scheduledRecord(field) && !AUDIT_DATE.test(when) && !ALREADY_HAPPENED.test(when)) return ahead;
  return { years: 0, days: -DATE_SLOT_SPAN_DAYS - index + slotWalk(slot), hours, clock };
}

// Which date fields form a range, and which start each end closes.
//
// Declaration order is the signal, and it is a strong one: a contract that declares both
// writes 出发日期 then 返程日期, 开始时间 then 结束时间, `startDate` then `endDate`. Each end is
// paired with the nearest *preceding* unclaimed start of the same kind, so an entity holding
// two ranges (签到/签退 then 开课/结课) pairs them the way it declared them rather than
// crossing them. Kind matters because a `date` and a `datetime` are not two halves of one
// range, and pairing them would make one of them recompute the other in the wrong unit.
//
// An end with no start before it looks forward once, for the contract that declares
// 结束日期 first; an end with no start at all is left alone.
export function dateRangePairs(fields, slots) {
  const dateKind = field => {
    const type = String(field?.type ?? '').toLowerCase();
    return ['date', 'datetime', 'timestamp'].includes(type) ? (type === 'date' ? 'date' : 'time') : null;
  };
  const dated = (fields ?? []).map(field => ({ field, kind: dateKind(field) })).filter(entry => entry.kind);
  const wordsOf = field => `${field?.label ?? ''} ${field?.name ?? ''}`.toLowerCase();
  const pairs = new Map();
  const claimed = new Set();
  for (const [at, entry] of dated.entries()) {
    if (!RANGE_END_DATE.test(wordsOf(entry.field))) continue;
    const candidates = [
      ...dated.slice(0, at).reverse(),
      ...dated.slice(at + 1),
    ];
    const start = candidates.find(other => other.kind === entry.kind
      && !claimed.has(other.field.name)
      && RANGE_START_DATE.test(wordsOf(other.field))
      && !RANGE_END_DATE.test(wordsOf(other.field)));
    if (!start) continue;
    claimed.add(start.field.name);
    pairs.set(entry.field.name, {
      label: start.field.label ?? '',
      name: start.field.name ?? '',
      slot: slots?.get(start.field.name) ?? 0,
    });
  }
  return pairs;
}

// The range a number is allowed to take, read off the field itself, or `null` when the
// field says nothing and the generic formula is as good an answer as any.
//
// Three sources, most-specific first, because a stated range is a fact and a family is a
// guess:
//
//  1. A range the contract declares — `min`/`max` on the field.
//  2. A range written into the label or the name: `评分（1-5 星）`, `Score (0-100)`,
//     `满意度 1~10`. Products write the scale down next to the field far more often than
//     they declare it, and a label that states its own range is the least ambiguous signal
//     in the whole contract.
//  3. A family the label names. Only two, and both are ranges rather than industries: a
//     rating is 1..5 wherever it is written (a five-star scale is not a Chinese or a
//     medical convention), and a countable remainder — 名额, 库存, 座位, seats, stock — is a
//     small whole number rather than a decade ladder. `10 * (index + 1)` is fine for an
//     unlabelled quantity and reads as arithmetic when the column is 剩余名额: 10, 20, 30
//     down a departure list is not what a seat count does.
//
// Deliberately not here: a unit in the label (`最大下潜深度（米）`) is not a range. 10, 20 and
// 30 metres are three real depths, and inventing a bound for a field whose only signal is
// its unit would replace a plausible number with a differently-arbitrary one.
//
// `step` is coprime with a 5- and a 100-wide span so consecutive records walk the range
// rather than repeating on it, and `slot` still separates two scaled fields on one record.
const DECLARED_RANGE = /(?:^|[^0-9])([0-9]{1,4})\s*(?:-|–|—|~|～|to|至)\s*([0-9]{1,4})(?:[^0-9]|$)/u;
const RATING_FIELD = /评分|评级|星级|打分|满意度|得分|\brating\b|\bstars?\b|\bscore\b/iu;
const PERCENT_FIELD = /百分比|完成率|占比|比率|达成率|\bpercent(?:age)?\b/iu;
const COUNT_FIELD = /名额|余位|库存|存量|座位|人数|席位|剩余数量|\bseats?\b|\bstock\b|\bquota\b|\bcapacity\b|\bvacanc/iu;
// A points column, which the three families above all miss for the same reason: `\bscore\b`
// is a word boundary and a field name is one word. `professionalScore`, `healthScore`,
// `fitScore` — the contract says what the column is, in the half of the haystack the regex
// could not read, so every one of them fell to the unbounded ladder.
//
// Measured on a delivered HR console. `InterviewFeedback` declares 专业能力 / 沟通能力 /
// 文化匹配 / 学习能力 as `professionalScore`, `communicationScore`, `cultureScore` and
// `learningScore`, and the seed put 110 to 161 in them: the acceptance review read
// 「110–161 的面试评分」 as data that could not be from this business.
//
// 60-100 rather than the 1-5 above, and the two are not the same family. `RATING_FIELD` is a
// five-star scale written as one (评分/星级/满意度); a `…Score` is points, and the corpus
// says so — the 15 fields this newly reaches are 客户健康分, 匹配分, 征信分, 综合表现分,
// 满分, 平均分. None of those is five stars and every one of them is a number out of a
// hundred-ish. The floor is 60 because a scorecard of 3s reads as broken rather than as
// harsh; the point is the bound, and what made 161 unreadable is that no scale contains it.
const POINTS_FIELD = /[a-z](?:Score|Rating|Stars|Points)\b/u;
// Days, and only days. A `duration` in minutes is fine on the ordinary ladder — 10 to 160
// minutes are all real durations — and it is a count of *days* that the ladder makes absurd:
// the same HR console seeded 请假天数 10, 20, 30 … 160, so its leave queue asked for
// twenty-two working weeks off, sixteen times. The corpus hits 4 fields (天数, 连续天数,
// Retention Days, 保留天数) and every one of them is a small whole number of days.
const DAY_COUNT_FIELD = /天数|工期|\bdays?\b|\bnights?\b/iu;

// ---------------------------------------------------------------------------------------
// 两条形状判据,和它们各自的出口。
//
// (1) **等差**。`fixture-integrity.mjs` 早就认得这个形状 ——「a numeric column was counted,
//     not chosen」:排序之后步长恒定。它是 report-only,而生成器照样在发。实测一份宴会产品:
//     销售排行榜的 `订单数` 15/35/55/75/95/115、`排名` 17/37/57/77/97/117,服务任务看板的
//     `排序` 10/30/50/70/90/110、`创建日期` 每隔两天一条。每一个取值都合法,没有一个是关于它
//     所在那一行的 —— 生成器在数数,不在选值。
//
//     判据是**恒定步长**,不是「区间窄」:一家咖啡馆的价格真的可能都落在 22–39,一份每天一条
//     的日志日期真的可能是连续的,那是事实不是缺陷。要拦的是「六条业务记录的订单数刚好每隔
//     二十,创建时间刚好每隔两天」。
//
//     出口:值仍然只落在声明的区间里 —— 打散的是次序与间距,不是边界。`min`/`max`、守恒上限、
//     折扣与整体/部分的算术关系全部照旧成立,因为下面这一条只在**位置**上作用,不在值域上。
//
// (2) **整列同值**。`性别` 一列六张卡全是「男」。成因不在取值公式本身 —— 计划里 `gender`
//     是男/女交替的 —— 而在它和状态列**同周期**:装配循环按 `states[i % cycle]` 写状态,闭集
//     列按 `options[(i + slot) % n]` 取值,`n | cycle` 时任何按状态分组的看板里一整列都落在
//     同一个选项上,列表页按状态筛出来的那一半同理。
//
//     出口在声明这一头,不在这里:只声明了一个选项的列仍旧整列同值(「产品只服务一种客群」
//     是真的),`blankByDeclaredDefault` 的列仍旧缺席。`decorrelatedRow` 只**重排**行号,不新增
//     也不删除任何一个选项,所以「该同值的仍然同值」是结构上成立的,不是靠一条豁免名单。
//
// 两条都不许用 `Math.random()`:夹具必须逐次可重放,同一份 payload 跑两次要逐字节相同。
// ---------------------------------------------------------------------------------------

// 一个 [0, size) 上的确定性双射。
//
// 旧公式算出来的那个**位置**照旧算 —— 它保证了同一行两列不相等(`slot` 按互质步长错开)和
// 同一列各行不相等(位置在一个整周期上行走)。双射一条都不改变,只把「位置 0,1,2,3…」映成一串
// 无规律的位置,于是取值的**集合**不再是等差数列。这是「不规则」与「可复现」唯一能同时成立的
// 写法:同一组 (position, size, seed) 永远给出同一个数。
//
// 实现是四轮 Feistel 加 cycle walking:域宽取不小于 size 的、指数为偶数的 2 的幂(Feistel 在
// 这样的域上天然是双射),落在 [size, 域宽) 的就沿着置换再走一步,双射性因此收窄到 [0, size)。
// 一定走得回来 —— 起点自己就在 [0,size) 里,最坏是沿着它所在的那个环绕一圈回到起点。
export function fixtureShuffle(position, size, seed = 0) {
  if (!Number.isSafeInteger(size) || size <= 1) return 0;
  const at = ((Math.trunc(position) % size) + size) % size;
  // 两个元素上只有恒等和对换两种置换,取哪一个都不改变任何判据,省掉一轮 Feistel。
  if (size === 2) return at;
  let half = 1;
  while (1 << (half * 2) < size) half += 1;
  const domain = 1 << (half * 2);
  const mask = (1 << half) - 1;
  let x = at;
  for (let walk = 0; walk < domain; walk += 1) {
    let left = (x >>> half) & mask;
    let right = x & mask;
    for (let round = 0; round < 4; round += 1) {
      const mixed = (left ^ (shuffleRound(right, round, seed) & mask)) & mask;
      left = right;
      right = mixed;
    }
    x = ((left << half) | right) >>> 0;
    if (x < size) return x;
  }
  return at;
}

function shuffleRound(value, round, seed) {
  const h = Math.imul(
    (value ^ Math.imul(round + 1, 0x9e3779b1) ^ Math.imul(seed + 1, 0x85ebca6b)) >>> 0,
    0x2545f491,
  ) >>> 0;
  return (h ^ (h >>> 13)) >>> 0;
}

// 每一族取值用自己的盐,两列不同族的数不会因为共用一个置换而并排走。盐**不带字段身份**:
// 折扣列要按基数列的槽位把基数重算一遍(`moneyAt`)、部分要把整体重算一遍(`baseCountField`)、
// 守恒列要把上限列重算一遍 —— 这三处重算都必须落回被算那一列自己的值,盐一旦跟着字段走就分叉。
const SHUFFLE_SCALE = 11;
const SHUFFLE_PERCENT = 23;
const SHUFFLE_RATING = 37;
const SHUFFLE_PLAIN = 53;
const SHUFFLE_MONEY = 71;
const SHUFFLE_DATE = 89;
const SHUFFLE_BOUNDS = 113;
const SHUFFLE_RANK = 101;

// 闭集列(声明的 options、只有几个取值的词表池、只有几条记录的关系池、布尔)的行号:按状态
// 轮转把行「转置」一次。
//
// 判据是算出来的,不是估出来的。装配循环写的是 `states[i % cycle]`,所以同一个状态组里的行号
// 是 g、g+cycle、g+2·cycle…,而一个闭集列的取值是 `(行号 + slot) % size` —— 这一组里恒为同一
// 个值,**当且仅当** `size | cycle`。`性别` 是 size 2、状态轮转 4,所以每一块看板、每一次按
// 状态筛选,整整一列都是「男」。不满足这条的列一个字节都不动,改动面因此正好落在会撞的那些列上。
//
// 转置之后同一组里的行拿到的是连续的号,组内一定在走动。剩下的只有「整份名单通读起来」这一头:
// 相邻两行落在相邻两组,行号相差 `height`,所以通读的取值差是 `height % size` —— 它为 0 时整份
// 名单会变成「前一半全 false、后一半全 true」,组内是对的,通读成了另一种机械。为 0 时(且只在
// 为 0 时)把组内位置按组号扭一格,通读的差就变成 `(height + 1) % size ≠ 0`;对固定的组,扭转
// 仍是组内位置的一个置换,组内走动那条保证一个字没动。
//
// 单射(组号与组内位置一一还原),`rows` 是 `cycle` 的倍数时更是 [0,rows) 上的置换 —— 取值的
// 多重集与改之前逐个相同,所以覆盖率一个都没少;这也是「有些列整列同值是对的」那条出口成立的
// 理由:只声明了一个选项(size 1)的列走不进这个分支,由声明说了算,不由这里说了算。
function decorrelatedRow(index, cycle, rows, size) {
  if (!(cycle > 1) || !(size > 1) || cycle % size !== 0 || !(rows > cycle)) return index;
  const height = Math.ceil(rows / cycle);
  const group = index % cycle;
  const twist = height % size === 0 ? group : 0;
  return group * height + ((Math.floor(index / cycle) + twist) % height);
}

// 一列叫「排名」的,取值只能是 1…N 的一个排列。
//
// 六行的排行榜印着 17/37/57/77/97/117 —— 一个都不是名次。这一族与其他数值列不同:它的值域是
// **行数**本身,不是任何声明出来的区间,所以它不走 `numericScale`,也不接受打散之后的任意值;
// 它要的是 1…N 的一个排列,而 `fixtureShuffle` 给的正好是这个。
//
// 词表只收「这一列的值就是它在一份名单里的位次」这一族:
//   收 —— 排名/名次/位次/次序/排序/序号/顺序、rank/ranking/sortOrder/displayOrder/ordinal。
//   不收 —— `position`(英文人事里是职位,一段文本)、`priority`(几乎总是闭集)、
//           `level` 与 `等级`(是分档,不是位次)、`阶段`(是状态)。
const RANK_FIELD = /排名|名次|位次|次序|排序|序号|顺序|\brank(?:ing)?\b|\b(?:sort|display|list|show)_?order\b|\bordinal\b/iu;
// 没有行数可读时(探针只算前几行)的名单长度。语料里的种子行数落在 4–16,取中位数那一档。
const RANK_ROWS_FALLBACK = 12;

function completeCycleStep(width, preferred = 7) {
  if (!Number.isSafeInteger(width) || width < 1) return preferred;
  const gcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a; };
  let step = preferred;
  while (step > 1 && gcd(step, width) !== 1) step--;
  return step;
}

// 一个刻度:`min` 起、一格 `unit`、共 `rungs` 格。`step` 与格数互质,所以同一行上相差一个
// `slot` 的两列必落在不同格上 —— 这条不相等保证在打散之后照旧成立,因为打散是格号上的双射。
// 取值只在 `min + rung * unit` 上,所以永远不越出 [min, max]。
function scaleOf(min, max, unit = 1, extra = {}) {
  const rungs = extra.rungs ?? Math.max(1, Math.floor((max - min) / unit) + 1);
  return { min, max, unit, rungs, step: completeCycleStep(rungs), ...extra };
}

// 宽界列只在**界底**那一段上取值。一个界不是一个刻度(见 `numericScale`):`max: 5000` 的
// 在职人数说的是「不会超过五千」,不是「均匀落在零到五千之间」,把它当刻度打散,八行里就有
// 六七行是四位数的在职人数 —— 那正是这一族当初被修掉的荒谬量级,只是从等差换成了不规则。
// 二十格是照着旧行为定的:旧写法第 k 行是 `k * stride`,一批八行走到八格,二十格容得下更长
// 的一批而不越出界底那一段。贴近上限的那一条另有出口(`peak`),仍旧每 `PEAK_CYCLE` 行一条。
const WIDE_BOUND_RUNGS = 20;

// 第 `index` 行、第 `slot` 列落在这个刻度的哪一格。前半段是旧公式(整周期行走,列与列错开),
// 后半段把格号过一遍置换 —— 于是同一列各行的取值集合不再是等差数列,而两条不相等保证不变。
function scaleRung(index, slot, scale) {
  return fixtureShuffle(((index + slot) * scale.step) % scale.rungs, scale.rungs, SHUFFLE_SCALE);
}

export function numericScale(field) {
  const type = String(field?.type ?? '').toLowerCase();
  // Money asks the first two questions and not the last three.
  //
  // Currency used to be refused at this gate outright, so the two *stated* sources below —
  // a `min`/`max` the contract declares, a range the label writes down — were read for a
  // quantity and thrown away for a price, and every currency column in every product fell
  // to `moneyAt`'s one band. An acceptance review of a delivered barbershop: 「预约价格达到
  // R$2,830-9,380，与服务价格 R$45-65 明显矛盾」. 2830 is `moneyAt(1, 0)`; the band is
  // 1200-19200 and it is the same band for a haircut, a coffee and a house.
  //
  // The three families below stay closed to it, because each one is a scale rather than a
  // range: a five-star rating, a percentage, a seat count. None of them is an amount of
  // money, and 「价格 3」 would be a worse answer than the generic draw.
  const money = ['currency', 'money'].includes(type);
  if (!money && !['number', 'integer', 'decimal', 'duration'].includes(type)) return null;
  const declared = [field?.min, field?.max];
  if (declared.every(bound => Number.isFinite(bound)) && declared[1] > declared[0]) {
    const low = Math.trunc(declared[0]);
    const high = Math.trunc(declared[1]);
    const span = high - low;
    // 步长要按跨度走,不能恒为 7。
    //
    // 下面那行取值是 `min + ((index + slot) * step) % (span + 1)` —— 一个**刻度**上的行走,
    // 写的时候想的是 1-5 星、0-100%、1-24 人这种窄刻度,7 在那上面正好把整条刻度走遍。
    // 声明的界接进来之后,同一个 7 被用在了 `min: 0, max: 1000000` 上,于是前两条预算是
    // **¥0 和 ¥7**。实测出来的原话是这样一份计划:`{"amount": 0}` / `{"amount": 7}`。
    //
    // 一个界不是一个刻度:它说的是「不能超出这里」,不是「值均匀落在这里」。所以窄的当刻度走,
    // 宽的按跨度取一个大步长,并且从第一格之后起步 —— `min` 自己往往是 0,而一笔金额为 0 的
    // 预算既合法又毫无意义,正是验收读作「数据不可信」的那种数。
    if (span <= 100) return scaleOf(low, high);
    // 宽界不是刻度，也不是「把跨度切成十一份走一遍」：那样 `max: 5000` 的在职人数是
    // 455,910,…,3640，`max: 1000000` 的单笔是 90909 的倍数 —— 每一行都推到荒谬量级，
    // `--review` 从可选变成必需。量级要读得像那一列：公差取跨度的百分之一，从第一格之后起步
    // （`min` 往往是 0，而 0 既合法又毫无意义）；再稳定地让每八行里有**一行**贴近上限
    // （`peak`，跨度的八成），判据才看得见「上限附近」这一类缺陷 —— 稳定而不是随机，
    // 随机会让缺陷时隐时现。
    const stride = Math.max(1, Math.round(span / 100));
    const peak = low + Math.floor(span * 0.8 / stride) * stride;
    return scaleOf(low + stride, high, stride, { peak, rungs: Math.min(WIDE_BOUND_RUNGS, span / stride) });
  }
  const written = `${field?.label ?? ''} ${field?.name ?? ''}`;
  const stated = written.match(DECLARED_RANGE);
  if (stated) {
    const [min, max] = [Number(stated[1]), Number(stated[2])];
    // A wide "range" in a label is usually a year, a phone fragment or a product code, not
    // a scale, so only a span a person would actually rate or count on is believed. A price
    // band is the exception and the reason the cap is not one number: 「客单价 200-800 元」
    // states a range 600 wide and means it.
    if (max > min && max - min <= (money ? 100000 : 100)) return scaleOf(min, max);
  }
  if (money) return null;
  if (RATING_FIELD.test(written)) return scaleOf(1, 5);
  if (PERCENT_FIELD.test(written)) return scaleOf(0, 100);
  if (COUNT_FIELD.test(written)) return scaleOf(1, 24);
  if (POINTS_FIELD.test(written)) return scaleOf(60, 100);
  if (DAY_COUNT_FIELD.test(written)) return scaleOf(1, 30);
  return null;
}

// 宽界列每几行出一条贴近上限的值。8 是一批种子的常见行数，一批里正好一条。
const PEAK_CYCLE = 8;

// 没有声明区间、也不属于任何一族的数量列的取值:3…98。上界不是一个「发明出来的区间」——
// 它替换的是 `10 * (index + 1)`,那条 ladder 的第十行就已经是 100 了,量级家族是同一个。
const PLAIN_COUNT_FLOOR = 3;
const PLAIN_COUNT_RUNGS = 96;

// The money formula, named so the discount branch below can recompute its own base.
// 一整十为一格,而不是先取一个任意数再抹掉个位:抹个位会让两个不同的位置落到同一个金额上,
// 而 `fixture-quality` 的成对判据只要两行相等就硬失败。格号上的置换是双射,不同格必是不同金额。
const MONEY_RUNGS = 1800;
function moneyAt(index, slot) {
  return 1200 + fixtureShuffle(((index + slot) * 163) % MONEY_RUNGS, MONEY_RUNGS, SHUFFLE_MONEY) * 10;
}

// A money column that is a discount of another money column on the same record. Both
// halves have to be true: this field says it is the reduced one, and some *earlier*
// currency field on the entity does not — a lone 会员价 with nothing to be a discount of
// is just a price, and gets the ordinary draw.
const DISCOUNTED_MONEY = /会员|折扣|优惠|促销|特价|员工价|member|discount|promo|sale/iu;

// The other money column that is arithmetic on the one before it: a deposit is a slice of
// the amount it secures, never a larger number. Measured on the 法拍房 product's 房源 list,
// the page the whole site exists to show: 起拍价 ¥2,830 beside 保证金 ¥7,740 — a deposit
// nearly three times the opening bid, on every row. Same failure as the member price and
// the same cause, so it is the same branch rather than a second one; only the ratio
// differs, and it differs by what the label says the column *is*.
const DEPOSIT_MONEY = /保证金|定金|订金|押金|首付|意向金|deposit|earnest|margin/iu;

// 第三种「由另一列算出来的钱」：这一行实际收到的那部分。它跟折扣、押金同一个毛病，只是更难
// 看不见——一张账单同时印着应收和已缴，两个数各自独立抽出来，于是「已缴 ¥2,830 / 应收 ¥1,200」
// 出现在每一行上。实测一份养老控制台的缴费账单：**8 条记录里 8 条已缴金额大于应收金额**，其中
// 两条还是「待缴」。验收评审把它读成产品的账算错了，而没有任何一道闸门会说话——数值合法、
// 列不空、每行都不一样。
//
// 语料标定：413 个行业包、1,453 个实体、251 个 currency 字段，这条正则只命中 1 个
// （`CinemaTicketOrder.实付金额`，同实体列是「票价小计, 优惠金额, 实付金额」——真阳性）。
// 也就是说它对既有语料几乎不出声，只在 derive 出来的账务实体上说话，而那正是它要管的形状。
const SETTLED_MONEY = /已缴|已付|已支付|已收|实收|实付|已结|已还|paid|received|settled|collected/iu;

const DERIVED_MONEY = new RegExp(
  `${DISCOUNTED_MONEY.source}|${DEPOSIT_MONEY.source}|${SETTLED_MONEY.source}`, 'iu',
);

// 这一列是不是「已经收到的钱」。导出给下面的装配循环和这个包的测试用：`baseMoneySlot` 只说
// 「有个基数」，说不出该按状态缩放的是哪一列——折扣和押金都不该被行状态动。
export function isSettledMoney(field) {
  return ['currency', 'money'].includes(String(field?.type ?? '').toLowerCase())
    && SETTLED_MONEY.test(`${field?.label ?? ''} ${field?.name ?? ''}`);
}

// 一行「待缴」的账单，已缴金额只有一个真值，就是 0。
//
// 上面那条只保证已缴 ≤ 应收，把「8 条超收」压成了「8 条都缴了六成」——数字不再自相矛盾，
// 账单却仍然在同一行里说两件事：状态说没缴，金额说缴了。种子循环先写状态再填字段
// （`owesFilledBy` / `withheldUntilTerminal` 都是这么读的），所以这一列本来就能看见它。
//
// 只认状态自己写下来的词，认不出就当作已结清（1）：一个没有生命周期的 `实付金额`——语料里
// 那条 `CinemaTicketOrder` 就是——付过了才有这一列，等于基数是它的实话。
const UNPAID_STATE = /待缴|未缴|待付|未付|待支付|未支付|待收|未收|待结|欠费|欠款|unpaid|pending|due|outstanding|awaiting/iu;
const PARTIAL_STATE = /部分|partial/iu;

export function settledMoneyFactor(state) {
  const value = String(state ?? '').trim();
  if (value === '') return 1;
  if (PARTIAL_STATE.test(value)) return 0.45;
  if (UNPAID_STATE.test(value)) return 0;
  return 1;
}

// 装配循环对某一行某一列的完整判断，导出成一个函数，是为了测试跑的就是循环跑的那一句：
// 「已缴」要同时满足两件事——它是结算列，且这个实体确实有一列基数在它前面
// （`discountedMoneySlots` 只在那时给 `baseMoneySlot`）。孤零零一列「已付金额」没有基数可比，
// 按普通金额抽，行状态不该动它。
export function settledMoneyOverride(field, state) {
  if (typeof field?.baseMoneySlot !== 'number' || !isSettledMoney(field)) return null;
  return { settledFactor: settledMoneyFactor(state) };
}

// Exported for the currency branch and this package's tests. A discount is most of the
// base; a deposit is a fraction of it. Both are pure functions of the field's own label,
// so the slot map below stays a map of *which* base, and this answers *how much of it*.
export function derivedMoneyRatio(field) {
  const haystack = `${field?.label ?? ''} ${field?.name ?? ''}`;
  if (DEPOSIT_MONEY.test(haystack)) return 0.1;
  // 已收到的那部分默认就是全部，行状态再从这里往下减（`settledMoneyFactor`）。押金优先，
  // 「已付押金」是押金的比例，不是账单结清的比例。
  if (SETTLED_MONEY.test(haystack)) return 1;
  return 0.8;
}

export function discountedMoneySlots(fields, slots) {
  const money = (fields ?? []).filter(
    field => ['currency', 'money'].includes(String(field?.type ?? '').toLowerCase()),
  );
  const baseIndex = money.findIndex(
    field => !DERIVED_MONEY.test(`${field.label ?? ''} ${field.name ?? ''}`),
  );
  if (baseIndex < 0) return new Map();
  const base = money[baseIndex];
  const baseSlot = slots.get(base.name) ?? 0;
  // After the base, and only after it. The comment above always said *earlier*, and the
  // old `find` did not enforce it — harmless while 会员价 was the only derived shape, and
  // wrong the moment 订金 became one: on `[订金, 尾款]` the base would have been 尾款 and
  // the deposit would have been derived from a column declared after it, which is a
  // relation the payload never stated. A leading deposit is just an amount.
  return new Map(money
    .slice(baseIndex + 1)
    .filter(field => DERIVED_MONEY.test(`${field.label ?? ''} ${field.name ?? ''}`))
    .map(field => [field.name, baseSlot]));
}

// 一行里的数字互相矛盾:`总行数 10 / 已导入 11 / 错误 12`。
//
// 出处是一份交付的车辆控制台的 CSV 批次表,八行里每一行的「成功行数」和「错误行数」都大于
// 「总行数」——验收把整份演示数据判成「机械生成痕迹与明显逻辑错误」。成因是这三列都走
// `10 * (index + 1) + slot` 的阶梯,而槽位按声明顺序递增,所以后声明的列必然更大。
//
// 金额那一侧早就有答案(`discountedMoneySlots` / `derivedMoneyRatio`:折扣是基数的大部分,
// 押金是一小块),而它**只认 `currency`**。行数、人数、件数是 `number`,整条规则从来没看过
// 它们一眼。这里是同一套机制的另一半,不是一条新规则。
//
// 基数必须自己说它是整体(`总`/`合计`/`total`),不像金额那样默认第一列就是基数:两个金额列
// 在一行里通常是有关系的,两个数字列不是——`房间数` 和 `楼层` 谁也不是谁的一部分。
//
// 语料标定:416 个包、277 个含两个以上数字字段的实体,这条只命中 2 个
// (`finance-management.预算`:预算总额 ⊇ 已使用;`restaurant-management.餐段容量`:总容量 ⊇
// 已预订人数/剩余容量),两个都是真阳性。对既有语料几乎不出声,只在 PRD 派生出来的领域上
// 说话——而那正是写这种字段的人。
const WHOLE_COUNT = /总|總|合计|合計|总计|總計|全部|total|gross|overall/iu;
const PART_COUNT = /已|成功|失败|失敗|错误|錯誤|剩余|剩餘|未|imported|failed|error|success|remaining|completed|used|outstanding/iu;
// 「剩下的那些」:它不该按比例抽,它就是整体减去前面几列。两列的情形(总行数 = 已导入 + 错误、
// 总容量 = 已预订 + 剩余)因此加得起来,而不是「都小于总数」这种半对。
const REMAINDER_COUNT = /剩余|剩餘|未|失败|失敗|错误|錯誤|remaining|failed|error|outstanding/iu;
// 非余数部分按声明顺序取这条阶梯。第一列拿大头是实话:一批导入里成功的多于失败的。
const PART_LADDER = [0.6, 0.25, 0.1];

const COUNT_TYPES = new Set(['number', 'integer', 'decimal']);
const saidOf = field => `${field?.label ?? ''} ${field?.name ?? ''}`;

/**
 * 哪些数字列是哪一列的一部分,各占多少。
 *
 * 返回 `Map<name, { slot, base, ratio } | { slot, base, complementOf: number[] }>` ——
 * `base` 是**整体那一列自己**,不只是它的槽位:整体也可能走 `numericScale` 的有界分支
 * (`座位数` 被限在 1–24),而按 `10*(index+1)+slot` 重算出来的会是另一个数,于是「部分」
 * 拿着一个页面上根本不存在的整体去算比例。用同一个函数把它算一遍,两边就不可能分叉。
 * `complementOf` 是余数列前面那些列的比例,余数列的值是整体减去它们的和。
 */
export function derivedCountSlots(fields, slots) {
  const numbers = (fields ?? []).filter(field => COUNT_TYPES.has(String(field?.type ?? '').toLowerCase()));
  const baseIndex = numbers.findIndex(field => WHOLE_COUNT.test(saidOf(field)));
  if (baseIndex < 0) return new Map();
  const base = numbers[baseIndex];
  const baseSlot = slots.get(base.name) ?? 0;
  // 基数之后,和金额那边同一条约束:先声明的「已完成」不是后声明的「总数」的一部分,
  // 那是载荷从没说过的关系。
  const parts = numbers.slice(baseIndex + 1).filter(field => {
    const said = saidOf(field);
    return PART_COUNT.test(said) && !WHOLE_COUNT.test(said);
  });
  const derived = new Map();
  const assigned = [];
  for (const field of parts) {
    if (REMAINDER_COUNT.test(saidOf(field)) && assigned.length > 0) {
      derived.set(field.name, { slot: baseSlot, base, complementOf: [...assigned] });
      continue;
    }
    // 余数形状的列没有前面几列可减时(一整行里只有「总登记数」和「错误行数」),它仍然是一个
    // 部分,但它不该拿大头:阶梯的第一档是 0.6,而每一行都写着「六成是错的」读起来就是一份
    // 坏掉的演示数据 —— 这条规则本来就是为了不让数字自相矛盾。
    const ratio = REMAINDER_COUNT.test(saidOf(field))
      ? 0.15
      : PART_LADDER[assigned.length] ?? 0.05;
    derived.set(field.name, { slot: baseSlot, base, ratio });
    assigned.push(ratio);
  }
  return derived;
}

// Explicit numeric constraints are part of the field contract, including nested
// validation bounds. Keep the unconstrained vocabulary unchanged, then project its
// candidate into the valid interval. Equal and fractional bounds are valid domains.
// A locator this generator will not invent: a link somebody visits, a video somebody
// watches. Declined by *type*, the way `file` is, because the alternative is worse than an
// empty cell -- the text vocabulary answers by label and puts a street address in a `url`.
const LOCATOR_TYPES = new Set(['url', 'video', 'link', 'website']);

/**
 * Whether this generator declines to invent a value for the field *by its type*, whatever
 * its label says.
 *
 * The distinction the narrowing needs. A column empty because no row of this business
 * carries the fact is a column a list should stop promising; a column empty because the
 * generator refuses to fabricate a locator or a document is a column the admin fills in
 * through the form the contract already draws, and taking it off the page hides the
 * control rather than the absence.
 *
 * A `file` that is `required` is not in this set at its own branch's request -- it gets a
 * real placeholder file, because the fixture gate refuses a record that omits it.
 */
// 标签自己写下了「留空」的默认语义 —— 「月度排序位次（Evry 2nd.Wed 置前，留空按到期日）」、
// 「Monthly rank (leave blank to sort by due date)」。这样的列造数硬塞一个值反而是错的：实测
// `sortRank` 被播成 12,22,…102，而它是 `bills-by-due-order` 的主排序键，于是留空本该得到的
// PRD 顺序（按到期日）被一条与到期日无关的斜坡盖掉了。
//
// 只认声明，不认字段名：同一句话挂在任何名字上都要读得出来，字段名白名单是另一种猜。
// 「留空」后面要跟一个说明默认行为的词（按 / 则 / 即 / 默认 / 时 / 视为 …），光一个「可留空」
// 说的是可选，不是默认语义；英文同理，`leave blank to …` / `if left blank …` / `blank = …`。
// `required` 更硬：两条声明冲突时必填赢，不然必填的列会缺席，而 apply 拒绝那一行。
const BLANK_BY_DEFAULT = new RegExp([
  '留空(?:按|則|则|即|时|時|默认|默認|视为|視為|表示|自动|自動|取|用|走|=|→|:|：)',
  '不填(?:按|則|则|即|时|時|默认|默認|视为|視為|表示|自动|自動)',
  'leave\\s+(?:it\\s+)?(?:blank|empty)\\s+(?:to|for|and|if|=|→|—|-|:)',
  '(?:if|when)\\s+(?:left\\s+)?(?:blank|empty)',
  '(?:blank|empty)\\s*(?:=|→|means|defaults?)',
].join('|'), 'iu');

export function blankByDeclaredDefault(field) {
  if (!field || typeof field !== 'object') return false;
  if (field.required === true) return false;
  return BLANK_BY_DEFAULT.test(String(field.label ?? ''));
}

export function isUninventable(field) {
  const type = String(field?.type ?? '').toLowerCase();
  if (LOCATOR_TYPES.has(type)) return true;
  return ['file', 'attachment', 'document'].includes(type) && field?.required !== true;
}

// 存数组的闭集列。拼写与 `domain-plan.mjs` 的 `CLOSED_OPTION_FIELD`、表单的 `MULTI_SELECT`
// 和读侧的 `MULTI_VALUE_TYPES` 是同一组词——三处任意一处漏了词，那一列就会在某一个面上退回
// 单值，而其余两个面还当它是数组。
const MULTI_VALUE_FIELD = /^(?:multiSelect|multiSelection|tags|checkboxes)$/iu;

// 每张表已经按主题发出去的照片。`index === 0` 时清空:一张表的记录从头生成,这张表的牌也从头发。
const SUBJECT_PHOTOS_DEALT = new Map();
function subjectPhotoFor(field, identity, index, entityPool) {
  // 只让**显式给定的池子**关掉这条路。`photoStart` 不算:那是发牌用的游标(同一个池子被几个实体
  // 共用时避免连着重复),而按记录名选图用的是**另一个池子**,两者不冲突 —— 同一实体内的重复
  // 已经由下面的 `dealt` 挡住。
  //
  // 这条判断错了一版:`dealPhotoStarts` 给每个 image 字段都发了 start,于是真实流水线上这条路
  // **从来没有跑过**,只有单元测试(不发 start)在走。实测:restaurant2 里 酥皮虾多士 拿到的仍是
  // 实体池的第一张,而不是海鲜。
  // 空池子仍然说了算:`photosFor` 对配置类实体回空数组,意思是「这里不该有照片」,那句话比
  // 记录名更靠前。非空的池子不挡 —— 查下来它**只有一个来源**,就是计划阶段按实体算出来的那一池
  // (`photoPoolForCount(photosFor(...))`),没有「作者指定池子」这条路。而按记录名选图要盖过的
  // 正是实体池:上一版把这里写成「有池子就退」,于是这条路在真实流水线上第二次没跑起来。
  if (Array.isArray(field.photoPool) && field.photoPool.length === 0) return null;
  const subject = recordPhotosFor(identity);
  if (!subject) return null;
  const key = String(field.ownerEntity ?? field.ownerLabel ?? '');
  if (index === 0) SUBJECT_PHOTOS_DEALT.set(key, new Set());
  const dealt = SUBJECT_PHOTOS_DEALT.get(key) ?? new Set();
  SUBJECT_PHOTOS_DEALT.set(key, dealt);
  // 实体池里的那几张留给实体级发牌,免得同一张既在这里发、又在那里发。
  const pool = subject.photos.filter(id => !entityPool.includes(id));
  for (let step = 0; step < pool.length; step += 1) {
    const candidate = pool[(index + step) % pool.length];
    if (dealt.has(candidate)) continue;
    dealt.add(candidate);
    return candidate;
  }
  return null;
}

export function valueForField(field, index, zh, relationPool, identity, slot = 0) {
  const candidate = unconstrainedValueForField(field, index, zh, relationPool, identity, slot);
  if (typeof candidate !== 'number' || !Number.isFinite(candidate)) return candidate;
  const minimum = field?.validation?.min ?? field?.min;
  const maximum = field?.validation?.max ?? field?.max;
  const hasMinimum = typeof minimum === 'number' && Number.isFinite(minimum);
  const hasMaximum = typeof maximum === 'number' && Number.isFinite(maximum);
  if (hasMinimum && hasMaximum && minimum > maximum) {
    throw new Error(`Invalid numeric bounds for ${field.name}: minimum exceeds maximum`);
  }
  // The old scale truncates fractional endpoints. A bounded fractional interval
  // therefore needs its own deterministic sample before the final clamp.
  let value = candidate;
  if (hasMinimum && hasMaximum && (candidate < minimum || candidate > maximum)) {
    const span = maximum - minimum;
    const integer = Number.isInteger(minimum) && Number.isInteger(maximum);
    value = span === 0 ? minimum : integer
      ? minimum + fixtureShuffle(
        ((index + slot) * completeCycleStep(span + 1)) % (span + 1), span + 1, SHUFFLE_BOUNDS,
      )
      : minimum + span * fixtureShuffle(((index + slot) * 7) % 11, 11, SHUFFLE_BOUNDS) / 10;
  }
  if (hasMinimum) value = Math.max(minimum, value);
  if (hasMaximum) value = Math.min(maximum, value);
  return conservationBounded(field, value, index, zh, relationPool, identity);
}

// 契约声明了守恒（「已付不得超过总额」），种子行就得全部满足它 —— 不然多数单一落库就被自己
// 的不变量挡住不可编辑。实测：`paidTotal 2830 / totalAmount 1200`、`6110/4470`。
//
// 上限来自 `conservationCeilings`，读的是 `rules.validation[].effect.refuse` 里
// `record.A > record.B` 这一族比较 —— 与 `record-invariants.ts` 同一种写法。只在候选值越过
// 上限时才动它：越过了取上限的一个份额，份额按行走，行与行仍然不同，且严格小于上限（`>=`
// 写法的「不得达到」也一并满足）。
//
// 上限列的值用同一支 `valueForField` 再算一遍，而不是按 `moneyAt` 重推 —— 上限列自己也可能
// 有量程或折扣基数，手推出来的会是页面上不存在的数。装配循环挂的是装配好的那份声明
// （`conservationCeilingField`）；只给了名字时按同类型、槽位 0 的裸列算，那是「总额声明在
// 已付之前」这个最常见形状下的答案。
// The value a `<something>NameSnapshot` column holds, or `undefined` when this entity gives
// it nothing to copy.
//
// A snapshot column is a denormalised copy: the store name printed on a receipt is the name
// that store had when the receipt was written. `value-vocabulary.mjs` cannot answer one —
// the honest value is not in any table, it is on the row next to it — so the three sources
// are read here, in the order of how much they actually know:
//
//   1. the sibling *relation* whose target the snapshot names (`storeNameSnapshot` beside a
//      `store` relation). Copied at that relation's own slot, so the two columns agree on
//      every row, which is what a snapshot means. The pair is exempt from the
//      same-value-in-two-columns check by `isReferenceField` — a text column repeating a
//      relation's identity is the foreign key written out, and both gates say so.
//   2. the head noun's identity family — `store` -> 和平路旗舰店. The record it names is not
//      one this app ships, but the *kind* of name is right, which is the same trade
//      `<head>名称` delegation already makes one branch above.
//   3. a sibling text column of the same entity, one row further along.
//
// Why (3) steps a row rather than copying the cell verbatim, which is the more literal
// reading of "copy a sibling": a verbatim copy makes two text columns byte-identical on
// every record, and `fixture-quality`'s pairing check calls that "one value copied into two
// fields" and fails the apply — the relation exemption in (1) does not extend to two text
// columns. A blocked apply is worse than the marker this replaces, so the copy moves one
// row. Never the record's own identity, for the same reason.
function snapshotValue(field, index, zh, relationPool, identity) {
  const head = snapshotHead(field);
  if (!head) return undefined;
  const siblings = Array.isArray(field.siblingFields) ? field.siblingFields : [];
  const language = field.language;
  const relation = siblings.find(sibling => sibling?.name && sibling.name !== field.name
    && sibling.relationEntity
    && namesTheSameThing(head, [sibling.relationEntity, sibling.relationLabel, sibling.name, sibling.label]));
  if (relation) {
    const copied = unconstrainedValueForField(
      { ...relation, language }, index, zh, relationPool, identity, relation.relationSlot ?? 0,
    );
    if (typeof copied === 'string' && copied.trim() !== '') return copied;
  }
  const capacity = identityCapacity(head, language ?? 'zh');
  if (capacity > 0) {
    const named = identityValue(head, index % capacity, language ?? 'zh');
    if (named !== undefined && named !== identity) return named;
  }
  for (const sibling of siblings) {
    if (!sibling?.name || sibling.name === field.name) continue;
    if (snapshotHead(sibling)) continue;
    if (!SNAPSHOT_SOURCE_TYPES.has(String(sibling.type ?? 'text').toLowerCase())) continue;
    const value = unconstrainedValueForField(
      { ...sibling, language }, index + 1, zh, relationPool, identity, sibling.vocabularySlot ?? 0,
    );
    if (typeof value !== 'string' || value.trim() === '' || value === identity) continue;
    if (UNRESOLVED_PREFIXES.some(opening => value.startsWith(opening))) continue;
    return value;
  }
  return undefined;
}

// The columns a snapshot may be copied from: a name, not a number, a date or a state.
const SNAPSHOT_SOURCE_TYPES = new Set(['text', 'string', 'shorttext']);

// Whether the noun in front of `Snapshot` is the thing one of these names. Substring in
// both directions, because the payload spells the same thing three ways — a `store`
// relation may be declared `storeId`, labelled 「所属门店」 and point at `Store`. A
// one-character head has to match exactly: 「店」 is inside far too much to be evidence.
function namesTheSameThing(head, candidates) {
  const bare = text => String(text ?? '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/gu, '');
  const needle = bare(head);
  if (needle === '') return false;
  return candidates.some(candidate => {
    const other = bare(candidate);
    if (other === '') return false;
    if (needle.length < 2 || other.length < 2) return needle === other;
    return other.includes(needle) || needle.includes(other);
  });
}

const CONSERVATION_SHARES = [0.5, 0.8, 0.3, 0.65, 0.9, 0.45];

function conservationBounded(field, value, index, zh, relationPool, identity) {
  const ceilingName = field?.conservationCeiling;
  if (typeof ceilingName !== 'string' || ceilingName === '' || ceilingName === field.name) return value;
  if (typeof value !== 'number' || !Number.isFinite(value)) return value;
  const declared = field.conservationCeilingField && typeof field.conservationCeilingField === 'object'
    ? field.conservationCeilingField
    : {
      name: ceilingName,
      type: field.type,
      ownerEntity: field.ownerEntity,
      ownerLabel: field.ownerLabel,
      language: field.language,
      productText: field.productText,
    };
  // 上限列自己的上限不再往下追：`a > b` 与 `b > a` 同时声明时这里会绕圈。
  const {
    conservationCeiling: unusedName, conservationCeilingField: unusedField,
    conservationCeilingSlot: unusedSlot, ...bare
  } = declared;
  // 这一批种子的两个事实要跟着走,否则上限列在这里算出来的和它自己那一列落库的不是一个数。
  const ceiling = Number(valueForField(
    { ...bare, recordCount: field.recordCount, stateCycle: field.stateCycle },
    index, zh, relationPool, identity, field.conservationCeilingSlot ?? 0,
  ));
  if (!Number.isFinite(ceiling) || value <= ceiling) return value;
  const share = CONSERVATION_SHARES[index % CONSERVATION_SHARES.length];
  const money = ['currency', 'money'].includes(String(field.type ?? '').toLowerCase());
  const bounded = money
    ? Math.floor(ceiling * share / 10) * 10
    : Number.isInteger(ceiling) ? Math.floor(ceiling * share) : Math.round(ceiling * share * 100) / 100;
  return Math.max(0, Math.min(ceiling, bounded));
}

// 一条 `refuse` 子句里字段对字段的比较。与 `record-invariants.ts` 的 `CLAUSE` 同一个形状，
// 只留两边都是 `record.x` 的那一支 —— 和字面量比的（`record.paidTotal > 0`）说的是下界，不是
// 另一列给的上限。
const CONSERVATION_CLAUSE = /^record\.([A-Za-z_][A-Za-z0-9_]*)\s*(>=|<=|>|<)\s*record\.([A-Za-z_][A-Za-z0-9_]*)$/u;
// ---------------------------------------------------------------------------------------
// 种子不能违反产品自己声明的规则。
//
// `rules.validation` 今天有七种可执行的 `effect`，而这个规划器只读到过两种：
// `conservationCeilings` 读 `effect.refuse` 的数值上限，`reconcileFixtureRelations` 读
// `effect.unique` 与 `effect.related`。今天合入的三种声明式规则一个读者都没有，而
// `record-invariants.ts` 在写入前**真的按它们拒绝**：
//
//   `requireParentState: { via, field, values, onAdvance? }` —— 父记录状态不在 `values` 里就拒
//   `freezeAfter:        { states, fields }`                 —— 进了某状态后某几列不许再改
//   `noOverlap:          { subject, start, end, when? }`     —— 同一主体的两段时间不许相交
//
// 语料上量过：417 个出厂包 + 49 份归档载荷 = 466 份，`requireParentState` / `freezeAfter` /
// `noOverlap` **各 0 命中**（整个语料只有 6 条 `validation` 规则：4 条 `refuse`、2 条
// `unique`）。所以这三种只可能出现在 derive 路径上现写的载荷里 —— 风险是真的，但它**尚未
// 发生**，不是已观测缺陷。按这个量取舍：
//
//   `noOverlap` —— 做。时间段是唯一会**成批**冲突的形状：一个排班实体的每一行都由同一支
//     生成器按同一条业务日阶梯铺出来（`businessClock`，09:00–19:00 半小时一格），同一个员工
//     的两行落在同一天同一格是常态而不是巧合，而 `when: { field: "status", values: ["已发布"] }`
//     命中的行之间只要相交一次，那一整批就是页面上一批违反自己声明规则的数据。
//   `requireParentState` —— 做，但只做一件事：把指错父记录的那一列重新指到合格的父上。
//     现有的关系相干性逻辑**没有**天然满足它 —— `reconcileFixtureRelations` 只认
//     `effect.related` 的 `{ via, field, equals }`（单个字面量），`requireParentState` 是
//     另一个键、另一种形状（一组允许值），那支求解器一个字都读不到它，于是父记录按轮转挑，
//     挑中什么状态全看运气。
//   `freezeAfter` —— **不做，而且不是漏做**。它是 `freezeProblem` 的地盘，而那个函数第一行
//     就是 `if (!previous) return null`：没有前身就一句话都不说。播种是 create，每一行都没有
//     前身，所以这条规则对种子恒为放行。为它写任何避让都是无用功。
//
// 两支都是**确定性**的：同一份计划跑两次给同一份数据。随机避让会让「这一跑恰好没冲突」这种
// 假绿重新出现，而这两条规则存在的意义正是不让它出现。

const OVERLAP_DAY_MS = 24 * 60 * 60 * 1000;

/** `record-invariants.ts` 的 `instant`，逐字复刻：取不到就是 `null`（「比不出来」不是「不合法」）。 */
function seedInstant(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const raw = String(value).trim();
  if (/^\d{10,}$/u.test(raw)) return Number(raw);
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

/** `record-invariants.ts` 的 `listedIn`：声明里的值一律按字符串比。 */
function seedListedIn(values, value) {
  if (value === undefined || value === null || value === '') return false;
  return (values ?? []).some(candidate => String(candidate) === String(value));
}

/** `transition-condition.ts` 的 `quantity`，逐字复刻：空串与 `null` **不是** 0。 */
function seedQuantity(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

const SEED_ORDERED = new Set(['<', '<=', '>', '>=']);

/**
 * `transition-condition.ts` 的 `orderedComparison`，逐字复刻 —— 含那个三值返回：`null` 是
 * 「这两个值比不出来」，而**不是** false。
 *
 * 复刻而不 import，和 `seedListedIn` / `seedInstant` 同一个理由：这个文件是 `.mjs`，引不动
 * 那边的 `.ts`。代价是两处必须一起改，收益是播种和服务端对同一句「余额为 0」给的是同一个答案
 * —— 播种器要是把空余额当 0，它就会把一条运行时必拒的组合播进去,然后整批 apply 失败在一个
 * 与种子无关的报错上。
 */
function seedOrderedComparison(operator, left, right) {
  if (!SEED_ORDERED.has(operator)) return null;
  const [a, b] = [seedQuantity(left), seedQuantity(right)];
  const pair = a !== null && b !== null
    ? [a, b]
    : typeof left === 'string' && typeof right === 'string' ? [left, right] : null;
  if (!pair) return null;
  const [x, y] = pair;
  return operator === '<' ? x < y
    : operator === '<=' ? x <= y
      : operator === '>' ? x > y
        : x >= y;
}

/**
 * 一列写回去的时候该长什么样。
 *
 * 读的是**这一列声明的类型**，不是它现在装着什么：`date` 存 `YYYY-MM-DD`、`datetime` 存完整
 * ISO —— 与 `valueForField` 的日期分支同一种存法。写错格式的代价是静默的：`apply` 段对
 * `datetime` 只收带 `T` 的串（本文件 4030 行），一个日期串会被判非法，整批播不进去。
 */
function seedDateWriter(field) {
  const type = String(field?.type ?? '').toLowerCase();
  if (type === 'date') return at => new Date(at).toISOString().slice(0, 10);
  return at => new Date(at).toISOString();
}

/**
 * 声明了 `noOverlap` 的实体，同一个主体的时间段排成互不相交的。
 *
 * 做法是**逐日推进**，不是随机挪：一个主体名下参与约束的第 k 行，起点取该组第一行的起点
 * 加上 `k × 步长`，步长是这一组里最长那一段向上取整到整天（至少一天）。于是相邻两段的起点
 * 相差不小于任何一段的长度，`[start, end)` 左闭右开的相交判定必然为假 —— 不是「这一跑没撞」，
 * 是「撞不了」。
 *
 * 保留每一行自己的**时长**（生成器按 `spanMinutes` 给排班 8 小时、给预约 30–120 分钟，那是
 * 业务真实感的来源），而时刻统一取该组第一行的时刻：时刻各行各异的话，步长还要再加上时刻的
 * 散布才够，那等于把一批班次摊到两三周以外去。日期逐行不同已经足够让每一行是不同的值。
 *
 * `when` 只圈**参与约束的那些行**：约束对两边都要成立（见 `overlapConstraintsOf` 的注释），
 * 一张草稿和一张已发布的班次相交不是冲突，所以草稿一个字都不改 —— 改它只会白白丢掉生成器
 * 的多样性。主体列为空的行同样不动：`span()` 对空主体返回 `null`，它撞不到任何人。
 *
 * 必须在 `reconcileFixtureRelations` **之后**跑：`subject` 常常是一个关系列，而那一列的最终
 * 取值是求解器给的，在它之前分组等于按一批将要被改写的值分组。
 */
export function avoidDeclaredOverlaps(entries, fieldsByEntity, validationRules) {
  const byEntity = new Map((entries ?? []).map(entry => [entry.entity, entry]));
  const unresolved = [];
  let changed = 0;
  for (const rule of validationRules ?? []) {
    const overlap = rule?.effect?.noOverlap;
    if (!overlap || typeof overlap !== 'object' || Array.isArray(overlap)) continue;
    const { subject, start, end } = overlap;
    if (typeof subject !== 'string' || !subject) continue;
    if (typeof start !== 'string' || !start || typeof end !== 'string' || !end) continue;
    const entry = byEntity.get(rule.entity);
    if (!entry || !Array.isArray(entry.records) || entry.records.length === 0) continue;
    const fields = fieldsByEntity?.get(entry.entity) ?? [];
    const startField = fields.find(field => field?.name === start);
    const endField = fields.find(field => field?.name === end);
    // 声明指到不存在的列上时不猜。规则本身有毛病，那句话由 `derive` 说，不由种子替它圆场。
    if (!startField || !endField) {
      unresolved.push(`${entry.entity} declares noOverlap over ${start}/${end}, `
        + 'and this entity has no such column(s) — the seed cannot honour it');
      continue;
    }
    const when = overlap.when && typeof overlap.when === 'object' && !Array.isArray(overlap.when)
      && typeof overlap.when.field === 'string' && overlap.when.field
      && Array.isArray(overlap.when.values) && overlap.when.values.length > 0
      ? overlap.when
      : null;
    const writeStart = seedDateWriter(startField);
    const writeEnd = seedDateWriter(endField);
    // 分组按记录在计划里的顺序，不排序：同一份计划跑两次要给同一份数据。
    const groups = new Map();
    for (const record of entry.records) {
      const owner = record[subject];
      if (owner === undefined || owner === null || owner === '') continue;
      if (when && !seedListedIn(when.values, record[when.field])) continue;
      const key = String(owner);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(record);
    }
    for (const [owner, group] of groups) {
      if (group.length < 2) continue;
      const anchor = seedInstant(group[0][start]);
      if (anchor === null) {
        unresolved.push(`${entry.entity} rows for ${subject}=${owner} declare noOverlap but `
          + `${start} holds no readable instant — the seed cannot lay them out`);
        continue;
      }
      // 每一行自己的时长，读不出来（或非正）的按一小时算 —— 一个长度为零的段谁都撞不到，
      // 但它在页面上是一条读不出来的记录,所以给它一个能看的长度而不是留着。
      const spans = group.map(record => {
        const from = seedInstant(record[start]);
        const to = seedInstant(record[end]);
        return from !== null && to !== null && to > from ? to - from : 60 * 60 * 1000;
      });
      const step = Math.max(OVERLAP_DAY_MS, Math.ceil(Math.max(...spans) / OVERLAP_DAY_MS) * OVERLAP_DAY_MS);
      for (const [index, record] of group.entries()) {
        const from = anchor + index * step;
        const to = from + spans[index];
        const nextStart = writeStart(from);
        const nextEnd = writeEnd(to);
        if (record[start] !== nextStart) { record[start] = nextStart; changed += 1; }
        if (record[end] !== nextEnd) { record[end] = nextEnd; changed += 1; }
      }
    }
  }
  return { changed, unresolved };
}

/**
 * 声明了 `requireParentState` 的实体，每一行的关系列指到一条**状态合格**的父记录上。
 *
 * 不改父记录的状态：一行在生命周期上的位置是种子自己的事实，而且 `expectedStates` 的覆盖
 * 是另一道门在数的（把父全推成「营业中」会让那道门当场变红）。改的是**子记录指向谁** ——
 * 那正是 `reconcileFixtureRelations` 自己在做的事，用同一种轮转挑法（`% pool.length`），
 * 所以两支的结果读起来是一致的，不是两套风格。
 *
 * 已经指对了的行一个字都不动：求解器刚刚为 `unique` 元组和跨实体一致性配好的那些配对，
 * 只在它**违反了一条会被服务端拒绝的规则**时才动。
 *
 * 一条合格的父都没有时报 unresolved,不伪造:`fixture-relation-coherence.mjs` 已经定过这个
 * 调子 ——「目标池为空时不许伪造一条目标,那会让一列指向一条不存在的记录」。这里同理,
 * 编一条「营业中」的门店出来会让种子和父表互相矛盾。
 *
 * 已知的代价:重指有可能撞上求解器刚为一条 `unique` 元组配好的配对。轮转(`% qualifying.length`)
 * 把重指摊开,这是把它压到最小而不是消灭它 —— 消灭它要把两条规则放进同一支求解器,而语料上
 * 这两种规则**同时出现**的载荷是 0 份(见本节开头的量)。真出现的那天再合并,不是现在。
 */
export function satisfyDeclaredParentStates(entries, fieldsByEntity, validationRules) {
  const byEntity = new Map((entries ?? []).map(entry => [entry.entity, entry]));
  const unresolved = [];
  let changed = 0;
  for (const rule of validationRules ?? []) {
    const requirement = rule?.effect?.requireParentState;
    if (!requirement || typeof requirement !== 'object' || Array.isArray(requirement)) continue;
    const { via, field, values, operator, value } = requirement;
    if (typeof via !== 'string' || !via) continue;
    if (typeof field !== 'string' || !field) continue;
    // 比较形态(`operator` + `value`)不带 `values`，判据换成阈值 —— 和 `record-invariants.ts`
    // 的 `parentStateRequirementsOf` 收这条规则的条件逐字一致。两处必须同时认，否则播种器
    // 会把一条运行时必拒的组合播进去。
    const comparing = typeof operator === 'string' && SEED_ORDERED.has(operator) && value !== undefined;
    if (!comparing && (!Array.isArray(values) || values.length === 0)) continue;
    const qualifies = comparing
      ? row => seedOrderedComparison(operator, row[field], value) === true
      : row => seedListedIn(values, row[field]);
    const entry = byEntity.get(rule.entity);
    if (!entry || !Array.isArray(entry.records) || entry.records.length === 0) continue;
    const relation = (fieldsByEntity?.get(entry.entity) ?? []).find(candidate => candidate?.name === via);
    const parentEntity = relation?.relationEntity
      ?? (typeof relation?.relation === 'string' ? relation.relation : relation?.relation?.entity);
    const parent = parentEntity ? byEntity.get(parentEntity) : null;
    if (!relation || !parent || !Array.isArray(parent.records) || parent.records.length === 0) {
      unresolved.push(`${entry.entity}.${via} declares requireParentState over `
        + `${parentEntity ?? '(no target)'}.${field}, and the seed holds no such parent records`);
      continue;
    }
    // 父记录按标识串认，和关系列存的东西一致（播种器写标识串，不是行 id）—— 这一句写错的话
    // 每一行都会被判成「父不合格」然后被重指一遍，静默地把求解器的配对全部推翻。
    const qualifying = parent.records.filter(qualifies);
    if (qualifying.length === 0) {
      // 两种形态各说自己那句话。「在名单里」和「过阈值」不是同一件事,合成一句会让两边都
      // 读起来别扭 —— 枚举那句还被 `seed-honours-declared-rules.test.mjs` 逐字读着。
      const shortfall = comparing
        ? `${parentEntity}.${field} ${operator} ${value}, `
          + `and no seeded ${parentEntity} row satisfies it`
        : `${parentEntity}.${field} in [${values.join(', ')}], `
          + `and no seeded ${parentEntity} row is in any of those states`;
      unresolved.push(`${entry.entity}.${via} requires ${shortfall}`);
      continue;
    }
    const identity = parent.identityField;
    const byIdentity = new Map(parent.records.map(row => [String(row[identity]), row]));
    for (const [index, record] of entry.records.entries()) {
      const reference = record[via];
      // 关系没填的行照旧不填：`parentStateProblem` 对空引用直接放行，补一个父记录反而是
      // 无中生有的一条关系。
      if (reference === undefined || reference === null || reference === '') continue;
      const current = byIdentity.get(String(reference));
      if (current && qualifies(current)) continue;
      const next = qualifying[index % qualifying.length][identity];
      if (next === undefined) continue;
      record[via] = next;
      changed += 1;
    }
  }
  return { changed, unresolved };
}

const CONSERVATION_TYPES = new Set(['number', 'integer', 'decimal', 'currency', 'money', 'percent', 'duration']);

/**
 * 哪一列的上限是哪一列：`Map<field, ceilingField>`。
 *
 * `record.paidTotal > record.totalAmount` 拒绝的是「已付超过总额」，所以 paidTotal 的上限是
 * totalAmount；`record.totalAmount < record.paidTotal` 是同一句话的另一种写法，读出来必须是
 * 同一个答案 —— 读错方向比读不出来更糟。`>=` 同理（「不得达到」），`&&` / `||` 按
 * `record-invariants.ts` 的 `terms` 拆开逐句读：合取里的每一句都是一条上限，保守但不会错。
 * 两边都得是这一实体声明的数值列，否则这句话说的不是守恒。
 */
export function conservationCeilings(fields, rules, entity = null) {
  const numeric = new Set((fields ?? [])
    .filter(field => field?.name && CONSERVATION_TYPES.has(String(field.type ?? '').toLowerCase()))
    .map(field => field.name));
  const ceilings = new Map();
  for (const rule of rules ?? []) {
    if (!rule || typeof rule !== 'object') continue;
    if (entity && rule.entity && rule.entity !== entity) continue;
    const refuse = rule.effect?.refuse;
    if (typeof refuse !== 'string') continue;
    for (const term of refuse.split(/\s*\|\|\s*/u)) {
      for (const clause of term.split(/\s*&&\s*/u)) {
        const match = CONSERVATION_CLAUSE.exec(clause.trim());
        if (!match) continue;
        const [, left, operator, right] = match;
        if (left === right || !numeric.has(left) || !numeric.has(right)) continue;
        // 「拒绝 left > right」→ left 的上限是 right；「拒绝 left < right」→ right 的上限是 left。
        if (operator === '>' || operator === '>=') ceilings.set(left, right);
        else ceilings.set(right, left);
      }
    }
  }
  return ceilings;
}

const PATTERN_SAMPLED_TYPES = new Set(['text', 'string', 'email', 'phone', 'url', 'code', 'longtext']);

function unconstrainedValueForField(field, index, zh, relationPool, identity, slot = 0) {
  const type = field.sourceType === 'autonumber' ? 'autonumber' : String(field.type ?? 'text').toLowerCase();
  // Written and then thrown away, so do not write it — the same branch and the same
  // reason `generation-governance.mjs` has one (`if (providerStripsField(field)) return
  // null;`, before *its* required check for exactly this case). The local provider drops
  // `email`, `phone` and anything marked `sensitive` on the way into the database whatever
  // the plan carries, because a demo does not open holding invented contact details.
  //
  // This side had no such branch, and `required` then routed those fields to the
  // unresolved marker. Measured on an HR console: `Candidate.email`, `JobApplication`/
  // `Interview`/`JobOffer.candidateEmail`, `Interview.interviewerEmail` and
  // `LeaveRequest.employeeEmail` came back as 116 cells of 待补充 across five entities, and
  // `fixture-quality` reported every one of them as 「These reach the page as written …
  // answer them with `fixtures --review`」. Both halves of that were false: the provider
  // had already dropped them so nothing reached any page, and answering them in review
  // changes nothing, because the next apply drops the answer too. The run had no way to
  // learn that from the message and the only move it left was a review pass that could not
  // work.
  //
  // `value-vocabulary.mjs` reached this conclusion first and says so where its email
  // pattern would have gone («No email pattern, deliberately»). Absence is what that
  // decision looks like from here: a required field the platform refuses to invent is not
  // a field a reviewer can fill, and a marker claims otherwise.
  if (providerStripsField(field)) return undefined;
  // 见 `blankByDeclaredDefault`：产品自己说了留空有默认语义，缺席就是那个值。
  if (blankByDeclaredDefault(field)) return undefined;
  if (Array.isArray(field.options) && field.options.length > 0) {
    // 见 `decorrelatedRow`:取的是转置之后的行号,不是 `index`。只重排,不增删 —— 取值的多重集
    // 与改之前逐个相同,所以只声明了一个选项的列仍旧整列同值,而分组之后的一列一定在走动。
    const row = decorrelatedRow(index, field.stateCycle ?? 0, field.recordCount ?? 0, field.options.length);
    const pick = at => field.options[at % field.options.length];
    // 多值列要真的多值。
    //
    // 这一行原本对所有闭集列一视同仁地返回**一个**值。`multiSelect` 的存储是数组
    // （`demo-fixtures.ts` 会把标量裹成 `[value]`），所以单值也能入库、也能渲染——每一行
    // 恰好一枚 chip。产品于是从来演示不出「可多选」这件事，而请求里写着「故障类型（多选）」
    // 的那一条判据看的正是这个。
    //
    // 一到三个，随行数走而不是随机：第一行一个、下一行两个、再下一行三个，然后回头。既让读者
    // 一眼看出这列可以装多个，又保留了「只选一个」这个同样真实的常态。取的是相邻的不同选项，
    // 不是同一个值重复——重复会被唯一性判据和读者同时看穿。
    if (MULTI_VALUE_FIELD.test(String(field.type ?? ''))) {
      const width = Math.min(field.options.length, 1 + ((row + slot) % 3));
      return Array.from({ length: width }, (unused, step) => pick(row + slot + step));
    }
    return pick(row + slot);
  }
  if (field.relationEntity) {
    const pool = relationPool.get(field.relationEntity);
    // `pool[index % pool.length]` gave two relation fields pointing at the *same*
    // target the same record — `BanquetOrder.plannerLead` and `.salesOwner` both
    // 员工1号 on every row, `ServiceTask.createdBy` and `.supervisor` likewise. SKILL.md
    // named this an unhandled edge case; forge's own fixtures gate fails it as "one
    // value copied into two fields", so it is a blocker, not a wart. `slot` counts the
    // relation fields aimed at that one entity, so each takes a different record from
    // the pool. A pool of one still collides — nothing can fix that without inventing
    // records — and the pairing check tolerates it, since there is no second value.
    if (pool && pool.length > 0) {
      // 一个只有几条记录的关系池也是一个闭集,和 `options`、和小词表池没有区别:实测
      // `DepositTransaction.mealPeriod` 指向只有 4 条记录的 `DiningPeriod`,而状态轮转正好是
      // 4 —— 于是每一条「已付款」的押金都记在「早餐」上。判据与出口都在 `decorrelatedRow`。
      const pick = (decorrelatedRow(index, field.stateCycle ?? 0, field.recordCount ?? 0, pool.length)
        + slot) % pool.length;
      // Never hand back this record's own identity as its relation's value. Two entities
      // can draw identities from the same vocabulary family (服务任务 and 服务子任务执行
      // both match 任务), and when the per-entity offsets happen to coincide the child's
      // own identity and its `parentTask` come out as the same string — which
      // `fixture-integrity` reports as "one value copied into two fields", correctly.
      // Widening the vocabulary would only make the coincidence rarer; refusing the
      // collision at the point it happens removes it.
      if (pool[pick] === identity && pool.length > 1) return pool[(pick + 1) % pool.length];
      return pool[pick];
    }
    return undefined; // reported by the caller, never guessed
  }
  // 一列声明了 `validation.pattern`,值就得长那个样子 —— 词表和身份兜底都造不出
  // `^(?:\d{2})(?:\s+\d{2})*$`。能采样的先采样;采不出(交替、断言之类)再走下面的老路。
  // 只对文本型:日期、数字、关系、媒体各有自己的形状,格式不是它们的事。
  if (typeof field?.validation?.pattern === 'string' && PATTERN_SAMPLED_TYPES.has(type)) {
    const sample = sampleFromPattern(field.validation.pattern, index + slot);
    if (sample !== undefined) return sample;
  }
  // `index % 2` gave every boolean field on a record the same value, so records 0 and
  // 2 of an entity whose fields are *all* boolean came out byte-identical apart from
  // the identity — forge's own `fixture-integrity.mjs` rejects exactly that ("repeats
  // one record: ... differ in nothing else"), and a real 15-toggle settings entity in
  // a hotel-operations product failed on it. Each boolean field instead reads one bit
  // of the record index, so the record's booleans *are* the binary form of its index
  // and no two records can collide. `booleanSlot` counts booleans only, not the field's
  // position among all fields: a first attempt used the raw position, every slot from
  // the second on divided an index of 0..2 down to a constant, and the same two records
  // came back identical on the very next run.
  // 行号先按状态轮转转置一次(见 `decorrelatedRow`):`index` 的二进制位与 `states[i % cycle]`
  // 同周期,于是一块按状态分组的看板里同一个开关整列同值。转置是单射,「两条记录的布尔组合
  // 不可能相同」这条原有保证一个字没动。
  //
  // 第二个开关还要多一步。转置之后同一组里的行号是**连续**的,连续的号只在低位上不同,所以
  // 第 1 位、第 2 位…… 在组内仍旧恒定 —— 实测 `Tenant` 的「启用经典4列小桌台模式」与「启用简约
  // 4列小桌台模式」两列,每组两行,第二列每组同值。把第 0 位异或进来就够了:第 0 位在组内一定
  // 在动,异或之后每一位都跟着动。位向量整体仍是一个双射((b0, b1^b0, b2^b0, …) 可逆),所以
  // 上面那条保证仍旧成立。
  if (type === 'boolean') {
    const row = decorrelatedRow(index, field.stateCycle ?? 0, field.recordCount ?? 0, 2);
    const at = Math.min(slot, 30);
    return ((((row >> at) & 1) ^ (at === 0 ? 0 : row & 1)) === 1);
  }
  // A percentage over 100 and a rating of 30 are wrong in every industry, so they are
  // wrong here rather than in the review pass: `10 * (index + 1) + slot` was one formula
  // for seven declared types, and two of them carry a range the formula does not know
  // about. Measured on the shared generator: `percent` reached 120 at the twelfth record
  // and `rating` produced 10, 20, 30 on every entity that declares one — a five-star
  // scale rendered as 30, in every generated app that has a rating field.
  if (type === 'percent') return 5 + fixtureShuffle(((index + slot) * 17) % 91, 91, SHUFFLE_PERCENT);
  if (type === 'rating') return 1 + fixtureShuffle(((index + slot) * 2) % 5, 5, SHUFFLE_RATING);
  // The same two scales again, reached through the label instead of the type.
  //
  // `type: 'rating'` was the fix for a rating of 30 and it only fixed the fields that
  // *declare* the type. Measured on a delivered 自由潜 site: `评分（1-5 星）` is declared
  // `number`, so the shared numeric formula gave its three reviews 10, 20 and 30 stars, on
  // the customer-facing testimonial page. A contract writes what the field means in its
  // label far more reliably than in its type — the label there even carries the scale — and
  // nothing was reading it. `numericScale` is where a number learns its own range; see
  // there for why a stated range outranks a guessed family.
  // 这一列是另一列的一部分(见 `derivedCountSlots`)。放在 `numericScale` **之前**:
  // 「已预订人数」既是一个部分,也命中 `COUNT_FIELD` 的 1–24 上界,而两条里更具体的是关系——
  // 总容量 40 的那一行,已预订 24 是有话可说的,已预订 5 只是另一个不相干的数。
  //
  // 整体用同一个函数算一遍,而不是照着 `10*(index+1)+slot` 重推:整体自己也可能是有界的,
  // 手推出来的会是一个页面上不存在的数。递归只有一层——基数必须命中 `WHOLE_COUNT`,
  // 而部分必须不命中,所以基数永远不是别人的部分。
  if (field.baseCountField) {
    const whole = Number(valueForField(
      {
        ...field.baseCountField,
        ownerEntity: field.ownerEntity,
        recordCount: field.recordCount,
        stateCycle: field.stateCycle,
      },
      index, zh, relationPool, identity, field.baseCountSlot ?? 0,
    ));
    if (Number.isFinite(whole)) {
      if (Array.isArray(field.countComplementOf)) {
        const taken = field.countComplementOf.reduce(
          (sum, ratio) => sum + Math.round(whole * ratio), 0,
        );
        // 减出来的,不是再抽一次:两列的情形因此正好加成整体,而不是各自小于它。
        return Math.max(0, whole - taken);
      }
      return Math.max(0, Math.round(whole * (field.countRatio ?? 0.5)));
    }
  }
  // 见 `RANK_FIELD`:名次的值域是**行数**,不是任何声明出来的区间,所以它排在 `numericScale`
  // 之前 —— 「排序」这类词一个数值族都不命中,而「名次(1-10)」这种把区间写进标签的会命中区间族,
  // 两条里更具体的是名次。一份 N 行的名单,名次只能是 1…N 的一个排列,而排列正是 `fixtureShuffle`。
  if (['number', 'integer', 'decimal'].includes(type)
    && RANK_FIELD.test(`${field?.label ?? ''} ${field?.name ?? ''}`)) {
    const rows = Math.max(1, Math.trunc(Number(field.recordCount)) || RANK_ROWS_FALLBACK);
    return 1 + fixtureShuffle(index % rows, rows, SHUFFLE_RANK + slot);
  }
  const scale = numericScale(field);
  if (scale) {
    // 见 `numericScale` 的 `peak`：每 `PEAK_CYCLE` 行里固定一行贴近上限。
    if (scale.peak !== undefined && (index + slot) % PEAK_CYCLE === PEAK_CYCLE - 1) return scale.peak;
    return scale.min + scaleRung(index, slot, scale) * scale.unit;
  }
  // Money is read as money, and `10 * (index + 1)` is not.
  //
  // The shared formula gave the first three records 10, 20 and 30, which a `number` column
  // carries fine — a quantity of 10 is a quantity — and a currency column does not: the
  // dashboard tile that sums this entity now prints that total as a headline figure, and
  // a sales console opening on 「本期金额 ¥60.00」 reads as a product whose numbers are
  // broken rather than as a demo. Deterministic and distinct per (index, slot) the same
  // way the old one was, so the same-value-in-two-columns check is unaffected.
  if (type === 'currency' || type === 'money') {
    // A second money column on the same record is not a second independent draw when it
    // names itself a *discount* of the first. Measured on the hotel console's 菜品库, the
    // most-looked-at page in the product: 价格 ¥1,200 beside 会员价 ¥2,830 on one row, and
    // the next row's 价格 was the previous row's 会员价. Nothing was malformed and the
    // page still said something false about the business — a member price above the list
    // price is a contradiction a reader sees before they read anything else.
    //
    // `moneyAt` is the same formula either way, so the base is recomputable from the slot
    // alone and this stays a pure function of (index, slot). 80% and rounded to ten keeps
    // it a plausible member price rather than an arithmetic joke, and keeps it distinct
    // from the base.
    if (typeof field.baseMoneySlot === 'number') {
      // `settledFactor` 是装配循环按这一行的状态算出来的（见 `settledMoneyFactor`），比标签
      // 自己的比例更晚也更具体；没有它时仍旧是纯 (index, slot) 的函数。
      const ratio = typeof field.settledFactor === 'number'
        ? field.settledFactor
        : derivedMoneyRatio(field);
      return Math.round(moneyAt(index, field.baseMoneySlot) * ratio / 10) * 10;
    }
    return moneyAt(index, slot);
  }
  if (['number', 'integer', 'decimal', 'duration'].includes(type)) {
    // 一列**没有**声明区间、也不属于上面任何一族的数。旧写法是 `10 * (index + 1) + slot`,
    // 也就是 10, 20, 30, … —— 这是 `fixture-integrity` 那条 note 说的「在数数,不在选值」的
    // 教科书形状,而且列越长越明显:一份服务任务的 `排序` 印出来是 10/30/50/70/90/110。
    //
    // 没有声明区间不等于可以发任意量级。这里给的是一个**无量纲的小整数**,和 10/20/30 是同一
    // 个量级家族(注释里那句「一个没有单位的数量,10、20、30 是合适的」照旧成立),只是不再等差:
    // 格数取 96,与 7 互质,所以同一行的两列仍旧必不相等。
    return PLAIN_COUNT_FLOOR
      + fixtureShuffle(((index + slot) * 7) % PLAIN_COUNT_RUNGS, PLAIN_COUNT_RUNGS, SHUFFLE_PLAIN);
  }
  // An `autonumber` is a document number: the sequence a business quotes down the phone.
  // It had no branch at all, so it depended entirely on the field's label happening to
  // match a code-shaped vocabulary entry, and where the label missed it fell to the last
  // resort at the bottom of this function -- `${identity}·${readable}` -- which puts the
  // field's own name in its value. Measured on a field-service product: `工单号` and
  // `上门单号` rendered as `WO-0001·工单号` and `服务请求1号·ticketNo`, in the *first
  // column* of every list page, on the entity the whole product is about. Three of that
  // app's thirteen entities declare an autonumber primary field; across the pack corpus
  // it is 30 entities in 15 packs, and every one of them showed the field name to a user.
  //
  // Even the label-matched half was wrong in a quieter way: the vocabulary returns codes
  // like `GBJD-021`, `XLRP-118`, `QZYP-347` -- unique and code-shaped, but not a
  // sequence, and a column labelled 编号 that jumps around is not a document number. So
  // this runs ahead of the vocabulary rather than behind it.
  //
  // ASCII prefix in a Chinese product on purpose: 单号 are written `WO-0001` in Chinese
  // business software too. `slot` is deliberately not in the number -- two autonumber
  // fields on one entity are two independent sequences, and both starting at 1 is
  // correct; they cannot collide because they are different columns.
  if (type === 'autonumber' || type === 'sequence' || type === 'serial') {
    if (field.autonumberFormat) {
      // 同一支 `autonumberIdentity`,不是第二份抄写:这里和 `identityFor` 里那一处
      // 曾经是两段一模一样的算式,而主字段走的是那一处、非主字段走的是这一处 ——
      // 两边任何一处改了就分叉,而分叉的样子正是「同一列两种格式」。
      const formatted = autonumberIdentity(field.autonumberFormat, index);
      if (formatted) return formatted;
      const format = field.autonumberFormat;
      const padding = format.padding ?? 4;
      if (!Number.isInteger(padding) || padding < 1 || padding > 12) throw new Error('Invalid autonumber padding');
      if (format.date && !['YYYYMMDD', 'YYYYMM', 'YYYY'].includes(format.date)) throw new Error('Invalid autonumber date format');
    }
    return `${autonumberPrefix(field.ownerEntity ?? field.name)}-${String(index + 1).padStart(4, '0')}`;
  }
  // Every date field on one record used to read the same day and every datetime the
  // same instant, because only the record index moved them — `CustomerProfile.birthday`
  // and `.anniversary` came out as the same 2026-08-26 on all three rows. `slot` walks
  // each further field of the same kind a fixed distance further back, so two date
  // fields on one record can no longer land on the same value.
  // Which *direction* a date runs is the field's own, and every date used to run one way:
  // a few days into the past. Measured on a medical product, `Patient.birthDate` came out
  // as yesterday — a patient one day old, on every row — and a `有效期` / `expiry` field
  // gets the mirror defect, expiring before the record exists.
  //
  // Only two label families are read, and both are as unambiguous across industries as
  // `做法` is: a birth date is a birth date in a clinic, a school and an HR system alike.
  // Everything else keeps the recent-past default, which is right for the operational
  // records that make up most of a contract (created, ordered, visited, paid).
  // Both ends in one field, as an ISO 8601 interval — `2026-08-15/2026-08-19`.
  //
  // `dateRange` is declared by 6 fields across 5 shipped packs and was handled by nothing:
  // no generator branch, no formatter branch, no input control. So the column existed on
  // every surface that declared it and was empty on every record, which the visual pass
  // reports as `1 column(s) empty on every row — dateRange (0/16)`, and the form rendered a
  // plain text box for it. Same class as the file/image fields that had no control until
  // somebody looked.
  //
  // One string rather than `{ start, end }`: the value travels through CSV export, the
  // page's own search box, `formatFieldValue` and a form input, all of which take a scalar,
  // and an object would have had to be special-cased in each. A slash-separated pair of ISO
  // dates sorts correctly, is machine-readable, and if anything ever renders it raw it
  // still reads as a range rather than as `[object Object]`.
  //
  // The end reuses the range ladder above (1/4/7/10 days) for the same reason it exists
  // there: a span that sweeps freely lands on another dated field's fixed position.
  if (type === 'daterange') {
    const shift = dateShift(field, index, slot, 'date');
    const at = days => {
      const d = new Date();
      d.setHours(12, 0, 0, 0);
      if (shift.years) d.setFullYear(d.getFullYear() + shift.years);
      d.setDate(d.getDate() + days);
      return d.toISOString().slice(0, 10);
    };
    // 同一个打散过的行号 —— 用裸 `index` 算跨度会让跨度和起点各走各的。
    const spanRow = dateRow(index);
    return `${at(shift.days)}/${at(shift.days + 1 + DATE_SLOT_STEP_DAYS * (((spanRow + slot) * 5) % 4))}`;
  }
  if (type === 'date' || type === 'datetime' || type === 'timestamp') {
    const shift = dateShift(field, index, slot, type);
    const d = new Date();
    // Local noon before any arithmetic, for both kinds. `toISOString` reports UTC, so a
    // generator run at 08:30 in +08:00 sliced yesterday's date out of today's `new Date()`
    // and one run at 21:00 in -05:00 sliced tomorrow's — an off-by-one in every date the
    // product ships, visible only to whoever runs it outside UTC. Noon is further from
    // either boundary than any offset on earth.
    d.setHours(12, 0, 0, 0);
    if (shift.years) d.setFullYear(d.getFullYear() + shift.years);
    d.setDate(d.getDate() + shift.days);
    if (type === 'date') return d.toISOString().slice(0, 10);
    // The clock is the business day's, not the build machine's — see `businessClock`.
    d.setHours(shift.clock.hour, shift.clock.minute, 0, 0);
    return d.toISOString();
  }
  // A locator is the second and third type this generator must not invent a value for.
  //
  // `url` and `video` had **no branch at all**, so both fell through to the text
  // vocabulary below and were answered by whatever the *label* happened to match. Two
  // failure modes come out of that one omission, and the corpus has both:
  //
  //   - the label matches, and prose lands in a locator column. Measured over the 417
  //     shipped packs: a `url` labelled 文件地址 seeded 「和平路 128 号 3 层」, one labelled
  //     文档链接 seeded 「服务协议」, and 纪念视频（YouTube 链接） -- typed `video`, drawn as an
  //     embedded player -- seeded 「首页主视觉」. `field-render.tsx` renders the first as an
  //     anchor and the last as a player, so every one of those rows ships a control that
  //     navigates nowhere or plays nothing.
  //   - the label misses, the value is absent, and `narrowEmptyColumns` then takes the
  //     column off the list surface as "a fact absent from every generated row" -- which
  //     it is not: it is a fact this generator declined to invent. Measured on a delivered
  //     brand site: the song list lost its download column, the video page lost its watch
  //     column and the platform page lost its link column, so the three things the product
  //     exists to do were absent from it and every static gate was green.
  //
  // 8 of the corpus's 68 url/video fields hit the first, 60 the second. `isUninventable`
  // below is the one list both this branch and the narrowing read, so a column that is
  // empty *by this decision* is never mistaken for a column the business left empty.
  //
  // A file field is the one type this generator must not invent a value for.
  //
  // It fell through to the `${identity}·${label}` last resort and produced
  // `归档版式·模板文件` -- which `field-render.tsx` then renders as an anchor, because the
  // declared type says the value is a file, so every seeded row carried a link that
  // navigates to a relative path nothing serves. A photograph can be a real photo of the
  // wrong subject; there is no equivalent for a document, and a fabricated one is a
  // control that lies about what it does.
  //
  // Absent is the honest answer, and the record simply arrives without an attachment --
  // which is what `EntityForm`'s picker is for. A *required* one cannot be absent (the
  // fixture gate refuses the record), so it gets a real file instead of a fake link: a
  // one-line text placeholder, inline, that downloads and opens and says what it is.
  if (LOCATOR_TYPES.has(type)) return undefined;
  if (['file', 'attachment', 'document'].includes(type)) {
    if (!field.required) return undefined;
    const label = String(field.label ?? field.name ?? '');
    const note = zh
      ? `示例文件：${label}（${identity ?? ''}）。请在表单中上传真实文件替换它。`
      : `Placeholder for ${label} (${identity ?? ''}). Upload a real file to replace it.`;
    const name = encodeURIComponent(`${identity ?? label}.txt`);
    // 带上 `;sha256=`，因为服务端会核对它。
    //
    // `uploadValueProblem`(local-sqlite 的 `upload-values.ts`)对 `file`/`image` 字段最后
    // 两道检查是「有没有 64 位小写 hex 的摘要」和「这个摘要对不对得上载荷的字节」。上面这个
    // 占位文件过得了文件头、扩展名与 MIME 三关，却停在倒数第二关：`模板文件 缺少 SHA-256
    // 哈希`。于是**每一个带必填 file 字段的实体**，种子行都写不进去。
    //
    // 而浏览器那条路是好的：`entity-form.tsx` 的 `sha256Of` 自己算一个、用 `withFileDigest`
    // 挂上去，preview 服务在 `http://localhost` 上是 secure context，`crypto.subtle` 在。
    // 同一列两个写入方、只有一个满足服务端的形状，这才是缺陷；那道检查不是。
    //
    // 摘要必须**真算**，而且算的就是下面这同一个 buffer：填一个常量 hex 只是把「缺摘要」换成
    // 「摘要不匹配」——服务端自己会重算一遍再比。
    const bytes = Buffer.from(note, 'utf8');
    const digest = createHash('sha256').update(bytes).digest('hex');
    return `data:text/plain;charset=utf-8;name=${name};sha256=${digest};base64,${bytes.toString('base64')}`;
  }
  if (IMAGE_FIELD_TYPES.has(type)) {
    const photos = field.photoPool ?? photosFor(
      `${field.ownerLabel ?? ''} ${field.ownerEntity ?? ''} ${field.label ?? ''} ${field.name ?? ''}`,
      field.productText,
      field.ownerLabel ?? '',
    ).photos;
    // Real photo ids, not a path built out of the field's name.
    //
    // This used to return `photo-${field.name}-record-${n}`, which is a well-formed
    // https URL on the right host and resolves to **HTTP 404** — measured, on a real
    // run's own output: `photo-topbackgroundimage-record-1` returns 404 while the three
    // ids below all return 200. And forge's fixtures gate says outright that "browser QA
    // tolerates those two hosts being unreachable", so a fabricated path passes every
    // gate this flow runs and ships a broken image to whoever opens the page. A product
    // whose photographs are all broken images is the single most visible way generated
    // output reads as unfinished, and nothing in the pipeline was able to see it.
    //
    // What this still does not claim: these are generic stock photographs cycled in a
    // fixed order, not pictures *of* the record. Subject-matching a photo to a dish, a
    // pet or a room is the semantic judgment this deterministic path has never claimed
    // to make (see the module comment) — it is the difference between a placeholder that
    // looks like a photograph and one that is the right photograph. A real photo of the
    // wrong subject is a better default than a broken image, and a worse one than a
    // model pass over the fixtures; both of those remain true at once.
    // `photoStart` deals from the deck in order; the hash is what a caller that does not
    // set one still gets. The hash is a fine *spread* and a bad *layout*: measured on the
    // generated coffee landing page, three entities sharing one six-photo pool landed on
    // starts 3, 5 and 0, so consecutive sections overlapped by two of their three cards
    // and every repeat sat exactly one section below its first showing -- 601px apart on
    // a 900px-tall viewport, which is the one arrangement a reader cannot miss. A pool
    // smaller than the page needs will repeat no matter what is done here; where the
    // repeat lands is the whole of what this can still decide.
    //
    // `slot` is dropped when a start is dealt, because `dealPhotoStarts` has already done
    // the job `slot` was doing here and done it better: adding a constant back on top
    // would shift a whole run and re-overlap the runs the cursor separated, and a
    // constant cannot see that two different pools share a photograph anyway. What it
    // must not do is drop `slot` and leave nothing in its place — that was the furniture
    // catalogue's `heroImage`/`galleryImage` failure; see `dealPhotoStarts`.
    // A pool shorter than the record count has no good answer here, only a report.
    //
    // `photoPoolForCount` tops the tagged pool up from `NEUTRAL_PHOTOS`, and when the tag
    // *is* the neutral pool the top-up adds nothing — so a five-state entity with an
    // untagged image field got four photographs and dealt one of them twice, and forge's
    // fixtures gate failed the plan this generator had just written
    // (`` `preview`: 5 records share 4 image(s) ``). Reproduced end to end on the household
    // console that prompted this; a real run answered it by hand-editing
    // `industry/fixture-plan.json`, the one thing this path exists to make unnecessary.
    //
    // Leaving the surplus records blank was tried and measured: the same gate rejects that
    // too (`media field with no value … 1 of 5 records are blank`). Lowering the record
    // count is refused by a third rule — `validateFixturePlan` fails an entity that does
    // not cover every declared state. Three constraints, and with a short pool no plan
    // satisfies all three, so the fix is the supply: `NEUTRAL_PHOTOS` is sized in
    // `photo-library.mjs` against the corpus's longest lifecycle, and `photoSupplyGaps`
    // below names the entity when even that is not enough, instead of shipping a plan whose
    // failure message says nothing about pools.
    // An empty pool is an answer, not an absence of one: `photosFor` returns it for a
    // configuration entity, where every photograph this generator could reach would be a
    // photograph *of something else*. Withheld the same way `valueForField` withholds a
    // text value it has no key for — a wrong picture is the image-field version of
    // printing a column heading inside its own column.
    //
    // Guarded rather than left to arithmetic: `% 0` is `NaN`, `photos[NaN]` is `undefined`,
    // and the template below would have shipped `images.unsplash.com/undefined` — a broken
    // tile, which is the one outcome worse than no tile. Every record of the entity is
    // blank together, so `narrowEmptyColumns` drops the column instead of drawing a
    // heading over a row of gaps.
    if (photos.length === 0) return null;
    // 先问记录自己:名字里有 扇贝/佛跳墙/酸梅汤 的,配海鲜/汤/饮品,而不是按实体的池子发牌。
    // 一张实体里同一主题的两道菜不重复(按实体记已发过的),主题池发完了才回到实体池。
    const own = subjectPhotoFor(field, identity, index, photos);
    if (own) return `https://images.unsplash.com/${own}?auto=format&fit=crop&w=800&q=60`;
    const pick = field.photoStart === undefined
      ? (photoOffset(field.ownerEntity) + index + slot) % photos.length
      : (field.photoStart + index) % photos.length;
    return `https://images.unsplash.com/${photos[pick]}?auto=format&fit=crop&w=800&q=60`;
  }
  // Before the `${identity}·${label}` last resort: a value that looks like what this
  // field holds. Keyed on the label, seeded by the record index plus this field's own
  // variance slot, so two fields matching the same pattern on one record still differ.
  //
  // Chinese-locale products only, the same gate `identityFor` has carried since it was
  // written — and the half that was missing. Every value in that table is Chinese, and
  // nothing here asked what language the product is in, so an `en-US` medical laboratory
  // derived from a real PRD rendered its patient records as 临江主厅 / 商务简餐 /
  // 亲子欢聚宴: Chinese text in an English product, in a domain that is not the
  // vocabulary's. `zh` is already threaded through this function for exactly this kind of
  // decision; it just was not asked here.
  // Always asked, never gated here: `vocabularyValue` holds the language rule itself, and
  // its language-free half — codes, clock times, colours, queue numbers — is right for a
  // product in any language. Gating the call was the first cut and it handed an `ar-SA`
  // product `Layla Hassan code` for a field labelled `Sample code`.
  // The same rule `identityFor` applies to an identity field labelled 统计周期, for the
  // field that is not the identity: `SalesPerformanceView` is keyed by `staffName` and
  // carries `periodLabel` beside it, and that column read 「2026年Q3 销售业绩·统计周期」.
  // A period is a period wherever it sits on the record.
  if (IDENTITY_PERIOD_FIELD.test(`${field.label ?? ''} ${field.name ?? ''}`.toLowerCase())) {
    return periodIdentity(index + slot, zh);
  }
  // `vocabularySlot` and not `slot`: the offset that separates two fields drawing from one
  // vocabulary pattern has to be counted *within that pattern*. `slot` is a field's rank
  // among its own type family, a number with no relation to any pool's size, so two fields
  // whose ranks differed by a multiple of the pool length read the identical value on every
  // record — 客户姓名/销售姓名 (13 and 7, pool 6), 客户姓名·性别/接待人 (23 and 11, pool 6),
  // 内容字体颜色/类型颜色 (6 and 34, pool 4). It falls back to `slot` for a caller that did
  // not compute one, which is every caller outside this file's own seeding loop.
  // 一个只有几个取值的词表池就是一个闭集,和声明出来的 `options` 没有区别:`性别` 的池子是
  // 「男 / 女」,而实测那六张客户卡全是「男」—— 这一列走的正是这里,不是上面的 `options` 分支。
  // 池子多大由 `vocabularyPattern` 说了算(它已经把 size 交出来了),撞不撞由 `decorrelatedRow`
  // 里那条整除判据说了算:名字池(几十个)算出来不撞,一个字节都不会动。
  const vocabularyAt = decorrelatedRow(
    index, field.stateCycle ?? 0, field.recordCount ?? 0, field.vocabularyPoolSize ?? 0,
  ) + (field.vocabularySlot ?? slot);
  const vocabulary = vocabularyValue(field, vocabularyAt, field.language);
  if (vocabulary !== undefined) {
    // Never this record's own identity, for the reason the relation branch above gives:
    // the identity is the value in the first column of every list and the title of every
    // card, so a second column repeating it is one business value in two columns — which
    // is what `fixture-quality` calls "one value copied into two fields", and since that
    // check became a `verify` failure it is what blocks the apply.
    //
    // The two lists overlap by construction. `identityFor` draws 包厢/宴会厅 records from
    // 兰亭包厢、紫竹包厢、三楼多功能厅 and the vocabulary answers a 包厢 *field* from
    // 牡丹包厢、兰亭包厢、临窗雅座, so the hotel console's 小程序预订配置 shipped
    // 包厢选项 = 包厢缩略图 = 兰亭包厢 on 2 of its 12 records. Widening either list only
    // makes the coincidence rarer; stepping to the next value removes it, and the step is
    // safe because the pattern's own modulo brings it back inside the pool.
    if (vocabulary === identity) {
      // Stepping by one lands on the *next sibling's* value for this record, which trades
      // the collision for a different one: the first cut of this stepped 包厢缩略图 off the
      // identity and straight onto 包厢提示语, and the same gate failed on that pair
      // instead. `vocabularySpan` is how many fields share the pool, so a step of that size
      // clears all of them at once and the pattern's own modulo brings it back inside.
      const step = Math.max(1, field.vocabularySpan ?? 1);
      const next = vocabularyValue(field, vocabularyAt + step, field.language);
      // A pool no larger than the family it feeds has nowhere to step to — `next` comes
      // back identical — and the pairing check tolerates that, the same way it does a
      // relation whose target ships one record.
      if (next !== undefined && next !== identity) return next;
    }
    return vocabulary;
  }

  // The last resort, and what it must not be.
  //
  // It used to be `${identity}·${readable}` — the record's name, a separator, and the
  // field's own label. Structurally unique, clears the pairing check by construction, and
  // it is the name of the column printed inside the column. Measured on a delivered 自由潜
  // site, fifteen cells across five fields: the 考证套餐 price cards sold
  // 「基础套餐·对应证书等级」, the departure list gave its meeting point as
  // 「出行团期3号·集合地点」. Those pages are the product's shopfront, and a shopfront
  // showing its own schema reads as a database that got loose, not as a business.
  //
  // The reason it survived so long is that it was *safe*: it passed `echoesLabel`, which
  // only ever looked at the front of a value, and it could not collide with a sibling. Both
  // of those are properties of a string nobody should be reading, which is the tell.
  //
  // Absence is the honest answer and it is now the default. The vocabulary above says what
  // this generator knows; where it says nothing, nothing is what is true, and a record that
  // simply arrives without a 所在海域 is a record with one fact missing rather than a record
  // asserting a fact that is really a column heading. This is the rule the icon table states
  // for itself in the same words — an unmatched entity gets no icon at all, not a random
  // one, because a wrong one asserts something and the assertion is false.
  //
  // A *required* field cannot be absent: the caller reports it unresolved and forge rejects
  // the record. That one gets a marker that reads as a marker in the product's own language
  // — not a plausible value, on purpose, because a required column that nothing can fill is
  // something a reviewer should see rather than something to disguise. `fixture-integrity`
  // knows this exact string and exempts it from the same-value-in-two-columns check, which
  // exists to catch one business value copied into two columns and would otherwise fire on
  // two columns that are both honestly empty.
  if (!field.required) return undefined;
  // Three deterministic families, and the only place they are allowed to speak: everything
  // above has declined and the next two lines print 「待补充」 on every row of a column the
  // product cannot hide. The tables and the argument are at the end of `value-vocabulary.mjs`;
  // the *snapshot* half is here because the value it copies lives in `relationPool`, which
  // that file has never seen.
  //
  // Measured over the 417 industry packs, before and after, on `placeholderFields`' own probe:
  // **499 fields / 152 packs -> 400 / 149**, and field-by-field against the previous commit,
  // **gain 99, lost 0, re-routed 0**. The last two are zero by construction rather than by
  // luck — these run only after every other rule has declined — and that is the gain/lost/
  // re-routed discipline this file's vocabulary states for any widening of a key list.
  const copied = snapshotValue(field, index, zh, relationPool, identity);
  if (copied !== undefined) return copied;
  const fallback = requiredFallbackValue(field, vocabularyAt, field.language);
  if (fallback !== undefined) return fallback;
  // A body of text and a table cell are the same decision wearing different sizes. A
  // required 评价正文 rendered as the bare marker reads as a cell that failed to load; the
  // longer form says the same thing — nothing is known — in a shape that fits the space the
  // surface gives it, the way the required-`file` branch above writes a real one-line file
  // instead of a fake link. Neither states a fact about the business.
  if (['richtext', 'longtext', 'textarea', 'markdown'].includes(type)) {
    // Absent, unless something downstream needs a value. What this used to write is
    // `寄养房型1号 的房型说明说明。` — the identity, the field's own label, and the word
    // 说明 again, which is the label-echo the fixture-quality gate exists to catch, printed
    // as the body copy of a consumer product's catalogue card.
    //
    // A long-text field is prose about the record: a room's description, a service's care
    // note, a dish's story. There is no sentence a deterministic generator can write that
    // is true of one, and the honest options are a wrong sentence or none. The rest of this
    // file already chose for the two other fields with the same property — a `file` is
    // absent rather than a fabricated link, an `image` is absent rather than a label in an
    // `src` — and this is the third.
    //
    // Required is the exception, for the same reason it is there: the plan validator
    // refuses a record missing a required field, so a wrong sentence beats a blocked apply.
    // `--review` is the pass that turns either into real copy.
    if (!field.required) return undefined;
    // Required prose still needs a value for schema validity, but copying the record's
    // identity into it makes two business fields identical on every row (for example
    // traineeName/content). Use the explicit unresolved marker the integrity gate already
    // recognises, so the UI is honest and the two columns do not impersonate one fact.
    return zh ? UNRESOLVED_LONGTEXT_ZH : UNRESOLVED_LONGTEXT_EN;
  }
  return zh ? UNRESOLVED_TEXT_ZH : UNRESOLVED_TEXT_EN;
}

// Exported for this package's own tests. Forge's `fixture-integrity.mjs` exempts these from
// its same-value-in-two-columns check by *prefix*, restated there rather than imported: a
// gate that imported the generator it judges would pass whatever the generator decided.
export const UNRESOLVED_TEXT_ZH = '待补充';
export const UNRESOLVED_TEXT_EN = 'To be provided';
export const UNRESOLVED_LONGTEXT_ZH = '待补充：此处为示例数据占位，请替换为真实内容。';
export const UNRESOLVED_LONGTEXT_EN = 'To be provided — placeholder for sample data; replace with real content.';

// The two openings every marker above starts with, and the ones `generation-governance.mjs`
// writes on the other side of the pipeline. Prefix, not equality, for the reason
// `fixture-integrity.mjs` gives: the long-form variants open with the short one, and a
// future variant will too.
const UNRESOLVED_PREFIXES = [UNRESOLVED_TEXT_ZH, UNRESOLVED_TEXT_EN];

// The states a record can only be in *because* a step already ran. Read off the lifecycle's
// own transitions -- a state that is some transition's `to` is a state something moved the
// record into -- and off declaration order only when the payload declared no transitions,
// which is the same order `bootstrap-selection.mjs` deals states in.
export function statesPastStart(stateField) {
  const transitions = Array.isArray(stateField?.transitions) ? stateField.transitions : [];
  const reached = transitions.map(entry => String(entry?.to ?? '').trim()).filter(Boolean);
  if (reached.length > 0) return new Set(reached);
  const options = (stateField?.options ?? [])
    .map(option => String(option?.value ?? option ?? '').trim())
    .filter(Boolean);
  return new Set(options.slice(1));
}

// A `filledBy` field holds the *result* of a step somebody other than the creator takes,
// and the seeding loop deals states round-robin -- so row 0 opens the queue in its starting
// state and row 1 already carries the state that says the step is done. Nothing filled the
// result. Measured on this repo's own fitness run: `ClientQuestion` seeded 已回复 with an
// empty 教练回复, and `ExerciseSubmission` seeded 已评估 with an empty 教练评语. That is not
// a blank cell -- it is the product asserting in its own voice that a coach answered, and
// then showing no answer, which is worse than either half alone.
//
// Absent stays right on a row still in the starting state: a queue whose pending rows are
// empty is a queue, and that is the surface this field exists to drive. Past that state the
// field carries exactly the obligation `required` carries -- the record is not truthful
// without it -- so it is resolved the same way `required` is, and by the same code: the
// vocabulary where it has an answer, and otherwise the marker that reads as a marker.
// Nothing here invents what a coach said.
//
// Text-shaped only, and deliberately. `valueForField`'s required branch answers a text or a
// long text with a marker, but a required `relation` it cannot resolve is reported
// `unresolved` and blocks `--apply`. Promoting one of those would trade a record that
// overstates itself for a run that does not finish, which is not a trade worth making for a
// field the payload already said is optional.
const FILLED_BY_PROMOTABLE = new Set(['text', 'longtext', 'richtext', 'textarea', 'markdown']);

export function owesFilledBy(field, state, pastStart) {
  if (typeof field?.filledBy !== 'string' || field.filledBy.trim() === '') return false;
  if (field.required) return false;
  if (!FILLED_BY_PROMOTABLE.has(String(field.type ?? 'text').toLowerCase())) return false;
  const value = String(state ?? '').trim();
  return value !== '' && pastStart.has(value);
}

// The mirror of `owesFilledBy`, and the same reasoning read the other way round.
//
// `owesFilledBy` says a row past the opening state owes the result of the step that moved
// it. This says a row that has *not* reached the end owes nothing about the end: a 离职日期
// on an employee the same record calls 待入职, a 关闭时间 on a job the same record calls
// 招聘中. The seeding loop deals states round-robin and then fills every field of every row,
// so a terminal moment was stamped on all of them.
//
// Measured on a delivered HR console: every one of its twelve employees carried both an
// 入职日期 and a 离职日期, four of them while standing in 待入职. The acceptance review read
// it as data that contradicts itself — 「待入职员工却已有历史入离职日期」 — and it is the
// same class of defect as an empty 教练回复 on a 已回复 row: the product asserting in its
// own voice something the rest of the record denies.
//
// Terminal is read off the machine rather than named: a state no transition leaves is where
// a record stops. Declaration order answers a lifecycle that declares options and no
// transitions, the same fallback `statesPastStart` takes.
//
// Two exclusions, both measured over the 416 packs. A 结束日期 / `endDate` is the far end of
// a *range* — a budget, a sprint and a campaign all carry one from the day they are planned
// — and 6 of the 13 fields a looser pattern reached were exactly that. A 计划关闭 is planned
// too. Neither is a moment the lifecycle produces, so neither is here.
const TERMINAL_MOMENT = /离职|终止日期|终止时间|结案|归档|销户|(?<!计划|预计|预期)关闭(?:日期|时间)|解决时间|完成时间|完成日期|取消时间|退回时间|[a-z](?:Closed|Ended|Completed|Terminated|Cancelled|Canceled|Resolved|Archived)At\b|\b(?:closed|completed|terminated|cancelled|canceled|resolved|archived)At\b/u;

export function terminalStates(stateField) {
  const transitions = Array.isArray(stateField?.transitions) ? stateField.transitions : [];
  const options = (stateField?.options ?? [])
    .map(option => String(option?.value ?? option ?? '').trim())
    .filter(Boolean);
  if (transitions.length === 0) {
    return new Set(options.slice(-1));
  }
  const leaves = new Set(transitions
    .flatMap(entry => (Array.isArray(entry?.from) ? entry.from : [entry?.from]))
    .map(value => String(value ?? '').trim())
    .filter(Boolean));
  const reachable = new Set(transitions.map(entry => String(entry?.to ?? '').trim()).filter(Boolean));
  const ends = [...new Set([...options, ...reachable])].filter(
    state => state !== '' && !leaves.has(state) && !leaves.has('*'),
  );
  // A machine every one of whose states leaves somewhere — a cycle — has no end, and
  // withholding on it would withhold everywhere. Then this rule does not apply.
  return new Set(ends);
}

// 一条迁移的 `sideEffects` 盖哪一列,那一列就只在**到达那个状态**的行上有值。
//
// `completedAt: {{ $now }}` 写在「待处理 → 已完成」那条边上,说的是「完成时间是完成时盖的」。
// 而可选列按槽位稀疏地填,于是实测一份律所种子:两行「已取消」带着完成时间,两行「已完成」
// 反而没有 —— 产品用自己的声音说了句自相矛盾的话,而 `withheldUntilTerminal` 管不到它,
// 因为已取消也是终态。契约已经把答案写在边上了,播种器照着读:盖的行必填,其余行不填。
// 只认 `{{ $now }}` 一类的时刻戳;写字面量的 sideEffect 是别的意思,不进这张表。
export function stampedFieldStates(stateField) {
  const map = new Map();
  for (const edge of Array.isArray(stateField?.transitions) ? stateField.transitions : []) {
    const effects = edge?.sideEffects;
    const to = String(edge?.to ?? '').trim();
    if (!effects || typeof effects !== 'object' || !to) continue;
    for (const [name, value] of Object.entries(effects)) {
      if (!/\$now\b/u.test(String(value))) continue;
      if (!map.has(name)) map.set(name, new Set());
      map.get(name).add(to);
    }
  }
  return map;
}

export function withheldUntilTerminal(field, state, terminal) {
  if (field?.required) return false;
  if (terminal.size === 0) return false;
  const type = String(field?.type ?? '').toLowerCase();
  if (!['date', 'datetime', 'timestamp'].includes(type)) return false;
  if (!TERMINAL_MOMENT.test(`${field?.label ?? ''} ${field?.name ?? ''}`)) return false;
  const value = String(state ?? '').trim();
  return value !== '' && !terminal.has(value);
}

// 一张床同时说两句话。
//
// 「三个老人样例全部与床位状态冲突：退住老人仍占床、在住老人使用维修床、请假老人床位被标记
// 空闲」——一份养老控制台交付后的验收评审。成因是播种的基本形状：床位和老人各自成批生成，
// 床位状态轮着发，老人的 `bed` 关系从池子里取，两边谁也没看过谁。每个值都合法，放在一起就是
// 产品自己在打自己的脸——而这是读者在读任何别的东西之前先看见的一列。
//
// 这里只认契约自己写下来的词，不认实体叫什么名字。一个「资源」实体是这样被认出来的：它有一
// 个选项字段，选项里同时有「空着」和「被占着」两个词。语料标定 413 个包、1,453 个实体、2,466
// 个带选项字段：**命中 16 个**，其中 5 个是「库存态」（SparePart/DrugInventory/InventoryLot/
// MaterialInventory/ExamRoom，选项形如 Available/Low stock/Reserved）——把「预留 / Reserved」
// 移出占用词表就全部消失，因为预留是一种声索，不是一次占用。
const FREE_STATE = /空闲|可用|待租|待售|未占|闲置|available|free|vacant|idle/iu;
const BUSY_STATE = /占用|使用中|已租|已售|已借出|入住|occupied|in ?use|checked ?out|rented|taken/iu;

// 占用方那一侧的门槛：它自己的生命周期里要有一个「把东西交回去」的终态。这一条把观测类实体
// 挡在外面——QCResult（Pending review/Reviewing/Passed/Failed）、PickTask（Todo/Picking/
// Checked/Short）、EnergyMeterReading（根本没有状态字段）都指向资源，但没有一个占用它。
//
// `checked out` **不在**这份词表里，尽管它看起来像「出去了」：图书馆的 Loan 是
// [Checked out/Overdue/Returned/Lost]，借出中正是「持有中」，归还才是释放。把它读成释放会让
// 每一本外借的书都显示在架上——方向整个反过来。同理不收 完成/Completed/Closed/Cancelled：
// 那是事情办完了，不是东西还回来了。
//
// 语料上剩 3 对真阳性：CopyItem←Loan(Returned)、RentableUnit←LeaseContract(Terminated)、
// Bed←InpatientAdmission(Discharged/Transferred)。三对都是真的占用关系，而第三对正是这次
// 养老床位的同一个形状。
const RELEASED_STATE = /退住|退租|退房|退场|迁出|离场|离店|出院|转院|归还|交还|解除|终止|returned|released|vacated|discharged|transferred|terminated|moved ?out/iu;

// 占用方的另一头：还没拿到手的状态。一个「待入住」的老人、一份「申请中」的入住登记、一张
// 「草稿」租约都指着一张床，而床还空着。实测（2026-09-08，医养 f22）：12 位老人里 4 位待入住、
// 4 位已退住，12 张床全被指着 —— 这里把待入住也算成持有，12 张床没有一张空闲，`--apply`
// 以 `Bed missing states 空闲` 拒绝自己生成的计划，跑了 7 次 fixtures 才过。
// `pending` 在这里只看占用方自己的状态列，观测类实体早被 `releasedStates` 的门槛挡在外面。
const NOT_YET_STATE = /待入住|待办理|待分配|待确认|待审核|待审批|申请中|候补|排队|预约中|草稿|pending|awaiting|applied|requested|queued|wait ?list|draft/iu;

/** The states in which a claimant points at a resource it does not hold yet. */
export function notYetStates(fields) {
  const notYet = new Set();
  for (const field of fields ?? []) {
    for (const option of field?.options ?? field?.values ?? []) {
      const value = typeof option === 'string' ? option : option?.value ?? option?.label ?? '';
      if (!value) continue;
      // The contract's own polarity outranks the word list: an option declared `pending`
      // is not-yet whatever it is called.
      if ((typeof option === 'object' && option?.category === 'pending') || NOT_YET_STATE.test(value)) {
        notYet.add(value);
      }
    }
  }
  return notYet;
}

const optionValues = field => (field?.options ?? field?.values ?? [])
  .map(option => (typeof option === 'string' ? option : option?.value ?? option?.label ?? ''))
  .filter(value => value !== '');

// 这个实体是不是一份「可被占用的资源」，以及它的空/占两个值分别是哪一个。
export function occupancyStateField(fields) {
  for (const field of fields ?? []) {
    const options = optionValues(field);
    if (options.length < 2) continue;
    const free = options.find(value => FREE_STATE.test(value));
    const busy = options.find(value => BUSY_STATE.test(value));
    if (!free || !busy) continue;
    return { field: field.name, free, busy };
  }
  return null;
}

// 这个实体是不是「占着别人东西的一方」，以及它的哪些状态意味着已经交回去了。
export function releasedStates(fields) {
  const released = new Set();
  for (const field of fields ?? []) {
    for (const value of optionValues(field)) {
      if (RELEASED_STATE.test(value)) released.add(value);
    }
  }
  return released;
}

// 只有状态列在变的实体，不碰。
//
// 这条减法是为了不把一个缺陷换成另一个：`validateFixturePlan` 按整条元组给记录去重，一个只有
// [名称, 状态] 两列的资源实体，状态原本是轮着发的、正是它区分开各行的那一列——一旦按占用统一
// 成同一个值，六条记录就只剩名字不同，`--apply` 会直接以 `FIXTURE_PLAN_INVALID` 拒绝。
// 改前不会发生，改后才会，所以这一条必须在这里。
function stateIsTheOnlyVariance(records, stateField) {
  if (records.length < 2) return false;
  const others = new Set();
  for (const record of records) {
    others.add(JSON.stringify(Object.fromEntries(
      Object.entries(record).filter(([name]) => name !== stateField),
    )));
  }
  return others.size === records.length
    && records.every(record => Object.keys(record).filter(name => name !== stateField).length <= 1);
}

// 库存数量和它自己的流水账对不上。
//
// 「库存当前数量与出入库流水无法对账」——同一份验收评审的另一条。成因和床位那条一样：物品的
// `库存数量` 走数字阶梯，出入库记录各自成批生成，没有一处把两边加起来看过。
//
// 这一条比占用难，难在**符号不在契约里**。语料标定：413 个包里有 24 个库存型数值字段、4 个带
// 出入库词表的选项字段，但**没有一对**构成「库存字段 + 带类型和数量的关联流水」——没有实例
// 可以拿来标定方向。而真实生成的那一份是 `[入库/出库/退货/调拨]`：调拨没有源和目的地就没有
// 符号（它在组织内部搬，总量不变），退货是入是出取决于是谁的退货，契约两句都没说。
//
// 所以只给**无歧义的词**签符号。`退货` 和 `调拨` 按「不改变在库量」计，这是一个**已决定的
// 口径**而不是回避：调拨在组织内部搬、总量不变；退货在货真的被重新上架之前不是在库量，
// 而「谁的退货」这件事没有一份契约写过（本仓库的口径由使用方定过一次：退货不计入在库）。
// 两者都会原样报进 `neutral`，好让读账的人看见这一步是怎么算的。
//
// 三家词表都认不出的词才进 `unsigned` —— 那才是真的没人拍过板、需要人来答的一句。没有流水
// 指向的物品不动：那是期初结存，不是账不平。
const STOCK_LEVEL = /库存|现存|存量|结存|on ?hand|stock|inventory/iu;
// 阈值不是存量。语料里 `最低库存`/`安全库存`/`minStock` 有 6 个，按存量去改会把补货线写成当前量。
const STOCK_THRESHOLD = /最低|最高|安全|警戒|上限|下限|\bmin|\bmax|safety|reorder|threshold/iu;
const MOVEMENT_IN = /入库|收货|采购入|退回入|receipt|inbound|receive|restock/iu;
const MOVEMENT_OUT = /出库|发货|领用|出货|报损|issue|outbound|ship|dispatch|consume|write ?off/iu;
// 已拍板为「不改变在库量」的词。顺序上先问进、再问出、最后问这一家：`退回入库` 同时命中
// 「退回」和「入库」，它是一笔入库，不是一次中性移动。
const MOVEMENT_NEUTRAL = /退货|退回|退料|调拨|转仓|移库|transfer|return/iu;
const MOVEMENT_QTY = /数量|件数|个数|\bqty\b|quantity/iu;
const NUMERIC_TYPES = new Set(['number', 'integer', 'decimal']);

export function stockLevelField(fields) {
  return (fields ?? []).find(field => NUMERIC_TYPES.has(String(field?.type ?? '').toLowerCase())
    && STOCK_LEVEL.test(`${field?.label ?? ''} ${field?.name ?? ''}`)
    && !STOCK_THRESHOLD.test(`${field?.label ?? ''} ${field?.name ?? ''}`)) ?? null;
}

// 一份流水账要同时给出三样东西才算数：指向谁、这一笔是进是出、多少。少一样就不是账。
export function movementLedger(fields, resource) {
  const relation = (fields ?? []).find(field => field?.relationEntity === resource);
  if (!relation) return null;
  const kind = (fields ?? []).find(field => {
    const options = optionValues(field);
    return options.some(value => MOVEMENT_IN.test(value))
      && options.some(value => MOVEMENT_OUT.test(value));
  });
  if (!kind) return null;
  const quantity = (fields ?? []).find(field => NUMERIC_TYPES.has(String(field?.type ?? '').toLowerCase())
    && MOVEMENT_QTY.test(`${field?.label ?? ''} ${field?.name ?? ''}`));
  if (!quantity) return null;
  const rest = optionValues(kind)
    .filter(value => !MOVEMENT_IN.test(value) && !MOVEMENT_OUT.test(value));
  return {
    relation: relation.name,
    kind: kind.name,
    quantity: quantity.name,
    neutral: rest.filter(value => MOVEMENT_NEUTRAL.test(value)),
    unsigned: rest.filter(value => !MOVEMENT_NEUTRAL.test(value)),
  };
}

// 一个带 `where` 的合计，两边都得有行。
//
// 声明了 `where` 的 `rollup` 说的是「只有过了这一条的子行算数」。种子里的那一列由闭集轮转
// 填：第 i 行取 `options[i % m]`。而子行指向哪个父行同样是轮转：第 i 行取 `pool[i % n]`。
// 两个轮转一撞上共因子，**某个父行的所有子行就只会拿到同一个值** —— 指向它的行要么全过、
// 要么全不过。
//
// 实测一份会计台账：6 个科目、12 条分录行、`posting` 两个取值。gcd(6,2)=2，于是
// ACC-0001/0003/0005 的分录行全是 `unposted`，科目表上这三行的借方、贷方、余额一律 0.00 —
// 一张旗舰页面的一半是空的。另一半也没好到哪去：没有任何一个科目同时有「算数的」和「不算数
// 的」非零行，所以那个过滤器从产品上根本看不出来在工作。
//
// 这里不去改轮转本身：`gcd(n,m) > 1` 时任何步长都消不掉这个别名，而闭集轮转「早早覆盖每个
// 取值」的性质是别处一堆判据在依赖的。改的是结果——按父行分组，把 `where` 那一列重述到
// 「至少一行过、至少一行不过」，并且只动那一列。
//
// 判据是两条，按供给递降：
//   * 一个父行只有一条非零子行 → 让它**过**。合计因此非零，那一行不再是一片 0.00。
//   * 有两条以上 → 至少一条过、至少一条不过。过滤器于是在产品上看得见：合计小于把所有行
//     加起来的那个数，而两个数都在页面上。
//
// 只重述读得懂的闭集列。`where` 写的是数值区间、或那一列没有 options 时，这里什么都不做 ——
// 编一个不在闭集里的值，比一列 0.00 更坏。
function rollupWhereValues(where, options) {
  const values = options.map(option => (option && typeof option === 'object' ? option.value : option));
  if (!where || typeof where.field !== 'string' || values.length === 0) return null;
  if (where.equals !== undefined) {
    const failing = values.find(value => value !== where.equals);
    return values.includes(where.equals) && failing !== undefined
      ? { passing: where.equals, failing } : null;
  }
  if (Array.isArray(where.notIn) && where.notIn.length > 0) {
    const passing = values.find(value => !where.notIn.includes(value));
    const failing = values.find(value => where.notIn.includes(value));
    return passing !== undefined && failing !== undefined ? { passing, failing } : null;
  }
  if (Array.isArray(where.in) && where.in.length > 0) {
    const passing = values.find(value => where.in.includes(value));
    const failing = values.find(value => !where.in.includes(value));
    return passing !== undefined && failing !== undefined ? { passing, failing } : null;
  }
  return null;
}

/**
 * `rollup` 声明住在 `industry/final-app-definition.json`，不在投影出来的契约里。
 *
 * `projectContract` 是白名单，逐键重建，而 `rollup` 不在名单上 —— `client/src/contract.ts`
 * 里 grep 不到这个词。第一版这条 post-pass 读的是投影契约，于是在真产品上一行都没重述，而
 * 单元测试全绿:测试自己造的 fields 当然带着 rollup。声明在哪里就从哪里读。
 */
export async function rollupFieldsFor(appRoot) {
  const raw = await readFile(path.join(appRoot, 'industry/final-app-definition.json'), 'utf8')
    .catch(() => null);
  if (!raw) return null;
  let parsed;
  try { parsed = JSON.parse(raw); } catch { return null; }
  const app = parsed?.app ?? parsed;
  const entities = Array.isArray(app?.entities) ? app.entities : [];
  const declared = entities.filter(entry => (entry?.fields ?? []).some(field => field?.rollup));
  if (declared.length === 0) return null;
  return new Map(entities.map(entry => [entry?.name, entry?.fields ?? []]));
}

// 隔了一跳的那一半：要重述的是祖父行，而一个祖父行可能被好几个父行的子行共用。
//
// 贪心，两遍。先保证**每个父行都有一条算数的子行**（它的合计因此非零），再保证整批里至少
// 还留着一条不算数的（过滤器因此在页面上看得出来）。祖父行是共用的，所以第二遍只翻那些
// 「翻了也不会让任何父行重新变空」的行 —— 翻不动就不翻，一列 0.00 比一个错的合计好查。
function reconcileHoppedRollup({ rows, children, rollup, hop, choice, numberOf }) {
  // 关系那一头认两个键：种子写 primaryField，表单写 id。这个仓库已经为「只按 id 查」付过
  // 一次代价，所以两种都收下 —— 这里连 primaryField 是哪一列都不必知道，一行里任何一个
  // 值等于那个引用就算命中。
  const byKey = new Map();
  for (const row of rows) {
    for (const value of [row?.id, ...Object.values(row ?? {})]) {
      if (typeof value === 'string' && value !== '' && !byKey.has(value)) byKey.set(value, row);
    }
  }
  const identify = child => byKey.get(child?.[hop.via]) ?? null;
  // 父行 → 它那些非零子行的祖父行。
  const perParent = new Map();
  const ownersOf = new Map();
  for (const child of children) {
    if (numberOf(child?.[rollup.field]) === 0) continue;
    const parent = child?.[rollup.via];
    const grand = identify(child);
    if (parent === undefined || parent === null || parent === '' || !grand) continue;
    if (!perParent.has(parent)) perParent.set(parent, []);
    perParent.get(parent).push(grand);
    if (!ownersOf.has(grand)) ownersOf.set(grand, new Set());
    ownersOf.get(grand).add(parent);
  }
  if (perParent.size === 0) return 0;
  const passes = row => row?.[hop.field] === choice.passing;
  let restated = 0;
  // 与直接那一半同一条：一个声明出来的取值不能被这趟重述清空，计划校验器要求每个取值都
  // 至少有一行。
  const census = new Map();
  for (const row of rows) {
    const value = row?.[hop.field];
    census.set(value, (census.get(value) ?? 0) + 1);
  }
  const set = (row, value) => {
    const before = row[hop.field];
    if (before === value) return;
    if ((census.get(before) ?? 0) <= 1) return;
    census.set(before, census.get(before) - 1);
    census.set(value, (census.get(value) ?? 0) + 1);
    row[hop.field] = value;
    restated += 1;
  };
  for (const owners of perParent.values()) {
    if (owners.some(passes)) continue;
    // 影响面最小的那一个：它带过去的父行最少。
    const pick = owners.reduce((narrowest, row) =>
      (ownersOf.get(row)?.size ?? 0) < (ownersOf.get(narrowest)?.size ?? 0) ? row : narrowest);
    set(pick, choice.passing);
  }
  // 一条都不算数的行都没有的话，过滤器在产品上看不出来。翻一个不会让任何父行重新变空的。
  const all = [...ownersOf.keys()];
  if (all.every(passes)) {
    const spare = all.find(row => [...(ownersOf.get(row) ?? [])].every(parent =>
      (perParent.get(parent) ?? []).some(other => other !== row && passes(other))));
    if (spare) set(spare, choice.failing);
  }
  return restated;
}

/**
 * 投影契约扔掉的那些字段声明，从 `final-app-definition.json` 补回来。
 *
 * `projectContract` 是白名单：不在名单上的键不会出现在 `client/src/contract.ts`，而这个文件
 * 读的就是那份契约。于是 `valueForField` 里那段读 `field.autonumberFormat` 的代码**在任何真
 * 实产品上都跑不到** —— 它只在单元测试手搓的字段对象上成立。
 *
 * 代价是可见的：请求逐字写着「报价编号 ETA-YYYYMM-NNNN」，payload 也照着声明了，而种子里是
 * `QUO-0001`（这个文件自己的缩写回落），服务端新建的记录却是 `ETA-202609-0001`。同一张表里
 * 两种单号，静态门全绿。
 *
 * 只补**这个文件读得到、而投影扔掉了**的键，一个也不多：多补一个就是在这里悄悄引入第二份
 * 契约。`rollup` 走的是 `rollupFieldsFor`，那一条是同一个根因的另一半。
 */
function transitionKey(entry) {
  const from = (Array.isArray(entry?.from) ? entry.from : [entry?.from]).map(value => String(value ?? '').trim()).sort();
  return `${from.join('|')}=>${String(entry?.to ?? '').trim()}`;
}

function restoredTransitions(projected, declared) {
  if (!Array.isArray(declared) || declared.length === 0) return undefined;
  // 投影把状态列上的 `transitions` 整个拿走了（边住在契约的生命周期里，不在字段上），于是
  // `terminalStates` 只能按「最后一个选项」猜终态：一份检验台账把「完成时间」写在了已取消的
  // 记录上、从已完成的记录上扣掉。字段上没有边就整段补回，有边就只补 `sideEffects`。
  if (!Array.isArray(projected)) return declared.map(entry => ({ ...entry }));
  const effects = new Map(declared
    .filter(entry => entry?.sideEffects && typeof entry.sideEffects === 'object')
    .map(entry => [transitionKey(entry), entry.sideEffects]));
  if (effects.size === 0) return undefined;
  let changed = false;
  const merged = projected.map(entry => {
    if (entry?.sideEffects !== undefined) return entry;
    const sideEffects = effects.get(transitionKey(entry));
    if (!sideEffects) return entry;
    changed = true;
    return { ...entry, sideEffects };
  });
  return changed ? merged : undefined;
}

export function withDroppedDeclarations(fieldsByEntity, definition) {
  const app = definition?.app ?? definition;
  if (!app?.entities) return fieldsByEntity;
  const declared = new Map((app.entities ?? []).map(entity => [entity?.name, entity?.fields ?? []]));
  const merged = new Map();
  for (const [name, fields] of fieldsByEntity) {
    const source = new Map((declared.get(name) ?? []).map(field => [field?.name, field]));
    merged.set(name, (fields ?? []).map(field => {
      const declaredField = source.get(field?.name);
      const format = declaredField?.autonumberFormat;
      // `sourceType` 是同一个根因的第三处：`unconstrainedValueForField` 靠
      // `field.sourceType === 'autonumber'` 才走编号分支，而投影也把它扔了。于是主字段
      // （`identityFor` 直接读 `autonumberFormat`）按格式播，**非主字段**却落回词表——
      // 实测一份设备台账：`Reparatur.orderNo`（主字段）是 `202609000001`，同一份契约里
      // `Geraet.inventoryNo` 播成 `2026-4838`、`Vertrag.contractNo` 播成 `GBJD-021`、
      // `Standort.objectId` 是「待补充」，三个都声明了 `autonumberFormat`。
      const sourceType = declaredField?.sourceType === 'autonumber' && field?.sourceType === undefined
        ? 'autonumber' : undefined;
      // 投影保留了转移边的 `from`/`to`/`requireFields`，扔掉了 `sideEffects`——而
      // `transitionWrittenStates` 要读的正是它。按 `from`+`to` 对齐补回，只补这一个键。
      const transitions = restoredTransitions(field?.transitions, declaredField?.transitions);
      // `validation.pattern` 同一个理由:服务端按它拒(`field-values.ts`),投影不带它。播种器不知道
      // 格式,就往一个有格式的列里写「待补充」,而产品自己的行为测试拿这一行去建记录 —— 实测一份
      // 彩票产品:`Dezenas apostadas tem um formato incorreto`,product-tests 门红,verify blocked。
      const pattern = declaredField?.validation?.pattern;
      if (format === undefined && sourceType === undefined && transitions === undefined
        && typeof pattern !== 'string') return field;
      return {
        ...field,
        ...(format === undefined ? {} : { autonumberFormat: format }),
        ...(sourceType === undefined ? {} : { sourceType }),
        ...(transitions === undefined ? {} : { transitions }),
        ...(typeof pattern === 'string' ? { validation: { ...(field?.validation ?? {}), pattern } } : {}),
      };
    }));
  }
  return merged;
}

// 改写过状态的行，把那个状态的时间戳一起补上。
//
// `reconcileFilteredRollups` / `reconcileOccupancy` 会把一部分子行的状态**改写**成合计要数的
// 那个值（洗车店：两条 Recibido 被改成 Entregado，好让每位客户都有一条算进「累计消费」的行）。
// 改的只是状态列；而契约在那条边上声明了 `sideEffects: { entregadoEn: "{{ $now }}" }` —— 运行时
// 每次真的推到 Entregado 都会盖这个戳，种子改写出来的 Entregado 却没有。后果不是一格空白：
// `reports[]` 按业务日期分月，`period-report.ts` 对一条没有日期的计入行**整张报表** 500，
// 「月度收入」页面在交付产品上是一片空白，而 fixtures 门只报「有一列没人填」。
//
// 所以在改写之后走一遍：一行的状态是 X，进入 X 的边有 `{{ $now }}` 形状的 sideEffect，而那一列
// 还空着，就补一个时间 —— 取这一行已有的最晚时刻往后 30 分钟，一行一个日期都没有时取计划里
// 同一实体其他行的最晚时刻。状态机来自 `industry/domain-plan.json`（客户端合同不带 sideEffects）。
// 只补空的，不动作者写过的值；一个不进任何状态的行什么都不发生。
// 与上面 `stampedFieldStates` 是同一件事的两半：那边管**生成**时哪些行该有戳，这边管**改写状态之后**
// 被漏掉的戳——改写发生在生成之后，所以两处都要在。
const STAMP_TEMPLATE = /^\{\{\s*\$now\s*\}\}$|^\$now$/u;

export async function stateMachinesFor(appRoot) {
  try {
    const plan = JSON.parse(await readFile(path.join(appRoot, 'industry/domain-plan.json'), 'utf8'));
    return Array.isArray(plan?.stateMachines) ? plan.stateMachines : [];
  } catch {
    return [];
  }
}

export function stampTransitionTimestamps(entities, stateMachines) {
  const report = [];
  const instantOf = value => {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/u.test(value)) {
      const parsed = Date.parse(value);
      return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
  };
  const isoOf = ms => new Date(ms).toISOString().replace(/\.\d{3}Z$/u, '.000Z');
  for (const machine of Array.isArray(stateMachines) ? stateMachines : []) {
    const entry = entities.find(candidate => candidate?.entity === machine?.entity);
    const rows = Array.isArray(entry?.records) ? entry.records : [];
    const stateField = machine?.field;
    if (!stateField || rows.length === 0) continue;
    const stampsInto = new Map();
    for (const edge of machine.transitions ?? []) {
      const to = typeof edge?.to === 'object' ? edge.to?.value : edge?.to;
      const stamps = Object.entries(edge?.sideEffects ?? {})
        .filter(([, value]) => typeof value === 'string' && STAMP_TEMPLATE.test(value.trim()))
        .map(([field]) => field);
      if (typeof to === 'string' && stamps.length > 0) {
        stampsInto.set(to, [...new Set([...(stampsInto.get(to) ?? []), ...stamps])]);
      }
    }
    if (stampsInto.size === 0) continue;
    const planLatest = Math.max(...rows.flatMap(row => Object.values(row ?? {}).map(instantOf))
      .filter(value => value !== null), Number.NEGATIVE_INFINITY);
    let stamped = 0;
    for (const row of rows) {
      const state = row?.[stateField];
      const fields = typeof state === 'string' ? stampsInto.get(state) ?? [] : [];
      for (const field of fields) {
        const current = row[field];
        if (current !== undefined && current !== null && current !== '') continue;
        const own = Math.max(...Object.values(row).map(instantOf).filter(value => value !== null),
          Number.NEGATIVE_INFINITY);
        const base = Number.isFinite(own) ? own : Number.isFinite(planLatest) ? planLatest : Date.now();
        row[field] = isoOf(base + 30 * 60_000);
        stamped += 1;
      }
    }
    if (stamped > 0) report.push({ entity: machine.entity, stateField, stamped });
  }
  return report;
}

export function reconcileFilteredRollups(entities, fieldsByEntity) {
  const byEntity = new Map(entities.map(entry => [entry.entity, entry]));
  const numberOf = value => {
    const parsed = typeof value === 'number' ? value : Number(String(value ?? '').replace(/[\s,]/gu, ''));
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const report = [];
  for (const entry of entities) {
    const parents = Array.isArray(entry.records) ? entry.records : [];
    if (parents.length === 0) continue;
    for (const field of fieldsByEntity.get(entry.entity) ?? []) {
      const rollup = field?.rollup;
      if (!rollup || rollup.aggregate !== 'sum' || typeof rollup.field !== 'string') continue;
      if (typeof rollup.via !== 'string' || !rollup.where) continue;
      const child = byEntity.get(rollup.entity);
      const rows = Array.isArray(child?.records) ? child.records : [];
      if (rows.length === 0) continue;
      const childFields = fieldsByEntity.get(rollup.entity) ?? [];
      const column = childFields.find(candidate => candidate?.name === rollup.where.field);
      // `where` 可以问子行**自己的单据**的状态 —— 「只统计已批准分录下的行项」。那一列是子行
      // 上一个 `lookupField`,值不在子行里,在子行指向的那一行上。要重述的于是是**祖父行**
      // 那一列,而不是子行的任何一列。
      //
      // 这是同一条规则往上走了一跳:一个合计,两边都得有行。不跟上去的话,别名只是搬了个家 ——
      // 实测:12 条分录轮转 5 个审批状态,只有 2 条是 approved,于是 6 个科目里 4 个的借贷两栏
      // 都是 0.00,而那正是这一整页要给人看的东西。
      const hop = column?.lookupField;
      const grandparents = hop && typeof hop.entity === 'string' && typeof hop.via === 'string'
        && typeof hop.field === 'string'
        ? { spec: hop, entry: byEntity.get(hop.entity),
          column: (fieldsByEntity.get(hop.entity) ?? []).find(f => f?.name === hop.field) }
        : null;
      const options = grandparents ? grandparents.column?.options ?? [] : column?.options ?? [];
      const choice = rollupWhereValues(
        grandparents ? { ...rollup.where, field: hop.field } : rollup.where, options);
      if (!choice) continue;
      if (grandparents) {
        const rows = Array.isArray(grandparents.entry?.records) ? grandparents.entry.records : [];
        if (rows.length === 0) continue;
        const restated = reconcileHoppedRollup({
          rows, children: byEntity.get(rollup.entity)?.records ?? [], rollup, hop, choice, numberOf,
        });
        if (restated > 0) {
          report.push({ parent: entry.entity, column: field.name, child: hop.entity,
            field: hop.field, restated, passing: choice.passing, failing: choice.failing });
        }
        continue;
      }

      const groups = new Map();
      for (const row of rows) {
        const key = row?.[rollup.via];
        if (key === undefined || key === null || key === '') continue;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(row);
      }
      let restated = 0;
      // 一个声明出来的取值不能被这趟重述**清空**。
      //
      // 计划校验器要求闭集里每一个取值都至少有一行 —— 而这趟为了让每个父行都有一条算数的
      // 子行，可能把某个取值的最后一行也翻走。实测：一份租赁台账的 `direction` 被翻到
      // 一条 `expense` 都不剩，`--apply` 答 `FinanceRecord missing states expense`，
      // 而报出来的像是播种器的问题，其实是这一段自己造成的。
      //
      // 所以每次改写之前先数一数：这一行现在的取值只剩它一个了，就不动它。宁可少铺一个
      // 父行的合计，也不能让一整个状态从演示数据里消失。
      const census = new Map();
      for (const row of rows) {
        const value = row?.[rollup.where.field];
        census.set(value, (census.get(value) ?? 0) + 1);
      }
      const set = (row, value) => {
        const before = row[rollup.where.field];
        if (before === value) return;
        if ((census.get(before) ?? 0) <= 1) return;
        census.set(before, census.get(before) - 1);
        census.set(value, (census.get(value) ?? 0) + 1);
        row[rollup.where.field] = value;
        restated += 1;
      };
      // **只在还缺的时候翻**,不是每个父行都铺一对。
      //
      // 这一段原本无条件把每组的第一行写成 `passing`、最后一行写成 `failing`,父多子少时几乎
      // 翻遍整表。实测 Lawvia Pro:8 个客户 4 个带 `where` 的合计，20 条手写的收支流水被改了
      // 5 处 —— 一笔「vekâlet ücreti」(律师费收入) 被写成支出、一张「İptal edilen ... faturası」
      // (已作废的发票) 被写成收入，页面上的收入表里躺着支出。作者手写的值是有语义的,重述是
      // 为了让「带 where 的合计」在演示数据上看得出来,而那件事只要**存在**一对就成立。
      //
      // 判据与上面 `reconcileHoppedRollup` 那一半对齐(它一直是这么写的):每个父行至少有一条
      // 算数的子行(否则那一列每行都空),整份语料至少有一条不算数的(否则过滤器看不出来)。
      // round-14 的积压第 1 条写的就是这句话。
      const passes = row => row?.[rollup.where.field] === choice.passing;
      const counted = [];
      for (const group of groups.values()) {
        // 只有非零行说得动这个合计。全零的一组重述了也还是 0.00。
        const nonzero = group.filter(row => numberOf(row?.[rollup.field]) !== 0);
        if (nonzero.length === 0) continue;
        counted.push(...nonzero);
        if (!nonzero.some(passes)) set(nonzero[0], choice.passing);
      }
      // 一条都不算数的行都没有的话,过滤器在产品上看不出来。翻一个不会让任何父行重新变空的。
      if (counted.length > 0 && counted.every(passes)) {
        const spare = counted.find(row => (groups.get(row?.[rollup.via]) ?? []).some(
          other => other !== row && numberOf(other?.[rollup.field]) !== 0 && passes(other)));
        if (spare) set(spare, choice.failing);
      }
      if (restated > 0) {
        report.push({ parent: entry.entity, column: field.name, child: rollup.entity,
          field: rollup.where.field, restated, passing: choice.passing, failing: choice.failing });
      }
    }
  }
  return report;
}

export function reconcileStock(entities, fieldsByEntity) {
  const report = [];
  for (const entry of entities) {
    const records = Array.isArray(entry.records) ? entry.records : [];
    if (records.length === 0) continue;
    const level = stockLevelField(fieldsByEntity.get(entry.entity) ?? []);
    if (!level) continue;
    const ledgers = [];
    for (const other of entities) {
      if (other.entity === entry.entity) continue;
      const ledger = movementLedger(fieldsByEntity.get(other.entity) ?? [], entry.entity);
      if (ledger) ledgers.push({ ...ledger, entry: other });
    }
    if (ledgers.length === 0) continue;

    const movements = new Map();
    const unsigned = new Set();
    const neutral = new Set();
    for (const ledger of ledgers) {
      for (const value of ledger.unsigned) unsigned.add(value);
      for (const value of ledger.neutral) neutral.add(value);
      for (const row of Array.isArray(ledger.entry.records) ? ledger.entry.records : []) {
        const target = row?.[ledger.relation];
        if (target === undefined || target === null) continue;
        const kind = String(row?.[ledger.kind] ?? '');
        const sign = MOVEMENT_IN.test(kind) ? 1 : MOVEMENT_OUT.test(kind) ? -1 : 0;
        if (sign === 0) continue;
        const quantity = Number(row?.[ledger.quantity]);
        if (!Number.isFinite(quantity)) continue;
        movements.set(target, (movements.get(target) ?? 0) + sign * quantity);
      }
    }
    if (movements.size === 0) continue;

    let restated = 0;
    for (const record of records) {
      // 期初结存：没有一笔流水提到它，那个数字就没有账可以对，不是对不上。
      if (!movements.has(record[entry.identityField])) continue;
      const balance = Math.max(0, movements.get(record[entry.identityField]));
      if (record[level.name] === balance) continue;
      record[level.name] = balance;
      restated += 1;
    }
    if (restated === 0) continue;
    report.push({
      resource: entry.entity,
      field: level.name,
      ledgers: ledgers.map(ledger => ledger.entry.entity),
      restated,
      ...(neutral.size > 0 ? { neutral: [...neutral] } : {}),
      ...(unsigned.size > 0 ? { unsigned: [...unsigned] } : {}),
    });
  }
  return report;
}

// 把资源的状态和真正指着它的那些行对上，两步，都只走契约允许的值。
//
// 第一步改的是关系：一个还住着的人不该被安排在「维护中」的床上——关系值本来就是从池子里
// 随手取的，换一张不影响任何别的判断。第二步改的是状态，且**只在空/占两个值之间翻**：
// 「维护中 / Blocked / Cleaning」是契约声明的第三态，没有任何一条引用能证明它是错的，
// 硬翻过去只会把一个矛盾换成另一个。
export function reconcileOccupancy(entities, fieldsByEntity) {
  const report = [];
  for (const entry of entities) {
    const records = Array.isArray(entry.records) ? entry.records : [];
    if (records.length === 0) continue;
    const occupancy = occupancyStateField(fieldsByEntity.get(entry.entity) ?? []);
    if (!occupancy) continue;
    if (stateIsTheOnlyVariance(records, occupancy.field)) {
      report.push({ resource: entry.entity, skipped: 'state is the only column that varies' });
      continue;
    }
    // 谁占着它：指向这个实体、且自己有「交回去」终态的那些实体。
    const claims = [];
    for (const other of entities) {
      if (other.entity === entry.entity) continue;
      const fields = fieldsByEntity.get(other.entity) ?? [];
      const relation = fields.find(field => field.relationEntity === entry.entity);
      if (!relation) continue;
      const released = releasedStates(fields);
      if (released.size === 0) continue;
      const stateField = fields.find(field => optionValues(field).some(value => released.has(value)));
      const notYet = notYetStates(stateField ? [stateField] : []);
      claims.push({ entry: other, relation: relation.name, stateField: stateField?.name, released, notYet });
    }
    if (claims.length === 0) continue;

    const identityOf = new Map(records.map(record => [record[entry.identityField], record]));
    const blocking = record => {
      const value = record?.[occupancy.field];
      return value !== occupancy.free && value !== occupancy.busy;
    };
    // Holding is between arriving and leaving: a row that has already released the resource
    // does not hold it, and neither does one that has not taken it yet.
    const live = claim => (Array.isArray(claim.entry.records) ? claim.entry.records : [])
      .filter(record => {
        const state = String(record?.[claim.stateField] ?? '');
        return !claim.released.has(state) && !claim.notYet.has(state);
      });

    let reassigned = 0;
    const heldBy = new Map();
    for (const claim of claims) {
      for (const record of live(claim)) {
        const held = identityOf.get(record[claim.relation]);
        if (held && !blocking(held)) {
          heldBy.set(record[claim.relation], (heldBy.get(record[claim.relation]) ?? 0) + 1);
          continue;
        }
        // 住在一张维护中的床上（或指向了根本不存在的一行）。挑一张不是第三态的，优先挑还
        // 没人占的那一张。
        const open = records.find(candidate => !blocking(candidate)
          && !heldBy.has(candidate[entry.identityField]))
          ?? records.find(candidate => !blocking(candidate));
        if (!open) continue;
        record[claim.relation] = open[entry.identityField];
        heldBy.set(open[entry.identityField], (heldBy.get(open[entry.identityField]) ?? 0) + 1);
        reassigned += 1;
      }
    }

    let restated = 0;
    for (const record of records) {
      if (blocking(record)) continue;
      const wanted = heldBy.has(record[entry.identityField]) ? occupancy.busy : occupancy.free;
      if (record[occupancy.field] === wanted) continue;
      record[occupancy.field] = wanted;
      restated += 1;
    }
    // Supply, said at plan time. `validateFixturePlan` refuses a plan with no row in a
    // declared state, and it says so at `--apply` — one stage after the values were
    // written and with nothing pointing at the arithmetic that produced it. If every
    // holdable row is held, that refusal is already certain here.
    const holdable = records.filter(record => !blocking(record));
    const freeLeft = holdable.filter(record => record[occupancy.field] === occupancy.free).length;
    const liveOccupants = claims.reduce((total, claim) => total + live(claim).length, 0);
    const shortage = freeLeft === 0 && liveOccupants > 0
      ? { free: occupancy.free, liveOccupants, holdable: holdable.length }
      : null;
    if (reassigned + restated === 0 && !shortage) continue;
    report.push({
      resource: entry.entity,
      stateField: occupancy.field,
      occupants: claims.map(claim => claim.entry.entity),
      reassigned,
      restated,
      ...(shortage ? { shortage } : {}),
    });
  }
  return report;
}

// The label to read a field by, or its `name` when the label cannot be trusted to be
// unique on this entity. See `valueForField`'s own note for why uniqueness is the whole
// requirement here and safety is already handled by the identity prefix.
export function readableNames(fields) {
  const seen = new Map();
  for (const field of fields) {
    const label = String(field.label ?? '').trim();
    if (label) seen.set(label, (seen.get(label) ?? 0) + 1);
  }
  const out = new Map();
  for (const field of fields) {
    const label = String(field.label ?? '').trim();
    out.set(field.name, label && seen.get(label) === 1 ? label : field.name);
  }
  return out;
}

// forge's own validator (fixtures.mjs -> FIXTURES_INVALID) rejects an empty-state
// entity with no `reason` — a bug found the hard way, on a real product: this
// generator picked the right mode from `pending.modeRequired` and then wrote nothing
// to justify it, so `--apply` failed with a real, specific, entirely avoidable error
// every single time this branch fired, seven entities in one run. `pending.modeWhy`
// (see dajgo-forge's fixtures.mjs `fixtureRequest`) already carries that sentence
// when the constraint came from the contract itself; a generic one covers the rest.
export function emptyStateEntity(pending) {
  return {
    entity: pending.entity,
    mode: 'empty-state',
    reason: pending.modeWhy
      ?? `${pending.entity} ships with no seed records — this fast path does not `
        + 'fabricate data for entities the contract did not require an initial set for.',
    records: [],
  };
}

// Seed the entities a relation points *at* before the ones pointing at them.
//
// `valueForField` fills a relation from `relationPool`, which only holds entities
// already generated in this pass — so processing in the request's own order silently
// left a relation empty whenever the target happened to come later. Measured on a
// real product: `RepairOrder.device` is `required: true` and shipped blank on all
// three seeded rows, because `RepairOrder` sorted ahead of `Device`. `unresolved`
// reported it honestly, which is how it was found, but reporting a defect is not the
// same as not having one.
//
// Kahn's algorithm over "entity → the entities its relation fields target", and
// deliberately tolerant: a cycle (A relates to B, B relates back to A) has no valid
// order, so whatever is left when no node has zero in-degree is appended as-is and
// the relation that closes the loop resolves to nothing — the same outcome as before
// for the genuinely-impossible case, without dragging the solvable ones down with it.
// 账号表的第一条记录要能登录。
//
// 评测账号按 id 绑到种子行(`evalAccess.accounts[].subject.id` 是 `initial-<entity>-1` 这种
// 位置 id),而 `subject.activeWhen` 规定只有某几个状态的行才算活账号。状态按声明顺序轮流分给
// 记录,声明顺序几乎总是「待审批」在前 —— 于是第一条记录恰好是登录不进来的那一条:一份配送
// 平台的 `initial-shop-1` 是「待审批」,绑在它上面的评测账号在门口被拒,所有静态门都是绿的。
// 这里只调顺序不改集合:把 activeWhen 的取值挪到最前,每个声明状态照旧各有一条记录。
export function activeFirstStates(states, entityName, definition) {
  const roles = definition?.app?.roles?.roles ?? definition?.app?.roles ?? {};
  const active = new Set();
  for (const role of Object.values(roles ?? {})) {
    const subject = role && typeof role === 'object' ? role.subject : null;
    if (subject?.entity !== entityName) continue;
    for (const value of subject.activeWhen?.values ?? []) active.add(String(value));
  }
  if (active.size === 0) return states;
  const first = states.filter(state => active.has(String(state)));
  return first.length ? [...first, ...states.filter(state => !active.has(String(state)))] : states;
}

export function seedOrder(pendingEntities, fieldsByEntity) {
  const names = new Set(pendingEntities.map(entry => entry.entity));
  const dependsOn = new Map(pendingEntities.map(entry => [
    entry.entity,
    new Set((fieldsByEntity.get(entry.entity) ?? [])
      .map(field => field.relationEntity)
      .filter(target => target && target !== entry.entity && names.has(target))),
  ]));
  const ordered = [];
  const placed = new Set();
  let progress = true;
  while (progress && placed.size < pendingEntities.length) {
    progress = false;
    for (const entry of pendingEntities) {
      if (placed.has(entry.entity)) continue;
      const unmet = [...dependsOn.get(entry.entity)].some(target => !placed.has(target));
      if (unmet) continue;
      ordered.push(entry);
      placed.add(entry.entity);
      progress = true;
    }
  }
  for (const entry of pendingEntities) if (!placed.has(entry.entity)) ordered.push(entry);
  return ordered;
}

// Which *other* fields on this entity would draw from the same well of values, and
// this field's position among them. Free text already varies by `field.name`; every
// other generated kind moved with the record index alone, so two booleans, two dates,
// two numbers or two relations to one entity all read identically on a given record —
// exactly the shape forge's fixtures gate calls "one value copied into two fields",
// and six entities of one real product failed on it at once. Grouping by the value
// family rather than by the raw field position matters: a settings entity whose first
// field is text and whose next fifteen are boolean needs those booleans numbered
// 0..14, not 1..15, or the low bits that make its records differ are never reached.
/**
 * A field's rank among the fields on this entity that draw from the same vocabulary pool.
 *
 * `varianceSlots` below groups by *type family*, which is the right question for dates,
 * money and options — they scale a number rather than index a list — and the wrong one
 * here. Two fields matching one pattern are numbered 0, 1, 2 … so they land on adjacent
 * entries of that pattern's pool and cannot collide unless the pool holds a single value
 * (or the entity declares more such fields than the pool has entries, which is a supply
 * fact, the same one `dealPhotoStarts` names for photographs).
 *
 * Keyed by the pattern rather than by the label so that 客户姓名 and 接待人 — different
 * labels, one pool — are numbered against each other, which is exactly the pair that
 * shipped one name into both columns on all six records.
 */
export function vocabularySlots(fields, language = 'zh') {
  const slots = new Map();
  const used = new Map();
  for (const field of fields) {
    const pattern = vocabularyPattern(field, field.language ?? language);
    if (!pattern) continue;
    const next = used.get(pattern.key) ?? 0;
    slots.set(field.name, next);
    used.set(pattern.key, next + 1);
  }
  return slots;
}

/**
 * How many fields on this entity draw from each field's own pool.
 *
 * The slot above says *where* a field starts in the pool; this says how wide the family
 * standing on that pool is, which is the step `valueForField` needs when it has to move a
 * value off the record's identity without landing on a sibling.
 */
export function vocabularySpans(fields, language = 'zh') {
  const family = new Map();
  const counts = new Map();
  for (const field of fields) {
    const pattern = vocabularyPattern(field, field.language ?? language);
    if (!pattern) continue;
    family.set(field.name, pattern.key);
    counts.set(pattern.key, (counts.get(pattern.key) ?? 0) + 1);
  }
  return new Map([...family].map(([name, key]) => [name, counts.get(key) ?? 1]));
}

export function varianceSlots(fields) {
  const slots = new Map();
  const used = new Map();
  for (const field of fields) {
    const type = String(field.type ?? 'text').toLowerCase();
    const family = field.relationEntity
      ? `relation:${field.relationEntity}`
      : Array.isArray(field.options) && field.options.length > 0
        ? 'options'
        : ['number', 'integer', 'decimal', 'currency', 'percent', 'rating', 'duration'].includes(type)
          ? 'number'
          : type;
    const next = used.get(family) ?? 0;
    slots.set(field.name, next);
    used.set(family, next + 1);
  }
  return slots;
}

// Keep paired planned/actual measures believable in generated fixtures.  Several
// score cases treat an actual cost exceeding its planned budget as an invalid seed
// (unless the contract explicitly declares an overrun).  The old generator dealt
// numeric fields independently, so ordinary samples frequently violated this
// invariant.  This helper is deliberately name-based and conservative: only clear
// planned/actual pairs on the same record are adjusted, and derived columns are
// never written.
export function reconcilePlannedActual(record, fields = []) {
  const byName = new Map((fields ?? []).map(field => [field.name, field]));
  const planned = [...byName.keys()].filter(name => /(?:planned|plan|budget|estimate|预计|计划|预算)/iu.test(name));
  for (const planName of planned) {
    const actualName = planName
      .replace(/planned/iu, 'actual').replace(/plan(?!ned)/iu, 'actual')
      .replace(/budget/iu, 'actual').replace(/estimate/iu, 'actual')
      .replace(/预计|计划|预算/gu, '实际');
    if (!(actualName in record) || !(planName in record)) continue;
    const plan = Number(record[planName]);
    const actual = Number(record[actualName]);
    if (!Number.isFinite(plan) || !Number.isFinite(actual) || actual <= plan) continue;
    if (isDerivedColumn(byName.get(actualName)) || isDerivedColumn(byName.get(planName))) continue;
    record[actualName] = plan;
  }
  return record;
}

// How many records an entity needs so that every *declared query* over it can return
// one. Reported from a real run: `KnowledgeAsset` declares a `kind` with four values and
// the contract declares four queries partitioning on it (`record.kind == '办公文档'`,
// `'营销方案'`, `'朋友圈文案'`, `'营销短信'`), one per library page. The generator sized the
// entity from its *state machine* instead — two states, two records — so two of those
// four pages were legitimately empty, and two empty pages have identical DOM, which
// browser QA reports as "renders identical results".
//
// This is the same principle already applied to state machines ("one record per declared
// state"), extended to the other thing the contract declares about how records get
// partitioned. Option cycling in `valueForField` walks a field's whole option list, so
// covering every predicate only needs the record count raised to the option count — the
// predicates are values of that option set, never outside it.
//
// Queries live in `industry/final-app-definition.json`, not in the compiled client
// contract (`CONTRACT.queries` is empty there), so this reads the definition directly.
export function queryPredicateFields(definition) {
  const byEntity = new Map();
  const add = (entity, field) => {
    if (!entity || !field) return;
    const fields = byEntity.get(entity) ?? new Set();
    fields.add(field);
    byEntity.set(entity, fields);
  };
  for (const query of definition?.app?.queries ?? definition?.queries ?? []) {
    const where = String(query?.where ?? '');
    const match = where.match(/record\.([A-Za-z0-9_]+)\s*==/u);
    if (!query?.source || !match) continue;
    add(query.source, match[1]);
  }
  // A `filterFields` column is a predicate too, and the reader is the one holding it.
  //
  // `record-filter-controls.tsx` draws one control per named column — a chooser for a closed
  // set. A chooser is a promise that each of its values selects something, and the count
  // above never heard of it: only a declared `queries` entry raised the floor, so an entity
  // whose list declares `filterFields: ["role"]` over four options seeded by its lifecycle
  // alone. Measured on an ar-SA incident console: `Employee` declared four roles, its list
  // drew the role chooser, and the seed was **two rows** — the role filter returned nothing
  // for two of its own four values, and every static gate was green, because the contract
  // and the plan agree with each other about a supply neither of them asked about.
  //
  // Same rule as the query branch above (`max` over each partition, never the product of
  // them), same ceilings after it: `photoCeilingFor` and `variesBeyondItsCycle` still clamp
  // the result, so this raises a floor and never a count past what the generator can make
  // differ.
  for (const view of definition?.app?.views ?? definition?.views ?? []) {
    if (!view?.entity) continue;
    for (const field of view?.filterFields ?? []) {
      if (typeof field === 'string') add(view.entity, field);
    }
  }
  return byEntity;
}

// What this guarantees, precisely: **each partition field is walked through its own
// option list**. It does not guarantee the *cartesian product* of two partitions.
//
// An entity partitioned on `kind` (4 values) and again on `status` (3) gets
// `max(4, 3) = 4` records — enough that every `kind` query returns something and every
// `status` query returns something, but not enough for all 12 `kind × status`
// combinations, and a query with a two-field `where` could still come back empty. No
// shipped app in the corpus does that today, which is why this is documented rather than
// built: multiplying the counts would inflate every entity's seed for a case that does
// not exist yet. Named here so the next reader does not assume the stronger property —
// that assumption is how a guarantee quietly becomes wider than its implementation.
//
// The other direction — a *floor*, not a ceiling — and it is about what a page looks like
// rather than about what a query returns. 菜品库 seeded two records, because 启用/停用 is a
// two-state lifecycle, and the catalogue page it renders was two cards above two thirds of
// an empty screen. Every list, gallery and board in the product has that shape.
//
// The floor is not a number somebody liked. It is **what this entity can be given real
// names and distinct photographs for**: `identityValue`'s families hold 3–6 values and
// `identityFor` falls back to 「菜品4号」 past the end of one, and `photo-library`'s tags
// hold 3–6 photographs with `fixture-integrity` failing an entity that repeats one. Seed
// past either supply and the page is fuller and visibly faker, which is a worse trade than
// the empty screen. So: raise the count to whichever of those two supplies is smaller, and
// never above it.
//
// An entity matching no identity family keeps the old count — 「服务任务1号」 five times
// over is not an improvement on it three times over.
// A field whose value keeps moving as the record index does, rather than cycling back.
// Closed option sets, the state field and the identity are all excluded: they walk a list
// and start over, so an entity made only of those has no more rows to give.
const OPEN_VALUE_TYPES = new Set([
  'text', 'string', 'longtext', 'longText', 'richtext', 'textarea', 'markdown',
  'number', 'integer', 'decimal', 'currency', 'money', 'percent', 'rating', 'duration',
  'date', 'datetime', 'timestamp', 'autonumber', 'sequence', 'serial', 'email', 'phone',
]);

// Who a row belongs to, not what it says. `tenant`, `ownerId`, `owner` and `createdBy` are
// stamped by the server (`applyCreateAuthorityFields`) and read by the permission layer,
// and the seeder fills them like any other text — so an entity that varies in *nothing*
// else looked like it varied the moment its domain became tenant-scoped. Measured: 餐段
// declares a name, a four-state lifecycle and three fields the vocabulary cannot answer;
// adding `tenant` raised its floor from its four states to its six available names, and
// `forge fixtures --apply` refused the whole plan — `DiningPeriod repeats one record:
// 午茶 and 节庆特供 differ in nothing else`. Two rows of one tenant are not two rows worth
// showing, which is the same reasoning the comment below gives for an unfillable longtext.
const AUTHORITY_FIELD = /^(tenant|tenantId|ownerId|owner|createdBy)$/u;

// The half of it a row-scoped read is answered by, and the fallback pair `value-vocabulary`
// deals from — repeated here only for a record forge wrote, where no field metadata reached
// the vocabulary at all.
//
// *Which* column is that half is not this file's to decide, and deciding it here is what was
// wrong: this used to be a field-name whitelist, `/^(tenant|tenantId)$/`. A contract that
// spelled the very same dimension as a relation named `branch` — its only row-scope
// expression being `record.branch == user.tenantId` — matched nothing, so nothing was
// stamped, `personaTenantPlan` returned an empty map, `actor.tenantId` stayed null, and
// every `record.branch == user.tenantId` was false for every row. Broken both ways: the role
// that owns a branch read 0 rows of it, while the branch-hopping child rows were readable by
// everyone. `row-visibility.mjs` already recognised `branch` as a scope dimension — the two
// vocabularies had drifted, which is the actual defect. So the dimension is named once, by
// the gate's vocabulary, and read from there here. Another whitelist would just break again
// on the next contract that calls this dimension `outlet` or 「网点」.
const TENANTS = ['T-1042', 'T-2075'];

/**
 * The tenant this entry's blank rows should carry, or `undefined` when it needs none.
 *
 * Exported because the gate is the whole of it, and the gate is what was wrong: it used to
 * skip every entity this run generated, on the grounds that the value loop had already
 * filled the column. A `derived: true` tenant is left blank there deliberately — the
 * product stamps it at create — and a blank tenant on a *seeded* row is a row no
 * tenant-scoped grant can read.
 */
export function tenantStampFor(entry, fieldsByEntity) {
  if (!entry?.entity) return undefined;
  if (entry.mode === 'pending' || entry.mode === 'empty-state') return undefined;
  const records = Array.isArray(entry.records) ? entry.records : [];
  if (records.length === 0) return undefined;
  const tenantField = scopeDimensionField(fieldsByEntity.get(entry.entity) ?? []);
  if (!tenantField) return undefined;
  const blank = record => {
    const value = record?.[tenantField.name];
    if (typeof value !== 'string' || value.trim() === '') return true;
    // Required fields the vocabulary cannot answer carry an explicit unresolved marker.
    // That is valid form data but not valid authority: treating it as a tenant creates a
    // third, synthetic tenant that no demo actor is likely to stand in, leaving the role's
    // page empty even though every row superficially has a value.
    return UNRESOLVED_PREFIXES.some(prefix => value.startsWith(prefix));
  };
  if (!records.some(blank)) return undefined;
  return {
    field: tenantField.name,
    blanks: records.filter(blank).length,
    records: records.map((record, index) => (blank(record)
      ? { ...record, [tenantField.name]: vocabularyValue(tenantField, index, 'zh') ?? TENANTS[index % TENANTS.length] }
      : record)),
  };
}

/**
 * 一个关系字段指向的实体,以及它是不是必填 —— 两种拼法都认。
 *
 * `relation` 在契约里既出现过裸字符串(`relation: 'Sale'`),也出现过对象形
 * (`relation: { entity: 'Sale' }`);运行时那一侧 `relationTargetOf` / `directReferenceTarget`
 * 早就两种都读,这里是同一个判据的这一侧。挑一种会让另一种静默地不继承 —— 而「静默地不继承」
 * 正是这条修复要治的那个病。
 */
function referenceTargetOf(field) {
  if (!field || typeof field !== 'object') return undefined;
  const value = field.relation ?? field.relationEntity;
  if (typeof value === 'string') return value === '' ? undefined : value;
  if (value && typeof value === 'object' && typeof value.entity === 'string' && value.entity !== '') {
    return value.entity;
  }
  return undefined;
}

/**
 * 挂在宿主记录上的**必填**引用列。
 *
 * 「必填」是这一整条修复的前提,不是一个顺手加的条件。可空引用继承不了:一条没填引用的行
 * 拿不到作用域值,于是同一个实体里一半的行有作用域、一半没有 —— 那比整个实体都没有作用域
 * **更**难发现,因为按行数抽查时它看起来是「已经收窄了」。所以可空引用整列不参与,
 * 由契约自己的 `nullable` 说。
 *
 * `derived` / `assignedOnCreate` 的引用也算必填:产品在 create 时自己盖,表单不问,
 * 而它照样是每一行都有的那种列。契约把 `nullable` 标成 true 只是因为表单不该问它。
 */
function requiredHostReferences(fields) {
  return (Array.isArray(fields) ? fields : []).filter(field => {
    if (!referenceTargetOf(field)) return false;
    if (field.nullable === true && !field.derived && !field.assignedOnCreate) return false;
    return true;
  });
}

/**
 * 一批行按「这一行能被引用值指到」建的索引。
 *
 * 两个键都收,因为写这一格的两个作者都是真的:播种器把关系解析成**目标的标识串**
 * (`buildPlannedFixtures` 里 `source.data[sourceField] = target.data[primaryField]`),
 * 而表单的 `Select` 存的是**目标的行 id**。运行时那一侧 `parentScopeAllowed` 的
 * `read(...) ?? readByIdentity(...)` 是同一件事的另一半 —— 只认行 id 的话,种子行一条都对不上,
 * 继承整个不发生,而且不发生得毫无声响。
 *
 * 这里连主键字段名都不写定:一条记录的**任何**文本列的值都可以是别人引用它的那个串。
 * 冲突的键(两行写着同一个值)整个丢掉,而不是留下先到的那一行 —— 指向歧义不是继承的依据。
 */
function scopeIndexOf(records, scopeValueAt) {
  const index = new Map();
  const conflicted = new Set();
  const remember = (key, value) => {
    if (typeof key !== 'string' || key.trim() === '') return;
    if (conflicted.has(key)) return;
    if (index.has(key)) {
      if (index.get(key) !== value) {
        conflicted.add(key);
        index.delete(key);
      }
      return;
    }
    index.set(key, value);
  };
  (Array.isArray(records) ? records : []).forEach((record, position) => {
    if (!record || typeof record !== 'object') return;
    const value = scopeValueAt(position);
    for (const held of Object.values(record)) remember(held, value);
  });
  return index;
}

/**
 * 自身没有作用域列、却通过必填引用挂在已盖章宿主上的实体,继承来的那一列作用域值。
 *
 * 行级授权的作用域曾经**在宿主层成立、在子层被绕过**。实测一份经销商销售管理产物:
 * 盖章行 71/107,六个实体 100% 盖章,而 `Payment` 0/12、`SaleItem` 0/6、`QuoteArchive` 0/12
 * 盖章为零 —— 这三个实体**自己没有**作用域维度列,它们通过业务编码引用挂在宿主记录上,所以
 * `scopeDimensionField` 在它们身上返回 undefined,`tenantStampFor` 直接跳过,每一行的
 * `_tenantId` 盖成 null。而 `scopedGrantAllows` 的租户分支要求
 * `record._tenantId === actor.tenantId`,null 谁都不等于,于是这三个实体退回到「没有行限定」。
 *
 * 后果是真泄露:某角色合法只拥有 23,230 的量,却读到 104,390,超读 81,160(77.7%)。
 * 讽刺的是宿主记录本身确实拦住了(跨作用域读宿主行 403),但它的付款金额和行项单价仍可读 ——
 * 一道墙只砌了一半,而没砌的那半正是钱在的那半。`judge --business` 独立地报了同一件事:
 * major `rowScopeUnproven`,「3/9 row-scoped read grants return rows the record attributes to
 * another owner」,3 与未盖章的实体数完全对得上。
 *
 * 所以这是一层**传递闭包**,而不是又一条盖章规则:值的来源始终是宿主行自己那一列,
 * 由 `scopeDimensionField` 认出来;子行只是跟着它挂的那条宿主行走。四条边界:
 *
 *  - **必填**才继承(见 `requiredHostReferences`)。
 *  - **多跳**走通(子 -> 宿主 -> 祖宿主),用不动点迭代:每一轮至多解决一层,轮数上限是实体数,
 *    所以循环引用一定终止 —— 环上没有作用域源,迭代到不再有新增就停,两个实体都不继承。
 *    这个终止性不依赖引用图无环,只依赖「每轮要么有新增要么退出」。
 *  - **歧义不继承**:两个必填引用指向不同作用域的宿主时,这一行不盖值。挑一个会把行判给
 *    一半的真相 —— 不盖章是漏(读不到),挑错是错判(读到别人的),后者更坏。
 *  - **不写定任何名字**:维度由 `scopeDimensionField(fields)` 说,引用与必填由契约的
 *    `relation` / `nullable` 说。实体名、字段名一个都不出现在这段代码里。
 *
 * 自己声明了作用域维度列的实体不走这条路 —— 那是 `tenantStampFor` 的地盘,继承不许覆写
 * 产品自己写下的作用域值。
 */
export function planScopeInheritance(entries, fieldsByEntity) {
  const seeded = (Array.isArray(entries) ? entries : []).filter(
    entry => entry?.entity && entry.mode !== 'pending' && entry.mode !== 'empty-state'
      && Array.isArray(entry.records) && entry.records.length > 0,
  );
  if (seeded.length === 0) return [];
  const byEntity = new Map(seeded.map(entry => [entry.entity, entry]));

  // 已经有作用域值的行:值的源头。自己声明了这一维的实体就用自己那一列,不管它是 forge 写的
  // 还是 `tenantStampFor` 刚补的 —— 两种都是「这一行属于哪个作用域」的答案。
  const scopeOf = new Map();
  const dimensionOf = new Map();
  for (const entry of seeded) {
    const declared = scopeDimensionField(fieldsByEntity?.get(entry.entity) ?? []);
    if (!declared?.name) continue;
    dimensionOf.set(entry.entity, declared.name);
    scopeOf.set(entry.entity, entry.records.map(record => {
      const value = record?.[declared.name];
      if (typeof value !== 'string' || value.trim() === '') return undefined;
      // 未解析标记是合法的表单数据,但不是合法的授权值 —— 见 `tenantStampFor` 里同一段理由。
      return UNRESOLVED_PREFIXES.some(prefix => value.startsWith(prefix)) ? undefined : value;
    }));
  }
  if (scopeOf.size === 0) return [];

  // 继承的候选:自己**没有**作用域列,但有至少一个必填引用。
  const candidates = seeded.filter(entry => !dimensionOf.has(entry.entity)
    && requiredHostReferences(fieldsByEntity?.get(entry.entity) ?? []).length > 0);
  if (candidates.length === 0) return [];

  // 不动点迭代。每一轮解决一层链条;轮数上限是实体数,所以一定终止 —— 环上的实体永远拿不到
  // 值,迭代在「这一轮没有新增」时退出,而不是顺着环走下去。
  const inherited = new Map();
  for (let round = 0; round <= seeded.length; round += 1) {
    let added = false;
    for (const entry of candidates) {
      if (inherited.has(entry.entity)) continue;
      const references = requiredHostReferences(fieldsByEntity.get(entry.entity) ?? []);
      // 这一轮能问的宿主:已经有作用域值的那些(自带的,或前几轮继承到的)。
      const askable = references
        .map(field => ({ field: field.name, host: referenceTargetOf(field) }))
        .filter(link => link.host && link.host !== entry.entity && byEntity.has(link.host)
          && (scopeOf.has(link.host) || inherited.has(link.host)));
      if (askable.length === 0) continue;
      // 链条上游还没定下来的宿主:等下一轮,不要拿一个半成品的上游算出半个答案。
      const pending = references.some(field => {
        const host = referenceTargetOf(field);
        return host && host !== entry.entity && byEntity.has(host)
          && !dimensionOf.has(host) && !inherited.has(host)
          && requiredHostReferences(fieldsByEntity.get(host) ?? []).length > 0;
      });
      if (pending && round < seeded.length) continue;

      const indexes = askable.map(link => {
        const host = byEntity.get(link.host);
        const values = inherited.get(link.host)?.values ?? scopeOf.get(link.host) ?? [];
        return { field: link.field, index: scopeIndexOf(host.records, position => values[position]) };
      });
      // 宿主那一维叫什么,继承来的列就叫什么 —— 链条上是同一维,所以取任一个可问宿主的维度名。
      const field = askable
        .map(link => dimensionOf.get(link.host) ?? inherited.get(link.host)?.field)
        .find(name => typeof name === 'string' && name !== '');
      if (!field) continue;

      const values = entry.records.map(record => {
        const resolved = new Set();
        for (const held of indexes) {
          const reference = record?.[held.field];
          if (typeof reference !== 'string' || reference.trim() === '') continue;
          const value = held.index.get(reference);
          if (typeof value === 'string' && value !== '') resolved.add(value);
        }
        // 歧义:两个必填引用指向不同作用域的宿主。不挑 —— 见这个函数上面第三条。
        return resolved.size === 1 ? [...resolved][0] : undefined;
      });
      if (!values.some(value => typeof value === 'string')) continue;
      inherited.set(entry.entity, { field, values });
      added = true;
    }
    if (!added) break;
  }

  return [...inherited].map(([entity, held]) => {
    const entry = byEntity.get(entity);
    const stamped = held.values.filter(value => typeof value === 'string').length;
    return {
      entity,
      field: held.field,
      inherited: stamped,
      records: entry.records.map((record, position) => (typeof held.values[position] === 'string'
        ? { ...record, [held.field]: held.values[position] }
        : record)),
    };
  });
}

/**
 * 这些行上,一个值都没有的那些列。
 *
 * 「每一行都空」而不是「有的行空」是这个判据的全部:一个 forge 写过的值是 forge 的答案,这里
 * 不对它发表第二意见(见 `requested` 上面那段);一列**谁都没答过**是另一回事。
 *
 * 图片和授权列排除在外,因为它们各自已经有一个循环 —— 图片那个要按主题发照片池,租户那个要
 * 只发两个值好让隔离看得见。这里补的是剩下的那些。
 */
export function columnsForgeLeftBlank(records, declaredFields) {
  const rows = Array.isArray(records) ? records : [];
  if (rows.length === 0) return [];
  return (declaredFields ?? []).filter(field => {
    const name = String(field?.name ?? '');
    if (name === '') return false;
    if (IMAGE_FIELD_TYPES.has(String(field?.type ?? 'text').toLowerCase())) return false;
    if (AUTHORITY_FIELD.test(name)) return false;
    return rows.every(record => {
      const value = record?.[name];
      return value === undefined || value === null || String(value).trim() === '';
    });
  });
}

/**
 * 那些列的值,按这个文件生成路径的同一套规则算出来。
 *
 * 整段抽出来而不是留在循环里,是因为**没有一条测试驱动 `planFixtures`**:它要一个 scaffold 过
 * 的运行根。于是这个循环体里的任何东西都跑不到,而 1,592 条测试照样全绿 —— 上一次抽
 * `columnsForgeLeftBlank` 时顺手删掉了 `const declared`,循环体后面还在用它,单测(测的是抽出来
 * 的判据)全绿、`fixtures` 一跑就 `ReferenceError: declared is not defined`。见
 * `warn-branch-never-executed` 记的同一形状。抽成函数之后,测试驱动的是**真正跑的那段**。
 *
 * 返回 `undefined` 表示这一条不用动:没有行、没有一列全空、或者算下来一个值都没填上。
 */
export function fillColumnsForgeLeftBlank(entry, records, declared, {
  entityLabel = entry?.entity ?? '',
  language = 'zh',
  zh = true,
  productText = '',
  relationPool = new Map(),
} = {}) {
  if (!Array.isArray(records) || records.length === 0) return undefined;
  const everywhereBlank = columnsForgeLeftBlank(records, declared);
  if (everywhereBlank.length === 0) return undefined;
  // 标识列本身不在 `everywhereBlank` 里(它有值,所以这个循环不碰它),但取值需要它当锚点,
  // 所以从**全部**声明字段里找,不是从要补的那几列里找。
  const identityField = (declared ?? []).find(field => field.name === entry?.identityField);
  const slots = varianceSlots(everywhereBlank);
  const vocabSlots = vocabularySlots(everywhereBlank, language);
  const vocabSpans = vocabularySpans(everywhereBlank, language);
  let filled = 0;
  const patched = records.map((record, index) => {
    const identity = identityField && record?.[identityField.name] !== undefined
      ? String(record[identityField.name])
      : identityFor(entityLabel, index, zh, language, identityField, entry?.entity ?? '');
    const next = { ...record };
    for (const field of everywhereBlank) {
      const value = valueForField(
        {
          ...field,
          readableName: field.label ?? field.name,
          ownerEntity: entry?.entity ?? '',
          ownerLabel: entityLabel,
          productText,
          language,
          ...(vocabSlots.has(field.name) ? { vocabularySlot: vocabSlots.get(field.name) } : {}),
          ...(vocabSpans.has(field.name) ? { vocabularySpan: vocabSpans.get(field.name) } : {}),
          siblingFields: declared ?? [],
        },
        index, zh, relationPool, identity, slots.get(field.name) ?? 0,
      );
      if (value === undefined) continue;
      next[field.name] = value;
      filled += 1;
    }
    return next;
  });
  if (filled === 0) return undefined;
  return { records: patched, columns: everywhereBlank.length, filled };
}

function variesBeyondItsCycle(pending, fields, { language = 'zh', productText = '' } = {}) {
  return fields.some(field => field
    && field.name !== pending.identityField
    && field.name !== pending.stateField
    && !AUTHORITY_FIELD.test(String(field.name ?? ''))
    && !(Array.isArray(field.options) && field.options.length > 0)
    && !field.relationEntity
    && OPEN_VALUE_TYPES.has(String(field.type ?? 'text'))
    // ...and the generator has to actually fill it. An open *type* is not an open supply:
    // `valueForField` withholds a value for a field whose label matches no vocabulary key
    // unless the field is required, so a non-required `content` / 备注 / 说明 is absent on
    // every record by rule, and a floor raised on it is a floor over a supply that does not
    // exist.
    //
    // Found by running the pipeline, not by reading it: `BanquetConfig` on a real 44-entity
    // 宴请酒店 payload declares `name`, a four-state `status` and one non-required longtext
    // `content`. The longtext made this predicate true, the floor went to five, and five
    // records over four states with nothing else to differ in collide by arithmetic —
    // `forge fixtures --apply` refused the whole plan with `BanquetConfig repeats one
    // record: 标准版式 and 归档版式 differ in nothing else`, which is true and unfixable by
    // varying anything, because there was nothing left to vary.
    //
    // Asked of the generator rather than restated from it: the absence rule lives in
    // `valueForField` and has several branches (vocabulary, period, photo, required), and a
    // second reading of it here would drift from the first. Two indices, because a value
    // that is the same on every row is a column, not a supply.
    && (() => {
      const probe = { ...field, ownerEntity: pending.entity, ownerLabel: pending.label, productText, language };
      const first = valueForField(probe, 0, language === 'zh', new Map(), String(pending.label ?? pending.entity ?? ''), 0);
      if (first === undefined) return false;
      const second = valueForField(probe, 1, language === 'zh', new Map(), String(pending.label ?? pending.entity ?? ''), 0);
      return second !== undefined && String(second) !== String(first);
    })());
}

// How many distinct identities this entity can be given, by the same three branches
// `identityFor` writes them with.
//
// The floor only ever asked `identityCapacity`, which answers one of the three: "is there
// a family of real names for a thing with this label". `identityFor` also writes a serial
// when the identity field is a code (`INC-0001`, `ORD-0002`) and a reporting period when
// it is one (`2026年8月`), and both of those are unbounded *and* language-free -- neither
// is a name in any language, so neither is bounded by the zh/en families the way a name
// is. Asking one branch and seeding by its answer is the drift this file's own comments
// warn about: two readings of the same rule, one of which is the shipped one.
//
// Measured over the eight acceptance products: 66 of 82 entities answered 0, including
// every entity of the ko-KR product -- `vocabularyLanguage('ko-KR')` is null, so the
// families are empty, so a Korean product's entities were all floored at their state count
// however they were keyed. Five of the eight products were graded with `whitespace`
// findings whose stated cause was record count.
//
// `serial` is reported rather than folded in, because a serial's bound is not the
// identity's -- it is whatever else on the record can differ, which `openValueSupply`
// answers.
export function identitySupplyFor(pending, fields, language = 'zh') {
  const identityField = (fields ?? []).find(field => field?.name === pending?.identityField) ?? null;
  const shape = identityShape(identityField);
  if (identityField && (IDENTITY_CODE_FIELD.test(shape) || IDENTITY_PERIOD_FIELD.test(shape))) {
    return { count: IDENTITY_CAPACITY_CEILING, serial: true };
  }
  return { count: identityCapacity(pending?.label ?? pending?.entity, language), serial: false };
}

// How many rows the generator can actually make differ, up to `cap`.
//
// `variesBeyondItsCycle` asks the same question of two indices and answers yes/no, which
// is all a name-family floor needs: the names are the binding supply there. A serial is
// not a supply, so for that branch the binding one is this -- and answering it with a
// boolean would seed six rows on a field that yields three distinct values and hand
// `validateFixturePlan` a set that "repeats one record". Same probe, counted instead of
// tested, so the two cannot disagree.
// Exported for the suite: three tests pin a record count that this number decides, and a
// literal frozen beside it drifts the moment a value list moves.
export function openValueSupply(pending, fields, { language = 'zh', productText = '' } = {}, cap = 2) {
  let best = 0;
  for (const field of fields) {
    if (!field
      || field.name === pending.identityField
      || field.name === pending.stateField
      // See `AUTHORITY_FIELD`: a tenant or an owner says who the row belongs to, which is
      // not a fact that makes a second row worth seeding.
      || AUTHORITY_FIELD.test(String(field.name ?? ''))
      || (Array.isArray(field.options) && field.options.length > 0)
      || field.relationEntity
      || !OPEN_VALUE_TYPES.has(String(field.type ?? 'text'))) continue;
    const probe = { ...field, ownerEntity: pending.entity, ownerLabel: pending.label, productText, language };
    const seen = new Set();
    for (let index = 0; index < cap; index += 1) {
      const value = valueForField(
        probe, index, language === 'zh', new Map(), String(pending.label ?? pending.entity ?? ''), 0,
      );
      if (value === undefined) break;
      seen.add(String(value));
    }
    if (seen.size > best) best = seen.size;
    if (best >= cap) return cap;
  }
  return best;
}

export function seedFloorFor(pending, fields, { language = 'zh', productText = '' } = {}) {
  const identity = identitySupplyFor(pending, fields, language);
  const names = identity.count;
  if (names <= 0) return 0;
  // The third supply, and the one that caught this floor the first time it ran: 知识分类与
  // 标签 declares a name, a two-value 类型 and a two-state 启用状态 and nothing else, so a
  // third record cycles both option lists back to where the first one started and
  // `fixture-quality` reports 「3 records differ in no field except name」 — correctly. An
  // entity with nothing but closed lists has exactly as many distinct rows as the longest
  // of them, which is the count it already had.
  if (!variesBeyondItsCycle(pending, fields, { language, productText })) return 0;
  // A name family *is* the supply — but only of names, and `fixture-quality` refuses two
  // records that 「differ in no field except」 the identity. So the count yields to what
  // the rest of the record can actually tell apart, whichever branch the identity came
  // from.
  //
  // This used to apply to the serial branch alone, which was safe while only 20% of the
  // catalogue's labels had a name family at all. Widening those families to 32% made the
  // hole visible immediately: 部门 gained ten real names (行政部, 财务部, 技术部…) while
  // 职责说明 and 上级部门 hold four values between them, and `fixtures --apply` refused the
  // plan — 「Department repeats one record: 行政部 and 技术部 differ in nothing else」. Ten
  // names over four sentences collide by arithmetic, and no amount of reviewing fixes it.
  //
  // A relation is exempt and stays unbounded: its value is another entity's record, and
  // this function cannot see how many of those there will be. That is also the branch that
  // keeps a transaction table full — 入住申请 differs by 老人 on every row.
  //
  // A relation to *this same entity* is not that, and it is the one shape the sentence above
  // is false about. `relationPool.set(pending.entity, …)` runs after this entity's record
  // loop, so a self-relation reads an empty pool, `valueForField` answers `undefined`, and
  // the field is dropped from every row — it tells two rows apart exactly as well as an
  // absent column does. Exempting on it hands the entity a supply nothing will fill.
  // Measured on a derived HR domain: 部门 declares name (10 real names), 上级部门 (self) and
  // 部门编码 (6 values), the exemption returned 10, and `fixtures --apply` refused the plan
  // with 「Department repeats one record: 行政部 and 采购部 differ in nothing else」 — rows 7-10
  // recycling codes 1-4. That run answered it four times, through three `redomain`s, and
  // every regenerated plan came back with the same ten rows because nothing in the review
  // pass can move a count this function decides.
  // Over the 416 shipped packs this changes 3 entities of 1453 (SharedWorkspace.parentWorkspace,
  // Employee.manager, ProductRoadmapRecord.dependency) — every one of them all-self, and an
  // entity holding a real relation beside a self one keeps the exemption on the real one.
  const relational = fields.some(field => field?.relationEntity && field.relationEntity !== pending.entity);
  const told = relational ? names : openValueSupply(pending, fields, { language, productText }, names);
  const supply = Math.min(names, Math.max(told, identity.serial ? 0 : 2));
  if (supply < 2) return 0;
  const imageFields = fields.filter(
    field => IMAGE_FIELD_TYPES.has(String(field?.type ?? 'text').toLowerCase()),
  );
  if (imageFields.length === 0) return supply;
  const photographs = Math.min(...imageFields.map(field => photosFor(
    `${pending.label ?? ''} ${pending.entity ?? ''} ${field.label ?? ''} ${field.name ?? ''}`,
    productText,
    pending.label ?? '',
  ).photos.length));
  // `photoShare` is this entity's slice of a pool other entities are also drawing from.
  //
  // The floor above is per-entity, and a pool is not. Measured on a derived pet-boarding
  // product with three photographed entities — 寄养房型, 照护服务, 寄养宠物档案 — all three
  // resolving to the same six-photo 宠物 tag: each one independently cleared a floor of 3,
  // the page needed nine photographs, and 寄养房型 and 寄养宠物档案 rendered the *same three
  // dogs* in two catalogues on one screen.
  //
  // Dealing cannot fix that (see `dealPhotoStarts`, where carrying a cross-entity used-set
  // was tried and changed no arrangement): nine records over six photographs must repeat.
  // The supply is the only thing left to move, and a catalogue with two rows nobody
  // notices beats a catalogue with three rows two of which are on the page twice.
  //
  // Floored at 2, not at `photographs / contenders`: an entity seeded with one record is a
  // catalogue of one, which reads worse than a repeat. When the pool cannot give every
  // contender two, this yields and the repeat stands — the same "a pool smaller than the
  // page needs will repeat no matter what" the dealer already says.
  // 第三处照片下限，也是这条规则最后一个还在用照片数决定行数的地方。
  //
  // 被别人当名录用的表在这里也要豁免，否则前面两处放开等于没放开——一份 HR 领域里
  // `Employee` 被 13 个字段指着，`photoCeilingFor` 已经不再压它，这一行仍然把它的下限从 12
  // 砍到 3，最终 4 条。三处写着同一个判据，只放开两处就是「改了没生效」，而这份文件通篇都在
  // 讲两份副本迟早分家。
  //
  // 交换的是什么：名录里会有几行没有照片（`fixture-integrity` 把「记录数多过照片数」记成
  // note，不是 fail），换掉的是十张列表在同一批人名上循环。
  if (drawnFromAsARoster(pending.entity)) return supply;
  const share = photoShare(photographs, pending.entity);
  return Math.min(supply, share);
}

// How many photographs this entity may take before the next one starves. `contenders` is
// how many *other* seeded entities resolve to the same pool, counted once per run in
// `planFixtures` and passed down — this function is called per entity and cannot see them.
// 导出，因为上面的 `photoContention` 报告要报的正是这个上限。自己再乘一遍除法就是第二份
// 副本，而这份文件里到处写着两份副本迟早会分家。
export function photoShare(photographs, entity, contenders = PHOTO_CONTENDERS.get(entity) ?? 1) {
  if (contenders <= 1) return photographs;
  return Math.max(2, Math.floor(photographs / contenders));
}

// Set once per run, before the seeding loop. A module-level map rather than another
// parameter threaded through `recordCountFor` -> `seedFloorFor`, both of which are exported
// and tested against their current signatures.
const PHOTO_CONTENDERS = new Map();

export function setPhotoContenders(counts) {
  PHOTO_CONTENDERS.clear();
  for (const [entity, n] of counts) PHOTO_CONTENDERS.set(entity, n);
}

// 有多少个别的字段指着这张表。
//
// 照片供给是**这张表自己**的账；这张是别人的账。两者以前只算了前一张，于是一个被十个字段
// 引用的实体因为「它有照片」而只播了 4 行——交付回来的抱怨原话是「demo 数据很多都是一样的」，
// 而它确实是：员工只有 4 条，请假、报销、考勤、面试、异动、工资单每一页的人名都在这 4 个里
// 循环。真正的因果是「照片够几张」，不是「表该有几行」。
const RELATION_PRESSURE = new Map();

export function setRelationPressure(counts) {
  RELATION_PRESSURE.clear();
  for (const [entity, n] of counts) RELATION_PRESSURE.set(entity, n);
}

// 三个字段起算。
//
// 语料标定：417 个包里 21 个实体（19 个包）同时满足「有图片字段」和「被 ≥3 个字段引用」，
// 例如养老院的 长者档案（被 7 个字段引用、只播 4 行）、创作者营销的 创作者（被 5 个引用、
// 播 3 行）。降到 2 会把 132 个实体拉进来，其中大多数只是「一对一的详情表」，那种表多播几行
// 没有读者；升到 4 会漏掉 长者档案 以外的一半。3 是这条曲线上唯一把「被当成名录用」和
// 「只是被引用一次」分开的位置。
// 被两条关系指着就算名录,不是三条。
//
// 标定(417 个包,声明 `image` 且被关系指着的实体):地板 3 时豁免 21 个,降到 2 变成 62 个 ——
// 新增的 41 个是 Species / Course / Event / Applicant / CatalogItem / Employee 这类,形状上
// 确实都是「别人反复指着的那张名录」。而两条关系指着的实体被照片池压到两三行时,产品说的是
// 一句关于这门生意的假话:一个只有三张专辑的音乐人、一个只有两门课的机构。
//
// 换来的代价是这些名录里会有几行照片重复 —— `fixture-integrity` 把「记录数多过照片数」记成
// note 而不是 fail,而 `photoContention` 那段自己的论证是关于**两张目录并排显示同一批照片**,
// 那仍旧由竞争者计数挡着,没有放开。
const RELATION_PRESSURE_FLOOR = 2;

function drawnFromAsARoster(entityName) {
  return (RELATION_PRESSURE.get(entityName) ?? 0) >= RELATION_PRESSURE_FLOOR;
}

export function recordCountFor(pending, fields, predicateFields, supply = {}) {
  // `Math.max(2, …)` and not the state count alone. One record per state is the coverage
  // rule, and it reads as a count until the lifecycle has exactly one state — a `status`
  // field declaring a single option, which is how a derived domain spells "published, and
  // there is nothing else it can be". That yielded one record, and forge's own
  // `validateFixturePlan` refuses any entity under two
  // (`<E> requires at least two initial records`), so the deterministic plan this file
  // exists to produce was rejected by the validator it feeds, every time, for that shape.
  // Measured on a pt-BR memorial: `MemorialPhoto` declared `options: ['Publicado']` and the
  // first `fixtures --apply` blocked with exactly that message, costing a model round trip
  // on a path whose whole claim is that it needs none. Two is the same floor
  // `photoCeilingFor` below already calls "the floor under the ceiling".
  //
  // An entity that cannot fill a second row differently now fails `repeats one record`
  // instead, which names the field to vary; it failed the count rule before, which named
  // nothing. Neither shipped.
  // A lifecycle-less entity has no coverage rule to scale, so it takes the flat count and
  // the same supply question: 3 is the floor, and 6 where the identity is a counter and the
  // record has something else to vary. `GateStand` and `GroundCrew` on a ground-handling
  // console are the measured case — resource entities, no lifecycle, no name family, three
  // rows each, and their three List pages came back at whitespace 0.48/0.48/0.50 while
  // every board on the same product had been fixed. A facility with three gate stands is
  // also a false statement about the business. Everything that bounds the lifecycle branch
  // bounds this one: the photo ceiling below still clamps it, `variesBeyondItsCycle` still
  // refuses an entity whose rows would be duplicates, and an entity with real names to
  // spend keeps the count `seedFloorFor` gives it rather than doubling past them.
  const base = pending.expectedStates?.length
    ? Math.max(2, pending.expectedStates.length * stateDepthFor(pending, fields, supply))
    : 3 * stateDepthFor(pending, fields, supply, { rowScopeCounts: false });
  const queried = predicateFields ?? new Set();
  let needed = base;
  for (const field of fields) {
    if (!queried.has(field.name)) continue;
    const options = Array.isArray(field.options) ? field.options.length : 0;
    if (options > needed) needed = options;
  }
  const count = Math.max(needed, seedFloorFor(pending, fields, supply));
  // A ceiling, and the only one in this function.
  //
  // Everything above is a floor — states to cover, options to cycle, names available — and
  // a floor cannot answer the one supply that is shared between entities. Three
  // photographed entities on one six-photo pool each cleared a floor of 3, the page needed
  // nine photographs, and two catalogues rendered the same three dogs. Lowering the *floor*
  // did nothing: `base` is 3 for a lifecycle-less entity and `Math.max` keeps it.
  //
  // A lifecycle's state coverage is not negotiable — one record per state or the board
  // ships an empty column, and a photograph is worth less than a state. But the rows
  // `stateDepthFor` adds *past* coverage are worth exactly what a catalogue's third row is
  // worth, so they answer to the pool like everything else: the clamp is applied and the
  // coverage floor is put back under it. Before this the whole count skipped the ceiling,
  // which was safe only because the count could not exceed the state list.
  const ceiling = photoCeilingFor(pending, fields, supply);
  if (ceiling === null) return count;
  return pending.expectedStates?.length
    ? Math.max(pending.expectedStates.length, Math.min(count, ceiling))
    : Math.min(count, ceiling);
}

// How many rows deep the deepest column of a Board should be: 1 (coverage only) or 2.
//
// `expectedStates.length` is a *coverage* rule — every column gets a card so none of them
// ships empty — and on every other surface something else raises the count past it. On a
// Board nothing does, so the coverage floor is also the ceiling and the deepest column is
// one card tall. That is not just short, it is a Board saying nothing: the whole claim of a
// pipeline view is the distribution, and a header row reading 1 · 1 · 1 · 1 · 1 carries no
// distribution at all.
//
// Measured, one 5-state board at 1440x900, nothing but the record count changed:
//
//   deepest column   records   fill   deadTail
//   1 (today)              5   0.42       0.42   <- 3 points under the whitespace gate
//   2                     10   0.76       0.08
//   3                     15   0.84       0.00
//
// So: two, not three. The second row is where the page stops reading as a header over an
// empty canvas, and the third buys 8 points of tail for another five records.
//
// Gated on there being no name supply, which is the same supply argument `seedFloorFor`
// makes one function up and not a weaker version of it. That floor exists because
// `identityValue`'s families hold 3-6 real names and seeding past one yields 「菜品7号」 —
// "fuller and visibly faker, which is a worse trade than the empty screen". An entity whose
// family holds *nothing* is already being named by counter on its very first record, so
// there is no supply left to spend and the trade the floor refuses is not on offer: 处置计
// 划8号 is exactly as real as 处置计划3号. Calibrated against the shipped corpus rather than
// assumed — of 1,165 entities carrying a multi-state `status` field, **935 (80%) match no
// identity family** and are already counter-named today.
//
// The entities that *do* have names take their depth from `seedFloorFor` instead, which is
// the same number arrived at honestly: every identity family now holds **12** values (they
// held 4-6, and 4-6 names over a 4-6 state lifecycle is exactly the one-card-per-column
// board this exists to fix — measured as `task-kanban` at fill 0.42 / deadTail 0.42 while
// `project-kanban` beside it, counter-named and therefore unbounded, sat at 0.74 / 0.10).
// A 12-name floor over a 5-state lifecycle seeds 12, which is two deep and named all the
// way down, so the branch above never has to choose between a full board and a real one.
function stateDepthFor(pending, fields, supply = {}, { rowScopeCounts = true } = {}) {
  const { language = 'zh', rowScoped } = supply;
  if (identityCapacity(pending.label ?? pending.entity, language) > 0) return 1;
  // The same guard `seedFloorFor` applies to its own floor, for the same reason: an entity
  // made only of closed option lists has exactly as many distinct rows as its longest list,
  // and a row past that is refused by `fixture-integrity` as `repeats one record` — which
  // is true, and unfixable by varying anything.
  if (!variesBeyondItsCycle(pending, fields, supply)) return 1;
  // A photographed entity keeps its count, whatever its identity is spelled like. The
  // argument for doubling is that a counter-named entity has no supply to run out of — and
  // that is true of its *names* and false of its pictures: `photo-library`'s tags hold 3-6,
  // `fixture-integrity` fails an entity that repeats one, and the ceiling below only clamps
  // a pool more than one entity is drawing from (`photoCeilingFor` returns null for a sole
  // contender, which was safe at 3 rows and is not at 6). Caught by
  // `request-gap.test.mjs`: 寄养房型 alone on its pool went to 6 against a tag of 3.
  //
  // 除非它是被别人当名录用的那张表。照片池限的是**照片**，不是行数：`fixture-integrity`
  // 把「记录数多过照片数」记成 note（warn），不是 fail，所以照片先用完、后面的行没有照片，
  // 是一个已经被这套流水线接受的状态；而 4 个员工撑起十张列表不是。
  if (!drawnFromAsARoster(pending.entity)
    && fields.some(field => IMAGE_FIELD_TYPES.has(String(field?.type ?? 'text').toLowerCase()))) return 1;
  // Four, when some role reads this entity by row. Two is what an *unscoped* role sees, and
  // the default role of a product with row scoping is not one: `personaScopedOwnership` in
  // `actor-subject.ts` hands `persona-<role>` "half the rows, at least one, and never all
  // of them where there is more than one" — deliberately, so the scope can be seen working.
  // Half of an evenly-cycled list is exactly one full cycle, so a doubled count leaves the
  // row-scoped role looking at the same one-card-per-column board it had before. Measured on
  // a scaffolded project console: `Project` seeded 10, `manager` saw a 2-deep board and
  // `operator` — the contract's `defaultRole`, and the role `judge` grades under — still saw
  // 5 rows, one per state, at deadTail 0.42.
  //
  // Four is not a second guess at the same number: it is two after the halving, which is the
  // one the ladder above was measured on.
  return rowScopeCounts && rowScoped?.has(pending.entity) ? 4 : 2;
}

/**
 * The entities some role reads one row at a time, by the predicate `actor-subject.ts` uses
 * to hand rows out — the two substrings and `scope: 'own'`, asked of the policy rather than
 * of one verb. Restated here rather than imported because that file is TypeScript inside a
 * provider adapter; the pair is pinned by a test naming both, so a drift is visible.
 *
 * `record.id == user.id` is excluded, and the reason is that doubling the seed cannot move
 * what this persona sees — not that it sees a single row. `personaScopedOwnership` hands an
 * identity-scoped claimant a **constant** one row rather than a proportion, so the count it
 * reads does not track the total. Measured 2026-09-09 on a three-row 员工 table: the subject
 * claim stamps the actor's own row, the identity-scoped branch stamps one more on top of it,
 * both land as `_ownerId: persona-<role>`, and the read side resolves the grant through the
 * `_ownerId` fallback — so the persona reads two rows at a seed of three and still two at a
 * seed of six. The ladder above measures a halving; a constant is not halved, so this grant
 * has no business on it.
 *
 * Do not restate that as "this persona only sees its own row". A static gate in
 * `relation-access` did exactly that in 2026-09-09, concluded an assignee picker built on
 * this grant was unfillable, and was reverted — the picker does offer somebody else. What
 * rows a role reads is measured by `row-visibility` / `assignment-reachability`.
 */
function rowScopedEntities(definition) {
  const scoped = new Set();
  const roles = definition?.app?.roles?.roles ?? definition?.roles?.roles ?? {};
  for (const policy of Object.values(roles)) {
    if (!policy || typeof policy !== 'object' || policy.access === '*') continue;
    const entities = policy.entities;
    if (!entities || typeof entities !== 'object') continue;
    for (const [entity, grant] of Object.entries(entities)) {
      if (!grant || typeof grant !== 'object') continue;
      const verbs = ['read', 'update', 'delete'].map(verb => grant[verb]);
      if (verbs.some(value => typeof value === 'string' && /^\s*record\.id\s*==\s*user\.id\s*$/u.test(value))) continue;
      // `tenant` as well as ownership, because the halving is what this is measuring and
      // both spellings produce it. `actor-subject.ts` hands a row-scoped persona half the
      // rows; a tenant-scoped one is halved a different way and just as deliberately — the
      // `tenant` vocabulary offers exactly two values so that "a tenant-scoped list shows
      // about half the rows, the other half belongs to another tenant, and the filter is
      // visibly working". Measured: `FlightTurnaround` is tenant-scoped, was seeded 10 by
      // the 2x branch, and its board came back at deadTail 0.58 for the default role — one
      // card per column again, because the operator saw 5.
      const byRow = grant.scope === 'own'
        || grant.scope === 'tenant'
        || verbs.some(value => typeof value === 'string'
          && (value.includes('owner') || value.includes('user.id') || value.includes('tenant')));
      if (byRow) scoped.add(entity);
    }
  }
  return scoped;
}

// The share of a contended photo pool this entity may spend, or `null` when nothing is
// contended and the count stands as computed.
function photoCeilingFor(pending, fields, { productText = '' } = {}) {
  const imageFields = fields.filter(
    field => IMAGE_FIELD_TYPES.has(String(field?.type ?? 'text').toLowerCase()),
  );
  if (imageFields.length === 0) return null;
  const contenders = PHOTO_CONTENDERS.get(pending.entity) ?? 1;
  if (contenders <= 1) return null;
  // 同 `stateDepthFor`：这张表的行数是别人的页面在用，不该由它自己分到几张照片来决定。
  // 两处必须写同一个判据——只放开其中一个，另一个会把行数原样压回去。
  if (drawnFromAsARoster(pending.entity)) return null;
  const photographs = Math.min(...imageFields.map(field => photosFor(
    `${pending.label ?? ''} ${pending.entity ?? ''} ${field.label ?? ''} ${field.name ?? ''}`,
    productText,
    pending.label ?? '',
  ).photos.length));
  if (!Number.isFinite(photographs) || photographs <= 0) return null;
  // Two is the floor under the ceiling: a one-record catalogue reads worse than a repeat,
  // so when the pool cannot give every contender two this yields and the repeat stands.
  return Math.max(2, Math.floor(photographs / contenders));
}

// Seeded before the generation loop, because a relation can point at an entity this pass
// will never generate. Scaffold pre-seeds operational resources into the fixture plan, so
// forge marks them settled and leaves them out of the request's `entities` -- and a pool
// built only from what this pass generates has nothing for them.
//
// Measured on a field-service product with a pre-seeded `Technician`: every
// `WorkOrder.technician` and `ServiceVisit.technician` came back `undefined` (10 of 60
// relation cells blank, 0 dangling), both relationships emitted `coverage: []`, and
// `--apply` stopped on `FIXTURES_INVALID` -- so all twelve authored entities stayed
// `pending` and the app opened on bootstrap seeds. The blank cells were the worse half:
// the product's whole point is assigning work orders to technicians.
//
// `settledRecordIds` is forge disclosing exactly these ids. The plan on disk is the same
// fact read a second way, so a forge that predates the disclosure still resolves.
export function settledRelationPool(request, plan) {
  const pool = new Map();
  for (const [entity, disclosure] of Object.entries(request?.settledRecordIds ?? {})) {
    if (disclosure?.recordIds?.length) pool.set(entity, [...disclosure.recordIds]);
  }
  if (pool.size > 0) return pool;
  for (const entry of plan?.entities ?? []) {
    if (!entry?.mode || entry.mode === 'pending' || !entry.identityField) continue;
    const ids = (entry.records ?? [])
      .map(record => record?.[entry.identityField])
      .filter(value => value !== undefined && value !== null && value !== '');
    if (ids.length > 0) pool.set(entry.entity, [...new Set(ids)]);
  }
  return pool;
}

// A FAQ whose every answer is checkable against the app it ships with.
//
// The delivered 自由潜 site read 「常见问题1号」 / 「常见问题1号 的解答说明。」 on all three rows
// of its help page: the identity generator named the record and the longtext fallback
// filled the body, neither knew the other existed, and nothing there was a question or an
// answer. A visitor was shown the generator's own bookkeeping.
//
// The obvious repair is a table of six plausible questions, and it is the wrong one. Every
// answer a business FAQ gives is a *commitment* — when we open, whether you can cancel, what
// we accept as payment, what we lend you when you arrive — and a generated commitment is
// indistinguishable, on the page, from one the business actually made. This generator does
// not know any of them and must not appear to.
//
// What it does know is the contract, and the contract is a document about this product that
// is true by construction: these entities exist, these fields are declared on them, these
// are required to submit one, this is the set of states a record moves through. So every row
// below is a question about the app, answered by reading the app's own declarations back.
// Nothing here states a policy, a price, an hour, a payment method or an inclusion. The
// honest limit, stated plainly because the next author will feel the pull of the table
// again: these read as product help rather than as the business's own voice, and product
// help that is true beats a business voice that is invented.
//
// Rows are emitted in entity order and capped by what the contract supports; an entity that
// declares nothing answerable contributes nothing, and a FAQ with fewer rows than records
// lets the remaining records fall through to the ordinary path rather than padding itself.
export function faqRows(entities, fieldsByEntity, selfEntity, zh) {
  // Grouped per entity and then interleaved, because a FAQ is usually shorter than the
  // number of rows this can derive and the first N of a flat list all came off the first
  // entity: a three-row help page asked how to submit a 体验课预约, which states a
  // 体验课预约 has, and what the 体验课预约 page shows — three questions about one of the
  // product's six pages. Round-robin makes the first three rows cover three different ones,
  // which is what a reader of a three-question FAQ needs.
  const perEntity = [];
  const list = labels => labels.join(zh ? '、' : ', ');
  for (const pending of entities ?? []) {
    const rows = [];
    const say = (question, answer) => rows.push([question, answer]);
    if (!pending?.entity || pending.entity === selfEntity) continue;
    if (faqEntity(pending.label, pending.entity)) continue;
    const label = String(pending.label ?? pending.entity);
    const fields = (fieldsByEntity.get(pending.entity) ?? [])
      .filter(field => !providerStripsField(field));
    if (fields.length === 0) continue;
    const named = fields.map(field => String(field.label ?? field.name)).filter(Boolean);
    if (named.length === 0) continue;

    // What you have to supply to create one. Read off `required`, which is the same fact
    // the form enforces, so the answer and the form cannot disagree.
    //
    // Minus the state field, which is required and is *not* something the submitter fills
    // in: the first cut answered 「填写报名人姓名、期望到店日期、预约状态后提交」 and 预约状态 is
    // set by the workflow, never by the visitor. An instruction to fill in a control that
    // is not on the form is the one kind of false sentence a derived answer can still
    // produce, because `required` alone does not say who supplies the value.
    const required = fields
      .filter(field => field.required && field.name !== pending.stateField)
      .map(field => String(field.label ?? field.name)).filter(Boolean);
    if (required.length > 0 && visitorSubmits(pending)) {
      say(
        zh ? `如何提交「${label}」？` : `How do I submit a ${label}?`,
        zh
          ? `打开「${label}」页面，填写${list(required)}后提交。带 * 的为必填项。`
          : `Open the ${label} page and fill in ${list(required)}, then submit. Fields marked * are required.`,
      );
    }

    // The states the contract declares for it, named in the contract's own words.
    const states = (pending.expectedStates ?? []).map(state => String(state)).filter(Boolean);
    if (states.length > 0) {
      const stateLabel = fields.find(field => field.name === pending.stateField);
      const heading = String(stateLabel?.label ?? stateLabel?.name ?? (zh ? '状态' : 'status'));
      say(
        zh ? `「${label}」有哪些${heading}？` : `Which ${heading} values can a ${label} have?`,
        zh
          ? `${heading}共 ${states.length} 种：${list(states)}。`
          : `There are ${states.length}: ${list(states)}.`,
      );
    }

    // What a record of this kind shows. True by construction — these are the declared
    // columns, which is exactly what the list and detail surfaces render.
    say(
      zh ? `「${label}」页面上能看到哪些信息？` : `What does the ${label} page show?`,
      zh
        ? `每条${label}记录包含${list(named.slice(0, 5))}${named.length > 5 ? ' 等字段' : ''}。`
        : `Each ${label} record carries ${list(named.slice(0, 5))}${named.length > 5 ? ', and more' : ''}.`,
    );
    if (rows.length > 0) perEntity.push(rows);
  }
  const interleaved = [];
  for (let depth = 0; perEntity.some(rows => rows.length > depth); depth += 1) {
    for (const rows of perEntity) if (rows[depth]) interleaved.push(rows[depth]);
  }
  return interleaved;
}

// A FAQ answer must not recite a column the reader will never see filled. `email`/`phone`
// and anything `sensitive` are dropped from every seeded record by the provider (forge's
// own fixtures gate says so and fails a surface that foregrounds one), so naming them in
// an answer about what a page shows would be the one false sentence in a derived table.
// Whether a visitor is the one who creates a record of this kind, which is the premise
// the 「如何提交」 question asserts. Forge already decides this, and says so on the request:
// `modeRequired: 'empty-state'` is set by `fixtureModeConstraint` for exactly the entities
// that hold what a visitor submits, which is why they ship with no seed records at all.
//
// Without the gate, every entity with a required field got the question, and the answer
// told a diving school's visitors how to submit a 潜点 (dive site) and a 考证套餐 (course
// package) — two catalogue pages the business writes and nobody else can. The sentence is
// grammatical, derived, and false, and no amount of care about *wording* would have caught
// it: the wrong part was which entities were asked about.
function visitorSubmits(pending) {
  return pending?.modeRequired === 'empty-state' || pending?.mode === 'empty-state';
}

export function providerStripsField(field) {
  return field?.sensitive === true
    || ['email', 'phone'].includes(String(field?.type ?? '').toLowerCase())
    // 服务端每次读都自己算出来的列。播种它等于往一列**只读**的格子里写一个数,而那个数会被
    // 下一次读覆盖掉 —— 中间那段时间里,计划文件、`--review` 的分片和任何直接读库的东西看到
    // 的都是它。实测过一次:`Budget` 被播成 `amount: 0, spent: 2830, remaining: 4470`,
    // 三个数彼此对不上,而对不上的原因是其中两个根本不该由播种器来说。
    //
    // 三种拼法都读:`derived`(载荷自己标的)、`rollup`(子行的合计)、`formula`(本行的算式)。
    // `projectContract` 现在把后两种也投成 `derived`,所以第一个键通常就够了 —— 另外两个是
    // 为了让这个判断不依赖那一步先发生。
    || field?.derived === true
    || Boolean(field?.rollup)
    || Boolean(field?.formula);
}

// The hero photograph `scaffold` baked, so the records can deal around it.
async function reserveHeroPhoto(appRoot) {
  try {
    const registry = await readFile(
      path.join(appRoot, 'client/src/view-renderer/view-registry.ts'), 'utf8');
    const match = /PAGE_HERO_PHOTO: string \| null = "([^"]+)"/u.exec(registry);
    reservePhoto(match ? match[1] : null);
  } catch {
    // A ToB console writes no hero, and a run whose registry is unreadable is a run that
    // reserves nothing — which is exactly the behaviour before this existed.
    reservePhoto(null);
  }
}

// Where a superseded plan goes, so a `--replan` is recoverable rather than destructive.
export const SUPERSEDED_PLAN = 'industry/fixture-plan.superseded.json';

/**
 * Where the seed plan on disk and the contract on disk disagree — the reading a run makes
 * by eye after a `redomain`, and the one it had no command for.
 *
 * Two disagreements, both of which mean the plan predates the domain rather than describing
 * it. Anything else a changed domain does to a plan is already reported: a column no record
 * fills is `narrowEmptyColumns`, a record the database lost is `seedState`.
 *
 *   `missing` — a field the generator *would* fill and no record carries. A field it would
 *     not fill is legitimately absent on every row (that is `unfillableFields`, measured to
 *     never over-promise), so asking the generator rather than the schema is what keeps this
 *     quiet on an ordinary plan.
 *   `outsideOptions` — a value no longer in the closed set its field declares. This is the
 *     shape a run meets after answering `NOCODE_SEED_PLACEHOLDER_FIELDS`: 「待补充」 was a
 *     legal value for a bare text field and is not one for the `options` that replaced it.
 */
export function planStaleness(definition, plan) {
  const app = definition?.app ?? definition ?? {};
  const entities = new Map((app.entities ?? []).filter(entity => entity?.name).map(entity => [entity.name, entity]));
  // The same probe `unfillableFields` runs, inlined rather than imported: that module reads
  // this one, and a cycle back would make the pair depend on hoisting order to work.
  const zh = vocabularyLanguage(app.locale ?? definition?.locale ?? '') === 'zh';
  const pool = new Map([...entities.keys()].map(name => [name, ['甲', '乙', '丙']]));
  const wouldFill = (entity, field) => {
    for (let index = 0; index < 4; index += 1) {
      const value = valueForField(field, index, zh, pool, `${entity.label ?? entity.name}${index + 1}号`, 0);
      if (value !== undefined && value !== null && String(value).trim() !== '') return true;
    }
    return false;
  };
  const missing = [];
  const outsideOptions = [];
  // A key the records set and the contract no longer declares.
  //
  // The mirror image of `missing`, and the one that blocks rather than misleads: the
  // reviewed merge is positional and refuses a stray key outright, one refusal per record.
  // Measured on a 蕉庭 run that dropped `DiningTable` from a consumer payload — the carried
  // plan still set `diningTable` on all 28 Reservations, `--apply --reviewed` answered
  // `Reservation[n] sets \`diningTable\`, which Reservation does not declare` 28 times, and
  // the run answered *that* by hand-writing a script to strip unknown keys out of the
  // shards. `--replan` is the answer and nothing named it, because this function only ever
  // looked at the fields the contract still has.
  const dropped = [];
  const droppedEntities = [];
  for (const entry of Array.isArray(plan?.entities) ? plan.entities : []) {
    const entity = entities.get(entry?.entity);
    const records = Array.isArray(entry?.records) ? entry.records : [];
    if (!entity) {
      if (entry?.entity && records.length > 0) {
        droppedEntities.push({ entity: entry.entity, records: records.length });
      }
      continue;
    }
    if (entry.mode === 'pending') continue;
    if (records.length === 0) continue;
    const declaredNames = new Set((entity.fields ?? []).map(field => field?.name).filter(Boolean));
    const strayKeys = [...new Set(records.flatMap(record => Object.keys(record ?? {})))]
      .filter(key => !declaredNames.has(key));
    for (const key of strayKeys) {
      dropped.push({
        entity: entity.name,
        field: key,
        records: records.filter(record => record?.[key] !== undefined).length,
      });
    }
    for (const field of entity.fields ?? []) {
      if (!field?.name || field.name === entry.identityField) continue;
      const carried = records.filter(record => {
        const value = record?.[field.name];
        return value !== undefined && value !== null && String(value).trim() !== '';
      });
      if (carried.length === 0) {
        if (wouldFill(entity, field)) {
          missing.push({ entity: entity.name, field: field.name, records: records.length });
        }
        continue;
      }
      const options = (field.options ?? [])
        .map(option => (typeof option === 'string' ? option : option?.value))
        .filter(value => value !== undefined && value !== null)
        .map(String);
      if (options.length === 0) continue;
      const strays = [...new Set(carried
        .map(record => String(record[field.name]))
        .filter(value => !options.includes(value)))];
      if (strays.length > 0) {
        outsideOptions.push({ entity: entity.name, field: field.name, values: strays.slice(0, 4) });
      }
    }
  }
  if (missing.length === 0 && outsideOptions.length === 0
    && dropped.length === 0 && droppedEntities.length === 0) return null;
  return {
    missing: missing.slice(0, 12),
    outsideOptions: outsideOptions.slice(0, 12),
    ...(dropped.length > 0 ? { dropped: dropped.slice(0, 12) } : {}),
    ...(droppedEntities.length > 0 ? { droppedEntities: droppedEntities.slice(0, 12) } : {}),
    ...(missing.length > 12 ? { missingOmitted: missing.length - 12 } : {}),
    ...(outsideOptions.length > 12 ? { outsideOptionsOmitted: outsideOptions.length - 12 } : {}),
    ...(dropped.length > 12 ? { droppedOmitted: dropped.length - 12 } : {}),
    detail: 'The seed plan on disk was written against a different domain than the contract '
      + 'beside it. `missing` names fields the generator would fill and no record carries; '
      + '`outsideOptions` names values that are no longer in the closed set their field '
      + 'declares; `dropped` and `droppedEntities` name what the records still answer for '
      + 'and the contract no longer has. The first two are structurally valid and invisible '
      + 'to every gate — answers to an older question. The last two are not: a reviewed '
      + 'apply refuses a stray key once per record, and no amount of correcting values in '
      + 'the shard removes it.',
    decide: '`nocode fixtures <root> --apply --replan` supersedes the plan and generates it '
      + 'again from the contract that is on disk now — the deterministic path, no review pass. '
      + 'Keep the plan as it is when the records were written or corrected by hand and the '
      + 'disagreement is the point; `--replan` throws that work away.',
  };
}

// A value forge actually answered, as opposed to left empty or marked unresolved.
// `generation-governance.mjs` writes the marker into a media slot a View makes mandatory,
// and reading only for `''` here would take the marker as an answer and ship
// `<img src="待补充">`.
export const answeredMediaValue = value => typeof value === 'string' && value.trim() !== ''
  && !UNRESOLVED_PREFIXES.some(marker => value.trim().startsWith(marker));

// Which of an entity's image fields the attachment has no column for — the ones the
// picture loop below must leave alone. See the comment at its call site for why dealing
// photographs into these is worse than leaving them empty. Only ever answers for
// `source: 'imported'`, the marker `ingest.mjs` writes on rows that came off an
// attachment: a pre-seeded resource is blank because forge has no photo library, which is
// the exact gap that loop exists to close.
export function imageFieldsWithoutSource(entry, imageFields) {
  if (entry?.source !== 'imported') return [];
  const records = Array.isArray(entry?.records) ? entry.records : [];
  if (records.length === 0) return [];
  return imageFields.filter(
    field => records.every(record => !answeredMediaValue(record?.[field.name])),
  );
}

/**
 * 盘上计划里同一实体、同一位置的记录，把仍然合法的值盖回刚生成的记录上。
 *
 * `redomain` 把 `fixture-plan.json` 带到新 app，forge 却对契约变过的实体（一列改了类型、加了
 * 一列）整个重新索要记录——于是审校过的十条用户、六条检验、六条合同各自回到「用户1号」。实测一
 * 份设备台账丢了两次，靠归档目录里的旧计划按位置恢复。这里做的正是那件事，按列而不是按行：
 * 一个值只在它对新契约仍然合法时才盖回去（闭集里的值、能解析的数、日期形状、布尔、链接），
 * 自动编号与派生列不盖（前者是序列，后者读时算），状态不在期望集合里的不盖。
 */
export function overlayCarriedValues(record, carried, fields, pending) {
  if (!record || !carried || typeof carried !== 'object') return 0;
  let kept = 0;
  const states = new Set((pending?.expectedStates ?? []).map(String));
  for (const field of fields ?? []) {
    const name = field?.name;
    if (!name || !(name in carried)) continue;
    const value = carried[name];
    if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) continue;
    if (field.derived === true || field.rollup || field.formula) continue;
    if (String(field.sourceType ?? '') === 'autonumber') continue;
    const type = String(field.type ?? 'text').toLowerCase();
    const options = Array.isArray(field.options)
      ? field.options.map(option => (typeof option === 'string' ? option : option?.value)).filter(Boolean).map(String)
      : null;
    let legal = false;
    if (name === pending?.stateField) legal = states.size === 0 || states.has(String(value));
    else if (options && options.length > 0) {
      legal = Array.isArray(value) ? value.every(item => options.includes(String(item))) : options.includes(String(value));
    } else if (['number', 'integer', 'decimal', 'currency', 'money', 'amount', 'price', 'percent', 'rating', 'duration'].includes(type)) {
      legal = Number.isFinite(Number(value));
    } else if (type === 'date') legal = /^\d{4}-\d{2}-\d{2}$/u.test(String(value));
    else if (['datetime', 'timestamp'].includes(type)) legal = typeof value === 'string' && /T/u.test(value) && !Number.isNaN(Date.parse(value));
    else if (type === 'boolean') legal = typeof value === 'boolean';
    else if (['image', 'photo', 'picture', 'file', 'attachment', 'document', 'url', 'video'].includes(type)) {
      legal = typeof value === 'string' && /^(?:https?:\/\/|data:|\/)/u.test(value);
    } else if (['email', 'phone'].includes(type)) legal = false;
    else legal = typeof value === 'string' || typeof value === 'number';
    if (!legal) continue;
    record[name] = value;
    kept += 1;
  }
  return kept;
}

/**
 * 盘上的审校稿是不是「已应用计划的一面镜子」——也就是没有任何未应用的工作。
 *
 * forge 的 fixtures 门只问一件事：`industry/planning-response.json` 在不在。在，它就断言
 * 「this run wrote the records and the app never received them」并把整份 `verify` 判成 fail。
 * 那句话在一种状态下是**假的**：`--review` 跑在一个已经播过种的产品上时，走的是
 * `reviewBaseFromAppliedPlan` 那条路——它把**已应用的计划**原样写成审校稿（命令自己打的那句
 * 「already applied; rebuilding the review from the plan on disk」）。记录就在库里，文件只是
 * 它的镜子。
 *
 * 实测一份 PT COMEX 交付：`fixtures --apply` ok → `fixtures --review --split` → `verify`
 * **blocked**，红的就是这一条。那一轮为清掉一个文件跑了一次 `--apply --reviewed`，而那次
 * 自己回的是 `reviewUnchanged`（一条记录都没改过），也就是白付一趟。
 *
 * 判据不用标记文件：拿盘上的审校稿和「此刻从已应用计划重建出来的那份」比。相同 → 镜子，
 * 那句断言为假；作者一旦改了任何一格，两者立刻不同 → 断言恢复为真，门照旧拦。所以它自带
 * 有效期，不会把一份**真的**改过却没应用的审校稿放过去。
 */
export async function reviewMirrorsAppliedPlan(appRoot) {
  const onDisk = await readFile(path.join(appRoot, 'industry/planning-response.json'), 'utf8')
    .then(raw => JSON.parse(raw))
    .catch(() => null);
  if (!onDisk) return false;
  const base = await reviewBaseFromAppliedPlan(appRoot);
  if (!base) return false;
  return reviewDigest(onDisk) === reviewDigest(base);
}

export const SUPERSEDED_REVIEW = 'industry/planning-response.superseded.json';

/**
 * A review file the applied plan no longer reads. `--apply --reviewed` consumes
 * `industry/planning-response.json`; a plain `--apply` over a hand-edited plan does not, and
 * forge's fixtures gate then reports 「fixtures authored but never applied」 on every later
 * `verify`. Moved beside the plan rather than removed, so an edit made there survives.
 */
export async function supersedeUnappliedReview(appRoot) {
  const reviewPath = path.join(appRoot, 'industry/planning-response.json');
  const carried = await readFile(reviewPath, 'utf8').catch(() => null);
  if (carried === null) return null;
  await writeFile(path.join(appRoot, SUPERSEDED_REVIEW), carried);
  await rm(reviewPath, { force: true });
  return SUPERSEDED_REVIEW;
}

// What a `--replan` is about to throw away that it cannot generate again.
//
// `--replan` means "generate the records from the contract on disk", and the contract cannot
// generate an imported row: those came out of the attachment, through `nocode data --apply`,
// and the only thing that can put them back is that command. So for every entity the
// attachment feeds, a replan is not a regeneration -- it is a deletion with a plausible
// replacement beside it.
//
// Measured on a 24-file archive: a run typed `fixtures --apply --replan` after `data --apply`
// and the plan went 2,452 rows -> 81. Nothing said so. Both the count and the entity names
// were on the two files this reads, and the run found out much later, from a page. It then
// did it a second time.
//
// The mapping is the authority on which entities those are, for the same reason
// `zipUncoveredEntities` reads it: a `sources` entry is the statement that this entity's rows
// come from the archive. An entity with a mapping but no rows in the plan yet is nothing to
// lose and is not reported.
export async function importedRecordsAtRisk(appRoot) {
  const read = async file => readFile(path.join(appRoot, file), 'utf8')
    .then(text => JSON.parse(text), () => null);
  const [mapping, plan] = await Promise.all([
    read('industry/data-mapping.json'),
    read('industry/fixture-plan.json'),
  ]);
  const mapped = new Set((mapping?.sources ?? [])
    .map(source => source?.entity)
    .filter(name => typeof name === 'string' && name !== ''));
  if (mapped.size === 0) return null;
  const entities = (plan?.entities ?? [])
    .filter(entry => mapped.has(entry?.entity) && (entry?.records ?? []).length > 0)
    .map(entry => ({ entity: entry.entity, records: entry.records.length }))
    .sort((left, right) => right.records - left.records);
  if (entities.length === 0) return null;
  return {
    entities,
    records: entities.reduce((total, entry) => total + entry.records, 0),
    sources: (mapping?.sources ?? []).length,
  };
}

export async function planFixtures(root, { onProgress, replan = false } = {}) {
  const appRoot = resolveAppRoot(root);
  // `forge fixtures` answers `not-required` off the plan that is on disk, so the only way to
  // ask for the records again is for that file not to be there. A measured run worked this
  // out and typed `rm industry/fixture-plan.json` twice — an undocumented step against the
  // one file `smoke`'s replay and `row-visibility` both read, and one this skill's own text
  // tells runs not to touch. Moved rather than removed, so the previous answer survives.
  if (replan) {
    const carried = await readFile(path.join(appRoot, 'industry/fixture-plan.json'), 'utf8').catch(() => null);
    if (carried !== null) {
      await writeFile(path.join(appRoot, SUPERSEDED_PLAN), carried);
      await rm(path.join(appRoot, 'industry/fixture-plan.json'), { force: true });
      onProgress?.(`superseded the seed plan on disk — the previous one is at ${SUPERSEDED_PLAN}`);
    }
  }
  onProgress?.('forge fixtures: reading what still needs seed records');
  const requestRun = await runForge(['fixtures', root]);
  const request = parseForgeJson(requestRun.stdout);
  // A nonzero exit does not mean forge said nothing — `FIXTURES_INVALID` and similar
  // coded blockers print a real, detailed JSON body to stdout and exit nonzero, and
  // that body is the useful half. Discarding it whenever the exit code disagreed used
  // to leave a blank `stderr` in its place — measured cost: an agent that hit this had
  // to bypass nocode and call the vendored forge binary directly to see what forge had
  // already said. Only fall back to the generic blocked shape when there is truly
  // nothing to parse.
  if (!request) {
    return { status: 'blocked', stage: 'forge-fixtures-request', stderr: requestRun.stderr.slice(0, 2000) };
  }
  if (request.status === 'not-required') {
    // Settled, and a dead end until this said what to do next. A measured run wrote its
    // own `industry/fixture-plan.json` by hand, ran `--apply` to land it, and got this
    // line back: every entity is authored, so there is nothing to plan. Correct, and it
    // reads as a refusal — the run then tried `--apply --reviewed` (blocked: no review has
    // been written), and `forge fixtures --help` (an error). Three round trips to find a
    // sequence that was two commands long.
    return {
      status: 'not-required',
      detail: request.detail,
      decide: 'Every entity already has its records, so there is nothing left to plan. To '
        + '**change** them, the file to edit is `industry/planning-response.json`, and it '
        + 'is written by `--review`, not by hand: `nocode fixtures <root> --review` rebuilds '
        + 'it from the records that landed, then correct it in place and '
        + '`nocode fixtures <root> --apply --reviewed`. Editing `industry/fixture-plan.json` '
        + 'directly does not reach the seeder — `--review` reads it, but `--apply` plans '
        + 'over it — and `--apply --reviewed` refuses until a review exists.',
    };
  }
  if (request.status !== 'authoring-required') {
    return { status: 'blocked', stage: 'forge-fixtures-request', detail: request.detail ?? request };
  }

  const contractSource = await readFile(path.join(appRoot, 'client/src/contract.ts'), 'utf8');
  const contract = extractContract(contractSource);
  const definition = await readFile(path.join(appRoot, 'industry/final-app-definition.json'), 'utf8')
    .then(raw => JSON.parse(raw))
    .catch(() => null);
  const predicateFields = queryPredicateFields(definition);
  const rowScoped = rowScopedEntities(definition);
  const fieldsByEntity = withDroppedDeclarations(
    new Map(contract.entities.map(entity => [entity.name, entity.fields])), definition);
  // 读时计算的列不进种子 —— 见 `seedSkippedColumns`。定义与投影两边取并集，这里算一次，
  // 主循环按实体查；最后再对整份计划扫一遍，兜住 faq / 补列 / 对账那些不经主循环的写入口。
  const seedSkipped = seedSkippedColumns(definition, contract);
  const derivedSkipped = [];
  // 契约自己声明的守恒不变量（`rules.validation[].effect.refuse`），见 `conservationCeilings`。
  const validationRules = Object.values(definition?.app?.rules?.validation ?? {});
  const zh = isChineseLocale(contract.locale);
  const language = vocabularyLanguage(contract.locale);
  // What the *product* is about, for the second tier of photo matching: an entity whose
  // own label names no subject (照护承诺, 服务区域) still belongs to a product that does.
  // Not just the product's name: a brand name is often a pun and rarely a subject.
  // `Book & Stay` (a pet-boarding site) has no subtitle, and `stay` is a real word in it,
  // so name-only matching sent every unmatched entity to hotel-room photographs. The
  // app's own entity labels are the reliable half — 寄养预约 says what this product is
  // about in a way the brand deliberately does not.
  const productText = [
    contract.name,
    contract.subtitle,
    ...(contract.entities ?? []).map(entity => entity.label ?? entity.name),
  ].filter(Boolean).join(' ');

  // Read once and kept: `settledRelationPool` wants it for relation targets, and the
  // image-patch pass below wants the records themselves.
  const settledPlan = await readFile(path.join(appRoot, 'industry/fixture-plan.json'), 'utf8')
    .then(raw => JSON.parse(raw))
    .catch(() => null);
  const relationPool = settledRelationPool(request, settledPlan);
  // 见 `overlayCarriedValues`：forge 因为契约变了而重新索要的实体，盘上的计划里往往还躺着
  // 一份审校过的记录。按位置把仍然合法的值盖回去，而不是整实体从头造。
  const carriedRecords = new Map((settledPlan?.entities ?? [])
    .filter(entry => entry?.entity && entry?.mode === 'initial-data' && Array.isArray(entry.records) && entry.records.length > 0)
    .map(entry => [entry.entity, entry.records]));
  const carriedOver = [];
  // Read from the registry `scaffold` just wrote, so the two agree by construction rather
  // than by both recomputing the same tag lookup.
  await reserveHeroPhoto(appRoot);
  const entities = [];
  const unresolved = [];
  // Deterministic because `seedOrder` is: the same contract deals the same photographs.
  const photoCursor = new Map();
  // How many seeded entities draw on each photo pool, counted before any of them is seeded
  // so the first one already knows it is sharing. See `photoShare` in seedFloorFor.
  const contenders = new Map();
  const poolOf = new Map();
  for (const pending of seedOrder(request.entities, fieldsByEntity)) {
    if ((pending.modeRequired ?? 'initial-data') === 'empty-state') continue;
    const imageFields = (fieldsByEntity.get(pending.entity) ?? []).filter(
      field => IMAGE_FIELD_TYPES.has(String(field?.type ?? 'text').toLowerCase()),
    );
    if (imageFields.length === 0) continue;
    // Keyed by the pool's own contents: two entities contend only when the tag resolver
    // hands them the same photographs, which is the thing that actually collides. Two
    // entities on different tags are not competing however similar their labels look.
    const key = photosFor(
      `${pending.label ?? ''} ${pending.entity ?? ''} ${imageFields[0].label ?? ''} ${imageFields[0].name ?? ''}`,
      productText,
      pending.label ?? '',
    ).photos.join('|');
    if (!key) continue;
    poolOf.set(pending.entity, key);
    contenders.set(key, (contenders.get(key) ?? 0) + 1);
  }
  setPhotoContenders([...poolOf].map(([entity, key]) => [entity, contenders.get(key) ?? 1]));
  // 同一处设置，因为两张表回答的是同一个问题的两半：这张表的照片够几张，别人的页面又要它
  // 有几行。算的是**字段数**而不是实体数——员工被 请假.申请人、请假.审批人、报销.报销人、
  // 报销.审批人… 十个字段指着，那是十张列表在同一批人名上循环。
  const pressure = new Map();
  for (const [owner, ownerFields] of fieldsByEntity) {
    for (const field of ownerFields ?? []) {
      const declared = field?.relationEntity ?? field?.relation;
      const target = typeof declared === 'string' ? declared : declared?.entity;
      if (typeof target !== 'string' || target === '' || target === owner) continue;
      pressure.set(target, (pressure.get(target) ?? 0) + 1);
    }
  }
  setRelationPressure([...pressure]);
  // 分池这件事会**压低记录数**，而它在结果里一个字都没有。
  //
  // 实测：一份餐厅领域里 `MenuItem`、`RestaurantStore`、`DiningTable` 三个实体的图片字段
  // 都解析到同一个 7 张的池，于是每个的上限是 floor(7/3)=2，菜单只种出 4 条（被状态覆盖
  // 托到 4）、桌位 5 条。把另外两个实体的 `image` 字段拿掉之后，同一份 payload 一个字没改，
  // 菜单变成 7 条、桌位变成 20 条。那次运行看见的是「菜单只有 4 道菜」，看不见原因，于是
  // 去读 `recordCountFor`、`photoShare`、`photoCeilingFor` 和 `photosFor` 的源码——十几分钟，
  // 而这个数字是这里算的，算完就扔了。
  //
  // 只在真的分池时说话（`contenders > 1`）：独占一个池的实体没有上限，也就没有可解释的东西。
  const photoContention = [...poolOf]
    .filter(([, key]) => (contenders.get(key) ?? 1) > 1)
    .map(([entity, key]) => ({
      entity,
      photographs: key.split('|').length,
      sharedWith: [...poolOf].filter(([other, otherKey]) => otherKey === key && other !== entity).map(([other]) => other),
      cap: photoShare(key.split('|').length, entity, contenders.get(key) ?? 1),
    }));

  for (const pending of seedOrder(request.entities, fieldsByEntity)) {
    const mode = pending.modeRequired ?? 'initial-data';
    if (mode === 'empty-state') {
      entities.push(emptyStateEntity(pending));
      continue;
    }
    const fields = fieldsByEntity.get(pending.entity) ?? [];
    const states = pending.expectedStates?.length
      ? activeFirstStates(pending.expectedStates, pending.entity, definition)
      : null;
    const stateDeclaration = fields.find(field => field.name === pending.stateField) ?? null;
    const pastStart = statesPastStart(stateDeclaration);
    const terminal = terminalStates(stateDeclaration);
    // 读**定义**里的那份声明,不读 contract.ts 投影出来的那份:`projectContract` 是白名单,
    // `transitions[].sideEffects` 没进它,于是上一版从投影读到的永远是空表,实测一份彩票产品
    // 的「处理时间」照旧落在每一行未处理的记录上,而测试只钉了纯函数,没钉这一处取数。
    const declaredState = ((definition?.app ?? definition)?.entities ?? [])
      .find(entity => entity?.name === pending.entity)?.fields
      ?.find(field => field?.name === pending.stateField) ?? null;
    const stampedBy = stampedFieldStates(declaredState ?? stateDeclaration);
    const count = recordCountFor(
      pending, fields, predicateFields.get(pending.entity),
      { language, productText, rowScoped },
    );
    const identityField = fields.find(field => field.name === pending.identityField) ?? null;
    // 主字段与状态列从不摘：种子加载器丢掉没有主字段的整行（`demo-fixtures.ts`），而一行在
    // 生命周期上的位置是种子自己的事实。
    const skipHere = new Set([...(seedSkipped.get(pending.entity) ?? [])]
      .filter(name => name !== pending.identityField && name !== pending.stateField));
    for (const name of skipHere) derivedSkipped.push(`${pending.entity}.${name}`);
    const ceilings = conservationCeilings(fields, validationRules, pending.entity);
    const slots = varianceSlots(fields);
    const discountSlots = discountedMoneySlots(fields, slots);
    const countSlots = derivedCountSlots(fields, slots);
    const readable = readableNames(fields);
    // Dealt for the whole entity at once, in field-declaration order, because a start has
    // to clear the runs its *sibling* image fields already hold as well as read on from
    // the pool cursor. The haystack has to be the one `valueForField` rebuilds, or the
    // start would be dealt against one pool and read against another.
    const imageFields = fields.filter(
      field => IMAGE_FIELD_TYPES.has(String(field.type ?? 'text').toLowerCase()),
    );
    // Topped up to the record count from `NEUTRAL_PHOTOS` — **except** when the resolver
    // deliberately answered with nothing. `photoPoolForCount` cannot tell "the tag is
    // short" from "this entity should have no photograph", and the top-up is what put a
    // rainbow gradient on 「企业微信通道」 while its sibling 「微信支付通道」 took a salad
    // bowl off the product tier. Both are the same wrong answer at different strengths, so
    // the empty pool has to survive the padding as well as the ladder.
    const photoPools = imageFields.map(field => photoPoolForCount(photosFor(
        `${pending.label ?? ''} ${pending.entity ?? ''} ${field.label ?? ''} ${field.name ?? ''}`,
        productText,
        pending.label ?? '',
      ).photos, count));
    const photoStarts = dealPhotoStarts(
      photoPools,
      count,
      photoCursor,
    );
    const startByField = new Map(imageFields.map((field, at) => [field.name, photoStarts[at]]));
    const poolByField = new Map(imageFields.map((field, at) => [field.name, photoPools[at]]));
    const rangeStarts = dateRangePairs(fields, slots);
    const vocabSlots = vocabularySlots(fields, language);
    const vocabSpans = vocabularySpans(fields, language);
    const enriched = fields.map(field => {
      const vocabularyPool = vocabularyPattern(field, language);
      const base = {
        ...field,
        // 这一批种子的两个事实,不是字段自己的声明:名次要知道名单有多长,闭集列(声明的
        // options、小词表池、小关系池)与布尔列要知道状态轮转有多长才躲得开它(见
        // `decorrelatedRow`)。挂在 `enriched` 而不是只挂在装配用的那一份上 —— 快照列会拿
        // `siblingFields` 里的声明把邻居那一列**重算**一遍,两份声明不一样就会算出两个值。
        recordCount: count,
        stateCycle: states?.length ?? 0,
        ...(rangeStarts.has(field.name) ? { rangeStart: rangeStarts.get(field.name) } : {}),
        ...(vocabSlots.has(field.name) ? { vocabularySlot: vocabSlots.get(field.name) } : {}),
        ...(vocabSpans.has(field.name) ? { vocabularySpan: vocabSpans.get(field.name) } : {}),
        // 池子有多大。每行重算一次要跑一遍词表的正则,所以和 `vocabularySlot` 一样按字段算一次。
        ...(vocabularyPool?.size > 0 ? { vocabularyPoolSize: vocabularyPool.size } : {}),
        // 关系列自己取值时用的槽位。快照列要复制的是**这一行**的关系列读到的那条记录，
        // 而不是同一个池里的另一条 —— 见 `snapshotValue`。
        ...(field.relationEntity ? { relationSlot: slots.get(field.name) ?? 0 } : {}),
        readableName: readable.get(field.name),
        ownerEntity: pending.entity,
        ownerLabel: pending.label,
        productText,
        language,
        ...(discountSlots.has(field.name) ? { baseMoneySlot: discountSlots.get(field.name) } : {}),
        ...(countSlots.has(field.name)
          ? {
            baseCountSlot: countSlots.get(field.name).slot,
            baseCountField: countSlots.get(field.name).base,
            ...(countSlots.get(field.name).complementOf
              ? { countComplementOf: countSlots.get(field.name).complementOf }
              : { countRatio: countSlots.get(field.name).ratio }),
          }
          : {}),
      };
      if (!startByField.has(field.name)) return base;
      return {
        ...base,
        photoPool: poolByField.get(field.name),
        photoStart: startByField.get(field.name),
      };
    });
    // 第二遍才挂上限：上限列要的是**它自己装配好的那份声明**（含 baseMoneySlot / 量程），
    // 而不是裸字段 —— 否则算出来的上限是页面上不存在的数。见 `conservationBounded`。
    const enrichedByName = new Map(enriched.map(field => [field.name, field]));
    const withLabel = enriched.map(field => {
      const ceiling = ceilings.get(field.name);
      if (!ceiling || !enrichedByName.has(ceiling)) return field;
      return {
        ...field,
        conservationCeiling: ceiling,
        conservationCeilingField: enrichedByName.get(ceiling),
        conservationCeilingSlot: slots.get(ceiling) ?? 0,
      };
    });
    // 快照列要看得见同实体的关系列。挂的是 `enriched`（还没有这个键的那一份），所以字段
    // 对象不自指，`JSON.stringify` 照旧走得通。
    const withSiblings = withLabel.map(field => ({ ...field, siblingFields: enriched }));
    // Built once per entity from the *other* entities' declarations, so row N's answer is
    // the answer to row N's question — the two sides are written in one place instead of by
    // `identityFor` and the longtext fallback independently. See `faqRows`.
    const faq = faqEntity(pending.label, pending.entity)
      ? faqRows(request.entities, fieldsByEntity, pending.entity, zh)
      : [];
    const records = [];
    for (let i = 0; i < count; i += 1) {
      const faqRow = faq[i];
      const identity = faqRow && faqFieldSide(identityField) === 'question'
        ? faqRow[0]
        : identityFor(pending.label, i, zh, language, identityField, pending.entity);
      // The identity *string* is what anchors every other free-text value on this
      // record, but it is only a legal *value* when the identity field is text-shaped.
      // forge picks the identity field itself, and on an entity whose first non-relation
      // field is a timestamp it picks that one: `CustomerFollowUp.followUpAt`,
      // `CustomerAssignment.assignedAt`, `MarketingDelivery.sentAt` were all seeded with
      // "客户回访1号" and `--apply` failed with `invalid date or time values` on all three.
      // So the identity field gets a value generated for its own declared type, and the
      // readable identity is kept for anchoring regardless of whether it was written.
      // 主字段自己声明了格式时,身份串也得长那个样子:「Resultado No. 1」进不了
      // `^(?:\d{2})(?:\s+\d{2})*$` 的列。采样按行号走,所以每行不同;采不出再落回身份串。
      const identityPattern = typeof identityField?.validation?.pattern === 'string'
        ? sampleFromPattern(identityField.validation.pattern, i)
        : undefined;
      const identityValue = identityPattern !== undefined
        ? identityPattern
        : identityField && (identityField.sourceType === 'autonumber'
          || !TEXTUAL_IDENTITY_TYPES.has(String(identityField.type ?? 'text').toLowerCase()))
          ? valueForField(
            {
              ...identityField,
              ownerEntity: pending.entity,
              ownerLabel: pending.label,
              productText,
              language,
              recordCount: count,
              stateCycle: states?.length ?? 0,
            },
            i, zh, relationPool, identity, slots.get(identityField.name) ?? 0,
          )
          : identity;
      const record = identityValue === undefined ? {} : { [pending.identityField]: identityValue };
      if (pending.stateField && states) record[pending.stateField] = states[i % states.length];
      for (const field of withSiblings) {
        if (field.name === pending.identityField || field.name === pending.stateField) continue;
        // 读时计算的列：不生成，也不报 unresolved —— 缺席就是正确答案。
        if (skipHere.has(field.name)) continue;
        if (faqRow && faqFieldSide(field) === 'answer') {
          record[field.name] = faqRow[1];
          continue;
        }
        // See `owesFilledBy`: a row whose state says the staff step already ran owes the
        // result of that step, and owes it on the same terms a `required` field does.
        // See `stampedFieldStates`: a column a transition stamps belongs to the rows that
        // took that transition, and to no other row.
        const stampStates = stampedBy.get(field.name);
        if (stampStates && !stampStates.has(String(record[pending.stateField] ?? ''))) continue;
        const owed = owesFilledBy(field, record[pending.stateField], pastStart) || Boolean(stampStates);
        // See `withheldUntilTerminal`: a record that has not reached the end of its
        // lifecycle has nothing true to say about when it ended.
        if (!stampStates && withheldUntilTerminal(field, record[pending.stateField], terminal)) continue;
        // 见 `settledMoneyOverride`：已缴/实收这一列的真值是同一行状态的函数，而状态在上面
        // 几行就已经写进 `record` 了。折扣和押金不走这条——它们跟行走到哪一步无关。
        const settled = settledMoneyOverride(field, record[pending.stateField]);
        const value = valueForField(
          { ...field, ...(owed ? { required: true } : {}), ...(settled ?? {}) },
          i, zh, relationPool, identity, slots.get(field.name) ?? 0,
        );
        if (value === undefined) {
          if (field.required || (pending.mediaRequired ?? []).includes(field.name)) {
            // 说清楚是哪一种「答不上」:一个必填的 `url` / `file` / `video` 列没有种子来源,和一个
            // 指向还没播种实体的关系,是两件事,而这行文案曾把前者印成后者 —— 实测一份短信面板
            // 的 `ApiProvider.apiUrl`(必填 url)报的是「relation to an entity with no seeded
            // records yet」,读的人去查关系,关系根本不存在。
            unresolved.push(`${pending.entity}.${field.name} needs a value this generator could not `
              + (field.relationEntity || field.type === 'relation'
                ? `resolve (relation to ${field.relationEntity ?? 'an entity with no seeded records yet'})`
                : `invent (a required \`${field.type}\` column has no seed source — drop \`required\`, or answer it in \`fixtures --review\`)`));
          }
          continue;
        }
        record[field.name] = value;
      }
      const carriedRecord = carriedRecords.get(pending.entity)?.[i];
      if (carriedRecord) {
        const kept = overlayCarriedValues(record, carriedRecord, fields, pending);
        if (kept > 0) carriedOver.push({ entity: pending.entity, record: i, fields: kept });
      }
      records.push(reconcilePlannedActual(record, fields));
    }
    relationPool.set(
      pending.entity,
      records.map(record => record[pending.identityField]).filter(value => value !== undefined),
    );
    entities.push({
      entity: pending.entity,
      identityField: pending.identityField,
      stateField: pending.stateField ?? null,
      expectedStates: pending.expectedStates ?? [],
      mode: 'initial-data',
      records,
    });
  }

  const coherence = reconcileFixtureRelations(entities, fieldsByEntity, validationRules);
  unresolved.push(...coherence.unresolved);
  // 两支都在关系求解**之后**：`noOverlap.subject` 与 `requireParentState.via` 常常就是关系列，
  // 而那一列的最终取值是上面那支给的。父状态先满足、再排时间段：重指父记录不会动到时间列，
  // 反过来则会 —— 重指之后主体分组变了，刚排好的时间段就要重排。
  const parentStates = satisfyDeclaredParentStates(entities, fieldsByEntity, validationRules);
  unresolved.push(...parentStates.unresolved);
  const overlaps = avoidDeclaredOverlaps(entities, fieldsByEntity, validationRules);
  unresolved.push(...overlaps.unresolved);
  const relationships = (request.relationships ?? []).map(relation => {
    const sources = relationPool.get(relation.sourceEntity) ?? [];
    const targets = relationPool.get(relation.targetEntity) ?? [];
    const coverage = sources.length && targets.length
      ? [{ sourceRecordId: sources[0], targetRecordId: targets[0] }]
      : [];
    if (coverage.length === 0) {
      unresolved.push(`relationship ${relation.sourceEntity} -> ${relation.targetEntity} has no coverage `
        + '(one side generated no records)');
    }
    return { ...relation, coverage };
  });

  // The entities forge already seeded, whose photographs it deliberately left out.
  //
  // `generation-governance.mjs` returns `null` for an `image` field that no View makes
  // mandatory, and it is right to: the value it would otherwise write is
  // `${entityLabel} ${n} · ${readable}`, and that in an `image` column is
  // `<img src="寄养房型 1 · 房间照片">` — distinct per record, so the "distinct media" rule
  // passes it, and broken on every row. forge has no photo library to answer with.
  //
  // This one does. And the two never met, because forge marks such an entity
  // `initial-data` with its records already written, so `forge fixtures <root>` does not
  // list it in the request and the loop above never sees it. Measured on a derived
  // pet-boarding product: `RoomType` and `CareService` both declare one `image` field,
  // `CareService` was in the request and got three real photographs, `RoomType` was
  // pre-seeded and shipped `photo: 2 of 2 records are blank` — the verify gate caught it,
  // and nothing upstream could act on what it said. On the page that was a catalogue of
  // grey placeholder boxes beside a catalogue of photographs, in one product.
  //
  // Scoped to exactly that gap: only entities the request did not carry, only fields the
  // contract types as an image, only records where the value is missing or empty. Every
  // other value forge wrote is left alone — this is not a second opinion about its seed
  // data (its identities and numbers have their own problems), it is the one field it
  // declined to answer being answered by the part of the pipeline that can.
  const requested = new Set((request.entities ?? []).map(entry => entry.entity));
  for (const entry of settledPlan?.entities ?? []) {
    if (!entry?.entity || requested.has(entry.entity)) continue;
    if (!entry.mode || entry.mode === 'pending' || entry.mode === 'empty-state') continue;
    const records = Array.isArray(entry.records) ? entry.records : [];
    if (records.length === 0) continue;
    const imageFields = (fieldsByEntity.get(entry.entity) ?? []).filter(
      field => IMAGE_FIELD_TYPES.has(String(field?.type ?? 'text').toLowerCase()),
    );
    if (imageFields.length === 0) continue;
    // A field the attachment has no column for is not a field this loop may answer.
    //
    // Everything below deals photographs into image slots forge left empty, and that is
    // right for a pre-seeded *resource* — `RoomType` has rooms and the pictures exist to be
    // dealt. It is wrong for an entity whose rows came off an attachment and whose image
    // column fills none of them: there is no column, so the field was written into the
    // payload rather than read out of the data. Measured on a 办公费用 console, where
    // `ExpenseRecord` held 2194 imported expense lines and an `imageImport` field — the
    // request's 「图片上传…批量信息录入」, a way of entering records, arrived as a photograph
    // on every record entered. This loop dealt it seven stock photographs 2194 times.
    //
    // Dealing them is worse than leaving the slot empty, because it *hides* the defect:
    // every gate downstream then reads a filled column and the only thing wrong is that
    // every row of a ledger carries a picture of somebody's office. Left empty, forge's
    // `fixtures` gate names it as a field with no column and says to drop it, which is the
    // repair. Scoped to `source: 'imported'` — the marker `ingest.mjs` writes — so no
    // pre-seeded resource is touched.
    const sourceless = imageFieldsWithoutSource(entry, imageFields);
    for (const field of sourceless) {
      unresolved.push(
        `${entry.entity}.${field.name} is typed as an image and no imported row fills it, so the `
        + 'attachment has no column for it. Photographs were **not** dealt into it: a ledger row '
        + 'with a stock photograph on it is a hidden defect, and an empty slot is one forge names. '
        + 'Drop the field from the payload (`nocode redomain <root> --stdin`), or map the '
        + 'attachment column that holds the picture in `industry/data-mapping.json`.',
      );
    }
    const dealable = imageFields.filter(field => !sourceless.includes(field));
    if (dealable.length === 0) continue;
    // Blank, or holding the unresolved marker. `generation-governance.mjs` writes that
    // marker into a media slot a View makes mandatory: it cannot leave the slot absent
    // (the plan validator refuses that) and it has no photo library to answer with, so it
    // states the absence instead and leaves the slot for whoever does. Reading only for
    // `''` here would take the marker as an answer and ship `<img src="待补充">`.
    const blank = record => dealable.some(field => !answeredMediaValue(record?.[field.name]));
    if (!records.some(blank)) continue;
    const entityLabel = (contract.entities ?? [])
      .find(candidate => candidate.name === entry.entity)?.label ?? entry.entity;
    const patched = records.map((record, index) => {
      const filled = { ...record };
      for (const field of dealable) {
        if (answeredMediaValue(record?.[field.name])) continue;
        const { photos } = photosFor(
          `${entityLabel} ${entry.entity} ${field.label ?? ''} ${field.name ?? ''}`,
          productText,
          entityLabel,
        );
        if (photos.length === 0) continue;
        // Same dealing rule the generated path uses, so an entity patched here and one
        // generated above do not both start at offset 0 and show the same first picture.
        filled[field.name] = `https://images.unsplash.com/`
          + `${photos[(photoOffset(entry.entity) + index) % photos.length]}`
          + '?auto=format&fit=crop&w=800&q=60';
      }
      return filled;
    });
    entities.push({ ...entry, records: patched });
    onProgress?.(`${entry.entity}: filled ${dealable.length} image field(s) forge left blank`);
  }

  // The same gap, for the field that decides who may read the row.
  //
  // A pre-seeded entity is not in the request, so the loop above never fills its `tenant`,
  // and a tenant-scoped grant over rows with no tenant admits **nothing**: every page of
  // that entity opens empty for that role while every other gate stays green. Measured on
  // the 38-entity hotel console, where 37 entities were seeded here and 营销知识资产 was
  // carried from forge: `row-visibility` reported 「hotel-admin 读 KnowledgeAsset：开局 4 行
  // 里这个角色一行都读不到」 — the one entity out of 38 whose records had no tenant.
  //
  // Two values, dealt by record index, which is what the vocabulary would have written: the
  // isolation stays visible (about half the rows belong to somebody else) and the persona
  // binding in `personaTenantPlan` has a majority to stand in.
  //
  // …and for the entity this loop *generated*, which is the case that shipped.
  //
  // The gate here used to be `requested.has(entry.entity)` — skip anything this run seeded,
  // on the grounds that the loop above already filled its `tenant`. That holds only while
  // the column is the seeder's to write. A tenant column is normally declared
  // `derived: true`(产品在 create 时自己盖章,表单不问它),and a derived column is left
  // blank here deliberately — correctly, and with the consequence that its rows reach
  // `initialDataAuthority` with no tenant to stamp.
  //
  // Measured on the 38-entity hotel console, one command after the `KnowledgeAsset` case
  // this loop was written for: 37 of its 38 entities declared `tenant` derived, so **no**
  // generated row carried one, `personaTenantPlan` had a single entity to stand in, and
  // `row-visibility` reported 117 of 119 row-scoped read grants reading nothing at all —
  // eight roles whose every page opens empty, every other gate green. The stamp is about
  // authority rather than content: whether the *product* writes this column at create time
  // says nothing about whether a *seeded* row may be read.
  // 没有任何角色按租户读时,两段盖章都不跑:那一列只是个普通文本列,盖上去的是租户码不是值。
  // 判据在 `row-visibility.mjs` 的 `tenantScopedGrantsDeclared`,和读它的那道门共用一份。
  // …而喂给它的文档得是**还带着 `scope` 的**那一份。`client/src/contract.ts` 的
  // `RoleContract` 是个四布尔白名单(`read`/`create`/`update`/`delete`,见
  // business/types.ts),`scope` 不在名单上 —— 拿投影后的契约去问「有没有按租户读的授权」,
  // 对每一份产品答案都是「没有」。实测于 38 实体的酒店台:8 个角色、119 条授权条条
  // `scope: "tenant"`,这里却打印「no role in this contract reads by tenant」并整段跳过,
  // 441 行种子无一带租户码,八个角色每一页全空;而 `row-visibility` 同时正确报出 105/119
  // 条读不到行 —— 同一个函数,两端喂了两份文档,给出相反的答案,静态门全绿。
  //
  // 取并集而不是挑一份:`scope` 在编译链上的落点随版本移动过(`scopeOf` 今天从角色定义上
  // 直读它,而一份 08-29 的同产品产物里 final-app-definition 已经不带了),所以这里问遍每一份
  // 手上有的文档,任意一份说「有」就算有。少答一次的代价是整台产品空掉,多问一份的代价是
  // 两次内存里的键遍历。
  const tenantScoped = [definition?.app, definition, contract]
    .some(document => document && tenantScopedGrantsDeclared(document));
  if (!tenantScoped && [...(settledPlan?.entities ?? []), ...entities].some(entry => tenantStampFor(entry, fieldsByEntity))) {
    onProgress?.('tenant stamp skipped: no role in this contract reads by tenant, so the scope-dimension column stays a plain value');
  }
  for (const entry of tenantScoped ? [...(settledPlan?.entities ?? []), ...entities] : []) {
    const stamp = tenantStampFor(entry, fieldsByEntity);
    if (!stamp) continue;
    // Already patched above for its pictures, in which case that entry is the one to keep.
    const at = entities.findIndex(item => item.entity === entry.entity);
    if (at >= 0) {
      entities[at] = {
        ...entities[at],
        records: stamp.records.map((record, index) => ({ ...entities[at].records[index], ...record })),
      };
    } else entities.push({ ...entry, records: stamp.records });
    onProgress?.(`${entry.entity}: stamped the tenant forge left blank on ${stamp.blanks} record(s)`);
  }

  // …and the entities the loop above cannot reach at all, because they carry no scope column
  // of their own.
  //
  // The stamp above is gated on `scopeDimensionField`, which answers about the entity's *own*
  // declared fields. A child that hangs off a host record by a required reference declares no
  // such column — there is nothing on it to narrow — so the loop skips it and every one of its
  // rows reaches `initialDataAuthority` with no scope. The grant then falls back to no row
  // limit at all, because `scopedGrantAllows` compares `record._tenantId === actor.tenantId`
  // and null equals nobody.
  //
  // Measured on a dealer sales console: 71/107 rows stamped, six entities at 100%, and
  // `Payment` 0/12, `SaleItem` 0/6, `QuoteArchive` 0/12 — the three with no scope column of
  // their own. A role legitimately holding 23,230 read 104,390, over-reading 81,160 (77.7%).
  // The host rows themselves *were* refused (cross-scope read of a host row 403s); its payment
  // amounts and line unit prices stayed readable. `judge --business` reported the same thing
  // independently as major `rowScopeUnproven`, 「3/9 row-scoped read grants return rows the
  // record attributes to another owner」 — 3 matching the three unstamped entities exactly.
  //
  // Run *after* the stamp loop, deliberately: the value a child inherits is the host row's own
  // scope value, and for a derived scope column that value only exists once the loop above
  // wrote it. See `planScopeInheritance` for the four boundaries (required references only,
  // multi-hop with a termination guarantee, no guessing when required references disagree,
  // and no field or entity name written down anywhere).
  const settledByEntity = new Map((settledPlan?.entities ?? []).map(entry => [entry.entity, entry]));
  const scopeSources = [...settledByEntity.keys(), ...entities.map(entry => entry.entity)]
    .filter((name, index, all) => all.indexOf(name) === index)
    .map(name => entities.find(entry => entry.entity === name) ?? settledByEntity.get(name))
    .filter(Boolean);
  for (const held of tenantScoped ? planScopeInheritance(scopeSources, fieldsByEntity) : []) {
    const at = entities.findIndex(item => item.entity === held.entity);
    if (at >= 0) {
      entities[at] = {
        ...entities[at],
        records: held.records.map((record, index) => ({ ...entities[at].records[index], ...record })),
      };
    } else {
      const source = settledByEntity.get(held.entity);
      if (!source) continue;
      entities.push({ ...source, records: held.records });
    }
    onProgress?.(`${held.entity}: inherited ${held.field} from its host record on `
      + `${held.inherited} record(s) — it declares no scope column of its own`);
  }

  // …and the columns that are neither a picture nor a tenant.
  //
  // The two loops above each answer one *family* forge's bootstrap declines. The gap is not
  // the family, it is the entity: a pre-seeded entity is missing from the request, so this
  // file's value loop never runs over it and **every** field the contract declares beyond
  // the handful the bootstrap knew is absent on every one of its records. Measured on the
  // 38-entity hotel console: `KnowledgeAsset` declares 18 fields, its 4 bootstrap records
  // carry 7, and two of the missing eleven — 活动主题, 办公文档名称 — are declared list
  // columns on `knowledge-marketing` and `knowledge-document`, so both pages render a
  // heading over an empty cell on every row.
  //
  // Blank on **every** record, never on some: a value forge wrote is forge's answer and
  // this is not a second opinion about it (the comment above `requested` says so). A column
  // nobody answered at all is a different thing, and it is the one this fills — with the
  // same `valueForField` the generated path uses, anchored on the record's own identity so
  // a pre-seeded row reads like a generated one rather than like two products spliced.
  for (const entry of settledPlan?.entities ?? []) {
    if (!entry?.entity || requested.has(entry.entity)) continue;
    if (entry.mode === 'pending' || entry.mode === 'empty-state') continue;
    const at = entities.findIndex(item => item.entity === entry.entity);
    const records = at >= 0
      ? entities[at].records
      : (Array.isArray(entry.records) ? entry.records : []);
    const patch = fillColumnsForgeLeftBlank(entry, records, fieldsByEntity.get(entry.entity) ?? [], {
      entityLabel: (contract.entities ?? [])
        .find(candidate => candidate.name === entry.entity)?.label ?? entry.entity,
      language, zh, productText, relationPool,
    });
    if (!patch) continue;
    if (at >= 0) entities[at] = { ...entities[at], records: patch.records };
    else entities.push({ ...entry, records: patch.records });
    onProgress?.(`${entry.entity}: filled ${patch.columns} column(s) forge left blank on every record`);
  }

  // Why an image column is about to fail, said where the cause is still visible.
  //
  // The gate downstream reports the symptom — `` `preview`: 5 records share 4 image(s) `` —
  // and a reader has no way from there to the cause, which is that this entity's subject
  // matched no tag in `photo-library.mjs` and the neutral pool is smaller than its
  // lifecycle. A measured run met exactly that message, could not act on it, and
  // hand-edited `industry/fixture-plan.json`. Neither of the two obvious repairs works
  // (blank and short-count are both refused; see `valueForField`), so the only answers are
  // supply-side and they are named here — including the one that is not about supply at all
  // but about whether the entity wanted a picture, which is the only answer left once the
  // record count comes off an attachment instead of off a lifecycle.
  const photoShortfall = [];
  for (const entry of entities) {
    const records = Array.isArray(entry.records) ? entry.records : [];
    if (records.length === 0) continue;
    const imageFields = (fieldsByEntity.get(entry.entity) ?? []).filter(
      field => IMAGE_FIELD_TYPES.has(String(field?.type ?? 'text').toLowerCase()),
    );
    for (const field of imageFields) {
      const distinct = new Set(
        records.map(record => record?.[field.name]).filter(value => typeof value === 'string' && value.trim() !== ''),
      );
      if (distinct.size >= records.length) continue;
      // Two different sentences, because the gate downstream now says two different things
      // and a pre-flight that predicts the wrong one is worse than none. Forge fails a
      // repeat only below the smallest pool its generator can answer with (`NEUTRAL_PHOTOS`,
      // the same seven) and reports it above — so an entity whose record count came off an
      // attachment rather than off a lifecycle is not something `--review` can fix. Advising
      // a reviewer to hand-write 2194 photograph URLs is advice nobody can take, and the run
      // that met it spent its rounds looking for a way around the gate instead.
      if (distinct.size < Math.min(records.length, NEUTRAL_PHOTOS.length)) {
        unresolved.push(
          `${entry.entity}.${field.name} has ${distinct.size} distinct photograph(s) for `
          + `${records.length} record(s): the subject matched no tag in photo-library.mjs, so the `
          + 'pool is the neutral one. Forge\'s fixtures gate fails a repeated image and fails a '
          + 'blank one, and the record count is fixed by the declared lifecycle — so this is a '
          + 'supply problem with two fixes: add a tag whose keys reach this subject, or run '
          + '`nocode fixtures <root> --review` and write real photograph URLs for these records.',
        );
        continue;
      }
      photoShortfall.push(
        `${entry.entity}.${field.name}: ${records.length} record(s) over a ${distinct.size}-photograph `
        + 'pool, which is the whole of it. Forge reports this rather than failing it — one picture '
        + 'per record does not exist to be dealt. Worth deciding rather than absorbing: if the '
        + 'request never asked for pictures of this entity, dropping its image field is the repair '
        + 'and it hands the pool to the entity the request did ask about.',
      );
    }
  }

  // 见 `reconcileOccupancy`：两批记录各自都对，放在一起互相打脸的那一类。跑在写盘之前，
  // 所以计划、评审基线和数据库看到的是同一份对上账的数据。
  const occupancy = reconcileOccupancy(entities, fieldsByEntity);
  for (const line of occupancy) {
    if (line.skipped) continue;
    onProgress?.(`${line.resource}: ${line.restated} row(s) restated, ${line.reassigned} `
      + `reassigned so ${line.stateField} agrees with ${line.occupants.join('/')}`
      + (line.shortage
        ? ` — no row left in ${line.shortage.free}: ${line.shortage.liveOccupants} live occupant(s) `
          + `over ${line.shortage.holdable} holdable row(s), so \`--apply\` will refuse this plan `
          + `(\`${line.resource} missing states ${line.shortage.free}\`). Give ${line.resource} more rows `
          + `than live ${line.occupants.join('/')} rows, or move some occupants to a released or `
          + 'not-yet state, before applying'
        : ''));
  }
  // 见 `reconcileFilteredRollups`：带 `where` 的合计两边都要有行，否则半张科目表是 0.00。
  for (const line of reconcileFilteredRollups(entities, await rollupFieldsFor(appRoot) ?? fieldsByEntity)) {
    onProgress?.(`${line.parent}.${line.column}: ${line.restated} row(s) of ${line.child}.`
      + `${line.field} restated so every parent has both a counted (${line.passing}) and an `
      + `excluded (${line.failing}) line — a filtered total that never excludes anything `
      + 'cannot be told from an unfiltered one');
  }
  // 见 `stampTransitionTimestamps`：改写过状态的行，把那个状态的时间戳一起补上。
  for (const line of stampTransitionTimestamps(entities, await stateMachinesFor(appRoot))) {
    onProgress?.(`${line.entity}.${line.stateField}: ${line.stamped} transition timestamp(s) stamped on `
      + 'rows whose state was restated — the runtime stamps them on every real move, and a report '
      + 'keyed on that date fails a row that lacks it');
  }
  // 见 `reconcileStock`：同一类缺陷的另一半，只按无歧义的进出词结账。
  const stock = reconcileStock(entities, fieldsByEntity);
  for (const line of stock) {
    onProgress?.(`${line.resource}: ${line.restated} row(s) of ${line.field} recomputed from `
      + `${line.ledgers.join('/')}`
      + (line.neutral ? `; ${line.neutral.join('/')} do not change on-hand` : '')
      + (line.unsigned ? `; ${line.unsigned.join('/')} carry no sign this vocabulary knows` : ''));
  }

  // 主循环之外还有四个写入口 —— faq 的答案列、`fillColumnsForgeLeftBlank`、`overlayCarriedValues`
  // 与上面那串对账器 —— 所以在写盘之前对整份计划再扫一遍，而不是逐个口子各接一道。
  for (const line of stripSeedDerivedValues(entities, seedSkipped,
    entry => [entry.identityField, entry.stateField,
      scopeDimensionField(fieldsByEntity.get(entry.entity) ?? [])?.name])) {
    if (!derivedSkipped.includes(line)) derivedSkipped.push(line);
  }
  if (derivedSkipped.length > 0) {
    onProgress?.(`${derivedSkipped.length} read-time column(s) left to the runtime — `
      + `${derivedSkipped.join(', ')}`);
  }
  const response = {
    schemaVersion: 1,
    mode: 'ai-authored-data',
    fixtures: { entities, relationships },
  };
  await writeFile(path.join(appRoot, 'industry/planning-response.json'), JSON.stringify(response, null, 2));
  // 这份就是评审的基线：`--apply --reviewed` 拿它判断这一轮到底有没有人动过。
  await writeReviewBaseline(appRoot, response);

  // Forge's own fixture rules, run here on what was just generated rather than at
  // `verify` on what was already applied. Same predicates, imported from forge so the
  // two cannot drift; the only difference is that a defect is now named before the
  // records land instead of several minutes after. Reported, never thrown — the gate
  // remains the authority, and a run that wants to apply anyway still can.
  const { fixtureQualityProblems } = await import('./fixture-quality.mjs');
  const quality = await fixtureQualityProblems(entities, fieldsByEntity,
    { locale: contract?.locale ?? null });
  if (quality.problems.length > 0) {
    onProgress?.(`${quality.problems.length} fixture-quality defect(s) the verify gate would `
      + 'report — see result.qualityProblems');
  }

  const carriedSummary = carriedOver.length > 0
    ? Object.values(carriedOver.reduce((acc, item) => {
      const slot = acc[item.entity] ?? (acc[item.entity] = { entity: item.entity, records: 0, fields: 0 });
      slot.records += 1;
      slot.fields += item.fields;
      return acc;
    }, {}))
    : [];
  return {
    status: 'planned',
    unresolved,
    appRoot,
    ...(carriedSummary.length > 0 ? { carriedOver: carriedSummary } : {}),
    ...(derivedSkipped.length > 0 ? { derivedSkipped } : {}),
    ...(quality.problems.length > 0 ? { qualityProblems: quality.problems } : {}),
    ...(quality.ran ? {} : { qualityCheck: quality.why }),
    ...(occupancy.length > 0 ? { occupancy } : {}),
    ...(stock.length > 0 ? { stock } : {}),
    ...(photoShortfall.length > 0 ? { photoShortfall } : {}),
    ...(photoContention.length > 0
      ? {
        photoContention: {
          entities: photoContention,
          detail: 'These entities resolve to the same photo pool, so each is capped at its share '
            + 'of it — a catalogue with two rows nobody notices beats one with three rows two of '
            + 'which are on the page twice. `cap` is the ceiling; a lifecycle still gets one '
            + 'record per state above it.',
          decide: 'A count that reads thin is this, not the payload. Dropping the `image` field '
            + 'from the entities whose pictures the request never asked for hands the whole pool '
            + 'to the one it did — measured on a restaurant domain: 4 dishes to 7, 5 tables to 20, '
            + 'with nothing else in the payload changed.',
        },
      }
      : {}),
  };
}

// What a deterministic generator cannot decide, handed to the one reader that can.
//
// Everything this file produces is *structurally* right by construction and only
// accidentally right about the business: the values are chosen by type and by label
// substring, so `Patient.birthDate` was yesterday, `rating` was 30, and a vocabulary
// written from a 餐饮 console answered a hospital's `Mother name` with 亲子欢聚宴. Each of
// those was fixed where it could be fixed mechanically; what is left is judgment — is
// this value a plausible thing for *this* business to hold — and no table decides that.
//
// So the plan is offered for review before it is applied. The reviewer is the agent
// running this flow, editing `industry/planning-response.json` in place; the cost is one
// model pass over one JSON file, paid once per product, against a defect class that
// otherwise ships into the database and is read as real data by everyone who opens the
// product.
//
// The checklist is written from defects this generator has actually shipped, not from
// what could go wrong in principle.
// 每个评测账号一个自己的 PIN(U31)。搬去了 `lib/eval-access-pins.mjs`:judge、smoke、收据探针
// 和交付说明都要按 identifier 重算它,而它们不该为此导入整个播种器。这里保留出口,调用点不变。
export { evalAccessPins } from './lib/eval-access-pins.mjs';

export const REVIEW_CHECKLIST = [
  'format stated in the request, not in the contract: an id, a code or a reference whose '
  + 'shape the product\'s own request specifies (`PMP` + date + serial) — the contract '
  + 'carries the field, never the format, so nothing before this point could produce it.',
  'industry nouns: values for a domain whose words this generator has no key for. What it '
  + 'answers a generic label with is true in any industry and specific to none, which is '
  + 'correct and flat.',
  'photographs: an `image` value is a stock photograph picked by keyword, so it is of the '
  + 'right *category* at best and never of the record. Replace one that depicts the wrong '
  + 'subject; keep the https URL form (images.unsplash.com / images.pexels.com).',
  'a language with no table: values fall through to `<identity> <label>` outside `zh` and '
  + '`en`, and a field whose label names a language of its own (`Arabic name`) is left '
  + 'alone in every product. Those placeholders are the ones to write.',
  'variety and coherence across a record: the fields are chosen one at a time, so a record '
  + 'is internally consistent only by luck — a delivered result with an approval date, a '
  + 'note that fits the state.',
  'a movement word no vocabulary knows: `reconcileStock` recomputes a stock level from the '
  + '入库/出库 rows pointing at it, and 退货/调拨 are decided — they do not change on-hand, '
  + 'and are reported in `stock[].neutral` so the arithmetic stays readable. Anything in '
  + '`stock[].unsigned` is a word nobody has ruled on: read those rows and say which '
  + 'direction they move, because the balance on screen is computed without them.',
];

// What is deliberately NOT on that list, because it is fixed in this file instead:
// language (Chinese values only in a Chinese product, English in an English one), industry
// (a domain-shaped value only behind a domain-shaped key), date direction and magnitude
// (a birth date decades back, an expiry ahead), numeric range (`percent` 0-100, `rating`
// on its own scale), the shape of an identity (an id column gets an id, not a name), and
// — newest, and the reason the paid-amount example left the coherence line above — a
// settled amount against the amount it settles and against its own row's state
// (`settledMoneyOverride`).
// Each of those was on the checklist once and is a decision a contract can already make;
// a checklist is where a defect goes when the generator cannot decide it, not where it
// goes when nobody has fixed it yet.
// The half of the review that is not the reviewer's to decide. An agent rewriting seed
// data can just as easily break it: drop a required field, invent an entity, put a state
// outside the lifecycle, point a relation at a record that does not exist. That would
// trade one source of wrong data for another, which is not a trade worth making — so the
// edited file is checked against the contract and against forge's own request before it
// reaches the database.
export function reviewProblems(reviewed, request, contract) {
  const problems = [];
  const entities = reviewed?.fixtures?.entities;
  if (!Array.isArray(entities)) return ['planning-response.json has no `fixtures.entities` array'];
  const byEntity = new Map(entities.map(entry => [entry?.entity, entry]));
  const fieldsByEntity = new Map((contract?.entities ?? []).map(entity => [entity.name, entity.fields ?? []]));
  // `String(...)`,因为下面那个查询是 `pool.has(String(value))`。
  //
  // 不加的话,身份池里存的是**原值** —— 一个 `number` 型 `primaryField`(年度 2026、工号 1001、
  // 编号 7) 存进去是数字,查的时候拿字符串 `"2026"` 去问,永远查不到。后果是:凡是
  // `primaryField` 为数字的实体,**指向它的每一条关系**在 `--apply --reviewed` 上都被判成
  // 「points at "2026", which no seeded Exercicio record is called」,而那条记录就在同一份
  // 文件里、值也对得上。评审者改什么都没用,因为要改的不是值。
  //
  // 实测:一份巴西预算系统的 `Exercicio.ano` 是 number,六条 `Orcamento` 全部被拒,
  // 两轮重写内容都绕不过去。数字主键在语料里不罕见 —— 年度、工号、编号都是。
  const identitiesByEntity = new Map(entities.map(entry => [
    entry?.entity,
    new Set((entry?.records ?? []).map(record => record?.[entry?.identityField])
      .filter(value => value !== undefined).map(String)),
  ]));

  for (const pending of request?.entities ?? []) {
    const entry = byEntity.get(pending.entity);
    if (!entry) {
      problems.push(`${pending.entity} is missing; forge asked for it and the reviewed plan dropped it`);
      continue;
    }
    if ((pending.modeRequired ?? 'initial-data') === 'empty-state') continue;
    const fields = fieldsByEntity.get(pending.entity) ?? [];
    const declared = new Map(fields.map(field => [field.name, field]));
    const records = Array.isArray(entry.records) ? entry.records : [];
    if (records.length === 0) {
      problems.push(`${pending.entity} has no records; a reviewed plan may correct values, not empty a surface`);
      continue;
    }
    // 状态覆盖，和 identity 唯一性在同一趟里报。
    //
    // 这条规则是 forge 的（`validateFixturePlan`：`<E> missing states <s>`），此前只在
    // **apply** 时才跑，于是一次审校要挨两轮拒绝：先被这里的 identity 唯一性挡回去，
    // 改完再被 forge 的状态覆盖挡回去。实测的那次就是这样，两轮各一个模型回合，
    // 而两条问题从第一次提交起就同时存在于同一份文件里。
    //
    // 复述而非导入：`reviewProblems` 是纯函数、不碰磁盘，而 forge 的那份在 apply 路径上。
    // `fixture-review-states.test.mjs` 拿同一份计划同时喂给两边，断言它们同意。
    if (Array.isArray(entry.expectedStates) && entry.expectedStates.length > 0) {
      const observed = new Set(records.map(record => record?.[entry.stateField]));
      const missing = entry.expectedStates.filter(state => !observed.has(state));
      if (missing.length > 0) {
        problems.push(
          `${pending.entity} missing states ${missing.join(', ')}; every declared state needs at `
          + 'least one record, and `--apply --reviewed` refuses the plan without them',
        );
      }
    }
    // 这个实体的标识可不可以重复,以及为什么。
    //
    // 默认不可以,而那条默认曾经把一份产品挤成了错形状:一份小区车辆 PRD 明写「允许相同车牌
    // 存在多条登记,并在查询结果里集中展示」,这条规则拒绝了重复的 `plateNumber`,载荷只好发明
    // 一个 `registrationId` 当主键——于是「등록 ID」这个内部登记号被印在每一行的标题位上,
    // 验收把它读成「向用户暴露内部标识」。领域说它会重,而这里不让它重。
    //
    // 放开是有范围的,不是取消。重复对播种安全(每条记录有自己的 id,两条都会落库),对**关系**
    // 不安全:关系值在这个仓库里到处都是**目标记录的标识字符串**——分片合并时按它重新连线,
    // `demo-fixtures.ts` 的 `fixturesByIdentity` 按它解析覆盖链接,两条同名记录在那张表里会
    // 塌成一条。所以被别的实体指着的实体,重复照旧拒绝,并且说清是哪一个字段指着它。
    const targetedBy = [...fieldsByEntity.entries()].flatMap(([owner, fields]) => (fields ?? [])
      .filter(field => field?.relationEntity === pending.entity)
      .map(field => `${owner}.${field.name}`));
    // forge 的请求(计划条目)说了算,不是被审校过的那份文件:后者是人写的,而这一条是领域的
    // 声明。审校方在分片里读得到它(`reviewShards` 把它带过去),但改它不改变任何判断。
    const declaredRepeats = pending.identityRepeats === true;
    // 被指着也不是一刀切:关系值只有在**真的指向一个重复的标识**时才歧义。一份小区车辆
    // 台账让 `SearchLog.vehicle` 指向 `Vehicle`,而车牌按领域允许重复——只要种子里没有一条
    // 检索记录指向那两条同号车牌,合并与覆盖链接都不会塌。所以先数出哪些标识真的重复、
    // 哪些又真的被引用,两者的交集才是拒绝的理由;交集为空,重复照领域声明放行。
    const identityCounts = new Map();
    for (const record of records) {
      const identity = record?.[entry.identityField];
      if (identity === undefined || String(identity).trim() === '') continue;
      identityCounts.set(String(identity), (identityCounts.get(String(identity)) ?? 0) + 1);
    }
    const repeatedIdentities = new Set([...identityCounts.entries()].filter(([, n]) => n > 1).map(([id]) => id));
    const ambiguousReferences = new Set();
    for (const [owner, fields] of fieldsByEntity.entries()) {
      const pointing = (fields ?? []).filter(field => field?.relationEntity === pending.entity).map(field => field.name);
      if (pointing.length === 0) continue;
      for (const record of (byEntity.get(owner)?.records ?? [])) {
        for (const name of pointing) {
          const value = record?.[name];
          const values = Array.isArray(value) ? value : [value];
          for (const one of values) if (one !== undefined && one !== null && repeatedIdentities.has(String(one))) ambiguousReferences.add(String(one));
        }
      }
    }
    const repeatable = declaredRepeats && (targetedBy.length === 0 || ambiguousReferences.size === 0);
    const seen = new Set();
    for (const [position, record] of records.entries()) {
      const where = `${pending.entity}[${position}]`;
      const identity = record?.[entry.identityField];
      if (identity === undefined || String(identity).trim() === '') {
        problems.push(`${where} has no \`${entry.identityField}\`, which is the field every surface names the record by`);
      } else if (seen.has(String(identity)) && !repeatable && (!declaredRepeats || ambiguousReferences.has(String(identity)))) {
        problems.push(declaredRepeats
          ? `${where} repeats the identity ${JSON.stringify(String(identity))}. \`primaryFieldRepeats\` `
            + `says this domain allows that, and it cannot be honoured here: ${targetedBy.join(', ')} `
            + `point at ${pending.entity}, and a relation stores the target's identity string — a seeded `
            + `record references ${JSON.stringify(String(identity))}, which two records share, so that `
            + 'reference is ambiguous. Point it at an identity only one record holds, give this entity an '
            + 'identity of its own, or drop the relation.'
          : `${where} repeats the identity ${JSON.stringify(String(identity))}; two records sharing one is a defect the fixtures gate fails`);
      } else {
        seen.add(String(identity));
      }
      for (const [name, value] of Object.entries(record ?? {})) {
        const field = declared.get(name);
        if (!field) {
          // `id` on the entry's own identity field is not an invented column: it is
          // forge's last-resort handle. `fixtureIdentityField` returns `'id'` when every
          // declared field is a relation, a closed option set or a timestamp -- 6 of the
          // corpus's 1,453 entities, `MemorialTribute` and `Permission` among them -- and
          // this generator then writes it, because the plan needs *something* to name each
          // record by: the uniqueness check reads it, `relationPool` is keyed on it, and
          // relationship coverage cites it. It never reaches the database. `demo-fixtures.ts`
          // filters `data` to declared fields before the insert, so the row is stored under
          // `initial-<entity>-<n>` and the handle is dropped.
          //
          // Refusing it meant `--review` wrote a plan that `--apply --reviewed` rejected
          // with the reviewer having changed nothing -- measured on the digital-memorial
          // pack, where the run abandoned the review path entirely and shipped the
          // placeholder values the review exists to replace. Scoped to the literal `id`
          // and to the identity field, so a reviewer renaming `identityField` to something
          // undeclared is still refused.
          if (name === 'id' && name === entry.identityField) continue;
          // 作用域维度是同一形状的第二个例外,理由和上面那条一字不差。
          //
          // 没有自己作用域列、却通过必填引用挂在宿主上的子实体,会被**这个流程自己**盖上宿主
          // 那一维的名字(见本文件里那段不动点迭代,以及钉住它的三条测试)。那一列不进数据库:
          // `demo-fixtures.ts` 插入前按声明字段过滤,值被消费成行上的 `tenant_id`。
          // 于是 `--review` 写出的计划被 `--apply --reviewed` 原样退回,而审校的人一个字都没改
          // ——「Notification[0] sets `location`, which Notification does not declare」。
          // 实测:保险对账与事件管理两个产品上各卡住一次 apply,两次都要手工删键才能继续。
          //
          // 收窄到「这个键确实是某个被本实体必填引用的宿主的作用域维度」,所以审校者随手
          // 敲进去的野键仍旧被拒。
          if ([...fieldsByEntity.entries()].some(([owner, ownerFields]) => {
            if (!scopeDimensionField(ownerFields ?? [])?.name) return false;
            if (scopeDimensionField(ownerFields ?? []).name !== name) return false;
            return (fieldsByEntity.get(pending.entity) ?? []).some(field => field?.required
              && field?.relationEntity === owner);
          })) continue;
          problems.push(`${where} sets \`${name}\`, which ${pending.entity} does not declare`);
          continue;
        }
        const type = String(field.type ?? 'text').toLowerCase();
        const options = (field.options ?? []).map(option => (typeof option === 'string' ? option : option?.value)).filter(Boolean).map(String);
        // multiSelect 一格多值,逐元素对表。原先 `String(value)` 把数组拼成
        // 「有线网络,布线」—— 两个各自合法的值合起来反而不合法;单元素数组
        // 恰好又能过,于是评审过的多选种子只能降成单选(round-9 实测撞上)。
        const optionValues = Array.isArray(value) && /^(?:multiselect|multiselection|tags|checkboxes)$/u.test(type)
          ? value
          : [value];
        const strayOptions = options.length > 0 ? optionValues.map(String).filter(one => !options.includes(one)) : [];
        // 单值闭集列拿到数组时不能靠上面那行放过:`[['A']]` 经 `String()` 成了 'A',恰好在集合里,
        // 于是一个 select 列里存进一个数组,页面印出 `A` 看不出来。按名拒,说清是数组。
        if (options.length > 0 && Array.isArray(value) && !/^(?:multiselect|multiselection|tags|checkboxes)$/u.test(type)) {
          problems.push(`${where}.${name} is ${JSON.stringify(value)}, an array on a single-value field (${type})`);
        } else if (strayOptions.length > 0) {
          problems.push(`${where}.${name} is ${JSON.stringify(value)}, which is not one of its declared options (${options.join(', ')})`);
        } else if (field.relationEntity) {
          // 一个可空关系**合法地没有值**。原先这里直接 `String(value)`,于是评审里写
          // `"claimedBy": null` 表示「这一行还没人认领」会被判成
          // 「points at "null", which no seeded TeamMember record is called」——
          // 一句让人去找一条叫 null 的记录的话。约定的绕法是删掉这个键,但报错从不提它,
          // 而「填 null 表示空」是每个人的第一反应。必填与否由上面那道检查负责,不是这一道。
          const pool = identitiesByEntity.get(field.relationEntity);
          if (value === null) continue;
          if (pool && pool.size > 0 && !pool.has(String(value))) {
            problems.push(`${where}.${name} points at ${JSON.stringify(String(value))}, which no seeded ${field.relationEntity} record is called`);
          }
        } else if (['number', 'integer', 'decimal', 'currency', 'percent', 'rating', 'duration'].includes(type)) {
          if (typeof value !== 'number' || Number.isNaN(value)) {
            problems.push(`${where}.${name} is typed ${type} and holds ${JSON.stringify(value)}`);
          } else if (type === 'percent' && (value < 0 || value > 100)) {
            problems.push(`${where}.${name} is a percentage of ${value}`);
          }
        } else if (type === 'boolean') {
          if (typeof value !== 'boolean') problems.push(`${where}.${name} is typed boolean and holds ${JSON.stringify(value)}`);
        } else if (['date', 'datetime', 'timestamp'].includes(type)) {
          if (Number.isNaN(Date.parse(String(value)))) {
            problems.push(`${where}.${name} is typed ${type} and holds ${JSON.stringify(value)}, which is not a date`);
          }
        }
      }
      for (const field of fields) {
        // 必填的 email / phone 列生成器自己就不写（`providerStripsField`），审校也拿不到它 ——
        // 一份账号表实体把登录邮箱设成必填，`--apply --reviewed` 就永远被「missing required
        // email」挡住，而 `--apply` 那条路同样的空值照常入库。同一条规则两条路要一致。
        if (field.required && record?.[field.name] === undefined && !field.relationEntity
          && !providerStripsField(field)) {
          problems.push(`${where} is missing required \`${field.name}\``);
        }
      }
      if (entry.stateField && (entry.expectedStates ?? []).length > 0) {
        const state = record?.[entry.stateField];
        if (state !== undefined && !entry.expectedStates.map(String).includes(String(state))) {
          problems.push(`${where}.${entry.stateField} is ${JSON.stringify(state)}, outside the lifecycle (${entry.expectedStates.join(', ')})`);
        }
      }
    }
  }
  return problems;
}

// One file per entity, so the review can be run in parallel.
//
// The cost of the review is output tokens, and one plan is one rewrite: a 17-entity
// product is ~26 KB of JSON that has to come back out of a model in one piece, which is
// minutes of wall clock for work that is entirely independent per entity — nothing about
// reviewing `Patient` needs to know what `Expense` came out as.
//
// Each shard carries its own field metadata (type, options, required) so a reviewer needs
// the shard and nothing else — no contract, no other shard, no shared context to keep in
// sync between them.
//
// What a shard may NOT decide is the one thing that *is* shared: a relation value names a
// record in another shard by its identity string, and renaming identities is most of what
// a review does. So relation fields are withheld from the shards entirely and re-linked on
// merge, positionally, from the identity each record had before the review. A reviewer
// that never sees a cross-reference cannot break one.
export const REVIEW_SHARD_DIR = 'industry/fixture-review';

// 评审跑过，但一个字都没改——而结果长得和真评审过一模一样。
//
// 实测那次运行把 `--review` 和 `--apply --reviewed` 连在一条命令里跑完，中间没有任何编辑：
// 返回 `status: ok, reviewed: true`，13 条 `待补充` 的质量问题原样再打印一遍，然后运行接着往
// 下走。它后来自己发现并手工补了值，代价是白跑一轮；换一次运行就是把「此处为示例数据占位，
// 请替换为真实内容」直接种进数据库，而每一道静态门都是绿的——门比对的是契约，不是文案。
//
// 所以 `--review` 落盘时记下它自己写的那份基线，`--apply --reviewed` 拿合并后的计划跟它对：
// 一致就是「这一轮没有评审发生」。**报告，不拦路**：一个真读过并认可这些值的作者应该能直接
// 应用，而在已定型的产品上 `--apply` 会答 `not-required` 什么都不种，拦下来就把唯一的出路
// 也堵死了。摘要里带上还剩多少个占位单元格，因为那才是「没评审」这件事的代价。
const REVIEW_BASELINE_PATH = '.manus/fixture-review-baseline.json';

// 只哈希记录本身。`relationships` 由 `recoverRelationshipCoverage` 在应用前重算，
// identity 改名会顺带改写它——把它算进指纹，一次纯粹的改名就会被读成「评审过了」。
function reviewDigest(plan) {
  return createHash('sha256')
    .update(JSON.stringify(plan?.fixtures?.entities ?? []))
    .digest('hex');
}

// 基线带着记录本身,不只带指纹。`review-carrier` 那道拦截要回答的是「**底稿**被谁改过、分片会不会
// 盖掉那些改动」,而只有指纹时它只能答「底稿和分片有没有差」—— 两个问题在分片被评审过的那一刻
// 就分道扬镳:评审改的是分片,底稿一个字没动,可差异照样在。实测一份 HR 交付:作者把 JobLevel
// 的 `职级1号` 改成 `助理级`、给员工填了邮箱,`--apply --reviewed` 报「底稿有 135 处编辑会被
// 分片覆盖」并拦下 —— 那 135 处全是分片里的编辑。作者随即删掉全部分片放弃评审,占位邮箱和
// `职级1号` 原样上了页面。有记录在手,逐格比「底稿 ≠ 基线」才是底稿被改过的证据。
export async function writeReviewBaseline(appRoot, plan) {
  const file = path.join(appRoot, REVIEW_BASELINE_PATH);
  try {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, `${JSON.stringify({
      schemaVersion: 2, digest: reviewDigest(plan), entities: plan?.fixtures?.entities ?? [],
    }, null, 2)}\n`);
  } catch {
    // 写不进去就没有基线，`--apply --reviewed` 照旧应用、不说这句话。少一句提示，
    // 不是少一次应用。
  }
}

async function readReviewBaseline(appRoot) {
  return readFile(path.join(appRoot, REVIEW_BASELINE_PATH), 'utf8')
    .then(raw => JSON.parse(raw)?.digest ?? null)
    .catch(() => null);
}

// `--review` 落盘时那份底稿的记录;老基线(schemaVersion 1)只有指纹,答 `null`。
async function readReviewBaselineEntities(appRoot) {
  return readFile(path.join(appRoot, REVIEW_BASELINE_PATH), 'utf8')
    .then(raw => {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed?.entities) ? parsed.entities : null;
    })
    .catch(() => null);
}

// 导出，因为这是个判断，不是一次读文件：没有基线（老的运行根、写不进去的目录）答 false ——
// 「不知道有没有评审过」和「确定没评审过」不是一回事，只有后者值得在结果里说一句。
export async function reviewIsUnchanged(appRoot, plan) {
  const baseline = await readReviewBaseline(appRoot);
  return baseline !== null && baseline === reviewDigest(plan);
}

// 会**拒绝**这份分片的规则，写在值的旁边而不是只写在拒绝信里。
//
// 从三条改成「这份分片自己的元数据蕴含的那几条」。原来那三条（identity 唯一、状态覆盖、
// 占位邮箱）是真的，但一次实测的餐厅运行连挨四轮拒绝，四轮里有三轮报的是没写在这儿的规则：
// 值出了字段自己的 `options`（门店的行政区、地址、电话、休息日、占用时段、手机号 —— 一次
// 报 30 条）、`percent` 字段写了 150（翻台率本该是 `number`）、以及给记录加了实体不声明
// 的列。每一轮都是一次 `redomain` 加一个模型回合，而四条问题从第一次提交起就同时在同一份
// 文件里。
//
// 每一条都由分片自己的字段元数据决定，所以不适用的分片一个字都不用付：没有 `options` 的
// 实体不会读到闭集那句，没有 percent 字段的不会读到区间那句。
//
// 最后那段说的是相反的方向：一个**声明了却没有任何记录带这个键**的字段，是生成器答不上来
// 的字段。它不是拒绝，是沉默 —— `surface-projection` 会把这一列从所有列表面上摘掉，于是
// 请求里点名要的「忌口与特殊需求」「事件详情」两列直接不见了。补上这个键是唯一能把列放回去
// 的动作，而实测那次运行是靠改自己的脚本、赌一把才发现的。
export function reviewShardNote(entry, fields, records) {
  const declared = (fields ?? []).filter(field => !field.relationEntity);
  const named = list => (list.length > 6 ? `${list.slice(0, 6).join(', ')}, …` : list.join(', '));
  const closed = declared.filter(field => (field.options ?? []).length > 0).map(field => field.name);
  const percent = declared
    .filter(field => String(field.type ?? '').toLowerCase() === 'percent')
    .map(field => field.name);
  // 播种器无条件剥离的列（email / phone / sensitive …）单独说：原先它们混在 `blank` 里，
  // 注记就叫审校方「把这个键加到每条记录上」—— 加了，`--apply --reviewed` 入库时照样丢掉，
  // 白写一遍还以为列表会回来。实测（2026-09-07，HR 交付）：五个分片各写了邮箱和手机号，
  // 一个都没进库，随后为了让它们显示付了一趟 `redomain`。
  const empty = declared
    .filter(field => (records ?? []).every(record => record?.[field.name] === undefined));
  // 读时计算的列空着是设计（见 `seedSkippedColumns`）。它们先前落在 `stripped` 里 ——
  // `providerStripsField` 也认 `derived`，于是那句话把一列 rollup 说成「typed email / phone or
  // marked sensitive … retype them `text`」，而按它做等于把一个合计改成一列手填的数。先摘出来，
  // 单独说它们为什么空。
  const computed = empty
    .filter(field => READ_TIME_DERIVATIONS.has(derivationOf(field)))
    .map(field => field.name);
  const stripped = empty
    .filter(field => !computed.includes(field.name) && providerStripsField(field))
    .map(field => field.name);
  const blank = empty
    .filter(field => !computed.includes(field.name) && !providerStripsField(field))
    .map(field => field.name);
  const rules = [
    entry.identityRepeats === true
      ? `every record needs a non-empty \`${entry.identityField}\` (it is what each surface names the `
        + 'record by). This domain declares `primaryFieldRepeats`, so two records may share one — '
        + 'write the repeat where the business has one, rather than making the values distinct to '
        + 'get past this'
      : `every record needs its own non-empty \`${entry.identityField}\` (they are what each surface `
        + 'names the record by, and two records may not share one)',
    ...((entry.expectedStates ?? []).length > 0
      ? [`every state in \`expectedStates\` needs at least one record carrying it in \`${entry.stateField}\``]
      : []),
    'a key no field below declares is refused, so correct columns rather than adding them',
    ...(closed.length > 0
      ? [`a field declaring \`options\` is a closed set and a value outside it is refused rather than `
        + `repaired (${named(closed)}) — if that column needs a value per record, the \`options\` `
        + 'come off it in the payload, they do not widen here']
      : []),
    ...(percent.length > 0
      ? [`a \`percent\` field holds 0-100 (${named(percent)}); a ratio that runs past it — 翻台率 `
        + '1.8 轮 — is a `number` in the payload, not a percentage']
      : []),
    'an email at `example.com` / `example.invalid` reads as a placeholder rather than as this '
      + "business's own",
    // 两端一起写：`--apply --reviewed` 现在按这条拒绝整份文件（`stage: review-quality`），
    // 所以规则必须出现在写值的人眼前。实测那次没有它：一份 49 实体的养老台账，评审把
    // 「性别」写成 性别1…性别8、「定位信息」写成 定位信息1…6，148 个格子一路种进数据库，
    // 到 `verify` 才被 `fixtures` 门拦下——而 apply 早就把同样的句子打印过一遍了。
    `a value may not be its own column heading with a number after it (性别1, 定位信息1): that `
      + 'is what gets written when there is nothing to say about the field, and it prints the '
      + `column's own name inside the column. Write what the business holds there, or `
      + `${UNRESOLVED_TEXT_ZH} / ${UNRESOLVED_TEXT_EN} where nothing is knowable — a stated `
      + 'blank is honest and a heading is not',
  ];
  return `Correct the values. Keep every key, keep ${(records ?? []).length} record(s) in this order, `
    + 'and change nothing about the shape — the merge is positional and the result is checked '
    + `against the contract before anything is written. ${rules.length} rules refuse the file `
    + `rather than repairing it: ${rules.join('; ')}.`
    + (blank.length > 0
      ? ` ${blank.length} declared field(s) carry no key on any record (${named(blank)}): the `
        + 'generator has no value for them, so every list surface drops the column. Adding the key '
        + 'to each record here is the only thing that puts it back.'
      : '')
    + (computed.length > 0
      ? ` ${computed.length} declared field(s) are computed by the server on every read — a rollup, a `
        + `formula or a value template (${named(computed)}): the seed carries no value for them on `
        + 'purpose, and one written here would be dropped on apply. Leave them out.'
      : '')
    + (stripped.length > 0
      ? ` ${stripped.length} declared field(s) are typed email / phone or marked sensitive (${named(stripped)}): `
        + 'the seeder discards them whatever this file says, so do not write them here — they '
        + 'would be dropped on apply. If the demo has to show them, retype them `text` in the '
        + 'payload and `nocode redomain <root>`.'
      : '');
}

// The request's own sentences about one entity, for the reviewer that has to write its
// values.
//
// A shard is deliberately reviewable "on its own with no contract and no other shard in
// context" — which is what makes a split review parallel, and which also meant the reviewer
// was never told what the request said. So it invents. Measured on a brand site whose
// request names its records outright: 「两家酒吧（分别位于 Achimota 和 Ashiama）」,
// 「Family Affairs Album」, 「Audiomack、YouTube、Spotify、Boomplay、Apple Music」. A reviewer
// holding only `Venue.json` writes two plausible bars with plausible districts, and every
// one of the five acceptance scenarios that names those nouns fails against a product that
// could have transcribed them.
//
// Matching is deliberately dull — the entity's label, its name, and the label's trailing
// head noun (音乐视频 → 视频, 落地页板块 → 板块), which is the same `<head>` reading
// `value-vocabulary` already uses. It over-matches rather than under-matches: an extra line
// costs the reviewer nothing to skip, and a missing one costs a made-up record. Anything the
// match misses is covered by `requestPath`, which is on every shard whether or not a line
// matched, so a reviewer that recognises none of its own lines still knows where to look.
function requestLinesFor(request, entity, label) {
  if (!request) return [];
  const terms = new Set([entity, label].filter(Boolean).map(String));
  const head = String(label ?? '');
  if (head.length >= 3) terms.add(head.slice(-2));
  const lines = request.split(/\r?\n/)
    .map(line => line.replace(/^[\s>*#-]+/u, '').trim())
    .filter(line => line.length >= 4 && line.length <= 300);
  const seen = new Set();
  const hits = [];
  for (const line of lines) {
    if (![...terms].some(term => term.length >= 2 && line.includes(term))) continue;
    if (seen.has(line)) continue;
    seen.add(line);
    hits.push(line);
    if (hits.length === 6) break;
  }
  return hits;
}

export function reviewShards(plan, contract, request = '') {
  const fieldsByEntity = new Map((contract?.entities ?? []).map(entity => [entity.name, entity.fields ?? []]));
  return (plan?.fixtures?.entities ?? [])
    .filter(entry => (entry.mode ?? 'initial-data') !== 'empty-state')
    .map(entry => {
      const fields = fieldsByEntity.get(entry.entity) ?? [];
      const relation = new Set(fields.filter(field => field.relationEntity).map(field => field.name));
      // Relation columns are stripped rather than shown read-only: a value a reviewer
      // can see is a value a reviewer will edit.
      const records = entry.records.map(record => Object.fromEntries(
        Object.entries(record).filter(([name]) => !relation.has(name)),
      ));
      // 剥掉关系列以后，审校方还是得知道每条记录被配给了谁 —— 它要写的日期、时间和
      // 人数得跟那个配对说得通。`pairing[i]` 与 `records[i]` 同序，只读：它不参与
      // 合并（`mergeReviewShards` 只读 `entity` 和 `records`），改它不会改变任何东西。
      //
      // 实测的缺陷：一份 28 条的预约计划里，`reserveDate: 2026-08-31` 那条被配给了
      // 「8月30日·午市」，到店时间 11:45，而配到的门店 17:30 才开门。审校方手里有日期、
      // 时间、人数三列，配对却看不见，于是三列各自自洽、跟餐段全不一致 —— 而这正是
      // 请求里那句「数据关系必须一致」。那次运行最后停在这里，也修不动它。
      const pairing = entry.records.map(record => Object.fromEntries(
        Object.entries(record).filter(([name]) => relation.has(name)),
      ));
      const label = (contract?.entities ?? []).find(item => item.name === entry.entity)?.label
        ?? entry.entity;
      const requestLines = requestLinesFor(request, entry.entity, label);
      return {
        entity: entry.entity,
        identityField: entry.identityField,
        // Where the values come from, before the reviewer invents any. `requestPath` is
        // always here; `requestLines` only when the request said something about this
        // entity by name.
        requestPath: 'forge/user-prompt.md',
        ...(requestLines.length > 0 ? { requestLines } : {}),
        // 审校方要知道这一列可不可以重:分片的 `note` 会照它换一句话说,而合并回来的校验
        // 读的是计划条目上的同一个键。
        ...(entry.identityRepeats === true ? { identityRepeats: true } : {}),
        ...(entry.stateField ? { stateField: entry.stateField, expectedStates: entry.expectedStates ?? [] } : {}),
        fields: fields
          .filter(field => !relation.has(field.name))
          .map(field => ({
            name: field.name,
            label: field.label ?? field.name,
            type: field.type ?? 'text',
            ...(field.required ? { required: true } : {}),
            ...((field.options ?? []).length > 0 ? { options: field.options } : {}),
          })),
        records,
        ...(pairing.some(row => Object.keys(row).length > 0) ? { pairing } : {}),
        note: reviewShardNote(entry, fields, records),
      };
    });
}

// Put the reviewed shards back, and repair the one thing they were not allowed to hold.
// Which cells a shard merge would overwrite, and whether anybody had edited them.
//
// `--review` writes the plan and `--review --split` also writes one shard per entity, and
// the merge below lets the shards win — correctly, because the shards are where a split
// review is done. What nothing said is what happens to an edit made in the *plan* while
// stale shards are still on disk: it is discarded, in silence, and the command reports
// `ok`. `references/fixture-review.md` and `--review`'s own output both say to edit
// `industry/planning-response.json`, so this is the documented path colliding with the
// split one.
//
// Measured on one delivered run: two full laps. The reviewer corrected four entities in
// the plan, applied, met the same `qualityProblems` verbatim, corrected them again,
// applied, met them again — and only then re-split and edited the shards. Neither lap
// changed a byte of what was seeded, and each cost a model turn plus a command.
//
// So the merge still lets the shards win and this says so out loud when it costs
// something: the plan digest differs from the one `--review` recorded (somebody edited
// it) and the shards overwrite cells that edit touched.
export function discardedPlanEdits(plan, merged, baselineEntities = null) {
  const shardOf = new Map((merged?.fixtures?.entities ?? []).map(entry => [entry.entity, entry]));
  const baseOf = Array.isArray(baselineEntities)
    ? new Map(baselineEntities.map(entry => [entry?.entity, entry]))
    : null;
  const discarded = [];
  for (const entry of plan?.fixtures?.entities ?? []) {
    const after = shardOf.get(entry.entity);
    if (!after) continue;
    const base = baseOf?.get(entry.entity);
    (entry.records ?? []).forEach((record, index) => {
      const reviewed = after.records?.[index] ?? {};
      const original = base ? base.records?.[index] ?? {} : null;
      for (const [field, value] of Object.entries(record)) {
        if (!(field in reviewed)) continue;
        if (JSON.stringify(reviewed[field]) === JSON.stringify(value)) continue;
        // 有基线时,只有底稿**相对基线**改过的格子才是会被丢掉的编辑;底稿等于基线、分片不等于
        // 底稿的格子,是分片里的评审,正是要让它赢的那一种。
        if (original && JSON.stringify(original[field]) === JSON.stringify(value)) continue;
        discarded.push(`${entry.entity}[${index}].${field}: plan ${JSON.stringify(value)} `
          + `→ shard ${JSON.stringify(reviewed[field])}`);
      }
    });
  }
  return discarded;
}

export function mergeReviewShards(plan, shards, contract) {
  const problems = [];
  const fieldsByEntity = new Map((contract?.entities ?? []).map(entity => [entity.name, entity.fields ?? []]));
  const byEntity = new Map(shards.map(shard => [shard?.entity, shard]));
  // `${entity}:${identity before the review}` -> identity after it.
  const renamed = new Map();
  // The identities each shard holds *after* the review, per entity. A reviewer who writes
  // a relation value that names one of these has paired the two records on purpose, and
  // the positional carry-over below must not undo it. Measured: a meal log's six records
  // were written in a different order than the restaurant shard, and every 「식당」 column
  // came back pointing one row off — the shard had asked for the value and then ignored it.
  const identitiesAfter = new Map((plan?.fixtures?.entities ?? []).map(entry => {
    const shard = byEntity.get(entry.entity);
    const rows = Array.isArray(shard?.records) ? shard.records : entry.records ?? [];
    return [entry.entity, new Set(rows.map(row => String(row?.[entry.identityField] ?? '')).filter(Boolean))];
  }));
  const entities = (plan?.fixtures?.entities ?? []).map(entry => {
    const shard = byEntity.get(entry.entity);
    if (!shard) return entry;
    if (!Array.isArray(shard.records) || shard.records.length !== entry.records.length) {
      problems.push(`${entry.entity}: the reviewed shard has ${shard.records?.length ?? 0} record(s) `
        + `and the plan has ${entry.records.length}; the merge is positional, so the count is fixed`);
      return entry;
    }
    const fields = fieldsByEntity.get(entry.entity) ?? [];
    const relation = new Set(fields.filter(field => field.relationEntity).map(field => field.name));
    const records = entry.records.map((record, index) => {
      const reviewed = shard.records[index] ?? {};
      const before = record[entry.identityField];
      const after = reviewed[entry.identityField];
      if (before !== undefined && after !== undefined && String(before) !== String(after)) {
        renamed.set(`${entry.entity}:${before}`, after);
      }
      // The relation values the shard never saw are carried over from the plan, and
      // everything else is the reviewer's — including a relation value the reviewer wrote
      // that names a record the target shard really holds.
      const kept = Object.fromEntries(Object.entries(record).filter(([name]) => relation.has(name)));
      const pinned = Object.fromEntries(fields
        .filter(field => field.relationEntity && reviewed[field.name] !== undefined
          && identitiesAfter.get(field.relationEntity)?.has(String(reviewed[field.name])))
        .map(field => [field.name, reviewed[field.name]]));
      return { ...reviewed, ...kept, ...pinned };
    });
    return { ...entry, records };
  });
  // Re-link. A relation value is an identity string in the target entity, so a target
  // that was renamed moves every reference to it.
  for (const entry of entities) {
    const fields = fieldsByEntity.get(entry.entity) ?? [];
    const relations = fields.filter(field => field.relationEntity);
    if (relations.length === 0) continue;
    for (const record of entry.records) {
      for (const field of relations) {
        const moved = renamed.get(`${field.relationEntity}:${record[field.name]}`);
        if (moved !== undefined) record[field.name] = moved;
      }
    }
  }
  return { merged: { ...plan, fixtures: { ...plan.fixtures, entities } }, problems, renamed: renamed.size };
}

// Relationship coverage names records by their *identity string*, so renaming an identity
// — which is most of what a review does — leaves every coverage entry pointing at a record
// that no longer exists. Measured on the first real review pass: the plan was correct,
// every record was better than the one it replaced, and `--apply` refused the whole thing
// with `sourceRecordId "Laboratory results No. 1" is not a LabResult record`.
//
// Re-derived rather than asked for. Which record demonstrates a relation is mechanical —
// a source record whose relation field points at a target that exists — so putting it on
// the reviewer's checklist would be asking a model to maintain a cross-reference by hand,
// which is exactly the kind of bookkeeping this file should be doing for it.
export function recoverRelationshipCoverage(reviewed, contract = null) {
  const entities = reviewed?.fixtures?.entities ?? [];
  const byEntity = new Map(entities.map(entry => [entry?.entity, entry]));
  // 关系清单以契约为准，计划里那份只是起点。实测（2026-09-07，Masader）：scaffold 时 Tenant 的
  // 页面被 prompt-scope 剪掉，`createFixturePlan` 只留两端都渲染的关系，于是计划里没有
  // 9 条 `charity → Tenant`；`restore` 把页面要回来之后 forge 的 `validateFixturePlan` 按
  // **当前**契约要求每条关系至少一条覆盖链接，而这里只给计划里已有的条目补链接，
  // `--apply --reviewed` 连报 4 次 `requires coverage`，最后只能删计划从头规划。
  // 键的拼法照 forge `relationshipKeys`：`源-字段-目标`，同形第二条起加序号。
  const listed = reviewed?.fixtures?.relationships ?? [];
  const shapeOf = relation => `${relation?.sourceEntity ?? ''}\u0000${relation?.sourceField ?? ''}\u0000${relation?.targetEntity ?? ''}`;
  const known = new Set(listed.map(shapeOf));
  const synthesized = [];
  const ordinals = new Map();
  for (const entity of contract?.entities ?? []) {
    for (const field of entity?.fields ?? []) {
      const target = typeof field?.relationEntity === 'string' ? field.relationEntity : null;
      if (!target || !byEntity.has(entity.name) || !byEntity.has(target)) continue;
      const candidate = { sourceEntity: entity.name, sourceField: field.name, targetEntity: target };
      const shapeKey = [entity.name, field.name, target]
        .map(part => String(part ?? '').replace(/[^\w.\u4e00-\u9fff-]/gu, '_')).join('-');
      const ordinal = (ordinals.get(shapeKey) ?? 0) + 1;
      ordinals.set(shapeKey, ordinal);
      if (known.has(shapeOf(candidate))) continue;
      synthesized.push({ key: ordinal === 1 ? shapeKey : `${shapeKey}-${ordinal}`, ...candidate, coverage: [] });
    }
  }
  return [...listed, ...synthesized].map(relation => {
    const source = byEntity.get(relation.sourceEntity);
    const target = byEntity.get(relation.targetEntity);
    if (!source || !target) return relation;
    const sourceId = relation.sourceRecordIdField ?? source.identityField;
    const targetId = relation.targetRecordIdField ?? target.identityField;
    const targets = new Set((target.records ?? []).map(record => record?.[targetId]).filter(value => value !== undefined));
    // 每一条真有值的链接都写上，不止第一条：校验逐条核对，多写的都是记录里本来就有的。
    const linked = (source.records ?? [])
      .filter(record => record?.[sourceId] !== undefined && targets.has(record?.[relation.sourceField]))
      .map(record => ({ sourceRecordId: record[sourceId], targetRecordId: record[relation.sourceField] }));
    const pair = linked.length > 0
      ? linked
      : (source.records ?? [])[0] !== undefined && (target.records ?? [])[0] !== undefined
        ? [{ sourceRecordId: source.records[0][sourceId], targetRecordId: target.records[0][targetId] }]
        : [];
    return { ...relation, coverage: pair };
  });
}

// One record per line, and the rest indented normally.
//
// The whole point of a shard is that a model reads it and writes it back, so the file's
// shape is a token bill: measured on a 17-entity product, the shards came to 26.9 KB
// pretty-printed and 19.9 KB with no whitespace at all — a quarter of the cost of the
// review was indentation. Fully compact would collect it, and would also put a whole
// entity's records on one line, which is the format that makes a targeted edit hard and
// a diff unreadable. A record per line keeps every line individually editable and gives
// back most of the difference.
function shardText(shard) {
  const { records, fields, ...head } = shard;
  const lines = (rows, indent) => (rows.length > 0
    ? `[\n${rows.map(row => `${indent}${JSON.stringify(row)}`).join(',\n')}\n  ]`
    : '[]');
  return JSON.stringify({ ...head, fields: '@@FIELDS@@', records: '@@RECORDS@@' }, null, 2)
    .replace('"@@FIELDS@@"', lines(fields ?? [], '    '))
    .replace('"@@RECORDS@@"', lines(records, '    '));
}

// The review artifact, rebuilt from the records the product is already holding.
//
// `forge fixtures` answers `not-required` once every entity is settled, which is correct
// and is also what made the documented review detour unreachable the moment it mattered
// most. After a plain `--apply` — the step SKILL.md tells every run to take —
// `--review` returned `not-required` and wrote nothing, and `--apply --reviewed` then
// blocked with "no readable planning-response.json … run `--review` first", pointing at
// the command that had just declined. A recorded run met exactly that loop, gave up on
// the reviewed path, and hand-edited `industry/fixture-plan.json` for the rest of the
// session, so every later change skipped `reviewProblems` entirely.
//
// There is no need to re-plan: `industry/fixture-plan.json` *is* the applied plan, in the
// same per-entity shape the response nests under `fixtures`, and it is what a review after
// an apply is actually about — the records on screen, not a fresh deterministic guess that
// would throw them away. `relationships` comes with it (forge keeps the covered ones in
// the plan it writes), and `recoverRelationshipCoverage` re-links them after the review
// renames identities.
// What to hold a settled product's reviewed plan to. `reviewProblems` asks the request
// which entities to check, so on a product forge has nothing left to ask about, the plan
// itself names them — every entity it carries, in the mode it carries.
export function settledValidationRequest(plan) {
  return {
    entities: (plan?.fixtures?.entities ?? [])
      // `identityRepeats` 要跟着走。它是领域的声明(载荷的 `primaryFieldRepeats`),不是这一轮
      // 审校的产物,而这条路径是**已播种之后**再改一次的那条 —— 也就是「允许车牌重复」的产品
      // 唯一会走的那条。漏掉它,声明在 `--apply` 时是真的,在 `--apply --reviewed` 时就没了。
      .map(entry => ({
        entity: entry.entity,
        modeRequired: entry.mode ?? 'initial-data',
        ...(entry.identityRepeats === true ? { identityRepeats: true } : {}),
      })),
  };
}

export async function reviewBaseFromAppliedPlan(appRoot) {
  const plan = await readFile(path.join(appRoot, 'industry/fixture-plan.json'), 'utf8')
    .then(raw => JSON.parse(raw))
    .catch(() => null);
  if (!Array.isArray(plan?.entities) || plan.entities.length === 0) return null;
  return {
    schemaVersion: plan.schemaVersion ?? 1,
    mode: plan.mode ?? 'ai-authored-data',
    fixtures: { entities: plan.entities, relationships: plan.relationships ?? [] },
  };
}

/**
 * Which entities a review pass is actually for, read off the quality problems the plan
 * was just checked against — pure, so the rule is testable without a root.
 *
 * 审校的范围是「被点名的问题」，不是「每一个实体」。原来 `--review --split` 对 81 个实体写
 * 81 个分片，指引说「一片一个 agent，并行」，结果一次实测的智慧养老交付照做了：24 分钟，
 * 全是模型逐格改 JSON，改的绝大多数分片没有任何被报出来的问题 —— 命令本身跑了 18 秒。
 * 这里把每条 `qualityProblems` 归到它点名的实体上（一条问题可以点名多个实体，比如语言
 * 不匹配那条带 `entities`），按计划里的顺序交回去。没有问题的实体不在名单里，也就不写
 * 分片：`mergeReviewShards` 对缺席的分片原样保留计划里的记录，所以少写是安全的。
 *
 * @returns {Array<{ entity: string, problems: string[] }>}
 */
export function reviewAttention(problems, entities) {
  const byEntity = new Map();
  for (const problem of Array.isArray(problems) ? problems : []) {
    const names = Array.isArray(problem?.entities) && problem.entities.length > 0
      ? problem.entities
      : problem?.entity ? [problem.entity] : [];
    for (const name of names) {
      if (!byEntity.has(name)) byEntity.set(name, []);
      const what = String(problem.what ?? problem.detail ?? '').trim();
      if (what && !byEntity.get(name).includes(what)) byEntity.get(name).push(what);
    }
  }
  const order = (Array.isArray(entities) ? entities : []).map(entry => entry?.entity ?? entry).filter(Boolean);
  const named = order.filter(name => byEntity.has(name));
  // An entity a problem names that the plan does not carry (dropped since, misspelt) still
  // gets listed, after the plan's own order, so the reader sees the mismatch rather than
  // losing the problem.
  for (const name of byEntity.keys()) if (!named.includes(name)) named.push(name);
  return named.map(entity => ({ entity, problems: byEntity.get(entity) }));
}

async function writeReviewShards(appRoot, { only = null } = {}) {
  const plan = JSON.parse(await readFile(path.join(appRoot, 'industry/planning-response.json'), 'utf8'));
  const contract = extractContract(await readFile(path.join(appRoot, 'client/src/contract.ts'), 'utf8'));
  // The request verbatim, one directory up — the same file `derive`'s `domainEcho` and
  // `request-fields.mjs` already read. Absent on a root that was never briefed, and the
  // shards are written without it rather than refusing.
  const request = await readFile(path.join(appRoot, '..', 'forge', 'user-prompt.md'), 'utf8')
    .catch(() => '');
  const dir = path.join(appRoot, REVIEW_SHARD_DIR);
  // Rebuilt, not overlaid. `--apply --reviewed` merges every file in this directory, so a
  // shard left over from an earlier, wider pass would be merged again as if it were this
  // review's answer — over a plan that may have been replanned since.
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const written = [];
  const wanted = only instanceof Set ? only : null;
  for (const shard of reviewShards(plan, contract, request)) {
    if (wanted && !wanted.has(shard.entity)) continue;
    const file = path.join(dir, `${shard.entity}.json`);
    await writeFile(file, shardText(shard));
    written.push({ entity: shard.entity, path: file, records: shard.records.length });
  }
  return { dir, files: written };
}

/**
 * The shards a `--review --split` writes, and the guidance beside them, for one set of
 * quality problems. `all` writes every entity's shard regardless — the spelling for a
 * request that says the values themselves are wrong, not just the ones a check caught.
 */
async function reviewSurface(appRoot, { problems, entities = null, split, all }) {
  // The plan's own entity order, from the file `--review` just wrote when the caller does
  // not hold it (`planFixtures` returns a summary, not the records).
  if (!Array.isArray(entities)) {
    entities = await readFile(path.join(appRoot, 'industry/planning-response.json'), 'utf8')
      .then(raw => JSON.parse(raw)?.fixtures?.entities ?? [])
      .catch(() => []);
  }
  const attention = reviewAttention(problems, entities);
  const scoped = !all && attention.length > 0;
  const shards = split
    ? await writeReviewShards(appRoot, { only: scoped ? new Set(attention.map(row => row.entity)) : null })
    : null;
  const total = Array.isArray(entities) ? entities.length : 0;
  return {
    ...(shards ? { shards } : {}),
    ...(attention.length > 0 ? { attention } : {}),
    scope: scoped
      ? { entities: attention.length, of: total, why: 'named problems' }
      : { entities: total, of: total, why: all ? '--all' : 'no named problem, so every shard' },
  };
}

/**
 * What this plan actually seeded, counted off the plan itself.
 *
 * The same shape `smoke`'s `smokeCoverage` has, and for the same reader: a verdict that
 * disagrees with the numbers beside it is the reading both of these exist to end. Pure, so
 * the rule below is testable without a database.
 *
 * `emptied` is every entity that carries no record whatever the reason. `unfulfilled` is
 * the subset that carries none *and declared it would* — `mode: 'initial-data'` with an
 * empty `records` array is a plan that did not keep its own word, which is a different fact
 * from `mode: 'empty-state'` (the seeding governance deliberately holding a receipt-shaped
 * entity back). `danglingLinks` is the relationship half: a relation whose **source** has
 * rows and whose **target** has none, which is a seeded record carrying a foreign key
 * nothing can ever fill.
 */
export function seedCoverage(entities, relationships) {
  const entries = (Array.isArray(entities) ? entities : []).filter(entry => entry?.entity);
  const rows = entry => (Array.isArray(entry.records) ? entry.records.length : 0);
  const seeded = new Set(entries.filter(entry => rows(entry) > 0).map(entry => entry.entity));
  const empty = entries.filter(entry => rows(entry) === 0);
  // `mode` is read off the plan entry rather than guessed at, because it is the entity's own
  // declaration about whether it owes records at all. `emptyStateEntity` writes
  // `'empty-state'` for exactly the entities `fixtureModeConstraint` held back, and every
  // generated entry writes `'initial-data'`.
  const modeOf = entry => entry.mode ?? 'initial-data';
  const unfulfilled = empty.filter(entry => modeOf(entry) !== 'empty-state')
    .map(entry => entry.entity);
  const links = (Array.isArray(relationships) ? relationships : [])
    .filter(relation => relation?.sourceEntity && relation?.targetEntity);
  const covered = relation => (Array.isArray(relation.coverage) ? relation.coverage.length : 0) > 0;
  const danglingLinks = links
    .filter(relation => !covered(relation) && seeded.has(relation.sourceEntity)
      && !seeded.has(relation.targetEntity))
    .map(relation => `${relation.sourceEntity}.${relation.sourceField ?? '?'} -> ${relation.targetEntity}`);
  return {
    scope: 'plan',
    declared: entries.length,
    seeded: seeded.size,
    emptied: empty.length,
    records: entries.reduce((total, entry) => total + rows(entry), 0),
    unfulfilled,
    relationships: links.length,
    linked: links.filter(covered).length,
    danglingLinks,
  };
}

/**
 * A seeding pass that seeded nothing the plan declared, told apart from a product that
 * legitimately declares nothing to seed.
 *
 * The recorded failure: `nocode fixtures --apply` answered `status: "ok"` over a plan whose
 * four golden-flow entities were all `mode: "empty-state", records: []` and whose nine
 * relationships all carried `coverage: []`, with nine 「has no coverage (one side generated
 * no records)」 lines sitting in `unresolved`. On the delivered product that was
 * 「还没有交易」 on the transactions page and a calendar with no bill in any day cell. This
 * is `smoke.mjs`'s `zeroCoverageVerdict` in the seeding stage — a gate reporting a pass over
 * a measurement that proves it produced nothing — so it is the same shape deliberately.
 *
 * The discriminator is the plan's own declarations, not the record count alone, because two
 * different products seed zero rows into an entity:
 *
 *   - an entity that owes no initial data. A submission receipt, a strictly private record,
 *     or one the seeding governance deliberately held back (`mode: 'empty-state'` — its
 *     `reason` says so). Zero is its truth, and degrading it would tell every product with
 *     a receipt table to fabricate personal records. Its *own* outgoing relation resolving
 *     no coverage is that same emptiness travelling outward — the source has no row to link
 *     from — so it is not a finding either.
 *   - a plan whose seeded records point *at* an empty entity, or one that declared
 *     `initial-data` and wrote no record. The first ships rows carrying a foreign key
 *     nothing fills; the second is a plan that did not keep its own word. Both are
 *     contract-shape failures, and both were reading green.
 *
 * So a product may be entirely empty and still pass, and a product with fourteen seeded
 * entities fails the moment one of their relation columns points into the void.
 */
export function zeroSeedVerdict(coverage) {
  const unfulfilled = coverage?.unfulfilled ?? [];
  const dangling = coverage?.danglingLinks ?? [];
  if (unfulfilled.length === 0 && dangling.length === 0) return null;
  const said = [
    unfulfilled.length > 0
      && `${unfulfilled.length} entity(ies) declared \`initial-data\` and carry no record `
        + `(${unfulfilled.slice(0, 6).join(', ')})`,
    dangling.length > 0
      && `${dangling.length} seeded relation column(s) point at an entity with no rows to `
        + `resolve against (${dangling.slice(0, 6).join(', ')})`,
  ].filter(Boolean).join('; ');
  return {
    kind: 'seed-coverage', status: 'fail', finding: 'seed-coverage-zero',
    why: `${said}. Of ${coverage?.declared ?? 0} planned entity(ies), ${coverage?.seeded ?? 0} `
      + `hold records and ${coverage?.emptied ?? 0} hold none, and `
      + `${coverage?.linked ?? 0} of ${coverage?.relationships ?? 0} declared relationship(s) `
      + 'resolved any coverage. A seeding pass whose own plan says these records should exist '
      + 'cannot report a pass having written none of them: the surfaces that read them open '
      + 'empty, and every gate downstream then measures a product with no data in it. An '
      + 'entity that legitimately ships empty is marked `empty-state` with its reason, and is '
      + 'not counted here — check whether the seeding governance held these back for an '
      + 'audience the request did not intend, and whether the relation columns above belong to '
      + 'entities the contract expects a reader to see filled.',
    evidence: {
      declared: coverage?.declared ?? 0, seeded: coverage?.seeded ?? 0,
      emptied: coverage?.emptied ?? 0, records: coverage?.records ?? 0,
      relationships: coverage?.relationships ?? 0, linked: coverage?.linked ?? 0,
      unfulfilled, danglingLinks: dangling,
    },
  };
}

// The applied plan's own coverage, read off the file forge writes on a successful
// `--apply`. Separate from `zeroSeedVerdict` so the rule stays pure and testable without a
// disk, and read here rather than off `planFixtures`' in-memory `entities` because a
// settled `--apply` never builds that array — both paths need the same answer, and reading
// the one file both of them leave behind is how they cannot disagree about it.
async function appliedSeedCoverage(appRoot) {
  const plan = await readFile(path.join(appRoot, 'industry/fixture-plan.json'), 'utf8')
    .then(raw => JSON.parse(raw))
    .catch(() => null);
  if (!plan) return null;
  // `fixture-plan.json` holds the entries at the top level; `planning-response.json` nests
  // the same two arrays under `fixtures`. Read both shapes so this cannot be broken by
  // being handed the other file.
  const entities = plan.entities ?? plan.fixtures?.entities;
  if (!Array.isArray(entities) || entities.length === 0) return null;
  return seedCoverage(entities, plan.relationships ?? plan.fixtures?.relationships ?? []);
}

// The database half of these two commands, attached only when it has something to say.
//
// Both of them were about files on disk and nothing else, and both said so in numbers that
// read like record counts. `--review` rebuilt the plan from `industry/fixture-plan.json`,
// so a record the product had lost was still in it and the reviewer saw nothing wrong;
// `--apply --reviewed` wrote that plan back and answered `ok` / `reseeded: N`, where N
// counted *entities in a file*. Six of eight measured products, six unrelated domains, same
// reading: the documented way to put a `smoke`-deleted record back never touched
// `.data/app.sqlite`, and a reviewed value did not reach a running product either.
//
// `no-database`, `not-applicable` and `in-sync` are dropped rather than reported. The
// first is every fresh product (nothing has booted yet), the second every product on the
// platform provider (which has its own path), the third every healthy one — and a block
// that appears on all of them is a block nobody reads by the third command.
export async function seedState(appRoot, { apply = false } = {}) {
  const { reconcileSeeds } = await import('./lib/seed-replay.mjs');
  const state = await reconcileSeeds(appRoot, { apply }).catch(error => ({
    status: 'blocked',
    why: `the seed reconciliation threw: ${String(error?.message ?? error).slice(0, 300)}`,
  }));
  return ['no-database', 'not-applicable', 'in-sync'].includes(state.status) ? null : state;
}

// Apply what is on disk, rather than regenerating it. `fixtures --apply` re-plans first,
// which would overwrite a reviewed file with the deterministic one — the review would
// silently do nothing, which is the worst of the three possible outcomes.
export async function applyReviewedFixtures(root, { onProgress } = {}) {
  const appRoot = resolveAppRoot(root);
  const planPath = path.join(appRoot, 'industry/planning-response.json');
  const shardDirPath = path.join(appRoot, REVIEW_SHARD_DIR);
  let reviewed = await readFile(planPath, 'utf8').then(raw => JSON.parse(raw)).catch(() => null);
  // A successful apply consumes the plan: `forge fixtures --apply` ends with
  // `rm(industry/planning-response.json, {force: true})`. So this command used to work
  // exactly once. A recorded run applied a reviewed plan, noticed one bad value in one
  // shard, fixed it, ran the identical command again and got
  // `blocked: no readable planning-response.json` -- with the recovery advice pointing at
  // `--review`, which re-plans *and rewrites every shard from the deterministic plan*,
  // discarding the twelve files the run had just spent 90 seconds authoring. Facing that,
  // the run abandoned the reviewed path and hand-edited `industry/fixture-plan.json`
  // directly for the rest of the session, so every later record change -- a whole added
  // account, four relation links, four reassigned owners -- skipped `reviewProblems`
  // entirely. The validation this command exists to perform was switched off by its own
  // success.
  //
  // The shards are the review. Re-planning rebuilds only the deterministic base (it writes
  // the plan file and touches nothing under `industry/fixture-review/`), and the merge
  // below then lays the reviewer's values back over it -- positionally, and validated
  // against the contract exactly as on the first pass. With no shards and no plan there is
  // genuinely nothing to apply, and that still blocks.
  if (!reviewed) {
    const shardsOnDisk = await readdir(shardDirPath)
      .then(names => names.filter(name => name.endsWith('.json')))
      .catch(() => []);
    if (shardsOnDisk.length === 0) {
      return {
        status: 'blocked',
        stage: 'review',
        detail: `no readable ${planPath} and no reviewed shards under ${shardDirPath}. Run `
          + '`nocode fixtures <root> --review` first: it writes the plan this command applies.',
      };
    }
    onProgress?.(`plan already consumed by a previous apply; rebuilding it under ${shardsOnDisk.length} reviewed shard(s)`);
    const replanned = await planFixtures(root, { onProgress });
    // `not-required` is the settled case, and it is the usual one here: the shards exist
    // because a review already ran, and the apply that consumed the plan is what settled
    // every entity. Re-planning has nothing to say about a product that is already seeded,
    // so the base comes from the plan on disk instead of from a refusal.
    if (replanned.status === 'not-required') {
      const base = await reviewBaseFromAppliedPlan(appRoot);
      if (base) {
        await writeFile(planPath, JSON.stringify(base, null, 2));
        // 基线跟着这份重建的底稿走：此路径上评审的载体是分片，底稿只是被覆盖的那一层。
        await writeReviewBaseline(appRoot, base);
      }
    } else if (replanned.status !== 'planned') {
      return replanned;
    }
    reviewed = await readFile(planPath, 'utf8').then(raw => JSON.parse(raw)).catch(() => null);
    if (!reviewed) {
      return {
        status: 'blocked',
        stage: 'review',
        detail: `re-planning did not write ${planPath}, so the reviewed shards have no base to merge onto.`,
      };
    }
  }
  // Shards win when they exist: `--review --split` leaves the plan as the deterministic
  // base and the edits in the shard files, so reading only the plan would apply the
  // unreviewed version and report success.
  const shardFiles = await readdir(shardDirPath).then(names => names.filter(name => name.endsWith('.json'))).catch(() => []);
  let plan = reviewed;
  let mergeNote = null;
  if (shardFiles.length > 0) {
    onProgress?.(`merging ${shardFiles.length} reviewed shard(s)`);
    const contractForMerge = extractContract(await readFile(path.join(appRoot, 'client/src/contract.ts'), 'utf8'));
    const shards = await Promise.all(shardFiles.map(name =>
      readFile(path.join(shardDirPath, name), 'utf8').then(raw => JSON.parse(raw))));
    const { merged, problems: mergeProblems, renamed } = mergeReviewShards(reviewed, shards, contractForMerge);
    if (mergeProblems.length > 0) return { status: 'blocked', stage: 'review-merge', problems: mergeProblems };
    // Before the shards win: did somebody edit the plan, and would this throw that away?
    // 只在能读到基线记录时问:比的是「底稿相对 `--review` 写下的那份改了哪几格」,而不是
    // 「底稿和分片差哪几格」—— 后者把每一处分片评审都读成底稿编辑。没有基线记录(老运行根、
    // 写不进去的目录)就不拦:「不知道底稿有没有被改」不是「底稿被改了」。
    const baselineEntities = await readReviewBaselineEntities(appRoot);
    if (baselineEntities && !await reviewIsUnchanged(appRoot, reviewed)) {
      const discarded = discardedPlanEdits(reviewed, merged, baselineEntities);
      if (discarded.length > 0) {
        return {
          status: 'blocked',
          stage: 'review-carrier',
          detail: `${planPath} carries ${discarded.length} edit(s) that the ${shardFiles.length} `
            + `shard(s) under ${shardDirPath} would overwrite. A split review is carried by the `
            + 'shards — the merge lets them win — so applying now would seed the shard values and '
            + 'report `ok`, which is the same result as not having made these edits at all.',
          discarded: discarded.slice(0, 20),
          ...(discarded.length > 20 ? { andMore: discarded.length - 20 } : {}),
          decide: 'Make the same edits in `industry/fixture-review/<Entity>.json` and run this '
            + 'again, or delete that directory to review the plan alone. Both are one lap; '
            + 'applying over them was two.',
        };
      }
    }
    plan = merged;
    mergeNote = { shards: shardFiles.length, relinked: renamed };
  }
  // 这一轮到底有没有人改过东西。基线是 `--review` 落盘时记的那份；合并完分片再比，因为
  // `--review --split` 把编辑放在分片里，只比底稿会把「改过」读成「没改」。
  const reviewUnchanged = await reviewIsUnchanged(appRoot, plan);

  onProgress?.('validating the reviewed plan against the contract');
  const requestRun = await runForge(['fixtures', root]);
  const request = parseForgeJson(requestRun.stdout);
  // `not-required` is not a refusal here, it is the settled product: every entity already
  // has records, which is the normal state of anything being reviewed *after* an apply.
  // Blocking on it made this command's own recovery path unreachable — the run that met it
  // stopped using the reviewed path at all and edited the plan file directly for the rest
  // of the session, which is the one way to change these records with nothing checking them.
  if (!request || !['authoring-required', 'not-required'].includes(request.status)) {
    return { status: 'blocked', stage: 'forge-fixtures-request', detail: request?.detail ?? request ?? requestRun.stderr.slice(0, 2000) };
  }
  const contractSource = await readFile(path.join(appRoot, 'client/src/contract.ts'), 'utf8');
  const contract = extractContract(contractSource);
  // 审校是第五个写入口：分片里可以写任何已声明的键，而读时计算的列也是已声明的。摘掉的
  // 理由和 `planFixtures` 那一遍相同，在 `reviewIsUnchanged` 之后做，免得把「只填了派生列」
  // 的一轮审校误判成没动过。
  const definitionForSkip = await readFile(path.join(appRoot, 'industry/final-app-definition.json'), 'utf8')
    .then(raw => JSON.parse(raw))
    .catch(() => null);
  // 作用域维度列跟主字段、状态列一样留住 —— 理由与 `planFixtures` 那一遍逐字相同:它决定
  // 谁读得到这一行,而运行时只在真实创建时盖它,种子行等不到那一次。
  const reviewedFields = new Map((contract?.entities ?? []).map(entity => [entity.name, entity.fields ?? []]));
  const derivedSkipped = stripSeedDerivedValues(plan.fixtures?.entities ?? [],
    seedSkippedColumns(definitionForSkip, contract),
    entry => [entry.identityField, entry.stateField,
      scopeDimensionField(reviewedFields.get(entry.entity) ?? [])?.name]);
  if (derivedSkipped.length > 0) {
    onProgress?.(`${derivedSkipped.length} read-time column(s) dropped from the reviewed plan — `
      + `the runtime computes them: ${derivedSkipped.join(', ')}`);
  }
  // `reviewProblems` walks the *request*, so a settled product handed straight to it would
  // validate nothing and report a clean pass over a plan nobody read — the silent version
  // of the block above, and worse. The settled case is validated against the plan's own
  // entities: identical checks, asked about what is on disk rather than about what forge
  // is still waiting for.
  const validationRequest = request.status === 'authoring-required'
    ? request
    : settledValidationRequest(plan);
  const problems = reviewProblems(plan, validationRequest, contract);
  if (problems.length > 0) {
    return {
      status: 'blocked',
      stage: 'review-validation',
      problems: problems.slice(0, 40),
      ...(problems.length > 40 ? { omitted: problems.length - 40 } : {}),
      // Not "edit planning-response.json": with shards on disk the carrier check refuses a
      // plan edit, and a plain `--apply` regenerates the plan and discards it. Measured
      // (2026-09-08): a run followed the old sentence through both of those doors before
      // writing the one file that works — the entity's own shard.
      decide: 'The review may change what a value *says*; it may not change what the contract '
        + 'declares. Fix them in the shard for that entity — `industry/fixture-review/<Entity>.json`, '
        + 'written by `--review --split` or, for an entity it did not write, by you: every record, '
        + 'in plan order, every declared state present on at least one row — and run this again. '
        + 'Do not edit `industry/planning-response.json`: with shards present the merge refuses the '
        + 'edit, and a plain `--apply` regenerates the plan and discards it. '
        + '`nocode fixtures <root> --apply` regenerates the deterministic plan and starts over.',
    };
  }
  const fieldsByEntity = new Map((contract.entities ?? []).map(entity => [entity.name, entity.fields]));
  // 见 `reconcileFilteredRollups`。只在**审校一字未改**（`reviewUnchanged`）时跑：那份计划
  // 还是确定性基线，状态列是生成器轮转出来的，重述它是在补生成器自己的账。审校改过的状态
  // 是决定 —— 实测一份把 18 笔贷款的状态、时间戳与罚金逐条对齐的审校，被这一步翻回 10 行
  // 「已批准」，于是待处理的合同带着放款时间、已批准的合同带着结清时间进了库；
  // 一个只有一笔待处理贷款的客户，累计借款本金就该是 0。
  for (const line of reviewUnchanged ? reconcileFilteredRollups(plan.fixtures.entities,
    await rollupFieldsFor(appRoot) ?? fieldsByEntity) : []) {
    onProgress?.(`${line.parent}.${line.column}: ${line.restated} row(s) of ${line.child}.`
      + `${line.field} restated so every parent has both a counted (${line.passing}) and an `
      + `excluded (${line.failing}) line`);
  }
  for (const line of stampTransitionTimestamps(plan.fixtures.entities, await stateMachinesFor(appRoot))) {
    onProgress?.(`${line.entity}.${line.stateField}: ${line.stamped} transition timestamp(s) stamped on `
      + 'rows whose state was restated');
  }
  const { fixtureQualityProblems, reviewBlockingQualityProblems } = await import('./fixture-quality.mjs');
  const quality = await fixtureQualityProblems(plan.fixtures.entities, fieldsByEntity,
    { locale: contract?.locale ?? null });
  // The one quality defect a *reviewed* plan may not carry into the database. Which one,
  // and why only that one, is `reviewBlockingQualityProblems`' own note.
  //
  // Measured on a 49-entity 养老 console: `--apply --reviewed` reported 148 of these under
  // `qualityProblems`, answered `ok`, seeded them, and the run only stopped at `verify`
  // — 「性别1」/「身份证号1」/「疾病情况1」 down every Resident row, one whole pipeline lap
  // and seven minutes later, with the same sentences the apply had already printed. The
  // gate's verdict does not change by being read here; only when.
  const labelEchoes = reviewBlockingQualityProblems(quality.problems);
  if (labelEchoes.length > 0) {
    return {
      status: 'blocked',
      stage: 'review-quality',
      problems: labelEchoes.slice(0, 40),
      ...(labelEchoes.length > 40 ? { omitted: labelEchoes.length - 40 } : {}),
      decide: 'Each of these cells holds the name of the column it sits in, which is what a '
        + 'review writes when it has nothing to say about that field. Write what the business '
        + `would hold there — 性别 is 男/女, 定位信息 is a place — or, where nothing is `
        + `knowable, ${UNRESOLVED_TEXT_ZH} / ${UNRESOLVED_TEXT_EN}, which every later check `
        + 'reads as an honest blank rather than as a fact. Edit '
        + 'industry/planning-response.json (or the shards under industry/fixture-review/) and '
        + 'run this again. The `fixtures` gate fails the same cells at `verify`, so applying '
        + 'them costs a lap rather than skipping one.',
    };
  }
  // Written back before the apply reads the file: the reviewer edits records, and the
  // cross-reference that names them follows on its own.
  const relationships = recoverRelationshipCoverage(plan, contract);
  const written = { ...plan, fixtures: { ...plan.fixtures, relationships } };
  await writeFile(planPath, JSON.stringify(written, null, 2));
  // The baseline follows the write. Without this, a blocked apply leaves a plan holding
  // the merged shard values against a baseline from the last `--review`, and the next run
  // reads that as a hand edit — the carrier check above would then refuse every retry of
  // a review the reviewer is in the middle of. The plan is only "edited" when something
  // other than this command wrote it.
  await writeReviewBaseline(appRoot, written);
  const applied = await applyFixtures(root, { onProgress });
  // Recomputed, not preserved: a reviewer who filled a column is why this pass exists.
  const projection = applied.status === 'ok' ? await narrowEmptyColumns(appRoot) : null;
  // The plan is on disk; carry it into the records. On a product that has never booted
  // this is a no-op the reader never sees, and on a seeded one it is the whole point of
  // the command: the reviewed values, and any record the product has lost since, land in
  // the database a running `preview` is already serving.
  const replay = applied.status === 'ok' ? await seedState(appRoot, { apply: true }) : null;
  if (replay) onProgress?.(`seed replay: ${replay.status}`);
  return {
    // `ok` over a database that is still missing rows the plan declares is the sentence
    // this whole path exists to stop printing.
    status: replay?.status === 'incomplete'
      ? 'incomplete'
      : applied.status === 'ok' ? 'ok' : applied.status,
    reviewed: true,
    ...(derivedSkipped.length > 0 ? { derivedSkipped } : {}),
    ...(reviewUnchanged
      ? {
        reviewUnchanged: {
          detail: '这份计划和 `--review` 写出来的逐字节一致——记录一条都没改过，所以这一轮 '
            + '`--apply --reviewed` 做的事和直接 `--apply` 完全相同。',
          ...(quality.problems.length > 0
            ? {
              stillOnThePage: `${quality.problems.length} 条 fixture 质量问题原样进了数据库，`
                + '其中的占位文案会一字不差地印在页面上——见 `qualityProblems`。',
            }
            : {}),
          decide: '认可这些值就忽略这条：静态门看的是契约、不是文案，没有别的东西会告诉你它们'
            + '没被读过。要改的话，编辑 `industry/planning-response.json`（或 '
            + '`industry/fixture-review/` 下的分片）再跑一次同样的命令。',
        },
      }
      : {}),
    ...(replay ? { seedReplay: replay } : {}),
    ...(projection ? { surfaceProjection: projection } : {}),
    ...(mergeNote ? { merged: mergeNote } : {}),
    ...(quality.problems.length > 0 ? { qualityProblems: quality.problems } : {}),
    applied,
    // Said out loud, because the file is gone and the next reader will not guess why.
    //
    // `forge fixtures --apply` ends by removing `industry/planning-response.json`, so a
    // successful apply deletes the very file the reviewer was told to edit in place. A
    // measured run applied a reviewed plan, then went to correct one notification's
    // recipient in that file and got `File not found` -- with nothing anywhere saying the
    // plan had been consumed or that the values still exist. It gave up on the correction.
    // The records are not lost (they are seeded, and `--review` rebuilds the plan from
    // `industry/fixture-plan.json`, which holds what was applied), but silence about a
    // file this flow just told someone to edit reads as data loss.
    ...(applied.status === 'ok'
      ? {
        planConsumed: `industry/planning-response.json was consumed by the apply and is `
          + `gone from disk. The values are seeded and recoverable: \`nocode fixtures ${root} `
          + '--review` rebuilds the plan from the records that landed, so a further '
          + 'correction is edit-then-`--apply --reviewed` again, not a re-review from the '
          + 'deterministic base.',
      }
      : {}),
  };
}

// Marks an entry this function wrote, so a later run can recompute its own decisions
// without re-deciding anybody else's. Without it the narrowing is sticky in the one
// direction that matters: a reviewer fills the values `--review` exists to fill, and the
// column stays hidden because a previous run hid it.
//
// `basedOn` carries the entry this one narrowed *further*, because by the time this runs
// there is usually already an entry on disk and it is not a human's: `open-shell.mjs`
// writes forge's computed `providerDeadColumnProjection` there during scaffold. Treating
// every untagged entry as authored and stepping around it left `client-list` keeping an
// empty 目标 column on the measured run -- the one surface of twelve that needed both
// narrowings at once. Keeping the original inside means a recompute can start from the
// same place this run did rather than from its own output, which only ever shrinks.
const NARROWED_BY = 'nocode-fixtures';

// Which columns the seeded product can actually show, written after seeding because that
// is when it is known.
//
// forge's own narrowing (`providerDeadColumnProjection`) covers one cause -- a field the
// local provider strips -- and computes it from the contract alone. The second cause is
// only visible from the records: the vocabulary answers the field shapes that recur across
// industries and deliberately declines the generic ones, so a 分类 / 目标 / 份量 column on a
// derive-authored domain is empty on every row and renders a heading with a dash under it.
// `fixture-integrity` reports exactly that ("column no record fills") and names this file as
// one of its two repairs; nobody was writing it, because in forge's flow the authoring batch
// does and this skill is the flow that has no authoring batch.
//
// Measured on this repo's fitness run: 12 such columns across 8 surfaces. The gate's own
// calibration is 3 of 42 declared columns over four *pack-covered* products -- a pack carries
// its industry's vocabulary and a derive-authored domain carries none, so the same gate fires
// several times as often on exactly the path this skill exists to serve.
//
// Narrowing, not filling: the honest alternative is inventing a 目标 for somebody's training
// plan, which `value-vocabulary.mjs` refuses for reasons this has no business overruling. The
// field keeps its place on the create and edit forms and on the record's own detail; what it
// loses is a promise the list cannot keep.
//
// Three guardrails, all mirrored from `surface-projection.mjs` rather than re-decided: a
// surface never loses the column it is identified by, a surface is never emptied, and a
// narrowing may only choose among the columns the View already declared. The provider's own
// dead columns are subtracted here too -- `surfaceProjectionFor` lets an authored entry win
// over the computed one per View, so an entry that kept a stripped column would put it back.
// The surfaces whose `columns` really are a list projection. Everything else either
// collects values (`Form`) or prints the entity whole (`Detail`), and a column no seed
// fills is not a defect on either.
const NARROWABLE_KINDS = new Set(['List', 'Gallery', 'Attachments', 'Board', 'Calendar', 'Timeline']);

export async function narrowEmptyColumns(appRoot) {
  const {
    SURFACE_PROJECTION_PATH, declaredColumns, identifyingColumn, isComputedNarrowing,
    providerStripsField,
  } = await import(path.join((await assetPaths()).scripts, 'surface-projection.mjs'));
  const read = async file => readFile(path.join(appRoot, file), 'utf8')
    .then(raw => JSON.parse(raw))
    .catch(() => null);
  const definition = await read('industry/final-app-definition.json');
  const plan = await read('industry/fixture-plan.json');
  if (!definition || !plan) return null;

  const filledByEntity = new Map();
  for (const entry of plan.entities ?? []) {
    if (entry?.mode !== 'initial-data') continue;
    const filled = new Set();
    for (const record of entry.records ?? []) {
      for (const [name, value] of Object.entries(record ?? {})) {
        if (value === undefined || value === null) continue;
        if (typeof value === 'string' && value.trim() === '') continue;
        if (Array.isArray(value) && value.length === 0) continue;
        filled.add(name);
      }
    }
    filledByEntity.set(entry.entity, filled);
  }

  const fieldsOf = new Map((definition?.app?.entities ?? []).map(entity => [
    entity?.name,
    new Map((entity?.fields ?? []).map(field => [field?.name, field])),
  ]));
  const onDisk = (await read(SURFACE_PROJECTION_PATH))?.surfaces ?? {};
  // What each surface said before this function last touched it: its own entry unwrapped,
  // anybody else's as it stands. Every run narrows this, never its own previous answer.
  const upstream = Object.fromEntries(Object.entries(onDisk)
    .map(([viewId, entry]) => [viewId, entry?.by === NARROWED_BY ? entry.basedOn ?? null : entry])
    .filter(([, entry]) => entry));
  const surfaces = { ...upstream };
  const narrowed = [];
  const restoredColumns = [];
  for (const view of definition?.app?.views ?? []) {
    // An entity the plan left `empty-state` has no records to read a column against, and its
    // surface is empty by decision rather than by accident. Narrowing it would drop every
    // column on the strength of no evidence at all.
    const filled = filledByEntity.get(view?.entity);
    if (!filled) continue;
    // 只窄列表。这条限制这个函数上面已经写了两遍 ——「字段在创建/编辑表单和记录自己的
    // 详情上原样保留，失去的只是列表给不出的那个承诺」—— 但循环跑的是每一个 View,
    // 于是它自己写下的那条约定被自己违反了,而且不出声。
    //
    // 实测(产品管理系统,11 字段):一次全新生成里 `product-form` 的 columns 从 11 条被
    // 削到 8 条、`product-detail` 从 12 条削到 9 条,理由写着「没有种子记录带
    // description、hepsiburada、trendyol」—— 对一张让人往里*输入*的表单来说,这个理由
    // 不成立:那三个字段本来就是等着被填的。后果是作者声明的字段顺序被截断,产品描述
    // 从第 4 位掉到第 9 位,而每一道静态门全绿。
    //
    // 用 `canonicalKindFor` 而不是在这里重新判形状:同一个仓库里已经有一个分类器,再写
    // 一个就是让渲染步骤和审计步骤读两套键 —— 那正是那个函数的注释记着的上一次事故。
    const kind = canonicalKindFor(view, definition);
    if (kind === 'Form' || kind === 'Detail') continue;
    // A form is not a list projection, and neither is a detail page.
    //
    // This loop's whole argument -- "a generated summary table should not devote a whole
    // column to a fact absent from every generated row" -- is about a *table*. A `Form`
    // draws controls a person fills in, so a column no seeded record carries is precisely
    // the one the form exists to collect; a `Detail` prints every field the entity
    // declares and reads `columns` for nothing at all.
    //
    // It ran over both anyway, because the loop asks only whether the entity has records.
    // Measured on a product-management console whose `product-form` declared the eleven
    // fields the request spells out in order: `fixtures --apply` reported 「1 list surface
    // narrowed」 and took `description`, `hepsiburada` and `trendyol` off it -- three
    // fields the request names explicitly -- leaving `client/src/contract.ts` claiming a
    // create form of eight. Nothing rendered wrong that day only because `CreateFormView`
    // ignores `columns` and projects the entity; the contract was still lying, and the
    // moment a surface honours the declaration the fields go with it.
    if (!NARROWABLE_KINDS.has(canonicalKindFor(view, definition))) continue;
    const prior = upstream[view.id] ?? null;
    // A narrowing narrows what the surface currently shows, which is the prior entry's
    // choice where there is one. Starting from the declared set instead would hand back a
    // column a *person* took away.
    //
    // A prediction is not that. `providerDeadColumnProjection` and `unfillableColumnProjection`
    // both run before anything is seeded and both answer "no row will carry this" from the
    // contract alone; the plan on disk is the same question answered from the records, and it
    // outranks a guess about them. Untagged entries were being read as decisions, so a column
    // the guess dropped and a `--review` pass then filled stayed off the page: measured on a
    // delivered fitness console, **17 columns across 9 surfaces** -- 分类 / 肌肉群 / 器械 on
    // the exercise library, 引用语 and 结果摘要 on the testimonials, 正文 and 回复 on the
    // message inbox -- every value present in the database, every column absent from the page,
    // and no gate anywhere reporting it. `isComputedNarrowing` is the tag those two now carry;
    // an authored entry has none and keeps its floor.
    //
    // The provider's own rule is re-applied below whatever the base is, so widening here can
    // never hand back a column the provider strips.
    const declared = declaredColumns(view);
    const supersedable = !prior || isComputedNarrowing(prior);
    const base = !supersedable && Array.isArray(prior?.columns) && prior.columns.length > 0
      ? prior.columns.filter(name => declared.includes(name))
      : declared;
    if (base.length === 0) continue;
    const identity = identifyingColumn(view);
    const fields = fieldsOf.get(view.entity);
    // 「生成的空列不该占一整列」这段论证连同 `generated` 一起去掉了 —— 它服务的是上面那条
    // 已经删掉的原因。导入数据从来不受这条约束(用户真实文件的表头,生成器无权抹掉),
    // 而现在生成数据也一样:两者的空列都留在页面上。
    const computed = name => {
      const field = fields?.get(name);
      return field?.derived === true || Boolean(field?.rollup) || Boolean(field?.formula);
    };
    // A column this generator *declined* to fill is not a column the business left empty.
    //
    // The rule above reads an unfilled column as "a fact absent from every generated row",
    // and for an ordinary column that is true. For a locator or an unrequired document it
    // is not: `isUninventable` says the generator refused to fabricate a value, so the
    // emptiness is this pipeline's property and not the product's, and taking the column
    // away hides the control instead of the absence -- the field stays on the create and
    // edit forms, and the page no longer has anywhere to show what somebody uploads there.
    //
    // Measured on a delivered brand site: `audio` off the song list, `watchUrl` off the
    // video page and `profileUrl` off the platform page -- the download, the embedded
    // player and the outbound links, which were the three things the request asked for.
    // The product decision this restores is the one already recorded on the other side of
    // this pair (`fixture-integrity.mjs`: 「列上去，内容为空就为空」, the column stays).
    // 「列上去，内容为空就为空」—— 用户 2026-09-01 的产品决定,现在整条生效。
    //
    // 这个过滤器原先是两个或起来的原因:provider 存不下这一列,**或者**生成器没给它填过值。
    // 第二个原因正是那条决定否掉的东西。用户的原话是「藏列比空列丢的信息更多」:标题带一个
    // 空格子说的是「这个事实还没人写」,整列消失说的是「这个产品不记这件事」—— 而创建表单
    // 仍然在收它,两句话对不上。
    //
    // 这条决定此前只落实了一半:上面那句 `!isUninventable(...)` 就是它,只覆盖定位符与
    // 非必填文档。实测代价是一份产品的「服务指导」整列从服务列表消失,而 `domainSignature`
    // 仍逐字写着它、28 道静态门全绿 —— 补上 12 条种子之后列才回来。现在两种情况一视同仁。
    //
    // 留下的只有 provider 那一条:那不是「空」,是这一列的值过不了存储边界(`email` / `phone`
    // / `sensitive` 无条件不入库),页面上永远不可能有东西。forge 自己的
    // `providerDeadColumnProjection` 也在算同一件事,这里重算一遍是为了不把它的结论顶掉。
    const dead = base.filter(name => name !== identity
      && !computed(name)
      && !isUninventable(fields?.get(name))
      && providerStripsField(fields?.get(name)));
    const kept = base.filter(name => !dead.includes(name));
    if (kept.length === 0) continue;
    // What this run gives back that the entry on disk was hiding. Reported rather than done
    // quietly: a column reappearing on a delivered page is a change to the product, and the
    // reason it is safe -- a seeded record carries it -- belongs beside it.
    const restored = Array.isArray(prior?.columns)
      ? kept.filter(name => !prior.columns.includes(name))
      : [];
    if (dead.length === 0 && restored.length === 0) continue;
    surfaces[view.id] = {
      by: NARROWED_BY,
      columns: kept,
      reason: [
        dead.length > 0
          ? `no seeded record carries ${dead.join(', ')}, so the column would render a heading `
            + 'and a dash on every row; the value is not one this generator can invent truthfully, '
            + 'and the field stays on the create and edit forms.'
          : null,
        restored.length > 0
          ? `${restored.join(', ')} was predicted unfillable before seeding and the seeded records `
            + 'carry it, so the surface shows it again — the plan on disk outranks a prediction '
            + 'about the plan.'
          : null,
      ].filter(Boolean).join(' '),
      ...(prior ? { basedOn: prior } : {}),
    };
    if (dead.length > 0) narrowed.push({ view: view.id, dropped: dead });
    if (restored.length > 0) restoredColumns.push({ view: view.id, restored });
  }
  const changed = JSON.stringify(surfaces) !== JSON.stringify(onDisk);
  if (!changed) return null;
  // 空的 `surfaces` 只有在磁盘上也是空的时候才等于「什么都没发生」。
  //
  // 磁盘上有条目、而这一轮认为一列都不该摘,恰恰是**必须写下去**的那一次:`upstream` 会把
  // 这个函数自己上一轮的条目拆回它的 `basedOn`(通常没有,于是整条被滤掉),于是 `surfaces`
  // 空、`prior` 空、`dead` 与 `restored` 都空、循环 `continue`,最后在这里返回 null ——
  // 而 `contract.ts` 上一轮已经被改窄了,没有人再去撤销它。**一个只收不放的棘轮:**
  // 一列一旦被摘掉,后来把它填满也回不来。
  //
  // 实测(订单认领台,两步):清空 `claimedBy` → 投影摘掉它、契约变 5 列;把 12 行全部填回 →
  // 投影仍 5 列、契约仍 5 列,而 `fixture-plan.json` 12/12 行有值、
  // `final-app-definition.json` 仍声明 6 列。`--review` 这一整步的意义就是把值填上,
  // 填上之后列却回不来。
  if (Object.keys(surfaces).length === 0 && Object.keys(onDisk).length === 0) return null;
  await writeFile(
    path.join(appRoot, SURFACE_PROJECTION_PATH),
    `${JSON.stringify({ schemaVersion: 1, surfaces }, null, 2)}\n`,
  );
  const rendered = await applyProjectionToContract(appRoot, surfaces, definition, new Set(Object.keys(onDisk)));
  return {
    file: SURFACE_PROJECTION_PATH,
    narrowed,
    ...(restoredColumns.length > 0 ? { restored: restoredColumns } : {}),
    rendered,
    note: 'Columns no seeded record fills were dropped from these list surfaces. The fields are '
      + 'unchanged on the create and edit forms; `--review` is the pass that gives them real '
      + 'values, and a reviewed apply recomputes this file rather than keeping a column hidden '
      + 'after somebody filled it.'
      + (restoredColumns.length > 0
        ? ' Columns under `restored` are the other direction: a pre-seed prediction dropped them, '
          + 'the seeded records carry them, so they are back on the page.'
        : ''),
  };
}

// The half of the narrowing that reaches a reader.
//
// `industry/surface-projection.json` is the file the gate names, and on its own it changes
// nothing anybody sees. `open-shell.mjs` is what bakes a projection into
// `client/src/contract.ts`, whose `columns` is the array `entity-list-view.tsx` renders --
// and it runs during `forge scaffold`, which is *before* this skill has a seed plan to read
// a dead column against. So the write above lands after the only reader of that file has
// already run, and the product keeps drawing the column while the projection says it does
// not.
//
// That is not a cosmetic gap. Browser QA builds its expected projection from this same file
// (`viewFieldNames(view, surfaceProjection)` in `browser-qa-collector.mjs`) and compares it
// against what the page renders, so a narrowing that reaches one and not the other turns
// every dropped column into `<view> has unexpected visible fields:<name>` -- 8 of them
// across two bench lanes, all of them the narrowing arguing with itself, none of them a
// defect in the page. The narrowing has to reach the same `columns` the shell would have
// written, or not be written at all.
//
// Deliberately not `domainSignature`: forge's own projection path leaves the dropped column
// in that string, and a signature that disagrees with forge's for the same contract is a
// second answer to a question this file has no reason to re-decide.
//
// An app root with no `client/src/contract.ts` is the unit-test shape and the pre-scaffold
// shape, not a failure -- reported as `null` rather than passed over in silence, because
// "the file was not there" and "the columns were rewritten" must not read the same.
//
// Projected from the *declared* set in `industry/final-app-definition.json`, not from what
// `contract.ts` happens to hold. The two differ by exactly the narrowing `open-shell.mjs`
// baked in at scaffold, so reading the narrowed list back made this function able to take a
// column away and never able to give one back -- and giving one back is half of what a
// reviewed apply is for. `[...columns, ...cardFields]` is the shell's own construction,
// mirrored rather than re-decided: `columnsDropped` is keyed on `declaredColumns`, which
// never names a card field, so a card field is subtracted by neither side and appears here
// exactly as the shell would have written it.
async function applyProjectionToContract(appRoot, surfaces, definition, onDiskHadEntry = new Set()) {
  const file = 'client/src/contract.ts';
  let source;
  try {
    source = await readFile(path.join(appRoot, file), 'utf8');
  } catch {
    return null;
  }
  const { extractContract } = await import('./render-app.mjs');
  let contract;
  try {
    contract = extractContract(source);
  } catch (error) {
    return { file, applied: [], why: String(error?.message ?? error) };
  }
  const { declaredColumns } = await import(
    path.join((await assetPaths()).scripts, 'surface-projection.mjs'));
  const declaredById = new Map((definition?.app?.views ?? [])
    .filter(view => view?.id)
    .map(view => [view.id, [
      ...(Array.isArray(view.columns) ? view.columns : []),
      ...(Array.isArray(view.cardFields) ? view.cardFields : []),
    ].filter(item => typeof item === 'string')]));
  const droppedById = new Map((definition?.app?.views ?? [])
    .filter(view => view?.id && Array.isArray(surfaces[view.id]?.columns))
    .map(view => [view.id, new Set(
      declaredColumns(view).filter(name => !surfaces[view.id].columns.includes(name)),
    )]));
  const applied = [];
  for (const view of contract.views ?? []) {
    const columns = surfaces[view?.id]?.columns;
    // 条目**缺席**不等于「这一页不用管」。上一轮摘过、这一轮认为一列都不该摘时,这里就是
    // 唯一能把列还给契约的地方 —— 跳过它,契约就停在上一轮的窄版本上(见 `narrowEmptyColumns`
    // 末尾那段关于棘轮的注释)。缺席时按定义声明的整套列还原,`dropped` 自然为空。
    const absent = !Array.isArray(columns) || columns.length === 0;
    if (absent && !onDiskHadEntry.has(view?.id)) continue;
    if (!Array.isArray(view.columns)) continue;
    // Only among what this View declares upstream. A projection naming a column the
    // contract does not have is somebody else's entry read wrong, and inventing one here
    // would fail browser QA's `has unexpected visible fields` on the very next pass.
    const shell = declaredById.get(view.id);
    if (!Array.isArray(shell) || shell.length === 0) continue;
    const dropped = droppedById.get(view.id) ?? new Set();
    const kept = shell.filter(name => !dropped.has(name));
    if (kept.length === 0) continue;
    if (kept.length === view.columns.length && kept.every((name, at) => name === view.columns[at])) continue;
    applied.push({
      view: view.id,
      columns: kept,
      dropped: [...dropped],
      ...(kept.some(name => !view.columns.includes(name))
        ? { restored: kept.filter(name => !view.columns.includes(name)) }
        : {}),
    });
    view.columns = kept;
  }
  if (applied.length === 0) return { file, applied };
  // The literal is `JSON.stringify(contract, null, 2)` and round-trips byte-identically,
  // verified against a generated app before this was written -- so the diff is the columns
  // and nothing else.
  const match = source.match(/(AppContract\s*=\s*)([\s\S]*?\n\})(\s*as const;)/u);
  if (!match) return { file, applied: [], why: 'RENDER_APP_CONTRACT_UNREADABLE' };
  await writeFile(
    path.join(appRoot, file),
    source.slice(0, match.index) + match[1] + JSON.stringify(contract, null, 2) + match[3]
      + source.slice(match.index + match[0].length),
  );
  return { file, applied };
}

// 「X repeats one record」被拒时，把这一行数字是怎么来的算出来。
//
// 这条拒绝的官方修法是「vary what the record is about」，而记录数不是评审能改的东西 ——
// `recordCountFor` 的最后一步是 `Math.max(needed, seedFloorFor(...))`：状态覆盖要几行是
// 下限，供给算出来的诚实答案只能把它往上抬、抬不下来。所以当一个实体的状态数超过它能凑出
// 的不同行数时，这个函数产出的计划必被 validator 拒，而评审里改多少遍值都不会变 —— 一次
// HR 运行为它付了四轮 review→改→apply、跨三次 redomain，每一轮拿回来的都是同样的行数。
//
// 这里不替谁做决定：三条约束（状态覆盖、供给、不许重复行）打架时该让哪一条让步是产品决定。
// 它只把账目摊开 —— 哪个字段能给几个不同值、状态覆盖要几行、于是差在哪里 —— 这样读的人
// 一眼看到这不是评审能解的问题，不必再写一遍探针去问同样的话。
// 导出给本包的测试：接线在 `applyFixtures` 里，但账目本身是这个函数算的，
// 断言「函数在文件里」证明不了它算得对。
export async function repeatSupplyLedger(root, detail) {
  const named = /(?:FIXTURE_PLAN_INVALID:\s*)?([A-Za-z_][\w]*)\s+repeats one record/u.exec(String(detail ?? ''));
  if (!named) return null;
  const entity = named[1];
  try {
    const appRoot = resolveAppRoot(root);
    const read = async file => JSON.parse(await readFile(path.join(appRoot, file), 'utf8'));
    const [definition, plan] = await Promise.all([
      read('industry/final-app-definition.json').catch(() => null),
      read('industry/fixture-plan.json').catch(() => null),
    ]);
    const declared = (definition?.app?.entities ?? []).find(item => item?.name === entity);
    const entry = (plan?.entities ?? []).find(item => item?.entity === entity);
    const fields = Array.isArray(declared?.fields) ? declared.fields : [];
    if (fields.length === 0) return null;
    const pending = {
      entity,
      label: declared?.label ?? entity,
      identityField: entry?.identityField ?? declared?.primaryField ?? null,
      stateField: entry?.stateField ?? null,
    };
    const rows = Array.isArray(entry?.records) ? entry.records : [];
    const records = rows.length || null;
    const states = Array.isArray(entry?.expectedStates) ? entry.expectedStates.length : 0;
    // 撞车的是哪两行，从计划本身复算 —— 不拿消息里的名字去回查行。
    //
    // 消息点的是两个**主字段值**，而声明了 `primaryFieldRepeats` 的实体上同名行有很多条：
    // `rows.find(row => row[key] === value)` 取到的往往不是撞车的那两条，于是逐列比出来的
    // `differOn` 非空，读的人据此得出「校验器忽略日期」这类错结论。实测一次：会话据它推了
    // 七分钟错理论，再用「给每个源文件补序号」的散弹修法蒙对。
    //
    // 校验器（`generation-governance.mjs` 的 `validateFixturePlan`）用的是**整条记录去掉主
    // 字段**的全量 tuple —— `stableValue` 只排键，日期在内，一列不剔 —— 并在第一次撞车处
    // `break`。所以按计划顺序走、取第一次重复的 tuple，拿到的就是它拿到的那两行，`differOn`
    // 空掉才是这段该说的话：逐列比完，真的没有一列不同。
    const stable = value => {
      if (Array.isArray(value)) return value.map(stable);
      if (!value || typeof value !== 'object') return value;
      return Object.fromEntries(Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right, 'en'))
        .map(([name, item]) => [name, stable(item)]));
    };
    const named = /repeats one record:\s*(\S+)\s+(.+?)\s+and\s+(.+?)\s+differ in nothing else/u
      .exec(String(detail ?? ''));
    // 消息里唯一还值得读的是主字段的**列名**;计划自己也带着它,消息读不出来时用计划的。
    const key = named?.[1] ?? pending.identityField;
    let identical = null;
    if (key && rows.length > 0) {
      const seen = new Map();
      let collision = null;
      for (const [index, row] of rows.entries()) {
        const authored = Object.fromEntries(
          Object.entries(row ?? {}).filter(([name]) => name !== key),
        );
        const tuple = JSON.stringify(stable(authored));
        const twin = seen.get(tuple);
        if (twin !== undefined) { collision = [twin, index]; break; }
        seen.set(tuple, index);
      }
      if (collision) {
        const [a, b] = collision.map(index => rows[index]);
        const identities = collision.map(index => String(rows[index]?.[key] ?? ''));
        const columns = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(name => name !== key);
        // 消息点的名字和复算出来的这两行对不上,只有一种解释:磁盘上的计划在这条拒绝之后动过。
        // 说出来,而不是安静地报另一对 —— 那正是这段以前犯的错。
        const stale = named && (identities[0] !== named[2] || identities[1] !== named[3]);
        identical = {
          rows: identities,
          at: collision,
          sameOn: columns
            .filter(name => JSON.stringify(a[name]) === JSON.stringify(b[name]))
            .map(name => ({ column: name, value: a[name] })),
          differOn: columns.filter(name => JSON.stringify(a[name]) !== JSON.stringify(b[name])),
          ...(stale
            ? {
              messageNamed: [named[2], named[3]],
              why: `拒绝消息点的是 ${key} 的值,而计划里第一次重复的 tuple 在第 `
                + `${collision.join(' 与第 ')} 行 —— 两者对不上,说明计划在这条拒绝之后改过,`
                + '按 `at` 指的行读。',
            }
            : {}),
        };
      }
    }
    // 同一支探针，逐字段报，而不是像 `openValueSupply` 那样只取最大的那个 —— 要看的正是
    // 每个字段各自贡献了什么。
    const cap = Math.max(2, records ?? 2);
    const perField = [];
    for (const field of fields) {
      if (!field?.name || field.name === pending.identityField) continue;
      const closed = Array.isArray(field.options) && field.options.length > 0;
      if (closed) {
        perField.push({ field: field.name, distinct: field.options.length, why: '固定选项，走完一轮就回头' });
        continue;
      }
      if (field.relationEntity) {
        perField.push({ field: field.name, distinct: null, why: `关系指向 ${field.relationEntity}，行数由那一侧决定` });
        continue;
      }
      if (providerStripsField(field)) {
        perField.push({ field: field.name, distinct: 0, why: 'provider 入库时丢掉这个值，区分不了任何两行' });
        continue;
      }
      const probe = { ...field, ownerEntity: entity, ownerLabel: pending.label, productText: '', language: 'zh' };
      const seen = new Set();
      for (let index = 0; index < cap; index += 1) {
        const value = valueForField(probe, index, true, new Map(), String(pending.label), 0);
        if (value === undefined) break;
        seen.add(String(value));
      }
      perField.push({
        field: field.name,
        distinct: seen.size,
        ...(seen.size === 0 ? { why: '词表答不上，这一列每行都缺席' } : {}),
        ...(seen.size === 1 ? { why: '每行都是同一个值' } : {}),
      });
    }
    const open = perField.filter(item => item.distinct !== null).map(item => item.distinct);
    const supply = open.length > 0 ? Math.max(...open) : 0;
    return {
      entity,
      records,
      statesToCover: states,
      distinctRowsAvailable: supply,
      ...(identical ? { identical } : {}),
      byField: perField,
      probeNote: 'byField 是重算的 —— 和 `openValueSupply` 同一支探针（slot 0、空关系池），'
        + '问的是「这个字段能给几个不同值」。播种时的 slot 和关系池不完全同源，所以真实证据是 '
        + '`identical`：计划里第一次重复的那条 tuple，`at` 是它的两个行号，逐列比出来的 —— '
        + '校验器撞到的就是这两行。',
      why: `${entity} 播了 ${records ?? '?'} 行，而它的字段里最能区分行的那个只给得出 `
        + `${supply} 个不同值${states > 0 ? `；行数的下限是它的 ${states} 个状态（每个状态一行）` : ''}。`
        + '记录数由 `recordCountFor` 的 `Math.max(状态覆盖, 供给)` 决定，评审改不动它 —— '
        + '所以在 `--review` 里改值不会让这条拒绝消失。',
      decide: '三条约束在打架：状态覆盖要行数、供给给不出这么多不同行、validator 不许两行一样。'
        + '能动的是供给那一条：给这个实体加一个真的每行不同的字段（日期、编号、金额），'
        + '或者把答不上的字段标签改成词表认得的说法，或者把用不上的状态从 `status` 的 '
        + '`options` 里去掉。`nocode redomain <root> --stdin` 是这三样落地的地方。',
    };
  } catch {
    return null;
  }
}

export async function applyFixtures(root, { onProgress } = {}) {
  onProgress?.('forge fixtures --apply: validating and seeding the database');
  const run = await runForge(['fixtures', root, '--apply']);
  const result = parseForgeJson(run.stdout);
  // Same reasoning as planFixtures above: `--apply` exits nonzero on
  // `FIXTURES_INVALID` with the actual, itemized `problems` array on stdout as valid
  // JSON. Gating on the exit code here silently replaced that with an empty-stderr
  // "blocked" — the failure this whole file exists to avoid, reintroduced at the one
  // command whose error detail matters most.
  if (!result) {
    return { status: 'blocked', stage: 'forge-fixtures-apply', stderr: run.stderr.slice(0, 4000) };
  }
  if (result.status === 'blocked') {
    const ledger = await repeatSupplyLedger(root, result.detail);
    if (ledger) return { ...result, supplyLedger: ledger };
  }
  return result;
}

// What a reviewer is told, in one place. Two commands hand it out — the review of a
// freshly planned product and the review of one that is already seeded — and a copy in
// each is two answers to "what may I change", drifting from the first edit onward.
function reviewGuidance(root, split, surface = {}) {
  const attention = Array.isArray(surface.attention) ? surface.attention : [];
  const scoped = surface.scope?.why === 'named problems';
  const untouched = scoped ? Math.max(0, (surface.scope?.of ?? 0) - attention.length) : 0;
  return {
    what: split
      ? (scoped
        ? `The review is the ${attention.length} shard(s) under ${REVIEW_SHARD_DIR}/ — exactly the `
          + 'entities `attention` names, each with the problem it carries. Correct those values in '
          + `place; nothing else in this pass needs a model turn. The other ${untouched} entities `
          + 'carry no named problem and were not written: an absent shard merges as it stands. '
          + '`--review --split --all` writes every shard, for a request that says the values '
          + 'themselves are wrong rather than a check that caught some.'
        : `Review the files under ${REVIEW_SHARD_DIR}/ — one per entity, independent of `
          + 'each other, so run them in parallel (one agent per shard, or group the small '
          + 'ones). Each carries its own field metadata; correct the values in place.')
      : (scoped
        ? `Read the file above and correct the ${attention.length} entities \`attention\` names — `
          + 'each with the problem it carries. Edit it in place; keep its shape exactly. The other '
          + `${untouched} entities carry no named problem and need no edit.`
        : 'Read the file above and correct the values that are wrong about this '
          + 'business. Edit it in place; keep its shape exactly.'),
    checklist: REVIEW_CHECKLIST,
    // The shape, said rather than guessed at. A reviewer's first move is to read the file
    // it was just handed, and the two files in this stage nest their records differently:
    // `planning-response.json` puts them under `fixtures.entities`, `fixture-plan.json`
    // puts the same array at the top level. Nothing said so, and a measured run spent
    // eight `node -e` round trips discovering it -- `p.entities.length` on the response,
    // `p.fixtures.length` on its wrapper, `records[0]` on a plan whose entities were still
    // `pending` -- each one a TypeError read as evidence about the data rather than about
    // the accessor. Two sentences here cost nothing and end that.
    shape: split
      ? `each file is { entity, identityField, stateField?, expectedStates?, fields: [{ name, label, type, required?, options? }], records: [{ <fieldName>: <value> }] } -- \`fields\` is metadata to read, \`records\` is what you edit, and relation columns are absent by design (re-linked on merge).`
      : 'the file is { schemaVersion, mode, fixtures: { entities: [{ entity, identityField, '
        + 'stateField, expectedStates, mode, records: [{ <fieldName>: <value> }] }], '
        + 'relationships } } -- the records are under `fixtures.entities`, not at the top '
        + 'level. `industry/fixture-plan.json` holds the same entries with the array at the '
        + 'top level (`plan.entities`) instead, which is the applied baseline and not this file.',
    doNotChange: 'the set of entities, the field names on a record, the number of '
      + 'records, the `identityField` / `stateField` / `expectedStates` keys, any '
      + 'state value outside the declared lifecycle, or a relation value that no '
      + 'seeded record of the target entity is called. All of those are checked '
      + 'before anything is written, and a violation blocks the apply.',
    then: `nocode fixtures ${root} --apply --reviewed`,
    ...(split
      ? {
        parallel: 'The shards share nothing a reviewer can break: relation columns are '
          + 'withheld from them and re-linked on merge from each record\'s identity, so '
          + 'renaming a record in one shard moves every reference to it in the others.',
      }
      : {}),
  };
}

export async function fixtures(root, {
  onProgress, apply = false, review = false, reviewed = false, split = false, replan = false,
  allowImportLoss = false, all = false,
} = {}) {
  // `--apply --reviewed` never re-plans: the file on disk is the reviewer's, and
  // regenerating it is how a review pass silently becomes a no-op.
  if (reviewed) return applyReviewedFixtures(root, { onProgress });
  // A replan that does not apply would leave the root with no plan at all, and two other
  // commands read that file — `smoke`'s seed replay and `nocode verify`'s `row-visibility`.
  // Refused rather than half-done.
  if (replan && !apply) {
    return {
      status: 'blocked',
      stage: 'replan',
      detail: '`--replan` supersedes `industry/fixture-plan.json`, and `smoke` and '
        + '`row-visibility` both read that file — so it only runs where a new plan replaces '
        + 'the old one in the same command.',
      decide: 'nocode fixtures <root> --apply --replan',
    };
  }
  // A replan over an imported plan is a deletion, not a regeneration — see
  // `importedRecordsAtRisk`. Refused rather than reported, because the loss is silent on
  // both sides: the command answers `ok`, and the pages it empties are the ones holding the
  // archive the request arrived with.
  if (replan && !allowImportLoss) {
    const atRisk = await importedRecordsAtRisk(resolveAppRoot(root));
    if (atRisk) {
      return {
        status: 'blocked',
        stage: 'replan',
        imported: atRisk,
        detail: `\`--replan\` regenerates the records from the contract, and ${atRisk.records} `
          + `record(s) across ${atRisk.entities.length} entit(ies) in the plan on disk did not come `
          + `from the contract — they were imported from the attachment through `
          + `\`nocode data <root> --apply\`, which is the only thing that can write them again. `
          + `Replanning here drops them: ${atRisk.entities.slice(0, 6).map(entry => `${entry.entity} (${entry.records})`).join(', ')}`
          + `${atRisk.entities.length > 6 ? `, +${atRisk.entities.length - 6}` : ''}.`,
        decide: 'If the domain moved and the carried plan predates it, replan and then put the '
          + 'rows back: `nocode fixtures <root> --apply --replan --allow-import-loss`, then '
          + '`nocode data <root> <the same zip or input dir>` and `nocode data <root> --apply`. '
          + 'If the plan is only stale for the entities the attachment does *not* feed, '
          + '`nocode data <root> --apply` alone rewrites the whole plan — imported rows and the '
          + 'rest — and no replan is needed. The flag records that dropping them was a decision; '
          + 'it is not there to quiet this.',
      };
    }
  }
  const planned = await planFixtures(root, { onProgress, replan });
  // A review of a product that is already seeded reviews what it holds. Without this the
  // only two commands that write a review artifact both declined after `--apply`, and the
  // detour SKILL.md documents could be taken exactly once, before the step it comes after.
  if (planned.status === 'not-required' && review) {
    const appRoot = resolveAppRoot(root);
    const base = await reviewBaseFromAppliedPlan(appRoot);
    if (base) {
      onProgress?.('already applied; rebuilding the review from the plan on disk');
      await writeFile(path.join(appRoot, 'industry/planning-response.json'), JSON.stringify(base, null, 2));
      await writeReviewBaseline(appRoot, base);
      // The same check `--apply` ran over these records, so the review is scoped to what it
      // named rather than to every entity the product has.
      const contract = extractContract(await readFile(path.join(appRoot, 'client/src/contract.ts'), 'utf8'));
      const fieldsByEntity = new Map((contract?.entities ?? []).map(entity => [entity.name, entity.fields ?? []]));
      const { fixtureQualityProblems } = await import('./fixture-quality.mjs');
      const quality = await fixtureQualityProblems(base.fixtures.entities, fieldsByEntity,
        { locale: contract?.locale ?? null });
      const surface = await reviewSurface(appRoot, {
        problems: quality.problems, entities: base.fixtures.entities, split, all,
      });
      // The plan is rebuilt from `industry/fixture-plan.json`, which is the right source —
      // it is what the product declares. But it is not what the product *holds*, and this
      // is the branch a run reaches after `smoke`: the plan says two messages, the list
      // shows one, and until now the review said nothing about the difference. Reviewing a
      // record that is no longer in the database is work with no reader.
      const seeds = await seedState(appRoot);
      return {
        status: 'review-required',
        appRoot,
        rebuiltFrom: 'industry/fixture-plan.json',
        ...(seeds ? { seedReconciliation: seeds } : {}),
        planPath: path.join(appRoot, 'industry/planning-response.json'),
        ...(quality.problems.length > 0 ? { qualityProblems: quality.problems } : {}),
        ...surface,
        review: reviewGuidance(root, split, surface),
      };
    }
  }
  // A settled product whose *contract* moved after the records landed.
  //
  // `narrowEmptyColumns` is the only thing that drops a column no seed fills, and until now
  // it ran on exactly one path: `--apply` over a plan that was still `planned`. `redomain`
  // produces the other shape — it rescaffolds `contract.ts` fresh from the pack (every
  // declared column back) and carries the seed plan across, so the very next
  // `fixtures --apply` answers `not-required: already authored` and returns above without
  // ever looking at the columns. `industry/surface-projection.json` is then a narrowing of
  // the *previous* contract, and `nocode verify` blocks on the gap it left: 「`memo` has no
  // value on any of the 7 seeded records, and `plate-search` declares it as a column」.
  // Measured on a run root that redomained once — verify went ok -> blocked with the
  // records, the pack and the skill all unchanged.
  //
  // Nothing is seeded here and the status still says so. What is recomputed is the reading
  // of records that are already on disk against the contract that is on disk now, which is
  // what `--apply` means on a settled product — and it is idempotent by construction:
  // `narrowEmptyColumns` unwraps its own previous entry (`by === NARROWED_BY` -> `basedOn`)
  // before narrowing again, and answers `null` when nothing moved.
  if (planned.status === 'not-required' && apply) {
    const appRoot = resolveAppRoot(root);
    const projection = await narrowEmptyColumns(appRoot);
    // "Nothing was seeded" was true of the file and false of the product. A settled
    // `--apply` is the other command a run reaches for after `smoke` removes a record, and
    // it answered `not-required` over a database that no longer matched the plan it had
    // just declared settled.
    const replay = await seedState(appRoot, { apply: true });
    if (replay) onProgress?.(`seed replay: ${replay.status}`);
    // 「fixtures authored but never applied」：`--review --split` 写下 `industry/planning-response.json`
    // 之后，作者直接改了 `fixture-plan.json` 再跑这条（不带 `--reviewed`）——计划文件已经应用、
    // 数据库已经是它，那份 planning-response 却还躺在盘上，forge 的 fixtures 门据此把整份
    // `verify` 判成 fail。实测一份家庭开支追踪就是这样被挡了一轮。应用的是盘上的计划，那份
    // 审校稿就是被取代了：搬到旁边而不是删掉，改过的值还在，门也不再读它。
    const supersededReview = await supersedeUnappliedReview(appRoot);
    if (supersededReview) {
      onProgress?.(`review file superseded by the applied plan — the previous one is at ${supersededReview}`);
    }
    if (projection) {
      onProgress?.(`${projection.narrowed.length} list surface(s) re-narrowed against the current contract`);
    }
    // Re-narrowing answers a contract that dropped a column. It does not answer a contract
    // that gained a field or closed a set — the plan carried across a `redomain` still holds
    // the old answers, `--apply` says `not-required`, and every gate stays green over records
    // that describe a domain this product no longer has.
    const readJson = async file => readFile(path.join(appRoot, file), 'utf8')
      .then(raw => JSON.parse(raw)).catch(() => null);
    const staleness = planStaleness(
      await readJson('industry/final-app-definition.json'),
      await readJson('industry/fixture-plan.json'),
    );
    if (staleness) {
      onProgress?.(`the seed plan on disk predates this contract — see result.planStaleness`);
    }
    // The same verdict the fresh `--apply` reaches, on the same file. A settled product is
    // the branch a *re-run* takes — `forge fixtures` answers `not-required` off the plan
    // already on disk — so leaving it out here would mean the second `--apply` of a product
    // that seeded nothing answered `ok` where the first answered `blocked`, which is the
    // reading that gets handed over.
    const seedGap = zeroSeedVerdict(await appliedSeedCoverage(appRoot) ?? {});
    if (seedGap) onProgress?.(`${seedGap.status} seed coverage ${seedGap.finding}`);
    // A zero-seed finding is a fourth thing to say, so it has to survive the guard below
    // rather than read as a nothing-to-report. Nested rather than folded into that condition
    // so the guard stays the one sentence it always was: three silent answers means the
    // original reply, unchanged.
    if (!seedGap) {
      if (!projection && !replay && !staleness) return planned;
    }
    return {
      ...planned,
      appRoot,
      ...(seedGap
        ? { status: 'blocked', seedCoverage: seedGap }
        : replay?.status === 'incomplete' ? { status: 'incomplete' } : {}),
      ...(replay ? { seedReplay: replay } : {}),
      ...(supersededReview ? { reviewSuperseded: supersededReview } : {}),
      ...(staleness ? { planStaleness: staleness } : {}),
      ...(projection
        ? {
          surfaceProjection: projection,
          resynced: 'The records were already authored, so nothing was re-planned — but the contract '
            + 'has changed since the projection beside them was written (a `redomain` or a '
            + '`scaffold --restart` rewrites it), and the columns above were dead in the new one. '
            + '`nocode verify`\'s `fixtures` gate is the reader of that difference.',
        }
        : {}),
    };
  }
  if (planned.status !== 'planned') return planned;
  if (review) {
    const surface = await reviewSurface(planned.appRoot, {
      problems: planned.qualityProblems ?? [], split, all,
    });
    // Usually silent here — a product with entities still to author has not booted, so
    // there is no database to disagree with. Asked anyway, because the branch a product
    // takes is not the reviewer's business: what they need to know is whether the records
    // they are about to correct are the ones the product is serving.
    const seeds = await seedState(planned.appRoot);
    return {
      ...planned,
      status: 'review-required',
      ...(seeds ? { seedReconciliation: seeds } : {}),
      planPath: path.join(planned.appRoot, 'industry/planning-response.json'),
      ...surface,
      review: reviewGuidance(root, split, surface),
    };
  }
  if (planned.unresolved.length > 0) {
    onProgress?.(`${planned.unresolved.length} field(s) left unresolved — see result.unresolved`);
  }
  if (!apply) return planned;
  const applied = await applyFixtures(root, { onProgress });
  // After the apply, not before: it reads the records that were actually written, and a
  // blocked apply wrote none.
  const projection = applied.status === 'ok' ? await narrowEmptyColumns(planned.appRoot) : null;
  if (projection) {
    onProgress?.(`${projection.narrowed.length} list surface(s) narrowed to the columns the seeds fill`);
  }
  // Same reason, same place in the order: after the apply, because it reads what was
  // actually written. Silent on the first `--apply` of a product that has never booted,
  // which is the usual arrival here.
  const replay = applied.status === 'ok' ? await seedState(planned.appRoot, { apply: true }) : null;
  if (replay) onProgress?.(`seed replay: ${replay.status}`);
  // The pass's verdict on its own seeding, read off the plan that just landed. A caller who
  // reads `ok` off a run whose four golden-flow entities seeded no record at all has been
  // told the product was seeded, and the surfaces that read those entities open empty — see
  // `zeroSeedVerdict` for which zero is a finding and which is a product's truth. Asked only
  // when the apply itself succeeded, because a blocked apply already says so and its own
  // `problems` array is the more specific answer.
  const seedGap = applied.status === 'ok'
    ? zeroSeedVerdict(await appliedSeedCoverage(planned.appRoot) ?? {})
    : null;
  if (seedGap) onProgress?.(`${seedGap.status} seed coverage ${seedGap.finding}`);
  // `planned.status` is `'planned'` regardless of how `--apply` went, so spreading it
  // first and nesting `applied` under its own key left the top-level `status` reading
  // success while `applied.status` said `blocked` — exactly the shape whose exit code
  // a caller checks and gets wrong. The top-level status now reflects apply's own
  // outcome whenever apply ran.
  return {
    ...planned,
    status: seedGap
      ? 'blocked'
      : replay?.status === 'incomplete'
        ? 'incomplete'
        : applied.status === 'ok' ? 'ok' : applied.status,
    applied,
    ...(seedGap ? { seedCoverage: seedGap } : {}),
    ...(replay ? { seedReplay: replay } : {}),
    ...(projection ? { surfaceProjection: projection } : {}),
  };
}
