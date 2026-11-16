// Building the domain when no industry pack carries it.
//
// The resolver never fails, it degrades: `冷链仓储温控管理平台` lands on
// `toc/professional-landing` with one entity and no state machines. Forge reports
// that honestly -- `WARNING: NO INDUSTRY PACK MATCHED` -- and then asked for a lot:
// hand-author `pack.json`, `app-definition.json` and `visual-recommendation.json`
// against two JSON schemas, then re-run `brief --local-pack`. It works; it was proven
// end to end on the cold-chain prompt. It is also three files and two schemas between
// a request and a product, which is why the recorded run that hit this case gave up
// instead.
//
// The three files are almost entirely boilerplate. The part that is not -- entities,
// their fields, their state machines, the roles and what they may do -- is the part a
// reader of the prompt can write directly, and is the same shape `forge extend`
// already takes. So this takes that shape and synthesizes the rest.
//
// What it does not do is guess the business content. Copying another pack's entities
// is how a product ends up describing an industry nobody asked for, and a command
// that invented a lifecycle would be worse than the fallback it replaces.

import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { isUniversalKnowledge } from './universal-knowledge.mjs';
import { COLUMN_DIGEST_TAIL, columnNameOf } from './ingest.mjs';
import { deriveActorSubjects } from './actor-subject.mjs';
import { handwrittenRelations } from './handwritten-relations.mjs';
import { validateExtension } from './extend-contract.mjs';
import { drawsRowControls, grantedVerbs, maintainsCollection } from './view-actions.mjs';
import { resolveVisualSystem } from './lib/visual-system.mjs';
import { compileEvalAccessPins } from './lib/eval-access-pins.mjs';
import {
  landedClauseSentence, unreadableClauseReason, whereClausesRead,
} from './lib/rollup-where-clauses.mjs';
import { industryViewPriors } from './industry-view-prior.mjs';
import { malformedWorkflowRecipients, unwritableWorkflowRecords } from './contract-defects.mjs';
import {
  asciiSlug,
  assertCommandReferences,
  assertQueryReferences,
  normalizeContractEntries,
  normalizeFieldNames,
  normalizeViewIds,
  viewRouteParams,
  viewRoutePaths,
} from './lib/contract-commands.mjs';

const SLUG = /^[a-z0-9][a-z0-9-]*$/u;

function slugify(name) {
  return asciiSlug(name) ?? 'authored-domain';
}

// The keywords the resolver matches on. Derived from the domain itself rather than
// asked for: this pack exists to be selected by exactly one prompt, the one that just
// failed to match anything, and its own entity labels are what that prompt said.
function keywordsFrom(payload) {
  const terms = new Set();
  for (const entity of payload.entities ?? []) {
    if (entity.label) terms.add(entity.label);
    if (entity.name) terms.add(entity.name);
  }
  if (payload.name) terms.add(payload.name);
  return [...terms].slice(0, 40);
}

// The audience the resolver already decided for this prompt.
//
// `bootstrap-selection` resolves it from the prompt independently and refuses a local
// pack that disagrees -- `LOCAL_PACK_AUDIENCE_MISMATCH: resolved audience is toc,
// local pack targets tob`. Defaulting to `tob` therefore wrote a pack that could not
// be scaffolded, and said so two commands later in someone else's error.
// Whether the request itself named an audience, as opposed to one being scored from it.
async function promptAudience(root) {
  const { readFile } = await import('node:fs/promises');
  const prompt = await readFile(path.join(root, 'forge/user-prompt.md'), 'utf8').catch(() => '');
  if (!prompt.trim()) return null;
  const { assetPaths } = await import('./lib/assets.mjs');
  const { scripts } = await assetPaths();
  const { promptDeclaresAudience } = await import(path.join(scripts, 'resolve-industry-prompt.mjs'));
  return promptDeclaresAudience(prompt);
}

// The languages the request names as its *interface's* languages, read off the request
// itself rather than off the payload. `promptAudience` above reads the same file for the
// same reason: a declaration in the request is the one thing a declaration in the payload
// can contradict.
async function promptInterfaceLanguages(root) {
  const { readFile } = await import('node:fs/promises');
  const prompt = await readFile(path.join(root, 'forge/user-prompt.md'), 'utf8').catch(() => '');
  if (!prompt.trim()) return [];
  const { assetPaths } = await import('./lib/assets.mjs');
  const { scripts } = await assetPaths();
  const { namedLanguages } = await import(path.join(scripts, 'generation-locale.mjs'));
  return namedLanguages(prompt, { interfaceOnly: true });
}

async function resolvedBrief(root) {
  const { readFile } = await import('node:fs/promises');
  return readFile(path.join(root, 'forge/brief.json'), 'utf8')
    .then(text => JSON.parse(text).domain ?? null)
    .catch(() => null);
}

// The locale, declared on the pack rather than left to be guessed from its strings.
//
// Every shipped pack declares one. An authored pack did not, and `inferContractLocale`
// falls back to a first-match-wins script sniff over every string in the contract:
// kana anywhere makes the whole contract ja-JP, hangul makes it ko-KR. A Chinese
// restaurant with one Japanese dish name -- `お通し` on an otherwise Chinese menu --
// therefore read as Japanese against a zh-CN target, which skips the "already in the
// target language" shortcut in `assertLocalizationCoverage` and demands a translation
// for *every* string in the contract, against a `messages` map that is empty for a pack
// authored minutes ago. `LOCALIZATION_COVERAGE_MISSING`, listing the product's own
// labels, on a product already written in the language it ships in.
//
// A borrowed dish name does not change what language a contract is authored in, so the
// answer is to state it rather than infer it. Declared, `inferContractLocale` returns
// on its first line and never sniffs.
function declaredLocale(domain) {
  return domain?.generationLocale?.locale ?? null;
}

// Which tier resolved it -- `resolveGenerationLocale`'s own `explicit` / `named` /
// `market` / `script` / `default`. Read alongside `declaredLocale` because the two
// weakest tiers are a guess about the *writer*, not evidence about the product, and
// `localeMismatch` below only has anything useful to say about those.
function declaredLocaleSource(domain) {
  return domain?.generationLocale?.languageSource ?? null;
}

// The scripts a resolved locale's *labels* are expected to read as. Not a strict
// one-to-one with `generation-locale.mjs`'s `BRIEF_SCRIPT_ALIASES` -- Japanese labels
// are legitimately kanji-heavy with little or no kana in them (`顧客`, `注文`), so `ja-JP`
// accepts `Han` too. Every locale not listed is a Latin-script one (`pt-BR`, `en-US`,
// `es-ES`, ...), which is the default below rather than forty repeated entries.
const LOCALE_SCRIPTS = {
  'zh-CN': ['Han'],
  'ja-JP': ['Hiragana', 'Han'],
  'ko-KR': ['Hangul'],
  'ar-SA': ['Arabic'],
};
// 产品会印在屏幕上的每一句话。
//
// `declaredLabels` 是回声门的输入，它只该收实体和字段的标签——一个 View 的标题、导航条目、
// 侧栏那句 `subtitle` 都不必出现在请求里。文字类闸门问的却是另一个问题：读者会不会看到一种
// 他不读的文字。那就得把读者看得到的全收进来。
//
// 交付出去的那一台的漏法：`subtitle` 是中文（`Pioneer 医疗实验室管理系统 — 患者建档、检验
// 目录、支付收据…`），它在 `tob` 侧栏的品牌名下面每一页都印着，而当时没有任何一处读它。
// View 的标题也一样：这个函数以前读 `view.label`，而载荷契约里那个键叫 `title`。
function printedStrings(payload) {
  const strings = [...declaredLabels(payload)];
  if (payload?.subtitle) strings.push(String(payload.subtitle));
  for (const view of payload?.views ?? []) {
    if (view?.title) strings.push(String(view.title));
    for (const metric of view?.metrics ?? []) {
      if (metric?.label) strings.push(String(metric.label));
    }
  }
  for (const entry of payload?.navigation ?? []) {
    if (entry?.label) strings.push(String(entry.label));
    if (entry?.group) strings.push(String(entry.group));
  }
  for (const query of payload?.queries ?? []) {
    if (query?.label) strings.push(String(query.label));
  }
  return strings;
}

const SCRIPT_PATTERNS = [
  ['Han', /\p{Script=Han}/gu],
  ['Hiragana', /[\p{Script=Hiragana}\p{Script=Katakana}]/gu],
  ['Hangul', /\p{Script=Hangul}/gu],
  ['Arabic', /\p{Script=Arabic}/gu],
  ['Latin', /\p{Script=Latin}/gu],
];

// The script a batch of strings actually reads as, counted rather than first-match-wins
// -- the exact shape that made per-string sniffing unusable for `inferContractLocale`
// (see `declaredLocale`'s comment: one Japanese dish name on a Chinese menu read the
// whole contract as Japanese). Refused below a sample floor and a clear-majority
// threshold for the same reason: a handful of borrowed words must not flip the verdict.
function dominantScript(text) {
  const counts = SCRIPT_PATTERNS.map(([script, pattern]) => [script, (text.match(pattern) ?? []).length]);
  const total = counts.reduce((sum, [, count]) => sum + count, 0);
  if (total < 20) return null;
  const [script, count] = counts.reduce((best, entry) => (entry[1] > best[1] ? entry : best));
  return count / total >= 0.7 ? script : null;
}

// Every `label` the payload declares -- the text a reader of the delivered product
// actually sees, never `name` (an identifier) and never the request prose, which
// `generationLocale` already resolved against.
function declaredLabels(payload) {
  const labels = [];
  for (const entity of payload.entities ?? []) {
    if (entity.label) labels.push(entity.label);
    for (const field of entity.fields ?? []) {
      if (field.label) labels.push(field.label);
      for (const option of field.options ?? []) if (option?.value) labels.push(String(option.value));
    }
  }
  for (const view of payload.views ?? []) if (view.label) labels.push(view.label);
  for (const role of payloadRoleList(payload)) if (role?.label) labels.push(role.label);
  for (const action of payload.actions ?? []) if (action.label) labels.push(action.label);
  return labels;
}

// `normalizeRoles` accepts three shapes -- a list, `{defaultRole, roles: [...]}`, and
// the id-keyed map the compiler itself reads -- and this file's own label collector
// accepted only the first, `for (const role of payload.roles)`. A real payload
// authored in the documented map shape crashed the whole command with a bare
// `TypeError: object is not iterable` out of `localeMismatch`, before any of derive's
// own coded blockers could speak. One reader of `payload.roles`, shared, so the two
// cannot drift apart again.
function payloadRoleList(payload) {
  const given = payload.roles;
  if (!given) return [];
  if (Array.isArray(given)) return given;
  if (Array.isArray(given.roles)) return given.roles;
  const map = given.roles && typeof given.roles === 'object' ? given.roles : given;
  return Object.entries(map)
    .filter(([key]) => key !== 'defaultRole')
    .map(([roleId, role]) => (role && typeof role === 'object' ? { id: roleId, ...role } : { id: roleId }));
}

// A field's `label` is a noun -- what a reader calls the thing, not an instruction to
// them. `请选择月份`/`请输入企业ID`/"Please select a month" read fine as a form's
// placeholder text and never as a column header naming what the column holds, and a
// payload assembled by scraping an existing product's screens (an admin settings page
// full of `请输入AgentID`, `请输入schema`, single-character day-of-week columns `一`
// through `日`, a bare `操作` for an actions column, style-option labels like `圆点`/
// `方点`) carries the placeholder straight through as if it were the field's name --
// nothing about the shape is malformed, so nothing before this catches it, and it
// reaches a rendered column header exactly as scraped. Named narrowly on purpose: a
// short or terse real field name is common and not this pattern's business, only a
// label that opens with an imperative asking the reader to do something is.
// 一份列剖析摘要被整行当成了标签。
//
// `forge data` 每列打印一行 `<名字> <类型> <非空>/<总行数> <去重数>u`,给写 payload 的人读。
// 一份交付的进货台账把整行抄进了字段 `label`,于是产品的每个表头都印着
// 「购买日期 STRING 105/105 60U」——表头的大写样式还把 `60u` 变成 `60U`,读起来更像
// 某种正式的类型声明。表头、表单、详情页、CSV 导出,每一处印的都是它。
//
// 剥掉而不是拒绝:剥完剩下的正是那一列真正的名字,而这串尾巴没有任何产品会想要。
// 拒绝会让作者在一次往返之后手工做同一件事,而这件事这里做得比谁都准——模式就在
// 产生它的那个文件里导出,只有一处定义。
function columnDigestLabels(payload) {
  const found = [];
  for (const entity of payload.entities ?? []) {
    for (const field of entity.fields ?? []) {
      const label = String(field.label ?? '');
      if (!COLUMN_DIGEST_TAIL.test(label)) continue;
      const cleaned = columnNameOf(label);
      // 剥完是空串就不动它:那是一份连列名都没有的摘要,交给别的检查去说。
      if (!cleaned) continue;
      found.push({ entity: entity.name, field: field.name, was: label, now: cleaned });
      field.label = cleaned;
    }
  }
  return found;
}

// 一个实体的字段叫 `field3` / `extra5` / `原始扩展列3`,那它不是一条业务记录,是个桶。
//
// 附件把 24 个台账折成 3 个通用实体时,这就是它产生的形状 —— 行照样导得进去,每一道门照样
// 是绿的,而产品的列头印着「原始字段1」,导航从 35 个业务destination(雪糕采购 / 礼盒库存 /
// 团建费用 / 心愿单)缩成 17 个桶。差别不在数据,在导航说的是业务还是导入器。
//
// 语料标定:416 个 pack 的 1,453 个实体、11,198 个字段里,这样命名的有 **0 个**。所以这个
// 信号在写对了的产品上零误报。
//
// 仍然是报告而不是拒绝,而且要过半才报:一列**源文件自己就没有表头**时,给它 `extra1` 是诚实的
// ——`brief` 的 `unnamedColumns` 正是这种列。一两个这样的字段是那种情况;半数以上不是。
const ORDINAL_FIELD = /^(?:field|extra|column|col|value|attr|prop)[_-]?\d+$|^(?:原始)?(?:字段|列|扩展列|补充列|附加列)\d+$/iu;

// 判形状,不判前缀。
//
// 上一版给了一张前缀表(`field` / `extra` / `column` / …),下一次跑就换了个拼法走过去了:
// `sourceColumn1` … `sourceColumn18`,一个实体 18 个,首页照旧印着编号列。这是本轮第四次
// 同一个形状 —— 门钉在某种写法上,改写法就绕过去了。所以改成问结构:同一个词干带数字后缀,
// 后缀排序后正好是 1..n。占位列是这样长的,真实的列不是。
//
// 合法的那一种恰好被这条区分开:`购买数量（1.19）`… 编译成 `purchase0119` / `purchase0120` /
// `purchase0204`,后缀是日期不是序号,不连续、不从 1 起 —— 而附件指引里明写着那一串「是 N 个
// 字段不是一个」,不能误伤。
//
// 语料标定:1,453 个实体里命中 0 个。
function ordinalRuns(fields) {
  const byStem = new Map();
  for (const field of fields) {
    const match = String(field.name ?? '').match(/^(.*?)[_-]?(\d+)$/u);
    if (!match || !match[1]) continue;
    (byStem.get(match[1]) ?? byStem.set(match[1], []).get(match[1])).push(Number(match[2]));
  }
  return [...byStem].filter(([, ordinals]) => ordinals.length >= 3
    && [...ordinals].sort((left, right) => left - right).every((value, index) => value === index + 1));
}

function bucketEntities(payload) {
  const found = [];
  for (const entity of payload.entities ?? []) {
    const fields = entity.fields ?? [];
    if (fields.length < 4) continue;
    const stems = ordinalRuns(fields).map(([stem]) => stem);
    const numbered = fields.filter(field =>
      ORDINAL_FIELD.test(String(field.name ?? '')) || ORDINAL_FIELD.test(String(field.label ?? ''))
      || stems.some(stem => new RegExp(`^${stem}[_-]?\\d+$`, 'u').test(String(field.name ?? ''))));
    if (numbered.length >= 3 && numbered.length * 2 >= fields.length) {
      found.push({
        entity: entity.name,
        label: entity.label ?? entity.name,
        numbered: numbered.length,
        of: fields.length,
        fields: numbered.slice(0, 6).map(field => field.label ?? field.name),
      });
    }
  }
  return found;
}

const PLACEHOLDER_LABEL = /^(请(选择|输入|填写|填入|设置|上传)|please\s+(select|enter|choose|fill|type|upload)\b|(select|enter|choose)\s+an?\b)/iu;

function placeholderFieldLabels(payload) {
  const found = [];
  for (const entity of payload.entities ?? []) {
    for (const field of entity.fields ?? []) {
      if (field.label && PLACEHOLDER_LABEL.test(field.label.trim())) {
        found.push({ entity: entity.name, field: field.name, label: field.label });
      }
    }
  }
  return found;
}

// The gap `declaredLocale`'s own comment names and does not close: `resolveGenerationLocale`
// reads the request's prose, never the domain it describes, so a request written in one
// script about a product whose own labels are authored in a different one resolves the
// prose's script alone and carries it straight into `app.locale` -- silently, because
// nothing downstream reads the labels either. A recorded run wrote a Chinese request for
// a Brazilian municipal cemetery, authored the payload itself in Portuguese labels
// (`"Nome completo"`, `"Falecido"`, ...), and got `zh-CN` back: the prompt named neither
// a language nor a market in words the resolver's alias lists recognise (see
// `generation-locale.mjs`'s own note on `MARKET_ALIASES` -- "a brief about Corumbiará
// could produce no market signal at all"), so it fell to the prompt's own script, the
// weakest of its four tiers. This does not resolve the locale any better -- guessing the
// *right* one from the labels is the same unreliable move `inferContractLocale` already
// moved away from -- it only says the two disagree, the same day the labels were written
// and the resolved locale is one field away from whoever is holding the payload.
//
// Scoped to the two weak tiers on purpose: `explicit`, `named` and `market` are all a
// declared choice, by the payload's own `locale` or by words the request used on
// purpose, and a label script that disagrees with a declared choice is not this
// function's business to relitigate.
// ISO 4217, or nothing. `open-shell.mjs` applies the same `^[A-Za-z]{3}$` test before it
// writes the contract, so a value that fails here would be dropped there anyway — and
// dropped is exactly the failure being fixed. Refusing names the typo while the author is
// still holding the payload.
//
// Absent is a legitimate answer and not a defect: a product whose money is in its own
// region's currency wants the locale convention, which is what `contractCurrency` falls
// back to. This only exists for the products where the two differ.
function currencyOf(payload) {
  const declared = payload?.currency;
  if (declared === undefined || declared === null || declared === '') return {};
  if (typeof declared !== 'string' || !/^[A-Za-z]{3}$/u.test(declared.trim())) {
    throw new Error(
      `DERIVE_INVALID: \`currency\` is ${JSON.stringify(declared)}, which is not an ISO 4217 `
      + 'code. Write the three-letter code — "USD", "BRL", "IQD" — or leave the key out and '
      + "the product's locale decides.",
    );
  }
  return { currency: declared.trim().toUpperCase() };
}

// 列名里写着一种货币,而这个产品会用另一种把它印出来。
//
// 一份 `currency` 类型的字段,标签里带着 `USD`、`IQD`、`(USD)`、`美元` 这样的字样,是作者在
// 说这一列的钱是哪一种 —— 而它被印成什么由 `locale` 的地区惯例或产品级 `currency` 决定,
// 两者对不上时没有任何东西会喊。一家巴格达实验室的验收记的就是这个:「金额虽标注 USD/IQD,
// 却普遍显示沙特里亚尔符号」,`ar-SA` 的地区推出了第三种货币,而产品自己在两个列名里把答案
// 写得清清楚楚。
//
// 报告而不是自动改:标签里出现一个代码不等于这一列就是那种货币(「USD 汇率」是一列汇率),
// 而把 `currency` 从一段标签里猜出来写进契约,是这个编译器替作者做业务判断。它要说的只有
// 一句:你写了两个不同的答案,而屏幕上只会出现一个。
const CURRENCY_WORDS = {
  USD: /\bUSD\b|美元|دولار/iu,
  EUR: /\bEUR\b|欧元|يورو/iu,
  GBP: /\bGBP\b|英镑/iu,
  JPY: /\bJPY\b|日元/iu,
  CNY: /\bCNY\b|\bRMB\b|人民币/iu,
  IQD: /\bIQD\b|第纳尔|دينار/iu,
  SAR: /\bSAR\b|里亚尔|ريال/iu,
  AED: /\bAED\b|迪拉姆|درهم/iu,
  BRL: /\bBRL\b|雷亚尔/iu,
  INR: /\bINR\b|卢比/iu,
  TRY: /\bTRY\b|里拉/iu,
};

// 一份契约里彼此不认识的那些实体。
//
// 关系是单向声明的,所以「这个实体连着别人吗」要两个方向都问:它指着谁,以及谁指着它。两边都
// 没有的那个实体,在产品里就是一张自己活着的表 —— 进得去、出不来,任何跨实体的任务都要人自己
// 去另一个列表里按名字找。
//
// 一份实验室控制台的验收把这件事分成四条记了下来,合起来占了一半以上的权重:
//   D1「把现有独立 CRUD 实体连接为可核验的患者就诊交易链」
//   D8.2「跨实体任务需自行寻找同名记录,缺少上下文交接」(核心旅程 0.25)
//   D4「以单一订单/就诊交易作为金额事实来源,消除重复手工录入」
//   D7「减少'实体很多但关系薄'的演示感」
// 四条读起来像四个设计问题,而它们同一个成因:这份契约声明了实体,没声明它们之间的事。
//
// 报告而不是补:哪两个实体之间**应该**有关系,以及那条关系叫什么,只有写请求的人答得上 ——
// 而在这一刻答它最便宜,整个领域还是一份 payload。
export function isolatedEntityReport(payload) {
  const entities = payload?.entities ?? [];
  if (entities.length < 2) return null;
  const pointsAt = new Map();
  const pointedAtBy = new Map();
  for (const entity of entities) {
    for (const field of entity.fields ?? []) {
      if (field?.type !== 'relation' || !field.relationEntity) continue;
      const target = String(field.relationEntity);
      pointsAt.set(entity.name, (pointsAt.get(entity.name) ?? 0) + 1);
      pointedAtBy.set(target, (pointedAtBy.get(target) ?? 0) + 1);
    }
  }
  const isolated = entities
    .map(entity => entity.name)
    .filter(name => !pointsAt.has(name) && !pointedAtBy.has(name));
  if (isolated.length === 0) return null;
  const share = isolated.length / entities.length;
  return {
    entities: isolated,
    total: entities.length,
    note: `${isolated.length} of ${entities.length} entities declare no relation in either `
      + 'direction — nothing points at them and they point at nothing. Each is a table that '
      + 'lives on its own: a reader who needs one beside another has to open a second list '
      + 'and match by name, because no detail page can show the other.',
    decide: 'Add the relation the request already implies — a `relation` field with '
      + '`relationEntity` on whichever side holds the reference (the payment names its '
      + 'patient, not the other way round). `useRelatedRecords` then gives every detail page '
      + 'its downstream records and `useRecordTrail` its breadcrumb, with no per-entity code. '
      + 'An entity that genuinely stands alone — a settings table, a lookup — is fine here.',
    // 一半以上都是孤岛时,这不是漏了一两条关系,是这份领域根本没被当成一条链来写。
    ...(share >= 0.5
      ? {
        severity: 'most of this domain',
        detail: 'More than half of the entities are isolated, which is what an acceptance '
          + 'review reads as 「实体很多但关系薄」 — a product that demonstrates CRUD rather '
          + 'than a business. Read the request again for the chain it describes (an order, a '
          + 'visit, a case) and declare it before scaffolding.',
      }
      : {}),
  };
}

export function currencyLabelDisagreement(payload) {
  const money = (payload?.entities ?? []).flatMap(entity => (entity.fields ?? [])
    .filter(field => ['currency', 'money', 'price', 'amount'].includes(String(field?.type ?? '')))
    .map(field => ({ entity: entity.name, field })));
  const named = new Map();
  for (const { entity, field } of money) {
    // 字段自己声明了 `currency` 的,作者已经答过这一列了,不用问第二遍。
    if (typeof field.currency === 'string' && field.currency) continue;
    const text = `${field.label ?? ''} ${field.name ?? ''}`;
    for (const [code, pattern] of Object.entries(CURRENCY_WORDS)) {
      if (!pattern.test(text)) continue;
      const held = named.get(code) ?? [];
      held.push(`${entity}.${field.name}`);
      named.set(code, held);
      break;
    }
  }
  if (named.size === 0) return null;
  const declared = typeof payload?.currency === 'string' && payload.currency
    ? payload.currency.trim().toUpperCase()
    : null;
  const codes = [...named.keys()].sort();
  // 两种以上:产品级的键无论填哪一个都有一半是错的。
  if (codes.length > 1) {
    return {
      codes,
      columns: Object.fromEntries(named),
      reason: `${codes.length} currencies are named in this product's own column labels `
        + `(${codes.join(', ')}), and one product-level \`currency\` can only format one of them.`,
      decide: 'Declare `currency` on each of those fields — a `currency`-typed field takes its '
        + 'own ISO 4217 code, which outranks the product-level key and the locale\'s region '
        + 'convention. A delivered lab console left them all to the locale and printed Saudi '
        + 'riyals on columns headed USD and IQD.',
    };
  }
  // 一种,而它和产品声明的(或地区推出的)对不上。
  const [only] = codes;
  if (declared === only) return null;
  return {
    codes,
    columns: Object.fromEntries(named),
    reason: declared
      ? `column labels name ${only} and this payload declares \`currency: "${declared}"\`.`
      : `column labels name ${only} and this payload declares no \`currency\`, so every amount `
        + `is formatted in whatever \`${payload?.locale ?? 'the locale'}\`'s region implies.`,
    decide: `Set \`currency: "${only}"\` on the payload, or on those fields individually if the `
      + 'product holds more than one kind of money.',
  };
}

// 请求点名了一种从右往左写的界面语言,而这个产品声明的 locale 不是它。
//
// RTL 一直是接好的:`main.tsx` 按 `CONTRACT.locale` 设 `documentElement.dir`,一份 `ar-SA`
// 的合同渲染出来就是 `dir="rtl"`(实测过)。它是**按声明的那一种语言**翻方向的,而不是按标签
// 里出现过哪些文字 —— 所以一个 `en-US` 的产品即使每个标签都带一段阿拉伯语,整份文档仍然
// 是 LTR,而且没有任何一道闸门会说话:合同自洽,`document-language` 门是绿的(它问的是
// 「文档有没有按合同来」,而这里合同本身就是 en-US),标签也确实是产品自己声明的语言之一。
//
// 实测的那一份:PRD §8 写着「系统需支持阿拉伯语和英语双语界面(至少患者姓名和收据)」,
// payload 声明 `en-US`,交付评审判「阿拉伯语缺少 RTL、lang 和真正的语言切换」,无障碍与
// 双语 4/8。三条里有两条不是产品坏了 —— 是这个决定在授权那一刻被静默地做掉了,而做它的人
// 没被告知这一按下去 RTL 就没了。
//
// 报告,不是拒绝。一份点名 ar + en 的请求交付一台英文控制台是完全正当的选择;不正当的是
// 没人知道自己选过。
//
// 和 `main.tsx` 的 `RTL_LANGUAGES` 逐字相同,而且必须相同:那一份是真正决定 `dir` 的,这一份
// 只是预告它。`interface-direction.test.mjs` 把两处钉在一起。
const RTL_LANGUAGES = new Set(['ar', 'he', 'fa', 'ur', 'ps', 'sd', 'yi']);

const baseLanguage = tag => String(tag ?? '').split(/[-_]/u)[0].toLowerCase();

/** 请求点名、而这个产品不会以它的方向出货的语言,或 `null`。 */
export function interfaceDirectionLoss(resolvedLocale, interfaceLanguages = [], translations = null) {
  const requested = [...new Set((interfaceLanguages ?? [])
    .filter(tag => RTL_LANGUAGES.has(baseLanguage(tag))))];
  // 请求没点名 RTL 语言,就没有方向可丢。
  if (requested.length === 0) return null;
  // 产品本来就以那个方向出货 —— `main.tsx` 会把 `dir` 设成 `rtl`,没什么可说的。
  if (!resolvedLocale || RTL_LANGUAGES.has(baseLanguage(resolvedLocale))) return null;
  // 第二套标签里带着那门 RTL 语言,方向也没丢:`main.tsx` 按**选中的**语言设 `dir`
  // (`manus.language` 存过、且在 `translations` 里的那一个),`localized-contract.ts` 用同一个
  // 键换整套标签。一份点名「阿拉伯语、法语、英语、西班牙语」四门的请求,默认 en-US、
  // `translations` 里有 ar-SA 的完整标签集,选阿拉伯语就是一页 RTL 的阿拉伯语产品 ——
  // 而这道门原来只看 `locale`,把它当成「英文控制台带阿拉伯语尾巴」那种形状拒掉,且明说
  // 「没有别的答案的标志」。要求标签集非空:一个空对象只是把键写上了,换不出任何一个字。
  const translated = Object.entries(translations ?? {})
    .filter(([, table]) => table && typeof table === 'object' && Object.keys(table.entities ?? {}).length > 0)
    .map(([tag]) => baseLanguage(tag));
  if (requested.every(tag => translated.includes(baseLanguage(tag)))) return null;
  return { requested, shipping: resolvedLocale };
}

function localeMismatch(resolvedLocale, source, payload) {
  if (!resolvedLocale || (source !== 'script' && source !== 'default' && source)) return null;
  const expected = LOCALE_SCRIPTS[resolvedLocale] ?? ['Latin'];
  const labels = declaredLabels(payload);
  const found = dominantScript(labels.join(' '));
  if (!found || expected.includes(found)) return null;
  return {
    detail: `the locale resolved to "${resolvedLocale}" from the request's own script (no `
      + 'language or market was named in it), but this payload\'s own labels — e.g. '
      + `${labels.slice(0, 3).map(label => `"${label}"`).join(', ')} — read as ${found} script, `
      + `not the script "${resolvedLocale}" implies.`,
    resolvedLocale,
    labelScript: found,
    labels: labels.slice(0, 6),
  };
}

// 这一条从警告升成拒绝的理由,以及它为什么可以。
//
// 它以前是 `WARNING_LOCALE_MISMATCH`,而一条报告是可以被写过去的东西 —— 一份交付的巴西
// 市政公墓纪念门户就写过去了:请求是中文写的、正文里只出现市镇名 `Corumbiará` 而没有出现
// 「巴西」,于是 locale 从**请求的文字**落到 zh-CN,`derive` 把实体和标签写成了葡萄牙语,两边
// 对不上。验收把结果读成内容可信度问题:「面向巴西公墓的公共产品完全使用中文」。警告当时就
// 在报告里,它说对了,然后运行继续。
//
// 语料标定,417 个已发布 pack,用的是下面这两条同一份判据(`dominantScript` 的 20 字取样下限
// 和 0.7 多数阈值):**298** 个标签主导 Han、**30** 个主导 Latin、**89** 个没有主导文字。最后
// 那 89 个这道门恒静默 —— 判不出主导文字就 `return null`,这是它的噪声下限,不是它的判断。
//
// 所以最坏情况是:一份**中文请求**产出了那 30 个拉丁标签形状之一,会被退回。而那正是要退的:
// 一个中文请求写出一整套英文标签的产品,要么该显式声明 `locale: "en-US"`,要么就是这个缺陷
// 本身。退回带着改法,一个键就能过 —— `payload.locale` 一写,`localeSource` 就是 `explicit`,
// 这道门在第一行返回。它拦的是**沉默**,不是拦某种语言。
function localeMismatchRefusal(mismatch) {
  return new Error(
    `DERIVE_INVALID: ${mismatch.detail} A product whose chrome and whose own labels are in `
    + 'two different languages ships as a half-translated console, and every gate downstream '
    + 'measures the product against this payload rather than against the reader — so nothing '
    + 'else will say it. Declare which language this product speaks: add '
    + `\`"locale": "${mismatch.labelScript === 'Latin' ? 'pt-BR' : mismatch.resolvedLocale}"\` `
    + '(or whichever tag is right) to this payload if the labels are the product\'s language, '
    + `or rewrite the labels in the script "${mismatch.resolvedLocale}" implies if the request's `
    + 'language is. Labels read: '
    + `${mismatch.labels.map(label => JSON.stringify(label)).join(', ')}.`,
  );
}

