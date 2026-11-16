// The business half of judging: `verify`'s observations in, findings and a score out.
// No browser, no I/O, no clock — the same split `visual-score.mjs` keeps, and for the
// same reason: a recorded observation is a JSON file a person can re-grade, and a grader
// that reaches for the disk cannot be re-run against one.
//
// ## What this scores, and what it deliberately does not
//
// `nocode verify --browser` is the instrument for "does this product work": it clicks
// every action under every role and costs minutes. This one never clicks. It grades what
// the compiled product *states* about itself — which entities the request asked for and
// got a surface, which roles can reach what they are granted, whether the rows on those
// pages support them — and it is honest about the fact that a button it never pressed is
// a button it cannot vouch for.
//
// Visual quality is a property of a page standing still, so a still-page pass can grade
// it completely. Business correctness is not, so this pass grades the half that is
// static and names the other half rather than implying it passed.
//
// ## Why the corpus audit is not in here
//
// The obvious design was to weight `corpus-audit.mjs`'s thirteen P0/P1/P2 rules, which
// already carry severities and an owner. Measured on three delivered products first —
// 农业巡检 (7 views/9 entities), 社区诊所 (12/3), 便利店台账 (4/13) — and it does not
// survive contact:
//
//   product   findings   on entities the request named
//   agri      6          0
//   clinic    0          0
//   retail    21         0
//
// Every one of the 27 findings sits on a `pack-supplement` entity — one the industry
// pack carried and the request never mentioned. That is not a defect the product could
// fix: `corpus-audit` itself records that a `contract`-owned finding means "the pack's
// own scope decided it, and the renderer's honest answer is to draw what it was given",
// and prompt-scope pruning has already guaranteed that what the request *did* ask for
// has a surface. A dimension that reads 0 on every product is not a dimension.
//
// So the rules stay where they are — a corpus instrument, reported by `insight` below
// rather than scored — and the weight went to the four axes that measurably differ
// between products. Each threshold below names the spread it was set against.

// 「这一列是读时算出来的」只有一处定义，`fixture-quality.mjs` 读的是同一处。
import { columnNamedIn, derivedColumns, noteIsDerivedColumn } from './derived-columns.mjs';

// --- thresholds -------------------------------------------------------------------
// Named rather than inlined so a test can import them, and so changing one is a diff
// somebody reads.
export const THRESHOLDS = {
  // The share of a role's *granted* navigation destinations it can actually reach.
  //
  // Measured on six delivered products, worst role in each: 1.00 (物流调度 admin 23/23),
  // 0.71 (农业巡检 auditor 12/17), 0.67 (精品酒店 visitor 4/6), 0.59 (社区诊所 13/22),
  // 0.50 (便利店 auditor 2/4), 0.20 (招聘管理 employee 1/5). The failure is always the
  // same shape — a role holds a read grant for a destination the navigation never offers
  // it — and `navigation-scope-vs-grants-drift` is the upstream story.
  //
  // Six rather than three because three was not enough to answer the question this
  // dimension has to survive. `capabilityGaps`'s `unsurfaced` is reported and not scored
  // precisely because it fires on 953 of the corpus's 1,144 maintained entities, and a
  // measurement that fires on everything is a constant wearing a measurement's clothes.
  // The first three products all had a gap here, which is the same shape. The fourth,
  // fifth and sixth settled it: 物流调度 reaches 23/23 on every one of its five roles, so
  // a clean product is reachable, and the spread is 0.20–1.00 rather than a floor
  // everything sits on. This is a measurement.
  //
  // `major` sits above the best *imperfect* product so the dimension is not satisfied by
  // the status quo; `blocker` at half.
  roleReachMajor: 0.8,
  roleReachBlocker: 0.5,
  // A column the surface declares that no seeded record fills. One is a fact about the
  // data; a page whose declared columns are mostly empty is a page that reads as broken.
  // Spread: 2, 1, 0 notes. Scored per column, so the threshold is the count at which it
  // stops being incidental.
  emptyColumnMinor: 1,
  emptyColumnMajor: 3,
};

