// Static gates only, by design: typecheck, build, markers, imports, contract,
// inventory, routes, fixtures — everything `forge verify --static` already runs,
// all free (seconds, no browser). The browser QA pass and its unbounded `repair`
// loop are the one thing dajgo-nocode does not run by default; pass `--browser` to
// opt into the full `forge verify` when the extra confidence is worth the minutes.
//
// Two of forge's own static gates are excluded from the pass/fail verdict, not
// silently — `projection` and `authorship`. Both read a View's own page-file source
// text for field names and markup, and `authorship`'s own message says the rule in
// so many words: "A shared primitive is fine and a shared renderer is not... do not
// share the page." dajgo-nocode's whole mechanism is one shared ViewRenderer behind
// every page — that is not a defect this gate is catching by accident, it is the
// exact pattern it exists to reject. Reported under `notApplicable` with forge's own
// wording kept intact, so nothing here quietly hides what forge itself found.
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  capabilityGaps, delegatesTo, pageGuardGaps, rendersRendererSurface, UNGUARDED_FIX,
} from './capability-coverage.mjs';
import { budgetReport } from './flow-log.mjs';
import { resolveAppRoot } from './lib/app-root.mjs';
import { assetPaths, forgeRoot } from './lib/assets.mjs';
import { parseForgeJson, runForge } from './lib/run-forge.mjs';
import { seedAgreement } from './lib/seed-agreement.mjs';
import { semanticProofReport } from './lib/semantic-proof.mjs';
import { PARSER_UNAVAILABLE, SCAN_TRUNCATED, UNPARSABLE_SOURCE, auditTsxSources } from './lib/tsx-ast.mjs';
import { navigationAccessGate } from './navigation-access.mjs';
import { extractContract } from './render-app.mjs';
import { surfaceKindGate } from './surface-kind.mjs';
import { rowVisibilityGate } from './row-visibility.mjs';
import { relationAccessGate } from './relation-access.mjs';
import { assignmentReachabilityGate } from './assignment-reachability.mjs';
import { numericReferenceGate } from './numeric-references.mjs';
import { nocodeObservationKey, sealObservation, validObservation } from './lib/observation-evidence.mjs';
export { nocodeObservationKey } from './lib/observation-evidence.mjs';

// `photographs` joins them for the same reason, measured rather than argued: forge's gate
// follows a page's imports exactly one level, and this skill's chain is
// `pages/views/<id>.tsx` → `ViewRenderer` → the structure → `RecordThumb`, which is three.
// Reproduced against the gate directly on an app root of that exact shape, with a seeded
// photograph and a `RecordThumb` that renders `<img>`: `fail`, "the photograph is in the
// data and the product never shows it", about a product that shows it. Deepening the
// gate's own following is not the repair — `ViewRenderer` imports every structure,
// `toc-landing-view` among them, so at two levels every page in every product would clear
// the gate on a picture drawn by a structure it never dispatches to, which is the same
// gate with the answer inverted.
//
// What holds the waived half up is this repo's own tests rather than a promise:
// `tests/image-field-drawn.test.mjs` pins that the field-render image branch draws a
// `RecordThumb`, and `RecordThumb` is what nine structures render a record's photograph
// through. A hand-authored page is not covered by any of that, and is reinstated below.
const NOT_APPLICABLE_BY_DESIGN = new Set(['projection', 'authorship', 'photographs']);

// What makes the waiver true, checked rather than assumed.
//
// The waiver's whole argument is "every page here is three lines of pass-through, so a
// gate that reads page source is reading the wrong file". That argument is about the
// files, and it stops being true the moment somebody replaces one — which is exactly the
// workflow this skill invites for a ToC product: generate the skeleton, then author the
// landing page by hand. An unconditional `Set` keeps waiving after that, so the findings
// that *are* about the authored page (`missing create entry`, `missing empty state`,
// `missing delete control`) get filed under `notApplicableByDesign` and nobody sees them.
//
// So the waiver is per-problem now, not per-gate: forge's `projection` row carries
// `problems[].file`, and a problem whose file still renders `<ViewRenderer>` is waived
// while one whose file does not is reinstated and counts toward pass/fail. A problem the
// row does not attribute to a file stays waived — this only ever un-waives what it can
// point at.
//
// "Still the renderer's markup" is `rendersRendererSurface` from capability-coverage —
// `<ViewRenderer>`, or one of the surfaces it dispatches to handed the View directly —
// not a regex of its own: the two files ask the identical question of the identical
// files, and the local copy asked it of the raw text — so a page whose only mention of
// the renderer sat in a comment about the page it used to be read as generated, and every
// forge finding against it stayed waived. It asks the same question of the same *function*
// too, now — a `return <ViewRenderer …>` in a helper the page never calls is not the
// scaffold's pass-through either, and used to collect the waiver just as well — and of
// the same *render*: `if (ready) return <ViewRenderer …>; return <Hero />;` is mostly a
// bespoke page, and waiving forge's findings on it hid them from the half that is.
// The page files one problem is about. `projection` and `authorship` name a single
// `file`; `photographs` is per entity and names every page of it under `pages`.
// 首页瓦片会印出来的那类数字。刻意只收「量」而不收「统计/指标/报表」这种泛词：后者出现在
// 几乎每一份 ToB 请求里，收进来这条信号就会对着所有产品响，等于没说。
const FIGURE_WORDS =
  /总花费|总费用|总金额|总额|总计|合计|总数|总量|人均|占比|环比|同比|趋势|完成率|达成率|核心指标|\bKPI\b/giu;

function filesOf(problem) {
  if (typeof problem?.file === 'string' && problem.file) return [problem.file];
  return (problem?.pages ?? []).filter(page => typeof page === 'string' && page);
}

async function handAuthoredPages(appRoot, files) {
  const authored = new Set();
  for (const file of files) {
    try {
      // Through the delegation, for the same reason `readPageSources` follows it: a page
      // whose whole body is `return <PlateSearchConsole />` renders whatever that file
      // renders, and reading the three lines here answered "hand-authored" for a page whose
      // delegate hands its View straight to `EntityListView`. Both halves of this response
      // have to resolve the page the same way or they contradict each other on one file —
      // measured: `capabilities` passed (it follows) while `projection` reinstated 28
      // findings (it did not).
      const source = await renderedSourceOf(appRoot, file);
      // The renderer's markup, however the page reached it. A page that hands its View to
      // `EntityListView` renders the same empty state, the same create entry and the same
      // field projection the pass-through does, so reinstating those findings against it
      // asks it to hand-roll what it is already rendering — the one repair that makes the
      // product worse. `pageGuardGaps` still asks the narrower question, because none of
      // those surfaces refuses a route.
      if (!rendersRendererSurface(source)) authored.add(file);
    } catch {
      // A file the gate names and this app does not have. Not something to reinstate on.
    }
  }
  return authored;
}

/**
 * Split the two waived gates into what the waiver still covers and what it no longer does.
 *
 * Returns `{ waived, reinstated }` — both arrays of gate rows, each carrying only its own
 * half of `problems`. A gate with no `problems` at all (a passing `authorship`, say) is
 * waived whole, as before.
 */
export async function splitWaivedGates(appRoot, rows) {
  const files = [...new Set(rows.flatMap(row => (row.problems ?? []).flatMap(filesOf)))];
  const authored = await handAuthoredPages(appRoot, files);
  // Every page it names, not any: a `photographs` finding is one-directional over the
  // entity's whole page set — one `<img>` anywhere in them clears it — so a set with a
  // pass-through page still in it is a set the shared renderer draws the picture in, and
  // the finding is forge's one-level import following again rather than this page's fault.
  const isMine = problem => {
    const pages = filesOf(problem);
    return pages.length > 0 && pages.every(page => authored.has(page));
  };
  const waived = [];
  const reinstated = [];
  for (const row of rows) {
    const problems = row.problems ?? [];
    const mine = problems.filter(isMine);
    const theirs = problems.filter(problem => !isMine(problem));
    if (mine.length > 0) {
      reinstated.push({
        ...row,
        problems: mine,
        scope: 'These pages no longer render through `ViewRenderer`, so the reason this gate is '
          + 'waived here does not cover them. They are hand-authored files judged as forge judges '
          + `any authored page: ${[...new Set(mine.flatMap(filesOf))].join(', ')}.`,
      });
    }
    if (theirs.length > 0 || problems.length === 0) waived.push({ ...row, ...(problems.length > 0 ? { problems: theirs } : {}) });
  }
  return { waived, reinstated };
}

// `--browser` used to be one call with the `--static` flag dropped, and it never once
// opened a browser. The chain: `forge verify` without `--static` reaches
// `browserPassRefusal` (stages.mjs), which returns `blocked` when *any* gate is
// fail/blocked — and `authorship`/`projection` always are here, for the documented
// reason above. So the opt-in reported a static block and the pass never ran.
//
// The fix is two calls, not one flag. `--force-browser` would open the browser, but on
// its own it is the wrong instrument twice over: it ignores every failing gate, not
// just the two this skill has argued are inapplicable (a real typecheck or contract
// failure would sail through), and it separately switches off forge's own convergence
// refusal — the `repair-required` / `stalled` brake that stops a loop with no progress
// from running forever.
//
// So: run the static gates alone first and judge them with this skill's own filter. Only
// once everything except those two is green does `--force-browser` get used, and at that
// point the set it actually waives is exactly {authorship, projection}. The second call
// re-runs the static gates (~7s, wasted) — cheap enough to prefer over a blunt flag.
// The convergence brake it disables has to come back as this skill's own loop; until
// that exists, a caller asking for `--browser` gets one pass, not a loop.

// Every page file the scaffold wrote, with its current contents. `pages/views` is where
// `render-app.mjs` puts them and where a hand-authored replacement would go.
//
// It is not the only place a page can end up. A route is a line in `App.tsx`, and a run
// that authors `pages/PlateSearchConsole.tsx` and points `<Route path="/plate-search">`
// at it has moved the page out of this directory. Reading the directory alone then reads
// the wrong file in the one direction that matters: the generated pass-through still
// sitting at `pages/views/plate-search.tsx` renders through `ViewRenderer`, so it carries
// every guard by construction, and the authored page it no longer routes to carries
// none. Measured on a delivered run: `capabilities.unguarded` went from naming that page
// to `pass`, and the `projection` waiver came back, because both were looking at a file
// the product does not render.
//
// So the route decides, and `routedPageFile` in forge's own `page-projection.mjs` is what
// answers it -- the same resolution the `projection` gate uses, so the two cannot disagree
// about which file is the page. A view whose route resolves elsewhere replaces its
// pass-through in this list rather than joining it: the pass-through is dead code, and
// reporting it as a guarded page is the false green this exists to close.
// Exported because `guard-pages` repairs exactly the files this collects, and asking the
// question a second time is a second answer waiting to drift — the reason `delegatesTo`
// and `rendersThroughRenderer` are shared rather than copied. Each page carries the View
// it is the page *of*, which is what a repair needs and what the gap report does not.
export async function readPageSources(appRoot, contract) {
  const dir = path.join(appRoot, 'client/src/pages/views');
  let names = [];
  try {
    names = (await readdir(dir)).filter(name => name.endsWith('.tsx'));
  } catch {
    return [];
  }
  const pages = new Map();
  for (const name of names) {
    try {
      const file = `client/src/pages/views/${name}`;
      const viewId = name.slice(0, -'.tsx'.length);
      pages.set(file, { file, viewId, source: await readFile(path.join(dir, name), 'utf8') });
    } catch {
      // Unreadable is not evidence of anything; skip it rather than report a page as unguarded.
    }
  }
  const routed = await routedPageResolver();
  for (const view of contract?.app?.views ?? []) {
    if (!view?.id || !routed) continue;
    const declared = `client/src/pages/views/${view.id}.tsx`;
    let file;
    try {
      file = await routed(appRoot, view);
    } catch {
      continue;
    }
    if (!file || file === declared) continue;
    try {
      const source = await readFile(path.join(appRoot, file), 'utf8');
      pages.delete(declared);
      pages.set(file, { file, viewId: view.id, source });
    } catch {
      // The route names a file that is not there; the `routes` gate owns that, not this one.
    }
  }
  // A page that hands its whole render to a component it imports is guarded where that
  // component is. `scaffold` keeps rewriting `pages/views/<id>.tsx`, so an author who wants
  // the file back writes the bespoke part beside it and delegates — the shape
  // `references/changing-generated-code.md` produces — and reading only the delegating
  // three lines reports guards that are one file away as absent. The repair such a report
  // asks for (a `ReadGate` in the three-line file) guards nothing the delegate had not
  // already guarded.
  for (const [file, page] of [...pages]) {
    const delegation = delegatesTo(page.source);
    const target = delegation && resolveModule(file, delegation.specifier);
    if (!target) continue;
    for (const extension of ['.tsx', '.ts', '/index.tsx', '/index.ts']) {
      const source = await readFile(path.join(appRoot, target + extension), 'utf8').catch(() => null);
      if (source === null) continue;
      pages.delete(file);
      pages.set(target + extension, { file: target + extension, viewId: page.viewId, source });
      break;
    }
  }
  return [...pages.values()];
}

/**
 * The source that actually renders this page: its own, or its delegate's.
 *
 * One resolution, used by the waiver split and by the guard report, because they are asking
 * about the same file and two answers is one contradiction waiting for a page to find.
 */
async function renderedSourceOf(appRoot, file) {
  const own = await readFile(path.join(appRoot, file), 'utf8');
  const delegation = delegatesTo(own);
  const target = delegation && resolveModule(file, delegation.specifier);
  if (!target) return own;
  for (const extension of ['.tsx', '.ts', '/index.tsx', '/index.ts']) {
    const source = await readFile(path.join(appRoot, target + extension), 'utf8').catch(() => null);
    if (source !== null) return source;
  }
  return own;
}

// `@/foo` -> `client/src/foo`, `./foo` -> beside the page. Anything else — a bare package
// name — is not this app's own file and is not followed.
function resolveModule(from, specifier) {
  if (specifier.startsWith('@/')) return path.posix.join('client/src', specifier.slice(2));
  if (specifier.startsWith('.')) return path.posix.normalize(path.posix.join(path.posix.dirname(from), specifier));
  return null;
}

// forge's route resolution, or nothing. Absent only when this install cannot resolve forge
// at all, which `doctor` refuses the run over long before a verify -- so the fallback is
// the directory scan, exactly what this function did before.
async function routedPageResolver() {
  try {
    const forge = await forgeRoot();
    const mod = await import(path.join(forge, 'scripts/page-projection.mjs'));
    return typeof mod.routedPageFile === 'function' ? mod.routedPageFile : null;
  } catch {
    return null;
  }
}

// The one question the waived `projection` gate was the only thing asking.
//
// It waives that gate because its *evidence* is a View's own page-file source, which here
// is three lines of pass-through. The question is not waived with it: whether every verb
// this contract declares reaches a control somebody can press is answerable from the
// contract plus this skill's own two tables (`archetype-map.mjs`, `render-capabilities.mjs`).
// A product was delivered and scored `删除模板 20 分得 0 —— 无删除入口` with every static
// gate green, because nothing here asked it.
//
// `warn`, never `fail`. Measured across the 416 shipped packs, 953 of 1,144 maintained
// entities are missing a verb their roles grant — blocking on that would block four
// products in five, and a gate everybody bypasses checks nothing.
/**
 * `entity -> provenance` out of `forge/brief.json`, or an empty map when there is none.
 *
 * The brief lives beside the app, not inside it, and `appRoot` is `<root>/generated-app`
 * on every normal run and `<root>` on a flat one — so both are tried. A missing or
 * unreadable brief is not a failure here: it makes `unbuilt` unanswerable, and an
 * unanswerable question is reported by not being asked.
 */
async function requestProvenance(appRoot) {
  for (const candidate of [
    path.join(appRoot, '..', 'forge', 'brief.json'),
    path.join(appRoot, 'forge', 'brief.json'),
  ]) {
    try {
      const brief = JSON.parse(await readFile(candidate, 'utf8'));
      const entities = brief?.domain?.entities;
      if (!Array.isArray(entities)) continue;
      return new Map(entities
        .filter(entity => entity?.name && entity?.provenance)
        .map(entity => [entity.name, entity.provenance]));
    } catch {
      // 下一个候选位置。
    }
  }
  return new Map();
}