// 一个产品自己的标签里,出现了它声明的语言都不使用的文字。
//
// `localeMismatch` 上面看不见这一类:它在第一行就对显式 `locale` 返回,而且它问的是**主导**
// 文字。这一类恰恰是少数派——整份标签写在产品自己的语言里,只有一小撮字符是别处来的。
//
// 实测出来的那份产品长这样:PRD 用中文写、§8 明确要求阿拉伯语和英语双语界面,payload 声明
// `en-US`、标签写成 `Patients · المرضى`,然后为了过上面那道回声门,把请求里的中文词逐个前置
// 成了 `测试订单 · Ordered tests · الفحوصات المطلوبة`。每一道下游闸门都是绿的——它们量的是
// 产品对不对得上 payload——交付出去的控制台在一个 `en-US` 产品里把表名印成中文,收到的第一句
// 反馈就是「还是有中文啊」。少数派的那种文字不是写给读者的,是从**请求**里搬过来的。
//
// 语料标定:416 个已发布的 pack,标签里同时出现两种非拉丁文字的有 **0 个**——278 个
// Han+Latin、117 个纯 Han、21 个纯 Latin。所以「产品声明的语言之外的文字」在这份语料上零误报。
//
// 占比上限是故意的。整份标签都写在这种文字里,说明是 `locale` 写错了而不是标签被掺了,那是
// 另一个缺陷、另一句话,交给 locale 那几道门;这里只管掺进来的那一小撮。
const ALIEN_LABEL_SHARE = 0.3;
// 一个字符的意外(一个借词、一个符号)不该退回整份 payload。
const ALIEN_LABEL_MIN_LABELS = 2;

// `LOCALE_SCRIPTS` 的键是完整标签,而请求里点名的语言未必带同一个地区(`ar` / `ar-IQ` /
// `ar-SA` 都指同一种文字),所以按语言子标签查。查不到的都是拉丁文字的语言。
function scriptsOfLanguage(tag) {
  const language = String(tag ?? '').split('-')[0].toLowerCase();
  const key = Object.keys(LOCALE_SCRIPTS)
    .find(locale => locale.split('-')[0].toLowerCase() === language);
  return key ? LOCALE_SCRIPTS[key] : ['Latin'];
}

export function alienLabelScript(payload, interfaceLanguages = []) {
  const spoken = [...new Set([payload?.locale, ...interfaceLanguages].filter(Boolean))];
  if (spoken.length === 0) return null;
  const allowed = new Set(['Latin', ...spoken.flatMap(scriptsOfLanguage)]);
  const labels = printedStrings(payload);
  const counts = SCRIPT_PATTERNS
    .map(([script, pattern]) => [script, (labels.join(' ').match(pattern) ?? []).length]);
  const total = counts.reduce((sum, [, count]) => sum + count, 0);
  // `dominantScript` 用的同一个取样下限:字太少的时候比例什么都不说明。
  if (total < 20) return null;
  for (const [script, count] of counts) {
    if (count === 0 || allowed.has(script) || count / total >= ALIEN_LABEL_SHARE) continue;
    // SCRIPT_PATTERNS 里的正则带 `g`,`test` 是有状态的 —— 每次现建一个。
    const source = SCRIPT_PATTERNS.find(([name]) => name === script)[1].source;
    const carrying = labels.filter(label => new RegExp(source, 'u').test(label));
    if (carrying.length < ALIEN_LABEL_MIN_LABELS) continue;
    return { script, labels: carrying, spoken, share: count / total };
  }
  return null;
}

// 同一个标签里并排写着两种语言：`Patients · المرضى`、`测试订单 · Ordered tests`。
//
// 这是一份点名双语界面的请求被回答的方式，而它回答的是另一个问题。产品只有一个 `locale`，
// 它决定方向、月份名、数字系统和货币格式；把第二种语言塞进标签，得到的不是一台双语控制台，
// 是一台每个列头都写了两遍、两种书写方向挤在一行里的单语控制台。交付出去的那台被判
// 「阿拉伯语缺少 RTL、lang 和真正的语言切换」。
//
// 这条路以前是被鼓励的：`domainEcho` 的拒绝语里写着「一个配对标签 `患者 / المريض` 两半都能
// 匹配，所以双语产品不必放弃其中一半」，`payload derive` 的 `requestTerm` 示例给的也正是一个
// 配对标签。两句话都是在回声门还没有别的答案的时候写的——`requestTerm` 就是那个答案，它只被
// 回声门读，一个字都到不了页面。
//
// 全 416 个包量过：29,961 个标签里 15 个把两种文字用分隔符并起来（0.05%），单包最高 10.3%，
// 而且那些是 `OKR / 目标`、`车架号/VIN`、`起拍价（元/kg）`——缩写加注和单位，不是把整个标签
// 写两遍。所以门槛取 35%：语料里最高的那一包的三倍多，交付那份缺陷（几乎每个标签都配对）的
// 三分之一。少数几个借词永远不该退回一份 payload。
const PAIRED_LABEL_SHARE = 0.35;
const PAIRED_LABEL_MIN_LABELS = 4;
// 实体标签单独量一次，因为它们是导航条目和每一页的大标题——一份 payload 可以只把实体标签
// 配对、字段留单语，整份占比就掉到 17%，而屏幕上每一个导航项和每一个页头仍然印着两遍。
// 同一份语料量的：168 个有实体标签的包里只有一个包出现过配对实体标签（1/3），其余全是 0，
// 所以「至少 3 个、且占一半以上」在语料里一个产品都拦不到。
const PAIRED_ENTITY_SHARE = 0.5;
const PAIRED_ENTITY_MIN = 3;
const LABEL_PAIR_SEPARATOR = /[·・|｜/／]|\s[-–—]\s/u;

const pairsTwoScripts = label => LABEL_PAIR_SEPARATOR.test(label)
  && SCRIPT_PATTERNS.filter(([, pattern]) => new RegExp(pattern.source, 'u').test(label)).length > 1;

// 产品声明说自己讲哪种语言，而它印在屏幕上的字不是那种文字。
//
// 全 416 个包量过：凡是声明了 locale 的包，标签的主导文字都和它一致 —— zh→Han 135 个，
// en→Latin 14 个，de/fr/es/da/sv/nl/it→Latin 各 1 个，**一个反例都没有**。所以这条拒绝
// 不会退回任何一个已发布的产品，而它拦得住的是这一族请求里最贵的那次失败：一份要求阿拉伯语
// 界面的 PRD，`locale` 被迫写成 `ar-SA` 之后，标签仍然整份是英文 —— 一台英文控制台被镜像成
// 从右往左，两头都不对。
export function authoredLanguageMismatch(payload) {
  const locale = payload?.locale;
  if (!locale) return null;
  // `scriptsOfLanguage` 是 `main.tsx` 之外唯一那份语言→文字表，未知语言退回 Latin。
  const expected = scriptsOfLanguage(locale);
  const strings = printedStrings(payload);
  const found = dominantScript(strings.join(' '));
  if (!found || expected.includes(found)) return null;
  return { locale, expected, found, examples: strings.slice(0, 4) };
}

// 品牌名下面那一行，和产品名自己。
//
// 它们每一页都印着，而且各自只有一句 —— `alienLabelScript` 要两句以上才出声，所以一条中文
// `subtitle` 从它底下整个走过去了。交付出去的那台 `en-US` 控制台侧栏写着
// 「Pioneer 医疗实验室管理系统 — 患者建档、检验目录、支付收据…」，读者两种语言都不读中文。
export function foreignProductLine(payload, interfaceLanguages = []) {
  const spoken = [...new Set([payload?.locale, ...interfaceLanguages].filter(Boolean))];
  if (spoken.length === 0) return null;
  const allowed = new Set(['Latin', ...spoken.flatMap(scriptsOfLanguage)]);
  const lines = [['subtitle', payload?.subtitle], ['name', payload?.name]]
    .filter(([, value]) => typeof value === 'string' && value.trim() !== '');
  const foreign = [];
  for (const [key, value] of lines) {
    for (const [script, pattern] of SCRIPT_PATTERNS) {
      if (allowed.has(script)) continue;
      if (new RegExp(pattern.source, 'u').test(value)) foreign.push({ key, value, script });
    }
  }
  return foreign.length > 0 ? foreign : null;
}

/** 把两种文字并排写进同一个标签的那些标签，或 `null`。 */
// payload 声明的第二套标签，验过之后的样子；没有就是 `null`。
//
// 只收请求点过名的语言：一份为「没人要求过的语言」准备的翻译表，是给切换器加一个没人读的
// 选项，而每个选项都是一次「这门语言我们真的说」的承诺。
export function translationTable(payload, interfaceLanguages = []) {
  const declared = payload?.translations;
  if (!declared || typeof declared !== 'object') return null;
  // 请求只说「多语言界面」而没点名语言时,`NOCODE_LANGUAGES_UNDECLARED` 让作者按目标市场推一组写进
  // `languages`;写下来的那一组就是这个产品承诺要说的话,译表里出现它们不是越界。原来这里只认
  // 请求点名的语言,于是同一份 payload 被前一道门要求声明、被这一道门拒绝(实测:面向欧洲市场的
  // 预订平台,`languages: [zh-CN, de-DE, en-US]` + 两份译表,DERIVE_INVALID)。请求点名了语言时
  // 照旧:点名之外的译表仍是一个没人要的承诺。
  const declaredLanguages = Array.isArray(payload?.languages) ? payload.languages.filter(tag => typeof tag === 'string') : [];
  const allowed = new Set([...interfaceLanguages, ...(interfaceLanguages.length === 0 ? declaredLanguages : []), payload?.locale].filter(Boolean));
  const kept = {};
  for (const [tag, table] of Object.entries(declared)) {
    if (tag === payload?.locale) continue;
    if (allowed.size > 0 && !allowed.has(tag)) {
      throw new Error(
        `DERIVE_INVALID: \`translations\` carries "${tag}", which the request never names as an `
        + `interface language${interfaceLanguages.length > 0 ? ` (it names ${interfaceLanguages.join('、')})` : ''}. `
        + 'Every entry becomes an option in the product\'s language switcher, and an option is a '
        + 'promise that this product speaks that language everywhere — labels, chrome and all.',
      );
    }
    if (!table || typeof table !== 'object') continue;
    kept[tag] = table;
  }
  return Object.keys(kept).length > 0 ? kept : null;
}

export function pairedLanguageLabels(payload) {
  const entityLabels = (payload?.entities ?? []).map(entity => entity?.label).filter(Boolean);
  const pairedEntities = entityLabels.filter(pairsTwoScripts);
  if (pairedEntities.length >= PAIRED_ENTITY_MIN
    && pairedEntities.length / entityLabels.length >= PAIRED_ENTITY_SHARE) {
    return {
      labels: pairedEntities,
      share: pairedEntities.length / entityLabels.length,
      total: entityLabels.length,
      scope: 'entity',
    };
  }
  const labels = printedStrings(payload);
  if (labels.length === 0) return null;
  const paired = labels.filter(pairsTwoScripts);
  if (paired.length < PAIRED_LABEL_MIN_LABELS) return null;
  const share = paired.length / labels.length;
  if (share < PAIRED_LABEL_SHARE) return null;
  return { labels: paired, share, total: labels.length, scope: 'label' };
}

// The three shapes a caller gets wrong, and what each one costs downstream.
//
// `derive` normalized only the views and navigation it synthesized itself and passed
// the caller's own through untouched. A recorded run handed it views as
// `{id,label,path,entities}`, navigation as a list of view ids, and roles as
// `[{name,label,permissions:["Entity:*"]}]` -- all three readable, none of them what
// the compiler reads, and all three accepted in silence:
//
//   - a view with no `type` is skipped by `planContractSurfaces`, which keys on `id`
//     and `type`, and `scaffold` dies on `CONTRACT_LAYER_INVALID: surface contracts
//     references unknown View contracts` -- naming no field and no view.
//   - a view carrying `entities` but no `entity` compiles to a `domainSignature` of
//     `||Dashboard|`, byte-identical for every view, and the browser pass reports
//     every route as `did not produce a distinct domain result` an hour later.
//   - roles as a list make `Object.keys` return `["0"]`, so `defaultRole` becomes
//     `"0"`, every `entityPermissions` compiles to `{}`, and the product ships with
//     the authority the request described silently dropped.
//
// So the supplied shapes go through the same normalization as the synthesized ones,
// and what cannot be repaired is refused here by name rather than downstream as
// someone else's coded blocker.

// `actions` and `transitions` are two more authorities the server checks apart from
// the four CRUD verbs — both read off the same per-entity policy object
// (`assets/manus-web-dev`'s `server/manus-domain/repository.ts`), both default to
// nothing granted, and neither is implied by `update` or by each other:
//   - `recordActionAllowed` reads `entityPolicy.actions` — `true` for every declared
//     action on the entity, or an array of specific action ids — and 403s a role
//     missing it even when `update`/`create` are both granted. Measured on this
//     product's own `Contract.start-recurring-cycle`.
//   - `transitionPermissionsFor` reads `entityPolicy.transitions` the same way — `true`
//     for every declared transition, or an array of target-state names — and a role
//     without it sees `transitions: []` for that entity from the actor endpoint no
//     matter how many states the field declares, so every transition control in the
//     browser pass renders disabled with no way to tell that from a state machine with
//     none. Measured on `Employee.status`, `Asset.status` and `Contract.status` all at
//     once: three fields with real declared transitions, one role with full CRUD on
//     all three, zero transitions any of them could ever see.
// A role given full CRUD on an entity that also has custom actions or real transitions
// still cannot use either unless they are granted too, and `*` is the one verb this
// pack writes that means all three. A role that wants CRUD without action or
// transition authority grants the four verbs by name instead of `*`. The generic
// `for (const granted of PERMISSION_VERBS[verb] ?? [verb])` fallback below already
// accepts `"Entity:actions"` and `"Entity:transitions"` as their own verbs with no
// change here.
const PERMISSION_VERBS = {
  '*': ['read', 'create', 'update', 'delete', 'actions', 'transitions'],
  write: ['create', 'update'],
};
const NO_GRANT = { read: false, create: false, update: false, delete: false };

// A caller who already thinks in per-entity grants writes
// `{"Vehicle": ["read", "create", "update", "delete"]}` rather than the flat
// `"Vehicle:read"` string form `permissions` documents -- the same grant, spelled the
// other reasonable way an object with those exact entity names as its own keys can
// only mean. That is the discriminator: `{entity: 'Order', actions: ['read']}` (a grant
// object handed over directly instead of array-wrapped, a real and different mistake)
// has keys named `entity`/`actions`, and no declared entity is ever named that, so it
// falls through to the same "not a list" refusal as before rather than being read as
// a grant on an entity called "entity".
function expandPermissionsMap(roleId, permissions, entityNames) {
  if (permissions == null || Array.isArray(permissions)) return permissions ?? [];
  const keys = typeof permissions === 'object' ? Object.keys(permissions) : [];
  if (keys.length === 0 || !keys.every(key => entityNames.has(key))) {
    // One misspelled entity used to be reported as a shape error. `{"Invoice": ["read"]}`
    // on a payload that declares `Order` is an entity map with one wrong name in it, and
    // the refusal said it "is not a list" -- so the author reads it as the *spelling* of
    // the whole key being wrong and rewrites a grant that was written correctly. The
    // discriminator the comment above names still holds, and it is the entity-name
    // grammar this file already enforces: `entity`/`actions` are not PascalCase and no
    // declared entity ever is not, so a grant object handed over directly still falls
    // through to "not a list" while a map of entity names is answered by name.
    const unknown = keys.filter(key => !entityNames.has(key));
    if (keys.length > 0 && keys.every(key => /^[A-Z][A-Za-z0-9]*$/u.test(key))) {
      throw new Error(
        `DERIVE_INVALID: role ${roleId} grants ${unknown.map(key => JSON.stringify(key)).join(', ')} `
        + `in \`permissions\`, and no entity of that name is declared. `
        + `Declared: ${[...entityNames].join(', ')}.`,
      );
    }
    throw new Error(
      `DERIVE_INVALID: role ${roleId} declares \`permissions\` as ${JSON.stringify(permissions)}, `
      + 'which is not a list. `permissions` takes an array of "Entity:verb" strings, e.g. '
      + '["Dish:read", "Reservation:*"].',
    );
  }
  return keys.flatMap(entity => {
    const verbs = permissions[entity];
    return (Array.isArray(verbs) ? verbs : [verbs]).map(verb => {
      if (typeof verb !== 'string') {
        throw new Error(
          `DERIVE_INVALID: role ${roleId} grants ${JSON.stringify(verb)} on "${entity}", which is `
          + 'not a verb string. Each entry must be "read", "create", "update", "delete" or "*", '
          + `e.g. {"${entity}": ["read", "create"]}.`,
        );
      }
      return `${entity}:${verb}`;
    });
  });
}

function entityGrants(roleId, permissions, entityNames) {
  const grants = {};
  for (const permission of expandPermissionsMap(roleId, permissions, entityNames)) {
    if (typeof permission !== 'string') {
      throw new Error(
        `DERIVE_INVALID: role ${roleId} grants ${JSON.stringify(permission)}, which is not an `
        + '"Entity:verb" string. Each entry in `permissions` must look like "Dish:read" or '
        + '"Dish:*", not an object.',
      );
    }
    const [entity, verb = '*'] = permission.split(':');
    if (!entityNames.has(entity)) {
      throw new Error(
        `DERIVE_INVALID: role ${roleId} grants ${JSON.stringify(permission)}, and no entity `
        + `named "${entity}" is declared. Declared: ${[...entityNames].join(', ')}.`,
      );
    }
    grants[entity] = { ...NO_GRANT, ...grants[entity] };
    for (const granted of PERMISSION_VERBS[verb] ?? [verb]) grants[entity][granted] = true;
  }
  return grants;
}

// The map branch's own input, `{ <roleId>: { <Entity>: { read, create, update, delete } } }`
// — `payload-help.mjs`'s documented shape for `derive`'s `roles`, entity names as the
// role object's own keys. `create-vite-app.mjs` and `contract-defects.mjs` both read a
// role's grants off `role.entities.<Entity>` (`navigation-projection.test.mjs`'s own
// fixture is built that shape), so a role passed through unchanged compiles with
// `entities` absent, every grant in it invisible to both, and `entityPermissions: {}`
// downstream — the exact failure the comment above this function was written to name,
// missed here because this is the branch that runs on the documented shape, not the
// list one under it. Nesting the caller's own keys under `entities` is the fix; an
// already-nested `entities` key (or `access: "*"`) passes through as given.
function declaredRoleSubject(roleId, subject, entityNames) {
  if (subject === undefined) return {};
  if (!subject || typeof subject !== 'object' || Array.isArray(subject)
    || !entityNames.has(subject.entity)) {
    throw new Error(`DERIVE_INVALID: role ${roleId} subject ${JSON.stringify(subject)} must name a declared entity.`);
  }
  return { subject: { entity: subject.entity,
    ...(typeof subject.labelField === 'string' && subject.labelField ? { labelField: subject.labelField } : {}),
    ...(typeof subject.roleField === 'string' && subject.roleField ? { roleField: subject.roleField } : {}),
    ...(subject.tenantField !== undefined ? { tenantField: subject.tenantField } : {}),
    ...(subject.activeWhen !== undefined ? { activeWhen: subject.activeWhen } : {}),
    ...(subject.bindRelations === false ? { bindRelations: false } : {}),
    ...(typeof subject.protectLastActive === 'boolean' ? { protectLastActive: subject.protectLastActive } : {}),
  } };
}

function normalizeMapRole(roleId, role, entityNames) {
  if (role == null || typeof role !== 'object' || Array.isArray(role)) {
    throw new Error(`DERIVE_INVALID: role ${roleId} must be an object, got ${JSON.stringify(role)}.`);
  }
  const { label, access, entities, permissions, subject, manageIntegrations, ...rest } = role;
  const identity = { ...declaredRoleSubject(roleId, subject, entityNames),
    ...(typeof manageIntegrations === 'boolean' ? { manageIntegrations } : {}),
  };
  if (access === '*') return { label: label ?? roleId, access: '*', ...identity };
  // `permissions` inside an id-keyed role, which `payload-help` documents on the *list*
  // form and which nothing said was exclusive to it.
  //
  // A measured run wrote `{"reception": {"label": "前台接待", "permissions": {"Resident":
  // ["read","create"], ...}}}` -- both halves straight out of the help text -- and met
  // `DERIVE_INVALID: role reception grants permissions on "permissions"`, because the key
  // fell into `rest` and was read as an entity name. The message names a key the author
  // never meant as an entity, so the repair it points at ("declare an entity called
  // permissions") is not one, and the run paid a full re-authoring round trip to guess
  // that `entities` was the word here. Both spellings mean the same grant and this is the
  // one place that could tell, so it tells: the list form's own expansion runs on it, and
  // an `entities`/bare-key map layered over the result still wins where they overlap.
  const fromPermissions = permissions == null ? {} : entityGrants(roleId, permissions, entityNames);
  const grants = entities ?? rest;
  const normalized = {};
  for (const entity of Object.keys(grants)) {
    if (!entityNames.has(entity)) {
      throw new Error(
        `DERIVE_INVALID: role ${roleId} grants permissions on "${entity}", and no entity `
        + `named "${entity}" is declared. Declared: ${[...entityNames].join(', ')}.`,
      );
    }
    normalized[entity] = verbFlags(grants[entity]);
  }
  return { label: label ?? roleId, entities: { ...fromPermissions, ...normalized }, ...identity };
}

// `{"Template": ["read", "create"]}` and `{"Template": {"read": true}}` are the same
// grant written the two reasonable ways, and only the second one was readable.
//
// The list branch of `normalizeRoles` runs every grant through `entityGrants`, which
// writes the boolean map every reader downstream indexes -- `role.entities.<Entity>.read`
// in `compile-contract-app`'s navigation inference, `grant[verb] === true` in
// `view-actions.mjs`. The map branch passed the caller's value through untouched, so a
// role written with verb *arrays* compiled to `entities: {Template: ["read","create"]}`,
// where `grant['read']` is `undefined` and every reader concluded the role may do
// nothing. Nothing failed: the contract validated, the app built, and the permissions
// were simply absent.
export function verbFlags(grant) {
  if (grant && typeof grant === 'object' && !Array.isArray(grant)) return grant;
  // `{"Quote": true}` is one of the grant spellings this payload's own help documents
  // («A grant may be `true`/`false` …»), and it fell through to the loop below as the
  // one-element list `[true]`, where `typeof verb !== 'string'` skipped it — so it
  // returned `NO_GRANT`. `true` and `false` compiled to the same thing: **no access at
  // all**.
  //
  // Nothing downstream could tell. The contract validated, scaffold built, every static
  // gate passed, and the role's own pages answered 「Erişim yok · Rolünüz bu sayfayı
  // açamıyor」 — measured on a Turkish CRM whose owner role was written `{"Product": true,
  // "Quote": true, …}` and could open two of thirteen pages. `smoke` was green because the
  // roles it sampled happened to be the two written the long way.
  //
  // All six verbs, matching `PERMISSION_VERBS['*']`: `actions` and `transitions` are their
  // own authority and neither is implied by the four CRUD verbs, so a `true` that withheld
  // them would be the same trap one level down — the `actions-granted-to-nobody` warning
  // fired on exactly that shape in the same run.
  if (grant === true) {
    return Object.fromEntries(PERMISSION_VERBS['*'].map(verb => [verb, true]));
  }
  if (grant === false) return { ...NO_GRANT };
  const verbs = Array.isArray(grant) ? grant : [grant];
  const flags = { ...NO_GRANT };
  for (const verb of verbs) {
    if (typeof verb !== 'string') continue;
    for (const granted of PERMISSION_VERBS[verb] ?? [verb]) flags[granted] = true;
  }
  return flags;
}

function normalizeRoles(payload, entityNames) {
  const given = payload.roles;
  if (!given || Object.keys(given.roles ?? given).length === 0) {
    return {
      roles: { defaultRole: 'admin', roles: { admin: { label: '管理员', access: '*' } } },
      note: 'no roles given; a single `admin` with full access was written',
    };
  }
  const list = Array.isArray(given) ? given : Array.isArray(given.roles) ? given.roles : null;
  if (!list) {
    const map = given.roles ?? given;
    const roles = Object.fromEntries(
      Object.entries(map).map(([roleId, role]) => [roleId, normalizeMapRole(roleId, role, entityNames)]),
    );
    return { roles: { defaultRole: given.defaultRole ?? Object.keys(roles)[0], roles }, note: null };
  }
  const roles = {};
  for (const role of list) {
    const roleId = role?.name ?? role?.id;
    if (!roleId) {
      throw new Error(`DERIVE_INVALID: the role ${JSON.stringify(role)} declares no \`name\`.`);
    }
    roles[roleId] = {
      label: role.label ?? roleId,
      ...declaredRoleSubject(roleId, role.subject, entityNames),
      ...(typeof role.manageIntegrations === 'boolean' ? { manageIntegrations: role.manageIntegrations } : {}),
      ...(role.access === '*' || !role.permissions
        ? { access: '*' }
        : { entities: entityGrants(roleId, role.permissions, entityNames) }),
    };
  }
  const declared = Array.isArray(given) ? null : given.defaultRole;
  return {
    roles: { defaultRole: roles[declared] ? declared : Object.keys(roles)[0], roles },
    note: 'roles were given as a list; converted to the id-keyed map the compiler reads',
  };
}

// A role an edge names in `allowedRoles`, and the `transitions` grant that edge needs.
//
// These are two halves of one sentence, and until this ran they could only ever
// disagree. `allowedRoles` is a *narrowing*: `transitionRestrictionRefuses` in
// `repository.ts` refuses the move when the actor's role is outside the list, and that
// is the whole of what the list does. The *grant* is the other half of
// `recordTransitionAllowed` -- `transitionPermissionsFor` answers `true` only for
// `access: '*'` or `transitions: true`, so a role holding `{create, read, update}` and no
// `transitions` key gets `permissions === []`, `explicitlyGranted === false`, and a 403.
//
// So an edge naming a role was narrowing a permission that had never been granted:
// declared, worth nothing, and silent. Measured: an edge declaring
// `allowedRoles: [technician, admin, subadmin]` on a role policy giving `technician`
// `{create, read, update}` answered `403 FORBIDDEN` when `technician` drove *its own*
// edge, and `200 OK` when `admin` -- who holds `access: '*'` -- drove the same one. Every
// static gate passed: the contract declares the machine and the page draws the control.
//
// Read off the declaration, and only off it. A name on `allowedRoles` has exactly one
// possible meaning, because the runtime uses the list solely to exclude roles -- a name
// on it is never a restriction on the named role, so it can only be a statement that this
// role drives this edge. Hence a grant rather than a `DERIVE_INVALID`: refusing would
// fail generation over a shape whose reading is unambiguous, including for a pack that
// already ships it (`community-resource-marketplace-portal`, `Resource.status`, role
// `operator`).
//
// Narrow on all three axes, so this can never become a blanket authority:
//   - per entity -- the grant lands on the entity whose field declares the edge, and an
//     entity no edge named this role on is untouched;
//   - per edge -- the grant is the *names* of the edges that named this role, the same
//     four names `recordTransitionAllowed` compares (`id`/`label`/`action`/`to`), never
//     `transitions: true`. A role named on one edge of a machine cannot drive the others;
//   - per role -- a role no edge names gains nothing, and a role the payload never
//     declared is not invented.
// An existing `transitions: true` or an authored name list is left alone: the author
// already decided, and a decision that is already wider than this is not narrowed.
function transitionNamesOf(transition) {
  return [transition?.id, transition?.label, transition?.action, transition?.to]
    .filter(name => typeof name === 'string' && name.length > 0);
}

function grantDeclaredTransitions(entities, roles) {
  const granted = [];
  for (const entity of entities ?? []) {
    for (const field of entity.fields ?? []) {
      for (const transition of field.transitions ?? []) {
        const named = Array.isArray(transition?.allowedRoles) ? transition.allowedRoles : [];
        const names = transitionNamesOf(transition);
        if (names.length === 0) continue;
        for (const roleId of named) {
          const role = typeof roleId === 'string' ? roles[roleId] : undefined;
          // A role the payload never declared stays undeclared; `unknown-role` gates
          // elsewhere are the ones that speak about it.
          if (!role || role.access === '*') continue;
          const policy = (role.entities ?? {})[entity.name];
          // No grant at all on this entity means the role cannot read it either, and a
          // transition it may not read is not a transition it may drive
          // (`recordTransitionAllowed` ands in `planPermissionAllowed(..., 'read', ...)`).
          // Inventing a policy here would be widening past what the edge said.
          if (!policy || typeof policy !== 'object') continue;
          if (policy.transitions === true) continue;
          const held = Array.isArray(policy.transitions) ? policy.transitions : [];
          const added = names.filter(name => !held.includes(name));
          if (added.length === 0) continue;
          policy.transitions = [...held, ...added];
          granted.push({ role: roleId, entity: entity.name, field: field.name, to: transition.to });
        }
      }
    }
  }
  return granted;
}

// The columns a synthesized list shows, when the caller did not say.
//
// Every one of the 416 shipped packs declares `columns` on every `EntityList`. A
// derived domain declared none, and an empty column list is not "no opinion" to the
// browser pass: `exactFieldProjection` is on for an `EntityList`, so the expected set
// is empty and *every* column the page renders comes back as
// `has unexpected visible fields:月份,在职人数,...`. There is no page that satisfies
// that. A measured run read the contract, found the empty list, and hand-edited
// `industry/final-app-definition.json` -- which the Skill forbids, and which then
// desynchronised `domainSignature` and cost five more browser passes.
//
// So the same shape the packs declare is synthesized here: the entity's own fields in
// declared order, minus the ones a list has no room for and minus the ones the server
// owns, capped at six. It is a starting scope like the View itself -- `forge extend`
// moves it, and the pages are authored against whatever it says.
const UNLISTABLE_FIELD = /^(?:richText|file|json|autonumber|createdTime|updatedTime|createdBy|updatedBy|formula)$/iu;
const LIST_COLUMN_CAP = 6;

function synthesizedColumns(entity) {
  const fields = Array.isArray(entity?.fields) ? entity.fields : [];
  const listable = fields.filter(field => field?.name && !UNLISTABLE_FIELD.test(String(field.type ?? '')));
  if (listable.length === 0) return [];
  // The field the records are recognised by leads, wherever it sits in the entity.
  const primary = listable.find(field => field.name === entity?.primaryField);
  // ...and the field they are *sorted by in the reader's head* comes next, for the same
  // reason and by the same kind of exception.
  //
  // Everything after the identity is declaration order, and a lifecycle is routinely
  // declared last: a domain author writes what a record *is* and then, at the end, what
  // is happening to it. The cap then takes the first six and the state is the column that
  // falls off. Measured on the 416-pack corpus: of 1,167 entities carrying a lifecycle,
  // this synthesis dropped the state column on **250 (21%)** — one derived work queue in
  // five rendered without the column it is read by. A delivered barbershop console showed
  // it plainly: 顾客预约单 declared `status` eighth, the table drew 顾客姓名/理发师/
  // 服务项目/预约日期/开始时间/结束时间, and nothing on the page said which of the twelve
  // appointments had been cancelled — the states existed only as chips in the summary band.
  //
  // Not a guess about what authors want, either: of the same 1,167, **619** are named in a
  // column list a pack author wrote by hand. Where somebody decided, they decided this.
  //
  // `columns` is still a starting scope — `forge extend` moves it — and an entity with no
  // lifecycle is untouched, as is any View whose payload declares its own columns.
  const stateName = entity?.stateField
    ?? listable.find(field => String(field.type ?? '').toLowerCase() === 'status')?.name;
  const state = stateName && stateName !== primary?.name
    ? listable.find(field => field.name === stateName)
    : undefined;
  const rest = listable.filter(field => field !== primary && field !== state);
  return [...(primary ? [primary] : []), ...(state ? [state] : []), ...rest]
    .slice(0, LIST_COLUMN_CAP).map(field => field.name);
}

