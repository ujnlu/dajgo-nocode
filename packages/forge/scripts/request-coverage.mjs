// What the request asked for that the pack has no room for.
//
// Entities come from the industry pack; the prompt never contributes one. That is
// the design, and it is why an offline corpus of state machines and permissions is
// worth having. Its failure mode is the one nothing was watching: a prompt that
// matches an industry strongly and *also* asks for something that industry does not
// model.
//
// Measured. "农业巡检 ... 另外要有农机设备台账和维修工单，以及农资库存出入库管理，还要
// 补贴申报记录" resolved to `tob/agriculture-inspection` with `status: matched,
// confidence: high`, no `weakMatch`, no preflight blocker, and a scaffold reporting
// 9 entities and 13 views -- not one of them about machinery, inventory or subsidies.
// Four explicit requests vanished and the product shipped looking complete.
//
// The one net that could have caught it is defeated by its own looseness:
// `suggestRequirementContractKeys` scores a requirement against a view by substring
// overlap, and two-character tokens like 管理 or 记录 are enough to clear its
// threshold. The machinery sentence mapped to `view:farm-management, entity:Farm`,
// so `REQUIREMENT_VIEW_GAP` saw a requirement with a home and passed.
//
// So the mapping is not replaced -- it is audited, with a test that asks for the
// request's own distinctive words rather than any word at all.

// Words that carry no domain meaning on their own. A term made only of these is
// not evidence of anything the product must hold.
const GENERIC = new Set([
  '管理', '记录', '系统', '应用', '平台', '功能', '模块', '页面', '数据', '信息',
  '内容', '相关', '以及', '另外', '还要', '需要', '支持', '包括', '一个', '我要',
  '可以', '进行', '实现', '提供', '查看', '添加',
  'management', 'system', 'application', 'platform', 'feature', 'module', 'page',
  'data', 'support', 'include', 'need', 'want',
]);

// Chinese has no spaces, so a run of CJK is not a word. Splitting only on
// punctuation produced `管理田块` and `台账和维修工` -- a verb glued to its object,
// and a noun cut mid-word. Particles, conjunctions and the handful of verbs a
// request uses to introduce a noun are the boundaries that exist.
const SPLIT = new RegExp(
  '[，,、。；;：:（）()「」【】\\s]+'
  + '|以及|还要|另外|并且|同时|或者'
  + '|的|和|与|及|或'
  + '|要有|需要|支持|包括|管理|记录|查看|添加|新增|编辑|删除|进行|实现|提供'
  // Action verbs are boundaries too: "访客*搜索*逝者" is a verb between two nouns,
  // and leaving it joined flagged 逝者 as unmapped in a pack whose entity is
  // literally 逝者.
  + '|搜索|查询|检索|提交|上传|下载|点亮|献花|浏览|申请|审批|发布|分享|统计|登录|导出|导入'
  + '|and |plus |with ',
  'u',
);

// Verbs and quantifiers that survive the split as a prefix, because they are glued
// to the noun rather than separated by one of the boundaries above.
const LEADING = /^(?:我要|一个|做个|做一个|建一个|需|要|有|是|做|建)+/u;