export async function capabilityReport(appRoot) {
  let contract = null;
  try {
    contract = JSON.parse(await readFile(path.join(appRoot, 'industry/final-app-definition.json'), 'utf8'));
  } catch {
    return { status: 'skip', detail: 'no compiled contract to read' };
  }
  const audience = contract?.audience === 'toc' ? 'toc' : 'tob';
  // Which entities the request itself named. forge writes this at brief, one `provenance`
  // per entity, and until now nothing on this side of the flow read it: a `grep provenance`
  // over the whole skill returned one hit, in an unrelated comment. Without it `unbuilt`
  // cannot be asked, because "the request named this" is not a fact the compiled contract
  // carries.
  const provenance = await requestProvenance(appRoot);
  const { undrawable, unsurfaced, unbuilt, frozenLogs, unstamped } = capabilityGaps(contract, { audience, provenance });
  const pages = await readPageSources(appRoot, contract);
  const unguarded = pageGuardGaps(pages);
  // Which pages this run wrote itself. `splitWaivedGates` asks the identical question of
  // the identical files, but only of files some *other* gate already complained about — so
  // a hand-authored page that happens to draw cleanly is invisible to it, and to everything
  // else here. Measured on a delivered ToC run: 11m30s of a 26m47s run went into bespoke
  // page files, one of which appended a second, unbacked 套餐 section below the landing
  // page, and no line of any report mentioned that a page had been authored at all.
  //
  // Report-only, and deliberately. A landing page sometimes has to be authored, forge
  // judges an authored page on its own merits, and this skill has no business failing a
  // product for a file somebody meant to write. What it does have business doing is saying
  // the number out loud: every authored page costs the `projection`/`authorship` waiver
  // that makes this flow fast, and the flow's own premise — `scaffold` leaves no page for
  // you to author — stops being true one file at a time, silently.
  const authored = [];
  for (const page of pages) {
    const source = await renderedSourceOf(appRoot, page.file).catch(() => page.source);
    if (!rendersRendererSurface(source)) authored.push(page.file);
  }
  if (undrawable.length === 0 && unsurfaced.length === 0 && unguarded.length === 0
    && authored.length === 0 && unbuilt.length === 0 && frozenLogs.length === 0
    && unstamped.length === 0) {
    return { status: 'pass', detail: 'every declared CRUD verb reaches a control the renderer draws' };
  }
  return {
    status: 'warn',
    ...(undrawable.length > 0 ? { undrawable } : {}),
    ...(unsurfaced.length > 0 ? { unsurfaced } : {}),
    ...(unbuilt.length > 0 ? {
      unbuilt,
      unbuiltCost: `${unbuilt.length} entit(ies) the request named by name — `
        + `${unbuilt.map(entry => entry.label).join('、')} — have a table, a tRPC router and `
        + 'no page. Read this one before the rest of this block: `unsurfaced` and `undrawable` '
        + 'are the corpus\'s normal state (953 of 1,144 maintained entities are missing a '
        + 'granted verb), and this is not. Nothing else in this run reports it: the request\'s '
        + 'own coverage question is answered at `brief`, and after `scaffold` nobody asks it '
        + 'again.',
    } : {}),
    ...(frozenLogs.length > 0 ? {
      frozenLogs,
      frozenLogsCost: `${frozenLogs.length} 个页面上的「记录」此后永远只有种子行 —— `
        + `${frozenLogs.map(entry => entry.label).join('、')}。和 \`unbuilt\` 一样,这一条读在 `
        + '`unsurfaced`/`undrawable` 前面:那两条是语料的常态,这一条不是(1,399 个可见实体里 73 个,'
        + '5.2%)。它也是**用起来**才看得见的一类 —— 打开产品,页面有数据,操作一遍,数据没变;'
        + '一份交付的安防控制台在「重复操作与可恢复性」上只丢了这一条。',
    } : {}),
    ...(unstamped.length > 0 ? {
      unstamped,
      unstampedCost: `${unstamped.length} 个按状态命名的时间戳从不被写 —— `
        + `${unstamped.map(entry => `${entry.entity}.${entry.field}`).join('、')}。记录会推进到`
        + '那个状态,而这一列在每一行都留空,于是没有东西能按「什么时候」排序或对账。'
        + '服务端一直做得到(`transitionSideEffectValues`),缺的是契约把 `sideEffects` 说出来 —— '
        + '语料里 6 个这样的字段,被写的是 0 个,因为这个键此前不在任何一份载荷文档里。',
    } : {}),
    ...(unguarded.length > 0 ? { unguarded, unguardedFix: UNGUARDED_FIX } : {}),
    ...(authored.length > 0 ? {
      authored,
      authoredCost: `${authored.length} of ${pages.length} page(s) no longer render through `
        + '`ViewRenderer`. Each one leaves the waived half of this response — `projection`, '
        + '`authorship`, `photographs` — no longer waived for itself, and is judged as forge '
        + 'judges any authored page. If the generated page was wrong, the repair that keeps '
        + 'the waiver is the contract: `nocode extend` for a missing view or verb, the view\'s '
        + '`kind` for the wrong shape, the landing plan for a `toc` front door.',
    } : {}),
    why: 'A capability the contract declares that the product does not offer, or an '
      + 'authorization the product stopped performing. `unguarded`: a hand-authored page that '
      + 'renders neither `ViewRenderer` nor `ReadGate`, so nothing on it refuses a role the '
      + 'contract denies — the server still does, the page no longer does. `undrawable`: the '
      + 'View declares the verb and the component it renders as has no control for it. '
      + '`unsurfaced`: the roles grant the verb on an entity this product does maintain, and no '
      + 'View over it declares it — so the server implements it, the renderer would draw it, and '
      + 'nothing asks for it. This is the shape one delivered product was scored 0/20 on.',
    note: 'A warning, not a failure: it is also the shipped corpus\'s normal state (953 of 1,144 '
      + 'maintained entities). Read the entries — each one names the Views that could carry the '
      + 'verb and what to do instead if the omission was deliberate.',
  };
}

// `seeding`: 计划声明了记录、而应用自己的播种器会把整个实体丢掉，就是一个开局全空
// 却自称有数据的页面。判 `fail` 而不是 `warn`：它有一个确定的、机械的修法
// （把那些实体标成 `empty-state`，`nocode fixtures` 现在会自己做），
// 而不修的后果是产品里一整页什么都没有。
//
// 装载不了规则时判 `fail` 并说明原因，不判 `pass`。一个没跑起来的检查报通过，
// 报的是它没有检查过的东西 —— 这道门存在的理由本身就是一次「静态全绿、浏览器 failed」。
// 一条丢弃写成一句能照着改的话。`cause` 由 `seedAgreement` 用真播种器分出来。
function seedingProblem(row) {
  const head = `${row.entity}: fixture-plan.json 写了 ${row.records} 条记录，本地 provider 一条都不会播种，`
    + '这个实体的每个页面都开局全空。';
  if (row.cause === 'plan-missing') {
    return head
      + '成因是 **`industry/domain-plan.json` 里没有这个实体**：播种器按名字在那份计划里找它，'
      + '找不到就整个条目丢掉，和 `primaryField`、和记录的值都无关。'
      + (row.inContract
        ? '`industry/domain-contract.json` 与 `server/manus-domain/plan.ts` 里都有它 —— 这是老版 '
          + '`nocode extend` 的遗留：它重写了那两份、没有写回 `domain-plan.json`，而 `preview`、'
          + '`smoke`、`fixtures --apply` 的种子重放和这道门读的都是后者。修法不经 derive、不经 '
          + 'scaffold：把 `server/manus-domain/plan.ts` 里 `domainPlan` 那个对象原样写成 '
          + '`industry/domain-plan.json`（两者本就该是同一份），再 `nocode fixtures --apply` 重放种子。'
        : '契约里也没有它 —— 计划写了一个契约不认识的实体名，改 `fixture-plan.json` 里的 `entity`，'
          + '或者用 `nocode extend` 把它声明出来。');
  }
  if (row.cause === 'identity') {
    return head
      + `成因是 identity：计划把这个实体的 \`primaryField\` 记成 \`${row.identityField}\`，`
      + '而它不是这个实体声明过的字段，所以没有任何一条记录**可能**带上它 —— '
      + '播种器的丢弃规则是 `data[entity.primaryField] === undefined`。'
      + '源头是 payload 没有声明 `primaryField`（`domain-plan.mjs` 的回退曾经是 `?? \'id\'`）：'
      + '在 payload 里给这个实体声明 `primaryField`，然后重新 derive + scaffold。';
  }
  if (row.cause === 'record') {
    return head
      + `成因是记录级：\`${row.identityField}\` 是声明字段、实体本身也能播种，`
      + '但这些记录里没有它的值。`nocode fixtures --review` 把值补上（identity 一栏不能为空），'
      + '再 `--apply --reviewed`；不需要重新 scaffold。';
  }
  if (row.cause === 'entity-name') {
    return head
      + '成因是**这个实体的名字**：播种器把名字或标签里带「一个人自己的档案」那类词的实体'
      + '整个挡在外面（`demo-fixtures.ts` 的 `strictlyPrivateEntity`：employee / customer / '
      + 'patient / user / account / cart / 员工 / 客户 / 用户 / 账户 …），而这条规则是'
      + '`isOperatorManagedEntity` 的**第一行**——命中之后，「补状态机、补 transitions、'
      + '拆开 `access: \'*\'`」那三件事一件都不会被读到。已实测：照着补一轮 `redomain`，'
      + '结果一个字没变。'
      + '两条真正走得通的路：一是把**实体名**改成它在这个产品里的角色（`Employee` → '
      + '`Participant`、`Customer` → `Account`… 读者看到的 `label` 可以一个字不动，'
      + '判据同时读名字和标签，所以标签里也不能留那个词）；'
      + '二是接受这一页开局为空，让演示数据经由产品自己的新建流程产生。'
      + '这条规则是刻意的——伪造一条别人提交的私人记录比一个空页面更糟——所以它不该被绕过，'
      + '只该被认出来。';
  }
  return head
    + '成因是实体级：播种器把整个实体挡在外面。注意这**不能**靠把它改成 `mode: "empty-state"` 解决 —— '
    + 'forge 的 `fixtureProblems` 会以 `modeRequired: "initial-data"` 拒绝那份计划，两条规则'
    + '当面顶牛，没有第三步可走。要么让播种器认它（`demo-fixtures.ts` 的 '
    + '`isOperatorManagedEntity`：一个非公开角色读它、被授予 transitions、且它有状态机），'
    + '要么改合同让它不再是那种实体。浏览器 QA 会把这一条分歧报成十几条看起来像渲染缺陷的发现。';
}

/**
 * 产品自己那套 vitest，跑一遍。
 *
 * 理由写在调用点上。这里只说两个尺度:超时给 180 秒(实测一个 13 条用例的产品是 2.4 秒,
 * 而一个大产品的 `collect` 会比它自己慢),以及**装不上依赖时 skip 不是 pass** —— 一道没跑的
 * 门报绿,和它报红一样会误导人,只是方向相反。
 */