// The verbs the roles in this same payload grant over one entity, as the action list a
// surface over it gets when the payload did not write one -- or wrote a shorter one.
//
// `['create', 'update']` was hardcoded here, and the cost was measured on a delivered
// product: the roles granted delete on every entity, the server implemented it, and the
// evaluation scored the delete criterion 0/20 with the note `无删除入口（UI 无 Delete）`.
// Nothing was broken -- `entity-list-view.tsx` renders the control behind
// `view.actions.includes('delete')`, and the list it was asking simply never contained
// the verb. A synthesized View cannot be said to have decided against a capability the
// payload's own roles declare: nobody wrote this list, so it has no authorship to
// respect.
function grantedWriteVerbs(roles, entityName) {
  const granted = grantedVerbs({ app: { roles } }, entityName);
  return granted.length > 0 ? granted : ['create', 'update'];
}

function normalizeViews(payload, entitiesByName, roles, viewPriors = new Map()) {
  const entityNames = new Set(entitiesByName.keys());
  const notes = [];
  const columnNotes = [];
  const actionNotes = [];
  // Without a View nothing is routed and the scaffold has no product to build, so one
  // list per entity is synthesized when none is given. It is a starting scope, not a
  // design: the pages are authored either way.
  //
  // A consumer product gets a home page in front of that list, because the list is not
  // one. Measured on a two-view derived product (`audience: 'toc'`, one intake entity
  // whose visitor role has `create` and not `read`): the synthesized views were
  // `movingrequest-list` and its form, `/` redirected to the list, and the front door of
  // the delivered site was the sentence 「当前角色无权查看此内容。」 alone on a blank
  // 1440x900 page. Nothing was wrong with the list — a visitor is not who it is for, and
  // the product had no other page to land on.
  //
  // It is a Dashboard rather than a hand-shaped page because `ToCLandingView` is what a
  // ToC Dashboard renders, and that component composes a hero, the primary entity's
  // journey and its content sections from the contract alone (see
  // no-code/dajgo-nocode/template-fragment/structures/landing-plan.ts). So this adds a
  // route and an id; everything on the page is decided from what the payload already
  // declared. `entities` is every entity so the composer can choose among them, and it
  // chooses by the default role's own read grants — an entity nobody may read stays off
  // the page whether or not it is named here.
  //
  // Only when the payload declares no views at all. An author who wrote their own views
  // decided what the product's pages are, and a home page they did not ask for is a page
  // they would have to delete.
  const isConsumerProduct = String(payload.audience ?? '').toLowerCase() === 'toc';
  const entityListViews = payload.entities.map(entity => ({
    id: `${slugify(entity.name)}-list`,
    type: 'EntityList',
    title: entity.label ?? entity.name,
    entity: entity.name,
    actions: grantedWriteVerbs(roles, entity.name),
  }));
  const supplied = (payload.views ?? []).length > 0
    ? payload.views
    : isConsumerProduct && payload.entities.length > 0
      ? [{
        id: 'home',
        type: 'Dashboard',
        // Not `payload.name`. A view's title is what the nav calls it, and the header
        // already says the product's name in the brand beside that nav: titled after the
        // product, the first destination was a verbatim copy of the words 340px to its
        // left, measured at 1440 on a real derived site. The brand is deliberately a
        // `<span>` and not an `<a href="/">` (see render-app.mjs's tocShell), so the nav
        // entry is the only way home and cannot simply be dropped — it needs a name of
        // its own instead. zh-else-English, the same conservative split the scaffold's
        // other locale-dependent strings take.
        title: String(payload.locale ?? '').split(/[-_]/u)[0].toLowerCase() === 'zh'
          ? '首页'
          : 'Home',
        entities: payload.entities.map(entity => entity.name),
      }, ...entityListViews]
      : entityListViews;
  const synthesized = (payload.views ?? []).length === 0;
  const views = supplied.map(view => {
    const entities = (Array.isArray(view.entities) ? view.entities : []).filter(Boolean);
    const entity = view.entity ?? entities[0] ?? null;
    if (entity && !entityNames.has(entity)) {
      throw new Error(
        `DERIVE_INVALID: view ${view.id} renders "${entity}", which no entity declares. `
        + `Declared: ${[...entityNames].join(', ')}.`,
      );
    }
    // A declared column that names no field on that entity, refused for the same reason
    // the entity above is: it is unambiguous, and nothing downstream will ever mention it
    // again. `BoardView`/`CalendarView`/`EntityListView` all resolve columns with
    // `view.columns.map(name => fieldContract(entity, name))` and then
    // `.filter(field => field !== null)` — so a column that resolves to nothing is
    // **silently dropped**, and the surface renders one field fewer than its author
    // declared with every gate green.
    //
    // Measured on this repo's own 宴喜楼 payload: `columns: ['公开文档名称', …]` where the
    // PRD's label is 办公文档名称 (`公开文档名称` appears zero times in the document). The
    // string survived into `contract.ts` verbatim, the renderer dropped it, and no gate
    // said anything. One character.
    //
    // Nothing to calibrate here, unlike the gates that fire on request text: a string
    // matching neither a field `name` nor a field `label` on the entity names nothing, by
    // construction. The near-miss is printed because the cause is nearly always a typo or
    // a label written from memory rather than from the document.
    if (entity && Array.isArray(view.columns)) {
      const fields = entitiesByName.get(entity)?.fields ?? [];
      const known = new Set();
      for (const field of fields) {
        if (field?.name) known.add(String(field.name));
        if (field?.label) known.add(String(field.label));
      }
      const unknown = view.columns
        .filter(column => typeof column === 'string' && !known.has(column));
      if (unknown.length > 0) {
        const near = unknown.map(column => {
          const hit = [...known].find(candidate => candidate.includes(column)
            || column.includes(candidate)
            || [...candidate].filter(char => column.includes(char)).length >= Math.ceil(column.length * 0.6));
          return hit ? `${column} (did you mean "${hit}"?)` : column;
        });
        throw new Error(
          `DERIVE_INVALID: view ${view.id} declares column(s) "${near.join('", "')}" that `
          + `"${entity}" has no field for, by name or by label. A column that resolves to `
          + 'nothing is dropped by the renderer without a word, so the surface would ship '
          + 'one field short of what this payload says. Declared fields: '
          + `${fields.map(field => field.name ?? field.label).filter(Boolean).join(', ')}.`,
        );
      }
    }
    // `EntityList` for a surface over one entity, `Dashboard` for one that reads
    // several. Both are readings the caller may override; neither is recoverable
    // downstream, where the absence reads as "this View does not exist".
    // Explicit author intent wins. When it is absent, use the 416-pack catalogue as an
    // overrideable prior before falling back to the old monotone List/Dashboard choice.
    // `industryViewPriors` admits only a richer shape the entity can actually supply
    // (image, semantic date, lifecycle transitions, measure, ...), so this adds no model
    // turn and cannot manufacture an empty Gallery/Calendar/Board.
    const structural = entities.length > 1 || !entity ? 'Dashboard' : 'EntityList';
    const prior = view.type ? null : (entities.length <= 1 && entity ? viewPriors.get(entity) : null);
    // A prior may not take the controls off a View that declares them.
    //
    // The prior is admitted only when the entity can supply the richer shape, which is what
    // keeps it from manufacturing an empty Gallery — but "can supply a chart" says nothing
    // about whether this surface is where the records are maintained. A payload that
    // declared `actions: ["create","update","delete"]` and left `type` to the prior got
    // `ChartView`, and the three verbs stayed on it: `capabilities.undrawable` ×3, and the
    // product's only page for that entity had no way to add a record. The same asymmetry
    // `maintainsCollection` was extracted for, one branch further up — a missing button
    // costs a repair round, an invented one ships.
    const declaresCommands = Array.isArray(view.actions)
      && view.actions.some(action => action === 'create' || action === 'update' || action === 'delete');
    // And a read-only View is not a work surface, so a prior that draws one is refused for
    // the mirror-image reason. `prd-payload` marks an archive read-only and leaves its type
    // to the structural default — a table — and the corpus prior then handed 历史宴会订单 and
    // 无效客户 a `KanbanBoard` each: columns that are a lifecycle, on a page whose whole
    // point is that nobody moves a card through it. The controls were correctly gone and
    // the shape still said "work happens here".
    const priorHonoured = prior && !(declaresCommands && !maintainsCollection(prior))
      && !(view.readOnly === true && maintainsCollection(prior));
    const type = view.type ?? (priorHonoured ? prior : structural);
    if (!view.type) notes.push(`${view.id}=${type}${prior && !priorHonoured ? ` (prior ${prior} draws no commands)` : ''}`);
    // Only for a list over one entity that declared none: a caller who wrote
    // `columns` meant them, and a Dashboard or a Gallery signs itself differently.
    const declaredColumns = Array.isArray(view.columns) ? view.columns : null;
    const columns = declaredColumns
      ?? (type === 'EntityList' && entity ? synthesizedColumns(entitiesByName.get(entity)) : null);
    if (!declaredColumns && columns && columns.length > 0) {
      columnNotes.push(`${view.id}=${columns.join(',')}`);
    }
    // A View that declares it can create or update records is a surface somebody
    // maintains, and one the roles also grant `delete` on is missing the third control
    // rather than declining it. `view-actions.mjs` fills this field in already, but only
    // for a View that declares *no* actions at all -- a payload that wrote
    // `["create","update"]` (the shape `forge derive --help`'s own example prints) is
    // past that gate with the capability its roles declare left off screen. Adding is all
    // this does: a read-only View declares no actions and stays read-only, and a verb no
    // role grants is never introduced — and it is only added to a surface that can draw
    // it. `maintainsCollection` is the same allowlist `viewActionDefaults` uses, asked
    // here for the first time: without it the verb landed on Forms and Dashboards too,
    // which draw create and nothing else. A generated household product had `delete`
    // added to 8 such Views and `nocode verify` reported all 8 straight back as
    // `capabilities.undrawable` — this rule manufacturing the exact defect it exists to
    // prevent. An entity whose only surface is a form keeps the ungranted control off
    // screen and is reported under `capabilities.unsurfaced`, which is the finding that
    // names a real gap rather than one this file created.
    const declared = Array.isArray(view.actions)
      ? view.actions.filter(action => typeof action === 'string')
      : null;
    const maintained = declared !== null
      && (declared.includes('create') || declared.includes('update'));
    // 回填的是**行控件**,所以问的是 `drawsRowControls` 而不是 `maintainsCollection`:日历面画的是
    // 日期格子里的条目,没有逐行的删除控件(`view-actions.mjs` 对它量过并单独摘出)。这里原先问的是
    // 前者,于是两份交付(付款平台的 pagamenti、工地平台的 journees)都被 smoke 判成「契约给了
    // delete、页面上没有这个控件」—— 这条规则自己造出了它要防的那个缺陷。
    const actions = maintained
      && entity
      && drawsRowControls(type)
      && !declared.includes('delete')
      && grantedVerbs({ app: { roles } }, entity).includes('delete')
      ? [...declared, 'delete']
      : declared;
    if (declared && actions && actions.length > declared.length) {
      actionNotes.push(`${view.id}=+delete`);
    }
    return {
      ...view,
      type,
      ...(entity ? { entity } : {}),
      ...(actions ? { actions } : {}),
      ...(columns && columns.length > 0 ? { columns } : {}),
      ...(view.title ? {} : { title: view.label ?? view.id }),
    };
  });
  return { views, notes, synthesized, columnNotes, actionNotes };
}

// What the caller most likely meant, when it is not what they typed. Navigation is
// authored by hand beside a synthesized view list, so the two disagree in the ways
// hand-written and generated ids always disagree: case, separators, singular/plural.
function nearestViewId(wanted, ids) {
  const flatten = value => String(value).toLocaleLowerCase('en').replace(/[^a-z0-9]+/gu, '');
  const target = flatten(wanted);
  return ids.find(id => flatten(id) === target)
    ?? ids.find(id => flatten(id).startsWith(target) || target.startsWith(flatten(id)))
    ?? null;
}

function normalizeNavigation(payload, views, { synthesized = false } = {}) {
  const byId = new Map(views.map(view => [view.id, view]));
  const notes = [];
  if (views.length === 0) {
    throw new Error(
      'DERIVE_INVALID: this payload declares no views and none could be synthesized, so '
      + 'navigation has nothing to point at. Declare `views`, or declare `entities` and let '
      + 'one list View per entity be synthesized from them.',
    );
  }
  const supplied = (payload.navigation ?? []).length > 0
    ? payload.navigation
    : views.map(view => ({ label: view.title ?? view.id, view: view.id }));
  const navigation = supplied.map(entry => {
    // A bare view id reads correctly to a person and carries no label; the compiler
    // reads `{label, view}`, so the string form navigated nowhere and named nothing.
    const viewId = typeof entry === 'string' ? entry : entry?.view ?? entry?.viewId;
    if (!viewId) {
      throw new Error(`DERIVE_INVALID: navigation entry ${JSON.stringify(entry)} names no view.`);
    }
    if (!byId.has(viewId)) {
      const ids = [...byId.keys()];
      const nearest = nearestViewId(viewId, ids);
      throw new Error(
        `DERIVE_INVALID: navigation points at view "${viewId}", which this payload does not `
        + `declare. Declared views: ${ids.join(', ')}.`
        // Why the ids look machine-made: the payload named entities and no views, so the
        // views navigation is being checked against were generated from the entities a
        // moment ago. A caller reading only the id list has no way to know that, and the
        // recorded failure is exactly this pair -- hand-written `Dashboard` beside
        // `<entity>-list` ids nothing in the payload mentions.
        + (synthesized
          ? ' Those ids were synthesized from `entities`, because this payload declares no '
            + '`views`. Either declare the View this entry names, or point the entry at one '
            + 'of the ids above.'
          : '')
        + (nearest ? ` Closest declared id: "${nearest}".` : ''),
      );
    }
    if (typeof entry === 'string') notes.push(viewId);
    return {
      label: (typeof entry === 'string' ? null : entry.label) ?? byId.get(viewId).title ?? viewId,
      view: viewId,
      ...(typeof entry === 'string' ? {} : entry.roles ? { roles: entry.roles } : {}),
      // The capability heading a shell draws this destination under, where the payload
      // named one. This normalizer rebuilds the entry field by field rather than
      // spreading it, which is right — an unknown key here is a payload defect, not a
      // feature — and it means every new key has to be added in this one place or it is
      // dropped in silence. `group` was: a PRD compiled 55 grouped entries, `derive`
      // returned 60 ungrouped ones, `projectContract` had nothing to copy, and the rail
      // drew the same flat column it always had while three unit suites stayed green.
      // Only a scaffold run end to end could see it.
      ...(typeof entry !== 'string' && typeof entry.group === 'string' && entry.group.trim() !== ''
        ? { group: entry.group.trim() }
        : {}),
    };
  });
  return { navigation, notes };
}

// The pages the product opens on and the default role cannot reach, said while the
// payload is still the only thing that has to change.
//
// `navigation[].roles` and a role's own entity grants are two statements about the same
// question, and `viewReachableBy` asks them in that order: an entry that lists roles
// decides on its own, before any grant is consulted. So a payload can grant the default
// role `read` on every entity it has and still hand a reader a product with two thirds of
// its pages missing -- not refused, absent: the navigation does not list them and a
// deep link answers 「无权访问」.
//
// Measured on a real 62-view derived product: the default role reached 23 of 62
// destinations, and 39 of the other 39 were pages it held `read` on. Nothing in the run
// said so. Every static gate was green -- the pages exist, the routes exist, the grants
// exist -- and the two declarations were only ever read apart.
//
// Reported for the default role only, and only where the grant is `read`. A submission
// role (`read: false, create: true`) is deliberately kept out of the surfaces it may
// write to, which is 38% of the shipped corpus; counting those makes the warning noise.
// `nocode verify`'s `navigation-access` gate asks the same question three stages later,
// against the compiled contract; this one is three stages earlier and one edit away.
//
// `contract-defects.mjs`'s `navigationClosedToDefaultRole` is the other half of it and
// stays as it is: that one is about entries carrying **no** entity, and says in its own
// comment that a View over an entity the default role may not read is a permission
// decision rather than a defect. It is. This is the complement — the pages it *may*
// read — where the two declarations contradict each other rather than decide anything.
function defaultRoleUnreachable(roles, navigation, views) {
  const defaultRole = roles?.defaultRole;
  const role = roles?.roles?.[defaultRole];
  // An unrestricted role reaches everything the compiler will let it: `navigationFor`
  // adds a wildcard role to any entry that does not already scope itself to another one.
  if (!role || role.access === '*' || !role.entities) return [];
  const byId = new Map(views.map(view => [view.id, view]));
  const reads = view => {
    const entities = [...new Set([view?.entity, ...(Array.isArray(view?.entities) ? view.entities : [])]
      .filter(Boolean))];
    if (entities.length === 0) return false;
    return entities.some(entity => {
      const grant = role.entities[entity]?.read;
      return grant === true || (typeof grant === 'string' && grant.trim() !== '');
    });
  };
  return navigation
    .filter(entry => Array.isArray(entry.roles) && entry.roles.length > 0
      && !entry.roles.includes(defaultRole) && reads(byId.get(entry.view)))
    .map(entry => entry.view);
}

// Two Views that sign the same string are one View to the browser pass.
//
// `domainSignature` is `entity|query|type|columns|cardFields|stateField|actions`, and
// the pass reports the second of any pair carrying the same one as `did not produce a
// distinct domain result from <the first>` -- three rounds of it in a recorded run,
// each round a full browser pass over every route. Nothing before the browser said so,
// because at every earlier stage the two Views are plainly different objects: distinct
// ids, distinct paths, distinct titles. Only the projection collapses them.
//
// It is not an error. Two lists over one entity, split by `where`, are a real design.
// It is a thing worth knowing an hour before the browser opens rather than after.
// Five things a payload can say that a later stage is certain to object to. Each is
// decidable here, from the payload alone, in the 0.3-0.6s `forge derive` already costs;
// each currently surfaces one to three stages later, after a scaffold that takes 18-49s
// and an authoring round trip to read the refusal and edit the payload.
//
// The first four were measured on a 12-entity cold-chain payload, all four firing and
// all four then cleared:
//
//   `actions: []`          -> scaffold `REQUIREMENT_INTERACTION_GAP` x4 (22.6s in)
//   `consignors.phone`     -> `fixtures` gate, the column seeds blank in every record
//   `ops-overview` 1 entity-> one panel; painted 5% of a 1440x900 fold, 16.7% at 5
//   3 orphan `EntityDetail`-> `routes` warn, "only a typed URL reaches it"
//
// The fifth was added after those four got a case wrong on a 9-entity toC payload --
// right about the outcome, wrong about the cause. It is documented at
// `providerSeedRefusals`, below, and unlike the others it does not restate a downstream
// rule but calls it.
//
// The rules are not heuristics about what a good domain looks like. Each one names a
// specific line of downstream code and predicts what that line will do:
//
//   `selection-draft.mjs` picks an action for every `action-workflow` requirement leaf
//   and its last fallback is unconditional, so *one* action in the contract satisfies
//   all of them and *zero* satisfies none.
//
//   `demo-fixtures.ts` drops a field from every seeded record when it is `sensitive` or
//   typed `email`/`phone` (line 262), and seeds the entity no records at all when such a
//   field is also required (line 255). `domain-plan.mjs:94-96` is what makes both
//   predictable from the payload: `sourceType` is the payload's `type` verbatim and
//   `nullable` is `field.required !== true`.
//
//   `route-reachability.mjs:142` warns for a View that nothing opens -- no navigation
//   entry and no link -- which a standalone `EntityDetail` is unless something names it.
//
// Warnings, not refusals, and deliberately so. Every one of the five is a legitimate
// answer for some product: a read-only reporting surface declares no actions, a contact
// list is mostly `phone` columns, a single-entity Dashboard is a real design for a
// domain with one important entity, and a Detail View reached by a link this payload
// does not model is fine, and an entity a visitor submits *should* open empty. The cost
// of being wrong here is a line of prose; the cost of refusing would be a domain the
// caller cannot express.
const BLANKED_FIXTURE_TYPES = new Set(['email', 'phone']);

// Which entities the fixture planner will refuse to seed, asked of the planner itself.
//
// This one does not restate a downstream rule, it *runs* it. `fixtureModeConstraint`
// (generation-governance.mjs) is a pure function of the app definition and one entity,
// and `forge scaffold` calls exactly it to write `industry/fixture-plan.json`. Derive
// already has the definition in hand, so the answer scaffold will give is available
// here for the cost of an import.
//
// It is here because the four rules above got this case wrong in a measured way. On a
// 9-entity toC coffee payload the `entity-seeds-nothing` rule predicted `Order` would
// seed nothing, and it did -- but not for the reason the rule gave. `Order`'s required
// `phone` was never consulted: for `audience: 'toc'` the planner stops at
// `providerBlocksDemoFixtures`, which matched the *label* `订单` against
// `TRANSACTIONAL_ENTITY` long before `demo-fixtures.ts` could look at a field. The same
// run emptied `StoreVisit` (`到店预约`, matched on `预约`) which no rule predicted at all.
// A rule that is right about the outcome and wrong about the cause tells the author to
// edit a field that is not the problem.
//
// The two causes need different answers, so they are separated rather than merged, and
// by a counterfactual rather than by a copy of the regexes: re-ask the same predicate
// with the default role lifted to `access: '*'`. An entity that seeds under the lifted
// role was blocked by authorization -- the default role cannot read it -- and granting
// that read fixes it. One that stays empty was matched on its name or label, and no
// permission change will move it. Copying `TRANSACTIONAL_ENTITY` and
// `STRICTLY_PRIVATE_ENTITY` into this file would have answered the same question and
// then drifted the first time either is edited upstream.
//
// Measured, same payload: `defaultRole` was `admin` (`access: '*'`, so every entity
// counted as publicly readable) and two entities came back empty. With `defaultRole`
// set to `visitor` -- the natural choice for a brand site, and what
// `Object.keys(roles)[0]` yields if `visitor` is simply declared first -- the same
// payload empties five: `RoastBatch`, `Member` and `MemberSubscription` join them,
// every one of the three under the authorization cause. Three surfaces changing from
// seeded to empty is not a thing the payload says out loud anywhere.
//
// Advisory, like the rest. An empty state is the *correct* answer for a record a
// visitor submits, which is the rule's whole purpose -- fabricating someone's order is
// worse than a surface that opens empty. What is worth an early line of prose is which
// surfaces those are, before a scaffold and a browser pass go looking for rows.
async function providerSeedRefusals(appDefinition) {
  if (appDefinition?.audience !== 'toc') return [];
  const { assetPaths } = await import('./lib/assets.mjs');
  const { scripts } = await assetPaths();
  const { fixtureModeConstraint } = await import(path.join(scripts, 'generation-governance.mjs'));
  const emptied = definition => new Set((definition.app?.entities ?? [])
    .filter(entity => fixtureModeConstraint(definition, entity)?.mode === 'empty-state')
    .map(entity => entity.name));

  const blocked = emptied(appDefinition);
  if (blocked.size === 0) return [];

  // The counterfactual. Structured clone so the definition that gets written is untouched.
  const lifted = structuredClone(appDefinition);
  const roles = lifted.app?.roles;
  const roleMap = roles?.roles && typeof roles.roles === 'object' ? roles.roles : roles;
  const defaultRole = roles?.defaultRole;
  if (roleMap?.[defaultRole]) roleMap[defaultRole] = { ...roleMap[defaultRole], access: '*' };
  const stillBlocked = emptied(lifted);

  return [...blocked].map(name => ({
    entity: name,
    cause: stillBlocked.has(name) ? 'name' : 'authorization',
  }));
}

// The floor above which "the fixture planner emptied this product" stops reading as a
// per-entity fact and starts reading as the wrong `audience`. Both halves are measured
// against the 198 shipped `toc` packs -- see the block that uses them.
const AUDIENCE_EMPTY_MIN_ENTITIES = 4;
const AUDIENCE_EMPTY_FLOOR = 0.75;

