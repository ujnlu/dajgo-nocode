// Run forge's own fixture-quality rules against the records this skill generates,
// before they are written — instead of after `--apply` has landed them and the
// `fixtures` gate reads them back.
//
// The rules are forge's; the timing is the point. `scripts/fixture-integrity.mjs`
// exports `seededValue` / `echoesLabel` / `mediaFieldsOf` / `providerStripsField` and
// runs them at `verify`, which is several minutes and one `--apply` downstream of the
// generator that produced the values. A measured 17.8-minute run ended on
// `fixtures gate: 1 defect` — one bad value, found last.
//
// Imported from the vendored forge when it is reachable, so there is exactly one
// definition of each rule and this cannot drift from the gate it is predicting. When
// it is not reachable the checker reports that it did not run, rather than silently
// passing: a quality check that quietly becomes a no-op is the failure shape this
// whole file exists to move earlier.
import path from 'node:path';
import { forgeRoot } from './lib/assets.mjs';
// 「这一列是读时算出来的」的那一处定义。`business-score.mjs` 读的是同一个模块 —— 同一个语义
// 两份实现是这个仓库翻过四次车的那件事，不再翻第五次。
import { isDerivedColumn } from './lib/derived-columns.mjs';
import { scopeDimensionField } from './row-visibility.mjs';

// Below this length a shared string is a plausible coincidence — "是", "无", a bare
// digit. Same constant and same reasoning as forge's own pairing loop.
const MIN_SHARED_VALUE_LENGTH = 2;

// Key-order-independent identity for one record, restated from forge's own
// `recordTuple`/`stableValue` in generation-governance.mjs because neither is exported.
// Restated rather than approximated: the cross-entity check below predicts a specific
// refusal, and a looser key would predict a different one.
function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right, 'en'))
      .map(([key, item]) => [key, stableValue(item)]),
  );
}

const recordTuple = record => JSON.stringify(stableValue(record ?? {}));

export async function loadRules() {
  try {
    const forge = await forgeRoot();
    const mod = await import(path.join(forge, 'scripts/fixture-integrity.mjs'));
    if (typeof mod.echoesLabel !== 'function' || typeof mod.seededValue !== 'function') return null;
    return mod;
  } catch {
    return null;
  }
}

// What the generator writes into a *required* field it cannot resolve, and why the pairing
// check below must not see it.
//
// This file re-runs forge's rules early, but the pairing loop is this file's own — and
// forge's `fixture-integrity.mjs` exempts these markers from its equivalent check while
// this one did not. One disagreement between two of this skill's own components, reported
// as fifteen data defects: measured on a delivered banquet product, one entity's
// `field052`/`field068`/`field073` came back as three separate "copied into two fields"
// rows and seven read-model entities as `id`/`status` pairs, every one of them the same
// marker meeting itself. Two columns that are both honestly empty are not one business
// fact copied twice — which is exactly the sentence forge's own note gives for its
// exemption.
//
// Prefix, not equality, and restated rather than imported — both for forge's stated
// reasons. Equality missed the longer required-prose marker for a whole commit there, and
// a gate that imported the generator it judges would pass whatever the generator decided.
// The `what` of the one problem in this file that `--apply --reviewed` refuses on rather
// than reports. Named here, where the problem is raised, so the refusal in `fixtures.mjs`
// cannot drift from it by a re-typed apostrophe — the two used to be one string literal
// written twice, which is the drift this repository has paid for in silent no-ops before.
// Why this one and not the others: see `reviewBlockingQualityProblems`.
export const LABEL_ECHO = "value is its own field's label";

// The subset of `problems` a reviewed plan may not carry into the database.
//
// Everything else stays a report on purpose. The deterministic base legitimately holds
// 待补充 wherever the vocabulary has nothing true to say, and a regulated identifier
// (身份证号, 银行卡号) is deliberately left unanswered — refusing on those is a run with no
// move that ends it. A cell holding its own column heading is the opposite: neither
// generator can produce one any more (both return the marker or nothing), so the reviewer
// wrote it, and it is always fixable because the marker is a legal answer.
export function reviewBlockingQualityProblems(problems) {
  return (problems ?? []).filter(problem => problem?.what === LABEL_ECHO);
}

const UNRESOLVED_MARKERS = ['待补充', 'To be provided'];
const unresolvedMarker = value => UNRESOLVED_MARKERS.some(marker => value.startsWith(marker));