export function requestTerms(prompt) {
  const terms = new Set();
  for (const chunk of String(prompt ?? '').split(SPLIT)) {
    const text = chunk.trim().replace(LEADING, '');
    if (text.length < 2) continue;
    // A domain noun is the whole segment when the segment is short enough to be one.
    // Anything longer is a phrase the split failed to break, and guessing inside it
    // is how `台账和维修工` happened.
    // `[A-Z]{3}` earns its own alternative because the general Latin rule needs four
    // letters, and the words a request uses to name a deliverable format are three:
    // `PDF`, `CSV`, `XLS`, plus `API`, `SMS`, `ERP`. A PRD demanding `导出 Excel 和 PDF`
    // had `PDF` dropped here before coverage ever saw it. Restricted to all-caps and to a
    // run of exactly three so it admits acronyms and not `and`/`the`/`for`; a longer or
    // mixed-case token falls through to the general rule as it always did (`PDFs`, `HTTP`).
    for (const match of text.matchAll(/[一-鿿]{2,8}|[A-Z]{3}(?![A-Za-z])|[A-Za-z][A-Za-z-]{3,}/gu)) {
      const term = match[0];
      // Eight *characters* is a long Chinese phrase and an ordinary English word. One cap
      // for both meant an English request lost its domain nouns before coverage ever ran:
      // `dashboard` (9), `inventory` (9), `warehouse` (9), `scheduling` (10) were each
      // dropped here, silently, which is the same class of miss as the two below — a rule
      // written for one script and applied to the other.
      //
      // The Latin bound is deliberately loose rather than tuned. Its job is only to reject
      // a run that is not a word at all (a hash, a base64 fragment); the CJK cap is the one
      // doing real work, because there the length *is* the signal that the split failed.
      const cjkMatch = /[一-鿿]/u.test(term);
      if (term.length > (cjkMatch ? 8 : 24)) continue;
      // A CJK window with more CJK still behind it is a cut, not a word.
      //
      // `{2,8}` is greedy and `matchAll` resumes after what it took, so a nine-character
      // unsplit phrase yields its first eight characters as a "term". Reported from a real
      // Siemens-dealer PRD: the request said `交付前一周自动提醒` and the gap report handed
      // it back `交付前一周自动提` — a word nobody wrote, reading as a corrupt download
      // rather than as a finding. `西门子代理商销售跟踪系统` did the same, yielding
      // `西门子代理商销售` beside a perfectly good `跟踪系统`.
      //
      // The rule this restores is the one the comment above already states: anything longer
      // than a noun is a phrase the split failed to break, and guessing inside it is how
      // `台账和维修工` happened. The `term.length > 8` guard was meant to be that rule and
      // was dead code for CJK — the regex had already capped the match at eight, so only
      // the unbounded Latin alternative could ever reach it.
      //
      // Dropping the *cut window* rather than the whole run is what keeps `跟踪系统`: it is
      // matched on its own pass, with nothing but punctuation behind it. Capping the regex
      // at `{2,}` and letting the length guard fire would have taken it too.
      if (cjkMatch && /^[一-鿿]/u.test(text.slice(match.index + term.length))) continue;
      if (!GENERIC.has(term.toLowerCase())) terms.add(term);
    }
  }
  return [...terms];
}

// The vocabulary the pack can answer with: every entity name, label and recorded
// keyword, and every view id and title.
export function packVocabulary(bundle) {
  const words = [];
  for (const entity of bundle?.entities ?? []) {
    words.push(entity.name, entity.label, ...(entity.keywords ?? []));
    for (const field of entity.fields ?? []) words.push(field.name, field.label);
  }
  for (const view of bundle?.views ?? []) words.push(view.id, view.title);
  // Roles answer a request for 角色权限 as surely as an entity answers one for 田块.
  for (const role of bundle?.roles ?? []) words.push(role.id, role.label);
  for (const action of bundle?.actions ?? []) words.push(action.label);
  return words.filter(Boolean).map(word => String(word).toLowerCase()).join(' ');
}

// A term is covered when the pack's vocabulary contains it, or contains a
// substantial piece of it. `农机设备台账` is not covered by `农场`; `病虫害观察` is
// covered by the `PestObservation` label 病虫害观察.
export function coverage(prompt, bundle) {
  const vocabulary = packVocabulary(bundle);
  const covered = [];
  const unmapped = [];
  for (const term of requestTerms(prompt)) {
    const needle = term.toLowerCase();
    // Whole term, or a 3+ character sub-run of it for compounds like 无人机航线.
    // Sub-runs of 3 and 2 characters for compounds. Two is as short as a Chinese
    // noun gets (理赔, 角色), and a generic two-character run would match anything,
    // so those are excluded rather than the length being raised.
    // Sub-runs are a *Chinese* rule, and were being applied to Latin terms as well, where
    // two letters mean nothing. Demonstrated on a pack whose entire vocabulary is
    // `sale 销售单 price 金额`: it reported `Excel` as **covered**, because the two-letter
    // sub-run `ce` appears inside `price`. Nothing in that pack exports anything.
    //
    // That is the whole of how a PRD demanding `导出 Excel 和 PDF` produced no REQUEST_GAP
    // while the renderer shipped a CSV download — the silent substitution this file exists
    // to surface, defeated by its own matcher. Latin two-letter runs hit almost any
    // vocabulary blob: `el` is in `label`, `re` in `report`, `at` in `date`.
    //
    // A Latin term now has to match as itself. Substring matching still does the useful
    // work — `dashboard` is covered by a pack's `Dashboards` — and a term that no longer
    // matches becomes a *report*, never a block (see `gapNote` in
    // `no-code/dajgo-nocode/scripts/request-gap.mjs` for why this stays report-only), so a
    // false gap costs a line of output and a false coverage costs the requested feature.
    const cjkTerm = /[一-鿿]/u.test(needle);
    const pieces = cjkTerm && needle.length >= 4
      ? [
        needle,
        ...Array.from({ length: needle.length - 2 }, (_, index) => needle.slice(index, index + 3)),
        ...Array.from({ length: needle.length - 1 }, (_, index) => needle.slice(index, index + 2))
          .filter(piece => !GENERIC.has(piece)),
      ]
      : [needle];
    (pieces.some(piece => vocabulary.includes(piece)) ? covered : unmapped).push(term);
  }
  return { covered, unmapped };
}