export function predictableRefusals(payload, views = [], seedRefusals = [], roles = {}, defaultRole = '') {
  const entities = payload.entities ?? [];
  const byName = new Map(entities.map(entity => [entity.name, entity]));
  const navigated = new Set((payload.navigation ?? []).map(entry => entry?.view).filter(Boolean));
  const blanked = field => field?.sensitive === true || BLANKED_FIXTURE_TYPES.has(field?.type);
  const emptied = field => field?.sensitive === true
    || (field?.required === true && BLANKED_FIXTURE_TYPES.has(field?.type));

  const blocks = [];
  const degrades = [];
  // Entities the fixture planner has already refused for its own reason. The field-level
  // rule below must not also claim them: on a toC payload the planner decides first and
  // `demo-fixtures.ts`'s required-contact check is never reached, so naming a field there
  // would send the author to edit something that changes nothing.
  const seedRefusedBy = new Map(seedRefusals.map(entry => [entry.entity, entry.cause]));

  if ((payload.actions ?? []).length === 0) {
    blocks.push({
      rule: 'no-actions',
      note: 'the payload declares no `actions`, so every `action-workflow` requirement leaf '
        + 'the preflight raises has nothing to bind to and scaffold refuses with '
        + '`REQUIREMENT_INTERACTION_GAP`. Measured on a 12-entity payload: four such leaves, '
        + 'four blockers, cleared by adding one action.',
      decide: 'Add at least one entry to `actions` and `forge derive` again. One is enough to '
        + 'clear the gap -- `selection-draft.mjs`\'s last fallback is unconditional -- but the '
        + 'action a reader is actually offered is whichever one you write, so write the verb '
        + 'this product exists to perform rather than a placeholder. Ignore this if the '
        + 'product only presents records and never progresses them: a read-only surface '
        + 'declares no actions and raises no command requirements, and nothing refuses it.',
      // Deliberately coarser than dajgo-nocode's `derive-precheck.mjs`, which counts the
      // actual `action-workflow` requirements and names them. That one is the better
      // warning and this does not replace it -- but it reads `selection.json`, which
      // `scaffold` writes (stages.mjs:472) and therefore does not exist on a first
      // derive. Timestamps from a recorded run: derive.out 19:51:42, selection.json
      // 19:51:43. So the precise check covers a re-derive and this one covers the first
      // pass, which is the pass that pays for the round trip.
      seeAlso: 'dajgo-nocode `derive-precheck.mjs` names the specific requirements, on a re-derive.',
    });
  }

  // A `sharing` rule cannot take a grant away, and it is written most often to try.
  //
  // Verified rather than assumed: `sharing` has no runtime consumer at all. `repository.ts`
  // reads the role's own grant and never mentions the group; the only file in the provider
  // that looks at a `type: 'sharing'` rule is `demo-fixtures.ts`, and it reads it to decide
  // what to seed. So a role holding `read: true` on an entity, plus a sharing rule scoping
  // its read to its own row, reads every row -- the rule changes nothing in either
  // direction, and the contract says two different things about who may see what.
  //
  // Measured on a delivered fitness console: `client` held `Client:read` and carried
  // `{ type: 'sharing', entity: 'Client', roles: ['client'], actions: ['read'],
  // condition: 'record.email == user.email' }`. Every client read all six clients with
  // their states, renewal dates and the coach's private notes, and every submission form
  // drew a relation select over all of them -- a client could file a training video as
  // somebody else. The acceptance review filed both:「客户越权访问」and「客户可以替其他客户
  // 提交内容 ... 构成严重的对象级权限漏洞」.
  //
  // Two things were wrong and only one of them is the spelling. The runtime evaluates a
  // rule condition with the right-hand side as a *literal*, so `user.email` is compared as
  // the string "user.email" and the rule never matches anything -- 1,059 of the shipped
  // corpus's 1,416 rule conditions have that shape. But even a rule that matched would not
  // have narrowed the grant. The scope belongs on the grant, where `repository.ts` enforces
  // it: `"read": "record.ownerId == user.id"`.
  const unconditional = (roleId, entity, action) => {
    const grants = ((payload.roles?.roles ?? payload.roles ?? {})[roleId] ?? {}).entities ?? {};
    return grants[entity]?.[action] === true;
  };
  for (const [id, rule] of Object.entries(payload.rules?.sharing ?? {})) {
    if (rule?.type !== 'sharing' || typeof rule.entity !== 'string') continue;
    const actions = (Array.isArray(rule.actions) ? rule.actions : []).filter(Boolean);
    const noop = (Array.isArray(rule.roles) ? rule.roles : []).flatMap(roleId =>
      actions.filter(action => unconditional(roleId, rule.entity, action))
        .map(action => `${roleId} already holds \`${rule.entity}.${action}: true\``));
    if (noop.length === 0) continue;
    blocks.push({
      rule: 'sharing-cannot-narrow',
      sharingRule: id,
      entity: rule.entity,
      note: `\`sharing.${id}\` scopes ${actions.join('/')} on ${rule.entity} to `
        + `\`${rule.condition}\`, and the roles it names already hold that verb `
        + `unconditionally: ${noop.join('; ')}. Nothing in the runtime reads a sharing `
        + 'rule -- `repository.ts` answers from the grant alone -- so this one changes nothing '
        + 'in either direction: the role reads every row, and every relation select over this '
        + 'entity offers every record in it.',
      decide: `Put the scope on the grant instead of beside it: give ${rule.entity} to these `
        + 'roles as a row-scope expression -- `"read": "record.ownerId == user.id"` -- which is '
        + 'the form `repository.ts` enforces, and drop the sharing rule or keep it only for the '
        + 'roles that hold no grant at all. Note the right-hand side: the runtime resolves '
        + '`user.id` and reads anything else (`user.email`, `user.tenantId`) as a literal '
        + 'string, so a condition written against another actor field never matches.',
    });
  }

  // An `approval` rule that carries only a sentence is a permission hole, not a missing
  // nicety, and it is the shape an authoring turn reaches for every time.
  //
  // The runtime does enforce approvals: `approval-policy.ts` refuses a signature from a
  // role the policy does not name and refuses the move until enough have been cast. It
  // reads two things and neither is a condition -- `definition.effect` (or the older
  // `definition.roles`) for who may approve, and an `approval_gate` step on the workflow
  // for where the refusal applies. All 382 approval rules across the 416 shipped packs
  // carry `effect`; not one of them carries a bare `condition`, so a payload written that
  // way is outside the corpus rather than at its edge.
  //
  // Measured on a delivered laboratory console. The payload declared
  // `{ type: 'approval', entity: 'LabResult', roles: ['doctor','admin'], actions:
  // ['update'], condition: 'approvalStatus must be Approved before status becomes
  // Delivered' }` -- a true sentence about the domain, printed in the brief, read by
  // nothing. Beside it, `approve-result` was an `update_record` workflow setting
  // `approvalStatus` to `Approved`, and the technician role held `LabResult: ['*']`. The
  // acceptance review pressed 批准 as a technician, then recorded delivery on a result with
  // an unsettled balance, and scored 核心流程正确性 4/15:「多个动作只是状态切换,缺少医生
  // 审批、余额结清等前置条件」.
  //
  // Two spellings fail and they fail differently, so they are reported apart: a rule with
  // no `effect` cannot name an approver at all, while a rule that has one but no gate step
  // names them and is never asked.
  const gatedPolicies = new Set();
  const gatedEntities = new Set();
  for (const workflow of payload.workflows ?? []) {
    for (const step of workflow?.steps ?? []) {
      if (step?.type !== 'approval_gate') continue;
      gatedEntities.add(step.entity ?? workflow?.trigger?.entity);
      const named = String(step.policy ?? step.policyId ?? '').split('.').pop();
      if (named) gatedPolicies.add(named.replace(/^(policy|level)_/u, ''));
      // 这道闸坐在一条**跑不动它**的触发器上。
      //
      // 上面那对检查走的是「规则 → 有没有闸」。这一条走反方向,而它是唯一会**静默**的方向:
      // `approval_gate` 只有 `runAction` 执行(`repository.ts` 里它只出现在命令那条路上)。
      // 放在 `record_created` / `record_transitioned` 的工作流里,它既不报错也不拦截 ——
      // 记录照旧创建、照旧迁移,而**唯一能拒绝的那一步**什么都没做。
      //
      // 与「Without it an approval is a button, not a gate」是同一句话的下一层:那句说的是
      // 没写闸,这条说的是写了闸、放错了地方。实测:往 `record_created` 里插一条
      // `approval_gate`(policy 还指向一个不存在的规则),`derive` ok、`scaffold` ok、
      // `verify` 的每一道门都不提它,计划里躺着两处 `approval_gate`。
      const triggerType = workflow?.trigger?.type;
      if (triggerType && triggerType !== 'record_command') {
        blocks.push({
          rule: 'approval-gate-on-a-trigger-that-cannot-run-it',
          workflow: workflow?.id ?? null,
          trigger: triggerType,
          note: `\`${workflow?.id ?? 'this workflow'}\` fires on \`${triggerType}\`, and only a `
            + '`record_command` workflow executes an `approval_gate` -- `runAction` is the one '
            + 'caller. On this trigger the step is skipped in silence: the record is created or '
            + 'moved anyway, nothing refuses, and no gate downstream reports it. An approval that '
            + 'never runs is worse than none, because the contract says the move is guarded.',
          decide: 'Move the gate onto the command that performs the move -- `{ type: '
            + '"record_command", entity, actionId }` -- with the `set_state` it guards after it. '
            + 'A creation or a transition that must be approved is modelled as the *command* '
            + 'somebody presses, not as a hook on the write that already happened.',
        });
      }
    }
  }
  for (const [id, rule] of Object.entries(payload.rules?.approval ?? {})) {
    if (rule?.type !== 'approval' || typeof rule.entity !== 'string') continue;
    const effect = rule.effect && typeof rule.effect === 'object' ? rule.effect : null;
    const approvers = effect?.approverRoles ?? rule.roles;
    const declared = Array.isArray(approvers) && approvers.length > 0;
    const gated = gatedPolicies.has(id) || gatedEntities.has(rule.entity);
    if (effect && declared && gated) continue;
    blocks.push({
      rule: effect && declared ? 'approval-rule-has-no-gate' : 'approval-rule-nothing-enforces',
      approvalRule: id,
      entity: rule.entity,
      note: effect && declared
        ? `\`approval.${id}\` names its approvers, and no workflow step asks them. `
          + '`approval-policy.ts` refuses a move at an `approval_gate` step and nowhere else, '
          + `so every command that moves \`${rule.entity}\` performs its move unapproved and `
          + 'this rule is read by nothing.'
        : `\`approval.${id}\` declares no \`effect\`, so nothing in it says who may approve. `
          + 'The runtime reads `effect.approverRoles` / `effect.requiredApprovals` and the '
          + `state pair beside them; a \`condition\` is prose${rule.condition ? ` -- here, "${String(rule.condition).slice(0, 80)}"` : ''}, `
          + 'stored in the contract and enforced by nothing. Every role the entity\'s '
          + '`actions` grant reaches can perform the approval, including the roles this rule '
          + 'was written to keep out.',
      decide: 'Write the executable half and the step that asks it: `effect: { approverRoles: '
        + `${JSON.stringify(Array.isArray(approvers) ? approvers : ['<role>'])}, requiredApprovals: 1, `
        + 'stateField: "<the lifecycle field>", approvedState: "<the state approval reaches>" }` '
        + `on the rule, and \`{ id: "gate", type: "approval_gate", policy: "${id}" }\` as the step `
        + 'before the `set_state` in the workflow that performs the move. The `actions` grant '
        + 'beside it needs no hand-narrowing: once the gate exists, `approvalGateRefusal` '
        + 'withholds the control from every role the policy does not name, and '
        + '`recordActionAllowed` hands it to every role the policy does name whether or not '
        + 'they hold `actions`. Declaring the gate is what makes both true.',
    });
  }

  // A state edge whose `condition` can never be true.
  //
  // `conditionRefusal` is strict on purpose — an operator it does not know refuses the move
  // rather than reading as "not met" — but the refusal arrives at the press, on a product
  // already delivered. Three spellings make an edge nobody can ever take, and all three are
  // visible here, in the payload, while the author is still holding it:
  //
  //   - an operator outside the eight. `lt` instead of `<` is the one to expect, because
  //     `in` / `not_in` beside them are words and the comparisons are symbols.
  //   - `in` / `not_in` whose `value` is not an array. `"value": "held"` looks right and
  //     matches nothing.
  //   - a `field` the entity does not declare. `record[field]` is then always `undefined`,
  //     so every operator but `!=` is false on every row — and `!=` is true on every row,
  //     which is the same defect wearing the opposite answer.
  //
  // Kept to facts about the payload: whether the values a column *holds* can ever satisfy
  // the comparison is a question about the data, and answering it here would refuse
  // ordinary contracts.
  const CONDITION_OPERATORS = ['==', '!=', 'in', 'not_in', '<', '<=', '>', '>='];
  for (const entity of entities) {
    const columns = new Set((entity.fields ?? []).map(field => field?.name).filter(Boolean));
    for (const field of entity.fields ?? []) {
      for (const transition of field?.transitions ?? []) {
        const condition = transition?.condition;
        if (!condition || typeof condition !== 'object') continue;
        const edge = `${entity.name}.${field.name} ${transition.from ?? '?'} -> ${transition.to ?? '?'}`;
        const cause = !condition.field || !condition.operator
          ? 'it declares no `field` or no `operator`, so there is nothing to evaluate'
          : !CONDITION_OPERATORS.includes(condition.operator)
            ? `\`${condition.operator}\` is not one of ${CONDITION_OPERATORS.join(', ')}`
            : (condition.operator === 'in' || condition.operator === 'not_in')
                && !Array.isArray(condition.value)
              ? `\`${condition.operator}\` needs an array \`value\`, and this one is `
                + `${JSON.stringify(condition.value ?? null)}`
              : !columns.has(condition.field)
                ? `\`${condition.field}\` is not a column of ${entity.name}, so the server reads `
                  + '`undefined` on every row'
                : null;
        if (!cause) continue;
        blocks.push({
          rule: 'transition-condition-never-true',
          entity: entity.name,
          transition: edge,
          note: `The condition on ${edge} cannot be satisfied: ${cause}. `
            + '`conditionRefusal` refuses the move, so this edge is a lifecycle dead end — '
            + 'every record that reaches this state stays in it, and the product\'s own '
            + 'sentence blames the record rather than the contract.',
          decide: 'Write the comparison the business states: `condition: { field: "<a column '
            + 'of this entity>", operator: "<one of ' + CONDITION_OPERATORS.join(' ') + '>", '
            + 'value: <literal, or an array for in/not_in> }`. The four comparisons read '
            + 'numbers as numbers (a column holding "300" counts) and everything else as '
            + 'strings, which is right for an ISO date. Drop the condition entirely if the '
            + 'rule it was reaching for is about who acts rather than what the record holds '
            + '-- that is `allowedRoles`, `ownerOnly` or an approval gate.',
        });
      }
    }
  }

  // An approval that names an approver this product does not have.
  //
  // The two rules above ask whether the approval is *executable*; this one asks whether
  // anybody can execute it. `approvalRoleRefusal` refuses every role outside
  // `approverRoles`, so a policy naming `admin` in a product whose roles are `clinician`,
  // `technician` and `facility_admin` refuses all three -- and the command it guards is the
  // only way to sign, so the record stops there. Nothing else reports it: the rule has an
  // `effect`, it has a gate, and every check upstream of the role list is satisfied.
  //
  // Measured on the shipped corpus, where the same generator writes generic role names into
  // rules whose products never declare them: 6 unknown names across 3 of the 387 approval
  // rules. All 3 are survivable there only because those packs also carry an `access: '*'`
  // role, which the gate exempts -- i.e. the approval works for the administrator and for
  // nobody the rule actually meant. A derived payload has no such guarantee, and a delivered
  // clinical console shipped exactly this shape: 「Doctor Results Tracking showed no
  // actionable approval control on the In Progress records.」
  //
  // Reported, not blocked, and only for names that match no role at all -- a spelling
  // mismatch is a fact about the payload, while "this role cannot read the entity" is a
  // second question with its own answers.
  const declaredRoleIds = new Set([
    ...Object.keys(roles ?? {}).filter(key => key !== 'defaultRole'),
    ...payloadRoleList(payload).map(role => role?.id).filter(Boolean),
  ]);
  const unrestrictedExists = payloadRoleList(payload).some(role => role?.access === '*')
    || Object.values(roles ?? {}).some(role => role?.access === '*');
  for (const [id, rule] of Object.entries(payload.rules?.approval ?? {})) {
    if (rule?.type !== 'approval' || typeof rule.entity !== 'string') continue;
    const approvers = rule.effect?.approverRoles ?? rule.roles;
    if (!Array.isArray(approvers) || approvers.length === 0) continue;
    if (declaredRoleIds.size === 0) continue;
    const unknown = approvers.filter(role => typeof role === 'string' && !declaredRoleIds.has(role));
    if (unknown.length === 0) continue;
    const stranded = unknown.length === approvers.length;
    blocks.push({
      rule: 'approval-rule-names-unknown-role',
      approvalRule: id,
      entity: rule.entity,
      note: `\`approval.${id}\` names ${unknown.map(role => `\`${role}\``).join(', ')} as `
        + `approver${unknown.length > 1 ? 's' : ''} of ${rule.entity}, and this product declares `
        + `no such role -- it has ${[...declaredRoleIds].map(role => `\`${role}\``).join(', ')}. `
        + (stranded
          ? `Every role the rule names is unknown, so ${unrestrictedExists
            ? 'the only actor who can sign is whichever role holds `access: "*"` -- the approval '
              + 'exists for the administrator and for nobody it was written about.'
            : 'nobody in this product can sign, and the command behind the gate is the only way '
              + 'to. Any record that reaches the approval state stops there permanently.'}`
          : 'The named roles that do exist can still sign; the unknown ones are read by nothing.'),
      decide: `Spell the approver with the role id it has in \`roles\`, or add the role. The gate `
        + 'reads `approverRoles` literally (a role holding `access: "*"` is the one exemption), '
        + 'and the same list is what hands the approver the command: `recordActionAllowed` '
        + 'admits a role the policy names even without an `actions` grant, so the id being '
        + 'right is what draws the approve control for the person who has to press it.',
    });
  }

  // A metric that names a query nothing declares prints a confident `0`.
  //
  // `metrics` gained a `query` because a figure over *some* rows had no way to say so: a
  // delivered lab console led with 「待付供应商项 12」 while the list page beside it, filtered
  // by the `open-payables` query the same payload had already written, showed three. The
  // review filed 「工作台核心数字错误」. The fix is declarable now — and it introduces one new
  // way to be wrong, which is this: `projectContract` drops a `query` naming nothing, so the
  // tile silently reverts to counting every row, and a mistyped id looks exactly like the
  // defect it was written to fix.
  //
  // The second half is the entity. A query returns rows of its own `source`; a metric whose
  // `entity` is something else then sums a column of an entity whose rows it does not hold,
  // and the field lookup behind the tile's 口径 line names the wrong one.
  const declaredQueries = new Map((payload.queries ?? [])
    .filter(query => query && typeof query.id === 'string')
    .map(query => [query.id, query]));
  const metricQueryProblems = [];
  for (const view of payload.views ?? []) {
    for (const metric of view?.metrics ?? []) {
      if (typeof metric?.query !== 'string' || !metric.query) continue;
      const declared = declaredQueries.get(metric.query);
      if (!declared) {
        metricQueryProblems.push({
          view: view.id, metric: metric.label ?? metric.id ?? metric.entity, query: metric.query,
          why: 'names no declared query',
        });
      } else if (declared.source && metric.entity && declared.source !== metric.entity) {
        metricQueryProblems.push({
          view: view.id, metric: metric.label ?? metric.id ?? metric.entity, query: metric.query,
          why: `reads \`${declared.source}\` while the metric counts \`${metric.entity}\``,
        });
      }
    }
  }
  if (metricQueryProblems.length > 0) {
    blocks.push({
      rule: 'metric-query-undeclared',
      metrics: metricQueryProblems,
      note: `${metricQueryProblems.length} metric(s) name a \`query\` this payload cannot `
        + 'resolve. `projectContract` drops an unresolvable one, so the tile counts every row '
        + 'of its entity and prints that total under the label somebody wrote — the exact '
        + 'wrong-number-under-the-right-heading this key exists to prevent, and invisible on '
        + 'screen because a total and a filtered figure look equally finished.',
      decide: `Declare the query in \`queries\` — \`{ id, label, source: <the metric's own `
        + 'entity>, where: "record.<field> == \'<value>\'" }` — and give it a `label` a reader '
        + 'can see, because the tile prints it under the figure as the 口径. Where the metric '
        + 'really is over every row, drop its `query` rather than leaving an id that resolves '
        + 'to nothing.',
      declaredQueries: [...declaredQueries.keys()],
    });
  }

  // `validation` splits in two, and reporting it as one thing was wrong for the half that runs.
  //
  // `sharing` above is inert against the grant. This one used to be inert against everything,
  // and the note below said so. It is not any more: `record-invariants.ts` compiles
  // `effect.refuse` into a server-side check, and `effect.total` / `effect.unique` /
  // `effect.related` each have their own compiler beside it -- a write that violates one is
  // refused with 400 and the rule's own `message`, before it reaches the table.
  //
  // The stale note cost three products in a row. Each authored five validation rules, each
  // carried `effect.refuse`, and each was told by this block that "the server accepts a write
  // that violates every one of them" -- so the authoring turn either re-implemented the rule
  // it had already declared, in `business-rules.ts`, or dropped it. A refusal that reports a
  // working mechanism as broken is worse than no refusal: it is read, believed, and acted on.
  //
  // 同一份实测在另一侧也撞上了:一份阿语事件台声明 `refuse: "record.reportedAt > $now"`,
  // 服务端确实让一次未来时间的 create 返回 400 并带上作者自己写的消息,这条判据却告诉他
  // 「服务端会接受违反它们的写入」。读 `effect` 的是 `record-invariants.ts`,不是散文。
  //
  // So: prose is still reported, because prose still enforces nothing. The executable half is
  // echoed back as a receipt instead, the same shape `integrityByDeclaration` uses -- an
  // author who cannot see the rule they wrote in that list knows it did not compile.
  //
  // 认「可执行」看的是形状不是键在不在:`refuse` 要一个非空字符串,`unique` 要一个非空数组,
  // `total` / `related` 要一个对象。`effect: { refuse: '' }` 这种空壳编不出检查,算回散文。
  // 键的清单单独留着,下面那张回执要按它列出每条规则实际用了哪几种。
  const EXECUTABLE_EFFECT_KEYS = [
    'refuse', 'total', 'unique', 'related',
    // 后加的三种,和上面四种同一条路(`compileRules` 原样写进 plan,`record-invariants.ts`
    // 在写入前读)。加在这里而不是另起一张表:漏一处,一条写对了 `freezeAfter` 的规则会被
    // 下面那条 `validation-rule-is-prose` 报成「服务端不执行」—— 一句假警告比不报更坏,
    // 它会让作者去改一条本来就对的规则,`effect.unique` 上实测发生过一次。
    'requireParentState', 'freezeAfter', 'noOverlap',
  ];
  const executableEffect = rule => executableEffectKeys(rule).length > 0;
  const executableEffectKeys = (rule) => {
    const effect = rule?.effect;
    if (!effect || typeof effect !== 'object' || Array.isArray(effect)) return [];
    // 逐种形状:`effect.refuse` 要一个非空字符串,`effect.unique` 要一个非空数组,
    // `effect.total`、`effect.related`、`effect.requireParentState`、`effect.freezeAfter`、
    // `effect.noOverlap` 各要一个对象 —— `record-invariants.ts` 读的就是这七种。
    // 空壳(`{ refuse: '' }`、`{ unique: [] }`)编不出检查,算回散文。
    return EXECUTABLE_EFFECT_KEYS.filter((key) => {
      const value = effect[key];
      if (key === 'refuse') return typeof value === 'string' && value.trim() !== '';
      if (key === 'unique') return Array.isArray(value) && value.length > 0;
      return !!value && typeof value === 'object';
    });
  };
  const validationRules = Object.entries(payload.rules?.validation ?? {})
    .filter(([, rule]) => rule?.type === 'validation');
  const validations = Object.entries(payload.rules?.validation ?? {})
    .filter(([, rule]) => rule?.type === 'validation' && !executableEffect(rule));
  const enforced = validationRules.filter(([, rule]) => executableEffect(rule));
  if (validations.length > 0) {
    blocks.push({
      rule: 'validation-rule-is-prose',
      rules: validations.map(([id]) => id),
      entities: [...new Set(validations.map(([, rule]) => rule.entity).filter(Boolean))],
      note: `${validations.length} \`validation\` rule(s) carry only a \`condition\`, and a `
        + 'condition is a sentence. Nothing reads it: the server accepts a write that violates '
        + 'every one of them, the create form asks for the fields and the row saves. Rules that '
        + 'do carry an `effect` — `refuse`, `unique`, `total` — are enforced by '
        + '`record-invariants.ts` before the write and are not in this list.'
        + (enforced.length > 0
          ? ` The other ${enforced.length} rule(s) in this same key do carry an executable `
            + '`effect` and are enforced — these are the ones left behind.'
          : ''),
      decide: 'First try to give each one its executable half, because most of them have one. '
        + '`effect: { refuse: "record.<field> <op> record.<field> | <number> | \'<literal>\'", '
        + 'message }` compares two columns of one record (an end against a start, a refund '
        + 'against what was paid) or compares against `$now` / `$today`, and refuses with 400; '
        + '`effect: { unique: ["<field>", …] }` refuses a duplicate with 409; '
        + '`effect: { total: { via, field, aggregate }, refuse: "> parent.<field>" }` sums this '
        + 'entity across one parent and refuses when it exceeds. An id format is '
        + '`validation.pattern` on the field and a bound is `validation.min` / `max` on the '
        + 'field — both checked by the server too. A rule spanning two entities with no '
        + 'relation between them is the one shape none of those reaches — implement that one '
        + 'in `business-rules.ts`\'s `beforeCreate` / `beforeUpdate`, and say in the handover '
        + 'which rules are enforced and which are stated.',
    });
  }

  // 一条**可执行**的 `validation` 规则,指着一个不存在的列或不存在的关系。
  //
  // 这一族到今天为止一处校验都没有,而每一个编译器对读不懂的形状都是静默 `continue` —— 也就是
  // 说一个拼错的列名让整条规则消失,声明写得出、编译过得去、brief 照印,而运行时零读者。
  // `record-invariants.ts` 的头注释对这种状态的评价是「比它压根不存在更糟」,`effect.refuse`
  // 那一半已经有 `uncompilableInvariantsOf` 说话,`unique` / `total` / `related` 和后加的
  // 三种一直没有。七种放在同一处,因为它们的失败方式逐字相同,而分七处写会漏掉下一种。
  //
  // 报在 `derive` 而不是拒:一个引用不存在的列的规则是作者的笔误,而这是它还能被一个键改掉的
  // 时刻 —— scaffold 之后同一句话要付一次 `redomain`。
  {
    const columnsOf = (name) => {
      const entity = byName.get(name);
      return entity ? new Set((entity.fields ?? []).map(field => field?.name).filter(Boolean)) : null;
    };
    const relationTargetOf = (name, via) => {
      const field = (byName.get(name)?.fields ?? []).find(item => item?.name === via);
      return field?.type === 'relation' && field.relationEntity ? String(field.relationEntity) : null;
    };
    const dangling = [];
    for (const [id, declared] of validationRules) {
      const own = columnsOf(declared.entity);
      // 实体名本身不对是另一条判据的地盘(`validateExtension`),这里不重复说。
      if (!own) continue;
      const effect = declared.effect ?? {};
      const missing = [];
      const wantColumn = (value, where) => {
        if (typeof value === 'string' && value && !own.has(value)) missing.push(`${where}: ${value}`);
      };
      // 父记录那一侧要两步:先要有这个关系,再要目标实体上有那一列。
      const wantParentColumn = (via, field, where) => {
        const target = relationTargetOf(declared.entity, via);
        if (typeof via === 'string' && via && !target) {
          missing.push(`${where}.via: ${via}(不是 ${declared.entity} 上的 relation)`);
          return;
        }
        const parent = target ? columnsOf(target) : null;
        if (parent && typeof field === 'string' && field && !parent.has(field)) {
          missing.push(`${where}.field: ${target}.${field}`);
        }
      };
      for (const column of Array.isArray(effect.unique) ? effect.unique : []) wantColumn(column, 'unique');
      if (effect.total && typeof effect.total === 'object') {
        wantColumn(effect.total.field, 'total.field');
        if (typeof effect.total.via === 'string' && effect.total.via
          && !relationTargetOf(declared.entity, effect.total.via)) {
          missing.push(`total.via: ${effect.total.via}(不是 ${declared.entity} 上的 relation)`);
        }
      }
      if (effect.related && typeof effect.related === 'object') {
        wantParentColumn(effect.related.via, effect.related.field, 'related');
        wantColumn(effect.related.matchesRecord, 'related.matchesRecord');
      }
      if (effect.requireParentState && typeof effect.requireParentState === 'object') {
        wantParentColumn(
          effect.requireParentState.via, effect.requireParentState.field, 'requireParentState',
        );
      }
      if (effect.freezeAfter && typeof effect.freezeAfter === 'object') {
        wantColumn(effect.freezeAfter.field, 'freezeAfter.field');
        for (const column of Array.isArray(effect.freezeAfter.fields) ? effect.freezeAfter.fields : []) {
          wantColumn(column, 'freezeAfter.fields');
        }
      }
      if (effect.noOverlap && typeof effect.noOverlap === 'object') {
        wantColumn(effect.noOverlap.subject, 'noOverlap.subject');
        wantColumn(effect.noOverlap.start, 'noOverlap.start');
        wantColumn(effect.noOverlap.end, 'noOverlap.end');
        wantColumn(effect.noOverlap.when?.field, 'noOverlap.when.field');
      }
      // `refuse` 的 `record.<列>` 记号。`total` 的 `refuse` 只写右半边(`> parent.x`),
      // 那里一个 `record.` 都不会出现,所以同一条正则对两种写法都安全。
      if (typeof effect.refuse === 'string') {
        for (const token of effect.refuse.matchAll(/record\.([A-Za-z_][A-Za-z0-9_]*)/gu)) {
          wantColumn(token[1], 'refuse');
        }
      }
      if (missing.length > 0) dangling.push(`${id} (${declared.entity}) → ${missing.join('、')}`);
    }
    if (dangling.length > 0) {
      blocks.push({
        rule: 'validation-rule-names-unknown-column',
        rules: dangling,
        note: `${dangling.length} 条可执行的 \`validation\` 规则指着这个契约没有的列或关系。`
          + '每一个编译器对读不懂的形状都是静默 `continue`,所以后果不是报错而是**消失**:'
          + '规则印在 brief 上、写在契约里,而服务端一次都不会读它。一个拼错的列名和一条'
          + '根本没写的规则,从产品外面看一模一样。',
        decide: '把每一处改成这个实体真的声明的列名。`via` 要的是**本实体上的 relation 字段**'
          + '(和 `rollup.via` 同一个词),`related.field` / `requireParentState.field` 要的是'
          + '**目标实体上的**列,其余都是本实体自己的列。规则本来要说的那句话如果需要一个还不'
          + '存在的列或关系,那就先把那一列/那一条 `relationEntity` 加进 `entities`。',
      });
    }
  }

  for (const entity of entities) {
    const zeroing = (entity.fields ?? []).filter(emptied).map(field => field.name);
    if (zeroing.length > 0 && !seedRefusedBy.has(entity.name)) {
      blocks.push({
        rule: 'entity-seeds-nothing',
        entity: entity.name,
        fields: zeroing,
        // Two paths, and the note used to state only one of them as if it were both.
        // `buildPlannedFixtures` (the path every `fixtures --apply` takes, because it writes
        // the plan) keeps the records and drops *the field* from each one; only the
        // bootstrap path -- no fixture plan on disk at all -- refuses the whole entity on
        // `hasRequiredSensitiveContact`. A delivered fitness console was told here that its
        // `Client` would seed nothing, kept the field required anyway, and seeded six
        // clients; the wrong half of the note cost that run a decision cycle it did not owe.
        note: `\`${entity.name}\` carries a required \`email\`/\`phone\` field (or one marked `
          + '`sensitive`), and `demo-fixtures.ts` never writes a value into one. With a fixture '
          + 'plan on disk the records still seed and that field is blank on every row; with no '
          + 'plan at all the bootstrap path refuses the entity outright and seeds *no records*, '
          + 'so every View over it renders its empty state.',
        decide: `Neither path fills ${zeroing.join(', ')}, so decide what the column is for: `
          + 'keep it and expect it blank in the demo (a login identifier the request states is '
          + 'the usual case, and it stays in the contract and on the forms), or move the detail '
          + 'to a field the fixtures will fill. Marking it `required: false` only changes the '
          + 'no-plan path, where it buys three seeded records with that one field blank. '
          + 'A value the demo has to *show* is typed `text` — all `email` buys is a format hint, '
          + 'and a reviewed value written into an `email` column is discarded on apply. '
          + 'Left required and empty, the column is a blank on every seeded record and never '
          + 'appears anywhere in the demo.',
      });
    }
  }

  // Every entity emptied at once is not a fixture problem, it is the audience.
  //
  // `toc` makes the fixture planner seed only what the *public* role may read, which is
  // right for a brand site whose one entity is a form a visitor submits. Point it at an
  // operator's console -- a coach's client book, a back office, anything whose whole
  // point is that a logged-in staff member runs it -- and the same rule empties the
  // entire product: every list opens on its empty state, every required relation offers
  // an empty picker, and the browser pass has nothing to click.
  //
  // Measured on a delivered 13-entity fitness console declared `toc`: all 13 entities
  // were forced `empty-state` and 11 of its 14 Views shipped with no rows. The run met
  // that after `scaffold`, in `verify`'s `mutation-readiness` gate -- which says exactly
  // this, and says it too late, because `derive` refuses a scaffolded root
  // (`DERIVE_AFTER_SCAFFOLD`). Getting back cost `derive --force`, `scaffold --restart`,
  // a whole app moved aside, and then ten minutes of hand-writing records through the
  // API. Here it is one key in the payload.
  //
  // Calibrated against the shipped library rather than guessed: of the 198 `toc` packs,
  // 191 declare fewer than four entities (141 declare exactly one -- a landing page and
  // its enquiry form), and of the five that declare four or more, the highest proportion
  // emptied is 67% (`ai-credits-saas-portal`, 6 of 9). So four entities and 75% is a
  // floor no authored consumer product in the corpus reaches, and both derives of that
  // fitness payload clear it (13/13 and, after two catalogue reads were opened, 11/13).
  if (seedRefusals.length >= AUDIENCE_EMPTY_MIN_ENTITIES
    && entities.length > 0
    && seedRefusals.length / entities.length >= AUDIENCE_EMPTY_FLOOR) {
    blocks.push({
      rule: 'toc-audience-empties-the-product',
      emptied: seedRefusals.length,
      entities: entities.length,
      note: `this payload declares \`"audience": "toc"\`, and ${seedRefusals.length} of its `
        + `${entities.length} entities are forced to \`empty-state\` by it -- so nearly every `
        + 'View this product routes opens on its empty state, with no rows for a reader to '
        + 'act on and an empty picker behind every required relation. A consumer product '
        + 'whose records are all visitor submissions is a real shape, but no authored `toc` '
        + 'pack in the shipped library empties this proportion (the highest is 67% of 9 '
        + 'entities); a product this size whose records only a signed-in operator may read '
        + 'is a ToB console that says `toc`.',
      decide: 'If a coach, an operator or an admin is who this product is *for*, set '
        + '`"audience": "tob"` in this payload and derive again -- the planner then seeds '
        + 'every entity the roles maintain, and the same product opens with records in it. '
        + 'Do this now: after `scaffold`, `derive` refuses the root outright and the way '
        + 'back is `derive --force` plus `scaffold --restart`, which moves the whole app '
        + 'aside. If it really is a consumer product and these records really are each '
        + "visitor's own, nothing here is wrong -- design the empty states, and expect "
        + '`verify` to report the same surfaces under `mutation-readiness`.',
    });
  }

  for (const { entity: name, cause } of seedRefusals) {
    degrades.push({
      rule: 'toc-entity-seeds-empty',
      entity: name,
      cause,
      note: cause === 'name'
        ? `\`${name}\` matched \`generation-governance.mjs\`'s transactional/private name `
          + 'test on its name or label, so the fixture plan will set it `empty-state` and '
          + 'every View over it opens with no rows. This is the rule working: the records it '
          + 'describes are ones a real person submits, and seeding invented ones is worse '
          + 'than an empty surface.'
        : `\`${name}\` is set \`empty-state\` because the default role cannot read it. On a `
          + 'toC app the fixture planner seeds only what a visitor may see, so an entity '
          + 'behind a login opens with no rows even though nothing about it is personal.',
      decide: cause === 'name'
        ? 'Nothing to change unless the name is wrong -- no permission edit moves this one. '
          + 'Worth knowing so the empty state is designed rather than discovered: give the '
          + 'View an empty state that says what to do, and do not plan a browser check that '
          + 'needs a row here.'
        : `Grant the default role \`read\` on ${name} if this surface is genuinely public, `
          + 'and it seeds three demo records instead. Leave it if the entity really is '
          + 'behind a login -- then the empty state is correct and only the expectation '
          + 'needs adjusting.',
    });
  }

  for (const view of views) {
    const entity = view.entity ? byName.get(view.entity) : null;
    if (entity) {
      // `Array.isArray` and not `?? []`, because `columns` is two keys wearing one name:
      // field names on an `EntityList` and a grid column *count* on a `GalleryView`
      // (`pest-gallery` declares `columns: 3` in the shipped corpus, and
      // `shipped-contract.mjs` says so). A payload that copied that idiom onto its own
      // gallery reached this line and died `(view.columns ?? []).filter is not a
      // function` -- a TypeError out of the *precheck*, before a single refusal was
      // printed, on a payload the rest of this compiler handles. Measured: two `redomain`
      // rounds and a re-authored payload spent answering a crash whose whole content was
      // that a number is not an array. A count has no columns to find blank in it.
      const blank = (Array.isArray(view.columns) ? view.columns : []).filter(column => {
        const field = (entity.fields ?? []).find(candidate => candidate.name === column);
        return field && blanked(field) && !emptied(field);
      });
      if (blank.length > 0) {
        degrades.push({
          rule: 'column-always-blank',
          view: view.id,
          columns: blank,
          note: `\`${view.id}\` puts ${blank.join(', ')} on screen, and \`demo-fixtures.ts\` `
            + 'drops that field from every record it seeds. The rows are there; the column is '
            + 'empty in all of them, which reads as missing data rather than as withheld data.',
          decide: 'Drop the column from this View, or accept a blank column and say so in the '
            + 'field\'s label. Real records will fill it; nothing you can generate will.',
        });
      }
    }
    const named = Array.isArray(view.entities) ? view.entities.filter(Boolean) : [];
    if (view.type === 'Dashboard' && named.length <= 1) {
      degrades.push({
        rule: 'single-entity-dashboard',
        view: view.id,
        note: `\`${view.id}\` is a Dashboard naming ${named.length === 1 ? 'one entity' : 'no entities'}, `
          + 'so it renders a single panel on a surface shaped to hold several. Measured on a '
          + 'real overview page: one entity painted 5% of a 1440x900 fold, five painted 16.7%.',
        decide: `Give it \`entities: [...]\` naming the several this overview is meant to read, `
          + 'or declare `type: "EntityList"` if it really is a list of one thing.',
      });
    }
    // A standalone submission page over an entity whose list already opens a create
    // dialog. The sibling of `detail-view-nothing-opens` above, and it was the half that
    // was missing: that rule says a separate Detail route is redundant because
    // `EntityListView` already opens a per-record dialog, and exactly the same is true of
    // create -- the list draws its own create entry (`RecordFormDialog` behind the
    // `New`/`新建` button), so an `EntityForm` View over the same entity is a *second*
    // door to the same form, on its own route, in its own navigation slot.
    //
    // Reported from a delivered console: `sales` declared `create` and `sales-new` was an
    // `EntityForm` over the same entity, so the product shipped a nav entry
    // `Satış Ekle` opening a full-page form beside a `+ Yeni` button on
    // `Satışlar` opening a dialog over the identical 18 fields. Neither is broken;
    // together they are two answers to one question, and the reviewer asked why the page
    // exists at all.
    //
    // A degrade rather than a block, because the standalone page is sometimes the point --
    // a public submission form the reader reaches without ever seeing the list is the
    // shape `FormView` exists for, and on that product no list declares `create` at all,
    // so this never fires for it. It fires only when both doors are already open.
    if (view.type === 'EntityForm' && view.entity) {
      const alsoCreates = views.filter(other => other.id !== view.id
        && other.type !== 'EntityForm'
        && other.entity === view.entity
        && (other.actions ?? []).includes('create'));
      if (alsoCreates.length > 0) {
        degrades.push({
          rule: 'form-view-duplicates-create',
          view: view.id,
          entity: view.entity,
          alsoCreatedBy: alsoCreates.map(other => other.id),
          note: `\`${view.id}\` is an \`EntityForm\` over ${view.entity}, and `
            + `${alsoCreates.map(other => `\`${other.id}\``).join(', ')} already declare${alsoCreates.length === 1 ? 's' : ''} `
            + '`create` over the same entity -- so the product ships two create entries for it: '
            + 'a navigation destination holding a full-page form, and a button on the list '
            + 'opening a dialog over the identical fields. `FormView` also draws create alone, '
            + 'so any `update` or `delete` on this View has no control and `verify` reports it '
            + 'under `capabilities.undrawable`.',
          decide: `Drop \`${view.id}\` and let the list's own create dialog be the entry -- that is `
            + 'what the shared renderer already draws. Keep it only when this form is meant to be '
            + 'reached without the list (a public submission surface, a guided multi-step intake), '
            + `and then take \`create\` off ${alsoCreates.map(other => `\`${other.id}\``).join(', ')} `
            + 'so there is one way in rather than two.',
        });
      }
    }
    if (view.type === 'EntityDetail' && !navigated.has(view.id)) {
      degrades.push({
        rule: 'detail-view-nothing-opens',
        view: view.id,
        note: `\`${view.id}\` is a standalone \`EntityDetail\` that no \`navigation\` entry names, `
          + 'so `route-reachability.mjs` will warn that only a typed URL reaches it. The shared '
          + '`EntityListView` already opens a per-record detail dialog, so a separate Detail '
          + 'route is often redundant rather than merely unreachable.',
        decide: 'Add a `navigation` entry for it, or drop the View and let the list\'s own '
          + 'record dialog be the detail surface.',
      });
    }
  }
  // A lifecycle nobody may drive, and a command nobody may run.
  //
  // `actions` and `transitions` are two more authorities beside the four CRUD verbs, and
  // neither is implied by any of them -- a role holding `update: true` on an entity whose
  // status field declares transitions still gets a 403 from `manusDomain.transition`, and
  // the control the renderer drew for it is permanently disabled. That is stated in
  // `payload-help.mjs` under `roles`, and it is stated where an author reads it *after*
  // writing the payload.
  //
  // So it is checked here instead, against the compiled grants. Measured on a delivered
  // Portuguese fitness console: the payload declared three state machines
  // (`WorkoutPlan.status` draft->active->completed->archived, `StudentProfile.status`,
  // `StudentTrainerLink.status`) and one custom action, and gave neither role either
  // authority. Every gate passed. `verify` was green. The defect surfaced only after
  // scaffold, seed and a browser pass, as `403 Role is not allowed to run transition
  // Ativar plano on WorkoutPlan` -- three stages and a repair loop after the payload that
  // could have said so.
  //
  // A `degrade` rather than a `block`: the product compiles and serves, it just ships
  // dead controls. Silent when the payload declares no lifecycle and no action, because
  // then there is no authority to withhold.
  const unrestricted = role => role?.access === '*';
  const grantsOf = (role, entityName) => (unrestricted(role) ? { transitions: true, actions: true } : (role?.entities ?? {})[entityName] ?? {});
  const roleEntries = Object.entries(roles ?? {});

  // Who a request with no identity is.
  //
  // `router.ts` answers an unauthenticated request with `authorization.localDemoRole`,
  // which is this payload's `defaultRole` -- on every `nocode preview`, every `npm run dev`
  // and every deployment nobody configured OAuth on. `unauthenticated-is-default-role`
  // already guarantees the *compiler* never promotes that role to the administrator, and
  // it cannot guarantee anything about a payload that simply declares the administrator as
  // the default. A delivered 車輛 console did exactly that (`"defaultRole": "admin"`,
  // `access: "*"`) and its acceptance review filed it as 「未登录用户可能直接获得管理员能力」,
  // beside a role model it otherwise scored well.
  //
  // Read off the grants, never off the name: three of the four packs this fires on call
  // that role `support-agent`, `responder` and `relationship-manager`. Both spellings of
  // "everything" count -- `access: '*'`, and an `entities` map holding all four verbs on
  // every declared entity -- because a payload that writes the second means the first.
  //
  // Silent when the payload declares one role: a product with a single audience has no
  // narrower identity to fall back to, and demanding one would be inventing a role the
  // request never described. Measured over the 416 shipped packs: 4 fire, and all 4 carry
  // a narrower role they could have defaulted to.
  const everyVerb = role => {
    if (unrestricted(role)) return true;
    const grants = role?.entities;
    if (!grants || typeof grants !== 'object') return false;
    const names = entities.map(entity => entity.name);
    return names.length > 0 && names.every(name =>
      ['read', 'create', 'update', 'delete'].every(verb => grants[name]?.[verb] === true));
  };
  const defaultGrant = (roles ?? {})[defaultRole];
  const narrower = roleEntries.filter(([id, role]) => id !== defaultRole && !everyVerb(role));
  if (defaultGrant && everyVerb(defaultGrant) && narrower.length > 0) {
    blocks.push({
      rule: 'default-role-is-unrestricted',
      role: defaultRole,
      note: `\`defaultRole\` is \`${defaultRole}\`, and that role holds every verb on every `
        + 'entity. `authorization.localDemoRole` is compiled from it, and `router.ts` answers a '
        + 'request carrying no identity with that role -- so on the preview, on `npm run dev` '
        + 'and on any deployment without OAuth, an anonymous visitor holds create, update and '
        + `delete on everything. The payload declares ${narrower.length} narrower role(s) `
        + `(${narrower.map(([id]) => id).join(', ')}), so the product does have a floor; this `
        + 'names which one it stands on.',
      decide: `Set \`defaultRole\` to the narrowest identity the product actually opens for -- `
        + `the reader who has not chosen anyone yet (${narrower.map(([id]) => id).join(' / ')}) -- `
        + `and leave \`${defaultRole}\` as a role somebody has to *choose* at the door. Privilege `
        + 'then comes from picking an identity, which is what the sign-in page is for. Keep it '
        + 'as it is only when every reader of this product is genuinely an administrator, and '
        + 'say so when handing the build over.',
    });
  }

  // The other half of that exemption. Staying silent for a single-role product is right --
  // there is no narrower identity to fall back to, and demanding one would be inventing a
  // role the request never described. But the exemption cannot tell two payloads apart: one
  // that *declared* a single `admin`, and one that declared no roles at all, for which
  // `normalizeRoles` writes `{ admin: { access: '*' } }` and makes it the default. By the
  // time `roles` reaches here the two are identical, so the second went unnamed too.
  //
  // And the second is the P0 itself: `router.ts` answers a request carrying no identity with
  // `defaultRole`, so an anonymous visitor holds create, update and delete on every entity.
  // It is not unrecorded today -- `report.defaults.roles` says `no roles given; a single
  // admin with full access was written` -- but it sits in `defaults`, at the volume of "a
  // title was filled in for you", saying what was supplied rather than what is now open.
  //
  // This invents no role. It reports that nothing was declared and what follows from that,
  // and leaves the answer with the author. Read off `payload.roles` rather than the
  // normalized map, because only the original can answer whether anything was ever said --
  // all three spellings `normalizeRoles` accepts count as saying something. Measured over
  // the 417 shipped packs: every one declares roles, and every one declares more than one,
  // so this never fires on the corpus.
  const authoredRoles = payload.roles;
  const authoredRoleCount = !authoredRoles
    ? 0
    : Array.isArray(authoredRoles)
      ? authoredRoles.length
      : Array.isArray(authoredRoles.roles)
        ? authoredRoles.roles.length
        : Object.keys(authoredRoles.roles ?? authoredRoles)
          .filter(key => key !== 'defaultRole').length;
  if (authoredRoleCount === 0 && entities.length > 0) {
    blocks.push({
      rule: 'roles-not-declared',
      role: defaultRole,
      note: `The payload declares no roles, so a single \`${defaultRole}\` holding every verb `
        + 'was written for it and made the default. `router.ts` answers a request carrying no '
        + 'identity with `defaultRole`, so on the preview, on `npm run dev` and on any '
        + 'deployment without OAuth, an anonymous visitor holds create, update and delete on '
        + `all ${entities.length} entit${entities.length === 1 ? 'y' : 'ies'}. Unlike a product `
        + 'that states one administrator audience, nothing here was stated -- every role '
        + 'boundary this product might have is unfalsifiable from outside.',
      decide: 'Declare the roles this product actually opens for in `roles`, and set '
        + '`defaultRole` to the one a reader who has chosen no identity is -- the narrowest, '
        + 'usually read-only or nothing at all. This rule names no role for you, because the '
        + 'request is the only place they exist. Keep a single unrestricted role only when '
        + 'every reader of this product is genuinely an administrator, declare it, and say so '
        + 'when handing the build over.',
    });
  }

  if (roleEntries.length > 0) {
    const stateful = entities
      .filter(entity => (entity.fields ?? []).some(field => (field.transitions ?? []).length > 0))
      .map(entity => entity.name);
    const commanded = [...new Set((payload.actions ?? []).map(action => action?.entity).filter(Boolean))];

    for (const [authority, named, verb] of [
      ['transitions', stateful, 'state transition'],
      ['actions', commanded, 'custom action'],
    ]) {
      const orphaned = named.filter(entityName => !roleEntries.some(
        ([, role]) => Boolean(grantsOf(role, entityName)[authority]),
      ));
      if (orphaned.length === 0) continue;
      degrades.push({
        rule: `${authority}-granted-to-nobody`,
        entities: orphaned,
        note: `${orphaned.join(', ')} declare${orphaned.length === 1 ? 's a' : ''} `
          + `${verb}${orphaned.length === 1 ? '' : 's'} and no role holds \`${authority}\` on `
          + `${orphaned.length === 1 ? 'it' : 'them'}. \`${authority}\` is a separate authority `
          + 'from the four CRUD verbs and is implied by none of them, so the server answers '
          + '403 and the renderer draws the control disabled. Every static gate still passes: '
          + 'the contract declares the machine, the page draws it, and only a click says '
          + 'otherwise.',
        decide: `Add \`"${authority}": true\` to the grant each role that drives `
          + `${orphaned.length === 1 ? 'this one' : 'these'} holds -- inside the entity's own `
          + 'grant object, beside `read`/`update`, not at the role\'s top level, where it is '
          + 'silently dropped. An array names which ones (`["active", "completed"]`). Withhold '
          + 'it deliberately and the lifecycle is a display-only taxonomy, which is a real '
          + 'shape -- then drop the transitions from the field so nothing draws a control for '
          + 'them.'
          // `actions` alone is not the whole grant for a command that moves state, and this
          // line used to read as though it were. Measured against the adapter's own
          // `recordActionAllowed`, on a `run_workflow` command whose single step is a
          // `set_state`: `{read, update, actions: ["leave-submit"]}` answers **false**, and
          // `{read, update, actions: ["leave-submit"], transitions: true}` answers true --
          // the grant admits the command, then `actionStateMovesAllowed` asks separately
          // whether this role may drive each edge the command would apply, exactly as it
          // does for the transition button beside it. So a reader who followed this
          // sentence literally on the `actions` half fixed nothing and got the same 403.
          + (authority === 'actions'
            ? ' And `actions` on its own only opens the command; every state move the '
              + 'command performs is still checked against `transitions`, so a command whose '
              + 'step is a `set_state` needs both grants on the entity. One without the '
              + 'other is the same 403 from a different door.'
            : ''),
      });
    }
  }

  // `verify` 的 contract-defects 门已经会判这件事，但那是在 scaffold 和播种之后：一次
  // redomain 加一轮重新播种。而它只读 payload 就能判 —— 这正是本函数的定义。
  //
  // 导入那道门自己的函数，不重写：`suppliedWithoutAsking` 那半判据有四条豁免
  // （autonumber、声明了 default、目标实体上 `record_created` 之后 stamp 的列、assignment
  // 规则填的列），第二份抄本漏掉任何一条，都会把一个跑得通的工作流报成坏的。
  for (const problem of unwritableWorkflowRecords({ app: payload })) {
    blocks.push({
      rule: 'workflow-creates-unwritable-record',
      note: problem,
      decide:
        'Give the step every required field of its target — `$now` for a timestamp, '
        + '`$user.id` for an actor, `$record.<field>` to carry one over from the record the '
        + 'command runs on. If the column is not something a command can know, it is not '
        + 'required: drop `required` on the entity instead. Leaving it is the one option '
        + 'that does not work, because the command can then only ever fail.',
    });
  }

  // Same door, one defect over: a `create_record` step whose `recipients` name a role with
  // no `subject`, or a field that is not a relation into that subject entity. The server
  // resolves that on every press, *inside* the transaction of the move that fired the
  // workflow — so the whole transition is refused, not just the notification. A delivered
  // laboratory console lost its golden path (deliver a result) to exactly this, with the
  // refusal quoted as the blocker's evidence. Read straight off the payload, so it is said
  // here rather than by the first operator to press the button.
  for (const problem of malformedWorkflowRecipients({ app: payload })) {
    blocks.push({
      rule: 'workflow-recipients-unresolvable',
      note: problem,
      decide:
        'Point `recipients.role` at a role that declares `subject: { entity, roleField }` '
        + 'and `recipients.field` at a `relation` column on the created entity whose target is '
        + 'that subject entity. A role with no subject has no holders to address — give it one, '
        + 'or drop `recipients` and write the addressee into `values` from `$record.<relation>`.',
    });
  }

  // A `derived` field nothing in this payload can write.
  //
  // `derived: true` is documented as "a field the product computes rather than collects",
  // and *collects* is the half that is implemented: `form-sections.ts` drops the column
  // from the create form, from the update form, and from inline editing. Nothing computes
  // it. There is no field-level formula anywhere in the stack — `derivedFrom` on the server
  // types belongs to `policies`, not to fields — so the value has to arrive from somewhere
  // else, and when it does not, the column is empty on every record and there is no control
  // in the product that could ever fill it. A column an operator cannot type into and
  // nothing writes reads as broken, not as computed.
  //
  // Three things really do write one, which is why this is a degrade and not a block:
  // `nocode data`'s mapping (a ledger's own 合计 column, imported), a workflow step whose
  // `values` name the field, and `business-rules.ts`. The first is invisible here — the
  // attachment is mapped after `scaffold` — so the check asks only what the payload itself
  // settles, and names the import as the answer that does not appear in it.
  //
  // Measured against a delivered 行政运营 console from the other direction: its 预算总额,
  // 余额, 差异 and 使用率 were declared as plain editable `currency`, and the acceptance
  // review scored 「预算计算没有自动化 ... 全都可以人工填写」. `derived` is the key that
  // answers that review, and an author who reaches for it on the strength of the help text
  // gets four permanently empty columns instead. Both readings of the same four fields are
  // wrong, and only this one is silent.
  const writtenByWorkflow = new Set();
  for (const workflow of payload.workflows ?? []) {
    const entity = workflow?.trigger?.entity;
    for (const step of workflow?.steps ?? []) {
      if (step?.field) writtenByWorkflow.add(`${step.entity ?? entity}\u0000${step.field}`);
      for (const name of Object.keys(step?.values ?? {})) {
        writtenByWorkflow.add(`${step.entity ?? entity}\u0000${name}`);
      }
    }
  }
  // 一条按分支/门店/租户切的数据,谁都读得到。
  //
  // 「Personel 可以读写不相关分支的销售,并读到六个不相关分支的活动」—— 一份土耳其经销商销售
  // 交付的 blocker,复现是「用开发回退登录 → /sales → 看到 13 条来自多个分支的记录和编辑按钮」。
  // 产品照契约执行得完全正确;错的是契约:那条读授权写成了 `true`,而这个实体是按分支切的。
  //
  // 报告而不是拒绝,而这个尺度是量出来的。语料 417 个包里只有 12 个声明了范围实体
  // (branch/store/tenant/department/…),那 12 个**全部**存在某个角色无限定读它们 —— 因为
  // 那通常是对的:经理本来就该跨分支看。收紧到**默认角色**之后落到 3 个(1%)。一条 1% 的
  // 信号值得看一眼;一条 100% 的信号是噪音,而那正是上一版差点写成的东西。
  const SCOPE_ENTITY = /^(branch|store|shop|outlet|tenant|org|organization|company|department|dept|site|campus|region|clinic|warehouse|location)$/iu;
  const scopeEntities = new Set(entities.filter(entity => SCOPE_ENTITY.test(entity.name ?? '')).map(entity => entity.name));
  if (scopeEntities.size > 0) {
    // `roles` 和 `defaultRole` 是这个函数的参数,不是 payload 上的键 —— 调用方已经把两种
    // 角色写法归一过了,再从 payload 上读一遍等于把那次归一化又猜一遍。
    const grants = roles?.[defaultRole];
    const perEntity = grants && grants.access !== '*' ? (grants.entities ?? grants) : null;
    for (const entity of entities) {
      if (!perEntity) break;
      const scoped = (entity.fields ?? []).filter(field => String(field?.type ?? '').toLowerCase() === 'relation'
        && scopeEntities.has(field?.relationEntity));
      if (scoped.length === 0) continue;
      const grant = perEntity[entity.name];
      if (!grant || typeof grant !== 'object' || grant.read !== true) continue;
      degrades.push({
        rule: 'scope-bound-entity-read-unscoped',
        entity: entity.name,
        fields: scoped.map(field => field.name),
        note: `\`${entity.name}\` carries \`${scoped.map(field => field.name).join('`, `')}\` — a `
          + `relation into \`${[...scopeEntities].join('`/`')}\`, which is how this product cuts its `
          + `data — and the default role \`${defaultRole}\` reads it with \`read: true\`. Every `
          + 'record of every branch is on that page, and the server will serve them by id as well: '
          + 'the product is doing exactly what this payload says.',
        decide: 'If a holder of that role should only see their own, write the read as a row rule '
          + `instead of \`true\` — \`{ "read": "record.${scoped[0].name} == user.tenantId" }\` is the `
          + 'shape the corpus uses, and `update`/`delete` take the same string. If the whole '
          + 'organisation genuinely shares one pool — a shared catalogue, a public notice board — '
          + 'leave it: this is reported, not refused, because both answers are real businesses.',
      });
    }
  }

  for (const entity of entities) {
    const orphaned = (entity.fields ?? []).filter(field => field?.derived === true
      && field?.sourceType !== 'autonumber'
      && field?.default === undefined
      // The fourth writer, and the one that made this warning wrong more often than right:
      // a `rollup` is computed by the server on every read, so the column is never empty.
      && !field?.rollup
      // 第五个,和第四个同一条理由。这条警告的正文里写着「there is no field-level formula in
      // this stack」—— 那句话在 `formula-fields.ts` 之前是真的,现在不是了,而一条按旧事实
      // 报出来的警告会让作者删掉一句**正确的**声明:它建议的补救是「drop `derived` and let a
      // person type the value」,也就是把一个每次读都算对的数换成一个人手填、下一笔支出之后
      // 就不对的数。
      && !field?.formula
      // 第六个。`lookupField` 出向取一列 —— 本行的引用指向另一张表,把那一行的某列取过来 ——
      // 由 `lookupValuesFor` 在每次读时填,和 rollup / formula 同一条路径、同一个时机。
      //
      // 实测代价:一份会计台账为「只统计已批准分录下的行项」在分录行上声明了
      // `entryApproval`(lookup 到 `JournalEntry.approvalStatus`),而这条警告说「没有任何
      // 东西写它」并建议 drop `derived` —— 照做就是把一个每次读都跟着单据状态走的列,换成
      // 一个人手填、审批之后就不对的列。声明是对的,读它的名单漏了一项。
      && !field?.lookupField
      && !field?.valueTemplate
      && !writtenByWorkflow.has(`${entity.name}\u0000${field.name}`));
    if (orphaned.length === 0) continue;
    degrades.push({
      rule: 'derived-field-nothing-writes',
      entity: entity.name,
      fields: orphaned.map(field => field.name),
      note: `${orphaned.map(field => `\`${field.name}\``).join(', ')} on \`${entity.name}\` is `
        + '`derived`, so this renderer draws no input for it on the create form, the update '
        + 'form or the row. Nothing in this payload writes it either — no workflow step names '
        + 'it, it is not an `autonumber`, and it declares no `rollup`, `formula` or '
        + '`lookupField`. '
        + 'As declared, the column is empty on every record and no control in the product can '
        + 'fill it.',
      decide: 'Four things fill a `derived` column and one of them has to be true. A '
        + '`rollup`, when the value is an aggregate over the rows that point at this record '
        + '— a 合计 over its lines, a 余额 over its ledger — which is what most of these '
        + 'columns are: `{ "rollup": { "entity": "<child>", "via": "<the child\'s relation '
        + 'field>", "aggregate": "sum", "field": "<the child column>" } }`, computed on every '
        + 'read and never stored. A `formula`, when the value is arithmetic over this '
        + 'record\'s **own** columns — 剩余 = 预算 − 已花, 使用率 = 已花 ÷ 预算 — written as '
        + 'one expression over its own field names: `{ "formula": "amount - spent" }`, '
        + 'computed on every read like a rollup and just as impossible to leave stale. The '
        + 'two pair up: a rollup brings the child rows in, a formula relates them to this '
        + 'row\'s own numbers. The other three: the '
        + 'attachment: map the source\'s own computed column onto it in '
        + '`industry/data-mapping.json` — this is the usual case and it is settled after '
        + '`scaffold`, so ignore this row if that is the plan. A workflow: name the field in a '
        + '`set_state` or `update_record` step\'s `values`. The product\'s own code: '
        + '`business-rules.ts`\'s `beforeCreate` / `beforeUpdate` hooks run before the write '
        + 'and are where an arithmetic 合计 belongs. If none of them is going to happen, drop '
        + '`derived` and let a person type the value — an editable column holding a number is '
        + 'worth more than a read-only column holding none.',
    });
  }

  // An audit entity beside the trail the runtime already keeps.
  //
  // Every create, update, delete and state move is written to `manus_audit` with the acting
  // identity and a timestamp, unconditionally, by the repository itself; `RecordDetailDialog`
  // reads that record's own history back through the `history` procedure and draws it. So a
  // payload declaring its own 操作审计 entity is not adding the trail — it is adding a second,
  // hand-maintained one beside a real one nobody has been told about.
  //
  // Measured on a delivered 行政运营 console whose payload declared `AuditLog` with eight
  // fields: the acceptance review recorded 「操作审计页面为空」 and 「audit.enabled 为关闭
  // 状态」 against a product that was auditing every write and showing it on every record's
  // detail dialog. The page really was empty — that run had set the entity `empty-state` on
  // purpose, answering a request that said to show nothing where there is no real data — so
  // the emptiness was correct and the conclusion drawn from it was not. What was missing both
  // times is the sentence naming the trail that does exist.
  //
  // Which is why this says nothing about seeding: the default is worse than the empty page,
  // not better. A non-lifecycle entity seeds three generated records, and three generated
  // records on an audit surface are a fabricated chain of custody — invented actors against
  // invented edits, on the one page whose entire value is that it was not invented.
  //
  // Calibrated over the 416 shipped packs: 81 entities match on the word `audit` alone and
  // 78 of them are the same `AuditLog | 审计日志`. The three that are not include
  // `MiniBarAudit | 迷你吧稽核` — a hotel's physical minibar stocktake, a business record with
  // nothing to do with operation logging — so the test is the log/event/record shape rather
  // than the word, which drops that one and keeps `AuditLog`, `AuditEvent` and
  // `ClaimAuditLog`. Word-keyed matching is the mistake this repository has already paid for
  // once.
  const AUDIT_ENTITY = /(audit|操作)\s*_?-?\s*(log|event|trail|record|日志|审计|记录)|operation\s*_?-?\s*log/iu;
  for (const entity of entities) {
    if (!AUDIT_ENTITY.test(`${entity.name} ${entity.label ?? ''}`)) continue;
    degrades.push({
      rule: 'audit-entity-duplicates-the-runtime',
      entity: entity.name,
      note: `\`${entity.name}\` models an operation trail the runtime already keeps. Every `
        + 'write goes to `manus_audit` with the actor and the time, without being asked, and '
        + 'the record detail dialog draws that record\'s own history from it. This entity is a '
        + 'second trail beside that one, and nothing writes rows into a plain entity — so it '
        + 'holds whatever the fixture plan puts there and nothing the product does.',
      decide: 'Keep it only if the request wants an audit *page* rather than an audit trail, '
        + 'and then give it something that writes: a workflow step on each audited command, or '
        + '`business-rules.ts`. Either way it must not seed generated records — invented actors '
        + 'against invented edits are a fabricated chain of custody, and an empty audit page is '
        + 'the honest version of that. And say the real trail out loud in the handover: a '
        + 'review that opens this page and finds it empty concludes the product does not audit, '
        + 'which is the opposite of true.',
    });
  }

  // The half that does run, echoed back. An author who declared `effect.refuse` and cannot
  // find the rule in this list is looking at a rule that did not compile.
  const enforcedValidations = enforced.map(([id, rule]) => ({
    id,
    entity: rule.entity,
    effect: executableEffectKeys(rule),
  }));

  return { blocks, degrades, enforcedValidations };
}

