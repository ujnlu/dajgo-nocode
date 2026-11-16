import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveGenerationLocale } from './generation-locale.mjs';
import { readIndexText } from './read-index.mjs';

const GENERIC_REQUEST_TERMS =
  /帮我|请|做|创建|生成|一个|一款|网站|网页|应用|app|系统|平台|管理|后台|页面|功能/giu;
const GENERIC_INDUSTRY_TERMS = new Set([
  'app', '应用', '系统', '平台', '网站', '网页', '后台', '管理', '手机', '软件',
]);
const TOB_CUES = [
  '后台',
  '管理系统',
  '运营',
  '工作台',
  '审批',
  '库存',
  '工单',
  '调度',
  '看板',
  'crm',
  'erp',
  'admin',
  'operation',
];
const TOC_CUES = [
  '官网',
  '网站',
  '落地页',
  '门户',
  '展示',
  '作品集',
  '课程',
  '活动',
  '报名',
  '购买',
  '咨询',
  '首页',
  'faq',
  'landing',
  'portfolio',
  'portal',
  'cta',
  '面向消费者',
  '面向顾客',
  '顾客订座',
  '消费者端',
  '用户端',
  // Who the product is for, said the way a Chinese prompt actually says it.
  //
  // The audience is a *hard filter* once it is inferred -- `resolveIndustryPrompt`
  // drops every candidate of the other audience before scoring -- and does nothing at
  // all when it is not, because `audienceScore` is +30 against required-term scores in
  // the hundreds. So the whole question is whether these fire, and the ToB half fired
  // far more reliably than the ToC half: 后台, 管理系统, 运营, 工作台 are words someone
  // types when they want a back office, while the ToC list held only 官网/落地页/门户
  // and three explicit `面向…` forms.
  //
  // Measured on a 20-prompt battery, 12 consumer and 8 operational: 4 misses, all four
  // consumer prompts landing on a ToB pack, all four with `{toc: 0, tob: 0}` -- no
  // audience inferred, so no filter, so 416 packs of both audiences competing on
  // keywords alone. 给用户看的宠物医院预约挂号小站 resolved `tob/veterinary-management`
  // with seven consumer pet packs in the catalogue. Zero misses in the other direction.
  '给用户',
  '给顾客',
  '给客人',
  '给病人',
  '面向用户',
  '面向公众',
  '线上商店',
  '线上订购',
  '网上商城',
  '网店',
  '小站',
  'shop',
  'store',
  'storefront',
  'ecommerce',
  'checkout',
  // Listed here so they are scored at all, weighted below so they cannot outvote 后台.
  '商城',
  '商店',
  '电商',
  '下单',
  '购物车',
  '预约',
  '挂号',
  '会员',
];
// Weak because each of them appears inside a back-office request as readily as a
// consumer one -- 商城后台, 预约管理系统, 会员管理 -- so one of these may not outweigh a
// single 后台. Four of them together still can, which is the shape of a real consumer
// prompt.
//
// 课程 belongs here for the same reason and was found the same way. Measured:
// 「一个课外培训机构的教务系统:管理学员档案、课程班级、排课表、考勤记录和学费账单。
// 角色有校长、教务、老师、家长。」 inferred `toc` on 课程 alone -- the only whole cue in
// either list, because 教务系统 is not 管理系统 and nothing else in that sentence is on the
// ToB list. The filter then dropped every operational pack, including the catalogue's own
// `tob/education-course` and `tob/curricula-educator-grading-site-operations`, and the run
// built `toc/toc-education-platform`: a five-page student-facing enrolment site (course
// catalogue, detail, search, sign-up form, my enrolments), two entities, and none of the
// 学员档案 / 排课表 / 考勤 / 学费账单 the request asked for. 课程管理系统, 排课, 课程表 are
// as ordinary in a back office as 课程详情 is in a storefront, which is the sentence this
// set is chosen by.
const WEAK_TOC_CUES = new Set([
  '展示', '活动', '首页', '课程',
  '商城', '商店', '电商', '下单', '购物车', '预约', '挂号', '会员',
]);

function normalize(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLocaleLowerCase('en')
    .replace(/\s+/gu, ' ')
    .trim();
}

function values(value) {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(values);
  return [];
}