// How many terms the printed sentence carries before it hands over to the file.
//
// The list is skimmed for one judgment -- are these interface words or business records
// -- and that judgment is made on the first screenful or not at all. It was printed whole.
// Measured on a 10k-token PRD: 690 terms, ~6.8KB of `、`-joined nouns, in a tool result
// that then sits in the context of every remaining turn of the run; and because the run
// briefed two roots, it was paid twice. Nothing read it. The same block at 40 terms says
// the same thing in a fifteenth of the bytes, and `forge/brief.json` -- which `brief`
// writes before it prints -- still carries all 690 for anyone who wants them.
//
// Same reasoning as `underCovers.candidatesOmitted` beside it, and the same shape of
// answer: name the count, show enough to judge, say where the rest are.
const GAP_TERMS_SHOWN = 40;

// Reported only when there is enough of it to mean something. One stray noun is
// noise; a cluster is a capability the product will not have.
// 同一份请求打在**全部**行业包上的覆盖率中位数 —— 「随便抓一个包能覆盖多少」的基线。
//
// 这个数存在的理由是分母。`requestTerms` 抽出来的东西里有一大截是任何行业包都不可能覆盖
// 的:文档骨架句(`构建一套内部使用`、`主要实体`、`场景`)、产品自己的名字、格式模板
// (`YYYYMM-NNNN`)、受众词(`小企业主`)、被切碎的外语片段。上面那条规则的注释早就点过同一
// 件事(「关闭、筛选、选择…界面与流程词,没有实体模型会覆盖」)。分母被这些项灌大之后,比值
// 就被整体压扁,而**压扁的幅度随请求的写法变**,一个绝对地板因此量的是「这份文档写得多啰嗦」
// 多过「这个包对不对」。
//
// 基线免疫这一点:灌水同时进分子和分母的对照组,倍数不变。标定(98 份真实请求 × 417 个包):
// 匹配包覆盖率中位 20.9%,包群中位 9.0%,倍数中位 2.23x;而一个**错**包的覆盖率约等于包群
// 中位(1.0x) —— 这正是「这个包并不比随便抓一个包更懂这份请求」的字面意思。
export function coverageBaseline(prompt, bundles) {
  const ratios = [];
  for (const bundle of bundles) {
    const { covered, unmapped } = coverage(prompt, bundle);
    const total = covered.length + unmapped.length;
    if (total > 0) ratios.push(covered.length / total);
  }
  if (ratios.length === 0) return null;
  ratios.sort((left, right) => left - right);
  return ratios[Math.floor(ratios.length / 2)];
}

export function requestCoverageProblem(prompt, bundle, { minimum = 2 } = {}) {
  const { covered, unmapped } = coverage(prompt, bundle);
  if (unmapped.length < minimum) return null;
  const shown = unmapped.slice(0, GAP_TERMS_SHOWN);
  const omitted = unmapped.length - shown.length;
  return {
    // Whole, always: `render-brief.mjs` writes the full list into `forge/brief.md` and
    // `brief.json` records this object as it stands. Only the printed sentence is capped.
    unmapped,
    covered: covered.length,
    ...(omitted > 0 ? { termsOmitted: omitted } : {}),
    reason: `${unmapped.length} term(s) in the request have no entity, field or view `
      + 'in this pack, so the product will not hold them: ' + shown.join('、')
      + (omitted > 0
        ? ` … and ${omitted} more, in \`forge/brief.json\` under \`domain.requestGap.unmapped\``
        : ''),
    decide: 'If these are incidental wording, ignore this. If they name things the '
      + 'product must record or act on, the pack cannot express the request — author '
      + 'a local pack that adds them (see `recovery` on a weak match, same mechanism).',
  };
}