function signatureCollisions(views) {
  const bySignature = new Map();
  for (const view of views) {
    const signature = [
      view.entity ?? '',
      view.query ?? view.queryId ?? '',
      view.type ?? '',
      ...(Array.isArray(view.columns) ? view.columns : []),
      ...(Array.isArray(view.cardFields) ? view.cardFields : []),
      view.stateField ?? '',
      ...(Array.isArray(view.actions) ? view.actions : [])
        .map(action => (typeof action === 'string' ? action : action?.type ?? action?.id ?? '')),
    ].join('|');
    bySignature.set(signature, [...(bySignature.get(signature) ?? []), view.id]);
  }
  return [...bySignature.values()].filter(ids => ids.length > 1);
}

// A document somebody uploads, typed as the address of one.
//
// `url` is the reflex for anything holding a locator, and it is the wrong type for the
// half of them a person *attaches*: only `file` and `image` render a picker, so a field
// typed `url` is a text box you paste a link into however clearly the request said
// 上传. A delivered product was evaluated on exactly that —
// `模板字段是 Template file URL 输入框 (type=url)，不是上传文件控件`, and separately
// `未实现"上传模板文件"而是仅支持 URL 填写` — over a PRD whose own words were 上传/删除.
//
// Two conditions, because either one alone is wrong. The field has to name a document
// (`合同文件`, `附件`, `模板文件`) rather than a site (`官网`, `website`), and the request
// has to have asked for uploading at all — a product whose PRD never says 上传 and
// declares `说明书链接` means a link, and this must not turn it into a picker. An absent
// prompt (`derive` run before `brief` wrote one) is no evidence either way, so the field
// words decide alone there.
//
// Deliberately only from `url`. A `text` field labelled 文件 is as likely to be the file's
// *name* — `fileName` beside `filePath` is the corpus's own shape — and retyping that one
// would put a picker where a string belongs.
// The Latin alternatives are word-bounded and the CJK ones are not, because only one of
// the two scripts writes word boundaries. Unbounded, `file` matches the `file` inside
// **`profile`**: a derived personal-brand site declared `PlatformLink.profileUrl`
// (「个人资料页」, the Audiomack/Spotify link an acceptance criterion says a visitor
// clicks) and shipped it as a file picker. `filed`, `filename` and `profileImage` are the
// same shape. Calibrated over the 417 shipped packs' 67 `url` fields: bounding changes the
// verdict on **none** of them — `fileUrl`「文件地址」, `documentUrl`「文档链接」 and
// `templateFileUrl`「模板文件」 all still retype — so this buys the false positives back
// at no cost to the true ones. `_` is a boundary too: `\b` does not treat it as one and
// `profile_url` would otherwise slip through the fix.
const UPLOADED_DOCUMENT = /(?:\b|_)(?:file|files|attachment|attachments|upload|uploads|uploaded|document|documents)(?:\b|_)|附件|上传|文件|扫描件|影像件/iu;
const UPLOADED_IMAGE = /(?:\b|_)(?:image|images|photo|photos|picture|pictures|avatar|cover|thumbnail)(?:\b|_)|图片|照片|头像|封面|预览图/iu;
// A link somebody *visits*. `profile` earns its place beside 官网/主页: a profile page on
// somebody else's platform is the most common outbound link a consumer product holds, and
// it is never a file this product stores. Tested after `UPLOADED_IMAGE`, not before, so a
// `profileImage`/「主页封面图」 stays the picture it is rather than being exempted into a
// bare text box by the word next to it.
const A_SITE_NOT_A_FILE = /官网|主页|website|homepage|home.?page|站点|个人资料|资料页|(?:\b|_)(?:profile|profiles)(?:\b|_)/iu;
const REQUEST_WANTS_UPLOAD = /上传|附件|attach|upload/iu;

function retypeMediaFields(payload, prompt) {
  const notes = [];
  const asked = String(prompt ?? '').trim() === '' || REQUEST_WANTS_UPLOAD.test(String(prompt));
  if (!asked) return { entities: payload.entities, notes };
  const entities = (payload.entities ?? []).map(entity => ({
    ...entity,
    fields: (entity.fields ?? []).map(field => {
      if (String(field?.type ?? '').toLowerCase() !== 'url') return field;
      // Camel case is split so the word boundaries above can see the words: `profileUrl`
      // is two words to a reader and one run of letters to a regex, and every field name
      // in a payload is written this way.
      const words = `${field.label ?? ''} ${String(field.name ?? '').replace(/([a-z0-9])([A-Z])/gu, '$1 $2')}`;
      // Image first: 预览图 matches both lists, and a picture wants the thumbnail, the
      // photograph fixtures seed and the image picker, not a download link. It is also
      // ahead of the site exemption, so 「主页封面图」 is a cover rather than a homepage.
      const retyped = UPLOADED_IMAGE.test(words) ? 'image'
        : A_SITE_NOT_A_FILE.test(words) ? null
          : UPLOADED_DOCUMENT.test(words) ? 'file'
            : null;
      if (!retyped) return field;
      notes.push(`${entity.name}.${field.name}=url→${retyped}`);
      return { ...field, type: retyped };
    }),
  }));
  return { entities, notes };
}

// Does the domain being authored belong to the request it is authored from?
//
// `brief` measures the *pack* against the prompt and `forge scaffold` refuses on
// `REQUIREMENT_DOMAIN_GAP` when the pack has no surface for what the request names.
// `derive` is the door that gets past that check — by design, since it exists precisely
// for the domain a pack cannot express — and nothing on the other side of it asked the
// same question again. Reproduced end to end: a medical-laboratory PRD (patients, test
// catalogue, doctor approval, USD→IQD settlement) plus a hotel-banquet payload derived
// `ok` with no warning, scaffolded `ok`, and produced 44 entities named 酒店门店 / 餐段 /
// 桌台与区域 / 菜品 and a product titled 宴策通酒店餐饮与宴会一体化运营系统. Every gate
// downstream passed, because every one of them measures the product against the payload
// and the payload was internally consistent. It was simply not the product asked for.
//
// Measured the other way round from `brief`'s: the payload's own entity labels against
// the prompt, not the prompt's terms against the payload. Two earlier attempts failed and
// the reason is worth keeping — `requestCoverage`'s ratio scored the wrong-domain pairing
// 0.61 against the right one's 0.73 (its 2–3 character sub-runs match almost anything),
// and weighting request terms by frequency scored the *correct* pairing worse, because a
// 785KB specification's commonest words are 字段 / 租户 / 权限 / 验收 — prose, not domain.
// An entity label is a precise domain noun, and it is the thing under judgment here.
//
// Threshold from the corpus rather than from taste. Over the 78 precomputed packs that
// carry enough prose to test, a pack's labels against its own prose scored a *minimum* of
// 89% and a median of 100%; against an unrelated pack's prose the median was 11% and the
// 95th percentile 20%. The two real pairings measured 73% (correct) and 2% (wrong). At
// 25% no correct pairing in the corpus is refused and two of 78 wrong ones get through —
// this is deliberately a floor for "a different product", not a vocabulary check.
const DOMAIN_ECHO_FLOOR = 0.25;
// Below this many entities a percentage says nothing: three labels and one miss is 33%.
const DOMAIN_ECHO_MIN_ENTITIES = 6;
// A one-line request has no room to name a domain, and `brief` has already judged it.
const DOMAIN_ECHO_MIN_PROMPT = 400;