// `entities` is the shape written into `industry/planning-response.json`:
// [{ entity, identityField, mode, records: [...] }]. `fieldsByEntity` maps an entity
// name to its contract fields, for the labels the echo rule compares against.
// 产品说阿拉伯语，而它的记录说英文。
//
// 播种器对没有词表的语言是**故意**不写值的：`vocabularyLanguage()` 只认 zh 和 en，其余
// locale 只拿到与语言无关的那一半（编号、时间、颜色）和 `<identity> <label>` 兜底 —— 理由写在
// 那个函数头上，「一个产品不说的语言里的值，读起来再像也是错的」。这条推理对，而它留下的洞是：
// 之后没有任何一处**要求**有人把这些值写出来。于是一台 ar-SA 的控制台可以带着满屏拉丁字母的
// 行交付，每一道闸门都是绿的。
//
// 所以这里问一句：产品声明的文字，在它自己的记录里出现过吗。修法是 `fixtures --review`，
// 那也正是那个函数说的「第三个答案」。
const TEXTUAL = new Set(['text', 'longText']);
const SEED_SCRIPTS = [
  ['Han', /\p{Script=Han}/u],
  ['Arabic', /\p{Script=Arabic}/u],
  ['Hangul', /\p{Script=Hangul}/u],
  ['Kana', /[\p{Script=Hiragana}\p{Script=Katakana}]/u],
  ['Hebrew', /\p{Script=Hebrew}/u],
];
const LOCALE_SEED_SCRIPT = { zh: 'Han', ar: 'Arabic', ko: 'Hangul', ja: 'Kana', he: 'Hebrew', fa: 'Arabic', ur: 'Arabic' };