// Same shape and same numbers as `visual-score.mjs`. Two graders in one product that
// disagree about what a `major` costs make their two scores incomparable, and the first
// question anyone asks is "is 82 here worse than 82 there".
const WEIGHTS = { blocker: 25, major: 10, minor: 3 };

// Which findings a score is not allowed to absorb. The average is the point of an
// aggregate and also its blind spot — a product can carry one fact that makes the number
// meaningless, and these are those facts.
//
// `buildFailed` and `typecheckFailed`: a product that does not compile has no business
// score, it has a build error. `requestUnfulfilled`: the request named a surface shape
// by name and the product does not contain one — no amount of the rest answers it.
// `roleLocked`: a role that can reach under half of what it is granted is not a persona
// the product can be reviewed under, and every other number was measured under a role
// that could.
const DISQUALIFYING = new Set([
  'buildFailed', 'typecheckFailed', 'requestUnfulfilled', 'roleLocked',
  'requestCapabilityMissing', 'authorizationGuardMissing',
  'requestOutcomeMissing', 'requestSemanticRepairable', 'requestSemanticRepairNeeded',
  'requestSemanticBlocked',
]);

export function disqualifyingFindings(findings = []) {
  return findings.filter(item => DISQUALIFYING.has(item.rule));
}

/**
 * Every role's granted-vs-reachable ratio, from the `navigation-access` gate's own line.
 *
 * Parsed rather than recomputed. That gate already resolves grants against the compiled
 * navigation — the one place in the flow that knows both — and a second implementation
 * here would be a second answer to the same question, which is how the mapper and the
 * audit came to disagree about a View's kind.
 */
export function roleReach(detail) {
  const roles = [];
  // `admin 17/17`, and the default role's own clause names it a sentence earlier:
  // `默认角色 operator 可达 17/17 个导航目的地`.
  //
  // 分母不是斜杠后面那个数。`navigation-access` 的 `table()` 印的是 `reach/total` ——
  // **全部**导航目的地,不是这个角色被授权的那些 —— 而被授权却进不去的量是它后面括号里的
  // 「有权却进不去 N」,不为零才印。所以 granted = reach + N。
  //
  // 读成 `reach/total` 的代价实测过:38 实体的酒店后台里 8 个角色的授权范围各不相同、每个
  // 角色都走得到它有 read 的每一页(8 个括号一个都没印),而这条规则把其中 7 个判成 blocker
  // ——它量的是「这个角色被授权的页面少」,那是契约的角色设计,不是产品的接线。同一份产物
  // `navigation-access` 判 pass,两个读者对着同一句话给出相反的结论。
  const pattern = /([A-Za-z_][\w-]*)\s+(\d+)\/(\d+)(?:\s*（有权却进不去\s*(\d+)）)?/gu;
  for (const match of String(detail ?? '').matchAll(pattern)) {
    const [, role, reached, , blocked] = match;
    const reach = Number(reached);
    const total = reach + Number(blocked ?? 0);
    if (total > 0) roles.push({ role, reached: reach, granted: total, ratio: reach / total });
  }
  // One row per role: the default-role clause names the same role again a few words on,
  // and counting it twice would let a product with one healthy role outvote its own gaps.
  const seen = new Map();
  for (const entry of roles) {
    const prior = seen.get(entry.role);
    if (!prior || entry.ratio < prior.ratio) seen.set(entry.role, entry);
  }
  return [...seen.values()];
}