export async function productTestGate(appRoot) {
  const runner = path.join(appRoot, 'node_modules/.bin/vitest');
  try {
    await stat(runner);
  } catch {
    return {
      gate: 'product-tests',
      status: 'skip',
      detail: '产物里没有装依赖，这套测试跑不起来（`forge install` 之后再跑一次 verify）',
    };
  }
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const run = promisify(execFile);
  try {
    // `--passWithNoTests`:生成器**故意**会写出一份没有断言的探针文件。
    //
    // 它自己的头两行说得很清楚:「这份契约里没有可以走完一条关键路径的形状(没有实体,
    // 或者没有角色持有整套动词),所以这里没有断言。一条恒真的断言比没有断言更坏」。
    // 而 vitest 默认把「文件里没有 suite」当失败,于是这道门在一个**按设计**没有可探形状
    // 的产品上报红,报的还是 `No test suite found in file …` —— 一句读起来像生成器坏了的话。
    //
    // 实测:一份单实体、单角色(read/create/update,没有 delete、没有 `access: "*"`)的
    // 后台,生成器三段探针一段都没写,`verify` 被这条拦死。
    //
    // 这不是放宽:真的红了的断言照旧红,`Tests N passed` 照旧数得出来,这一行只是不再把
    // 「没什么可测」读成「测挂了」。真正该修的是上游那三段的入选条件太窄,那是另一件事。
    const { stdout } = await run(runner, ['run', '--passWithNoTests'], {
      cwd: appRoot, timeout: 180_000, maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, CI: '1' },
    });
    // eslint-disable-next-line no-control-regex
    const counted = /Tests\s+(\d+) passed/u.exec(stdout.replace(/\u001b\[[0-9;]*m/gu, ''));
    return {
      gate: 'product-tests',
      status: 'pass',
      detail: counted
        ? `产品自带的 ${counted[1]} 条断言全部通过`
        : '产品自带的探针里没有断言 —— 生成器说这份契约没有可以走完一条关键路径的形状'
          + '（没有实体，或者没有角色持有整套动词）。不是失败，但也不是证据。',
    };
  } catch (error) {
    // 颜色码剥掉。vitest 判定自己在管道里就不上色,而这里给了它一个 `CI=1` 的环境还是会 ——
    // 留着的话这一行读出来是 `\u001b[31m× domain behaviour...`,等于没报。
    const output = `${error?.stdout ?? ''}\n${error?.stderr ?? ''}`
      // eslint-disable-next-line no-control-regex
      .replace(/\u001b\[[0-9;]*m/gu, '');
    // 只留失败那几行。整份 vitest 输出是几百行，而要读的是「哪条红了、为什么」。
    const lines = output.split('\n')
      .filter(line => /FAIL|AssertionError|Error:|✕|×/u.test(line))
      .slice(0, 12)
      .map(line => line.trim())
      .filter(Boolean);
    return {
      gate: 'product-tests',
      status: 'fail',
      detail: lines.length > 0 ? lines.join('\n') : `vitest 没有跑完：${error?.message ?? '未知原因'}`,
      why: '这些测试是这个流程自己生成的（`domain.behaviour.test.ts`、`contract.conformance.test.ts`）。'
        + '红了说明生成器或运行时错了，不是使用者写错了断言。',
    };
  }
}

// 这个产品实际跑在哪个数据库上 —— 只在**不是默认那档**时说话。
//
// `assets/manus-web-dev/scripts/database-target.mjs` 有三个目标(local-sqlite / mysql /
// supabase-postgres),而在 `database-request.mjs` 接线之前,两条流水线里没有一处调用它:
// 不管需求里写什么,`bootstrap-selection` 都拿 `--database-tool auto` + `--runtime auto`,
// 于是产物永远是 SQLite。verify 也报不出来 —— 它把产物自己的 capabilities 文件当作预期的
// 来源,一个「什么都没要、拿到 SQLite」的产物在内部是自洽的。
//
// 所以这道门问的是**别的东西**:目标说 mysql,那么交付出去的服务端到底会不会连 MySQL。
// 判据读运行时开关(`server/manus-domain/database.ts` 认不认 `DATABASE_PROVIDER` 与这个
// 驱动),不读 `.manus/provider-manifest.json` 里那句 `provider: "mysql"` —— 今天
// `installDatabaseProvider` 的非 supabase 分支照旧铺 local-sqlite 却把 manifest 写成
// `mysql`,只读声明的判据会当场假绿,而产品会静默地跑在 SQLite 上。这正是要拦的那一幕。
//
// 缺环境变量报 warn 不报 fail:一台开发机上没配 `DATABASE_URL` 是正常的,而它在交付说明
// 里必须被印出来。
//
// 恒产出一行,包括默认那一档。第一版只在非 SQLite 时返回一行、默认档返回 null,理由是「存量
// 产物的 results 一个字节不变」—— 而 `observation-evidence.mjs` 的 `completeRows` 要求
// `results` 与 `STATIC_GATES + OWN_GATES` **逐条对齐且等长**,所以一道时有时无的门是两头都
// 错:登记了,每个 SQLite 产品少一行,`judge --business` 对所有产品答 unscored;不登记,每个
// 非 SQLite 产品多一行,同样 unscored。而 `verify` 自己两种情况都是绿的。这正是
// `tests/own-gates-registered.test.mjs` 记着已经漏过两次的那个形状。
export async function databaseTargetGate(root, appRoot) {
  const readJson = file => readFile(file, 'utf8').then(JSON.parse).catch(() => null);
  const [record, target, manifest] = await Promise.all([
    readJson(path.join(root, 'database-target.json')),
    readJson(path.join(appRoot, '.manus/database-target.json')),
    readJson(path.join(appRoot, '.manus/provider-manifest.json')),
  ]);
  const provider = record?.provider ?? target?.provider ?? 'local-sqlite';
  if (provider === 'local-sqlite') {
    return {
      gate: 'database-target',
      status: 'pass',
      provider,
      detail: record?.source === 'flag'
        ? '本地 SQLite（构建时显式指定）：库是 `generated-app/.data/` 下的一个文件，不需要配置。'
        : '本地 SQLite（请求没点名数据库）：库是 `generated-app/.data/` 下的一个文件，不需要配置。',
    };
  }

  // 服务端那一端。门面认这个驱动,产品才真的跑在它上面。
  const facade = await readFile(path.join(appRoot, 'server/manus-domain/database.ts'), 'utf8')
    .catch(() => null);
  const driver = provider === 'mysql' ? /mysql/iu : /(?:postgres|\bpg\b|supabase)/iu;
  const switched = Boolean(facade) && /DATABASE_PROVIDER/u.test(facade) && driver.test(facade);

  const environment = record?.environment ?? { required: [], optional: [] };
  const missing = (environment.required ?? [])
    .map(entry => String(entry).split('=')[0])
    .filter(name => !process.env[name]);

  const evidence = record?.evidence?.sentence
    ? `请求原句「${record.evidence.sentence}」`
    : record?.source === 'flag' ? `命令行 ${record.evidence?.flag ?? '--database-tool'}` : '未记录来源';

  if (!switched) {
    return {
      gate: 'database-target',
      status: 'fail',
      provider,
      detail: `目标是 ${provider}(${evidence}),但 server/manus-domain/database.ts 里没有认这个驱动的`
        + '分支 —— 交付出去的服务端会连本地 SQLite,而需求要的不是它。',
      problems: [
        facade === null
          ? '读不到 server/manus-domain/database.ts,无法证明产品连的是哪个库。'
          : `${provider} 适配器没有装上:门面既要读 DATABASE_PROVIDER,也要有这个驱动的后端。`,
        `manifest 说 ${manifest?.provider ?? '(缺)'},目标说 ${provider} —— manifest 只抄目标,`
          + '它一致证明不了产品连得上。',
      ],
    };
  }
  if (missing.length > 0) {
    return {
      gate: 'database-target',
      status: 'warn',
      provider,
      detail: `目标是 ${provider}(${evidence});这台机器上 ${missing.join('、')} 没有设置,`
        + '在这里跑起来会落回本地 SQLite。交付说明里印的就是这几个。',
      environment,
    };
  }
  return {
    gate: 'database-target',
    status: 'pass',
    provider,
    detail: `目标是 ${provider}(${evidence});门面认这个驱动,必需的环境变量都在。`,
    environment,
  };
}

export async function seedAgreementGate(appRoot) {
  const report = await seedAgreement(appRoot);
  if (report.status === 'ok') {
    return {
      gate: 'seeding',
      status: 'pass',
      detail: `${report.claiming.length} 个声明了记录的实体，运行时全部会播种`,
    };
  }
  if (report.status === 'blocked') {
    return { gate: 'seeding', status: 'fail', detail: `无法核对：${report.why}`, problems: [report.why] };
  }
  return {
    gate: 'seeding',
    status: 'fail',
    detail: '计划声明了记录，运行时不会播种它们；这些实体的每个页面都开局全空',
    // 按**成因**分开说。三种成因要求的修法互不相通，而上一版对每一条都只印
    // 实体级那一种（`isOperatorManagedEntity`）—— 在一份 tob 产品上它根本到不了，
    // 于是诊断是靠读生成应用的服务端源码做出来的，花了 5 分半。
    problems: report.dropped.map(row => seedingProblem(row)),
  };
}

// 赋值的右边是什么，而不是这两个词有没有各自出现过。
//
// 第一版写成 `/documentElement\.lang\s*=/.test(main) && /CONTRACT\.locale/.test(main)`，
// 在真实模板上验证时被抓了个正着：把右值改成字面量 `"en"` 之后，两个正则依然都为真，
// 门照样报 pass。存活下来的词项不是守卫——这是本仓库已经记过一次的教训，这里又踩了一次。
//
// 第二版只看右值里的第一个标识符，于是把**未改动的真实模板**判成了红：模板里 `dir` 的
// 右值是 `RTL_LANGUAGES.has(language) ? 'rtl' : 'ltr'`，真正连着合同的是第二个标识符
// `language`，而它又是从 `resolvedLocale` 来的。所以判定要沿着右值里的**每个**标识符
// 往回走有限几跳。两个真实臂校准过：模板原样必须绿，把 `lang` 的右值换成字面量必须红。
function assignedFromContractLocale(source, property) {
  const assignment = new RegExp(`documentElement\\.${property}\\s*=\\s*([^;\n]+)`, 'u').exec(source);
  if (!assignment) return false;
  const seen = new Set();
  const pending = [assignment[1]];
  // 三跳：模板实际用到两跳（dir <- language <- resolvedLocale <- CONTRACT.locale）。
  // 给一跳余量，不给无限——无界的回溯迟早会绕回某个恰好提到 CONTRACT.locale 的地方，
  // 那就又变成"文件里出现过"而不是"这条赋值用到了"。
  for (let hop = 0; hop < 3 && pending.length > 0; hop += 1) {
    const next = [];
    for (const expression of pending) {
      if (/CONTRACT\.locale/u.test(expression)) return true;
      for (const identifier of expression.match(/[A-Za-z_$][\w$]*/gu) ?? []) {
        if (seen.has(identifier)) continue;
        seen.add(identifier);
        const declared = new RegExp(`(?:const|let|var)\\s+${identifier}\\s*=([^;]+)`, 'u').exec(source);
        if (declared) next.push(declared[1]);
      }
    }
    pending.length = 0;
    pending.push(...next);
  }
  return false;
}

// 门名是 `document-language` 而不是 `locale`：forge 自己已经有一道 `locale` 门
// （`authored-locale.mjs`，查的是页面里手写的外文字符——完全不同的问题）。同名两行会让
// 任何按 gate 名索引的地方把它们混起来，包括本文件 `failedGates` 那一行。
// `tests/gate-names.test.mjs` 扫 forge 的脚本，撞名就红。
// 文档语言这一问，答案只能来自合同，不能来自被测物自己。
//
// 同类技能三天前刚给它的浏览器检查加了一条 `--language`，并把规则写死在文档里：
// 期望值取自 brief 或需求映射，**"never by copying the current document's `lang`"**，
// 然后拿渲染出来的 `<html lang>` 去撞它。这条规则是本仓库付过两次学费的：
// index.html 一直硬编码 `lang="en"` 且从不设 `dir`，每个 RTL locale 都以 LTR 出货；
// 另外 5 个模板文件把界面文案写死、无视 `CONTRACT.locale`。两次都不是"检查判错了"，
// 是根本没有一条检查在问"这个应用最终说自己是什么语言"。
//
// 一个从 `<html lang>` 读期望、再拿 `<html lang>` 去比的检查恒为真——本仓库也出过
// 两个这种同义反复的 guard。所以这里的期望固定来自 `client/src/contract.ts` 的
// `locale`（浏览器真正会读到的那一份），index.html 的字面量只是被检查的对象。
//
// 静态门，不是浏览器门：答案在编译产物里已经确定，几毫秒读得出来，没必要花几分钟。
// 产品说这门语言，而它的界面文案不是这门语言。
//
// 渲染器的 chrome（搜索框、导出、空态、对话框、导入向导…）走 `pick({ en, zh, ja, … })`，
// **逐字符串**退回英文。这是对的设计，也正因为逐条退回，一门只补了一半的语言在页面上看
// 不出来：一半按钮是本地语言，一半是 English，而每一道门都是绿的。交付出去的 tr-TR 经销商
// 控制台就是这样——实体标签、选项、状态全是土耳其语，按钮写着 New / Edit / Delete。
//
// `scaffold` 一直在量这件事（`localeCopyCoverage`），但只写成一行提示。现在它是一道门：
// 产品声明了哪门语言，那门语言的文案就得是齐的。补法是「在拥有那条字符串的文件里，给
// 已有的 `en:` 旁边加一条」，没有注册表也没有构建步骤。
// 声明过的调色板有没有真的编译进产品。
//
// `create-vite-app.mjs` 的主题编译在 `advisory` 模式下是**可以失败的** —— 失败就回落到模板
// 自带的灰色 oklch 调色板,产品照样跑得起来。问题在于失败过去不留任何痕迹:`business-theme.css`
// 不写,28 道门全绿,而请求逐字要求的「黑色和橙色」一个 token 都没落地,只有打开浏览器才知道。
// 实测触发形状:载荷把 typography 的 `family` 写成 `"Inter"` 而不是一整条字体栈。
//
// 现在那一步会留下 `industry/visual-theme-error.json`,这道门只是把它读出来。回落本身仍然
// 合法,所以这里是 `fail` 而不是 block:产品能交付,但没人可以说「不知道」。
// 名字在 `create-vite-app.mjs` 里也有一份(`VISUAL_THEME_ERROR_FILE`)。这里不跨包 import:
// nocode 是把 forge 装进自己包里的,跨 `assets/` 的 specifier 在安装态解析不到。
const VISUAL_THEME_ERROR_FILE = 'visual-theme-error.json';

export async function visualThemeGate(appRoot) {
  const errorPath = path.join(appRoot, 'industry', VISUAL_THEME_ERROR_FILE);
  const report = await readFile(errorPath, 'utf8').then(JSON.parse).catch(() => null);
  if (!report) return { gate: 'visual-theme', status: 'pass', detail: '主题按声明编译进了产品' };
  return {
    gate: 'visual-theme',
    status: 'fail',
    detail: `声明的 visualSystem 没有编译成主题：${report.why}。`
      + '产品回落到了模板默认调色板，请求里写下的颜色一个都没有生效。',
    problems: [report.why],
    fix: 'typography 的 `family` 要的是一整条 CSS 字体栈（`"Inter", "Noto Sans SC", system-ui, sans-serif`），'
      + '不是单个字族名；五个 colorTokens（canvas/surface/text/accent/border）要写全。'
      + '改完重跑 derive 与 scaffold，`client/src/business-theme.css` 出现即为生效。',
  };
}

export async function interfaceCopyGate(appRoot) {
  let locale = null;
  try {
    const { extractContract } = await import('./render-app.mjs');
    locale = extractContract(await readFile(path.join(appRoot, 'client/src/contract.ts'), 'utf8')).locale ?? null;
  } catch {
    return { gate: 'interface-copy', status: 'skip', detail: '读不出合同里的 locale' };
  }
  if (!locale) return { gate: 'interface-copy', status: 'skip', detail: '合同没有声明 locale' };
  const { localeCopyCoverage } = await import('./render-app.mjs');
  const coverage = await localeCopyCoverage(locale);
  if (!coverage || coverage.total === 0) {
    return { gate: 'interface-copy', status: 'skip', detail: '没有可量的文案点' };
  }
  if (coverage.covered >= coverage.total) {
    return {
      gate: 'interface-copy',
      status: 'pass',
      detail: `${coverage.language} 的界面文案 ${coverage.covered}/${coverage.total} 齐全`,
    };
  }
  return {
    gate: 'interface-copy',
    status: 'fail',
    detail: `产品声明 ${locale}，而渲染器只有 ${coverage.covered}/${coverage.total} 条界面文案`
      + `写成了 ${coverage.language}；其余 ${coverage.total - coverage.covered} 条会逐条退回英文，`
      + '所以页面上一半是这门语言、一半是 English，而没有任何一道别的门看得见。',
    problems: [`template-fragment 里每个 \`pick({ … })\` 都要有一条 \`${coverage.language}:\`。`
      + '补法是在拥有那条字符串的文件里，给已有的 `en:` 旁边加一条——没有注册表，也没有构建步骤。'],
  };
}

export async function localeWiringGate(appRoot) {
  const client = path.join(appRoot, 'client');
  let locale = null;
  try {
    const { extractContract } = await import('./render-app.mjs');
    locale = extractContract(await readFile(path.join(client, 'src/contract.ts'), 'utf8')).locale ?? null;
  } catch (error) {
    // 读不出合同不等于"语言没问题"。它等于这条检查没跑起来——按跑不起来报，别按通过报。
    return {
      gate: 'document-language',
      status: 'fail',
      detail: `无法读出合同里的 locale，这条检查没能执行：${String(error?.message ?? error).slice(0, 200)}`,
      problems: ['client/src/contract.ts 读不出或不是 `export const CONTRACT: AppContract = <json> as const;` 的形状，'
        + '文档语言无从核对。这是检查未执行，不是检查通过。'],
    };
  }
  // 缺文件不是"接线缺失"，是这条检查没有可读的对象。两者报成同一句话，就又变成了
  // 「检查没跑起来被读成产品结论」——本文件另外两处正是为修这个而改的。
  const missing = [];
  const html = await readFile(path.join(client, 'index.html'), 'utf8')
    .catch(() => { missing.push('client/index.html'); return null; });
  const main = await readFile(path.join(client, 'src/main.tsx'), 'utf8')
    .catch(() => { missing.push('client/src/main.tsx'); return null; });
  if (missing.length > 0) {
    return {
      gate: 'document-language',
      status: 'fail',
      detail: `文档语言无从核对：${missing.join('、')} 读不到`,
      problems: [`${missing.join('、')} 不存在或读不出，这条检查没能执行。`
        + '报成未执行而不是未接线：前者要修的是这个 app 为什么不完整，后者要修的是 main.tsx。'],
    };
  }
  const declared = /<html[^>]*\slang=["']([^"']*)["']/u.exec(html)?.[1] ?? null;
  const wired = assignedFromContractLocale(main, 'lang') && assignedFromContractLocale(main, 'dir');
  if (!locale) {
    return {
      gate: 'document-language',
      status: 'fail',
      detail: `合同没有 locale，应用只会沿用 index.html 里写死的 lang="${declared ?? 'en'}"`,
      problems: [`合同的 \`locale\` 是空的，而 main.tsx 只在它非空时才设 \`documentElement.lang\`/\`dir\`。`
        + `于是无论界面实际是什么语言，文档都对外自称 "${declared ?? 'en'}" 且方向恒为 LTR：`
        + 'RTL 语言整体以 LTR 出货，拼写检查和浏览器原生校验气泡也全部走错语言。'
        + '要么让 derive/pack 给出 app.locale，要么显式声明它——不要靠 index.html 的字面量兜底。'],
    };
  }
  if (!wired) {
    return {
      gate: 'document-language',
      status: 'fail',
      detail: `合同说 ${locale}，但 main.tsx 没有从 CONTRACT.locale 设置 documentElement.lang`,
      problems: [`合同的 locale 是 "${locale}"，文档语言却不由它决定。`
        + `index.html 出货时写的是 lang="${declared ?? '(未声明)'}"，没有任何代码改写它，`
        + '这份产品对外自称的语言就是模板的默认值，不是它自己的。'
        + 'main.tsx 应当从 `CONTRACT.locale` 同时设置 `documentElement.lang` 与 `dir`。'],
    };
  }
  const agrees = declared === locale;
  return {
    gate: 'document-language',
    status: 'pass',
    detail: agrees
      ? `合同与 index.html 都是 ${locale}`
      : `合同是 ${locale}；index.html 出货的 lang="${declared ?? '(未声明)'}" 由 main.tsx 在启动时按合同改写`,
  };
}

// 闭集选项在页面上读到的是存储用的 slug，而不是这个产品的语言。
//
// 出处是一份交付评审：一张全葡语的表格里，「Período de cobrança」那一列读作 `monthly`。
// `option-copy.ts` 早就把这件事修过一遍——每个界面都改成查 `optionLabels`——但那次修的是
// **有话可查**的情形。这里是另一半：合同里根本没有这个字段的 `optionLabels`，渲染器无词
// 可用，于是照实印出存储值，而它是对的：这个仓库里没有任何一处会替产品编一个词出来。
//
// 所以这是一条**只报告**的信号，不是门。在 416 个包的语料上标定过：2,466 个闭集字段里
// 2,155 个拿不到 `optionLabels`（`open-shell.mjs:optionLabels` 只在包把选项写成
// `{value,label}` 对象、且两者不同时才生成一份——实际上只有生命周期字段是这么写的），
// 其中 795 个字段的取值是英文词，分布在 105/416 个包里。一道在语料上几乎必然会叫的检查
// 当成门就是没有门（memory: request-gap-gate-calibration），当成报告才有用：
// 它点名哪些字段、怎么补。
//
// 英文产品不报：那里 slug 和读者的语言本来就是同一种文字。
// 渲染器自带的生命周期词表，从生成应用自己的 `records.ts` 里读出来。
//
// 上面那段注释写「渲染器不替产品编词」时是对的，现在只对了一半：`records.ts` 的
// `LIFECYCLE_WORDS` 给 draft / active / completed 这类**通用生命周期**词准备了说法，
// `stateLabel` 是每个读面（状态芯片、表格、卡片、图表轴，以及表单下拉）共用的那次查找。
// 一个把状态写成 ascii slug 的 PRD（观察式 PRD 都这么写）因此确实没有 `optionLabels`，
// 而页面上并不会读到 `draft`——读到的是「草稿」。
//
// 不重抄一份词表：抄一份就会和它漂移，而漂移的方向恰好是这条信号**谎报**。按键名读，
// 读不出来就当词表为空、照旧全报——少报一条真缺陷比多报一条假缺陷贵。
async function lifecycleVocabulary(appRoot, language) {
  try {
    const source = await readFile(path.join(appRoot, 'client/src/business/records.ts'), 'utf8');
    const table = /const LIFECYCLE_WORDS[\s\S]*?\n\};/u.exec(source)?.[0];
    if (!table) return new Set();
    // 键可能带引号（`'zh-TW': {`）——表里凡是不能写成裸标识符的标签都是。第一版只认裸键，
    // 于是繁体产品被读成「词表为空」，整份状态字段照旧全报。多报不假报，但它假的是原因。
    const block = new RegExp(
      `\\n\\s*'?${language}'?:\\s*\\{([\\s\\S]*?)\\n\\s*\\},`, 'u',
    ).exec(table)?.[1];
    if (!block) return new Set();
    return new Set([...block.matchAll(/(^|[\s,{])([A-Za-z][A-Za-z0-9]*)\s*:/gu)].map(match => match[2]));
  } catch { return new Set(); }
}

// `stateLabel` 的键规范化，逐字照抄自 records.ts：`in-progress`/`in_progress`/`inprogress`
// 是同一个词的三种拼法。
const vocabularyKey = value => String(value).trim().toLowerCase().replace(/[\s_-]+/gu, '');

// 哪些声明过的列被**预测**摘掉了,以及为什么。
//
// `narrowEmptyColumns` 在播种之后写 `industry/surface-projection.json`:一列没有任何种子
// 填得上时,它把这一列从列表面上摘掉,理由写在条目里。这个取舍本身有它的道理(见
// `surface-projection.mjs` 的长注释),问题是**它从不出声**:实测一份产品的「服务指导」
// 就这样从服务列表上消失,而 `domainSignature` 仍然逐字写着它,verify 全绿,只有打开
// 浏览器数表头才知道少了一列。
//
// 报告而不是拦截:摘列是有依据的预测,而且 `fixtures --review` 填上值之后下一次编译会
// 自动把列放回去(实测:补了 12 条服务指导,列就回来了)。作者需要的只是知道它发生过 ——
// 知道了才谈得上「要么补种子,要么接受这一列不出现」。
export async function narrowedColumnReport(appRoot) {
  const projection = await readFile(path.join(appRoot, 'industry', 'surface-projection.json'), 'utf8')
    .then(JSON.parse).catch(() => null);
  if (!projection?.surfaces) return undefined;
  let declaredOf;
  let entityOf;
  // 这一列**能不能**被种上值。
  //
  // 下面那条 `fix` 原先无条件地说「跑 `--review` 写值，再 `--apply --reviewed`」,而对
  // provider 会抹掉的字段(`surface-projection.mjs` 的 `providerStripsField`:类型 `phone` /
  // `email`,以及标了 `sensitive` 的)这句话是假的:计划里写什么都会在入库那一步被丢掉,
  // 审校那一轮改不了任何东西。`fixtures.mjs`
  // 早就把这句话写下来过 ——「答案在下一次 apply 里同样被丢掉,运行没有办法从消息里学到这
  // 一点,而它剩下的唯一动作是一轮跑不通的审校」—— 而这份报告又把同一条死路重新发了出来。
  // 实测那次 7 个面丢的 7 列全是 `phone` 形状:department/employee/area/family-visit/supplier
  // 的 phone、resident 的 familyPhone、visit-record 的 visitorPhone。
  let strippedField;
  let fieldsOf = new Map();
  try {
    ({ providerStripsField: strippedField } = await import(
      path.join((await assetPaths()).scripts, 'surface-projection.mjs')));
  } catch {
    // 判据够不着时不猜:每一列都按「补得上」报,也就是这段代码之前的行为。
    strippedField = () => false;
  }
  try {
    const { extractContract } = await import('./render-app.mjs');
    const contract = extractContract(await readFile(path.join(appRoot, 'client/src/contract.ts'), 'utf8'));
    const byId = new Map((contract.views ?? []).map(view => [view.id, view]));
    fieldsOf = new Map((contract.entities ?? []).map(entity => [
      entity?.name,
      new Map((entity?.fields ?? []).map(field => [field?.name, field])),
    ]));
    // 契约里的 `columns` 已经是收窄后的结果,所以「本来声明了什么」只能从 signature 读回来:
    // 它是这条链上唯一没有被投影动过的那一份。
    //
    // 形状是 `<Entity>||<Kind>|<列…>||<动作…>`,用 `||` 分段。只取中段、且丢掉它的第一个
    // 元素(那是 archetype)—— 按单个 `|` 切会把尾段的 create/update/delete 一起读成列。
    declaredOf = id => {
      const segments = String(byId.get(id)?.domainSignature ?? '').split('||');
      return (segments[1] ?? '').split('|').filter(Boolean).slice(1);
    };
    // signature 的头一段就是这个面的实体名 —— 同一个串,已经被解析过一次。
    entityOf = id => String(byId.get(id)?.domainSignature ?? '').split('||')[0] ?? '';
  } catch { return undefined; }
  const narrowed = [];
  for (const [viewId, entry] of Object.entries(projection.surfaces)) {
    const kept = Array.isArray(entry?.columns) ? entry.columns.map(String) : [];
    if (kept.length === 0) continue;
    const lost = declaredOf(viewId).filter(name => !kept.includes(name)
      && /^[a-z][A-Za-z0-9_]*$/u.test(name));
    if (lost.length === 0) continue;
    const fields = fieldsOf.get(entityOf(viewId));
    const neverSeeded = lost.filter(name => strippedField(fields?.get(name)));
    narrowed.push({ view: viewId, lost, keptCount: kept.length,
      by: entry?.by ?? null, why: entry?.reason ?? null,
      ...(neverSeeded.length > 0 ? { neverSeeded } : {}) });
  }
  if (narrowed.length === 0) return undefined;
  const unfillable = narrowed.filter(item => item.neverSeeded);
  return {
    report: 'narrowed-columns',
    detail: `${narrowed.length} 个列表面把声明过的列摘掉了：`
      + narrowed.map(item => `${item.view} 少了 ${item.lost.join('、')}`).join('；'),
    narrowed,
    fix: '要让它出现在列表上，给这一列播上种子——`nocode fixtures <root> --review` 写值，'
      + '再 `--apply --reviewed`，下一次编译会把列放回去。接受它不出现也可以，'
      + '字段仍然在创建表单、编辑表单和记录详情上。',
    // 上面那句对这几列**不成立**，所以它们要单独说，否则读者会去跑一轮注定填不上的审校。
    ...(unfillable.length > 0
      ? {
        neverSeeded: unfillable.map(item => ({ view: item.view, columns: item.neverSeeded })),
        neverSeededFix: `${unfillable.reduce((n, item) => n + item.neverSeeded.length, 0)} 列走不通上面那条路：`
          + `${unfillable.map(item => `${item.view}.${item.neverSeeded.join('/')}`).join('、')}。`
          + '它们被 `providerStripsField` 判为入库时**无条件丢弃**——类型是 `phone` / `email`，'
          + '或者标了 `sensitive`。这是「演示不带着编造的联系方式开场」那条决定，不是缺了值：'
          + '计划里写什么、审校改什么，下一次 apply 都照样丢掉，这一列不可能有值。'
          + '要它出现在列表上只有一条路——在载荷里把这个字段的类型改成 `text`（想让演示显示'
          + '联系方式就得这么写），再 `nocode redomain <root> --stdin`；否则接受它不作为列'
          + '出现，它仍然在创建表单、编辑表单和记录详情上。',
      }
      : {}),
  };
}

export async function optionCopyReport(appRoot) {
  let contract;
  try {
    // 与 localeWiringGate 同一条路径：在函数里 import，避免在模块顶层引入 render-app.mjs。
    const { extractContract } = await import('./render-app.mjs');
    contract = extractContract(await readFile(path.join(appRoot, 'client/src/contract.ts'), 'utf8'));
  } catch { return undefined; }
  const language = String(contract.locale ?? '').split(/[-_]/u)[0].toLowerCase();
  if (!language || language === 'en') return undefined;
  const vocabulary = await lifecycleVocabulary(appRoot, language);
  const slugged = [];
  for (const entity of contract.entities ?? []) {
    for (const field of entity.fields ?? []) {
      const options = Array.isArray(field.options) ? field.options : [];
      if (options.length === 0) continue;
      if (field.optionLabels && Object.keys(field.optionLabels).length > 0) continue;
      // 只认「像英文词」的取值。纯 ASCII 这一条太松：`9:16`、`1:1`、`P1` 都是 ASCII，
      // 而画幅和优先级本来就该原样显示，翻译它们是错的。这条收紧把语料上的命中从
      // 1,497 个字段（407/416 个包）降到 795 个（105/416），报出来的每一条才值得读。
      if (!options.every(option => /^[A-Za-z][A-Za-z ._-]*$/u.test(String(option)))) continue;
      // 词表答得上的，页面上就不是 slug。整份取值都答得上才跳过：答一半的字段仍然是
      // 一列中英混排，那正是这条信号该点名的东西。
      if (options.every(option => vocabulary.has(vocabularyKey(option)))) continue;
      slugged.push({
        entity: entity.name,
        field: field.name,
        label: field.label ?? field.name,
        values: options.slice(0, 4).map(String),
      });
    }
  }
  if (slugged.length === 0) return undefined;
  return {
    signal: 'OPTION_COPY_MISSING',
    locale: contract.locale,
    fields: slugged.length,
    examples: slugged.slice(0, 6),
    detail: `${slugged.length} 个闭集字段没有 optionLabels，它们的取值是 ASCII slug，`
      + `而这个产品的语言是 ${contract.locale}：页面上读到的是 monthly / apple_watch 这类存储值。`,
    why: '渲染器不替产品编词（见 template-fragment/structures/option-copy.ts）。合同里没有'
      + '这些值的说法，页面就只能照实印出来——通用生命周期词除外，那些 `records.ts` 的'
      + '`LIFECYCLE_WORDS` 已经答得上，也已经从这条信号里剔除了。',
    fix: '`nocode extend <root>` 给这些字段的 options 写成 {value,label} 对，或在包里补上。'
      + '一次补一个字段，补到的立刻在每个界面上生效——列、卡片、图表轴、状态芯片走的是同一个查找。',
    note: '只报告，不判失败：语料上 407/416 个包都有这个形状，当成门等于没有门。',
  };
}

// `click-targets`：一个看起来能按、按下去什么都不会发生的东西。
//
// 补的是本仓库两道门错开留下的洞（memory: fake-nav-toggle-diagnosed-not-fixed）：
// `inert-controls.mjs` 的静态门明说不看自定义组件和 `{...spread}`，
// `browser-qa-collector.mjs` 的 `pointerInertControls` 结构性豁免真的 `button` 标签。
// 于是一个内部渲染真 `<button>`、没有任何 handler 的自定义包装组件同时躲过两道门 ——
// 交付出去就是一排像分组标签一样、点了没反应的东西。
//
// 判 `fail` 而不是 `warn`，两个理由：修法是机械的（要么把 handler 接上，要么别画成按钮），
// 而且它在语料上是零 —— 本仓库 832 个 .tsx、两个装好依赖的生成应用 164 个 .tsx，一条都不报。
// 一道在正常语料上就会叫的门等于没有门（memory: indistinct-views-check-rejected）。
//
// parser 取不到、或者扫描撞上限，同样判 `fail`。这不是苛刻：`typescript` 是模板 package.json
// 里声明的直接依赖，取不到就意味着这个应用的依赖根本没装好，forge 自己的 typecheck 那道门
// 也会红。真正不能接受的是另一种写法 —— 一个没跑起来的检查报 `pass`，报的是它没有看过的东西。
// 契约声明的列，和 `industry/surface-projection.json` 说「没有一条种子记录带得动」的列，
// 这之间的差额。
//
// 这不是一道新规则，是把一个**已经存在、且已经被写下理由**的判断变得可见。
// `fixtures --apply` 每次都会算出该收窄哪些列，理由它自己写得很清楚：「这列会在每一行
// 渲染成一个标题和一个破折号」。但唯一消费这份投影的是 forge 的 `openShell()`，而
// `openShell()` 在 `scaffold` 期间就跑完了——早于 `fixtures` 得出这个结论。没有任何一步
// 会回头重烘契约，所以这一轮算出来的收窄对这一轮的页面是空的。
//
// 实测（宴喜楼，62 视图）：`reservation-period` 的契约列是
// `[mealPeriod, status, lunch, dinner, field2]`，投影说应当只剩 `[mealPeriod, status]`，
// 而 `nocode judge` 就在这一页上报了 3 条 blankColumn。同一份产物把列从 230 加厚到 359
// 之后，fill 降 36%、whitespace 降 26%，blankColumn 却从 2 涨到 41——省下的空白全被破折号
// 吃掉了。
//
// **report，不是 fail**：修法在 forge 的编译边界上（三个候选：并集合并、给 openShell 传第二个
// 计算源、把 planning 提到 scaffold 之前），任何一个都不是这道门能替产品做的决定。在那之前，
// 一次运行里能给出的最诚实的东西，是让这个差额出现在每次 verify 上，而不是只有跑 judge 才发现。
// 请求点名的首页数字，和契约里到底有没有这些数字。
//
// 渲染器画瓦片有两条路：View 自己声明的 `metrics`（每个数字有名字、有实体、有聚合方式），
// 或者兜底的 `SummaryTiles`——按实体各猜一列金额加起来。416 个包里有 88 个声明了 metrics；
// **派生出来的契约一个都没有**，因为 `forge derive --help` 的 views 一行里从来没写过这个键，
// 授权那一轮的模型无从知道它存在。于是每一个 derive 出来的产品，首页数字都是猜的。
//
// 代价是可量的：一份成本台账请求逐条点名了「总花费、每月在职人数、人均月花费和趋势、各项
// 人员月花费占比」，交付出来的首页第一张卡是「饮料总价 合计 ¥62,215」，四项里三项根本没有，
// 验收评审给需求匹配 4/20。那一页上没有任何东西是坏的——只是没有人把请求里的数字写进契约。
//
// 只报，不判失败。词表在 **59 份真实请求**上标定过——`new-sKills/evals/evals.json` 的 36 条、
// `trigger-evals.json` 的 20 条、磁盘上的两份 `user-prompt.md`，加上上面那份交付请求——命中
// ≥2 个不同词的**只有 1 份，就是那份**（总花费、人均、趋势、占比）。另外 8 份提到了仪表盘/
// 看板/统计却一个词都不命中，逐条看过：它们说的是页面形态，没有点名任何数字，静默是对的。
//
// 1/59 不是「可以升级成硬闸门」的意思，是反过来：正样本只有一个，凭它拦下一次交付太重。
// 该不该照做，本来就该由作者决定；这条信号的职责是让他有机会决定。
export async function dashboardFiguresReport(appRoot) {
  let contract;
  try {
    const { extractContract } = await import('./render-app.mjs');
    contract = extractContract(await readFile(path.join(appRoot, 'client/src/contract.ts'), 'utf8'));
  } catch { return undefined; }
  const views = contract.views ?? [];
  const declared = views.filter(view => Array.isArray(view.metrics) && view.metrics.length > 0);
  if (declared.length > 0) return undefined;
  const { computeCanonicalKinds } = await import('./render-app.mjs');
  const kinds = computeCanonicalKinds(contract);
  const dashboards = views.filter(view => kinds[view.id] === 'Dashboard');
  if (dashboards.length === 0) return undefined;
  const request = await readFile(
    path.join(path.dirname(appRoot), 'forge/user-prompt.md'), 'utf8',
  ).catch(() => '');
  const named = [...new Set(
    (request.match(FIGURE_WORDS) ?? []).map(word => word.toLowerCase()),
  )];
  if (named.length < 2) return undefined;
  return {
    signal: 'DASHBOARD_FIGURES_UNDECLARED',
    views: dashboards.map(view => view.id),
    named,
    detail: `请求点名了 ${named.length} 类数字（${named.join('、')}），而 `
      + `${dashboards.map(view => view.id).join('、')} 没有声明 metrics——`
      + '这些瓦片的数字是按实体各猜一列金额加出来的，不是请求要的那几个。',
    fix: '在 derive 载荷里给这个 Dashboard 写 `metrics: [{ id, label, entity, field, aggregate }]`，'
      + '一个数字一条。它会原样穿过 derive、本地包和契约投影，渲染器用 `MetricTiles` 画它们，'
      + '而不是回到猜列的 `SummaryTiles`。已经 scaffold 过就用 `nocode redomain <root> --stdin`。',
    note: '只报不失败：416 个包里 88 个声明了 metrics，其余的是包作者自己决定不要——'
      + '而派生契约里一个都没有，是因为没人告诉过作者这个键存在。',
  };
}

export async function projectionReachReport(appRoot) {
  const readJson = file => readFile(file, 'utf8').then(JSON.parse).catch(() => null);
  const projection = await readJson(path.join(appRoot, 'industry/surface-projection.json'));
  const definition = await readJson(path.join(appRoot, 'industry/final-app-definition.json'));
  const plan = await readJson(path.join(appRoot, 'industry/fixture-plan.json'));
  let contract = null;
  try {
    // `contract.ts`, not `final-app-definition.json`: the point of this check is what the
    // *page* renders, and `openShell` subtracts the projection between the two. Reading the
    // definition would compare the projection against its own input.
    contract = extractContract(await readFile(path.join(appRoot, 'client/src/contract.ts'), 'utf8'));
  } catch {
    contract = null;
  }
  if (!projection?.surfaces || !Array.isArray(contract?.views)) {
    return { gate: 'projection-reach', status: 'skip', detail: '还没有投影或契约' };
  }
  const stranded = [];
  for (const view of contract.views) {
    const entry = projection.surfaces[view.id];
    if (!Array.isArray(entry?.columns)) continue;
    const declared = Array.isArray(view.columns) ? view.columns : [];
    const dropped = declared.filter(name => !entry.columns.includes(name));
    if (dropped.length > 0) stranded.push({ view: view.id, columns: dropped });
  }
  const hidden = await hiddenFilledColumns(appRoot, contract, definition, plan);
  if (stranded.length === 0 && hidden.length === 0) {
    return {
      gate: 'projection-reach',
      status: 'pass',
      detail: '投影裁掉的列，契约里也没有了；记录填得动的列，契约里也都还在',
    };
  }
  if (stranded.length === 0) {
    const columns = hidden.reduce((sum, entry) => sum + entry.columns.length, 0);
    return {
      gate: 'projection-reach',
      status: 'warn',
      detail: `${columns} 个列在种子/导入记录上**有值**，却不在契约的列表列里，所以页面根本不画它们`
        + `（${hidden.length} 个视图）。`
        + '成因是同一个时序的另一半：`scaffold` 按「种子生成器填不动」预测着收窄了这些列，'
        + '而记录是之后才落盘的——附件导入尤其如此，词表答不上 `名称`/`价格` 这类通用列名，'
        + '导进来的 987 行却每一行都有值。',
      decide: '`nocode data <root> --apply` 现在会自己把这些列还回去；一次手工编辑或一次 '
        + '`redomain` 之后没有重跑导入的，跑 `nocode fixtures <root> --apply` 从盘上的计划重算。'
        + '真的不想在列表上显示，就把这一列从载荷的 `columns` 里去掉——那是一个决定，投影不会覆盖它。',
      hiddenViews: hidden.slice(0, 12),
    };
  }
  const total = stranded.reduce((sum, entry) => sum + entry.columns.length, 0);
  return {
    gate: 'projection-reach',
    status: 'warn',
    detail: `${total} 个列被 surface-projection 判为「没有种子记录填得动」，但契约里仍然声明着，`
      + `所以页面照画不误，每一行一个破折号（${stranded.length} 个视图）。`
      + '成因是时序：算出这个结论的 `fixtures` 跑在 `scaffold` 之后，而唯一消费投影的 '
      + '`openShell()` 在 `scaffold` 期间就跑完了。',
    decide: '给这些字段写上种子值（`nocode fixtures <root> --review`，随后 `--apply --reviewed`），'
      + '或者不要在载荷里声明这些列。重跑 `scaffold` 不会修好它——投影是在那之后才算出来的。',
    views: stranded.slice(0, 12),
    ...(hidden.length > 0 ? { hiddenViews: hidden.slice(0, 12) } : {}),
  };
}

// 同一道门的另一半：**记录填得动、契约却不画**的列。
//
// 上面那一半问的是「投影裁掉的列有没有从契约里消失」，而这两份东西在最坏的情况下是同一个
// 预测写的——`scaffold` 先按「种子生成器填不动哪些字段」算出收窄，`openShell` 立刻把它烘进
// 契约。它们当然一致，谁都没有读过记录，于是这道门在下面这种交付上一路绿灯：
//
// 一份 24 文件的档案导进 `c1…c38`，某实体的六列是 序号/购买日期/月份/名称/数量/价格，契约里
// 只剩 `[序号, 月份]`，另外四列在全部 987 行导入记录上都有值。交付出去的是没有品名也没有价格
// 的采购流水，用户连报九条「显示不全」，而 `typecheck`/`build`/`data`/`fixtures`/`routes`
// 全绿——每一道门都在按各自的口径核对，没有一道门去问「记录里有的东西，页面上有没有」。
//
// 只报不失败，理由和上半边一样：把一列从列表上拿掉是可以是一个决定的。判据因此只认**预测**：
// 拿掉这一列的那条投影条目必须是机器写的（`isComputedNarrowing`），人写的条目不算。
// provider 抹掉的字段也不算——那一列在客户端上永远没有值，记录里有不代表页面能画。
async function hiddenFilledColumns(appRoot, contract, definition, plan) {
  const views = definition?.app?.views ?? [];
  if (!Array.isArray(plan?.entities) || views.length === 0) return [];
  let declaredColumns;
  let identifyingColumn;
  let isComputedNarrowing;
  let providerStripsField;
  try {
    ({ declaredColumns, identifyingColumn, isComputedNarrowing, providerStripsField } = await import(
      path.join((await assetPaths()).scripts, 'surface-projection.mjs')));
  } catch {
    return [];
  }
  const projection = await readFile(path.join(appRoot, 'industry/surface-projection.json'), 'utf8')
    .then(raw => JSON.parse(raw)).catch(() => null);
  const filledByEntity = new Map();
  for (const entry of plan.entities) {
    if (entry?.mode !== 'initial-data') continue;
    const filled = new Set();
    for (const record of entry.records ?? []) {
      for (const [name, value] of Object.entries(record ?? {})) {
        if (value === undefined || value === null) continue;
        if (typeof value === 'string' && value.trim() === '') continue;
        filled.add(name);
      }
    }
    filledByEntity.set(entry.entity, filled);
  }
  const fieldsOf = new Map((definition?.app?.entities ?? []).map(entity => [
    entity?.name,
    new Map((entity?.fields ?? []).map(field => [field?.name, field])),
  ]));
  const renderedById = new Map((contract.views ?? [])
    .filter(view => view?.id && Array.isArray(view.columns))
    .map(view => [view.id, new Set(view.columns)]));
  const hidden = [];
  for (const view of views) {
    const rendered = renderedById.get(view?.id);
    const filled = filledByEntity.get(view?.entity);
    if (!rendered || !filled) continue;
    // 人写的条目留在它自己的位置上：把一列从列表上拿掉可以是一个决定，只有预测才需要被证据推翻。
    const entry = projection?.surfaces?.[view.id];
    if (entry && !isComputedNarrowing(entry)) continue;
    const fields = fieldsOf.get(view.entity);
    const identity = identifyingColumn(view);
    const columns = declaredColumns(view).filter(name => name !== identity
      && !rendered.has(name)
      && filled.has(name)
      && !providerStripsField(fields?.get(name)));
    if (columns.length > 0) hidden.push({ view: view.id, columns });
  }
  return hidden;
}

// 作者写下的形态被换掉了没有 —— 只报,不拦。
//
// `canonicalKindFor` 的最后一步是 `supportsKind(...) ? intended : degrade(view)`,而
// `degrade` 是「有实体就 List,否则 Dashboard」。一个作者写下的 `CheckoutView` /
// `WizardView` 会无声地变成一张表:产品少了一个形态,而没有任何产物记下这件事。
// 降级发生在**编译时**,所以这里读的是保留了原始 `type` 的
// `industry/final-app-definition.json`,不是已经只剩 `archetype` 的 `contract.ts`。
//
// 只报不拦的理由:`derive` 侧的 `NOCODE_STRUCTURAL_VIEW_GAP` 已经在还能改的时刻拦过
// 漏斗型请求;到 verify 的时候契约、fixture plan 与种子记录都已经按降级后的形态生成了,
// 这时拦下来只剩「报告一个已经交付出去的产品少一页」。
// 请求写下的业务规则,产品写了几条 —— 只报,不拦。
//
// D1 是 final = D1 × Quality × D0 里唯一有量级空间的一项(实测 D1 0.28–0.34、Quality 0.63),
// 而 D1 的 criteria 逐条问的就是业务规则。实测 14 个生成产物里 9 个的 `business-rules.ts`
// 与模板**字节相同**。标定与理由见 `lib/stated-rules.mjs`。
export async function statedRulesReportGate(root, appRoot) {
  const read = file => readFile(file, 'utf8').catch(() => null);
  const [request, generated] = await Promise.all([
    read(path.join(root, 'forge/user-prompt.md')),
    read(path.join(appRoot, 'server/manus-domain/business-rules.ts')),
  ]);
  if (request === null || generated === null) {
    return { gate: 'stated-rules', status: 'skip', detail: '读不到请求或生成的 business-rules' };
  }
  const { sharedAssetsRoot } = await import('./lib/assets.mjs');
  const template = await read(path.join(
    await sharedAssetsRoot(),
    'ProviderAdapters/local-sqlite/server/manus-domain/business-rules.ts',
  ));
  if (template === null) {
    // 读不到模板不等于「规则写好了」。按跑不起来报,别按通过报。
    return { gate: 'stated-rules', status: 'skip', detail: '读不到 business-rules 模板,无法比对' };
  }
  const { statedRulesReport } = await import('./lib/stated-rules.mjs');
  return statedRulesReport(request, generated, template);
}

// 手写的拒绝,产品自己断言过没有 —— 拦。
//
// 上面那道门只问「写了几条规则」,这一道问「写下的那些有没有证据」。两道门中间是这个仓库
// 反复付过学费的那条缝:`business-rules.ts` 是**唯一**不被 scaffold 重写的服务端文件,也是
// 唯一没有任何东西读它的文件 —— `changing-generated-code.md` 自己的最后一句就写着「写在
// 这里的规则 `nocode verify` 看不见」。而交付里跑得起来的测试全部由编译器从**契约**生成,
// 契约里没有的东西它照定义测不到。于是一份把二十条门禁写全的交付,和一份把它们写在永远读不到
// 的分支里的交付,在 27 道静态门下读起来一模一样。
//
// 拦而不是报:rubric 的 D3 就是逐字问这一句的,11 份交付里 8 份被判「关键路径没有测试覆盖」,
// 而这道门要的东西作者手上已经有了(它自己刚写下的那 N 处拒绝),缺的只是驱动它们一次。
// 判据的标定、以及那一版被否决的「逐钩子覆盖」,写在 `lib/stated-rules.mjs` 的函数头上。
export async function criticalPathTestGate(appRoot) {
  const domainRoot = path.join(appRoot, 'server/manus-domain');
  const generated = await readFile(path.join(domainRoot, 'business-rules.ts'), 'utf8')
    .catch(() => null);
  if (generated === null) {
    return { gate: 'critical-path-tests', status: 'skip', detail: '读不到生成的 business-rules' };
  }
  const names = await readdir(domainRoot).catch(() => []);
  const testFiles = await Promise.all(names
    .filter(name => /\.test\.tsx?$/u.test(name))
    .map(async name => ({
      name,
      source: await readFile(path.join(domainRoot, name), 'utf8').catch(() => ''),
    })));
  const { businessRulesRefusals, untestedRefusalsReport } = await import('./lib/stated-rules.mjs');
  return untestedRefusalsReport(businessRulesRefusals(generated), testFiles);
}

// 交付目录里有没有一把真能用的会话密钥。
//
// D5.1 判 0 的那份,理由逐字是「交付目录包含可直接用于本实例会话签名的非占位密钥值,属于实际
// 应用秘密泄露」。根不在谁疏忽 —— 是运行时逼出来的:`sessionSigningSecret()` 之前直接用
// `ENV.cookieSecret`,缺省空串,用空 key 签 HS256 时 `jose` 抛,于是不设 `JWT_SECRET` 就登不上,
// 每一份要演示登录的交付都得有人现编一个值写进 `.env`。那一头已经改掉(模板现在没人填就自己
// 生成一把,落在 `APP_DATA_DIR` 下、不在交付目录里),这道门管的是习惯:改完之后照旧写 `.env`
// 的那些。
//
// `.gitignore` 拦不住这件事 —— 它拦的是 `git add`,而交付是一个打包成 zip 的目录。
//
// 判据不猜熵:占位符**长什么样**是说得清的(空、`<...>`、`${...}`、your/example/xxx/change/
// 自己生成/placeholder),而一个既非空又不像占位符的会话密钥,本来就没有任何理由待在交付目录里。
// 反过来按「长度 + 熵」猜会两头错:一个 32 位十六进制的占位示例会被判成真值,而
// `hunter2` 这种短到没熵的真值会被放过。
const SIGNING_KEYS = /^(?:JWT_SECRET|MANUS_SESSION_SECRET|SESSION_SECRET|COOKIE_SECRET|AUTH_SECRET|SECRET_KEY)$/u;
const PLACEHOLDER = /^$|^["'`]?\s*["'`]?$|[<>]|\$\{|\byour\b|\bexample\b|\bplaceholder\b|\bchange[-_ ]?me\b|\bTODO\b|x{4,}|自己生成|随机值|填入/iu;

export async function deliverySecretsGate(appRoot) {
  const leaked = [];
  const walk = async (dir, depth = 0) => {
    if (depth > 5) return;
    let entries;
    try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      // `node_modules` 是别人的树;`.data`/`dist` 是运行产物而不是交付的源码 —— 自生成的那把
      // 密钥就住在 `.data/` 下,把它算成泄露等于让这道门永远红。
      if (['node_modules', '.data', 'dist', 'build', '.git'].includes(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { await walk(full, depth + 1); continue; }
      if (!/^\.env|\.(?:env|ts|tsx|mjs|cjs|js|json|ya?ml|sh)$/u.test(entry.name)) continue;
      const source = await readFile(full, 'utf8').catch(() => '');
      // `KEY=值` 与 `KEY: '值'` 两种写法 —— 前者是 `.env`,后者是 json/yaml/ts。
      for (const match of source.matchAll(/^[\t ]*(?:export[\t ]+)?["']?([A-Z_][A-Z0-9_]*)["']?[\t ]*[:=][\t ]*(.*)$/gmu)) {
        const [, key, rawValue] = match;
        if (!SIGNING_KEYS.test(key)) continue;
        const value = rawValue.trim().replace(/,$/u, '').replace(/^(["'`])([\s\S]*)\1$/u, '$2').trim();
        // `process.env.X ?? ""` 是读取而不是赋值 —— 模板自己的 `env.ts` 就长这样。
        if (value === '' || /process\.env\./u.test(value) || PLACEHOLDER.test(value)) continue;
        leaked.push({ file: path.relative(appRoot, full), key });
      }
    }
  };
  await walk(appRoot);
  if (leaked.length === 0) {
    return { gate: 'delivery-secrets', status: 'pass', detail: '交付目录里没有可直接用于会话签名的真值' };
  }
  return {
    gate: 'delivery-secrets',
    status: 'fail',
    detail: leaked.map(row => `${row.file}: ${row.key}`).join(' / '),
    why: '这些是**能直接用来签这个实例的会话**的值。拿到交付目录的人可以自己签一张任意身份的 '
      + 'cookie，登录与角色边界一起失效 —— rubric 把这件事判成「实际应用秘密泄露」，那一项判 0。'
      + '`.gitignore` 不管这件事：它拦的是 `git add`，而交付是一个打包成 zip 的目录。',
    decide: '删掉这个值。不需要拿另一个值替它 —— 模板现在没配 `JWT_SECRET` 时会自己生成一把、'
      + '存到 `APP_DATA_DIR`（缺省 `.data/`）下，登录照样能演示，而那个目录装的是这个实例的'
      + '运行数据、不是交付的源码。要交给部署方填的话，`.env.example` 里写占位符（`<自己生成一串'
      + '随机值>`），别写真值。',
    leaked: leaked.slice(0, 8),
  };
}

export async function kindDegradationReport(appRoot) {
  const definition = await readFile(path.join(appRoot, 'industry/final-app-definition.json'), 'utf8')
    .then(JSON.parse).catch(() => null);
  if (!definition) return { gate: 'declared-kind', status: 'skip', detail: '没有可读的 app definition' };
  const { kindDegradations } = await import('./archetype-map.mjs');
  const views = Array.isArray(definition.views) ? definition.views : [];
  const degraded = kindDegradations(views, definition);
  if (degraded.length === 0) {
    return { gate: 'declared-kind', status: 'pass', detail: `${views.length} 个视图都画成了它自己声明的形态` };
  }
  const unknown = degraded.filter(entry => entry.intended === null);
  const refused = degraded.filter(entry => entry.intended !== null);
  return {
    gate: 'declared-kind',
    status: 'warn',
    detail: `${degraded.length} 个视图没有画成它声明的形态`
      + `${unknown.length ? `;其中 ${unknown.length} 个声明的名字这个渲染器不认识`
        + `(${unknown.slice(0, 4).map(e => `${e.declared}→${e.actual}`).join('、')})` : ''}`
      + `${refused.length ? `;另外 ${refused.length} 个的意图读出来了但前置条件不满足`
        + `(${refused.slice(0, 4).map(e => `${e.intended}→${e.actual}`).join('、')})` : ''}。`,
    decide: '不认识的名字要么换成这个渲染器的 canonical kind,要么这条需求本来就该转 forge —— '
      + '一个被降成表格的结账页不是一个结账页。前置条件不满足的那些,补上那个形态要的声明'
      + '(Board 要 `stateField`,Calendar 要日期列,Chart 要度量列)。'
      + '**不要把名字改成 `EntityList` 让这条报告消失** —— 那是把「画不出来」记成「本来就要一张表」。',
    degradedViews: degraded.slice(0, 12),
  };
}

export async function clickTargetGate(appRoot) {
  const roots = path.join(appRoot, 'client/src');
  try {
    await stat(roots);
  } catch {
    return {
      gate: 'click-targets',
      status: 'fail',
      detail: `${roots} 不存在，这道门没有跑；空结果不是干净的结果`,
      problems: [`没有可扫描的源码目录：${roots}`],
    };
  }
  const report = auditTsxSources({ roots, runtimeCwd: appRoot, projectRoot: appRoot });
  // 三种「没跑成」，报法一致：解析器缺席、扫描被截断、以及有文件根本解析不了。
  // 最后一种是后加的，因为它此前会被读成第四种「跑过了、是干净的」——见 tsx-ast.mjs 的
  // UNPARSABLE_SOURCE。一个不能编译的页面出货，比一个按不动的按钮更严重。
  const NOT_A_CLEAN_RUN = {
    'parser-unavailable': PARSER_UNAVAILABLE,
    truncated: SCAN_TRUNCATED,
    unparsable: UNPARSABLE_SOURCE,
  };
  if (NOT_A_CLEAN_RUN[report.status]) {
    const code = NOT_A_CLEAN_RUN[report.status];
    const problems = report.warnings
      .filter(entry => entry.code === code)
      .map(entry => `${entry.actual} —— 应为：${entry.expected}`);
    return {
      gate: 'click-targets',
      status: 'fail',
      detail: `${code}：这道门没有跑完，所以它没有发现问题不等于没有问题`,
      problems: problems.length > 0 ? problems : [`${report.status} —— 应为：一次跑完的扫描`],
    };
  }
  if (report.findings.length === 0) {
    return {
      gate: 'click-targets',
      status: 'pass',
      detail: `${report.scannedFiles} 个 .tsx 走了一遍 TypeScript AST（${report.parser}），`
        + '没有解析成真 button / a 却谁都不接 handler 的自定义包装组件',
    };
  }
  return {
    gate: 'click-targets',
    status: 'fail',
    detail: '有元素渲染成了一个真的按钮，而调用点和它自己都没有任何 handler：按下去不会发生任何事',
    problems: report.findings.map(finding =>
      `${finding.file}:${finding.line} <${finding.tag}> —— ${finding.actual}。${finding.expected}`),
  };
}

// The waived findings, counted here and written in full to a file.
//
// Measured on a real 17-View product: `verify` returned 28,163 bytes and 19,113 of them
// -- 68% -- were this block, a list of findings the same response declares do not count.
// Three `verify` runs in one session is ordinary, and a tool result stays in the context
// of every turn that follows it, so the waived list is not paid once, it is paid again on
// every later turn of the run. That is the shape of a 28-minute session on a skill whose
// whole claim is minutes.
//
// Nothing is dropped: `.manus/waived-findings.json` carries forge's own rows verbatim, so
// SKILL.md's instruction to read the full detail before accepting the waiver still has
// something to read -- it costs a deliberate file read now instead of arriving unasked
// three times. The counts stay inline because a waiver whose size nobody can see is a
// waiver nobody audits.
export async function summariseWaived(appRoot, waived) {
  const reportPath = path.join(appRoot, '.manus', 'waived-findings.json');
  try {
    await mkdir(path.dirname(reportPath), { recursive: true });
    await writeFile(reportPath, `${JSON.stringify({ schemaVersion: 1, waived }, null, 2)}\n`);
  } catch {
    // A root that cannot be written to still gets the counts; it just gets no file, and
    // saying so beats failing the verdict over a report nobody asked for.
    return { detail: waived, reportPath: null };
  }
  return {
    reportPath,
    counts: Object.fromEntries(waived.map(gate => [gate.gate, (gate.problems ?? []).length])),
    // One example per gate, so the reader can tell at a glance which *kind* of finding
    // was waived without opening anything. The rest are in the file.
    examples: waived
      .map(gate => (gate.problems ?? [])[0])
      .filter(Boolean)
      .map(problem => ({
        file: problem.file ?? filesOf(problem)[0] ?? null,
        check: problem.check ?? problem.entity ?? null,
      })),
    read: `cat ${reportPath}`,
  };
}

// The paragraphs that do not change, said once per app root.
//
// `summariseWaived` already moved the *findings* out of this response for exactly this
// reason -- 19,113 of 28,163 bytes on a real 17-View product. What it left behind is the
// fixed prose beside them: `notApplicableByDesign.why` is 656 bytes and
// `capabilities.why` + `.note` another ~1,100, byte-identical on every run. A run that
// verifies four times -- ordinary, and the shape of the session this was measured on --
// pays ~7KB for three re-readings of an argument that had not changed, and pays it again
// on every later turn, because a tool result stays in the context that follows it.
//
// Keyed rather than counted, the same way `omitRepeatedAdvice` is in forge: a block
// appearing for the first time on round four is still explained in full. Only what is
// actionable-and-changing stays unconditionally -- `gates`, `counts`, `examples`, the
// waiver's `reportPath`, and every `undrawable` / `unsurfaced` / `unguarded` entry with
// its own per-View `why` and `fix`, which are the half a reader acts on.
//
// The replacement is a pointer rather than a silence: `references/verify-waivers.md`
// carries the same argument at length, and SKILL.md's routing table already sends a
// reader there for this exact question.
export const ADVICE_LEDGER = '.manus/nocode-advice-said.json';
const SAID_ONCE = 'said once per app root — references/verify-waivers.md carries the argument';

export function omitRepeatedRationale(verdict, said = []) {
  if (!verdict || typeof verdict !== 'object') return { verdict, said: [...said] };
  const heard = new Set(said);
  const keys = new Set(said);
  const first = key => {
    keys.add(key);
    return !heard.has(key);
  };
  const trimmed = { ...verdict };
  if (trimmed.capabilities?.why && !first('capabilities:why')) {
    trimmed.capabilities = { ...trimmed.capabilities, why: SAID_ONCE };
    delete trimmed.capabilities.note;
  }
  // Keyed on its own rather than folded into `capabilities:why`, for the reason the block
  // above is keyed at all: a run whose first hand-authored page appears on round four must
  // still be told how to guard it. The entries keep their per-file `why`.
  if (trimmed.capabilities?.unguardedFix && !first('capabilities:unguardedFix')) {
    trimmed.capabilities = { ...trimmed.capabilities, unguardedFix: SAID_ONCE };
  }
  // `mode`, `surface` and `paths` stay on every run: they are the fact. Only the
  // paragraph arguing it is said once, the same way the two blocks above are.
  if (trimmed.signIn?.note && !first('signIn:note')) {
    trimmed.signIn = { ...trimmed.signIn, note: SAID_ONCE };
  }
  if (trimmed.notApplicableByDesign?.why && !first('waived:why')) {
    trimmed.notApplicableByDesign = { ...trimmed.notApplicableByDesign, why: SAID_ONCE };
  }
  return { verdict: trimmed, said: [...keys] };
}

// Failing open, for the same reason forge's ledger does: an unreadable or unwritable
// ledger costs a repeated paragraph, which is the thing this saves. It must never cost
// the verdict.
async function rationaleSaid(appRoot) {
  return readFile(path.join(appRoot, ADVICE_LEDGER), 'utf8')
    .then(text => JSON.parse(text)?.said ?? [])
    .then(said => (Array.isArray(said) ? said : []))
    .catch(() => []);
}

async function recordRationale(appRoot, said) {
  const target = path.join(appRoot, ADVICE_LEDGER);
  await mkdir(path.dirname(target), { recursive: true })
    .then(() => writeFile(target, `${JSON.stringify({ schemaVersion: 1, said }, null, 2)}\n`))
    .catch(() => {});
}

// What to do next is this skill's answer, not forge's.
//
// `{...result}` carried forge's own `next` and `ask` through verbatim, and forge's static
// verdict over a nocode app is *always* `blocked`: `projection` and `authorship` cannot
// pass behind one shared renderer, which is the whole waiver this file exists to apply. So
// the `next` it carried was always the failing one, and every green `nocode verify` ended
// with `Fix the failing static gates, then rerun forge verify` printed under
// `"status": "ok"` beside a results list holding no `fail` at all -- read off a measured
// run, a clean verdict telling its reader to repair gates that had just passed. `ask`
// pointed the same reader at `explain` lines on gates that were not failing either.
//
// Both are recomputed from the verdict this skill actually reached. The green line is
// deliberately not forge's own (`forge verify <root>` for the browser pass; a run is not
// verified until that has run): here the browser pass is opt-in by design, and the preview
// is already open by the time this runs — SKILL.md starts it before the static gates, so a
// green verdict confirms the URL somebody is already looking at rather than announcing one.
//
// Exported so the wording can be asserted without a scaffolded app and a forge shell-out.
export function staticVerdictAdvice(root, applicable) {
  const failed = applicable.filter(gate => gate.status === 'fail');
  if (failed.length === 0) {
    return {
      next: 'Static gates pass — the preview started before this step is now backed by a '
        + `verified build; re-read it, or \`nocode preview ${root}\` if none is running. This `
        + 'flow does not drive a browser by default. `nocode verify <root> --browser` opts into '
        + 'the full forge pass, including browser QA, when that confidence is worth the minutes.',
      // Nothing is failing, so there is no `explain` line to run and no habit to correct.
      ask: undefined,
    };
  }
  return {
    next: `Fix the failing gate(s) — ${failed.map(gate => gate.gate).join(', ')} — then rerun `
      + '`nocode verify <root>`.',
    ...(failed.some(gate => gate.explain) ? {} : { ask: undefined }),
  };
}

// What the door on `/sign-in` actually is, said at the moment the product is handed over.
//
// Every scaffold routes a sign-in surface, and it is a persona chooser: the server returns
// the chosen role's data and permissions and checks no password. `eval-sign-in.tsx` prints
// that on the page itself, and `references/sign-in.md` argues it at length — and neither is
// read by the person receiving the build. An external review of a delivered package landed
// exactly there: 「如果用户说『内部系统、管理员、登录、权限』，生成结果很容易让人误以为已经
// 有正式认证」. The gap was never the mechanism; it was that no command output says so.
//
// A report, not a gate. There is one mode here — real identity is Manus OAuth and is not
// this skill's to issue — so a tri-state `authMode` flag would name two modes that do not
// exist. What is missing is the sentence, and this is the sentence.
// 请求原文一直在盘上(`forge/user-prompt.md`,`derive` 的 `domainEcho` 读的也是它),所以这
// 一条不需要任何跨命令的状态,重算一次比读一份可能已经过期的缓存更诚实——`brief` 之后跑过
// `derive` 的运行,那份 brief 时的判断本来就该重来一遍。
// 契约里已经承接了的能力:每一项写出「哪个键」在执行它,读者能顺着去按。
// 能力计划装上的管线也是「契约里已经有执行它的那个键」。`capability-plan.mjs` 按请求原文
// 决定装 `import.xlsx` / `import.ocr` / `integration.smtp` / `integration.sms`,scaffold 把它们
// 写进 `.manus/capability-plan.json`,渲染器按它开出 Excel 解析、OCR、真实发信 —— 而这里此前
// 只认 `lookup.speech`,于是一份**已经装了 xlsx 解析器**的考勤台仍把「读取 Excel」写进交付说明
// 的「记录而不执行」一栏。判据锚在装没装,不锚在文案:每一条写清是哪个证据词对上哪条能力。
const PLAN_HONOURS = [
  { capability: /Excel 原生解析/u, evidence: /excel|xlsx?/iu, plan: 'import.xlsx', by: 'capability-plan:import.xlsx (record-import-dialog parses .xlsx)' },
  { capability: /图片识别录入|OCR/u, evidence: /图片|照片|识别|OCR|票据|发票/iu, plan: 'import.ocr', by: 'capability-plan:import.ocr' },
  { capability: /邮件/u, evidence: /邮件|email/iu, plan: 'integration.smtp', by: 'capability-plan:integration.smtp' },
  { capability: /短信/u, evidence: /短信|sms/iu, plan: 'integration.sms', by: 'capability-plan:integration.sms' },
];

async function plannedCapabilities(appRoot) {
  try {
    const plan = JSON.parse(await readFile(path.join(appRoot, '.manus/capability-plan.json'), 'utf8'));
    return new Set(Array.isArray(plan?.capabilities) ? plan.capabilities.map(String) : []);
  } catch {
    return new Set();
  }
}

export async function capabilityGapsHonoured(appRoot, found) {
  const honoured = [];
  const remaining = [];
  let entities = [];
  try {
    const definition = JSON.parse(await readFile(path.join(appRoot, 'industry/final-app-definition.json'), 'utf8'));
    entities = definition?.app?.entities ?? definition?.entities ?? [];
  } catch {
    return { honoured, remaining: found };
  }
  const planned = await plannedCapabilities(appRoot);
  const speakers = entities.filter(entity => Array.isArray(entity?.lookup?.speech?.rules) && entity.lookup.speech.rules.length > 0);
  for (const entry of found) {
    const capability = String(entry?.capability ?? '');
    const evidence = Array.isArray(entry?.evidence) ? entry.evidence.map(String) : [];
    if (/语音播报|语音合成/u.test(capability) && speakers.length > 0) {
      honoured.push({ ...entry, by: speakers.map(entity => `${entity.name}.lookup.speech`) });
      continue;
    }
    // 一条条目可能同时装着两件事(「Excel 原生解析 / 图片识别录入」),只有它的每一个证据词
    // 都被装上的管线接住,才算整条被承接;剩下的证据词继续留在缺口里。
    const byPlan = PLAN_HONOURS.filter(rule => rule.capability.test(capability) && planned.has(rule.plan));
    const unmet = evidence.filter(word => !byPlan.some(rule => rule.evidence.test(word)));
    if (byPlan.length > 0 && evidence.length > 0 && unmet.length === 0) {
      honoured.push({ ...entry, by: byPlan.map(rule => rule.by) });
    } else if (byPlan.length > 0 && unmet.length < evidence.length) {
      honoured.push({ ...entry, evidence: evidence.filter(word => !unmet.includes(word)), by: byPlan.map(rule => rule.by) });
      remaining.push({ ...entry, evidence: unmet });
    } else {
      remaining.push(entry);
    }
  }
  return { honoured, remaining };
}

async function requestCapabilityGap(root) {
  try {
    const { capabilityGaps } = await import('./request-stack.mjs');
    const request = await readFile(path.join(root, 'forge/user-prompt.md'), 'utf8');
    const found = capabilityGaps(request);
    if (found.length === 0) return undefined;
    // 请求点了名、而契约里已经有执行它的那个键,就不是缺口。`lookup.speech` 是
    // `lookup-controls.tsx` 真的会用浏览器语音合成读出来的那条规则 —— 实测一份按契约
    // 声明了它的车辆控制台,这里仍把「语音播报」写进交付说明的「记录而不执行」一栏。
    const { honoured, remaining } = await capabilityGapsHonoured(resolveAppRoot(root), found);
    if (remaining.length === 0) return undefined;
    return {
      requestNames: remaining,
      ...(honoured.length > 0 ? { honoured } : {}),
      note: '请求点名了这些能力,这个产品把它们**记录**下来(字段、状态、列),但不执行它们。'
        + '交付说明里要写清这一条——和 `signIn` 一样,是读者从屏幕上看不出来的事。',
      why: 'A `status` column named after a capability passes every static gate: it is '
        + 'declared, seeded, drawn and searchable. Only a reader who expected the capability '
        + 'can tell the difference, and they find out by pressing it.',
    };
  } catch {
    return undefined;
  }
}

// 请求限定了「谁能进来」，而这个产品的门是一个身份选择器 —— 且有一个键本可以答它。
//
// `signInReport` 的那句话对每一次运行都一样,不管请求有没有提过访问限制。一份交付的行政成本
// 控制台的请求写着「仅开放指定人员账号登录权限……避免非相关人员接触合同等敏感数据」,验收把
// 「指定账号访问限制」判为硬门禁失败。两件事都是真的,而且都不是新闻:身份选择器就是这个流程
// 造的东西,`evalAccess` 就是把「标识 + 口令」摆到它前面、由**服务端**校验的那个载荷键。
// 没有人在它是答案的那一刻说出它的名字。
//
// 报的是「请求要过、载荷没写」这一种情况。写过的产品什么都不多说 —— 那扇门已经在那儿了。
async function restrictedAccessNote(root, appRoot) {
  try {
    const { restrictedAccessAsked } = await import('./request-stack.mjs');
    const request = await readFile(path.join(root, 'forge/user-prompt.md'), 'utf8').catch(() => '');
    const asked = restrictedAccessAsked(request);
    if (asked.length === 0) return undefined;
    // `evalAccess` 不在 `projectContract` 的允许名单上,所以它只活在 `domain-plan.json` 里。
    const plan = await readFile(path.join(appRoot, 'industry/domain-plan.json'), 'utf8')
      .then(raw => JSON.parse(raw)).catch(() => null);
    const declared = plan?.evalAccess ?? plan?.app?.evalAccess ?? null;
    if (declared?.passcode && (declared.accounts ?? []).length > 0) return undefined;
    return {
      requestNames: asked,
      detail: '请求限定了谁能打开这个产品,而这一版的门是身份选择器:任何拿到地址的人选一个'
        + '角色就得到那个角色的数据,服务端不校验口令。静态门全绿,因为门本身没有坏 —— '
        + '它只是不是请求要的那一扇。',
      fix: '在 derive 载荷顶层写 `evalAccess: { passcode, accounts: [{ identifier, role }] }` '
        + '(键的全文见 `nocode payload derive`),`EvalSignIn` 会改为先问标识和口令、由**服务端**'
        + '校验后再绑定那个账号的角色。已经 scaffold 过就走 `nocode redomain <root> --stdin`。',
      note: '它仍然不是身份认证:口令是随交付一起公布的,绑定的还是演示身份,真正的身份是 '
        + 'Manus OAuth(见 references/sign-in.md)。它答的是「不是所有人都能进」,不是「你是谁」。',
    };
  } catch {
    return undefined;
  }
}

export async function signInReport(appRoot) {
  const custom = await stat(path.join(appRoot, 'client/src/pages/SignIn.tsx'))
    .then(() => true, () => false);
  // 声明了评测账号的构建,这份报告必须把账号本身印出来。
  //
  // 不是为了好看:那种构建里没登录的访客现在**什么权限都没有**(`router.ts` 的
  // `ANONYMOUS_ROLE`),所以交接时少了这张表,产品在审阅者手里就是打不开的 —— 而
  // 「指定评测账号无法按要求登录」正是一份交付被判过的原话。口令随交付公布是这扇门的设计,
  // 它挡的是「不是所有人都能进」,不是「你是谁」。
  const plan = await readFile(path.join(appRoot, 'industry/domain-plan.json'), 'utf8')
    .then(raw => JSON.parse(raw)).catch(() => null);
  const declared = plan?.evalAccess ?? plan?.app?.evalAccess ?? null;
  const accounts = Array.isArray(declared?.accounts) ? declared.accounts : [];
  const gated = Boolean(declared?.passcode) && accounts.length > 0;
  // 门的第三档:公开浏览照旧免登录,而**换成一个比默认角色更有权限的身份**要口令。
  //
  // 少了这一档,这份报告会把一个公众目录说成 `passcode`(交接的人以为要先登录才能看,而它不要),
  // 或者说成 `demo-persona`(交接的人以为角色随便挑,而它挑不动)。两句都不对,而这份报告正是
  // 交接时唯一被读的那一段 —— 一份交付被判过「指定评测账号无法按要求登录」,起因就是它没说清。
  const openFloor = gated && declared.scope === 'elevated';
  return {
    mode: gated ? (openFloor ? 'passcode-for-elevated-roles' : 'passcode') : 'demo-persona',
    ...(openFloor ? { publicBrowsing: 'the default role reads without signing in' } : {}),
    surface: custom ? 'client/src/pages/SignIn.tsx' : 'components/structures/eval-sign-in.tsx',
    paths: ['/sign-in', '/signin', '/login', '/log-in'],
    ...(gated
      ? {
        // 交出去的那张表。角色跟着标识走,因为审阅者要按角色分别看。
        accounts: accounts.map(account => ({ identifier: account.identifier, role: account.role })),
        passcode: declared.passcode,
      }
      : {}),
    note: openFloor
      ? 'This build keeps its front door open — a visitor who signs in to nothing still '
        + 'reads the default role\'s product, which is what a consumer-facing catalogue is '
        + 'for. What the passcode buys is a **role above that floor**: the identifiers below '
        + 'are the only way to hold one, on the server, and the persona menu will not hand '
        + 'one over. Hand the identifiers and the passcode over with the URL — without them '
        + 'a reviewer sees only the public half. It is not authentication: the passcode is '
        + 'published with the delivery and real identity is Manus OAuth (`ctx.user`) — see '
        + 'references/sign-in.md.'
      : gated
      ? 'This build declares evaluation accounts, so the door checks a passcode **on the '
        + 'server** and hands the browser a session it minted — a role written into browser '
        + 'storage binds nothing. A visitor who has not signed in holds no permissions at '
        + 'all, so hand the identifiers and the passcode over with the URL or the product '
        + 'reads as empty. It is still not authentication: the passcode is published with '
        + 'the delivery and real identity is Manus OAuth (`ctx.user`) — see '
        + 'references/sign-in.md.'
      : 'The sign-in door binds a test persona; it is not authentication and checks no '
        + 'password. The server returns the chosen role\'s data and permissions, which is what '
        + 'makes role behaviour reviewable. Say this when handing the product over: if the '
        + 'request asked for production sign-in, this does not satisfy it — real identity is '
        + 'Manus OAuth (`ctx.user`), and references/sign-in.md is the way in.',
  };
}

// A compiler error every hand-authored page hits, mapped to the one line that fixes it.
//
// `DomainRecord` is `Record<string, unknown> & {id, version, …}`, so `record.plateNumber`
// is `unknown` and `{record.plateNumber}` is `TS2322: Type 'unknown' is not assignable to
// type 'ReactNode'`. Reported from a real Mac run against a hand-authored
// `VehicleLookupPanel.tsx`, and reproduced here in a scaffolded app in three lines.
//
// The index signature is not a defect — the contract's field set is data, not a type — and
// the generated surfaces never trip on it because they all go through `FieldValue`. Only a
// page somebody wrote by hand does, and nothing told that author what to reach for:
// `references/changing-generated-code.md` did not mention the trap or the helper.
//
// So the fix travels with the error rather than living only in a reference file. Narrow on
// purpose: one signature, verified against real `tsc` output in both directions (the bad
// line errors, both suggested forms compile). A hint that fires on errors it has not been
// measured against is a hint people learn to skip.
const TYPECHECK_HINTS = [
  {
    // The message tsc emits, up to the quoted type names — matched on the pair, not on the
    // word `unknown`, which appears in unrelated errors.
    when: /TS2322: Type 'unknown' is not assignable to type 'ReactNode'/u,
    hint: "A record's field is typed `unknown` on purpose: `DomainRecord` is "
      + '`Record<string, unknown>` because the field set is contract data, not a type. Every '
      + 'generated surface renders through `<FieldValue field={f} value={record[f.name]} />` '
      + "(`@/components/structures/field-render`), which takes `unknown` and returns "
      + '`ReactNode` — use it, and the field type, units and money/date formatting come with '
      + "it. For a plain string and nothing else, `String(record.x ?? '')`. Only hand-authored "
      + 'pages hit this; see references/changing-generated-code.md.',
  },
];

export function typecheckHints(gates) {
  const hints = [];
  for (const gate of gates ?? []) {
    if (gate?.status !== 'fail') continue;
    const text = String(gate.detail ?? '');
    for (const { when, hint } of TYPECHECK_HINTS) {
      if (when.test(text) && !hints.includes(hint)) hints.push(hint);
    }
  }
  return hints;
}

// A display-only or legacy report is not enough evidence to grade. Never fill its
// missing rows from a baseline: only the producer's complete, current observation
// is accepted. The checker identity is separately checked by the report envelope.
export async function verifyEvidenceIsCurrent(appRoot, verdict, { forgeOnly = false } = {}) {
  if (verdict?.machineEvidence?.version !== 2 || !verdict.machineEvidence.staticKey
      || !Array.isArray(verdict.results) || verdict.results.length === 0
      || verdict.unchangedSinceLastRun || verdict.results.some(row => row?.unchanged)) return false;
  try {
    const forge = await forgeRoot();
    const { STATIC_GATES, validRows } = await import(pathToFileURL(path.join(forge, 'scripts/lib/machine-evidence.mjs')).href);
    const rows = forgeOnly ? verdict.results : verdict.machineEvidence.sourceResults;
    if (!validRows(rows, verdict.machineEvidence.observation, STATIC_GATES)) return false;
    const { machineStaticVerifyKey } = await import(pathToFileURL(path.join(forge, 'scripts/stages.mjs')).href);
    return verdict.machineEvidence.staticKey === await machineStaticVerifyKey(appRoot)
      && (forgeOnly || await validObservation(appRoot, verdict));
  } catch {
    return false;
  }
}

// 产品自带的行为探针(`domain.behaviour.test.ts`)在 scaffold 时生成,而夹具计划在那之后才落地:
// forge 的 `refreshPlatformDatabaseInitialData` 是 fixtures apply 之后的钩子,只在**真的**写了
// 记录时重写它。一次 `redomain` 之后计划被原样带过来,`fixtures --apply` 答 `not-required`,
// 钩子不跑,探针里留着 scaffold 时猜的日期(`2026-01-27`)—— 而 `business-rules.ts` 里手写的
// 「周期起始日必须是 15 日」照规矩把它拒了。实测:product-tests 两条红,红的不是产品。
// 所以 verify 先按**当前**计划把探针重写一遍,再交给 forge verify 做 typecheck 与执行;
// 放在 forge verify 之前,是因为 machineEvidence 的 staticKey 读的是那一刻的源码。
async function refreshProductProbes(appRoot) {
  try {
    const { scripts } = await assetPaths();
    const { refreshPlatformDatabaseInitialData } = await import(
      pathToFileURL(path.join(scripts, 'compile-database-provider.mjs')).href,
    );
    return await refreshPlatformDatabaseInitialData({ appRoot });
  } catch (error) {
    return { status: 'skipped', why: error?.message ?? String(error) };
  }
}

// forge 的 fixtures 门断言「records were never applied」，而这一条在一种状态下是假的。
//
// 它只问 `industry/planning-response.json` 在不在。`--review` 跑在**已经播过种**的产品上时，
// 把已应用的计划原样写成审校稿——记录在库里，文件只是它的镜子。于是一次合规的审校detour
// 本身就把 `verify` 染红：实测一份 PT COMEX 交付，`fixtures --apply` ok →
// `fixtures --review --split` → `verify` blocked，为清掉一个文件白跑一趟 `--apply --reviewed`
// （那趟自己回的是 `reviewUnchanged`：一条记录都没改过）。
//
// 摘的是**那一条 problem**，不是整道门：同一道门里别的 problem（真的缺记录、图片落不了地）
// 照旧算数，门的状态按剩下的重算。作者一旦动过审校稿，镜子不再相同，这条断言恢复为真。
const UNAPPLIED_REVIEW = 'fixtures authored but never applied';

export async function withoutFalseUnappliedReview(gate, appRoot) {
  if (gate?.gate !== 'fixtures') return gate;
  const problems = Array.isArray(gate.problems) ? gate.problems : [];
  if (!problems.some(problem => problem?.what === UNAPPLIED_REVIEW)) return gate;
  const { reviewMirrorsAppliedPlan } = await import('./fixtures.mjs');
  if (!await reviewMirrorsAppliedPlan(appRoot)) return gate;
  const kept = problems.filter(problem => problem?.what !== UNAPPLIED_REVIEW);
  return {
    ...gate,
    problems: kept,
    // 剩下没有 problem 了，这道门就不该是 fail。`notes` 是 report-only 的那一族，
    // 有它就还是 warn —— 和 forge 自己对这道门的读法一致。
    status: kept.length > 0 ? gate.status
      : (Array.isArray(gate.notes) && gate.notes.length > 0 ? 'warn' : 'pass'),
    reviewPending: '`industry/planning-response.json` 在盘上，但它和已应用的计划逐字相同——'
      + '这是 `fixtures --review` 在一个已播种产品上写下的镜子，不是没应用的记录。'
      + 'forge 的门只看文件在不在，所以那一条断言在这里被摘掉了。'
      + '改过审校稿之后它会立刻恢复：那时两者不再相同，也就真的有东西没应用。',
  };
}

export async function verify(root, { onProgress, browser = false } = {}) {
  const appRoot = resolveAppRoot(root);
  const observationKey = await nocodeObservationKey(appRoot);
  const probes = await refreshProductProbes(appRoot);
  if (probes?.status === 'refreshed') onProgress?.(`product probes refreshed from the current fixture plan (${probes.artifact})`);
  onProgress?.('forge verify --static: static gates only');
  const run = await runForge(['verify', appRoot, '--static', '--machine']);
  const result = parseForgeJson(run.stdout);
  if (run.code !== 0 && !result) {
    return { status: 'blocked', stage: 'forge-verify', stderr: run.stderr.slice(0, 4000) };
  }
  if (!Array.isArray(result?.results)) return result;
  if (!await verifyEvidenceIsCurrent(appRoot, result, { forgeOnly: true })) {
    const { checkerIdentityProblem } = await import('./lib/observation-evidence.mjs');
    const checker = await checkerIdentityProblem();
    return { status: 'blocked', stage: 'verify-evidence',
      why: checker
        ? `The checker's own identity could not be computed, so no verify can be current until it is fixed: ${checker}`
        : 'Complete current static evidence is unavailable; refresh verify before scoring.' };
  }

  const capabilities = await capabilityReport(appRoot);
  // 计划与运行时对「这个实体有没有记录」的分歧。放在静态门里而不是留给浏览器，
  // 是因为答案是应用自己那份播种器算出来的，毫秒级；而浏览器要花两分钟才能把同一件事
  // 报成 14 条 `did not render declared field` 加 1 条 `missing update entry`
  // —— 那 15 条读起来全都像渲染器缺陷，一条也不是。
  // 产品自己那套测试，跑一遍。
  //
  // 27 道门里没有一道跑过它。`typecheck` 证明它编得过,`build` 证明它打得出包,而
  // `server/manus-domain/domain.behaviour.test.ts` 里那几条「这条记录能不能走完 CRUD、
  // 状态能不能推进、越权会不会被拒」从生成出来那天起就没有人执行过 —— 它们编得过,所以
  // 前两道门是绿的。
  //
  // 第一次完整跑起来时红的是 `carries one record through create, read, update and delete`,
  // 而成因是产品级的:服务端把 `createdTime` 列写成毫秒数(实测 1788357503603),而它自己的
  // 校验器判日期用 `Date.parse(String(value))` —— 对数字字符串是 NaN。**任何带服务端时间戳
  // 列的实体,能创建但永远改不了**,每次编辑都是 400。`AuditLog` 在每个产品里都有这样一列。
  //
  // 拦而不是报:这些测试是这个流程自己生成的,红了说明生成器或运行时错了,不是使用者的选择。
  // 装不上依赖时 `skip` 而不是 `pass` —— 一道没跑的门报绿,正是这个仓库反复付过学费的形状。
  const productTests = await productTestGate(appRoot);
  // 恒产出一行 —— 见 `databaseTargetGate` 的注释:`completeRows` 要求 `results` 与
  // `OWN_GATES` 等长,一道时有时无的门会让每一个产品的报告读成不完整。默认那一档报 pass,
  // 只有目标不是 SQLite 而产品跑不到它时才 fail。
  const databaseTarget = await databaseTargetGate(root, appRoot);
  const seeding = await seedAgreementGate(appRoot);
  const locale = await localeWiringGate(appRoot);
  const interfaceCopy = await interfaceCopyGate(appRoot);
  const visualTheme = await visualThemeGate(appRoot);
  const clickTargets = await clickTargetGate(appRoot);
  // 导航条目的 `roles` 和角色的实体授权是同一件事的两处声明，而在这之前没有任何一道门
  // 把它们放在一起看过：一个默认角色可以拿着 62 个页面的 read 授权，只走得到 23 个。
  const navigationAccess = await navigationAccessGate(appRoot);
  const surfaceKind = await surfaceKindGate(appRoot);
  // 授权说「按行限定」,行归属说「这些行归谁」,而在这之前没有任何一道门把两者乘起来:
  // 一个交付的控制台里客户角色对 5 个实体全是 0/N,静态全绿,评审把它判成 P0。
  const rowVisibility = await rowVisibilityGate(appRoot);
  // 授权说「你能建这条记录」，而它必填的那一格要选的东西这个角色读不到——表单里是个禁用的
  // 空框，提交上去被服务端拒。一份智慧医养产物的验收把它记成唯一的 D0 Major：一个角色、
  // 一条读授权、五个模块建不出记录。`derive-precheck` 在 payload 上问过同一句，这里问的是
  // 契约——pack 路径不跑 derive，`extend` 又能在 scaffold 之后改授权。
  const relationAccess = await relationAccessGate(appRoot);
  // 上面那道门问「读不读得到」,答案是布尔的:授权是**任何**按行表达式就放过。放过的那一半
  // 是这一道的由来 —— 指派字段的候选集里只剩本人时,读得到 1 行不是「够用」,而是这一步不可
  // 完成。评测里 `frappe-light-b-only-01` 的 blocker
  // (`core.workflow.security-assignment-unavailable`)逐字是这一幕:保安复核得了新报告,
  // assignee 下拉只列出他自己,动作随后 403 missing assignedTo,报告交不到指定员工手上。
  // 当时二十几道门全绿,因为每道门问的都对,缺的是把它们乘起来的那一问。
  //
  // 这一问只能**量**,不能从授权字符串读。2026-09-09 上面那道门里短暂存在过一版静态判据
  // (拿正则认 `record.id == user.id`),已撤:实测那个拼写放行 2 行(subject claim 一行 +
  // identityScoped 分支又发一行,都盖成 `_ownerId: persona-<角色>`),而写法相近的
  // `record.id == user.subjectId` 只放行 1 行 —— 只认字面必然把这两种看颠倒。判据的完整
  // 记述在 `assignment-reachability.mjs` 的文件头。
  const assignmentReachability = await assignmentReachabilityGate(appRoot);
  // 声明成「量」的那一格,指到了一列数不出来的东西上。一份 NightPOS 排班日历把
  // `schedule.amountField` 指到 `startAt`(`datetime`):`Number(ISO 串)` 是 NaN,页面把它
  // 原样印出来,桌面视口 12 条记录印了 12 个字面的 `NaN`。typecheck / build / 契约门 /
  // smoke 全绿,只有 `judge --url` 说话(blocker,100 -> 75)—— 因为没有任何一道门问过
  // 「印出来的这个数是不是一个数」。判据只读声明的 `type`,不读值:contract.ts 的
  // metrics/charts/schedule/periodicGrid/queries,加上只住在 domain-plan.json 里的
  // rollup 与 reports。417 个出厂包上检查 73 个引用位、命中 0。
  const numericReferences = await numericReferenceGate(appRoot);
  const optionCopy = await optionCopyReport(appRoot);
  const narrowedColumns = await narrowedColumnReport(appRoot);
  const dashboardFigures = await dashboardFiguresReport(appRoot);
  const statedRules = await statedRulesReportGate(root, appRoot);
  // 上面那道门数规则，这一道要证据：手写的拒绝有没有被产品自己的测试驱动过一次。
  const criticalPathTests = await criticalPathTestGate(appRoot);
  const deliverySecrets = await deliverySecretsGate(appRoot);
  const declaredKind = await kindDegradationReport(appRoot);
  const projectionReach = await projectionReachReport(appRoot);
  const signIn = await signInReport(appRoot);
  const restrictedAccess = await restrictedAccessNote(root, appRoot);
  // 请求要的能力这个流程做不出来 —— 在**交付那一刻**再说一次。
  //
  // `brief` 已经说过一次(`REQUEST_STACK.capabilityGap`),而那是第一分钟的 stderr,交付发生
  // 在第九分钟。一份交付的车辆控制台就是这么丢的:语音提示在 brief 里被点过名,产品把它做成
  // 了一列 `status`,交接时没有任何一句话提过,验收自己发现了并判「产品能力未实现」。
  //
  // 和 `signIn` 同一个位置、同一个理由:这两件事都是**从屏幕上看不出来**的,而看不出来的
  // 事只写在文件里等于没写。同样只报不拦——产品是对的,少的是一句话。
  const capabilityGap = await requestCapabilityGap(root);
  // The end-to-end clock, reported on the one command every delivery runs. `verify` is the
  // second of the three stages a delivery is made of, so this is nearly always `pending` —
  // and `pending` past the budget already reads `over`, which is the moment it is still
  // cheap to know. Read off `forge/nocode-flow.log`, never measured here: this command is
  // 10-20 seconds of a run whose question is minutes.
  const budget = await budgetReport(root);
  // Semantic gaps are reported here but do not masquerade as compiler failures. The
  // bounded repair stage consumes `needsAi`; the business judge blocks delivery if any
  // remain after repair and fresh evidence collection.
  const semanticProof = await semanticProofReport(appRoot);
  const { waived: notApplicable, reinstated } = await splitWaivedGates(
    appRoot, result.results.filter(gate => NOT_APPLICABLE_BY_DESIGN.has(gate.gate)),
  );
  const applicable = [
    ...await Promise.all(result.results
      .filter(gate => !NOT_APPLICABLE_BY_DESIGN.has(gate.gate))
      .map(gate => withoutFalseUnappliedReview(gate, appRoot))),
    ...reinstated,
    seeding,
    locale,
    interfaceCopy,
    visualTheme,
    clickTargets,
    navigationAccess,
    surfaceKind,
    rowVisibility,
    relationAccess,
    assignmentReachability,
    numericReferences,
    productTests,
    criticalPathTests,
    deliverySecrets,
    databaseTarget,
  ];
  const failed = applicable.filter(gate => gate.status === 'fail');
  const hints = typecheckHints(applicable);
  const staticVerdict = {
    ...result,
    machineEvidence: { ...result.machineEvidence, sourceResults: result.results },
    status: failed.length === 0 ? 'ok' : 'blocked',
    ...staticVerdictAdvice(root, applicable),
    results: applicable,
    capabilities,
    signIn: restrictedAccess ? { ...signIn, restrictedAccess } : signIn,
    // Printed at the top of the verdict, not only as one row among thirty gates: which
    // database the product runs on is the first thing a reader has to configure and the
    // last thing anyone would think to check. Absent on the default, as everywhere else.
    ...(databaseTarget && databaseTarget.provider !== 'local-sqlite'
      ? {
        databaseTarget: {
          provider: databaseTarget.provider,
          status: databaseTarget.status,
          detail: databaseTarget.detail,
          ...(databaseTarget.environment ? { environment: databaseTarget.environment } : {}),
          recordPath: path.join(root, 'database-target.json'),
        },
      }
      : {}),
    ...(capabilityGap ? { capabilityGap } : {}),
    ...(budget ? { budget } : {}),
    ...(semanticProof ? {
      semanticProof: {
        ...semanticProof.summary,
        reportPath: semanticProof.reportPath,
        status: semanticProof.summary.repairable > 0
          || semanticProof.summary.needsAi > 0 || semanticProof.summary.blocked > 0
          ? 'needs-repair' : 'proved',
      },
    } : {}),
    ...(hints.length > 0 ? { hints } : {}),
    ...(optionCopy ? { optionCopy } : {}),
    ...(narrowedColumns ? { narrowedColumns } : {}),
    ...(dashboardFigures ? { dashboardFigures } : {}),
    // report，不是 gate：修法在 forge 的编译边界上，不是这道门能替产品做的决定。
    // 但差额本身必须每次都看得见——否则它只在有人跑 `judge` 时才浮出来。
    ...(statedRules && statedRules.status === 'warn' ? { statedRules } : {}),
    ...(declaredKind && declaredKind.status === 'warn' ? { declaredKind } : {}),
    ...(projectionReach && projectionReach.status === 'warn' ? { projectionReach } : {}),
    notApplicableByDesign: notApplicable.length > 0
      ? {
        gates: notApplicable.map(gate => gate.gate),
        why: 'These gates check that a View\'s own page-file source contains its fields and '
          + 'markup literally. dajgo-nocode composes every View through one shared ViewRenderer '
          + 'instead — forge\'s own `authorship` gate names this pattern directly ("a shared '
          + 'renderer is not" fine) and is not something a generic renderer can pass without '
          + 'reverting to per-page authored JSX, which is the step this skill exists to skip. '
          + 'Waived per problem, not per gate: a finding against a page file that no longer '
          + 'renders `<ViewRenderer>` is reinstated into `results` above and counts, because the '
          + 'reason for the waiver is that file, and that file changed. `photographs` is here '
          + 'for the same reading distance rather than the same rule: the `<img>` is three '
          + 'imports from the page and the gate follows one. A hand-authored page that drops '
          + 'the picture the structure would have drawn is reinstated with the other two.',
        ...(await summariseWaived(appRoot, notApplicable)),
      }
      : undefined,
  };
  const { verdict: spoken, said } = omitRepeatedRationale(
    staticVerdict, await rationaleSaid(appRoot),
  );
  await recordRationale(appRoot, said);
  spoken.observationEvidence = await sealObservation(appRoot, spoken, observationKey);
  if (!browser) return spoken;
  if (staticVerdict.status !== 'ok') {
    // Deliberately not a browser pass. Opening one now would spend minutes rediscovering
    // in a browser what a failing static gate already said in seconds, and `--force-browser`
    // is the only way to open it — which would also waive the very gate that just failed.
    return {
      ...spoken,
      browserQa: {
        status: 'skipped',
        why: 'A static gate failed. Browser QA runs only over an app whose static gates are '
          + 'green, because the flag that opens the browser here also waives whatever failed.',
        failedGates: failed.map(gate => gate.gate),
      },
    };
  }
  return withBrowserPass(appRoot, spoken, onProgress);
}

// The codes `browserRuntimePreflight` throws, named here so they survive the trip out.
// `tests/browser-evidence.test.mjs` reads the corpus script itself and fails when it
// throws a code this set does not carry, so the two cannot drift apart in silence.
export const PREFLIGHT_CODES = new Set(['PLAYWRIGHT_COLLECTOR_UNAVAILABLE', 'BROWSER_RUNTIME_UNAVAILABLE']);

// Whether the instrument exists, asked before the instrument is used.
//
// forge already draws this line and draws it twice: `browserRuntimePreflight` throws
// `PLAYWRIGHT_COLLECTOR_UNAVAILABLE` when the driver will not import and
// `BROWSER_RUNTIME_UNAVAILABLE` when no Chromium executable can be found. Both are
// statements about this machine, not about the product. Calling the same preflight here,
// before spending the minutes, is what keeps that distinction alive on the way out: a run
// that never opened a browser must not be reported in the same word as a run that opened
// one and found defects. Three recorded incidents are this exact collapse — a worktree
// with no `node_modules` returning empty findings, a Chromium killed by the OOM killer
// read as a product defect, and `--force-browser` answering `{"status":"ok","results":[]}`
// over a pass whose own observation said `failed`.
//
// Imported from the shared corpus rather than reimplemented, so the check and the launch
// agree by construction — `assetPaths().scripts` is the same resolver `readIndex` uses,
// and it is what makes this work in both install layouts (a dev checkout, where these
// scripts sit beside the skill, and the packaged shape, where they sit inside the
// vendored forge). A module that cannot even be imported is itself an unavailable
// instrument, which is why that failure lands in the same `catch` rather than throwing.
async function corpusPreflight() {
  const { scripts } = await assetPaths();
  const module = path.join(scripts, 'browser-runtime.mjs');
  const { browserRuntimePreflight } = await import(pathToFileURL(module).href);
  return browserRuntimePreflight();
}

// `preflight` is injectable for one reason: the branch below only ever runs on a machine
// that cannot open a browser, which is not the machine the tests run on. A guard whose
// failure arm has never once executed is the recorded bug this repo has already paid for
// twice (a `contractDefects` finding that threw `ReferenceError` the first time it fired).
export async function browserInstrument({ preflight = corpusPreflight } = {}) {
  try {
    await preflight();
    return { status: 'ready' };
  } catch (error) {
    const detail = String(error?.message ?? error);
    // Only forge's own two codes are passed through by name. Reading the prefix off any
    // `WORD:` message looked equivalent and was not: Node's own errno strings are shaped
    // exactly like that, so an unreadable module reported itself as `ENOENT` — a code
    // nothing downstream knows, dressed as one it might. Anything that is not one of the
    // two known codes is labelled as what it actually is and keeps its detail.
    const code = [...PREFLIGHT_CODES].find(known => detail.startsWith(`${known}:`));
    return {
      status: 'unavailable',
      code: code ?? 'BROWSER_PREFLIGHT_FAILED',
      detail: detail.slice(0, 600),
    };
  }
}

// The observation's identity, taken before and after the pass.
//
// `.manus/browser-observation.json` is a file on disk that outlives the run that wrote
// it, and every consumer here reads it by path. So "the file exists and says passed" is
// not the same claim as "this pass wrote that". forge catches a collector that dies —
// the `collect-browser-qa` call is wrapped in `.catch`, by design, so a crash becomes
// stdout rather than an exception — and then reads the observation path anyway. When the
// collector was killed (OOM is the recorded case) the file it reads is the *previous*
// run's, and a verdict built on it certifies a browser that never opened.
async function observationStamp(appRoot) {
  return stat(path.join(appRoot, OBSERVATION_PATH))
    .then(info => ({ mtimeMs: info.mtimeMs, size: info.size }), () => null);
}

// The decision itself, separated from the two `stat` calls that feed it so it can be
// executed rather than read. `before === null` is not staleness: there was no earlier
// observation for this pass to be mistaken for.
export function staleObservation(before, after) {
  if (!before || !after) return false;
  return after.mtimeMs <= before.mtimeMs;
}

// The second call. `--force-browser` is precise *here* and nowhere else: everything it
// would otherwise hide has already been judged green by the caller above.
async function withBrowserPass(appRoot, staticVerdict, onProgress) {
  const instrument = await browserInstrument();
  if (instrument.status !== 'ready') {
    return {
      ...staticVerdict,
      // Nothing was verified, so nothing is green — but the word for it is `unavailable`,
      // not `blocked`. A caller reading this one has a machine to fix; a caller reading
      // the other has a product to fix, and telling them apart is the whole point.
      status: 'blocked',
      browserQa: {
        status: 'unavailable',
        code: instrument.code,
        detail: instrument.detail,
        why: 'The browser was never opened: this machine cannot launch one. That is a '
          + 'statement about the instrument, not about the app — no product finding, '
          + 'and no product clearance, follows from it.',
      },
    };
  }
  const observedBefore = await observationStamp(appRoot);
  onProgress?.('forge verify --force-browser: preview + browser QA (minutes, not seconds)');
  const run = await runForge(['verify', appRoot, '--force-browser']);
  const result = parseForgeJson(run.stdout);
  if (!result) {
    return {
      ...staticVerdict,
      status: 'blocked',
      browserQa: { status: 'blocked', stage: 'forge-verify --force-browser', stderr: run.stderr.slice(0, 4000) },
    };
  }
  // The verdict comes from the observation file, never from `result.results`.
  //
  // This is not a preference. Measured on a real 59-View run: `forge verify
  // --force-browser` returned `{"status":"ok","results":[]}` with a `staticReused` note
  // — it had reused the recorded static gates and reported no gate rows at all — while
  // the pass it had just spent eight minutes on wrote an observation whose own status
  // was `failed`, carrying 147 routeStateFailures, 32 formProjectionFailures, 2
  // identityFailures and 1 inertActionFailure, plus an `active-repair.json` naming
  // them. An earlier cut of this function read the gate list, found it empty, and
  // reported `ok`. Absence of gate rows is not absence of findings, and a quality gate
  // that reads one as the other is worse than no gate: it certifies what it did not check.
  const observation = await readObservation(appRoot);
  if (!observation) {
    return {
      ...staticVerdict,
      status: 'blocked',
      browserQa: {
        status: 'blocked',
        why: 'The browser pass wrote no observation. Nothing was verified, so nothing is '
          + 'green — this is reported as blocked rather than ok on purpose.',
        observation: OBSERVATION_PATH,
      },
    };
  }
  // Fresh, or not evidence about this run at all.
  //
  // A pass takes minutes and rewrites this file; a file whose mtime did not move across
  // the call was not written by the call. The measured case that motivates it: a rerun
  // that returned identical timings in ten seconds and never opened a browser, read as a
  // second clean result. `null` before means there was nothing to go stale.
  const observedAfter = await observationStamp(appRoot);
  if (staleObservation(observedBefore, observedAfter)) {
    return {
      ...staticVerdict,
      status: 'blocked',
      browserQa: {
        status: 'stale',
        why: 'The observation on disk predates this run — the pass wrote no new one, so '
          + 'whatever it says was measured against an earlier build. Reported as blocked '
          + 'rather than replayed: an old green is not a current green.',
        observation: OBSERVATION_PATH,
        observedAtMs: observedAfter.mtimeMs,
        runStartedAfterMs: observedBefore.mtimeMs,
      },
    };
  }
  const passed = observation.status === 'passed';
  return {
    ...staticVerdict,
    status: passed ? 'ok' : 'blocked',
    browserQa: {
      status: passed ? 'ok' : 'blocked',
      findings: findingCounts(observation),
      // `viewportDeferred`: a red desktop skips mobile by design (the second viewport
      // costs about half the pass again), so an empty mobile section after a failed
      // desktop is expected rather than a second clean result.
      collection: observation.collection ?? null,
      // Where the findings themselves live. They are not inlined: a 59-View pass writes
      // far more of them than belongs in a command's stdout, and `forge repair` reads
      // this same file rather than anything this function returns.
      observation: OBSERVATION_PATH,
    },
  };
}

const OBSERVATION_PATH = '.manus/browser-observation.json';

async function readObservation(appRoot) {
  try {
    const { readFile } = await import('node:fs/promises');
    const path = await import('node:path');
    return JSON.parse(await readFile(path.join(appRoot, OBSERVATION_PATH), 'utf8'));
  } catch {
    return null;
  }
}

// Which arrays are findings and which are receipts. Mirrors the split `forge repair`
// makes (`NOT_FINDINGS`): anything named `verified*` is evidence that something worked,
// and `primaryTaskFlows`/`images`/`viewport` are structure rather than defects. Counting
// those as findings would report a clean pass as a failing one.
const NOT_FINDINGS = /^(?:verified|primaryTaskFlows$|images$|viewport$|completed$|horizontalOverflow$)/u;

function findingCounts(observation) {
  const counts = {};
  for (const viewport of ['desktop', 'mobile']) {
    const section = observation[viewport];
    if (!section || typeof section !== 'object') continue;
    for (const [key, value] of Object.entries(section)) {
      if (!Array.isArray(value) || value.length === 0) continue;
      if (NOT_FINDINGS.test(key)) continue;
      counts[`${viewport}.${key}`] = value.length;
    }
  }
  return counts;
}