// 编号不是外文。`CP-0001`、`T-1042`、`MRZH-20260907-001`、`40GP` 里都有字母，`\p{L}` 把它们
// 当成了「有文字的值」，而一个 `zh-CN` 产品的编号列没有一个汉字 —— 于是 12 条护理计划的
// `planNo` + `tenant` 就是 24 个「不说中文的格」，这条检查报 CarePlan (0/24)，把整个产品
// 判成「记录不说产品的语言」，还建议「值写进 `--review --split` 的分片里」。一次实测的智慧
// 养老交付按这句话做了：81 个分片逐个手改，24 分钟，改完之后编号还是编号，告警照旧。
//
// 语料标定（justice-apps + runs，117 份非拉丁语区计划）：这条形状去掉 83 个实体标记、
// 17 个根由红转绿，去掉的全是编号列；留下的 129 个全是真问题 —— zh-CN 产品里的葡语/土语
// 人名、英文邮箱、阿拉伯语产品里的英文化验项目名。
//
// 形状：只含 ASCII 大写字母、数字与分隔符，且至少一个数字。小写字母一出现（`Ricardo`、
// `v3.1`）就还是文字，照常计数。
export const CODE_SHAPED = /^(?=.*\d)[A-Z0-9][A-Z0-9\s\-_./#:+]*$/u;

export function seedLanguageMismatch(entities, fieldsByEntity, locale) {
  const base = String(locale ?? '').split(/[-_]/u)[0].toLowerCase();
  const want = LOCALE_SEED_SCRIPT[base];
  // 拉丁字母的产品没有这个问题：播种器的英文词表就是它自己的语言。
  if (!want) return null;
  const offenders = [];
  for (const entry of entities ?? []) {
    const fields = new Map((fieldsByEntity.get(entry.entity) ?? []).map(f => [f.name, f]));
    let cells = 0;
    let inLanguage = 0;
    for (const record of entry.records ?? []) {
      for (const [name, value] of Object.entries(record ?? {})) {
        const field = fields.get(name);
        if (!field || !TEXTUAL.has(field.type)) continue;
        const text = String(value ?? '').trim();
        // 纯编号/日期这类与语言无关的值不算数：它们在任何语言里都长这样。
        if (text === '' || !/\p{L}/u.test(text) || CODE_SHAPED.test(text)) continue;
        cells += 1;
        if (SEED_SCRIPTS.find(([script]) => script === want)[1].test(text)) inLanguage += 1;
      }
    }
    if (cells >= 4 && inLanguage / cells < 0.5) {
      offenders.push({ entity: entry.entity, cells, inLanguage });
    }
  }
  return offenders.length > 0 ? { locale, script: want, entities: offenders } : null;
}

// 序号占位命名：`类别1号` / `预算1号` / `家庭1号`。
//
// `identityFor` 的终态兜底 —— 词表答不上这个实体的名字时，用**实体标签**加行号拼一个：
// zh 是 `${label}${i+1}号`，其余是 `${label} No. ${i+1}`，标签本身撞到禁用词时是
// `${label}条目${i+1}` / `${label} Entry ${i+1}`。兜底本身是对的（不编业务名词），
// 但它落在演示数据的**标题列**上，于是列表页每一行的主字段都印着一个序号。
//
// 十道题里约每一题都扣在 `d8.content.data.credible-presentation` 上，验收原话点名过
// 「类别1号/预算1号/家庭1号」。而这个仓库唯一会报占位命名的检查 —— forge 的 `echoesLabel`
// —— **永远漏它**：那个函数比的是**字段**标签（`名称`），序号名是由**实体**标签（`类别`）
// 拼出来的，两个字符串没有关系；就算把实体标签喂进去也不会命中，`echoesLabel` 只认
// 「标签后面紧跟纯数字」，而这里数字后面还有一个 `号`。
//
// 所以这里按**形状**认，不需要标签：同一个实体的每一条身份值都是「同一个前缀 + 行号」，
// 且行号恰好是 1..N。真实业务不会把它每一个类别依次命名成「X1号、X2号、X3号」——
// 而生成器只会这么命名。两条记录起判（一条看不出序列）。
const ORDINAL_IDENTITY = [
  /^(.*?)(\d+)号$/u,
  /^(.*?) No\. (\d+)$/u,
  /^(.*?)条目(\d+)$/u,
  /^(.*?) Entry (\d+)$/u,
];

/**
 * 这个实体的身份列是不是一整列序号占位名。命中时返回那个前缀，否则返回 `null`。
 */
export function ordinalIdentityPrefix(values) {
  const texts = (values ?? []).map(value => String(value ?? '').trim());
  if (texts.length < 2 || texts.some(text => text === '')) return null;
  for (const shape of ORDINAL_IDENTITY) {
    const parsed = texts.map(text => shape.exec(text));
    if (parsed.some(match => match === null)) continue;
    const prefix = parsed[0][1];
    if (prefix.trim() === '') continue;
    if (parsed.some(match => match[1] !== prefix)) continue;
    // 行号要真的是 1..N，顺序无所谓 —— 只有播种器会把整列编成一个完整的序列。
    const numbers = parsed.map(match => Number(match[2])).sort((a, b) => a - b);
    if (numbers.some((value, index) => value !== index + 1)) continue;
    return prefix;
  }
  return null;
}

const isReferenceField = field => {
  const type = String(field?.type ?? field?.logicalType ?? '').toLowerCase();
  return type === 'relation' || Boolean(field?.relationEntity) || Boolean(field?.relation);
};

export async function fixtureQualityProblems(entities, fieldsByEntity, { locale = null } = {}) {
  const rules = await loadRules();
  if (!rules) {
    return {
      ran: false,
      why: 'forge\'s scripts/fixture-integrity.mjs was not importable, so the generated '
        + 'records were not checked here. The `fixtures` gate still checks them at verify.',
      problems: [],
    };
  }
  const problems = [];
  const seedLanguage = seedLanguageMismatch(entities, fieldsByEntity, locale);
  if (seedLanguage) {
    const named = seedLanguage.entities.slice(0, 4)
      .map(row => `${row.entity} (${row.inLanguage}/${row.cells})`).join('、');
    // 两种成因，两句不同的话。词表**有**这门语言（zh/en/pt/tr）时，这些格不是「生成器写不了」，
    // 而是标签没对上任何模式、或值是从别处（附件、上一轮审校）带进来的 —— 要改的只是点名的
    // 这几个实体，不是整个产品。没有词表的语言才是原来那句：另一半只能有人来写。
    const base = String(seedLanguage.locale ?? '').split(/[-_]/u)[0].toLowerCase();
    const { VOCABULARY_LANGUAGES } = await import('./value-vocabulary.mjs');
    const tabled = VOCABULARY_LANGUAGES.includes(base);
    problems.push({
      entity: seedLanguage.entities[0].entity,
      // 每一个被点名的实体，而不只是第一个：`--review` 用这份名单决定哪些分片要写。
      entities: seedLanguage.entities.map(row => row.entity),
      what: 'seed values are not in the language this product speaks',
      detail: `this product declares \`${seedLanguage.locale}\`, and its own text values are `
        + `mostly not written in ${seedLanguage.script} script — ${named}`
        + `${seedLanguage.entities.length > 4 ? `、+${seedLanguage.entities.length - 4}` : ''}. `
        + (tabled
          ? `The generator holds a \`${base}\` vocabulary, so these columns did not come out this way for `
            + 'want of one: their labels matched none of its patterns, or the values were carried in from '
            + 'an attachment or an earlier review. Identifier columns (`CP-0001`) are not counted here. '
            + 'Only the entities named above need a value written — `nocode fixtures <root> --review --split` '
            + 'writes exactly their shards, and the values go in there.'
          : `The generator holds a vocabulary for ${VOCABULARY_LANGUAGES.map(code => `\`${code}\``).join(', ')} only, `
            + 'so for every other language it writes the language-free half (codes, dates) and an '
            + 'identity-anchored fallback — deliberately, because a value in a language the product does '
            + 'not speak is wrong however plausible it reads. What it cannot do is write the other half '
            + 'for you. A console whose chrome, labels and direction are all Arabic still reads as an '
            + 'English product when every row on it is: `nocode fixtures <root> --review --split` writes '
            + 'one shard per entity named above, and the values go in there.'),
    });
  }
  // The one map in this file that outlives an entity, because the refusal it predicts is
  // the one cross-entity rule in forge's validator: `globalTuples` in
  // `validateFixturePlan` keys every record of every entity by its whole tuple, and two
  // entities landing on the same one is `FIXTURE_PLAN_INVALID: heterogeneous entities
  // reuse the same tuple`.
  const tupleOwners = new Map();
  for (const entry of entities ?? []) {
    if (entry?.mode !== 'initial-data') continue;
    const fields = new Map((fieldsByEntity.get(entry.entity) ?? []).map(f => [f.name, f]));
    const records = entry.records ?? [];

    // Which field pairs shared an identical value, and on how many records. One record
    // with two people-fields matching is coincidence; the same pair matching on every
    // record is one value copied into two columns.
    const pairMatches = new Map();

    // How many cells carry the unresolved marker, by field. Every other rule in this file
    // *exempts* the marker — the same-value check below skips it, the media top-up in
    // `fixtures.mjs` reads it as "still empty" — so before this it was the one value the
    // generator writes that nothing counted. Measured on the 法拍房 site the last run
    // delivered: 41 cells reading 「待补充：此处为示例数据占位，请替换为真实内容。」 on four
    // consumer-facing pages, with `unresolved: []` and no quality problem reported. The
    // generator is right to write it (a required long text has to hold something, and an
    // invented paragraph about a specific property would be worse), and the run is wrong to
    // finish without saying so: the marker is an instruction to the operator, printed where
    // the customer reads. `fixtures --review` is the pass that answers it, and SKILL.md
    // already routes there on any `qualityProblems`.
    const markerFields = new Map();

    for (const [index, record] of records.entries()) {
      const filled = [];
      for (const [name, value] of Object.entries(record ?? {})) {
        const seeded = rules.seededValue(value);
        if (seeded) {
          problems.push({
            entity: entry.entity,
            what: 'bootstrap seed value',
            detail: `record ${index + 1}, \`${name}\` = ${JSON.stringify(value)} — ${seeded}.`,
          });
        }
        const label = fields.get(name)?.label;
        if (label && rules.echoesLabel(value, label)) {
          problems.push({
            entity: entry.entity,
            what: LABEL_ECHO,
            detail: `record ${index + 1}, \`${name}\` (labelled "${label}") = ${JSON.stringify(value)}.`,
          });
        }
        if (typeof value === 'string' && unresolvedMarker(value.trim())) {
          markerFields.set(name, (markerFields.get(name) ?? 0) + 1);
        }
        if (typeof value === 'string' && value.trim().length >= MIN_SHARED_VALUE_LENGTH
          && !unresolvedMarker(value.trim())) {
          filled.push([name, value.trim()]);
        }
      }
      for (let a = 0; a < filled.length; a += 1) {
        for (let b = a + 1; b < filled.length; b += 1) {
          if (filled[a][1] !== filled[b][1]) continue;
          const key = [filled[a][0], filled[b][0]].sort().join(' ');
          pairMatches.set(key, (pairMatches.get(key) ?? 0) + 1);
        }
      }
    }

    if (markerFields.size > 0) {
      const total = [...markerFields.values()].reduce((sum, hits) => sum + hits, 0);
      const named = [...markerFields.entries()]
        .map(([name, hits]) => `\`${name}\`${hits < records.length ? ` (${hits}/${records.length})` : ''}`)
        .join(', ');
      problems.push({
        entity: entry.entity,
        what: 'value is the unresolved placeholder, and renders verbatim',
        detail: `${total} cell(s) across ${markerFields.size} field(s) hold the placeholder text: `
          + `${named}. These reach the page as written. Answer them with \`fixtures --review\`, `
          + 'then `--apply --reviewed`.',
      });
    }

    // Rows `nocode data --apply` imported are exempt, the same way and for the same reason
    // forge's own gate exempts them: this pair rule asks whether the *generator* copied one
    // business fact into two columns, and an attachment's ledger repeats values because the
    // business does. Skipping it here as well as there is the point -- the two components
    // disagreeing about the same records is the defect this file's header already records
    // once, from the marker case.
    if (entry.source !== 'imported') {
      for (const [key, hits] of pairMatches) {
        if (hits < 2) continue;
        const [a, b] = key.split(' ');
        // A column the product *derives* from another one meeting its own source is not one
        // business fact copied twice — it is the declaration working.
        //
        // `workflow-values.ts`'s `slugify()` keeps CJK verbatim, on its own stated ground
        // that 「transliterating somebody's name into ASCII is a worse answer than leaving it
        // in the language it was written in」. So on a `zh-CN` product, a pack that declares
        // `slug: "{{ $record.fullName | slug }}"` produces a `slug` that is **byte-identical**
        // to `fullName` on every record — necessarily, not accidentally. Measured on a
        // delivered memorial portal: `MemorialDeceased | one value copied into two fields`,
        // 6/6 records, and it was `verify`'s only hard `fail`. The runtime template was
        // correct; the gate stopped the plan that carried it, and the way through was a human
        // rewriting a seed value to be *unlike* what the product will actually compute.
        //
        // The same exemption this loop already grants two honestly-empty columns, granted for
        // the same reason and from the same definition of 「derived」 that `business-score.mjs`
        // reads. What is *not* exempted: two columns an operator fills that happen to hold the
        // same string. That is still one fact copied twice, and it is still reported below.
        if (isDerivedColumn(fields.get(a)) || isDerivedColumn(fields.get(b))) continue;
        // 对比列对(previous/new、旧/新、from/to)相等是「没变」这个事实,不是复制 —— 与 forge 同一条规则。
        if (typeof rules.comparisonPair === 'function' && rules.comparisonPair(a, b)) continue;
        // 关系列存的是目标记录的标识;同一行的文本键写着同一个标识是外键被写明了,不是复制
        // (对账结果的「保单号」旁边挂着「内部保单」关系)。与 forge 的 fixture-integrity 同一条豁免。
        if (isReferenceField(fields.get(a)) || isReferenceField(fields.get(b))) continue;
        problems.push({
          entity: entry.entity,
          what: 'one value copied into two fields',
          detail: `\`${a}\` and \`${b}\` hold the identical string on ${hits} of ${records.length} records.`,
        });
      }
    }

    // 身份列是不是一整列序号占位名（`类别1号`、`预算1号`）。判据见 `ordinalIdentityPrefix`：
    // 这是 `identityFor` 答不上名字时的兜底，落在标题列上，而 `echoesLabel` 结构上漏它。
    const ordinal = ordinalIdentityPrefix(records.map(record => record?.[entry.identityField]));
    if (ordinal !== null) {
      problems.push({
        entity: entry.entity,
        what: 'the identity column is a row-numbered placeholder',
        detail: `all ${records.length} records name themselves \`${ordinal}1…`
          + `${ordinal}${records.length}\` — the fallback \`identityFor\` uses when no `
          + 'vocabulary family answers this entity. It is the title column of every list '
          + 'and detail page, so the product reads as a numbered stub rather than as data. '
          + 'Name them in the review shard (`nocode fixtures --review --split`), or teach '
          + '`value-vocabulary.mjs` this entity\'s family if the same nouns recur across packs.',
      });
    }

    // Two records that differ in nothing but their identity read as one record listed
    // twice. Forge rejects it; generating it is this side's job to avoid.
    const shapes = new Map();
    for (const record of records) {
      const rest = { ...record };
      delete rest[entry.identityField];
      const key = JSON.stringify(rest);
      shapes.set(key, (shapes.get(key) ?? 0) + 1);
    }
    for (const count of shapes.values()) {
      if (count > 1) {
        problems.push({
          entity: entry.entity,
          what: 'records identical apart from their identity',
          detail: `${count} records differ in no field except \`${entry.identityField}\`.`,
        });
        break;
      }
    }

    // Why an entity's records collapse, named before the collision they cause.
    //
    // `valueForField` returns `undefined` for a text field whose label matches no
    // vocabulary key, and that is the right answer per field — absence is honest where a
    // fabricated value would print a column heading inside its own column. Per *record*
    // it stops being one missing fact: on a real 38-entity console `Tenant` declared ten
    // fields and every record arrived as `{name, status}`, which is a row that asserts
    // nothing and, two entities later, is a row indistinguishable from `AccountPolicy`'s.
    //
    // Reported rather than filled, for the reason the absence rule exists: what is missing
    // here is business vocabulary, and `--review` is the pass that has it. The point is
    // that the reviewer learns it while reading the shards rather than from a blocked
    // `--apply` afterwards.
    const carried = new Set();
    for (const record of records) {
      for (const name of Object.keys(record ?? {})) {
        if (name !== entry.identityField && name !== entry.stateField) carried.add(name);
      }
    }
    const declared = [...fields.keys()]
      .filter(name => name !== entry.identityField && name !== entry.stateField);
    if (records.length > 0 && declared.length > 0 && carried.size === 0) {
      problems.push({
        entity: entry.entity,
        what: 'every field but the identity is absent',
        detail: `${declared.length} declared field(s) — ${declared.slice(0, 6).join(', ')}`
          + `${declared.length > 6 ? ', …' : ''} — got no value on any of the `
          + `${records.length} records, so each one carries only \`${entry.identityField}\``
          + `${entry.stateField ? ` and \`${entry.stateField}\`` : ''}. Their labels matched `
          + 'no vocabulary key, and a value was withheld rather than invented. Write them in '
          + 'the review shard.',
      });
    }

    // The cross-entity half, walked in forge's own order: within one entity a repeat is
    // already reported above, so only a tuple first claimed by a *different* entity is
    // reported here, and once per entity — the same batching forge applies, for the same
    // reason.
    for (const record of records) {
      const tuple = recordTuple(record);
      const owner = tupleOwners.get(tuple);
      if (owner !== undefined && owner !== entry.entity) {
        problems.push({
          entity: entry.entity,
          what: 'a record is identical to one on another entity',
          detail: `a record here is byte-identical to one on \`${owner}\`. `
            + '`nocode fixtures --apply` refuses the plan with `FIXTURE_PLAN_INVALID: '
            + `heterogeneous entities reuse the same tuple: ${owner}, ${entry.entity}\` — `
            + 'they are different things and their records have to read as different things.',
        });
        break;
      }
      if (owner === undefined) tupleOwners.set(tuple, entry.entity);
    }
  }
  problems.push(...deletionRehearsalProblems(entities, fieldsByEntity));
  problems.push(...scopeContrastProblems(entities, fieldsByEntity));
  problems.push(...paginationRehearsalProblems(entities));
  problems.push(...exportCroppingProblems(entities, fieldsByEntity));
  return { ran: true, problems };
}

/**
 * 一行放得下多少个字 —— 从 `record-pdf.ts` 的真实几何推出来,不是拍的。
 *
 * 那边 A4 是 `PAGE_WIDTH = 595.28`、`margin = 54`(非自定义纸张那一支),所以
 * `contentWidth = 595.28 - 54 * 2 = 487.28`,正文 `bodySize = 11`。Helvetica 的西文平均字宽
 * 约 0.5em,于是一行约 `487.28 / 5.5 ≈ 88` 个西文字符;中日韩是全宽,约 `487.28 / 11 ≈ 44` 个。
 *
 * 取**宽的**那个当门槛:超过 88 才保证连西文也换行,而同样长度的中文早就换到第三行了。反过来
 * 按 44 定门槛,一段 50 个西文字符的话仍然只有一行,`wrappedLines` 那段逻辑一次都没被走到。
 *
 * `floor` 而不是 `ceil`:`487.28 / 5.5 = 88.6`,而一行放得下的是**整**字符,第 89 个溢出。用
 * `ceil` 会把容量算成 89、门槛推到 90,于是恰好 89 个字符(真的会换行)也被当成不换行报出来。
 */
const PDF_LINE_CHARS = Math.floor((595.28 - 54 * 2) / (11 * 0.5));

/** 换到第二行的第一个长度。 */
const WRAPS_AT = PDF_LINE_CHARS + 1;

const LONG_TEXT_TYPES = new Set(['richtext', 'longtext', 'textarea', 'markdown']);

/**
 * 导出物里有没有能换行的内容 —— 分页/裁切检查的全部前提。
 *
 * 导出路径是齐的:`entity-list-view.tsx` 第 450 / 479 / 500 行分别是 CSV、XLSX、PDF,
 * `record-pdf.ts` 里 `wrappedLines` 会换行、`addPage` 会换页。缺的是**内容**:一份每个字段都
 * 是三五个字的导出,换行和裁切一次都不会发生,评审无从判断长内容是被排版了还是被截断了,要求
 * 只能记成 unverified —— 而 unverified 与没做同分。实测原话:「没有内容足够长的导出文件可供
 * 分页/裁切检查」。
 *
 * 为什么这一条只能问、不能自己补:长文本字段是**故意**留空的。本文件同族的 `fixtures.mjs`
 * 第 2273 行那一支写着理由 —— 长文本是关于这条记录的散文(一个房型的说明、一道菜的来历),
 * 确定性生成器写不出一句是真的,硬写出来的 `寄养房型1号 的房型说明说明。` 恰好是 LABEL_ECHO
 * 这个门禁本来要拦的东西。所以这里报的是一道 `--review` 题,而 `--review` 正是那句散文该被
 * 写下来的地方;这个门禁的作用是顺带告诉作者:写多长才够导出能被检查。
 */
export function exportCroppingProblems(entities, fieldsByEntity) {
  const problems = [];
  for (const entry of (entities ?? []).filter(item => item?.mode === 'initial-data')) {
    const longText = (fieldsByEntity?.get?.(entry.entity) ?? [])
      .filter(field => LONG_TEXT_TYPES.has(String(field?.type ?? '').toLowerCase()));
    if (longText.length === 0) continue;
    const records = entry.records ?? [];
    if (records.length === 0) continue;
    const longest = Math.max(0, ...longText.flatMap(
      field => records.map(record => String(record?.[field.name] ?? '').trim().length),
    ));
    if (longest >= WRAPS_AT) continue;
    problems.push({
      entity: entry.entity,
      what: 'the export cannot be checked for wrapping or cropping on this data',
      detail: `the longest value across ${longText.map(field => field.name).join(', ')} is `
        + `${longest} character(s), and a PDF body line holds about ${PDF_LINE_CHARS} of them `
        + `(record-pdf.ts lays A4 out at 11pt over a ${595.28 - 54 * 2}pt content width), so `
        + `nothing wraps and neither wrappedLines nor addPage is ever exercised. A reviewer `
        + 'then cannot tell long content apart from truncated content, and the requirement is '
        + `recorded unverified — which scores the same as unbuilt. One value of ${WRAPS_AT}+ `
        + 'characters is enough. The generator leaves long text absent on purpose (no '
        + 'deterministic sentence about a record is true, and a fabricated one is the '
        + 'label-echo this gate exists to catch), so this is a question for the review shard '
        + '(`nocode fixtures <root> --review --split`), not something to synthesise here.',
    });
  }
  return problems;
}

/**
 * `entity-list-view.tsx` 的页长。那边是 `view.pageSize ?? PAGE_SIZE`,而实测 417 个包 4970 个
 * View 里**声明 `pageSize` 的是 0 个**,所以这个默认值就是每一张列表的真实页长。
 *
 * 抄一份而不 import:那是 `.tsx`,这里是 `.mjs`。两处必须一起改 —— 与 `seedListedIn` 复刻
 * `listedIn` 同一个约定。
 */
const LIST_PAGE_SIZE = 20;

/** 差多少行就能翻到第二页时才问 —— 一张 3 行的字典表离分页十万八千里,问它是噪音。 */
const WITHIN_REACH = LIST_PAGE_SIZE / 2;

/**
 * 分页和「大目录检索」能不能演练。
 *
 * 这一条的归因我判错过一次,记在这里省下下一轮:我先在 `new-sKills/templates/web-db-user` 里查
 * `pageSize`,看见它在 `business/types.ts` 声明着、`record-table.tsx` 既不分页也不切片,就断言
 * 「分页功能不存在,种子播多少行都没用」,并把这个结论写进了提交 `31431b53`。**那是错的。**
 * 那个目录里的 `record-table.tsx` 没有任何视图引用,是死件;nocode 真正渲染列表的是
 * `template-fragment/structures/entity-list-view.tsx`,它第 705 行就是
 * `paginateRecords(..., view.pageSize ?? PAGE_SIZE)`,第 1517 行有完整的上一页/下一页导航,
 * 而且 PDF / XLSX / CSV 三条导出路径也都在。
 *
 * 所以缺的确实是**行数**:分页那段 JSX 的条件是 `pagination.pages > 1`,页长 20,于是
 * 21 行才看得见第二页。评审拿 12 行的目录既翻不了页、也演练不了「大目录检索」,对应要求只能
 * 记成 unverified —— 而 unverified 直接算 0 分。实测原话「只播了 1 个商品,无法演练大目录
 * 检索」,`frappe-complex-03` 的 D1.2 拿的是 0。
 *
 * 只对**够得着**的表问(≥ 半页)。行数上限是词表供给不是策略:`openValueSupply` 的 cap 决定一张
 * 表能播出几行**不同**的记录,词表只分得出两个商品时硬播 21 行会被 `validateFixturePlan` 判成
 * 「repeats one record」整批退回。所以这里报的是「再补几行就能翻页」,不是「你必须有 21 行」。
 */
export function paginationRehearsalProblems(entities) {
  const problems = [];
  for (const entry of (entities ?? []).filter(item => item?.mode === 'initial-data')) {
    const rows = (entry.records ?? []).length;
    if (rows > LIST_PAGE_SIZE || rows < WITHIN_REACH) continue;
    problems.push({
      entity: entry.entity,
      what: 'pagination and large-catalogue search cannot be rehearsed on this data',
      detail: `${rows} record(s) against a page size of ${LIST_PAGE_SIZE}: the pager in `
        + `entity-list-view.tsx only renders when pages > 1, so ${LIST_PAGE_SIZE - rows + 1} `
        + 'more row(s) are what stands between this list and a second page. Below that a '
        + 'reviewer can neither page nor exercise search over a catalogue, and the '
        + 'requirement is recorded unverified — which scores the same as unbuilt. Raise it '
        + 'only as far as the vocabulary supports distinct rows; a seed that repeats one '
        + 'record is refused outright. Answer it in the review shard '
        + '(`nocode fixtures <root> --review --split`).',
    });
  }
  return problems;
}

/**
 * 「谁的行」那一列 —— 作用域说的是**哪一间**,这一列说的是**谁**。
 *
 * 和 `fixtures.mjs` 的 `AUTHORITY_FIELD` 同一族,但这里要把作用域本身排掉:`tenant` 在那个
 * 正则里,而它正是另一个维度。两列撞成一列时这条判据就退化成「有没有两个值」,而那个问题
 * 别处已经在问了。
 */
const OWNER_FIELD = /^(owner|ownerid|createdby|assignedto|salesperson|employee|staff|handler|负责人|经办人|员工|店员)$/iu;

function ownerFieldOf(fields, scopeName) {
  return (Array.isArray(fields) ? fields : []).find(field => field && typeof field === 'object'
    && field.name !== scopeName
    && (OWNER_FIELD.test(`${field.name ?? ''}`) || OWNER_FIELD.test(`${field.label ?? ''}`)));
}

/**
 * 跨作用域的对照组在不在。
 *
 * 一条按角色收窄的可见性规则,光有「两个租户」证明不了它对:要判断收窄得准不准,评审需要在
 * 同一张表里同时看到**两种越界**——同一个人在另一间门店的行(作用域拦不拦得住本人),和
 * 同一间门店里别人的行(所有者拦不拦得住同店)。少任何一种,这条规则只能记成 unverified,
 * 而 unverified 直接算 0 分。实测原话:「demo 数据里没有『本人跨门店销售 + 同门店他人销售』
 * 这一对」,`frappe-complex-03` 的 D1.17 拿的是 0。
 *
 * 三行就够,但必须是**这三行**:`(甲, A店)` `(甲, B店)` `(乙, A店)`。轮转两个租户只保证了
 * 第一种,`TENANTS[index % 2]` 配上同一个所有者时第二种恒缺 —— 而按「有几个租户」抽查时它
 * 看起来是齐的,这也正是这条判据要按组合去数、不按去重计数去数的原因。
 *
 * 同样只报不补:补一行要替作者决定「谁多了一间店」,那是 `--review` 的事。
 */
export function scopeContrastProblems(entities, fieldsByEntity) {
  const problems = [];
  for (const entry of (entities ?? []).filter(item => item?.mode === 'initial-data')) {
    const records = entry.records ?? [];
    if (records.length < 3) continue;
    const fields = fieldsByEntity.get(entry.entity) ?? [];
    const scope = scopeDimensionField(fields);
    const owner = scope ? ownerFieldOf(fields, scope.name) : undefined;
    if (!scope || !owner) continue;
    const pairs = records
      .map(record => [record?.[scope.name], record?.[owner.name]])
      .filter(([s, o]) => ![s, o].some(value => value === undefined || value === null || value === ''))
      .map(([s, o]) => [String(s), String(o)]);
    // 两个维度各自至少得有两个值,否则缺的是「值不够」而不是「组合不够」。
    const scopes = new Set(pairs.map(([s]) => s));
    const owners = new Set(pairs.map(([, o]) => o));
    if (scopes.size < 2 || owners.size < 2) continue;
    const byOwner = new Map();
    const byScope = new Map();
    for (const [s, o] of pairs) {
      byOwner.set(o, (byOwner.get(o) ?? new Set()).add(s));
      byScope.set(s, (byScope.get(s) ?? new Set()).add(o));
    }
    const sameOwnerTwoScopes = [...byOwner.values()].some(set => set.size >= 2);
    const sameScopeTwoOwners = [...byScope.values()].some(set => set.size >= 2);
    if (sameOwnerTwoScopes && sameScopeTwoOwners) continue;
    const missing = [
      sameOwnerTwoScopes ? null : `one ${owner.name} appearing under two different ${scope.name} values`,
      sameScopeTwoOwners ? null : `one ${scope.name} holding rows of two different ${owner.name} values`,
    ].filter(Boolean);
    problems.push({
      entity: entry.entity,
      what: 'the scoped-visibility rule cannot be rehearsed on this data',
      detail: `${records.length} record(s) span ${scopes.size} ${scope.name} value(s) and `
        + `${owners.size} ${owner.name} value(s), but the seed is missing ${missing.join(' and ')}. `
        + 'Judging whether a row-scoped rule is narrowed *correctly* needs both crossings '
        + 'present at once — the same person in another scope, and another person in the same '
        + 'scope. Counting distinct values per column cannot see this: pairing every row '
        + '1:1 across the two columns yields two values in each and still no contrast. '
        + 'Answer it in the review shard (`nocode fixtures <root> --review --split`).',
    });
  }
  return problems;
}

/** 关系列指着哪张表 —— 与 `fixture-relation-coherence.mjs` 的 `relationTarget` 同一句。 */
function relationTarget(field) {
  return field?.relationEntity
    ?? (typeof field?.relation === 'string' ? field.relation : field?.relation?.entity);
}

/**
 * 删除这条路能不能被演练。
 *
 * 评审的判据不是「有没有删除按钮」,是「拿这批数据走一遍删除会看见什么」,而那要求同一张表里
 * **两种行都在**:一条没有任何下游引用的(删得掉,演练得了删除本身),和一条挂着下游的
 * (删了要看历史还在不在)。少哪一种,对应的要求就只能记成 unverified —— 而 unverified 直接
 * 算 0 分,和功能没做同价。实测原话:「没有可安全删除、且已挂销售的一次性用户」,
 * `frappe-complex-03` 一份里 7 项 unverified,D1.12 拿的是 0。
 *
 * 只问被别的表指着的实体。没有任何入向关系的表删起来无非就是删掉,「保不保留历史」在它身上
 * 不是一个问题,报出来只是噪音。
 *
 * 这里报而不补:补一行「没人引用的」要凭空造一条记录,补一条「挂下游的」要改别人的表 ——
 * 两者都会推翻 `reconcileFixtureRelations` 刚配好的对。`--review` 才是答这类问题的那一趟。
 */
export function deletionRehearsalProblems(entities, fieldsByEntity) {
  const problems = [];
  const seeded = (entities ?? []).filter(entry => entry?.mode === 'initial-data');
  // 谁被引用了:把每一张表每一个关系列填过的标识都收进目标表的那个集合。
  const referenced = new Map();
  const inbound = new Map();
  for (const entry of seeded) {
    for (const field of fieldsByEntity.get(entry.entity) ?? []) {
      const target = relationTarget(field);
      if (!target) continue;
      inbound.set(target, (inbound.get(target) ?? 0) + 1);
      const hit = referenced.get(target) ?? new Set();
      for (const record of entry.records ?? []) {
        const value = record?.[field.name];
        if (value === undefined || value === null || value === '') continue;
        hit.add(String(value));
      }
      referenced.set(target, hit);
    }
  }
  for (const entry of seeded) {
    const records = entry.records ?? [];
    // 一条都引用不到这张表时不问:那是「还没接上关系」,`fixture-relation-coherence` 的账。
    if (!inbound.has(entry.entity) || records.length < 2) continue;
    const hit = referenced.get(entry.entity) ?? new Set();
    const identities = records.map(record => String(record?.[entry.identityField]));
    const free = identities.filter(identity => !hit.has(identity)).length;
    const linked = identities.length - free;
    if (free !== 0 && linked !== 0) continue;
    const [missing, why] = free === 0
      ? ['no record here is free of downstream references',
        'every row is named by another table, so there is none a reviewer can delete to '
        + 'exercise the delete path at all']
      : ['no record here carries a downstream reference',
        'no row is named by another table, so deleting one proves nothing about whether '
        + 'history survives it'];
    problems.push({
      entity: entry.entity,
      what: 'the delete path cannot be rehearsed on this data',
      detail: `${missing}: ${records.length} record(s), ${linked} referenced and ${free} free — `
        + `${why}. Both kinds have to exist on an entity ${inbound.get(entry.entity)} other `
        + 'field(s) point at, or the requirement is recorded unverified — which scores the same '
        + 'as unbuilt. Answer it in the review shard (`nocode fixtures <root> --review --split`).',
    });
  }
  return problems;
}