// How many entity labels an attachment accounts for, which the prose was never going to.
//
// The floor above judges a payload's labels against the request's *prose*, and that is the
// right evidence for a product described in prose. It is not the only kind of product this
// flow builds: an archive handed over as a zip states its domain in its own table list, and
// a payload authored from it carries labels — 饮料采购明细, 员工设备台账, 办公资产 — that no
// sentence of the request contains, because the request's sentence is 「原始数据在
// 档案-原始备份.zip」.
//
// Measured on that run. 30 entities, 24 of them one per CSV, 3 labels echoing: **10%**,
// refused. What it did about the refusal is the reason this exists — it pasted all 24 labels
// into the request text and re-ran `brief`, which bought the echo and cost a round trip,
// a distorted `REQUEST_GAP`, and a `user-prompt.md` that is no longer what anybody asked
// for. That is the same move as 「为过门而改标签」, made on the other side of the gate.
//
// So the *attachment* is admitted as evidence, and only for as much as it can carry: N files
// with rows license at most N labels the prose never names — one per table — and never the
// N+1th. A run with no attachment has N = 0 and is judged exactly as before, which is every
// run the corpus calibration was taken over.
//
// The guard survives it. Replaying the pairing this gate was built for — a hotel-banquet
// payload against a medical-laboratory PRD, 44 labels with 1 echoing — an attachment of 24
// files leaves 20 labels judged and 1 present: 5%, still refused. What the exemption cannot
// do is let a *different product* through, because a different product misses by far more
// than an archive has tables.
async function attachmentTableCount(root) {
  try {
    const { readFile } = await import('node:fs/promises');
    const profile = JSON.parse(await readFile(path.join(root, 'forge/data-profile.json'), 'utf8'));
    // `rowCount` is the key `tabular-data-pipeline.mjs` writes; `rows` is what the compacted
    // profile carries. Both, because this reads whichever of the two is on disk — and asking
    // for only one of them is the mistake `zipUncoveredEntities` made silently for months.
    return (profile?.files ?? [])
      .filter(file => Number(file?.rowCount ?? file?.rows) > 0).length;
  } catch {
    return 0;
  }
}


// The prose a derived pack has, and the reason it is authored rather than borrowed.
//
// A shipped pack carries 40 industry facts on average; a derived one carried zero by
// construction, so every product for a domain the catalogue does not cover shipped with
// no process, no acceptance flow and no privacy boundary stated anywhere. The obvious
// repair -- copy the facts from whichever pack `brief` resolved to -- is the one that
// cannot be made safe: measured over the corpus, 78% of a pack's non-boilerplate prose
// names its own entities, so a banquet system would be told about cold-chain handoffs.
// `entityPresentation` reached the same conclusion for the same reason: what cannot be
// derived is authored or absent, never borrowed from a neighbour.
//
// So the payload may declare it, and two things are checked. A fact naming an entity
// this contract does not declare is a fact about someone else's domain -- the exact
// failure borrowing would have caused, arriving by a different route. And a fact
// restating a rule `renderInvariant` already gives every run is the duplication the
// hoist just removed from 381 packs; it is refused here rather than re-created.
const KNOWLEDGE_GROUPS = Object.freeze({
  industryKnowledge: ['entities', 'relationships', 'processes', 'roles', 'permissions', 'privacy', 'businessRisks'],
  designGuidance: ['pageResponsibilities', 'informationHierarchy', 'visualDirection', 'responsivePrinciples', 'industryAntiPatterns'],
  acceptanceCriteria: ['criticalFlows', 'authorityChecks', 'applicationStates', 'desktop', 'mobile'],
});

export function normalizeAuthoredKnowledge(knowledge, entityNames, slug) {
  if (knowledge === undefined || knowledge === null) return null;
  if (typeof knowledge !== 'object' || Array.isArray(knowledge)) {
    throw new Error('DERIVE_INVALID: `knowledge` is an object of section groups, not '
      + `${Array.isArray(knowledge) ? 'a list' : typeof knowledge}. See \`forge payload derive\`.`);
  }
  const declared = new Set(entityNames);
  // 未知的**组名**要和未知的节名一样大声。
  //
  // 下面那个循环遍历的是 `KNOWLEDGE_GROUPS` 的键、再去 `knowledge[group]` 取值,于是一个
  // 拼错的组名(`designGuidelines` 而不是 `designGuidance`、`acceptance` 而不是
  // `acceptanceCriteria`)从头到尾没被访问过 —— 它写的每一句话都消失,而 `derive` 一个字
  // 都不说。节名写错会 `DERIVE_INVALID` 报出来,组名写错不会,这一对本该对称。
  //
  // 这个键有 3 个组、共 17 个节名要记对,而它承载的是这份派生包**唯一**的行业散文:
  // 丢掉它不改变任何一道门的颜色,只是产品少了作者写下的那些话。与「derive 静默吞未知顶层键」
  // 是同一族 —— 那次修在顶层,没修到这里面。
  const groups = Object.keys(KNOWLEDGE_GROUPS);
  const strayGroups = Object.keys(knowledge).filter(key => !groups.includes(key));
  if (strayGroups.length > 0) {
    throw new Error(`DERIVE_INVALID: \`knowledge\` has no section group `
      + `${strayGroups.map(key => JSON.stringify(key)).join(', ')}. `
      + `It takes ${groups.join(', ')}. See \`forge payload derive\`.`);
  }
  const out = {};
  let count = 0;
  for (const [group, sections] of Object.entries(KNOWLEDGE_GROUPS)) {
    const source = knowledge[group];
    if (source === undefined) continue;
    if (typeof source !== 'object' || Array.isArray(source)) {
      throw new Error(`DERIVE_INVALID: \`knowledge.${group}\` is an object of sections, not a list.`);
    }
    for (const [section, entries] of Object.entries(source)) {
      if (!sections.includes(section)) {
        throw new Error(`DERIVE_INVALID: \`knowledge.${group}.${section}\` is not a section. `
          + `${group} takes ${sections.join(', ')}.`);
      }
      if (!Array.isArray(entries)) {
        throw new Error(`DERIVE_INVALID: \`knowledge.${group}.${section}\` is a list of sentences.`);
      }
      const kept = [];
      for (const [index, entry] of entries.entries()) {
        const text = typeof entry === 'string' ? entry : entry?.text;
        if (typeof text !== 'string' || text.trim().length === 0) {
          throw new Error(`DERIVE_INVALID: \`knowledge.${group}.${section}[${index}]\` has no text.`);
        }
        // A CamelCase token is how this codebase spells an entity everywhere else, so a
        // fact carrying one is naming a business object and can be checked against the
        // contract it is supposed to describe.
        for (const token of text.match(/\b[A-Z][a-z]+(?:[A-Z][a-z]+)+\b/gu) ?? []) {
          if (!declared.has(token)) {
            throw new Error(`DERIVE_INVALID: \`knowledge.${group}.${section}[${index}]\` names `
              + `\`${token}\`, which this contract does not declare. A fact about an entity the `
              + 'product does not hold is a fact about a different product — state it about one '
              + `of ${[...declared].join(', ') || 'the declared entities'}, or drop it.`);
          }
        }
        if (isUniversalKnowledge(`${group}.${section}`, text.trim())) {
          throw new Error(`DERIVE_INVALID: \`knowledge.${group}.${section}[${index}]\` restates a rule `
            + 'every brief already carries (see `renderInvariant`). Industry knowledge is what is '
            + `true of ${slug} and not of every other product.`);
        }
        kept.push({ id: `${slug}-${section}-${kept.length + 1}`, text: text.trim() });
        count += 1;
      }
      if (kept.length > 0) (out[group] ??= {})[section] = kept;
    }
  }
  return count > 0 ? { knowledge: out, count } : null;
}

// An entity answers to two names, and the request may use either one.
//
// This read `label` alone, and a label is the half most likely to be translated: a
// product written for a Portuguese-speaking barbershop from an English-language PRD
// declares `Appointment` / `Agendamento`, `Service` / `Serviço`, `Notification` /
// `Notificação` -- every `name` in the request verbatim, and not one `label` anywhere in
// it. That payload is *about* this request, and it was refused at 0% echo.
//
// What the refusal then bought is the thing worth stopping. A measured run met it three
// times and answered by rewriting the labels: first bilingual (`Barber / Barbeiro`, which
// scores *worse*, because the match is a whole-label substring and an enriched label is
// no longer a substring of anything), then bare English fragments -- `service`,
// `schedule`, `notifications`, `Users`. It derived, it scaffolded, every gate passed, and
// the delivered Portuguese console prints `service` and `notifications` as the names of
// its own tables. The check was satisfied by making the product worse, which is the one
// outcome a check must not be able to buy.
//
// So both names count. A payload authored for a *different* product still fails: its
// names are that product's too -- `Entity0`, `酒店门店` -- and neither half appears here.
// The separators a label uses to carry a second name: a slash, a pipe, a middle dot, a
// bracket — half-width and full-width. Deliberately not whitespace or a hyphen, either of
// which splits ordinary single names (`Purchase Order`, `e-commerce`) into fragments that
// match anything.
const LABEL_SEPARATOR = /[/|·、／｜（）()【】\[\]]+/u;

export const segmentsOf = label => String(label ?? '')
  .split(LABEL_SEPARATOR)
  .map(part => part.trim())
  .filter(part => part.length >= 2);

// 请求自己的词,写在一个不会被画出来的键上。
//
// 这道门此前给出的出路只有一条:「把请求自己的词声明成实体 `name`」。同一份 PRD 连着两次没
// 走这条路,两次都改了标签,原因不是没读到那句话 —— 而是两条路的代价差着一个数量级。改 14 个
// 实体的 `name`,要同步改掉每一处引用:`relationEntity`、`views`、`roles`、`actions`、
// `workflows`、`queries`、`navigation`、`rules`、`entityPresentation`,一份四百行的 payload
// 基本要重写;把请求里的中文前置到标签上,是一行 `perl -0pi -e`。一道门只要「做坏产品」比
// 「做对」便宜,它买到的就一定是做坏产品的那一版,警告写得多严厉都一样。
//
// 而且对一份跨语言的产品来说,`name` 这条路本身也不干净:实体 `name` 是数据库和 API 的标识符,
// 也是 `${slugify(entity.name)}-list` 合成视图 id 的输入 —— 两个中文 `name` 的实体如果没有
// 显式声明 view,会双双落到同一个 ascii 兜底 id 上。
//
// 所以给出第三个答案,而且是最便宜的那个:`requestTerm`,一个实体一行,值是**请求自己**用的
// 那个词。这道门认它,别的什么都不读它 —— `deriveDomain` 在判完之后就把它从 payload 上摘掉,
// 它进不了 pack、进不了契约、也不会出现在任何一页上。它比标签子串是**更强**的证据:标签匹配
// 是碰巧撞上,这个键是作者指着请求里的词说「这个实体就是它」。
//
// 代价是这道门变得可以零成本地糊弄:编 14 个 `requestTerm` 是能过的。这是有意换的 ——
// 已经量到两次的失败是「对的领域被拒、产品被改坏」,不是「错的领域混过去」;而糊弄的那一版
// 现在至少不再往产品上留伤。为了让它留下痕迹,只靠这个键过关的实体会在 `derive` 的结果里
// 单列出来(`byDeclaration`),读得到。
export function requestTermsOf(entity) {
  const raw = entity?.requestTerm ?? entity?.requestTerms ?? [];
  return (Array.isArray(raw) ? raw : [raw])
    .map(term => String(term ?? '').trim())
    // 和 `segmentsOf` 同一个下限:一个字符在任何够长的请求里都能撞上。
    .filter(term => term.length >= 2);
}

export function domainEcho(payload, prompt) {
  const entities = (payload.entities ?? [])
    .map(entity => ({
      label: String(entity.label ?? entity.name ?? '').trim(),
      name: String(entity.name ?? '').trim(),
      terms: requestTermsOf(entity),
    }))
    .filter(entity => entity.label);
  const labels = [...new Set(entities.map(entity => entity.label))];
  const text = String(prompt ?? '');
  if (labels.length < DOMAIN_ECHO_MIN_ENTITIES || text.length < DOMAIN_ECHO_MIN_PROMPT) return null;
  // NFC 两边都过一遍,再比。
  //
  // 这是一个纯子串比较,所以它对 Unicode 的**形式**敏感,而不只对文字敏感。带 hamza 的
  // 阿拉伯字母(أ إ آ ئ)在 NFD 下会分解成基字母加一个组合符:`أفراد العائلة` NFC 是 13 个
  // 码点、NFD 是 15 个,两串互不包含。请求文本常常是从 PDF 或网页里粘来的,payload 是模型
  // 现写的,两边落在不同形式上完全正常——那时这个门会把一份**完全正确**的 payload 判成
  // 「为另一个产品写的」,而给出的修复建议是去改标签,即为了过门把产品做坏。
  // 同样的道理适用于任何带组合符的文字,不只是阿拉伯语。
  //
  // 规范化不改变语义,所以这一步只会消除假阴性,不会放过一份真的写错了的 payload。
  const fold = value => String(value ?? '').normalize('NFC').toLowerCase();
  const haystack = fold(text);
  const said = word => word.length > 0 && haystack.includes(fold(word));
  // A label that says the same thing twice is matched by either half.
  //
  // The comment above already knew this one and did not close it: a bilingual label
  // `Barber / Barbeiro` "scores *worse*, because the match is a whole-label substring and
  // an enriched label is no longer a substring of anything". It then happened. A measured
  // `ar`/`zh` medical-laboratory run — a PRD whose §8 requires 阿拉伯语和英语双语界面 in
  // so many words — declared 患者 / المريض, 测试目录 / فهرس الفحوصات, 检验结果 / نتيجة الفحص
  // and was refused at **0% echo, 14 of 14 labels**, with 患者 and 检验结果 sitting in the
  // request verbatim. It answered by deleting the Arabic half of every label, which is
  // the outcome the paragraph above says a check must not be able to buy, reached through
  // the door that paragraph left open.
  //
  // So a separator splits. Only the explicit ones a label pairs two names with — no
  // whitespace, no hyphen: 「酒店门店」 has none of them and still fails whole, which is
  // the property this gate is for. A segment under two characters is dropped rather than
  // matched; one character hits somewhere in any prompt long enough to be judged.
  const echoes = word => said(word) || segmentsOf(word).some(said);
  const byLabel = new Map();
  const byDeclaration = new Set();
  for (const entity of entities) {
    const named = echoes(entity.label) || echoes(entity.name);
    // `requestTerm` 同样要真的出现在请求里 —— 这个键给的是一个不伤产品的**说法**,不是豁免。
    const declared = !named && entity.terms.some(echoes);
    if (declared) byDeclaration.add(entity.label);
    byLabel.set(entity.label, (byLabel.get(entity.label) ?? false) || named || declared);
  }
  const absent = labels.filter(label => !byLabel.get(label));
  return {
    labels: labels.length,
    present: labels.length - absent.length,
    absent,
    byDeclaration: labels.filter(label => byDeclaration.has(label) && byLabel.get(label)),
  };
}

// The predictable-refusal warning, said in full once and by reference after that.
//
// Every `derive` over a root re-derives the same refusals from a payload the author is
// editing one line at a time, so the block repeats verbatim across a repair loop -- six
// identical copies in one measured session, ~7KB each. That is not a rendering cost, it
// is a context cost: a tool result stays in the context of every turn after it, so the
// sixth copy is paid again by every remaining turn of the run. The same reasoning, and
// the same shape of answer, as `unchangedSummary` on the verify side.
//
// Deliberately keyed on the refusals themselves rather than on the payload. A payload
// edit that does not move a refusal has not answered it, and printing the list again
// because some unrelated label changed is the repetition this exists to stop; conversely
// the moment one refusal appears or clears, the fingerprint moves and the full list comes
// back unasked, which is the case where it is worth its bytes.
//
// The file is written on every run, not only on a change, so the pointer a summarised
// block hands back is never stale and never missing.
/**
 * 请求把数据按「各自的」划开了,而没有一条授权是有范围的。
 *
 * 这条查的是**请求说了什么**,不是载荷长什么样 —— 因为载荷自己分不清。在 417 个语料包上量过:
 * 带「门店」类列的只有 4 个,而这 4 个全都被某个非全权角色无范围地读着;可其中至少两个命中的是
 * **门店登记表本身**(`bank-branch-operations` 的 `Branch`、`restaurant-management` 的
 * `RestaurantStore`),审计员读门店名录是对的,不是泄露。纯结构判据在这件事上没有信息量。
 *
 * 有信息量的是那句话。一份土耳其经销商产品被判 blocker:「Yönetici 和 Personel 的活动/销售界面
 * 展示其他门店与其他角色记录」—— 运行时一直表达得了(`record.<字段> == user.tenantId`、
 * `scope: "own"`,见 `nocode payload derive` 的 `roles`),是编译出来的契约一条都没写。
 *
 * 词表只收**限定语**,不收名词:出现「门店」不算,「只能看到自己门店」才算。一个 degrade 而不是
 * block:判据是文本,而文本会读错;它要做的是在 `derive` 这一刻——授权还改得动的时候——把这句话
 * 摆到作者面前。
 */
const SCOPE_STATED = new RegExp([
  '只能(?:看到|查看|访问|管理|编辑|操作)(?:自己|本人|本)',
  '仅(?:能|可以|限)(?:看到|查看|访问|管理)(?:自己|本人|本)',
  '(?:各自|自己|本人)(?:的)?(?:门店|分店|网点|店铺|部门|区域|团队|客户|订单|记录|数据)',
  '(?:本|该)(?:门店|分店|网点|店铺|部门|区域)(?:的)?(?:员工|人员|数据|记录|订单|销售)',
  '按(?:门店|分店|部门|区域|角色)(?:隔离|划分|区分|限制)',
  'only\\s+(?:see|view|access|manage)\\s+(?:their|his|her|its)\\s+own',
  'restricted\\s+to\\s+(?:their|his|her|its)\\s+own',
  'scoped\\s+to\\s+(?:their|the)\\s+own',
  'sadece\\s+kendi',
  'kendi\\s+şubesi',
].join('|'), 'iu');

/** 一条授权有没有范围:表达式串、`own`、`tenant` 都算;`true` / `false` 不算。 */
function grantIsScoped(value) {
  if (typeof value === 'string') return value.trim() !== '' && value !== 'true' && value !== 'false';
  return false;
}

export function unscopedGrantDegrade(payload, prompt, roles) {
  if (!SCOPE_STATED.test(String(prompt ?? ''))) return null;
  const entries = Object.entries(roles ?? {}).filter(([id, role]) =>
    id !== 'defaultRole' && role && typeof role === 'object');
  if (entries.length < 2) return null;
  const scoped = [];
  const unscoped = [];
  for (const [id, role] of entries) {
    if (role.access === '*' || role.access === true) continue;
    if (typeof role.scope === 'string' && role.scope) { scoped.push(id); continue; }
    for (const [entity, grant] of Object.entries(role.entities ?? {})) {
      if (!grant || typeof grant !== 'object') continue;
      for (const verb of ['read', 'create', 'update', 'delete']) {
        if (grantIsScoped(grant[verb])) scoped.push(`${id}.${entity}`);
      }
      if (grant.read === true) unscoped.push(`${id}.${entity}`);
    }
  }
  if (scoped.length > 0 || unscoped.length === 0) return null;
  return {
    rule: 'scope-stated-but-not-granted',
    roles: entries.map(([id]) => id),
    unscoped: unscoped.slice(0, 8),
    note: '请求里写了「谁只能看到自己那部分」这类限定,而这份载荷里没有任何一条授权带范围:'
      + `${unscoped.length} 条 read 授权是无条件的 \`true\`,于是每个角色读得到每一行。`
      + '一份交付因此被判 blocker:「Yönetici 和 Personel 的活动/销售界面展示其他门店与其他'
      + '角色记录」。',
    decide: '把该收窄的那几条 read(以及 update/delete)写成范围表达式 —— '
      + '`"record.<字段> == user.tenantId"` 按租户/门店,`"record.ownerId == user.id"` 或 '
      + '`scope: "own"` 按本人(全文见 `nocode payload derive` 的 `roles`)。'
      + '如果这个产品本来就该让每个角色看全部,保持原样,并在交接时说出来。',
  };
}

export async function refusalWarning(root, refusals) {
  const detail = 'decidable from this payload alone, and otherwise first seen one to three '
    + 'stages later -- after a scaffold that costs 18-49s plus a round trip to read '
    + 'the refusal. Fix them here and that trip does not happen.';
  const body = {
    ...(refusals.blocks.length > 0 ? { blocks: refusals.blocks } : {}),
    ...(refusals.degrades.length > 0 ? { degrades: refusals.degrades } : {}),
  };
  const reportPath = path.join(root, 'forge', 'predictable-refusals.json');
  // 没有拒绝项时,把报告删掉而不是留在原地。
  //
  // 这个函数以前只在有拒绝项时才被调用,于是一次「按 decide 修好载荷、重新 derive」之后,
  // 盘上留着的还是上一轮的那份 —— 作者照着它再修一次已经修好的东西。实测代价:一次多余的
  // derive 加约三分钟排查,而且排查的是一个并不存在的缺陷。
  // 「文件不在」现在等于「这一轮没有拒绝项」,这也是读的人本来就会做的那个推断。
  if (Object.keys(body).length === 0) {
    await rm(reportPath, { force: true }).catch(() => { /* 没有就没有 */ });
    return null;
  }
  const fingerprint = createHash('sha256').update(JSON.stringify(body)).digest('hex');
  let previous = null;
  try {
    const { readFile } = await import('node:fs/promises');
    previous = JSON.parse(await readFile(reportPath, 'utf8'))?.fingerprint ?? null;
  } catch { /* first run over this root, or an unreadable file: say it in full */ }
  try {
    await mkdir(path.dirname(reportPath), { recursive: true });
    await writeFile(reportPath, `${JSON.stringify({ schemaVersion: 1, fingerprint, ...body }, null, 2)}\n`);
  } catch {
    // A root that cannot be written to gets the full list every time, which is the old
    // behaviour and is safe -- silence would not be.
    return { detail, ...body };
  }
  if (previous !== fingerprint) return { detail, ...body, reportPath };
  return {
    detail,
    unchangedSinceLastRun: `${refusals.blocks.length} block(s) and ${refusals.degrades.length} `
      + 'degrade(s), identical to the previous `derive` over this root -- nothing in this '
      + 'payload has moved one of them. The full list is unchanged and on disk.',
    reportPath,
    read: `cat ${reportPath}`,
  };
}

/**
 * Relation columns named `tenant` / `tenantId`, as `Entity.field`.
 *
 * The runtime treats those two names as the scope column (`contract-runtime.ts` maps `user.tenant`
 * / `user.tenantId` to the actor's tenant and the row's `_tenantId`), so a *relation* wearing the
 * name is read as a scope stamp and overwritten at create time by a persona's synthetic tenant.
 */
export function tenantNamedRelations(payload) {
  return (payload?.entities ?? []).flatMap(entity => (entity?.fields ?? [])
    .filter(field => field && String(field.type ?? '').toLowerCase() === 'relation' && /^tenant(?:id)?$/iu.test(String(field.name ?? '')))
    .map(field => `${entity.name}.${field.name}`));
}

