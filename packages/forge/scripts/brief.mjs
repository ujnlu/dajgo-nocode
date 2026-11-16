// Step 4 of the forge contract: one handoff, and the measurement that proves it fits.
//
// The claim this whole design rests on is that everything the AI needs to author a
// product -- every primitive that exists, the entities, and the industry's state
// machines, actions, workflows, rules and roles -- costs a few thousand tokens
// rather than the 10.2M the raw corpus measures. A claim like that should not be asserted
// in a comment, so the brief reports its own size per section and the caller can
// see which section grew.

import { buildMenu } from './component-menu.mjs';
import { COVERAGE_QUESTION, coverageReport } from './reconcile.mjs';
import { buildKnowledgeBrief } from './knowledge-brief.mjs';
import { resolveDomain } from './resolve-domain.mjs';
import { authoringContract } from './authoring-contract.mjs';

function measure(value) {
  const bytes = Buffer.byteLength(JSON.stringify(value));
  return { bytes, estimatedTokens: Math.ceil(bytes / 4) };
}

// 全部离线包在这份请求上的覆盖率中位数。约 417 次 `coverage()` 加一次目录读取,**实测每份
// 简报约 500ms** —— 相对判据要的对照组只能这样得到,它依赖 prompt,预计算不出来。
//
// 读不到就返回 null,由调用方退回绝对地板:这是一个用来**收窄**告警的信号,拿不到它时宁可
// 按老规则多报一点,也不能让整道门哑掉。
async function packPopulationMedian(prompt) {
  try {
    const [{ coverageBaseline }, { precomputedRoot }, { readdir, readFile }, path] = await Promise.all([
      import('./request-coverage.mjs'),
      import('./precompute.mjs'),
      import('node:fs/promises'),
      import('node:path'),
    ]);
    const dir = path.join(precomputedRoot(), 'packs');
    const names = (await readdir(dir)).filter(name => name.endsWith('.json'));
    if (names.length === 0) return null;
    const bundles = [];
    for (const name of names) {
      try { bundles.push(JSON.parse(await readFile(path.join(dir, name), 'utf8'))); } catch { /* 跳过读不动的那一个,不是整组都作废 */ }
    }
    return coverageBaseline(prompt, bundles);
  } catch {
    return null;
  }
}