// What the run has to do about the one finding that disqualifies more deliveries than
// every other rule combined.
//
// `requestSemanticRepairNeeded` fires whenever `semanticProof.needsAi > 0`, and until this
// existed it said a number and nothing else: «8 request-owned requirement(s) still need
// semantic repair». Which eight, why, and what clears them were all on disk in
// `.manus/semantic-proof.json`, which the finding did not name — while `unscored` a few
// lines below spends a paragraph explaining a set of columns that are *not* a problem.
// `receipt-prober.mjs` measured the cost of the silence: 72 of 72 `judge --business` calls
// disqualified, this rule the only common cause, ~685s of model `repair` round each.
//
// The split is the half a reader cannot derive. Some of these rows want a *contract*
// change and are what `nocode repair` is for; the rest want a runtime *receipt*, and no
// amount of model output produces one — `nocode evidence` (and the deterministic prober
// behind it) is the only thing that banks a receipt, so a repair round spent on one of
// those rows is a round bought and thrown away. The reason string has always said which
// kind each row is. Nothing was reading it.
const RECEIPT_REASON = /evidence|receipt|atomicity/iu;

function unprovenDetail(rows) {
  const unproven = (rows ?? []).filter(row => (row?.proofState ?? row?.state) === 'needs-ai');
  if (unproven.length === 0) return {};
  const read = row => ({
    id: row.id,
    family: row.proofFamily ?? row.family ?? null,
    reason: row.proofReason ?? row.reason ?? null,
    // Enough of the sentence to recognise which requirement this is, not the whole request
    // pasted back: the packet `nocode repair` writes is where the full text belongs.
    text: String(row.text ?? '').slice(0, 140),
  });
  const named = unproven.map(read);
  const wantsReceipt = named.filter(row => RECEIPT_REASON.test(row.reason ?? ''));
  const wantsContract = named.filter(row => !RECEIPT_REASON.test(row.reason ?? ''));
  const byFamily = {};
  for (const row of named) {
    const family = row.family ?? 'unclassified';
    byFamily[family] = (byFamily[family] ?? 0) + 1;
  }
  const reasons = list => [...new Set(list.map(row => row.reason).filter(Boolean))].join('; ');
  const decide = [];
  if (wantsContract.length > 0) {
    decide.push(`${wantsContract.length} row(s) have no contract to point at (${reasons(wantsContract)}). `
      + 'Those are the ones `nocode repair <root>` is for: it writes a bounded packet, you answer it, '
      + '`nocode repair <root> --stdin` compiles the answer, and it stops after two rounds.');
  }
  if (wantsReceipt.length > 0) {
    decide.push(`${wantsReceipt.length} row(s) are waiting on a runtime receipt rather than on a contract `
      + `(${reasons(wantsReceipt)}). A repair round cannot clear these — AI output is never evidence. `
      + '`nocode evidence` binds a requirement-owned test and its receipts; an authorization row needs '
      + 'both halves, `allowed` *and* `denied`, because an entity everyone may read and one that is '
      + 'correctly restricted look identical with only the first.');
  }
  decide.push('The full rows, with the contract keys each was checked against, are in '
    + '`.manus/semantic-proof.json` — `requirements.semanticProofPath` below.');
  return { byFamily, unproven: named, decide: decide.join(' ') };
}