function cueScore(prompt, cues, weakCues = new Set()) {
  return cues.reduce(
    (score, cue) => score + (containsPositiveTerm(prompt, cue) ? (weakCues.has(cue) ? 0.25 : 1) : 0),
    0,
  );
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

// The boundary a Latin term needs on either side to count as a whole word rather than a
// substring -- `tob` inside `toboggan` must not match `tob`. `[^\p{L}\p{N}]` (any
// non-letter, CJK included) was the wrong shape for that: a CJK character is never part
// of the same word as an adjacent Latin token regardless of spacing -- Chinese does not
// space between words at all -- so requiring one to look like ASCII punctuation before it
// counted as a boundary meant a term glued straight onto Chinese prose never matched
// anything. `toc应用`, `这个是toc`, `做一个crm系统`, `一个erp系统` are all the ordinary,
// unremarkable way these acronyms get written in Chinese, and every one of them failed
// this check silently: `记住这个是toc应用，不是tob的` never registered its own `toc`, only
// the separately-declared `tob` elsewhere in the prompt, and the request whose whole
// point was "not tob" resolved to tob because the one word that said otherwise was
// invisible to the check reading it. `\p{Script=Latin}` narrows the exclusion to "another
// Latin letter" -- CJK, punctuation and whitespace all still count as a boundary, and
// `toboggan` still fails to match `tob` because `o` is Latin.
const NON_LATIN_BOUNDARY = '[^\\p{Script=Latin}\\p{N}]';

function containsTerm(prompt, term) {
  if (!term) return false;
  if (!/^[\p{Script=Latin}\p{N}\s._+-]+$/u.test(term)) return prompt.includes(term);
  // Adjacency, not "each token somewhere later in the document". The loop this replaces
  // advanced an offset per token, so a two-word term matched two words 1,400 characters
  // apart: a furniture PRD saying *made-to-order* in its opening paragraph and
  // *price tier (A/B/C)* on line 40 matched `to b` **and** `to c`, and
  // `explicitAudienceProfile` read that as a request declaring both audiences. It
  // returns `hybrid` for that, `derive` refuses `hybrid` against any legal payload
  // `audience`, and the refusal quoted the prompt as saying "hybrid" in so many words --
  // words that were never in it, and that no edit to the payload could settle.
  //
  // `termOffsets` below already builds the adjacent form (`.join('\\s+')`) and its own
  // comment records the disagreement without naming it as one: it notes it can only find
  // offsets for a term "`containsTerm` just found", and that an empty offset list is read
  // as "assume unnegated". A loose match therefore found zero offsets and bypassed
  // negation detection entirely -- so every phantom match was also an unrefutable one.
  // One spelling of what a multi-word term means, in both functions.
  //
  // Measured before changing it: across 419 prompts (the three bench PRDs plus every
  // pack in the 416-pack corpus asking for itself in its own words), this moves two
  // selections. One is the PRD above. The other is `toc-multilocation-pet-franchise`,
  // which now resolves to itself instead of to a neighbouring pet pack.
  const pattern = term.split(/\s+/u).filter(Boolean).map(escapeRegExp).join('\\s+');
  if (!pattern) return false;
  return new RegExp(
    `(?:^|${NON_LATIN_BOUNDARY})(?:${pattern})(?=$|${NON_LATIN_BOUNDARY})`,
    'iu',
  ).test(prompt);
}

// The whole list was imperative -- 不得/不能/禁止/不要/避免/拒绝/不应/不允许/不可, all
// "must not" -- and missing the plain declarative negation a person actually reaches for
// to correct a mistaken label: 不是 ("is not"), 并非 and 而非 (formal cousins of the same
// thing). "记住这个是toc应用，不是tob的" -- "remember this is a toC app, not toB" -- is as
// unambiguous a negation as `NEGATED_EVIDENCE` was ever meant to catch, and it matched
// none of the nine imperative markers, so `containsPositiveTerm` counted the "tob" inside
// "不是tob的" as an undisputed declaration. Paired with an unrelated "toB：生成" line
// elsewhere in the same prompt, that made both audiences read as declared and the
// hard-coded hybrid tie-break picked tob -- the opposite of what the sentence said.
const NEGATED_EVIDENCE =
  /(?:(?:全文)?无(?=[`'"“‘「『【(（\s])|不得|不能|禁止|不要|避免|拒绝|不应|不允许|不可|不是|并非|而非|must\s+not|do\s+not|without|not|no)\s*.{0,28}$/iu;

function termOffsets(prompt, term) {
  if (!term) return [];
  if (!/^[\p{Script=Latin}\p{N}\s._+-]+$/u.test(term)) {
    const offsets = [];
    let offset = prompt.indexOf(term);
    while (offset >= 0) {
      offsets.push(offset);
      offset = prompt.indexOf(term, offset + Math.max(1, term.length));
    }
    return offsets;
  }
  const pattern = term
    .split(/\s+/u)
    .filter(Boolean)
    .map(escapeRegExp)
    .join('\\s+');
  const matches = [];
  // Same boundary as `containsTerm`, and it has to be: this only ever runs once that
  // function has already confirmed the term is present, and a stricter boundary here
  // would find zero offsets for a term `containsTerm` just found -- `containsPositiveTerm`
  // reads an empty offset list as "assume unnegated", so a genuinely negated occurrence
  // that this regex failed to locate would report as a positive declaration instead.
  const expression = new RegExp(
    `(?:^|${NON_LATIN_BOUNDARY})(${pattern})(?=$|${NON_LATIN_BOUNDARY})`,
    'giu',
  );
  for (const match of prompt.matchAll(expression)) {
    matches.push((match.index ?? 0) + match[0].indexOf(match[1]));
  }
  return matches;
}

function containsPositiveTerm(prompt, term) {
  if (!containsTerm(prompt, term)) return false;
  const offsets = termOffsets(prompt, term);
  if (offsets.length === 0) return true;
  return offsets.some(offset => {
    const clauseStart = Math.max(
      prompt.lastIndexOf('\n', offset),
      prompt.lastIndexOf('。', offset),
      prompt.lastIndexOf('！', offset),
      prompt.lastIndexOf('？', offset),
      prompt.lastIndexOf(';', offset),
      prompt.lastIndexOf('；', offset),
    );
    return !NEGATED_EVIDENCE.test(prompt.slice(clauseStart + 1, offset));
  });
}

const AUDIENCE_SECTION_MARKER =
  /(?:^|\n|[ \t]{2,})\s*(?:#{1,6}\s*)?(to\s*c|toc|c\s*端|消费者端|用户端|to\s*b|tob|b\s*端|运营端|管理端)\s*[：:]\s*/giu;

// What the request says about **who may open it without an account**.
//
// This is not another cue list, and the difference is the whole point. `TOB_CUES` /
// `TOC_CUES` are industry and feature nouns — 调度, 库存, 展示, 课程 — words that describe
// what a product *does*. These patterns match only statements about the **access
// contract**: whether a surface exists that needs no login. That is a property of the
// product's shape, it is the property `audience` actually names, and a request either
// states it or does not.
//
// Why it had to change. Measured on two frozen requests:
//
//   一道纯 ToC 个人预算题        tob=1 (调度)      toc=0.25 (展示)  → tob   ✗
//   一道公开门面+登录后台题       tob=2            toc=2.5          → toc
//
// The first one's entire `tob` score was the word 调度 inside 「提醒调度：集成
// APScheduler…」 — a cron implementation note — outweighing 「本产品是一个个人预算管理
// 应用」 and 「主要用户为个人用户」, which the cue lists cannot see at all. A single
// incidental noun at weight 1 against another at weight 0.25 decided an entire product
// face, and the product shipped a role switcher and CSV/Excel export for one person
// budgeting their rent.
//
// Deleting 调度 from `TOB_CUES` would fix that one request and nothing else; the next one
// flips on 库存 or 看板. So the tie-break below stops asking the noun lists to answer a
// question they do not hold evidence about, and asks the request's own access statement
// instead.
//
// The discipline this must not break (SKILL.md): a public face plus a signed-in back
// office is **one** product, not two, and inferred cues never authorize a second
// application. So this decides *which* single face a one-product request wears — never
// `hybrid`. `NO_LOGIN_SURFACE` firing means a public surface was declared, which is what
// `toc` means here; it says nothing about splitting.
const NO_LOGIN_SURFACE = [
  /无需登录|不需要登录|免登录|不用登录|无须登录/u,
  /公开(?:访问|浏览|区域|展示)/u,
  /公众(?:访客|用户)/u,
  /访客(?:可以|无需|不需|区域|端)/u,
  /任何人(?:都)?(?:可以|能)(?:访问|浏览|查看)/u,
  /对外(?:公开|开放)/u,
  /\bno[- ]login\b/iu,
  /\bpublic(?:ly)?[- ](?:accessible|facing|browsable|visible)\b/iu,
  /\bwithout (?:an? )?(?:account|login|signing in)\b/iu,
  /\banonymous (?:visitor|user|access)/iu,
];

// Every page behind a sign-in, said as a statement about access rather than as a noun.
const LOGIN_ONLY_SURFACE = [
  /(?:所有|全部|每个|各)(?:页面|功能|模块|操作)(?:均|都)?(?:需|须|要)(?:要)?(?:先)?登录/u,
  /(?:需|须)(?:要)?登录(?:后)?(?:方可|才能|才可|方能)(?:访问|使用|进入)/u,
  /仅(?:限)?(?:内部|员工|管理员|授权)(?:人员)?(?:可|使用|访问)/u,
  /\bsign[- ]in required\b/iu,
  /\blogin required\b/iu,
];

// One undifferentiated population: the request states that its users are not divided by
// authority at all. That is the *absence of an authority structure*, and a back office is
// exactly the presence of one — a console exists so that different roles may do different
// things. So a request that rules authority out has ruled `tob` out with it.
//
// This is the statement the budgeting request actually makes (「权限：无特殊权限要求，所有
// 用户功能相同」) and the one the cue lists could not see. It reads a declaration about
// permissions, not an industry noun — 无特殊权限 is never a description of a domain.
const NO_AUTHORITY_STRUCTURE = [
  /无(?:特殊)?权限(?:要求|区分|控制|管理)?[，,。;；\s]*(?:所有|全部)?(?:用户|人)?(?:功能)?(?:相同|一致|一样)/u,
  /(?:所有|全部)用户(?:的)?(?:功能|权限)(?:都)?(?:相同|一致|一样)/u,
  /(?:不区分|没有|无)(?:用户)?角色(?:区分|划分)?/u,
  /\bno (?:special )?(?:permission|role)s? (?:required|needed)\b/iu,
  /\ball users have the same\b/iu,
  /\bsingle[- ]user\b/iu,
];

const matched = (patterns, text) => patterns
  .map(pattern => pattern.exec(text))
  .filter(Boolean)
  .map(match => match[0]);

// The request's own statement about access, or `null` when it made none. `null` is the
// common case and it must stay a real answer: most requests never discuss login or
// authority at all, and inventing a face for them is how a guess gets laundered into a
// declaration.
//
// Order inside this function is itself a ranking. A declared no-login surface is the
// strongest signal — it names a surface that exists. 「every page needs a login」 is next.
// A declared absence of authority is last of the three because it is an argument from
// what the product does *not* have; it only decides the case where nothing above spoke.
//
// The public half **alone** is not that declaration, and reading it as one cost a pack.
// This branch used to return `toc` on `NO_LOGIN_SURFACE` by itself, and
// 「公众访客无需登录就能搜索逝者…；同时要一个管理员登录后的后台」 is the shape that breaks:
// a memorial request whose product is the console, carrying one inline clause about
// visitors, moved from `tob/digital-memorial-operations` to `toc/digital-memorial-portal`.
// The audience then *filters* candidates before scoring, so every operational pack was
// dropped and the receipt still read `matched / high` — a whole product face decided by
// one clause, which is the failure mode this function exists to end, with a login phrase
// standing where 调度 used to stand.
//
// What separates a stated access contract from a passing mention is whether the request
// says what happens on **both** sides of the login. 「公共区域完全开放，无需登录」 beside
// 「管理后台所有页面均需登录后方可访问」 describes an access structure and picks a face for
// it: one product wearing a public face (SKILL.md:75-77), and it stays `toc`. A prompt that
// only mentions visitors on its way to describing a back office has declared nothing here,
// and falls through to the cue scores rather than deciding the product from one clause.
//
// The gated half on its own still answers by itself: 「every page needs a login」 is
// complete, because it leaves no other side to be unstated.
function declaredAccessSurface(prompt) {
  const text = String(prompt ?? '');
  const open = matched(NO_LOGIN_SURFACE, text);
  const gated = matched(LOGIN_ONLY_SURFACE, text);
  const flat = matched(NO_AUTHORITY_STRUCTURE, text);
  if (open.length > 0 && gated.length > 0) {
    return { face: 'toc', why: 'no-login-surface', evidence: [...open, ...gated] };
  }
  if (gated.length > 0) return { face: 'tob', why: 'login-only-surface', evidence: gated };
  if (flat.length > 0) return { face: 'toc', why: 'no-authority-structure', evidence: flat };
  return null;
}

function audienceSectionMatches(source) {
  return [...String(source ?? '').matchAll(AUDIENCE_SECTION_MARKER)];
}

function sectionAudience(match) {
  const label = normalize(match[1]).replace(/\s+/gu, '');
  return /^(?:toc|c端|消费者端|用户端)$/u.test(label) ? 'toc' : 'tob';
}

function declaredAudienceSections(source) {
  return new Set(audienceSectionMatches(source).map(sectionAudience));
}

function explicitAudienceProfile(prompt) {
  // Lower-cased first. `containsTerm` matches a Latin term case-insensitively but falls
  // back to a bare `includes()` for one containing a CJK character, so `b端` matched and
  // `B端` did not -- and `B端`/`C端` is how it is almost always written. The prompt that
  // declares its audience in the ordinary capitalization was read as declaring nothing.
  // Scoped to this question: `containsTerm` serves cue scoring and pack keywords too,
  // where the blast radius of changing case handling is the whole catalogue.
  const source = String(prompt ?? '').toLowerCase();
  const tob = ['tob', 'to b', 'b端'].some(term => containsPositiveTerm(source, term));
  const toc = ['toc', 'to c', 'c端'].some(term => containsPositiveTerm(source, term));
  if (tob && toc) return { audience: 'hybrid', primaryAudience: 'tob', scores: { toc: 100, tob: 100 } };
  if (tob) return { audience: 'tob', primaryAudience: 'tob', scores: { toc: 0, tob: 100 } };
  if (toc) return { audience: 'toc', primaryAudience: 'toc', scores: { toc: 100, tob: 0 } };
  return null;
}

// Did the request *say* who this is for, or was it scored?
//
// `explicitAudienceProfile` fires only on a literal `toB`/`toC`/`B端`/`C端` in the
// prompt. Everything else is `cueScore` over keyword lists — a guess, and a good one
// often enough to pick a pack with. It is not evidence strong enough to overrule an
// author who has written the domain out by hand: `forge derive` exists for the case
// where no pack carries the domain, so the pack the cues were scored to select is the
// one being discarded. Exported so the places that must tell a declaration from a guess
// can, without re-deriving the rule.
export function promptDeclaresAudience(prompt) {
  return explicitAudienceProfile(prompt)?.audience ?? null;
}

function inferAudienceProfile(prompt, source = '') {
  const explicit = explicitAudienceProfile(prompt);
  if (explicit) return explicit;
  const declared = declaredAudienceSections(source);
  if (declared.has('toc') && declared.has('tob')) {
    return { audience: 'hybrid', primaryAudience: 'tob', scores: { toc: 100, tob: 100 } };
  }
  // The request's own access contract, ahead of the noun lists.
  //
  // Ranked here and not lower because it is *evidence about this question*, while the cue
  // scores are evidence about which pack sells a similar thing. A request that states who
  // may open it without an account has answered the audience question itself; a request
  // that merely says 调度 has not, and letting the second overrule the first is what put a
  // personal budgeting app behind a back-office shell.
  //
  // Still below `explicitAudienceProfile` and below a two-section `toB:`/`toC:` document:
  // a literal label and a labelled split are both stronger statements than a sentence
  // about login, and only those two may reach `hybrid`. This branch never does.
  const access = declaredAccessSurface(prompt);
  if (access) {
    return {
      audience: access.face,
      primaryAudience: access.face,
      scores: access.face === 'toc' ? { toc: 100, tob: 0 } : { toc: 0, tob: 100 },
    };
  }
  const tobScore = cueScore(prompt, TOB_CUES);
  const tocScore = cueScore(prompt, TOC_CUES, WEAK_TOC_CUES);
  if (tobScore > 0 && tocScore > 0) {
    // Inferred cues never authorize a second application. `hybrid` builds two
    // complete products, so one incidental word doubles scaffold, batches,
    // browser QA and release; a request that only mentions an admin surface
    // beside a public one is one application with an authorized role
    // (SOURCES.md: declared-only hybrid routing).
    const audience = tocScore >= tobScore ? 'toc' : 'tob';
    return { audience, primaryAudience: audience, scores: { toc: tocScore, tob: tobScore } };
  }
  // One side scored and the other did not. The score still has to clear a whole cue,
  // because what it buys is a *filter*: `resolveIndustryPrompt` drops every candidate of
  // the other audience before scoring, so an audience inferred from one 0.25 word takes
  // the right pack out of the running entirely.
  //
  // Measured when the weak list grew: 门诊预约系统 and 医院挂号叫号系统 both went from
  // `tob/healthcare-clinic` to the generic `toc/professional-landing` on 预约 and 挂号
  // alone, and 电商订单履约系统 went the same way on 电商 -- three operational requests
  // filtered away from every operational pack by one incidental noun.
  //
  // A whole cue is one unambiguous word (给用户, 后台, 落地页) or four hedged ones, which
  // is the sentence WEAK_TOC_CUES is chosen by. Below it the audience stays unset and
  // nothing is filtered, while `primaryAudience` still carries the lean into the
  // tie-break and the generic fallback -- evidence too thin to exclude with is not the
  // same as no evidence at all.
  const CUE_FLOOR = 1;
  if (tobScore >= CUE_FLOOR) return { audience: 'tob', primaryAudience: 'tob', scores: { toc: 0, tob: tobScore } };
  if (tocScore >= CUE_FLOOR) return { audience: 'toc', primaryAudience: 'toc', scores: { toc: tocScore, tob: 0 } };
  if (tobScore > 0) return { audience: null, primaryAudience: 'tob', scores: { toc: 0, tob: tobScore } };
  if (tocScore > 0) return { audience: null, primaryAudience: 'toc', scores: { toc: tocScore, tob: 0 } };
  return { audience: null, primaryAudience: null, scores: { toc: 0, tob: 0 } };
}

function meaningfulPrompt(prompt) {
  return normalize(prompt)
    .replace(GENERIC_REQUEST_TERMS, '')
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

function promptByAudience(prompt, searchHint) {
  const source = String(prompt ?? '');
  const matches = audienceSectionMatches(source);
  const sharedPrefix = matches[0] ? source.slice(0, matches[0].index).trim() : '';
  const sections = { toc: [], tob: [] };
  for (const [index, match] of matches.entries()) {
    const audience = sectionAudience(match);
    const start = (match.index ?? 0) + match[0].length;
    const end = matches[index + 1]?.index ?? source.length;
    const content = source.slice(start, end).trim();
    if (content) sections[audience].push(content);
  }
  const full = [source, searchHint].filter(Boolean).join(' ');
  return Object.fromEntries(['toc', 'tob'].map(audience => {
    const scoped = sections[audience].length > 0
      ? [sharedPrefix, ...sections[audience], searchHint].filter(Boolean).join(' ')
      : full;
    return [audience, normalize(scoped)];
  }));
}

function candidateTerms(candidate) {
  return [...new Set([
    candidate.name,
    candidate.id,
    candidate.appName,
    candidate.description,
    ...values(candidate.keywords),
    ...values(candidate.aliases),
  ].map(normalize).filter(term => term.length >= 2))];
}

function scoreCandidate(prompt, audience, candidate) {
  const requiredTerms = values(candidate.requiredKeywords)
    .map(normalize)
    .filter(term => term.length >= 2 && !GENERIC_INDUSTRY_TERMS.has(term));
  const requiredMatches = requiredTerms.filter(term => containsPositiveTerm(prompt, term));
  const requiredTermSet = new Set(requiredTerms);
  const supportingMatches = candidateTerms(candidate)
    .filter(term => !requiredTermSet.has(term)
      && !GENERIC_INDUSTRY_TERMS.has(term)
      && containsPositiveTerm(prompt, term));
  const matchedTerms = [...new Set([...requiredMatches, ...supportingMatches])];
  const priorityMatches = values(candidate.prioritySignals)
    .map(normalize)
    .filter(term => term.length >= 2 && containsPositiveTerm(prompt, term));
  // `containsPositiveTerm`, not `containsTerm`. A negative keyword disqualifies the
  // pack outright below, and this line decided what counted as one -- with no reading
  // of the clause it sat in, while every positive term above is read in context. So a
  // restaurant operations prompt saying `不允许首页为空` ("the home page must not be empty")
  // scored `首页` as evidence the request wanted a brochure site, and
  // `tob/restaurant-management` -- four required domain matches, 餐厅/菜品/菜单/餐饮 --
  // was dropped from the ranking entirely. `tob/content-operations` won on the word
  // 运营 alone, tied at 402 with `tob/retail-product-catalog` on 产品 (from `产品定位`,
  // "product positioning"). A measured run built that pack's app, recognized it was
  // the wrong product, discarded five minutes of work and rewrote the prompt by hand
  // to get the right one. Negation is what the clause says: reading it here is the
  // same rule the positive path already applies.
  const negativeTerms = values(candidate.negativeKeywords)
    .map(normalize)
    .filter(term => containsPositiveTerm(prompt, term));
  const requiredScore = requiredMatches.reduce(
    (sum, term) => sum + 220 + Math.min(100, term.length * 8),
    0,
  );
  const supportingScore = supportingMatches.reduce(
    (sum, term) => sum + 60 + Math.min(60, term.length * 4),
    0,
  );
  const priorityScore = priorityMatches.reduce(
    (sum, term) => sum + 300 + Math.min(120, term.length * 8),
    0,
  );
  const audienceScore = audience && audience === candidate.audience ? 30 : 0;
  const minHits = Number.isFinite(candidate.minHits) ? Math.max(1, candidate.minHits) : 1;
  return {
    industryPack: candidate.industryPack ?? `${candidate.audience}/${candidate.id}`,
    audience: candidate.audience,
    name: candidate.name ?? candidate.appName ?? candidate.id,
    score: requiredScore + supportingScore + priorityScore + audienceScore - negativeTerms.length * 250,
    matchedTerms: matchedTerms.sort((left, right) => right.length - left.length).slice(0, 8),
    requiredMatches: requiredMatches
      .sort((left, right) => right.length - left.length)
      .slice(0, 8),
    priorityMatches: priorityMatches
      .sort((left, right) => right.length - left.length)
      .slice(0, 8),
    negativeTerms,
    domainTerms: requiredTerms,
    eligible:
      priorityMatches.length > 0
      || (requiredTerms.length > 0
        ? requiredMatches.length >= minHits
          // Near-miss vocabulary (SOURCES.md): one strong required domain
          // word plus enough supporting domain words still identifies the
          // industry. A natural “图书借阅…逾期” prompt hits 借阅 + 逾期 but
          // not the literal 图书馆/还书 forms; falling back to the generic
          // operations suite builds the wrong, much larger product.
          || (requiredMatches.length >= 1
            && requiredMatches.length + supportingMatches.length >= minHits)
        : matchedTerms.length >= minHits),
  };
}

function crossAudienceDomainAffinity(left, right) {
  const leftTerms = new Set(left?.domainTerms ?? []);
  const sharedTerms = (right?.domainTerms ?? []).filter(term => leftTerms.has(term));
  return sharedTerms.reduce((score, term) => score + 900 + Math.min(240, term.length * 24), 0);
}

function coherentHybridSelections(candidates) {
  const tocCandidates = candidates.filter(candidate => candidate.audience === 'toc');
  const tobCandidates = candidates.filter(candidate => candidate.audience === 'tob');
  let bestPair = null;
  for (const toc of tocCandidates) {
    for (const tob of tobCandidates) {
      const affinity = crossAudienceDomainAffinity(toc, tob);
      const pair = { toc, tob, score: toc.score + tob.score + affinity, affinity };
      if (!bestPair
        || pair.score > bestPair.score
        || (pair.score === bestPair.score
          && `${toc.industryPack}:${tob.industryPack}`
            .localeCompare(`${bestPair.toc.industryPack}:${bestPair.tob.industryPack}`) < 0)) {
        bestPair = pair;
      }
    }
  }
  if (!bestPair || bestPair.affinity === 0) return null;
  return { toc: bestPair.toc.industryPack, tob: bestPair.tob.industryPack };
}

function publicCandidate(candidate) {
  const { domainTerms: _domainTerms, ...result } = candidate;
  return result;
}

export function resolveIndustryPrompt({ prompt, searchHint = '', candidates, generationLocale }) {
  const normalizedPrompt = normalize([prompt, searchHint].filter(Boolean).join(' '));
  const localeProfile = resolveGenerationLocale({ prompt, ...(generationLocale ?? {}) });
  const audienceProfile = inferAudienceProfile(normalizedPrompt, [prompt, searchHint].filter(Boolean).join('\n'));
  const audience = audienceProfile.audience === 'hybrid' ? null : audienceProfile.audience;
  const meaningful = meaningfulPrompt(normalizedPrompt);
  const fallbackAudience = audienceProfile.primaryAudience ?? 'toc';
  const fallbackPack =
    fallbackAudience === 'tob' ? 'tob/operations-backoffice' : 'toc/professional-landing';
  const scopedPrompts = promptByAudience(prompt, searchHint);
  const eligibleRanked = (candidates ?? [])
    .filter(candidate => audienceProfile.audience === 'hybrid'
      || !audience
      || candidate.audience === audience)
    .map(candidate => scoreCandidate(
      audienceProfile.audience === 'hybrid'
        ? (scopedPrompts[candidate.audience] ?? normalizedPrompt)
        : normalizedPrompt,
      audienceProfile.audience === 'hybrid' ? candidate.audience : audience,
      candidate,
    ))
    .filter(
      candidate =>
        candidate.eligible
        && candidate.score > 0
        && (audienceProfile.audience === 'hybrid'
          || candidate.negativeTerms.length === 0
          || candidate.priorityMatches.length > 0),
    )
    // Score, then audience, then name.
    //
    // The name was the only tie-break, and `'tob/…'.localeCompare('toc/…')` is negative
    // for every pair in the catalogue: b sorts before c, so an exact tie between the two
    // audiences went to ToB every time, by spelling. It is reachable -- 一个卖手工咖啡豆的
    // 线上商店 scores `tob/restaurant-management` and `toc/toc-restaurant` at 236 each --
    // and it only ever fires when no audience was inferred, because an inferred one
    // filters the other side out above. That is exactly the case with no evidence in it,
    // and `fallbackAudience` is the answer this file already gives there: it is what
    // picks `toc/professional-landing` over `tob/operations-backoffice` when the request
    // names no industry at all. Same default, applied one step earlier.
    .sort((left, right) => right.score - left.score
      || (left.audience === right.audience
        ? 0
        : (left.audience === fallbackAudience ? -1 : 1))
      || left.industryPack.localeCompare(right.industryPack));
  const ranked = eligibleRanked.slice(0, audienceProfile.audience === 'hybrid' ? 6 : 3);
  if (meaningful.length < 2 || ranked.length === 0 || ranked[0].matchedTerms.length === 0) {
    return {
      schemaVersion: 1,
      status: 'generic-fallback',
      prompt,
      searchHint: searchHint || null,
      generationLocale: localeProfile,
      audience: fallbackAudience,
      selectedIndustryPack: fallbackPack,
      confidence: 'fallback',
      reason: 'The request does not contain a reliable industry signal; use the functional generic baseline.',
      candidates: ranked.map(publicCandidate),
      // The richer `hybrid-match` branch below reports this same conflict as
      // `confidence: 'review-required'` -- but only reaches a request that scored a real
      // industry pack. A request with no industry signal at all never gets there, so a
      // prompt that explicitly declared *both* audiences (a literal "toB" and a literal
      // "toC") fell through to this branch instead, and `fallbackAudience` -- the
      // hard-coded tie-break, not a decision anyone made -- silently answered a question
      // nothing here actually knows the answer to. Said here so `brief` can print it
      // rather than the request having to score a pack first to be told its own text
      // disagrees with itself.
      ...(audienceProfile.audience === 'hybrid'
        ? {
          audienceConflict: {
            detail: 'the request declares both toB and toC explicitly — a literal '
              + '"toB"/"B端" and a literal "toC"/"C端" both appear, outside a negated '
              + 'clause — and nothing here can tell which one the product actually is. '
              + `"${fallbackAudience}" was used because a tie has to resolve to something, `
              + 'not because the request said so more clearly on that side.',
            scores: audienceProfile.scores,
          },
        }
        : {}),
    };
  }
  const margin = ranked[0].score - (ranked[1]?.score ?? 0);
  if (audienceProfile.audience === 'hybrid') {
    const independentSelections = Object.fromEntries(
      ['toc', 'tob'].map(targetAudience => [
        targetAudience,
        eligibleRanked.find(candidate => candidate.audience === targetAudience)?.industryPack
          ?? (targetAudience === 'toc' ? 'toc/professional-landing' : 'tob/operations-backoffice'),
      ]),
    );
    const topByAudience = coherentHybridSelections(eligibleRanked) ?? independentSelections;
    return {
      schemaVersion: 1,
      status: 'hybrid-match',
      prompt,
      searchHint: searchHint || null,
      generationLocale: localeProfile,
      audience: 'hybrid',
      primaryAudience: audienceProfile.primaryAudience,
      audienceScores: audienceProfile.scores,
      selectedIndustryPack: ranked[0].industryPack,
      selectedIndustryPacks: topByAudience,
      confidence: 'review-required',
      scoreMargin: margin,
      matchedTerms: ranked[0].matchedTerms,
      requiredMatches: ranked[0].requiredMatches,
      priorityMatches: ranked[0].priorityMatches,
      candidates: ranked.map(publicCandidate),
    };
  }
  return {
    schemaVersion: 1,
    status: 'matched',
    prompt,
    searchHint: searchHint || null,
    generationLocale: localeProfile,
    audience: ranked[0].audience,
    audienceScores: audienceProfile.scores,
    selectedIndustryPack: ranked[0].industryPack,
    confidence: margin >= 80 ? 'high' : 'medium',
    scoreMargin: margin,
    matchedTerms: ranked[0].matchedTerms,
    requiredMatches: ranked[0].requiredMatches,
    priorityMatches: ranked[0].priorityMatches,
    candidates: ranked.map(publicCandidate),
  };
}

async function main() {
  const args = process.argv.slice(2);
  const referencesIndex = args.indexOf('--references');
  const promptIndex = args.indexOf('--prompt');
  const promptFileIndex = args.indexOf('--prompt-file');
  const outputIndex = args.indexOf('--output');
  const searchHintIndex = args.indexOf('--search-hint');
  if (referencesIndex < 0 || (promptIndex < 0 && promptFileIndex < 0)) {
    throw new Error(
      'Usage: resolve-industry-prompt.mjs --references <dir> '
      + '(--prompt-file <file> | --prompt <text>) [--output file]',
    );
  }
  const references = path.resolve(args[referencesIndex + 1]);
  const prompt = promptFileIndex >= 0
    ? await readFile(path.resolve(args[promptFileIndex + 1]), 'utf8')
    : args[promptIndex + 1];
  const text = await readIndexText(references, 'manus-industry-index.jsonl');
  const candidates = text.split(/\r?\n/u).filter(Boolean).map(line => JSON.parse(line));
  const result = resolveIndustryPrompt({
    prompt,
    searchHint: searchHintIndex >= 0 ? args[searchHintIndex + 1] : '',
    candidates,
  });
  const serialized = `${JSON.stringify(result, null, 2)}\n`;
  if (outputIndex >= 0) {
    await writeFile(path.resolve(args[outputIndex + 1]), serialized);
    process.stdout.write(`${JSON.stringify({
      status: result.status,
      audience: result.audience,
      selectedIndustryPack: result.selectedIndustryPack,
      selectedIndustryPacks: result.selectedIndustryPacks,
      output: path.resolve(args[outputIndex + 1]),
    })}\n`);
  } else process.stdout.write(serialized);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