export async function deriveDomain(root, payload, { prompt = '' } = {}) {
  const briefDomain = await resolvedBrief(root);
  const resolved = briefDomain?.audience ?? null;
  const audience = payload.audience === 'toc' || payload.audience === 'tob'
    ? payload.audience
    : (resolved ?? 'tob');
  // Only a declaration can contradict a declaration.
  //
  // This used to refuse any disagreement with the resolved audience, offering two
  // remedies: take the resolved one, or reword the prompt. Both are wrong when the
  // resolver merely *scored* the prompt — which is the usual case, since
  // `explicitAudienceProfile` fires only on a literal toB/toC/B端/C端. A measured run
  // wrote a customer table-booking domain (顾客订座, 我的订座, 「顾客仅能读取和操作手机号
  // 属于自己的订座」), the cues scored `tob` off 门店 and 审批, and this refused the
  // author's `"audience": "toc"`. Taking `tob` ships the wrong product; rewording the
  // request to satisfy a keyword list is the thing `payload-help` already warns costs a
  // run six rounds and a product nobody asked for.
  //
  // `bootstrap-selection` now lets an authored pack outrank a scored audience, so the
  // pair this used to pre-empt is no longer refused downstream either.
  // Before anything is written. See `domainEcho` above.
  // 请求点名的界面语言,这里和下面的 locale 冲突门读的是同一份 —— 它也是「这个产品说哪些
  // 语言」的一半答案,`alienLabelScript` 要拿它当准绳。
  const interfaceLanguages = await promptInterfaceLanguages(root);
  const echo = domainEcho(payload, prompt);
  // …minus the labels an attachment accounts for. See `attachmentTableCount`.
  const tables = echo ? await attachmentTableCount(root) : 0;
  const exempt = echo ? Math.min(tables, echo.absent.length) : 0;
  const judged = echo ? echo.labels - exempt : 0;
  if (echo && judged > 0 && echo.present / judged < DOMAIN_ECHO_FLOOR) {
    throw new Error(
      `DERIVE_INVALID: ${judged - echo.present} of ${judged} entity labels in this `
      + `payload do not appear anywhere in the request it is being derived from `
      + (exempt > 0
        ? `(${exempt} more are covered by the ${tables} table(s) in the attachment and are not counted) `
        : '')
      + `(${Math.round((echo.present / judged) * 100)}% echo, floor `
      + `${Math.round(DOMAIN_ECHO_FLOOR * 100)}%): ${echo.absent.slice(0, 12).join('、')}`
      + `${echo.absent.length > 12 ? `、+${echo.absent.length - 12}` : ''}. `
      + 'A payload authored for a different product scaffolds and verifies cleanly — every '
      + 'gate downstream measures the product against this payload — and ships the wrong '
      + 'domain. Neither the label nor the entity `name` of these reaches the request, '
      + 'which is what makes it a different product rather than a translated one. '
      + 'Check that this payload was authored from this request. Pairing two names in one '
      + 'label — `患者 / المريض` — used to be the way through this check and is refused now '
      + 'on its own: one product speaks one language, and `requestTerm` below is what lets '
      + 'its labels stay in that language and still answer this.\n'
      + 'When the product is written in a language the request is not — a Chinese PRD for '
      + 'an Arabic/English console — no correct label can echo it, and the answer is '
      + '`"requestTerm"` on the entity: the request\'s own word for it, one line, matched '
      + 'here and read by nothing else. It is stripped from the payload before anything is '
      + 'written, so it never reaches the pack, the contract or a page. Declaring the '
      + 'request\'s word as the entity `name` is matched here too, and costs every '
      + 'reference to that name in the payload.\n'
      + 'Do NOT rewrite a label to satisfy this check — not by renaming it and not by '
      + 'prefixing the request\'s own word to it. The label is what every page, form and '
      + 'column prints: one run answered this by renaming labels to `service` and '
      + '`notifications` in a product that speaks neither, and the next answered it by '
      + 'prefixing 测试订单 to every label of an `en-US` product. The check below refuses '
      + 'the second one by name, and neither is a way through this.',
    );
  }
  // 上一道门的代价,在它被付掉之后。见 `alienLabelScript`。
  const alien = alienLabelScript(payload, interfaceLanguages);
  if (alien) {
    throw new Error(
      `DERIVE_INVALID: ${alien.labels.length} of this payload's labels carry `
      + `${alien.script} script, and none of the language(s) this product declares `
      + `(${alien.spoken.join(', ')}) is written in it — `
      + `${alien.labels.slice(0, 6).map(label => `"${label}"`).join('、')}`
      + `${alien.labels.length > 6 ? `、+${alien.labels.length - 6}` : ''}. `
      + `It is ${Math.round(alien.share * 100)}% of the scripted characters in this `
      + "payload's labels, so this is not a product written in that language with the "
      + 'wrong `locale` on it — it is a minority of one script mixed into labels that are '
      + 'otherwise in the product\'s own. A label is what every page, form, column and '
      + 'dialog prints, and text in a script the reader does not read is text carried over '
      + 'from the request rather than written for them.\n'
      + 'The measured case is the refusal above this one: a run answered the domain-echo '
      + 'check by prefixing the request\'s own Chinese word to all fourteen labels of an '
      + '`en-US` product, every downstream gate stayed green — they measure the product '
      + 'against this payload — and the delivered console printed '
      + '`测试订单 · Ordered tests · الفحوصات المطلوبة`. If that is what this is, take the '
      + 'prefix off and declare `"requestTerm"` on the entity instead: the echo check reads '
      + 'it and nothing else does. If the product really does speak this language, that is '
      + 'a `locale` this payload has not declared and a language the request has not named.',
    );
  }
  // 产品自己的标签,和请求的文字,说的不是同一种语言。见 `localeMismatchRefusal`。
  //
  // 和上面那道门是相反的两半:`alienLabelScript` 管**少数派**——整份标签写在产品自己的语言
  // 里,只掺进了一小撮别处来的文字;这一条管**多数派**——整份标签写在另一种语言里,而 locale
  // 是从请求的文字猜出来的。两条都只在「没人显式声明过 locale」时才开口。
  const mismatch = localeMismatch(
    payload.locale ?? declaredLocale(briefDomain),
    payload.locale ? 'explicit' : declaredLocaleSource(briefDomain),
    payload,
  );
  if (mismatch) throw localeMismatchRefusal(mismatch);

  // 判完就摘掉。`requestTerm` 只对上面那道门说话,而 `entities` 是原样进 pack 的
  // (见下面的 `entities: payload.entities`),留着它就会进契约、进页面。
  payload = {
    ...payload,
    entities: (payload.entities ?? []).map(({ requestTerm, requestTerms, ...entity }) => entity),
  };

  const declaredInPrompt = (await promptAudience(root)) ?? null;
  if (payload.audience && declaredInPrompt && payload.audience !== declaredInPrompt) {
    throw new Error(
      `DERIVE_INVALID: the request says "${declaredInPrompt}" in so many words and the payload `
      + `declares "${payload.audience}". Two declarations in conflict is not something this can `
      + 'settle: change the payload\'s "audience", or drop the toB/toC wording from the request.',
    );
  }
  // The request names the language its product speaks, and the payload declares a
  // different one.
  //
  // `localeMismatch` below cannot see this: it returns on its first line whenever the
  // payload declares a `locale`, because an explicit declaration is the author's own
  // statement and sniffing the label script would only second-guess it. That is right
  // against the two weakest tiers it was written for -- `script` and `default` are a
  // guess about the *writer*. It is wrong against the `named` tier, which is evidence
  // about the *reader* and outranks the script for exactly that reason
  // (`generation-locale.mjs`'s `languageFor` says so in its own comment). So the one
  // signal strong enough to contradict an explicit locale was the one signal nothing
  // compared it against.
  //
  // Shipped: a Chinese-language PRD for an Iraqi medical laboratory, stating
  // `系统需支持阿拉伯语和英语双语界面`. `brief` resolved `ar-SA` and printed it. The payload
  // that followed declared `"locale": "zh-CN"`, `localeMismatch` returned null on its
  // first line, the labels were Chinese so nothing downstream disagreed with them, and a
  // local pack's declared locale outranks a prompt re-derivation -- so every gate passed
  // and the delivered console spoke neither of the two languages its own request had
  // named. The reviewer's first sentence was about the language.
  //
  // A blocker, not a warning, for the same reason the audience conflict above is one:
  // two declarations in conflict is not something this can settle, and the run that
  // shipped had already scrolled past two printed warnings in the same stderr block.
  const declaredLanguage = String(payload.locale ?? '').split('-')[0].toLowerCase();
  if (declaredLanguage && interfaceLanguages.length > 0
    && !interfaceLanguages.some(locale => locale.split('-')[0].toLowerCase() === declaredLanguage)) {
    throw new Error(
      `DERIVE_INVALID: the request names ${interfaceLanguages.join(', ')} as the language(s) its `
      + `interface is written in, and this payload declares "${payload.locale}", which is none of `
      + 'them. `locale` decides what every label, option, date and currency on every page reads '
      + 'as, and a local pack\'s declared locale outranks the request from here on — so this ships '
      + 'a product that speaks a language its own request never asked for, with every downstream '
      + 'gate green, because they all measure the product against this payload. Declare the '
      + 'language the request asked for and author the labels in it. If the request names a '
      + 'language it is *about* rather than *written in* — a language school\'s courses, a '
      + 'restaurant\'s cuisine — that wording is what to change, not this key.',
    );
  }

  // 请求点名的界面语言里有一种是从右往左写的，而这份 payload 声明的不是它。
  //
  // 这里以前只报 `WARNING_INTERFACE_DIRECTION`，理由写着「一份点名 ar + en 的请求交付一台
  // 英文控制台是完全正当的选择；不正当的是没人知道自己选过」。第一句被推翻了：用户点名了
  // 阿拉伯语，产品就得说阿拉伯语。方向、月份名、数字系统和货币格式全跟着 `locale` 走
  // （`main.tsx` 按它设 `dir`），所以这不是一个可以事后补的开关，而英语是这一族请求里的
  // 第二种写法，不是产品自己的语言。
  //
  // 同一份伊拉克实验室 PRD 连跑两次，草稿都给的 `ar-SA`：一次留着，交付出右左结构；一次被授权
  // 那一轮改成 `en-US`，交付出左右结构，两次每一道下游闸门都是绿的。拦得住这件事的只有
  // 这里，因为往后每一步都只拿产品对着这份 payload 量。
  //
  // 拒绝，不是报告，而且没有旁路。曾经有过一个 `--allow-ltr-interface`：它存在的那一天里，
  // 一次运行就用它交付了一台英文控制台，副标题是中文，一个阿拉伯字母都没有 —— 比它上一版
  // 离请求更远。开关本身就是那句「用户要阿拉伯语」的反面，所以它没了。
  const directionLoss = interfaceDirectionLoss(payload.locale ?? null, interfaceLanguages, payload.translations ?? null);
  if (directionLoss) {
    throw new Error(
      `DERIVE_INVALID: the request names ${directionLoss.requested.join('、')} as an interface `
      + `language and that language is written right-to-left; this payload declares `
      + `"${directionLoss.shipping}", so the product ships \`dir="ltr"\` — direction, layout `
      + 'mirroring, month names, numbering system and currency format all follow `locale` and '
      + 'nothing else (`main.tsx` sets `documentElement.dir` from it), and no gate downstream '
      + 'disagrees, because the contract agrees with itself. A delivered console that took this '
      + 'branch was scored 「阿拉伯语缺少 RTL、lang 和真正的语言切换」.\n'
      + `Declare \`"locale": "${directionLoss.requested[0]}"\` and write every label, option and `
      + 'state value in that language — `requestTerm` is how those labels still answer the '
      + 'domain-echo check when the request itself is written in a third one. Putting the '
      + 'second language inside the labels (`Patients · المرضى`) is not the same thing and is '
      + 'the shape that shipped: an English console with Arabic tails, in a left-to-right page.\n'
      + 'There is no flag for the other answer. One existed for a day: a run took it, shipped an '
      + 'English console with a Chinese subtitle and not one Arabic character, and the person who '
      + 'asked for Arabic got a product further from the request than the one before it.',
    );
  }
  // 请求点名了不止一门界面语言 —— 那不是「选一门」，是「两门都要」。
  //
  // 产品仍然只有一个 `locale`（方向、月份名、数字系统跟着它走），第二门语言是第二套标签：
  // `translations` 按语言给实体、字段、View 标题、导航条目和 subtitle 各一份，渲染器据此
  // 画一个语言切换器。缺了它，读者拿到的是一台只说其中一门的产品，而请求点了两门的名。
  //
  // 不翻的两样东西是数据不是文案：状态值（存在每条记录里，也是服务端认的字符串）和记录本身。
  const translations = translationTable(payload, interfaceLanguages);
  if (interfaceLanguages.length > 1) {
    // 产品自己那一门不用翻。payload 没声明 locale 时，站住的是 brief 解析出来的那一个 ——
    // 拿 `payload.locale` 当唯一答案，会把「没声明」读成「一门都没有」，然后要求产品翻译
    // 它本来就在说的那门语言。
    const speaks = payload.locale ?? declaredLocale(briefDomain);
    const missing = interfaceLanguages
      .filter(tag => tag !== speaks && !(translations ?? {})[tag]);
    if (missing.length > 0) {
      throw new Error(
        `DERIVE_INVALID: the request names ${interfaceLanguages.join('、')} as the languages its `
        + `interface is written in, and this payload carries labels in ${speaks ?? 'one language'} `
        + `only — nothing for ${missing.join('、')}. One \`locale\` still decides direction, month `
        + 'names and number formatting, so the second language is a second set of labels rather '
        + 'than a second product: declare `translations`, keyed by locale, each carrying '
        + '`{ subtitle?, entities: { <Entity>: { label, fields: { <field>: label } } }, '
        + 'views: { <viewId>: title }, navigation: { <viewId>: label } }`. The renderer draws a '
        + 'language switcher when it finds them and draws none when it does not.\n'
        + 'State values and the seeded records stay as they are: an option value is the string '
        + 'the server stores and every record already carries, and switching a language must not '
        + 'rewrite data.',
      );
    }
  }
  const foreignLine = foreignProductLine(payload, interfaceLanguages);
  if (foreignLine) {
    throw new Error(
      `DERIVE_INVALID: this payload's ${foreignLine.map(line => `\`${line.key}\``).join(' and ')} `
      + `carr${foreignLine.length > 1 ? 'y' : 'ies'} ${[...new Set(foreignLine.map(line => line.script))].join('、')} `
      + 'script, and none of the language(s) this product speaks is written in it — '
      + `${foreignLine.map(line => `"${line.value.slice(0, 40)}${line.value.length > 40 ? '…' : ''}"`).join('、')}. `
      + 'The `subtitle` is the second line under the brand in the sidebar rail, on every page, and '
      + 'the `name` is the brand itself. A delivered console printed its Chinese request back at '
      + 'readers of Arabic and English there, and nothing read that key.\n'
      + 'Write both in the language this product speaks. The request\'s own words belong in '
      + '`requestTerm`, which the domain-echo check reads and no page does.',
    );
  }
  const wrongLanguage = authoredLanguageMismatch(payload);
  if (wrongLanguage) {
    throw new Error(
      `DERIVE_INVALID: this payload declares \`"locale": "${wrongLanguage.locale}"\` and its own `
      + `labels read as ${wrongLanguage.found} script, not the ${wrongLanguage.expected.join('/')} `
      + `that language is written in — ${wrongLanguage.examples.map(value => `"${value}"`).join('、')}. `
      + '`locale` is what the product speaks: it sets the writing direction, the month names, the '
      + 'numbering system and the currency format for every page, so declaring one language and '
      + 'writing the labels in another ships a console that is mirrored for a reader who cannot '
      + 'read a word on it.\n'
      + 'Write every label, option, state value, View title and navigation entry in '
      + `${wrongLanguage.locale}. If the product is genuinely written in the other language, that `
      + 'is the `locale` to declare — and where the request names an interface language, it has to '
      + 'be one of those.',
    );
  }
  const paired = pairedLanguageLabels(payload);
  if (paired) {
    throw new Error(
      `DERIVE_INVALID: ${paired.labels.length} of ${paired.total} `
      + `${paired.scope === 'entity' ? 'entity labels' : 'labels'} in this payload write `
      + 'two languages side by side — '
      + `${paired.labels.slice(0, 3).map(label => `\`${label}\``).join('、')}`
      + `${paired.labels.length > 3 ? `、+${paired.labels.length - 3}` : ''}. `
      + 'That is not a bilingual product. There is one `locale` per product and it decides '
      + 'direction, month names, numbering system and currency format for every page; a paired '
      + 'label only prints each heading twice, with two writing directions on one line, in '
      + "whichever direction the declared locale picked. The console that shipped this way was "
      + 'scored 「阿拉伯语缺少 RTL、lang 和真正的语言切换」.\n'
      + 'Write every label in the language this product speaks, and answer the domain-echo check '
      + 'with `requestTerm` — the request\'s own word for the entity, read by that check and by '
      + 'nothing else, stripped before the pack is written. A bilingual *interface* is a choice '
      + 'between the two languages here, not a setting; the other language belongs in the data '
      + '(an `arabicName` beside an `englishName`), which is where the request usually wants it.',
    );
  }
  if ((payload.entities ?? []).length === 0) {
    // What else the payload carried, because that is what says which mistake this is.
    //
    // A recorded run sent `{"actions":[{"id":"update-headcount","entity":"MonthlyHeadcount",
    // …}]}` -- one command over an entity it believed existed -- and got a sentence about
    // what `derive` is for. It had reached for `derive` the way `extend` is reached for,
    // one fragment at a time, and the message named neither the other command nor the
    // shape it was missing. The run's next move was `forge payload derive`, which did not
    // exist either.
    const alongside = ['actions', 'workflows', 'queries', 'views', 'navigation', 'roles', 'rules']
      .filter(key => Array.isArray(payload[key]) && payload[key].length > 0);
    const named = [...new Set(alongside
      .flatMap(key => payload[key].map(entry => entry?.entity ?? entry?.source ?? null))
      .filter(Boolean))];
    throw new Error(
      'DERIVE_INVALID: at least one entity is required. This command exists for the case '
      + 'where no pack carries the domain, so the domain has to come from the request'
      + (alongside.length === 0
        ? '.'
        : `. This payload carries ${alongside.join(', ')} and no \`entities\`: \`derive\` `
          + 'authors a whole domain in one payload, so whatever these run on has to be declared '
          + `in the same object${named.length > 0 ? ` — ${named.join(', ')} ${named.length === 1 ? 'is' : 'are'} named and not declared` : ''}. `
          + 'If the domain already exists — a scaffolded root with '
          + '`industry/final-app-definition.json` — then this is `forge extend <root> --stdin`, '
          + 'which is the command that takes one addition at a time.')
      + ' `forge payload derive` prints the shape with an example; `forge payload extend` '
      + 'prints the other one.',
    );
  }
  // Before everything else that reads a field by name, because after this every field has
  // one. A payload authored from a request written in a language with no ascii in it may
  // declare `{ label, type }` and leave the identifier out; `extend` requires camelCase and
  // used to refuse, which made naming 414 columns a prerequisite for compiling a domain
  // rather than a consequence of having one. See `normalizeFieldNames`.
  const fieldNameNotes = [];
  const named = normalizeFieldNames(payload.entities, payload.views, fieldNameNotes);
  payload = { ...payload, entities: named.entities, ...(payload.views ? { views: named.views } : {}) };
  const { entities: retypedEntities, notes: fieldTypeNotes } = retypeMediaFields(payload, prompt);
  payload = { ...payload, entities: retypedEntities };
  const entityNames = new Set(payload.entities.map(entity => entity.name));
  const entitiesByName = new Map(payload.entities.map(entity => [entity.name, entity]));
  const { roles, note: rolesNote } = normalizeRoles(payload, entityNames);
  // The `transitions` grant every edge that names a role already asked for. See
  // `grantDeclaredTransitions`: read off `allowedRoles`, per entity and per edge name.
  const transitionGrants = grantDeclaredTransitions(payload.entities, roles.roles);
  // Which roles *are* one of the entities they write toward, rather than being able to
  // choose among them. A derived contract states permissions and relations and has no
  // way to say "the person filling this form is the `Member` the form is asking for", so
  // the create form drew a relation control with nothing in it and the save 400d. The
  // rule is in `actor-subject.mjs`; it reads only declared grants and declared relations,
  // and it writes `subject` onto the role itself because `compileRoles` passes a role
  // definition through to `plan.policies[].definition` unfiltered.
  const { subjects: actorSubjects, notes: subjectNotes } = deriveActorSubjects(payload.entities, roles.roles);
  for (const [roleId, subject] of Object.entries(actorSubjects)) {
    if (!roles.roles[roleId].subject) roles.roles[roleId] = { ...roles.roles[roleId], subject };
  }
  // A View id spelled `supplier_payables` is the same View as one spelled
  // `supplier-payables`, and until this ran the first was refused by `validateExtension`
  // at the bottom of this function -- after every other normalization had already
  // succeeded on it. Navigation is rewritten alongside, so an entry pointing at the old
  // spelling does not become a dangling reference two lines below.
  const viewIdNotes = [];
  const renamed = normalizeViewIds(payload.views, payload.navigation, viewIdNotes);
  // The catalogue lookup is deliberately before normalization and only supplies the
  // missing-type branch inside it. State machines in a derive payload live on option
  // fields, so expose that shape to the feasibility guard without changing the contract.
  const priorMachines = payload.entities.flatMap(entity => (entity.fields ?? [])
    .filter(field => (field.options?.length ?? 0) > 0)
    .map(field => ({
      entity: entity.name,
      states: field.options,
      transitions: field.transitions ?? [],
    })));
  const viewPriors = await industryViewPriors(payload.entities, priorMachines);
  const { views, notes: viewNotes, synthesized, columnNotes, actionNotes } = normalizeViews(
    { ...payload, views: renamed.views }, entitiesByName, roles, viewPriors,
  );
  // A View may state the URL it answers at, and `open-shell` honours it; anything it
  // cannot honour falls back to `/<id>` silently there, so the reason is said here — at
  // the one moment the author is still holding the payload that wrote it.
  const { refused: routeRefusals, shifted: routesShifted } = viewRoutePaths(views);
  // `route` and `path` are the same declaration and always have been -- `viewRoutePaths`
  // reads `view.route ?? view.path`. Counting only `route` here reported a payload that
  // wrote `path` as "0 of 0", i.e. said nothing at all about a key it had honoured, which
  // is the one report an author consults to find out whether their URL took.
  const declaredRoutes = views.filter(view => view.route != null || view.path != null).length;
  // Accepted, not "different from the default": a View declaring `/home` whose id is
  // already `home` was honoured exactly, and counting by difference reported it as lost.
  const honouredRoutes = declaredRoutes - routeRefusals.length;
  // And which column a keyed Detail route addresses a record by. Same contract as `route`:
  // honoured by `open-shell`, refused rather than repaired, and every refusal said here.
  const { refused: routeParamRefusals } = viewRouteParams(views, payload.entities ?? []);
  const declaredRouteParams = views.filter(view => view.routeParam != null).length;
  const honouredRouteParams = declaredRouteParams - routeParamRefusals.length;
  const { navigation, notes: navigationNotes } = normalizeNavigation(
    { ...payload, navigation: renamed.navigation }, views, { synthesized },
  );
  const contractNotes = [];
  const actions = normalizeContractEntries('action', payload.actions, entityNames, contractNotes);
  const queries = normalizeContractEntries('query', payload.queries, entityNames, contractNotes);
  const workflows = normalizeContractEntries('workflow', payload.workflows, entityNames, contractNotes);
  assertQueryReferences(views, queries);
  assertCommandReferences(actions, workflows);
  // The same validator `forge extend` uses, against an empty contract: an authored
  // domain and an added one are the same kind of object and deserve the same refusals.
  // Given the normalized Views and commands, not the raw payload's, so a query id
  // `assertQueryReferences` just resolved case for above does not turn back into a
  // dangling reference here by being checked against its own pre-normalization spelling.
  // 摘要标签在 `validateExtension` **之前**剥。
  //
  // 两边都会剥（`extend` 是附件列的第二扇门），而 `validateExtension` 是就地改 `field.label`
  // 的 —— 它先跑，下面那句 `columnDigestLabels` 就一个也找不到，标签照样是干净的，但
  // `WARNING_COLUMN_DIGEST_LABELS` 从此不再出现：作者的标签被改写了却没人告诉他。
  // 驱动真产物时抓到的，单测看不见这个顺序。
  const digestLabels = columnDigestLabels(payload);
  // `rulesSupported`:这一条是两条路真正分岔的地方。上面那句「同样的拒绝」对每一个键都成立,
  // 除了 `rules` —— `extend` 没有它的代码路径,而**这里有**:下面 `compileRules` 把它写进
  // 本地 pack,运行时 `record-invariants.ts` 真的按 `effect.refuse` 拒绝写入。不区分的话,
  // 一个在全新根上第一次 derive、照着 `payload derive` 的 `shape` 写了 `rules` 的作者,
  // 会被一句「extend has no code path」硬拒,而他根本没在 extend。
  validateExtension(
    { app: { entities: [], views: [] } },
    { ...payload, views, actions, queries, workflows },
    { rulesSupported: true },
  );

  const name = payload.name || 'Authored domain';
  const slug = slugify(payload.slug || payload.name);
  const packDir = path.join(root, 'local-packs', audience, slug);
  await mkdir(packDir, { recursive: true });

  const appDefinition = {
    schemaVersion: 1,
    sourceName: name,
    audience,
    name,
    category: payload.category ?? 'authored',
    description: payload.description ?? `Domain authored from the request: ${name}`,
    keywords: keywordsFrom(payload),
    minHits: 1,
    app: {
      id: slug.replace(/-/gu, '_'),
      name,
      ...(payload.locale ?? declaredLocale(briefDomain)
        ? { locale: payload.locale ?? declaredLocale(briefDomain) }
        : {}),
      // The currency this product's money is in, when the author says so.
      //
      // Everything downstream of here has read it for as long as it has existed:
      // `open-shell.mjs` copies `app.currency` into `client/src/contract.ts`,
      // `business/types.ts` declares it on `AppContract`, and `record-fields.tsx`'s
      // `contractCurrency()` prefers a declared currency over the locale's region
      // convention. 21 of the 416 shipped packs declare one and are honoured. What no
      // authored domain could do was *say* it — this object is a whitelist, and the key
      // was not on it, so the only currency a derived product could ever have was the one
      // its locale's region implies.
      //
      // A locale is not a currency and the corpus is where that stops being an opinion.
      // Across the eight-PRD evaluation set, five products declare money fields (69 of
      // them) and none could declare a currency; one of those five records the
      // consequence outright — a lab console with amounts in USD *and* IQD, resolved to
      // `zh-CN`, printed `¥` on a column headed (USD). Its only lever was the locale
      // itself: it shipped `zh-Hans` instead of `zh-CN` so the region subtag would be
      // absent and the lookup would fail into a bare number. That is a product degrading
      // its own declared language to work around a missing key, which is the shape of a
      // compiler gap rather than of an authoring mistake.
      //
      // Refused rather than dropped when it is not an ISO 4217 code. A silently ignored
      // key is how this one went unnoticed in the first place, and `USD ` or `dollars`
      // would otherwise compile to the region default with nothing said.
      ...currencyOf(payload),
      // 评测入口的账号表,只到服务端为止。
      //
      // `domain-plan.mjs` 的 `evalAccess` 会再验一遍(角色必须是契约声明过的),`router.ts`
      // 的 `evalSignIn` 用它对一次标识和口令。`projectContract` 是白名单,这个键不在上面,
      // 所以 `client/src/contract.ts` 里没有它 —— 口令一步都不到浏览器。
      // `evalAccess: false` is a declaration ("this product wants no door"), not an absence:
      // a truthiness check here dropped it, `domain-plan.mjs` then saw nothing declared and
      // synthesized a door for the only role -- a no-login romantic site opened on a sign-in
      // page, and anonymous reads answered 401. Keep `false`; drop only undefined/null.
      //
      // `evalAccess.pin: "per-account"` is compiled here, and only here: each account gets
      // its own `pinHash` (derived from its identifier, then scrypt-v1), the shared scalar
      // is not written. One `pinHash` per contract meant one PIN for every account, and an
      // audit trail whose 12/12 rows carried the same mask (U31). A payload without that key
      // passes through as the same object, so every existing product compiles byte-for-byte.
      ...(payload.evalAccess !== undefined && payload.evalAccess !== null
        ? { evalAccess: compileEvalAccessPins(payload.evalAccess) } : {}),
      ...(Array.isArray(payload.documents) ? { documents: payload.documents } : {}),
      ...(Array.isArray(payload.reports) ? { reports: payload.reports } : {}),
      ...(payload.support ? { support: payload.support } : {}),
      ...(payload.roleLandingViews ? { roleLandingViews: payload.roleLandingViews } : {}),
      // The document's own title/description/keywords, when the request states them.
      // Carried rather than derived: the pack's `description` is the matcher's boilerplate
      // ("Domain authored from the request: X") and its `keywords` are entity names — both
      // are wrong to print in a <meta>, so an absent `seo` stays absent rather than falling
      // back to them. 5 of the 101 corpus requests dictate this copy verbatim and check it
      // by reading the page source; without this key the only way to honour them is to edit
      // client/index.html by hand, which every later `scaffold` throws away.
      ...(payload.seo && typeof payload.seo === 'object' ? { seo: payload.seo } : {}),
      subtitle: payload.subtitle ?? null,
      // 第二套标签。请求点名了不止一门界面语言时，授权那一轮把另一门的标签写在这里，产品
      // 就带一个语言切换器；请求没点名，这个键缺席，产品单语出货，外壳不画那个控件。
      ...(translations ? { translations } : {}),
      layout: payload.layout ?? 'sidebar-left',
      theme: 'default',
      auth: { enabled: true, providers: ['email'], loginRequired: audience === 'tob' },
      entities: payload.entities,
      // `sourceEntity` / `sourceField` / `targetEntity`, which is what every shipped
      // pack writes and what the compiler reads. `{from, field, to}` was a shape
      // nothing consumed: `sync-implementation-coverage` builds a requirement id from
      // the source keys, so two relations both came out as
      // `industry:relationship:undefined.undefined->undefined` and the scaffold died
      // on `REQUIREMENT_COVERAGE_INVALID: duplicate requirement id`. One relation
      // produced no error at all -- just a coverage entry naming nothing.
      relationships: (payload.entities ?? []).flatMap(entity =>
        (entity.fields ?? [])
          .filter(field => field.type === 'relation' && field.relationEntity)
          .map(field => ({
            sourceEntity: entity.name,
            sourceField: field.name,
            targetEntity: field.relationEntity,
            type: 'relation',
          }))),
      actions,
      queries,
      roles,
      rules: payload.rules ?? {},
      // 产品往外说话的两条声明。
      //
      // 这个对象是白名单,所以「运行时早就有、载荷说不出来」这件事在这里发生过不止一次
      // (`currency` 和 `evalAccess` 的注释各记了一遍)。这两条是同一个形状的第三次:
      // `integrations.ts` 的适配器、发件箱、退避重试和 mock 全都在,而在这一行之前,
      // 一个 derive 出来的产品无论如何都声明不出一条对外集成 —— 于是永远没有。
      //
      // 一份行政合同产品的验收把「外部集成与可扩展性」判了 0.46,附言是「把飞书待办/到期
      // 提醒做成外置配置的可替换适配器」。缺的是这一行,不是那个功能。
      ...(Array.isArray(payload.integrations) && payload.integrations.length > 0
        ? { integrations: payload.integrations }
        : {}),
      ...(Array.isArray(payload.reminders) && payload.reminders.length > 0
        ? { reminders: payload.reminders }
        : {}),
      stateMachines: [],
      workflows,
      views,
      navigation,
    },
  };

  const packManifest = {
    schemaVersion: 1,
    id: slug,
    audience,
    capabilities: [
      'entities', 'relationships', 'field-state-transitions', 'roles-and-permissions',
      'actions', 'views', 'navigation', 'authentication',
      ...(Array.isArray(payload.integrations) && payload.integrations.length > 0
        ? ['outbound-integrations'] : []),
      ...(Array.isArray(payload.reminders) && payload.reminders.length > 0
        ? ['due-reminders'] : []),
    ],
    keywords: keywordsFrom(payload),
    requiredKeywords: [],
    minHits: 1,
    name,
    description: appDefinition.description,
  };

  await writeFile(path.join(packDir, 'pack.json'), `${JSON.stringify(packManifest, null, 2)}\n`);
  await writeFile(path.join(packDir, 'app-definition.json'), `${JSON.stringify(appDefinition, null, 2)}\n`);
  const authoredKnowledge = normalizeAuthoredKnowledge(payload.knowledge, entityNames, slug);
  if (authoredKnowledge) {
    await writeFile(path.join(packDir, 'knowledge.json'), `${JSON.stringify({
      schemaVersion: 1,
      knowledgeVersion: 1,
      taxonomy: { industry: slug, audience, aliases: [], intents: [], crossIndustryTags: [] },
      provenance: { source: 'derive', note: 'Authored from the request, not carried from a catalogue pack.' },
      ...authoredKnowledge.knowledge,
    }, null, 2)}\n`);
  }
  // A `visualSystem`, not just the prose sections.
  //
  // `compile-theme.mjs` turns this file into the 50 CSS variables every page
  // inherits, and it throws `Missing visualSystem` without one -- so a derived pack
  // that reached the scaffold would have died there. It needs all five colour tokens
  // as `#rrggbb` and all three typography roles; anything less is a different throw.
  //
  // This used to be one fixed beige-and-green Inter palette for every derived pack
  // in every industry, on the reasoning that a derived pack has no offline visual
  // research behind it and inventing a designed-looking default is worse than a
  // plain one the author restyles. Two things were wrong with that. The palette was
  // not neutral -- `#2F6F5B` is a decision, just an unexamined one, and it arrived
  // identically on a dialysis ward console and a vintage marketplace. And "no
  // research" was only true of *this* pack: 416 hand-authored ones sit in
  // `assets/manus-web-dev/IndustryPacks`, and measuring them says plainly which
  // axes a contract can actually decide.
  //
  // `resolveVisualSystem` is that measurement, offline and deterministic: audience
  // fixes density and leans the hue and the type, a stable hash of the product's own
  // identity -- its name and audience, and pointedly not its schema, which churns --
  // picks within those bounds, and every colour is then *solved*
  // against the WCAG ratio it will be read at rather than chosen and hoped for. See
  // `lib/visual-system.mjs` for what the corpus supported and, as importantly, the
  // two ideas it refuted. An authored `payload.visualSystem` still overrides the
  // whole thing.
  //
  // The request's own words go in as `brief`. The resolver reads them for exactly one
  // thing -- a stated palette family -- and ignores them entirely when none is stated,
  // so this argument is inert on every request that does not ask for a colour direction.
  // Without it a brief opening 温暖的大地色系 still shipped whatever the name hashed to.
  const visualSystem = payload.visualSystem ?? resolveVisualSystem({
    name,
    audience,
    locale: appDefinition.app.locale ?? null,
    brief: prompt,
  });
  // What this product photographs, in the same slot the catalogue's 416 packs carry it.
  //
  // `imagery` is read out of the pack's visual recommendation into every brief, and a
  // derived pack wrote none -- so a derived product was the one kind of product whose
  // author was never told what pictures are for. A measured derived domain of 35 entities
  // and 59 Views shipped without a single `<img>`: no field declared an image, so
  // `fixtures` never asked for one and no page had one to render.
  //
  // Stated from what the payload actually declared rather than invented. Where entities
  // declare `image` fields, `role` names them, because the fields are the whole answer to
  // what the photographs are of; where none do, the pack says so in as many words, which
  // is the sentence that gets an image field added before page one.
  const imageFields = (payload.entities ?? []).flatMap(entity => (entity.fields ?? [])
    .filter(field => field.type === 'image')
    .map(field => `${entity.name}.${field.name}`));
  const imagery = payload.imagery ?? {
    role: imageFields.length > 0
      ? `Photographs of the records themselves: ${imageFields.join(', ')}. `
        + 'One per record, fetched from the URL the fixture seeds.'
      : 'This domain was derived from a request and declares no `image` field, so it has '
        + 'no photographs. If its records are things a person looks at, the field is what '
        + 'is missing -- `forge extend <root> --stdin` adds it and `forge fixtures --apply` '
        + 'fills it.',
    treatment: 'Render the photograph at the size the record deserves and keep its ratio; '
      + 'never draw a stand-in that reads as a real photograph of a real thing.',
    fallback: 'Use a branded typographic or iconographic fallback that preserves layout and '
      + 'meaning.',
  };
  // How each entity's records want to be shown, in the same slot the catalogue's 416
  // packs carry it -- and for the same reason `imagery` above exists. A derived pack
  // wrote no `entityPresentation` at all, so a derived product was one whose author was
  // never told how any of its records want to be laid out. That is not a rare path: it
  // is the only path a real request takes, because a real request rarely matches a
  // shipped pack closely enough for `scaffold` to accept it.
  //
  // Authored or absent, never inferred. A rule over the payload's own schema was built
  // for this slot first and measured against all 1,086 entries the 416 shipped packs
  // carry, and it is recorded here because the measurement is the reason the rule is
  // gone: keying `Status-first work queue` off a lifecycle field agrees with the corpus
  // on 205 entities and contradicts it on 568. The corpus reads a lifecycle and still
  // answers `Protected document envelope with party rail` for a signing request and
  // `Confidential matter file with exact contact state` for a legal lead -- the state
  // machine is real in both, and a status queue is still the wrong page for them.
  //
  // Shipping the rule anyway would have been worse than shipping nothing: it labelled
  // 82% of a real 44-entity domain `Status-first`, against 24% across the catalogue, so
  // every third page would have been told to look like every other one. `preferredPattern`
  // is a design judgment about a domain, not a projection of its field types, and a
  // derived pack that cannot make one should say so where someone can act on it rather
  // than fill the slot with a default that reads like a decision.
  const entityPresentation = payload.entityPresentation ?? [];
  const unpresented = (payload.entities ?? [])
    .map(entity => entity.name)
    .filter(name => !entityPresentation.some(entry => entry?.entityName === name));
  await writeFile(
    path.join(packDir, 'visual-recommendation.json'),
    `${JSON.stringify({
      schemaVersion: 1,
      sourceName: slug,
      audience,
      entityPresentation,
      visualSystem,
      imagery,
      sections: payload.visual ?? [],
    }, null, 2)}\n`,
  );

  const lifecycles = (payload.entities ?? []).flatMap(entity =>
    (entity.fields ?? []).filter(field => (field.transitions ?? []).length > 0));
  const collisions = signatureCollisions(views);
  const refusals = predictableRefusals(
    payload, views, await providerSeedRefusals(appDefinition), roles.roles ?? {},
    roles.defaultRole ?? '',
  );

  // 请求说了「各自的」,而授权一条范围都没有 —— 在 `derive` 这一刻说,授权还改得动。
  const unscoped = unscopedGrantDegrade(payload, prompt, roles.roles ?? roles ?? {});
  if (unscoped) refusals.degrades.push(unscoped);
  // 无条件跑一次,且在所有 push 之后:有拒绝项就写报告,没有就把上一轮那份删掉。
  // 见 `refusalWarning` —— 「文件不在」等于「这一轮没有拒绝项」。
  const predictableRefusalsReport = await refusalWarning(root, refusals);
  // 在 placeholder 那条之前跑:它会改写 `field.label`,而下面每一条读 label 的检查
  // 都该读剥干净之后的那一个。
  const placeholderLabels = placeholderFieldLabels(payload);
  const buckets = bucketEntities(payload);

  return {
    packDir,
    audience,
    slug,
    locale: appDefinition.app.locale ?? null,
    // The other half of the same absence, said where the run is still holding the
    // payload. A photograph is a field before it is a picture: `fixtures` seeds one only
    // into a field typed `image`, so a domain that declares none can never show one, and
    // the cheapest moment to notice is the one command that authored every field it has.
    photographs: imageFields.length > 0
      ? { fields: imageFields, note: '`forge fixtures --apply` seeds one image URL per record.' }
      : {
        fields: [],
        note: 'No entity declares an `image` field, so nothing in this product can render a '
          + 'photograph. If its records are things a person looks at — a listing, a property, '
          + 'a dish, a room, a vehicle, a person — add the field now, while the domain is '
          + 'still one payload: `forge derive` again with `{"name":"photo","label":"照片",'
          + '"type":"image"}` on that entity, or `forge extend <root> --stdin` after scaffold. '
          + 'A records-only back office legitimately has none.',
      },
    // Roles whose label is their own id, said here because the id is what a person then
    // reads on screen.
    //
    // `label` is optional and falls back to the role id, in this file and in the server's
    // `testPersonas` list identically — so there is no second source to recover a name
    // from, and a chooser or a switcher has nothing better to render. Measured on a real
    // console: eight roles offered to the reader as `hotel-admin`, `banquet-sales`,
    // `reservation-agent`. Nothing failed; the product just addresses its users in
    // identifiers. The one moment this is cheap to fix is the one command holding the
    // whole domain as a payload.
    ...(() => {
      const unlabelled = Object.entries(roles.roles)
        .filter(([roleId, role]) => !role.label || role.label === roleId)
        .map(([roleId]) => roleId);
      return unlabelled.length === 0 ? {} : {
        unlabelledRoles: {
          roles: unlabelled,
          note: `${unlabelled.length} role(s) carry no \`label\`, so their id is what the `
            + 'role switcher and any sign-in surface will show a reader. `label` is optional '
            + 'and defaults to the id here and in the server\'s persona list alike — there is '
            + 'no other place a display name could come from.',
          decide: 'Add `label` to each role in the payload and `forge derive` again, or leave '
            + 'them if the ids are already words this product\'s users read (`admin`, `owner`).',
        },
      };
    })(),
    // Entities with no authored `entityPresentation`. Every shipped pack carries one row
    // per entity naming the shape its records want -- `Schedule-aware list or timeline
    // with temporal grouping`, `Protected document envelope with party rail` -- and a
    // derived pack carried none at all, which made a derived product the only kind whose
    // author was never told how any of its records want to be laid out. That is not a
    // rare path; it is the only path a request takes that no shipped pack covers.
    //
    // Reported rather than defaulted, for the reason recorded where the field is built:
    // this is a judgment about the domain, and the schema does not hold it.
    // 声明了、但服务端执行不了的那些数据完整性规则。
    //
    // `rules.validation` 一直编译进契约、印进 brief,而运行时只读 `effect.refuse` 那一种形状
    // (同一条记录里两个字段的比较,见 `record-invariants.ts`)。剩下的 —— 唯一性、跨行合计、
    // id 格式 —— 一个读者都没有,而它们看起来和执行得了的那些一模一样。
    //
    // 一份交付的后果是具体的:「declared 同日付款唯一, 退款不超过已付 and a PMP id format as
    // rules and shipped a server that accepted all three violations」。三条里现在有一条能被
    // 执行,另外两条仍然不能 —— 而作者有权知道是哪两条。
    ...((() => {
      const declared = Object.entries(payload.rules?.validation ?? {})
        .filter(([, rule]) => rule && typeof rule === 'object' && !Array.isArray(rule));
      // 「执行得了」有三种形状,不是一种。第一版只认 `effect.refuse`,于是一条写对了
      // `effect.unique` 的规则被报成「服务端不执行」—— 一句假警告比不报更坏,它会让作者去改
      // 一条本来就对的规则。判据与 `record-invariants.ts` 收规则的三个入口一一对应。
      const executable = rule => typeof rule.effect?.refuse === 'string' && rule.effect.refuse.trim()
        ? true
        : Array.isArray(rule.effect?.unique) && rule.effect.unique.length > 0
          ? true
          : (typeof rule.effect?.total?.via === 'string' && Boolean(rule.effect.total.via))
            || (typeof rule.effect?.related?.via === 'string'
              && typeof rule.effect.related.field === 'string'
              && (Object.hasOwn(rule.effect.related, 'equals')
                !== (typeof rule.effect.related.matchesRecord === 'string')))
            // 后加的三种。判据与 `record-invariants.ts` 三个编译器收规则的条件逐条对应 ——
            // 它收不下的形状在这里必须算「不可执行」,否则这张单子会漏掉一条真的没人读的规则。
            || (typeof rule.effect?.requireParentState?.via === 'string'
              && typeof rule.effect.requireParentState.field === 'string'
              && Array.isArray(rule.effect.requireParentState.values)
              && rule.effect.requireParentState.values.length > 0)
            || (Array.isArray(rule.effect?.freezeAfter?.states)
              && rule.effect.freezeAfter.states.length > 0
              && Array.isArray(rule.effect.freezeAfter.fields)
              && rule.effect.freezeAfter.fields.length > 0)
            || (typeof rule.effect?.noOverlap?.subject === 'string'
              && Boolean(rule.effect.noOverlap.subject)
              && typeof rule.effect.noOverlap.start === 'string'
              && typeof rule.effect.noOverlap.end === 'string');
      const inert = declared
        .filter(([, rule]) => !executable(rule))
        .map(([id, rule]) => `${id}${rule.entity ? ` (${rule.entity})` : ''}: ${
          String(rule.condition ?? rule.statement ?? '').slice(0, 60) || '(no condition stated)'}`);
      if (inert.length === 0) return {};
      return {
        WARNING_UNENFORCED_VALIDATION: {
          rules: inert,
          note: `${inert.length} of ${declared.length} \`validation\` rule(s) carry no `
            + '`effect.refuse`, so the server stores them in the contract, prints them in the '
            + 'brief and enforces none of them. A write that violates one is accepted with 200.',
          decide: 'Where the rule compares two columns of one record — a refund against what '
            + 'was paid, an end against a start, a used count against a capacity — write '
            + '`effect: { refuse: "record.<field> <op> record.<field>", message: "…" }` and '
            + '`derive` again; the server then refuses that write with 400 and your message. '
            + 'Where it cannot be said that way (a uniqueness rule, a total across rows, an id '
            + 'format), the rule is a statement for the reader and the enforcement belongs in '
            + '`business-rules.ts` — which this flow does not write, so it is a hand-written '
            + 'step somebody has to take, or the rule is decoration.',
        },
      };
    })()),
    // 本该是关系、写成了文本的字段。
    //
    // 报在这里而不是判失败,理由和判据本身都在 `handwritten-relations.mjs` 上:一个字段确实
    // 可以有意存别人的名字(审计日志、快照、导入原文),而语料标定的真阳性约三分之二。
    // 报在 `derive` 是因为这是它还能被一个键改掉的时刻 —— scaffold 之后同一句话要付一次
    // `redomain`。
    ...((() => {
      const handwritten = handwrittenRelations(payload.entities);
      if (handwritten.length === 0) return {};
      return {
        WARNING_HANDWRITTEN_RELATIONS: {
          fields: handwritten.map(item => `${item.entity}.${item.field}「${item.label}」→ ${item.target}`),
          note: `${handwritten.length} field(s) name another entity and are typed \`text\`, so the `
            + 'two records are not connected by anything the product can follow. The renderer '
            + 'draws `RelatedRecords` on every detail surface, and it has nothing to draw '
            + 'where the contract declares no relation: the record opens, and the next step '
            + 'in the business is a different page the reader has to find and re-filter by hand.',
          cost: 'A delivered laboratory console was scored on all three faces of this at once: '
            + '「将患者、订单、付款、收据、供应商与报告绑定到同一交易记录，避免当前各模块各自手填」, '
            + '「本次无法从一个业务记录完成到最终财务核对，跨页需要大量重新选择和手填」, and '
            + '「JUDGE-PAY-901 只能在付款与日历读取，后续页面没有承接该记录的明确下一步」.',
          decide: 'Retype each one that really points at that entity: `{"type": "relation", '
            + '"relationEntity": "<Entity>"}`, and `derive` again. The form then offers the '
            + 'target\'s own records instead of a free-text box, the detail surface draws the '
            + 'link both ways, and the seeder resolves it to a real row. Leave the ones that '
            + 'genuinely store a name rather than a reference — a snapshot, an audit line, an '
            + 'imported original — and say so in the label.',
        },
      };
    })()),
    ...(unpresented.length === 0 ? {} : {
      unpresentedEntities: {
        entities: unpresented,
        note: `${unpresented.length} of ${payload.entities.length} entities carry no `
          + '`entityPresentation`, so nothing tells a page how their records want to be '
          + 'shown. Every one of the 416 shipped packs carries one row per entity; a '
          + 'derived pack carries only what the payload authored.',
        decide: 'Add `entityPresentation: [{entityName, preferredPattern, rationale}]` to '
          + 'the payload and `forge derive` again — one sentence per entity, naming the '
          + 'shape its records want rather than restating its fields. Leaving them out is '
          + 'workable: pages still render from the contract, they just render alike.',
      },
    }),
    // 两个「不写就不生效」的键,写了之后回显一次 —— 连同它有没有真的落地。
    //
    // `requiresChildren`(一张单不带条目不许往前走)和 rollup 的 `where`(取消掉的行不进合计)
    // 各自对应一条被判下来的缺陷,而两者都是**声明式**的:推不出来,所以不写就什么都不发生。
    // 这本身是对的 —— 一个 Sale 需要 SaleItem 而一个 Article 不需要 Comment,契约里是同一个
    // 形状,差别只在业务。语料标定过一次:按「父有金额+生命周期、子指回父且也带金额」去猜,
    // 命中 22/417,而命中的是 `Policy ← Claim`、`Campaign ← Outreach` —— 照它提示等于告诉
    // 作者「每份保单都必须先有理赔」。所以这里不猜。
    //
    // **回显要有分量的地方在第二半:写了却没落地的那些。** 两个读取器都按「读得懂就带上,读不懂
    // 当作没写」处理(`requirementsOf`、`rollupWhere`),于是一个拼错的 `via`、一个不存在于子
    // 实体上的 `where.field`,今天是**静默丢弃**:作者写了,编译器扔了,没有任何一句话说过。
    // 一条声明了却从不生效的规则,比没有这条规则更坏。
    //
    // 而一句**说反了**的回执比静默更坏,因为它拦住的是一个正确的声明。这一段曾经只认
    // `notIn`/`equals`,于是对 `{field:'amount', gte:5000}` 报「既没有 `notIn` 也没有
    // `equals`,读出来是「不过滤」」—— R15 Lane D 用真 Chromium 证过那条声明渲染成 `2`。
    // 五种运行时接受的写法(`gt`/`gte`/`lt`/`lte`/`in`)被同一句假话一起冤枉,而它出现在
    // `derive` **自己的回执**里:作者先看到的就是假的那句。
    //
    // 判据现在在 `lib/rollup-where-clauses.mjs`,**和 nocode 那道
    // `NOCODE_ROLLUP_WHERE_INERT`(`no-code/dajgo-nocode/scripts/derive-precheck.mjs`)
    // 共用同一份**,而那一份逐行对齐运行时权威 `rollup-fields.ts` 的 `rollupWhere()`。
    // 两道门对同一份 `where` 不许再说相反的话 —— R17-PLAN 第 3 条点名的正是这个形状。
    ...((() => {
      const byName = new Map((payload.entities ?? []).map(entity => [entity.name, entity]));
      const fieldsOf = name => (byName.get(name)?.fields ?? []).map(field => field?.name);
      const landed = [];
      const dropped = [];
      for (const entity of payload.entities ?? []) {
        for (const need of Array.isArray(entity.requiresChildren) ? entity.requiresChildren : []) {
          const where = `${entity.name}.requiresChildren`;
          if (!need || typeof need !== 'object' || typeof need.entity !== 'string' || typeof need.via !== 'string') {
            dropped.push(`${where}: 形状读不懂,需要 { entity, via }`);
          } else if (!byName.has(need.entity)) {
            dropped.push(`${where}: 子实体 \`${need.entity}\` 这份 payload 没有声明`);
          } else if (!fieldsOf(need.entity).includes(need.via)) {
            dropped.push(`${where}: \`${need.entity}\` 上没有字段 \`${need.via}\``);
          } else {
            landed.push(`${entity.name} 需要 ${need.entity}(经 ${need.via}) ≥ ${need.min ?? 1}`);
          }
        }
        for (const field of entity.fields ?? []) {
          const rule = field?.rollup?.where;
          if (!field?.rollup || rule === undefined) continue;
          const where = `${entity.name}.${field.name}.rollup.where`;
          const child = field.rollup.entity;
          if (!rule || typeof rule !== 'object' || typeof rule.field !== 'string') {
            dropped.push(`${where}: 形状读不懂,需要一个 \`field\` 再加至少一个判据`);
          } else if (!byName.has(child)) {
            dropped.push(`${where}: 子实体 \`${child}\` 这份 payload 没有声明`);
          } else if (!fieldsOf(child).includes(rule.field)) {
            dropped.push(`${where}: \`${child}\` 上没有字段 \`${rule.field}\``);
          } else if (whereClausesRead(rule).length === 0) {
            // 判据来自 `lib/rollup-where-clauses.mjs` —— 和 nocode 那道
            // `NOCODE_ROLLUP_WHERE_INERT` 共用同一份，因为它们说的是同一件事。
            // 这一行从前只认 `notIn`/`equals`，于是把运行时明明接受的 `gt`/`gte`/`lt`/`lte`
            // 与 `in: [...]` 一起冤枉成缺陷，而这句假话出现在 derive 自己的回执里。
            dropped.push(`${where}: ${unreadableClauseReason(rule)}`);
          } else {
            landed.push(`${entity.name}.${field.name} 只统计 ${child}.${rule.field} `
              + `${landedClauseSentence(rule)}的行`);
          }
        }
      }
      if (landed.length === 0 && dropped.length === 0) return {};
      return {
        integrityByDeclaration: {
          ...(landed.length > 0 ? { landed } : {}),
          ...(dropped.length > 0 ? { dropped } : {}),
          note: dropped.length > 0
            ? `${dropped.length} 条完整性声明没有落地 —— 编译器读不懂就当没写,而在这一行之前`
              + '没有任何东西说过这件事。列出来的每一条在产品里都不生效。'
            : `${landed.length} 条完整性声明已落地。这两个键不写就不生效,所以写了回显一次:`
              + '看不到自己写的那一条,就是它没进来。',
          decide: dropped.length > 0
            ? '按上面每一条的说法改 payload 再 `derive` 一次。`requiresChildren` 的 `via` 是'
              + '**子实体**上那个指回父实体的关系字段名;rollup 的 `where.field` 是子实体上的列名。'
            : '不需要做什么。这一段是给作者看的回执,不是一条警告。',
        },
      };
    })()),
    // 哪些实体是靠 `requestTerm` 过的回声门,而不是靠标签或 `name` 撞上请求。
    //
    // 这个键让回声门可以零成本地被糊弄(见 `requestTermsOf` 的注释),所以用了它就留个痕:
    // 一个跨语言产品会有一整列,那是正常的;一份领域根本对不上请求的 payload 也会有一整列,
    // 而那一列里的词读起来就跟它自己的实体没关系 —— 这是唯一能看出区别的地方。
    ...((echo?.byDeclaration ?? []).length > 0
      ? {
        requestTermsByDeclaration: {
          labels: echo.byDeclaration,
          note: `${echo.byDeclaration.length} of ${echo.labels} entity label(s) answered the `
            + 'domain-echo check through `requestTerm` rather than by appearing in the request '
            + 'themselves — which is what that key is for on a product written in a language '
            + 'the request is not. The key is read by that check and by nothing else; it was '
            + 'stripped from the payload before the pack was written.',
          decide: 'Read the list once. A term that is in the request but names something other '
            + 'than the entity it sits on is this payload being fitted to the request rather '
            + 'than authored from it, and no gate downstream can see that.',
        },
      }
      : {}),
    // 列名说的钱和产品会印出来的钱对不上。
    //
    // 报告而不是自动改:标签里出现一个代码不等于这一列就是那种货币,而从标签猜出契约是这个
    // 编译器替作者做业务判断。见 `currencyLabelDisagreement` —— 一家巴格达实验室的验收因为
    // 这个缺口被记了一条,而那份契约在两个列名里已经把答案写清楚了。
    ...((() => {
      const disagreement = currencyLabelDisagreement(payload);
      return disagreement ? { currencyDisagreement: disagreement } : {};
    })()),
    // 彼此不认识的实体。见 `isolatedEntityReport` —— 四条验收记录、一个成因。
    ...((() => {
      const isolated = isolatedEntityReport(payload);
      return isolated ? { isolatedEntities: isolated } : {};
    })()),
    counts: {
      entities: payload.entities.length,
      lifecycles: lifecycles.length,
      roles: Object.keys(roles.roles).length,
      views: appDefinition.app.views.length,
    },
    defaults: {
      ...(rolesNote ? { roles: rolesNote } : {}),
      // Reported rather than silent: it widens an authority. The declaration it is read
      // off is the author's own `allowedRoles`, and this says which edges it turned into
      // a grant so an author who did not mean one can take the name back off the edge.
      ...(transitionGrants.length > 0
        ? {
          transitionGrants: transitionGrants
            .map(item => `${item.role} may drive ${item.entity}.${item.field} -> ${item.to}`)
            .join(', ')
            + ' — each edge named the role in `allowedRoles`, which is a narrowing and not '
            + 'a grant, so the `transitions` grant it needs was written from it',
        }
        : {}),
      // Reported rather than silent: it changes what a create form renders for that role
      // (an identity, not a picker) and what the server does with the submitted value.
      ...(Object.keys(actorSubjects).length > 0
        ? {
          actorSubjects: Object.entries(actorSubjects)
            .map(([roleId, subject]) => `${roleId} is a ${subject.entity}`).join(', ')
            + ' — the relation is bound to the acting record, not chosen',
        }
        : {}),
      ...(subjectNotes.length > 0 ? { actorSubjectNotes: subjectNotes.join('; ') } : {}),
      ...((payload.views ?? []).length > 0 ? {} : { views: 'one list View per entity' }),
      ...(viewNotes.length > 0 ? { viewTypes: `inferred: ${viewNotes.join(', ')}` } : {}),
      // The id, not the type: it is the route path and the generated page's filename,
      // and it is no longer the string the payload wrote.
      ...(viewIdNotes.length > 0
        ? { viewIds: `normalized to kebab-case: ${viewIdNotes.join(', ')}` }
        : {}),
      // A field the request said is uploaded and the payload typed as a link. Reported
      // because it changes the control the reader gets and the value the field holds.
      ...(fieldTypeNotes.length > 0
        ? { fieldTypes: `the request asks for uploads and these were typed as links: ${fieldTypeNotes.join(', ')}` }
        : {}),
      // The columns the payload did not name. Reported in full rather than counted: this
      // is the one default whose output an author may want to overrule field by field, and
      // a name is cheap to change in a second payload and expensive to discover later in a
      // schema. Nothing a reader sees changes either way -- every surface renders `label`.
      ...(fieldNameNotes.length > 0
        ? { fieldNames: `synthesized from each field's label: ${fieldNameNotes.join(', ')}` }
        : {}),
      // A capability the payload's own roles grant that its View did not put on screen.
      // Reported rather than silent because it changes what the surface offers: the
      // browser pass builds what it will try on the route from this list, and the reader
      // gets a control the payload did not ask for by name.
      ...(actionNotes.length > 0
        ? { viewActions: `roles grant delete and the View omitted it: ${actionNotes.join(', ')}` }
        : {}),
      // Said out loud for the same reason the ids are: the pages are authored against
      // this list and the browser pass holds them to it exactly, and the caller did
      // not write it.
      ...(columnNotes.length > 0
        ? { columns: `synthesized from each entity's fields; \`forge extend\` moves them: ${columnNotes.join('; ')}` }
        : {}),
      // The routes the request stated and the product actually answers at. A View's id is
      // one ascii segment, so a declared `/report/reserve` would otherwise be flattened to
      // `/report-reserve` with nothing said; both halves are reported because both are
      // things the author asked for and cannot see from the payload alone.
      ...(declaredRoutes > 0
        ? { viewRoutes: `${honouredRoutes} of ${declaredRoutes} declared \`route\`/\`path\` values answered verbatim` }
        : {}),
      // A default path another View's declared `route` took. The list still exists and the
      // navigation follows it, but its address is no longer `/<id>` — the one thing an author
      // (or a reviewer typing the URL) assumes about it. Measured on a legal-case console: a
      // Detail declared `route: "/cases"`, the `cases` list answered at `/cases-2`, and every
      // static gate stayed green while `/cases` opened the detail page.
      ...(routesShifted.length > 0
        ? {
          WARNING_DEFAULT_ROUTES_SHIFTED: {
            what: routesShifted.length + ' View(s) lost their default `/<id>` path to another View\'s declared `route` '
              + 'and answer at a suffixed path instead. Navigation follows; a typed `/<id>` opens the other View.',
            routes: routesShifted.map(entry => entry.id + ' → `' + entry.path + '`'
              + (entry.takenBy ? ' (`/' + entry.id + '` is declared by ' + entry.takenBy + ')' : '')),
            decide: 'Give the declaring View a path that is not another View\'s id, or drop its `route` — '
              + 'a Detail is served at `/<its-id>/:record` without one.',
          },
        }
        : {}),
      ...(routeRefusals.length > 0
        ? {
          WARNING_ROUTES_REFUSED: {
            what: `${routeRefusals.length} View(s) declared a \`route\` that cannot be a path, so each `
              + 'answers at `/<id>` instead. The product works; the URL is not the one the request stated.',
            routes: routeRefusals.map(entry => `${entry.id}: \`${entry.route}\` ${entry.why}`),
          },
        }
        : {}),
      // And the column each keyed Detail route addresses a record by. Reported next to the
      // routes because they are one decision: `/memorial` plus `slug` is the whole of
      // 「每个逝者一个独立 URL，形如 `/memorial/joao-batista-da-silva`」, and honouring the
      // first half while dropping the second gives `/memorial/:record`.
      ...(declaredRouteParams > 0
        ? {
          viewRouteParams: `${honouredRouteParams} of ${declaredRouteParams} declared \`routeParam\` `
            + 'values address records by that column',
        }
        : {}),
      ...(routeParamRefusals.length > 0
        ? {
          WARNING_ROUTE_PARAMS_REFUSED: {
            what: `${routeParamRefusals.length} View(s) declared a \`routeParam\` that cannot address a `
              + 'record, so each keeps `<path>/:record` and resolves the segment by scanning every '
              + 'string field. The product works; the URL names `record` rather than the column the '
              + 'request stated, and the scan can open a different record than the address named.',
            routeParams: routeParamRefusals.map(entry => `${entry.id}: \`${entry.routeParam}\` ${entry.why}`),
          },
        }
        : {}),
      ...(navigationNotes.length > 0
        ? { navigation: `given as view ids; labelled from each View: ${navigationNotes.join(', ')}` }
        : {}),
      // Said out loud, because the id is what the generated `contract.ts` and the browser
      // pass both address the entry by, and the author never wrote it.
      ...(contractNotes.length > 0 ? { ids: `synthesized: ${contractNotes.join(', ')}` } : {}),
    },
    ...(digestLabels.length > 0
      ? {
        WARNING_COLUMN_DIGEST_LABELS: {
          detail: `${digestLabels.length} field label(s) were a \`forge data\` column digest `
            + '(`<name> <TYPE> <filled>/<rows> <distinct>u`) rather than a name. The digest tail '
            + 'has been stripped and the column name kept — nothing else about the payload '
            + 'changed. Left as it was, every table header, form row, detail page and CSV export '
            + 'in the product would print it: 「购买日期 STRING 105/105 60U」, with the header\'s '
            + 'own uppercase styling making `60u` read as `60U`.',
          fix: 'Read column *names* off each file\'s `headers[]` in `forge/data-profile.json`, '
            + 'which carries the names alone — or off `columnDigests[]`, where the name is what '
            + 'comes before the type, or off `nocode brief`\'s own `columns[]`.',
          labels: digestLabels,
        },
      }
      : {}),
    ...(buckets.length > 0
      ? {
        WARNING_BUCKET_ENTITIES: {
          detail: `${buckets.length} entity(ies) carry mostly numbered placeholder fields, so `
            + 'they read as a bucket rather than as a business record. Over the 416 shipped packs '
            + '— 1,453 entities, 11,198 fields — not one field is named this way.',
          entities: buckets,
          why: 'This is the shape an attachment folded into generic records produces. Measured on '
            + 'one 24-file archive: an entity per ledger shipped 35 destinations named 雪糕采购 / '
            + '礼盒库存 / 团建费用 / 心愿单; the same archive folded into 3 buckets shipped 17, with '
            + '原始字段1 printed as a column heading. The rows import either way and every gate '
            + 'passes either way — what changes is whether the navigation names the business.',
          decide: 'Give each ledger the attachment keeps separate its own entity, with the '
            + 'columns that file actually has. Where a source column genuinely has no header '
            + '(`brief` reports those under `unnamedColumns`), one or two numbered fields on an '
            + 'entity is the honest answer and this does not report it — it reports an entity '
            + 'that is mostly them.',
        },
      }
      : {}),
    ...(placeholderLabels.length > 0
      ? {
        WARNING_PLACEHOLDER_FIELD_LABELS: {
          detail: 'these fields\' own `label` reads as an instruction to fill something in, '
            + 'not as the name of what the field holds -- a form\'s placeholder text or a '
            + 'button caption scraped off an existing screen and carried straight through as '
            + 'the field\'s name, rather than authored. Rendered as a column header or a '
            + '`FieldPair` label it reads exactly as scraped ("请选择月份" atop a column of '
            + 'months, "请输入企业ID" atop a column of ids). Rename the field to what it '
            + 'holds; the scraped text still has a home as the input\'s `placeholder`, once '
            + 'the field has a real label.',
          fields: placeholderLabels,
        },
      }
      : {}),
    // The four a later stage is certain to object to, said while the payload is still the
    // only thing that has to change. `blocks` stops a scaffold; `degrades` costs a gate
    // warning or a thin page. Both are advisory here on purpose -- see `predictableRefusals`.
    ...(predictableRefusalsReport
      ? { WARNING_PREDICTABLE_REFUSALS: predictableRefusalsReport }
      : {}),
    // The validation rules that compiled into a server-side refusal, echoed the same way
    // `integrityByDeclaration` echoes a `rollup.where`: these two keys do nothing unless
    // written, so a written one is read back once. A rule the author declared and cannot
    // find here did not compile.
    ...((refusals.enforcedValidations ?? []).length > 0
      ? {
        enforcedValidations: {
          rules: refusals.enforcedValidations,
          note: `${refusals.enforcedValidations.length} 条 \`validation\` 规则带了可执行的 `
            + '`effect`,已编译成服务端检查:违反它的写入被 400/409 挡下,带上规则自己的 '
            + '`message`,不进表。',
          decide: '不需要做什么。这一段是给作者看的回执,不是一条警告 —— 声明了 `effect` '
            + '却不在这张表里的规则,是没编译进来的那条。',
        },
      }
      : {}),
    ...(() => {
      const direction = interfaceDirectionLoss(
        appDefinition.app.locale ?? null, interfaceLanguages,
      );
      if (!direction) return {};
      return {
        WARNING_INTERFACE_DIRECTION: {
          detail: `the request names ${direction.requested.join('、')} as an interface `
            + `language, and this payload ships \`${direction.shipping}\`. Direction follows `
            + 'the declared locale and nothing else: `main.tsx` sets '
            + '`documentElement.dir` from `CONTRACT.locale`, so this product renders '
            + '`dir="ltr"` — including every Arabic string in its own labels, which is a '
            + 'right-to-left run laid out inside a left-to-right document. Nothing '
            + 'downstream reports it: the contract agrees with itself, and the '
            + '`document-language` gate asks whether the document follows the contract, '
            + 'which it does.',
          requested: direction.requested,
          shipping: direction.shipping,
          decide: `Two answers and they are different products. Declare \`"locale": `
            + `"${direction.requested[0]}"\` and the whole console flips — direction, `
            + 'layout mirroring, spellcheck, the browser\'s own validation bubbles — and '
            + 'every label, option and state value then has to be written in that language, '
            + 'because the locale is what the product speaks rather than a flag beside it. '
            + `Or keep \`${direction.shipping}\` because the console really is for readers `
            + 'of that language, and **say so in the handover**: this product records the '
            + 'other language\'s content, it does not present its interface in it. What is '
            + 'not an answer is putting the second language inside the labels — a delivered '
            + 'laboratory console did that and was scored 「阿拉伯语缺少 RTL、lang 和真正的'
            + '语言切换」, over a product whose every column heading carried Arabic in a '
            + 'left-to-right page.',
          note: 'There is one locale per product. A runtime language switch is not something '
            + 'this flow builds, so a request asking for a bilingual *interface* is asking '
            + 'for something the answer above cannot fully give it — the cheapest moment to '
            + 'say that is now, not at acceptance.',
        },
      };
    })(),
    ...(() => {
      const named = tenantNamedRelations(payload);
      if (named.length === 0) return {};
      return {
        WARNING_TENANT_NAMED_RELATION: {
          detail: `${named.length} relation column(s) are named \`tenant\` / \`tenantId\` (${named.join(', ')}). `
            + 'That name is the runtime\'s scope column: `record.tenant == user.tenantId` reads the '
            + 'row\'s tenant stamp, and a create by a test persona writes the persona\'s synthetic '
            + 'tenant (`demo-tenant-…`) into it — a value the related entity has no row for, so the '
            + 'write answers `reference is unavailable` in the browser while the same call passes '
            + 'in vitest. Measured on a payment platform whose creditor column was called `tenant`.',
          fields: named,
          decide: 'Name the relation after the business object it points at (`creditore`, `merchant`, '
            + '`account`, `company`) and keep `tenant` / `tenantId` for the scope dimension only. '
            + 'If rows have to be isolated per tenant, the scope dimension is a **plain `text` column '
            + 'named `tenant`** (not required, no options) beside the renamed relation: the seeder '
            + 'stamps it, `record.tenant == user.tenantId` reads it, and `fixtures --review` can set '
            + 'it to the same value the relation names. Proceeding with the relation as-is is not a '
            + 'decision this warning can absorb: measured on a multi-tenant donation CRM, the first '
            + '`verify` failed `product-tests` with `tenant: reference is unavailable`, and the '
            + 'rename then cost a `redomain` plus re-authoring every reviewed seed value.',
        },
      };
    })(),
    ...(() => {
      const unreachable = defaultRoleUnreachable(roles, navigation, views);
      if (unreachable.length === 0) return {};
      return {
        WARNING_DEFAULT_ROLE_UNREACHABLE: {
          detail: `the product opens as \`${roles.defaultRole}\`, and ${unreachable.length} of `
            + `${navigation.length} navigation entries scope themselves to other roles while this `
            + 'one holds `read` on what those pages show. It will not see them in the navigation '
            + 'and a deep link answers with the refusal — the pages are in the contract and out of '
            + 'the product.',
          views: unreachable,
          decide: `Add \`${roles.defaultRole}\` to those entries' \`roles\` (or drop \`roles\` from `
            + 'the entry, which lets each role\'s own grants decide), or withhold the `read` grant '
            + 'if this role genuinely should not have those pages. Either declaration may be the '
            + 'right one; they cannot both stand.',
        },
      };
    })(),
    ...(collisions.length > 0
      ? {
        WARNING_DUPLICATE_SURFACES: {
          detail: 'these Views share a domain signature, so the browser pass will report each '
            + 'group after the first as `did not produce a distinct domain result`. Give them '
            + 'distinct `columns`, a `stateField`, or their own declared `query`.',
          groups: collisions,
        },
      }
      : {}),
    // Said plainly because a domain with no lifecycle is the thing the fallback this
    // replaces was criticised for. It is a legitimate answer for a product that only
    // presents content, and a defect for one that has to progress records.
    ...(lifecycles.length === 0
      ? {
        WARNING: 'no state machine in this domain. If the product has to progress '
          + 'business records rather than only hold them, the lifecycle is missing, '
          + 'and adding it later means `forge extend` plus a rescaffold.',
      }
      : {}),
    prompt: String(prompt ?? '').trim().length,
  };
}