// 「验证不过去就记着，别死等」——这一段是那句话的执行体。
//
// `judge --business` 只要 `needsAi > 0` 就 disqualified，而这条 finding 从来只说下一步怎么修，
// 不说什么时候不该再修。实测两次会话的代价一模一样：产品早已 verify 全绿、smoke 全绿、真数据入库，
// 却在这一条上各磨了半小时以上 —— 一次买了一轮 30 分钟被杀的 smoke（零产出），一次为了凑一张回执
// 给「流程模板」加了「生效日期不得晚于当天」的拒绝规则，把一个正确的业务动作改成了 400。
// 两次都不是产品有毛病，是**这一条没有出口**。
//
// 出口的判据是「剩下的拦路项是否全都只是没证明」：`requestSemanticRepairNeeded` 一条不代表产品坏了，
// 它代表这一轮没能为某句需求取到运行时证据；而 `typecheckFailed` / `requestUnfulfilled` /
// `capabilityUnbuilt` 那些代表产品真的缺东西，那种绝不能靠一句说明交付过去。
// 所以：**只有当每一条 disqualifying 都是这一条时**，这里才给出「带说明交付」的立场；
// 只要混进任何一条讲产品本身的，立场就还是 blocked-on-the-product。
//
// 什么时候从「再修一轮」翻成「现在就交」：墙钟。`verify` 自己带 `budget`
// （`targetMs` / `elapsedMs`），target 是 SKILL.md 那 15 分钟。没超 target 时买一轮 `repair`
// 或 `evidence` 是划算的，这里说「值得再修一轮」；超了就 `stopNow`，因为再修的期望收益已经
// 低于让用户再等一小时的代价 —— 用户等的是产品，不是一张回执。
const PRODUCT_IS_SOUND_EXCEPT = new Set(['requestSemanticRepairNeeded']);

export function deliveryStance({ disqualifying = [], unproven = [], budget = null } = {}) {
  if (disqualifying.length === 0) return null;
  const onlyUnproven = disqualifying.every(row => PRODUCT_IS_SOUND_EXCEPT.has(row?.rule));
  const target = Number(budget?.targetMs);
  const elapsed = Number(budget?.elapsedMs);
  const over = Number.isFinite(target) && Number.isFinite(elapsed) && elapsed > target;
  const minutes = value => `${Math.round(value / 60_000)}m`;
  if (!onlyUnproven) {
    return {
      stance: 'blocked-on-the-product',
      stopNow: false,
      why: 'at least one disqualifying finding is about the product rather than about proof: '
        + `${disqualifying.filter(row => !PRODUCT_IS_SOUND_EXCEPT.has(row?.rule)).map(row => row.rule).join(', ')}. `
        + 'A sentence in the hand-over does not close these; the product has to change.',
    };
  }
  // 每一行都带上「说什么」的原料:需求自己的话 + 它为什么没被证明。措辞留给这一轮 ——
  // 产品说什么语言,这几句就得说什么语言,而那是 `locale` 知道、这个纯函数不知道的事。
  const disclose = unproven.map(row => ({
    requirement: row.text,
    unproven: row.reason,
    means: RECEIPT_REASON.test(row.reason ?? '')
      ? 'built and reachable, but this run banked no runtime receipt for it'
      : 'the request states a rule this contract has no executable form of',
  }));
  return {
    stance: 'deliverable-with-disclosure',
    stopNow: over,
    why: over
      ? `every remaining disqualifier is an unproven requirement rather than a defect, and the run is `
        + `${minutes(elapsed - target)} past its ${minutes(target)} target`
      : 'every remaining disqualifier is an unproven requirement rather than a defect, and the run is '
        + 'still inside its wall-clock target',
    disclose,
    next: over
      ? 'Hand the product over now, and say the `disclose` rows out loud in the product\'s own '
        + 'language — what was built, and what this run did not prove about it. Do not buy another '
        + '`repair` / `evidence` / `smoke` lap: the gates above are already green, the number below '
        + 'does not move without a receipt, and every further lap is wall clock the reader spends '
        + 'waiting for a product that is already finished. Raising `smoke --max` in particular buys '
        + 'nothing here — the authorization, door and invariant probes run once from the ledger, '
        + 'not once per flow.'
      : 'One lap is still affordable: `nocode repair <root>` for the rows with no contract to point '
        + 'at, `nocode evidence <root>` for the rows waiting on a receipt. Past the target, stop and '
        + 'hand over with the `disclose` rows instead.',
  };
}

/**
 * Grade one verified product.
 *
 * `verdict` is a `nocode verify` result — the observation. Nothing here reads the disk,
 * so a stored `verify` JSON re-grades exactly as the live one did.
 */