export async function buildBrief({ prompt, searchHint = '', packId = null, appRoot = null, localPack = null }) {
  const domain = await resolveDomain({ prompt, searchHint, packId, localPack });
  // After scaffold there is a contract on disk that the product is compiled from,
  // and it has already been pruned to the prompt's scope. It wins: a brief that
  // describes twenty-two views the app does not route is worse than either scope.
  if (appRoot) {
    const { entitiesFromContract, navigationFromContract, readShippedContract, viewsFromContract } =
      await import('./shipped-contract.mjs');
    const contract = await readShippedContract(appRoot).catch(() => null);
    if (contract) {
      const promptNamed = new Set(
        domain.entities.filter(entity => entity.provenance === 'prompt').map(entity => entity.name),
      );
      domain.entities = entitiesFromContract(contract, { promptNamed });
      domain.shippedViews = viewsFromContract(contract);
      domain.navigation = navigationFromContract(contract);
      domain.scopeSource = 'scaffolded-contract';
    }
  } else {
    domain.scopeSource = 'pack-provisional';
  }
  const [menu, knowledge] = await Promise.all([
    buildMenu(),
    buildKnowledgeBrief({
      packs: domain.selectedPacks,
      entityNames: domain.entities.map(entity => entity.name),
      // A pack authored during this run has no precomputed bundle and never will.
      localBundle: domain.localBundle ?? null,
      // The names the pages are actually called in this product. The per-View
      // compositions are keyed by the pack's own titles, and on a localized product the
      // contract's are not those: `## Views to build` listed `Falecidos` while
      // `## Visual direction` said what `逝者管理` looks like, and joining the two was
      // left to the reader. Only after scaffold -- before it there is no contract and
      // the pack's titles are the only ones there are.
      viewTitles: domain.shippedViews
        ? Object.fromEntries(domain.shippedViews.map(view => [view.id, view.title]))
        : null,
    }),
  ]);

  // What the request asked for that this pack has no room for.
  //
  // `weakMatch` fires when no pack matched at all. This is the other half: a pack
  // that matched strongly and still cannot hold part of the request. Measured, an
  // agriculture prompt that also asked for machinery ledgers, spare-part inventory
  // and subsidy filings resolved `matched/high`, raised nothing, and scaffolded 13
  // views about none of them.
  const { requestCoverageProblem } = await import('./request-coverage.mjs');
  const bundle = domain.localBundle
    ?? (await (await import('./precompute.mjs')).packBundle(domain.selectedPacks[0]));
  domain.requestGap = bundle ? requestCoverageProblem(prompt, bundle) : null;

  // And whether the public half of the request has a role to live in.
  //
  // The resolver refuses to build two applications from inferred cues -- `hybrid`
  // doubles every stage, and an admin screen mentioned beside a public one is one
  // application with an authorized role. The half that was never checked is whether
  // the pack it landed on declares that role: 210 of 416 do, and the rest are pure
  // back-office. A digital-memorial request whose public side was most of the product
  // resolved to a pack whose roles are `admin` and `content_manager`, and scaffolded
  // eight administrative Views and no public one. `coverage` and `REQUEST_GAP` were
  // both reporting; neither can say this, because it is a condition rather than a
  // noun the contract has no home for.
  const { publicSurfaceGap } = await import('./public-surface.mjs');
  domain.publicSurfaceGap = bundle
    ? publicSurfaceGap({
      prompt,
      roles: bundle.roles ?? [],
      views: bundle.views ?? [],
      accessPolicy: bundle.pack?.accessPolicy ?? null,
    })
    : null;

  // Two products, when the prompt itself says so. Before the pack question below,
  // because it is upstream of it: a prompt carrying both halves resolves to one pack
  // for a request that needs two, and the resolver's answer to "is this the right
  // pack" is then right about the wrong question.
  const { twoProducts } = await import('./two-products.mjs');
  const split = twoProducts(prompt);
  if (split) domain.twoProducts = split;

  // Did the resolver choose the right pack at all?
  //
  // Confidence is the wrong signal: `健身房私教课程排期和会员卡管理` resolves to
  // `toc/toc-fitness` with `confidence: high`, no warning, and one entity in the pack.
  //
  // Noun coverage was the second wrong signal, and it took a real request to show it.
  // Of the prompt's business nouns a wrong pack accounted for 0 of 3 and a right one
  // for 25 of 26, which looked like a gap wide enough to put a threshold in -- until a
  // 6KB specification arrived. That prompt names its pack's entities exactly and still
  // covers only 52 of 151 nouns, because a written specification is mostly process and
  // interface vocabulary (查看, 登录, 统计, 仪表盘, 搜索) that no entity model covers.
  // The ratio was measuring how verbose the prompt is, not how well the pack fits.
  //
  // What separates them cleanly, and does not move with prompt length, is whether the
  // prompt named any of the pack's own entities:
  //
  //   健身房 -> toc/toc-fitness              0 named   wrong pack
  //   殡葬电商 -> retail-product-catalog      0 named   wrong pack
  //   血透 -> professional-landing           0 named   wrong pack
  //   光伏 -> solar-farm-operations          3 named   right pack
  //   农业巡检 -> agriculture-inspection      5 named   right pack
  //   Memorial (6KB) -> digital-memorial     5 named   right pack
  //
  // Zero against three, with a 6KB prompt and a 14-character one on the same side of
  // it. The noun measurement stays -- `reconcile` reports the leftovers as candidates
  // for `extend`, which is a different and useful question -- but it no longer decides
  // whether the pack is wrong.
  // The bundle beside the domain: `resolveDomain` projects entities and views and drops
  // the pack's states, roles and actions, and those are exactly the vocabulary a
  // specification written from a pack quotes back. `domainVocabulary` reads whichever of
  // these keys it is given, so handing it both is all this needs.
  const nouns = await coverageReport(prompt, {
    ...domain,
    states: bundle?.states,
    roles: bundle?.roles,
    actions: bundle?.actions,
  });
  // One block, not two. `coverage` and `underCovers` used to be emitted side by side
  // with byte-identical `uncovered` arrays, and `forge reconcile` then printed the
  // same array a third time from a second round trip. The alarm case and the healthy
  // case are the same measurement at two thresholds, so exactly one of them ships.
  const namedEntities = domain.entities.filter(entity => entity.provenance === 'prompt').length;
  // Two nouns is the floor for judging anything at all: below it the prompt has not
  // said enough for an absence to mean much, and a false alarm sends a run to author a
  // domain it did not need.
  // A pack with no entities at all is not a pack that missed the request -- it is a
  // single-page content product, and nine of the 416 are exactly that. Four of them say
  // so in writing: `模板没有实体和业务状态，不补造客户、项目、指标或表单`, `Do not
  // fabricate clients, awards, engagement metrics or project entities`. Firing the
  // wrong-pack alarm on them sends a run to `forge derive` to author the entities the
  // pack just forbade. The alarm still fires -- a request that needs records really has
  // landed on the wrong pack -- but it now says which of the two it is looking at.
  if (domain.entities.length === 0) {
    domain.contentOnly = {
      pack: domain.selectedPacks[0] ?? null,
      reason: 'This pack declares no entities, no state machines and no actions. It is a '
        + 'single authored page: the product is composition, copy and imagery, and there '
        + 'is no record to persist or progress.',
      decide: 'If the request is a page — an invitation, a portfolio, a launch or a '
        + 'resume — this is the right pack and nothing is missing. If the request has to '
        + 'record anything (an RSVP, an enquiry, a signup), the pack cannot hold it: '
        + '`forge derive` and author that one entity. Do not invent a domain around it — '
        + 'several packs in this class forbid exactly that in their own antiPatterns.',
    };
  }
  // One fuzzy hit used to switch the alarm off entirely.
  //
  // A request that declared four entities in so many words -- 法拍房源, 尽调报告, 客户线索,
  // 服务订单, each with its fields and its state machine -- resolved to `toc/toc-marketplace`
  // because 服务订单 scored against 服务请求, and that single `provenance: prompt` entity
  // took `namedEntities` off zero. The brief then printed the healthy branch: 6 of 55 nouns
  // covered, `decide: scaffold, then extend`. The run scaffolds a marketplace.
  //
  // So the ratio is the second door. Measured on four prompts through the real resolver:
  // a right pack covers 0.58 (restaurant), 0.67 (clinic) and 0.67 (memorial) of the
  // prompt's business nouns, and this wrong one covered 0.11. A long written specification
  // pulls the number down on either side -- the comment above records a right pack at 52
  // of 151, which is 0.34 -- so the floor sits at 0.25, below every right pack measured
  // and well above the wrong one.
  const NOUN_FLOOR = 0.25;
  // 「并不比随便抓一个包更懂这份请求」。错包 ≈ 包群中位 = 1.0x,留半档余量。
  const WRONG_PACK_MULTIPLE = 1.5;
  // A prompt that names *every* entity the pack declares is describing that pack, and the
  // ratio stops being evidence against it.
  //
  // Not a tuned threshold — the condition is `all of them`, and that is what makes it a
  // rule rather than a number. Measured on three real cases that the previous condition
  // could not tell apart, each run through the real resolver:
  //
  //   法拍房顾问, 5-line spec      pack 3 entities, 2 named (0.67)   ratio 0.18   wrong pack
  //   宴策通酒店, 785KB PRD        pack 9 entities, 6 named (0.67)   ratio 0.11   wrong pack
  //   客服工单 PRD                 pack 7 entities, 7 named (1.00)   ratio 0.28   right pack
  //
  // The third is the case this exists for: a PRD an author generated *from*
  // `tob/customer-support-operations`, which the resolver picks with `confidence: high`
  // and whose seven entities it names in full — and which the alarm still called a wrong
  // pack, sending the tool that read it off to author a domain the pack already had.
  // Measured on that document as it grew: core sections 192 nouns / 0.33, plus the shared
  // interaction protocols 242 / 0.27, plus the field and error tables 276 / 0.28, and the
  // uncovered nouns at every size are 关闭, 筛选, 选择, 文本, 保留, 默认, 成功, 结果 —
  // interface and process words no entity model covers. The denominator grows with every
  // paragraph of specification; the numerator cannot.
  //
  // Two entities of three, and six of nine, are both `0.67` and both genuinely wrong
  // packs, so a fraction with a cutoff would have to sit between 0.67 and 1.00 with
  // nothing measured in between. `=== packEntities` needs no such invention: it says the
  // request accounts for the pack's whole entity model, and a leftover noun then cannot be
  // a domain gap this pack could have filled.
  // …and `all of them` has to be more than one of them.
  //
  // `packEntities > 0` let a **one-entity** pack satisfy "the request accounts for this
  // pack's whole entity model" by naming that single entity — which is no evidence at all,
  // and 153 of the 417 shipped packs declare exactly one. The three cases this rule was
  // measured on had 3, 9 and 7 entities; a 1-of-1 was never in that measurement.
  //
  // Calibrated over the 101 request texts in `temp/justice`, each through the real
  // resolver: `describesWholePack` suppressed the alarm 12 times, and **9 of those 12 were
  // `packEntities: 1`** with noun ratios of 0.02–0.09 — a payment-and-collections platform,
  // a veterinary LIS portal, a restaurant site, a personal-brand site, each resolving to a
  // single-entity pack that covered 2–9% of what the request asked for, and each told
  // nothing. The other three are the shape the rule exists for: 3-of-3, 3-of-3 and a
  // 13-of-13 customs PRD authored from its own pack.
  //
  // The asymmetry decides the direction. `underCovers` is a warning carrying an `ambiguity`
  // block that says outright it cannot tell the two cases apart, so a false alarm costs one
  // read; a false silence scaffolds the wrong domain. A genuine single-entity landing
  // request is already answered by the page-class branch above, which returns its own
  // message rather than this one.
  const packEntities = domain.entities.length;
  const describesWholePack = packEntities > 1 && namedEntities === packEntities;
  // 绝对地板量错了东西,所以这里改成相对判据。
  //
  // `NOUN_FLOOR` 的标定是诚实的 —— 上面那段注释自己写着「长规格书会把两边同时压低」,并据此
  // 把线定在 0.34 之下。问题是压低的幅度**随文档写法变**,而 0.25 是个定数。语料实测(98 份
  // 真实请求走真实 resolver):匹配包覆盖率中位只有 20.9%,于是 **69/98 = 70% 的请求触发告警**。
  // 一道七成命中的警报不是警报,读的人会开始跳过它。
  //
  // 相对判据问的是这道门本来要问的那句话:匹配到的包,比「随便抓一个包」强多少。错包的覆盖率
  // 约等于包群中位(1.0x),所以 1.5x 的字面意思就是「并不比随便一个包更懂这份请求」。
  //
  // A/B 标定(同样 98 份,四个切点):相对规则的告警集是绝对规则的**严格子集** —— 1.5x / 2x /
  // 0.6x最佳 三个切点上**新增告警都是 0**,只撤销 42 / 30 / 32 条。也就是说这个改动只可能少
  // 报,不会让原本健康的请求突然开始报警。取 1.5x:告警率 70% → 28%。
  //
  // 拿不到基线时退回绝对地板 —— 少一个信号不该让整道门哑掉。
  const baseline = await packPopulationMedian(prompt);
  const timesArbitraryPack = baseline && baseline > 0 ? (nouns.ratio ?? 0) / baseline : null;
  const starved = !describesWholePack && (timesArbitraryPack === null
    ? (nouns.ratio ?? 1) < NOUN_FLOOR
    : timesArbitraryPack < WRONG_PACK_MULTIPLE);
  if ((namedEntities === 0 || starved) && nouns.total >= 2) {
    domain.underCovers = {
      pack: domain.selectedPacks[0] ?? null,
      packEntities: domain.entities.length,
      ...nouns,
      namedEntities,
      reason: namedEntities === 0
        ? 'the prompt names none of this pack\'s entities, and it accounts for '
          + `${nouns.covered} of ${nouns.total} of the prompt's business nouns. A pack whose `
          + 'entities the request never mentions is the wrong pack, however confidently it '
          + 'matched.'
        : `${namedEntities} of this pack's entities are named in the prompt, and the pack `
          + `accounts for ${nouns.covered} of ${nouns.total} of the request's business nouns `
          + `(${Math.round((nouns.ratio ?? 0) * 100)}%)`
          + (timesArbitraryPack === null
            ? `, below the ${Math.round(NOUN_FLOOR * 100)}% floor. `
            : ` -- ${timesArbitraryPack.toFixed(1)}x what an arbitrary pack covers of this same `
              + `request (${Math.round(baseline * 100)}%), under the ${WRONG_PACK_MULTIPLE}x mark. `
              + 'Read the percentage against that baseline rather than on its own: this request\'s '
              + 'own wording sets how high the number can go at all, and 20-30% is the ordinary '
              + 'ceiling for a written specification. ')
          
          + 'This branch cannot tell you which of two things it is looking at, and they call '
          + 'for opposite actions — read `ambiguity` below before acting on it.',
      // Said out loud because the alarm was being read as one finding and is two.
      //
      // Reported from a real run: a PRD *generated from* `tob/customer-support-operations`,
      // naming all seven of its entities in the body, was told the pack under-covers the
      // request — and the tool holding the brief went off to author a domain the pack
      // already had. Reproduced as a controlled pair against that pack: its domain nouns
      // alone score 9/9 = 1.00, and the same nouns plus the interaction vocabulary any
      // executable PRD carries (防抖, 分页, 抽屉, 幂等键, 骨架, 越权, 读屏) score 10/67 =
      // 0.15. One domain noun gained, fifty-eight non-domain ones. The ratio falls the more
      // thoroughly the pack is written up.
      //
      // No automatic split ships here, and that is a finding rather than a shortcut. Three
      // real cases were measured looking for a discriminator and none separates them:
      //   餐厅, 1 sentence          12 nouns   ratio 0.58   right pack
      //   法拍, 5-line spec         45 nouns   ratio 0.18   wrong pack, namedEntities 2/3
      //   宴策通, 785KB PRD       1051 nouns   ratio 0.11   wrong pack, namedEntities 6/9
      // `namedEntities` alone does not (2/3 and 6/9 are both high and both wrong-pack);
      // prompt length alone does not (the 1051-noun one is a *true* alarm, so a
      // long-prompt exemption would have suppressed it). What the reader has that this
      // code does not is the request itself, so the two numbers and the question go to
      // the reader instead of a guess going to the caller.
      ambiguity: {
        wrongPack: `The pack really is wrong: it holds ${domain.entities.length} entities and `
          + 'the request needs a domain it does not model. `forge derive`, before anything is '
          + 'built from it.',
        verbosePrompt: 'The pack is right and the prompt is long. A written specification is '
          + 'mostly process and interface vocabulary — 分页, 防抖, 抽屉, 幂等键, 骨架, 越权 — '
          + 'that no entity model covers, so the denominator grows with every paragraph while '
          + 'the numerator does not. This is the usual case for a PRD generated *from* a pack. '
          + 'Scaffold; use `forge extend` for whatever the pack genuinely lacks.',
        tell: 'Read `candidates`. If they are interface and process words, it is the second '
          + 'case. If several are business records this product must persist and progress '
          + 'that the pack has no entity for, it is the first.',
      },
      question: COVERAGE_QUESTION,
      decide: 'Decide between the two in `ambiguity` first — `forge derive` for the wrong '
        + 'pack, scaffold (then `forge extend` as needed) for the verbose prompt. Re-authoring '
        + 'a domain the pack already carries throws away its state machines and permissions, '
        + 'so do not reach for `derive` on the strength of this number alone.',
    };
  } else if (nouns.candidates.length > 0) {
    // Above the threshold the pack is right and the leftovers are still worth a
    // glance: this is what `forge reconcile` existed to say, at the moment the brief
    // is read rather than a command later.
    domain.coverage = {
      ...nouns,
      // Said out loud when it is the reason no alarm fired, because a silent pass and a
      // pass-for-a-reason read identically otherwise — and this reason is the one a
      // reader most needs, since the ratio below the floor would otherwise have alarmed.
      ...(describesWholePack && (nouns.ratio ?? 1) < NOUN_FLOOR
        ? {
          lowRatioIgnored: `The prompt names all ${packEntities} of this pack's entities, so `
            + `covering ${nouns.covered} of ${nouns.total} business nouns `
            + `(${Math.round((nouns.ratio ?? 0) * 100)}%) is prompt length, not a wrong pack: a `
            + 'written specification is mostly interface and process vocabulary no entity '
            + 'model covers. The candidates below are still worth reading for real gaps.',
        }
        : {}),
      question: COVERAGE_QUESTION,
      decide: 'Real ones — scaffold, then `forge extend` with their fields, relations and '
        + 'state machine. Nothing real here — proceed.',
    };
  } else {
    domain.coverage = nouns;
  }

  // Counted after the knowledge join, because "does this pack carry lifecycles" is
  // the fact that decides whether a fallback is survivable.
  if (domain.weakMatch) {
    domain.weakMatch.lifecycleCount = Object.values(knowledge.perEntity ?? {})
      .flatMap(facts => facts.stateMachines ?? [])
      .filter(machine => machine.lifecycle).length;
  }

  const sections = {
    // What the AI must keep true regardless of how it composes. Deliberately first:
    // a reader that stops early has still read the part that is not negotiable.
    authoringContract: authoringContract({ domain, knowledge }),
    domain,
    knowledge,
    componentMenu: menu,
  };

  return {
    schemaVersion: 1,
    ...sections,
    budget: {
      ...measure(sections),
      bySection: Object.fromEntries(
        Object.entries(sections).map(([name, value]) => [name, measure(value)]),
      ),
      note:
        'The component menu is 53 primitives with their capabilities and no prop '
        + 'types: read the module in the app when a primitive\'s API is unclear. The '
        + 'business surfaces they used to sit beside are now `@/business` and '
        + '`@/contract` in the scaffolded app, not entries here.',
    },
  };
}