export function scoreBusiness(verdict, {
  requestedKinds = null, requirementTrace = null, semanticProof = null, smoke = null,
  contract = null,
  // The needs-ai rows themselves, so the blocker below can name them. Passed in rather
  // than read here: this function touches no disk so a stored `verify` JSON re-grades
  // identically, and that property is worth keeping.
  requirementRows = null,
} = {}) {
  const findings = [];
  const gate = name => (verdict?.results ?? []).find(row => row.gate === name);
  const add = (rule, severity, summary, extra = {}) =>
    findings.push({ rule, severity, summary, ...extra });

  // --- it compiles ----------------------------------------------------------------
  if (gate('typecheck')?.status === 'fail') {
    add('typecheckFailed', 'blocker', 'the product does not typecheck');
  }
  if (gate('build')?.status === 'fail') {
    add('buildFailed', 'blocker', 'the product does not build');
  }

  // --- the request was answered ---------------------------------------------------
  // `surface-kind` is the one gate that reads the request rather than the contract: the
  // request named a page shape (a board, a calendar) and this says whether the product
  // contains one. Its own sentence carries the arithmetic.
  const kinds = gate('surface-kind');
  const named = requestedKinds ?? Number(/点名了\s*(\d+)\s*处/u.exec(kinds?.detail ?? '')?.[1] ?? 0);
  const met = Number(/兑现\s*(\d+)\s*处/u.exec(kinds?.detail ?? '')?.[1] ?? 0);
  if (named > 0 && met < named) {
    add('requestUnfulfilled', 'blocker',
      `the request named ${named} page shape(s) and the product contains ${met}`,
      { named, met });
  }
  if (Number(requirementTrace?.blocked ?? 0) > 0) {
    add('requestOutcomeMissing', 'blocker',
      `${requirementTrace.blocked} requested capability outcome(s) are not executable`,
      { blocked: requirementTrace.blocked });
  }
  if (Number(semanticProof?.needsAi ?? 0) > 0) {
    add('requestSemanticRepairNeeded', 'blocker',
      `${semanticProof.needsAi} request-owned requirement(s) still need semantic repair`,
      { needsAi: semanticProof.needsAi, ...unprovenDetail(requirementRows) });
  }
  if (Number(semanticProof?.repairable ?? 0) > 0) {
    add('requestSemanticRepairable', 'blocker',
      `${semanticProof.repairable} deterministic semantic repair(s) have not been applied`,
      { repairable: semanticProof.repairable });
  }
  if (Number(semanticProof?.blocked ?? 0) > 0) {
    add('requestSemanticBlocked', 'blocker',
      `${semanticProof.blocked} request-owned requirement(s) cannot be proved by this build`,
      { blocked: semanticProof.blocked });
  }

  // `verify` has already joined contract facts to the brief's provenance. Only gaps the
  // request owns are requirements; pack supplements remain optional product vocabulary.
  const capabilities = verdict?.capabilities ?? {};
  for (const entry of capabilities.unbuilt ?? []) {
    add('requestCapabilityMissing', 'blocker',
      `${entry.label ?? entry.entity ?? 'a request-owned entity'} has no rendered surface`,
      { kind: 'unbuilt', ...entry });
  }
  for (const kind of ['unsurfaced', 'undrawable']) {
    for (const entry of capabilities[kind] ?? []) {
      if (entry?.provenance !== 'prompt') continue;
      add('requestCapabilityMissing', 'blocker',
        `a request-owned ${kind} capability cannot be exercised`,
        { kind, ...entry });
    }
  }
  for (const entry of capabilities.unguarded ?? []) {
    add('authorizationGuardMissing', 'blocker',
      `${entry.file ?? 'a hand-authored page'} is missing authorization enforcement`,
      { kind: 'unguarded', ...entry });
  }

  // --- every role can use what it holds -------------------------------------------
  const reach = roleReach(gate('navigation-access')?.detail);
  for (const entry of reach) {
    // `<=`, not `<`. A role that reaches exactly half is the 便利店 auditor at 2/4, and
    // "half the destinations you hold a grant for are not offered to you" is not a
    // quantity a product average may absorb — that persona cannot be reviewed under.
    // The boundary matters here in a way it does not at 0.8: the counts are small, so
    // exact halves are common rather than a rounding artefact.
    if (entry.ratio <= THRESHOLDS.roleReachBlocker) {
      add('roleLocked', 'blocker',
        `${entry.role} reaches ${entry.reached}/${entry.granted} of the destinations it is granted`,
        entry);
    } else if (entry.ratio < THRESHOLDS.roleReachMajor) {
      add('roleUnderReached', 'major',
        `${entry.role} reaches ${entry.reached}/${entry.granted} of the destinations it is granted`,
        entry);
    }
  }

  // --- the rows support the pages -------------------------------------------------
  // A column the server computes on every read is not a column the seed was supposed to
  // fill, and this dimension used to count it as one.
  //
  // Measured on a delivered internal console: 17 notes, and **17/17 were `derived`** —
  // `categoryTotal`, `remainingStock`, `versionCount` — every one of them printing a value
  // on the page (¥72,727,272.00 / 9,089 / 1) while `manus_records.data` holds `null` for it,
  // because `rollup-fields.ts` and `formula-fields.ts` evaluate on read and store nothing.
  // That was this gate's only `major`, so a product whose numbers were all correct was
  // reported as 17 empty headings.
  //
  // The cost is not the noise. The note's own repair — 「`--review` is the pass that writes
  // it」 — is advice to seed a static number into a column the server recomputes: from then
  // on the page shows a figure that no longer follows the data. Reporting a correct product
  // as broken *and* naming the defect as its repair is worse than saying nothing.
  //
  // Exempted from *this* count, not from judgement. Whether a `formula` computes the right
  // arithmetic and whether a `rollup` points at the right host are real defects and are
  // caught where the declaration is readable: `derive`'s `derived-field-nothing-writes`
  // refuses a `derived` column nothing writes, `formula-fields.ts`'s own parser answers an
  // unreadable expression with `null` rather than a number, and the plain columns below are
  // still counted one by one. The only sentence retracted here is 「the seed should have
  // filled this」.
  //
  // `contract` rather than a re-read of the disk: this function grades an observation and
  // stays pure, so a stored `verify` JSON re-grades identically. Absent it the count is
  // exactly what it was — a judge that silently exempts everything when it cannot see the
  // declarations is the other half of this same defect.
  const derived = derivedColumns(contract);
  const columnNotes = (gate('fixtures')?.notes ?? [])
    .filter(note => /column no record fills|列/u.test(String(note?.what ?? '')));
  const computedNotes = columnNotes.filter(note => noteIsDerivedColumn(note, derived));
  const empty = columnNotes.length - computedNotes.length;
  if (empty >= THRESHOLDS.emptyColumnMajor) {
    add('emptyColumns', 'major', `${empty} declared columns are empty on every seeded record`, { empty });
  } else if (empty >= THRESHOLDS.emptyColumnMinor) {
    add('emptyColumns', 'minor', `${empty} declared column(s) are empty on every seeded record`, { empty });
  }
  // A row-scoped read grant whose rows say they belong to somebody else: the persona the
  // reviewer switches to sees records it should not, so the authorization story the
  // product tells cannot be checked by looking at it.
  if (gate('row-visibility')?.status === 'warn') {
    add('rowScopeUnproven', 'major',
      'a row-scoped read grant returns rows the record itself attributes to another owner',
      { detail: gate('row-visibility')?.detail });
  }

  const penalty = findings.reduce((sum, item) => sum + (WEIGHTS[item.severity] ?? 0), 0);
  const score = Math.max(0, 100 - penalty);
  const disqualifying = disqualifyingFindings(findings);
  const legacyDeclared = String(smoke?.coverage ?? '').match(/of (\d+) contract-declared/u)?.[1];
  return {
    score,
    scoreScope: 'structural-business-gates',
    officialScore: null,
    acceptance: {
      browser: {
        status: smoke?.status ?? 'not-measured',
        checksRun: Number.isFinite(smoke?.ran) ? smoke.ran : null,
        declaredFlows: smoke?.flowCoverage?.declared ?? (legacyDeclared ? Number(legacyDeclared) : null),
        scope: 'sample',
      },
      externalServices: 'not-measured',
      fullPrdAcceptance: 'not-measured',
      note: 'This number grades structural gates. Sampled checks and semantic receipts do not establish complete PRD acceptance or an official benchmark score.',
    },
    // Stated rather than left for a reader to notice: a product carrying a disqualifying
    // finding has a number *and* a reason the number should not be quoted alone.
    verdict: disqualifying.length > 0 ? 'disqualified' : score >= 90 ? 'good' : score >= 70 ? 'fair' : 'poor',
    findings,
    disqualifying,
    // 「还差什么」旁边必须有「那现在该干什么」,否则读到 disqualified 的下一步永远是再修一轮。
    // 见 `deliveryStance` 上面那段:产品本身没毛病、只是没证明时,这里说的是交付,不是再等。
    ...(disqualifying.length > 0
      ? {
        delivery: deliveryStance({
          disqualifying,
          unproven: (requirementRows ?? [])
            .filter(row => (row?.proofState ?? row?.state) === 'needs-ai')
            .map(row => ({
              text: String(row.text ?? '').slice(0, 140),
              reason: row.proofReason ?? row.reason ?? null,
            })),
          budget: verdict?.budget ?? null,
        }),
      }
      : {}),
    roles: reach,
    // Not scored, on purpose — see the note at the top of this file. Carried so the
    // reader can see what was set aside rather than wonder whether it was checked.
    unscored: {
      verbsGrantedButUnsurfaced: (capabilities.unsurfaced ?? [])
        .filter(entry => entry?.provenance !== 'prompt').length,
      // What the empty-column count let through, and why — so a reader can tell an exemption
      // from a blind spot. The 17-note case above is this number reading 17 and `empty`
      // reading 0, which is a different sentence from a gate that reported nothing.
      derivedColumnsNotSeeded: computedNotes.length,
      ...(computedNotes.length > 0
        ? {
          derivedColumns: computedNotes.map(note => ({
            entity: note.entity,
            column: columnNamedIn(note),
            by: derived.get(note.entity)?.get(columnNamedIn(note)) ?? null,
          })),
          derivedNote: 'These columns hold no seeded value because the server computes them on '
            + 'every read — a `rollup` over the rows that point here, a `formula` over this '
            + 'record\'s own columns, a `valueTemplate`, or a workflow step that stamps them. '
            + 'They are absent from `manus_records.data` by design and present on the page, so '
            + 'they are not counted as empty columns. Do not seed them: a static number in a '
            + 'recomputed column stops following the data the moment the next row lands. '
            + 'Whether the arithmetic is *right* is a different question, and `derive`\'s '
            + '`derived-field-nothing-writes` is where a declaration nothing writes is refused.',
        }
        : {}),
      note: 'granted verbs no View declares, and corpus-audit findings on pack-supplement '
        + 'entities, are reported by `verify` and not scored here. Request-owned gaps are '
        + 'disqualifying; optional gaps remain unscored: measured on three '
        + 'delivered products, every such finding sat on an entity the request never named.',
    },
    // The half this pass cannot see, named so a green number is not read as more than it is.
    notMeasured: 'Nothing here was clicked. Whether a button performs its mutation, whether a '
      + 'lifecycle advances and persists, and whether a denied role is actually refused are '
      + '`nocode verify --browser` questions.',
  };
}
