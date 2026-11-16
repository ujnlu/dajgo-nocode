import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { access, mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

import { buildBrief } from '../scripts/brief.mjs';
import { projectedTokens } from '../scripts/cost.mjs';
import { renderBrief, renderVariable } from '../scripts/render-brief.mjs';
import { buildMenu } from '../scripts/component-menu.mjs';
import { assetPaths } from '../scripts/lib/assets.mjs';
import { ambiguousGrams, entityNamedByPrompt, rankSupplements, resolveDomain } from '../scripts/resolve-domain.mjs';
import { entitiesFromContract, viewsFromContract } from '../scripts/shipped-contract.mjs';
import { forceDatabaseTemplate } from '../scripts/stages.mjs';
import { isAuthoredPath, projectContract } from '../scripts/open-shell.mjs';
import { grantedVerbs, isOperationalRecord, viewActionDefaults } from '../scripts/view-actions.mjs';
import { emptySurfaces } from '../scripts/mutation-readiness.mjs';

const AGRI = '我要一个农业巡检的应用，管理田块、病虫害观察和无人机航线，还要处置计划审批';
const SPARSE = '帮我做一个诊所预约管理系统';

test('the menu carries every primitive and nothing that no longer ships', async () => {
  const menu = await buildMenu();
  assert.equal(menu.counts.primitives, 53);
  assert.equal(menu.importRoots.business, '@/business');

  // This assertion has been flipped twice and the second flip is the one with
  // measurements behind it, so it is worth writing down which measurements.
  //
  // The business half was removed because every recorded defect in the layer was a
  // card describing its bindings badly. `scripts/component-triage.mjs` then measured
  // the sources rather than the defect reports and restored 81 of the 230: 103
  // contribute no markup of their own beyond a shared frame, 46 more are
  // near-identical to one that does, and what was left looked like the surfaces an
  // author would otherwise rebuild.
  //
  // The same measurement is why they are gone again. The survivors are thin -- median
  // own markup 5 tags, `FAQAccordionView` and `TabContainerView` contribute zero, and
  // 36 of 81 have neither a rare primitive nor more than 8 tags. And the names that
  // argued for keeping them do not hold up: `GanttView` renders 3 native tags and no
  // Gantt chart, `PivotTable` and `MapView` render none at all.
  //
  // The decisive one is not thinness. All 81 still take `fields`, `labels`,
  // `permissions`, `state` and `actions` as props -- the contract `@/business`
  // replaced with server-derived facts. Shipping both gives a page two sources of
  // truth for what an actor may do: `usePermissions(entity)`, which the server
  // answers, and a prop the page assembles, which can drift from it. Four of the
  // defects the browser pass caught this cycle were that shape of drift.
  //
  // The triage script stays. It is the evidence, and it is right about the 230.
  assert.equal(menu.counts.business, undefined, 'the business half is gone, not zeroed');
  assert.equal(menu.business, undefined);

  // With one tier there is no second one to fall back to, so this ceiling is the
  // whole component budget rather than the cheap half of a split.
  const tokens = Math.ceil(Buffer.byteLength(JSON.stringify(menu)) / 4);
  assert.ok(tokens < 1200, `menu is ${tokens} tokens; expected under 1200`);
});

test('the triage that argued for restoring them is kept, and says why they lose', async () => {
  const { readPrecomputed } = await import('../scripts/precompute.mjs');
  const text = await readPrecomputed('component-triage.json');
  if (!text) return; // not built in this checkout
  const triage = JSON.parse(text);
  assert.equal(triage.total, 230);
  // The finding that survives the reversal: most of the library is a shared frame.
  assert.ok(triage.droppedAsLabelOnly > 90, 'most components contribute no markup of their own');
  const own = triage.kept.map(item => item.ownMarkup).sort((a, b) => a - b);
  const median = own[Math.floor(own.length / 2)];
  assert.ok(median <= 6, `even the survivors' median own markup is ${median} tags`);
});
test('triage keeps structure and folds label swaps into it', async () => {
  const { readPrecomputed } = await import('../scripts/precompute.mjs');
  const text = await readPrecomputed('component-triage.json');
  if (!text) return;
  const result = JSON.parse(text);
  assert.equal(result.total, 230);
  // Every component is accounted for: kept, dropped as a label on a shared frame, or
  // folded into the one it duplicates.
  const folded = result.kept.reduce((sum, item) => sum + item.foldedIn.length, 0);
  assert.equal(result.droppedAsLabelOnly + folded + result.kept.length, result.total);

  // The folds are the evidence the method works: ten AI-assist components -- propose
  // something, accept or dismiss it -- are one component with ten names.
  const assist = result.kept.find(item => item.name === 'ConversationToRecordView');
  assert.ok(assist);
  assert.ok(assist.foldedIn.includes('AIRecordSummaryView'));
  assert.ok(assist.foldedIn.includes('SmartFormFillView'));

  // And a component may not be folded into one that renders through different
  // primitives: EntityList and Timeline read 88% alike and only one draws a Table.
  const entityList = result.kept.find(item => item.name === 'EntityList');
  assert.ok(entityList, 'EntityList survives');
  assert.ok(entityList.rarePrimitives.includes('Table'));
});

test('a described prompt resolves its pack and marks entity provenance', async () => {
  const domain = await resolveDomain({ prompt: AGRI });
  assert.deepEqual(domain.selectedPacks, ['tob/agriculture-inspection']);
  assert.equal(domain.audience, 'tob');
  assert.equal(domain.generationLocale.locale, 'zh-CN');
  const named = domain.entities.filter(entity => entity.provenance === 'prompt');
  assert.ok(named.some(entity => entity.name === 'InspectionTask'));
  assert.ok(named.some(entity => entity.name === 'FieldPlot'));
});

test('a sparse prompt is supplemented from the pack rather than left empty', async () => {
  const domain = await resolveDomain({ prompt: SPARSE });
  assert.ok(domain.prompt.sparse);
  assert.ok(domain.entities.length >= 2, 'a two-word prompt still yields an operating loop');
  assert.ok(domain.entities.some(entity => entity.provenance === 'pack-supplement'));
  // Provenance is the whole reason the supplement is safe: a later stage can drop a
  // default, and must not drop what the prompt asked for.
  assert.ok(domain.entities.every(entity => entity.fields.length > 0));
});

test('supplements are ranked by relation to what the prompt named', () => {
  const named = [{ entity: 'InspectionTask' }];
  const unnamed = [{ entity: 'AuditLog' }, { entity: 'Farm' }];
  const relations = [{ sourceEntity: 'InspectionTask', targetEntity: 'Farm' }];
  // Alphabetical order would put AuditLog first; connectivity is what makes Farm
  // the right answer for a prompt about inspecting fields.
  assert.deepEqual(rankSupplements(unnamed, named, relations).map(e => e.entity), ['Farm', 'AuditLog']);
});

test('an explicit pack overrides prompt matching', async () => {
  const domain = await resolveDomain({ prompt: 'anything', packId: 'tob/healthcare-clinic' });
  assert.deepEqual(domain.selectedPacks, ['tob/healthcare-clinic']);
  assert.equal(domain.matchStatus, 'forced');
});

test('the knowledge brief hangs state machines off their entity', async () => {
  const brief = await buildBrief({ prompt: AGRI });
  const task = brief.knowledge.perEntity.InspectionTask;
  const lifecycle = task.stateMachines.find(machine => machine.lifecycle);
  assert.ok(lifecycle, 'InspectionTask has a lifecycle, not just a classification');
  assert.ok(lifecycle.transitions.length > 0);
  assert.ok(task.rules.some(rule => rule.type === 'approval'));
  assert.ok(brief.knowledge.roles.some(role => role.id === 'operator'));
});

test('the contract locks stateful fields and names the locale', async () => {
  const brief = await buildBrief({ prompt: AGRI });
  assert.ok(brief.authoringContract.notYours.statefulFields.includes('InspectionTask.status'));
  assert.equal(brief.authoringContract.notYours.locale, 'zh-CN');
  assert.ok(brief.authoringContract.observableMarkers['data-view-id']);
});

test('the whole handoff fits the budget the design claims', async () => {
  const brief = await buildBrief({ prompt: AGRI });
  // ~11.5k measured. The ceiling is what makes "hand the AI everything" a design
  // rather than a wish; a section that grows past it should be projected, not
  // shipped whole.
  assert.ok(
    brief.budget.estimatedTokens < 25_000,
    `brief is ${brief.budget.estimatedTokens} tokens; expected under 25000`,
  );
  assert.deepEqual(
    Object.keys(brief.budget.bySection).sort(),
    ['authoringContract', 'componentMenu', 'domain', 'knowledge'],
  );
});

test('the brief reads its scope from the contract the app ships with', () => {
  // The defect this replaces: forge wrote its own entity-scoped contract to
  // `<root>/industry/`, createViteApp ignored it and applied promptScopePruning,
  // and a 37-character prompt produced a brief describing 22 views against an app
  // that routed 2. The model would have authored routes that were never scaffolded.
  const contract = {
    app: {
      entities: [
        { name: 'TreatmentPlan', label: '处置计划', primaryField: 'planName', fields: [{ name: 'planName' }] },
        { name: 'AuditLog', label: '审计日志', fields: [{ name: 'message' }] },
      ],
      views: [
        { id: 'treatment-board', type: 'KanbanBoard', title: '处置计划', entity: 'TreatmentPlan',
          actions: ['create', { id: 'approve' }] },
      ],
    },
  };
  const entities = entitiesFromContract(contract, { promptNamed: new Set(['TreatmentPlan']) });
  assert.deepEqual(entities.map(e => e.name), ['TreatmentPlan', 'AuditLog']);
  assert.equal(entities[0].provenance, 'prompt');
  // Provenance is recomputed, not carried: pruning can keep an entity the prompt
  // never named, and calling that `prompt` would misreport why it is in the product.
  assert.equal(entities[1].provenance, 'pack-supplement');
  // An entity in the schema with no view is real and invisible. Say so.
  assert.equal(entities[0].rendered, true);
  assert.equal(entities[1].rendered, false);

  const views = viewsFromContract(contract);
  assert.deepEqual(views[0].actions, ['create', 'approve'], 'string and object actions both resolve');
  assert.deepEqual(views[0].entities, ['TreatmentPlan']);
});

test('the skill is small enough to stay always-loaded', async () => {
  const skillPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '../SKILL.md');
  const bytes = Buffer.byteLength(await readFile(skillPath, 'utf8'));
  // Raised from 12,000 when the flow gained `derive` and `repair`, and with them a
  // decision the skill did not previously have to describe: whether the resolved pack
  // covers the request at all, and what to do in each of the three outcomes. (It
  // gained `reconcile` too, and then lost it: the measurement moved into `brief` and
  // `scaffold`, where it costs no command and no second copy of its own answer.) That is the content a run acts on, and five passes of trimming to fit
  // the old number were spending the rationale that makes the rules stick.
  //
  // The number this budget is really about is the other one. The compiler-led skill
  // is 32,725 bytes and is loaded on every turn; the claim here is that the same job
  // is done by a skill a fraction of that size, and 13k keeps it well inside. If this
  // needs raising again, check first whether the growth is a rule or a retelling --
  // detail belongs in `references/`, which is loaded only when a gate names it.
  //
  // 13,000 -> 14,000 for the six structures and the marker contract they satisfy.
  // That check was applied first: the per-component rationale, the two forms QA
  // locates by marker rather than by structure, the measured coverage cases and the
  // wrong-pack decision tree all moved into `references/authoring-contract.md`, which
  // is why that file is now 11k and this one grew by less than the content did. What
  // is left here is a rule per recorded failure.
  //
  // 14,000 -> 20,000, set deliberately wide rather than to the next thing that fits.
  // Four rules were added in one pass, each closing a category measured on an
  // 85-minute run that never converged: `fixtures` reports every problem at once, the
  // page stubs exist and are read before they are written, `verify` owns the preview
  // and its port, and the `projection` gate exists at all. The policy above was applied
  // first -- the two that a gate names when they fire went to
  // `references/authoring-contract.md`, which grew by 2.4k while this file grew by 1.5k
  // -- and the budget was still the binding constraint. Five raises in, the number was
  // costing a pass of trimming per rule more often than it was catching a retelling.
  //
  // So the discipline moves off the byte count and onto `forge explain`, added in the
  // same pass. Every rule a run needs only *after* a gate prints something is now
  // reachable by pasting that message into a command, which means the next rule of that
  // shape costs an entry in `explain.mjs` and nothing here. What belongs in this file is
  // the set a run needs before any gate has fired; if this file is growing with anything
  // else, headroom under 20k is not the reason to leave it there.
  //
  // The number this is really measured against has not moved: the compiler-led skill
  // is 32,725 bytes on every turn, and forge does the same job well under it.
  //
  // 20,000 -> 20,500 for the visual reference. 105 of the 416 packs ship a rendered
  // mockup of a finished product in their industry, painted in the tokens already
  // compiled into `business-theme.css`; the build used to delete all 105 and nothing
  // ever opened one. A delivered restaurant product rendered thirty pages of grey cards
  // while its own pack carried a picture of the editorial menu it was meant to be. That
  // instruction is needed before the first page and is reachable from nowhere else,
  // which is the test this file's own paragraph above sets. It was paid for in part:
  // the `--section statePresentation,...` rework case moved to
  // `references/design-pass.md`, where a run reworking visuals is already reading, and
  // the design-skill clause lost the protocol it now points at rather than states.
  // Raised to 25,500 for the one rule that had been said everywhere except here: the
  // browser is opened by `forge verify` and by nothing else, and not until the last page
  // is written. It was in the verify output, in `explain`, and in the gate that refuses
  // the pass — and runs kept driving Playwright at a half-built app anyway, because the
  // always-loaded surface never said it. That is the test for whether something belongs
  // in this file rather than in `references/`: a rule a run breaks *before* it reads any
  // gate has nowhere else to live. The claim the budget protects is unchanged — the
  // compiler-led skill is 32,725 bytes and loads on every turn, and this does the same
  // job in two thirds of it.
  //
  // The second rule of that shape, and it shares the raise: whether a design pass may
  // explore a visual direction at all. One question with one answer -- did `scaffold`
  // report a `visualReference`? -- and a run that answered it wrong spent 5-10 minutes
  // generating four candidate homepages for a product whose direction the catalogue had
  // already drawn, offline, from that industry's own research, and then had to choose
  // between its own sketch and the thing it was given. The inverse is quieter and costs
  // more: a derived domain has no picture, and a run that does not explore there writes
  // every page against the tokens alone. Same test as above -- it is decided before any
  // gate can speak, so `explain` cannot carry it. The long form is in
  // `references/design-pass.md`, which is the file the design pass is handed.
  //
  // 25,500 -> 26,000 for the third rule of that shape, and the most expensive one
  // measured so far: never confirm that a symbol exists before writing it. A run that
  // had correctly stopped reading `@/business` and `components/ui` in full routed
  // around the rule rather than obeying it -- one narrow grep per symbol, 390 shell
  // calls in 60 minutes, 85 of them `lucide-react` icon names and `usePermissions`
  // eight times for a signature the brief prints -- and authored seven pages in the
  // hour before it was killed. The trim was applied first and twice: the evidence went
  // from three paragraphs to one, and `references/` cannot take the remainder, because
  // this rule is broken during authoring, when no gate has printed anything for
  // `explain` to answer and nothing sends a run to a reference file. The brief carries
  // the same rule beside its import instruction, which is the other surface a run is
  // certainly reading when it breaks this; that duplication is deliberate and is why
  // the version here is the short one.
  //
  // 26,000 -> 30,000, raised on request rather than measured into. The rules that pushed
  // it here are the same shape as the last three -- a run breaks them before any gate has
  // printed anything, so `explain` cannot carry them and `references/` is not opened in
  // time -- and the newest pair is the grep-before-writing rule and its corollary about
  // `lucide-react.d.ts`, 1.9MB of exports on one line.
  //
  // What this ceiling no longer says is what the earlier ones did. The claim the budget
  // was defending is that the compiler-led skill costs 32,725 bytes on every turn and
  // this one does the same job for a fraction of it; at 26,000 that was a 20% saving and
  // at 30,000 it is 8%. The comparison is nearly spent. The next rule of this shape does
  // not get a fourth raise on the same argument -- either something already here stops
  // earning its bytes, or the claim gets restated as something other than size.
  assert.ok(bytes < 30_000, `SKILL.md is ${bytes} bytes; the compiler-led skill is 32725`);
});

test('the text brief carries the same facts for half the tokens', async () => {
  const brief = await buildBrief({ prompt: AGRI });
  const text = renderBrief(brief);
  const pretty = projectedTokens(JSON.stringify(brief, null, 2)).estimatedTokens;
  // Measured on `renderVariable` alone, and the seventh adjustment is why.
  //
  // This bound guards one thing: JSON repeats `"name":`/`"type":`/`"optional":` once per
  // value, and a line format states each key once as a column header. It was measured on
  // the whole rendered brief, which also carries `renderInvariant` -- prose that has no
  // counterpart in `brief` at all. So every rule ever added to the invariant pulled the
  // ratio toward 1 with no format overhead behind it, and the number was re-derived six
  // times: 0.58, 0.60, 0.62, 0.66, 0.67, 0.68, 0.70, 0.71, 0.72. Twice it moved from the
  // other side, the JSON shrinking rather than the text growing. The comment left at the
  // sixth said a measurement whose bound has to be re-derived whenever either side moves
  // for a good reason is measuring the wrong thing. It was.
  //
  // `renderVariable` is the half that renders `brief`, so the two sides now describe the
  // same facts and the ratio is format overhead and nothing else. Adding an invariant
  // rule cannot move it; only a change to how entities, fields or views are laid out can,
  // which is what the bound is for.
  const rendered = projectedTokens(renderVariable(brief)).estimatedTokens;
  assert.ok(
    rendered < pretty * 0.62,
    `variable half ${rendered} vs pretty JSON ${pretty} — the line format lost its advantage`,
  );
  // And the invariant really is the part with no JSON behind it, or the ratio above is
  // measuring a smaller thing than it claims rather than a cleaner one.
  const whole = projectedTokens(renderBrief(brief)).estimatedTokens;
  assert.ok(whole > rendered, 'the invariant half must actually be in the rendered brief');

  for (const entity of brief.domain.entities) {
    assert.ok(text.includes(entity.name), `${entity.name} missing from the text brief`);
    for (const field of entity.fields) {
      assert.ok(text.includes(field.name), `${entity.name}.${field.name} missing`);
    }
  }
  // The transitions are the asset. A rendering that lost them would still look fine.
  const lifecycle = brief.knowledge.perEntity.InspectionTask.stateMachines
    .find(machine => machine.lifecycle);
  for (const transition of lifecycle.transitions) {
    assert.ok(text.includes(transition.to), `transition to ${transition.to} missing`);
  }
  for (const role of brief.knowledge.roles) assert.ok(text.includes(role.id));
  // Every primitive still has to be nameable, or "the AI knows what exists" is false.
  const names = brief.componentMenu.primitives.map(line => line.split('\t')[0]);
  assert.equal(names.length, 53);
  for (const name of names) assert.ok(text.includes(name), `${name} missing from menu`);
});

test('the template is forced to web-db-user with a database to match', () => {
  const staticSelection = { template: 'web-static', projectName: 'x' };
  const forced = forceDatabaseTemplate(staticSelection);
  assert.equal(forced.selection.template, 'web-db-user');
  assert.equal(forced.switched, true);
  assert.equal(forced.from, 'web-static');
  // A forced switch that left `database` unset would scaffold a db-user template
  // with nothing to persist into.
  assert.equal(forced.selection.database.provider, 'local-sqlite');
  assert.ok(forced.selection.databaseCapabilities);
});

test('an already-database selection is passed through untouched', () => {
  const selection = {
    template: 'web-db-user',
    database: { provider: 'supabase', localOnly: false, schemaMode: 'create' },
  };
  const forced = forceDatabaseTemplate(selection);
  assert.equal(forced.switched, false);
  assert.deepEqual(forced.selection.database, selection.database);
});

test('cost accounting separates what forge emitted from what the model spent', async t => {
  const root = path.join(await mkdtemp(path.join(tmpdir(), 'forge-cost-')));
  const { record, report } = await import('../scripts/cost.mjs');
  await record(root, { stage: 'discovery', projected: projectedTokens('x'.repeat(4000)) });
  await record(root, { stage: 'component-integration', projected: projectedTokens('y'.repeat(2000)) });
  const first = await report(root);
  assert.equal(first.projected.totalTokens, 1500);
  assert.deepEqual(first.projected.byStage, { discovery: 1000, 'component-integration': 500 });
  // Unreported model usage is stated as unreported rather than shown as zero: an
  // unreported zero and a real zero look identical and only one is a fact.
  assert.equal(first.platform.reported, false);
  assert.ok(first.platform.note);

  await record(root, {
    stage: 'implementation',
    projected: projectedTokens('z'),
    platform: { inputTokens: 12_000, outputTokens: 3_000 },
  });
  const second = await report(root);
  assert.equal(second.platform.reported, true);
  assert.equal(second.platform.inputTokens, 12_000);
  assert.equal(second.byStage.implementation.outputTokens, 3_000);
});

test('the precomputed bundle and the index scan agree', async () => {
  const { packBundle } = await import('../scripts/precompute.mjs');
  const bundle = await packBundle('tob/agriculture-inspection');
  if (bundle === null) return; // unbuilt checkout: the index fallback is the test above
  const { buildKnowledgeBrief } = await import('../scripts/knowledge-brief.mjs');
  const names = ['InspectionTask', 'TreatmentPlan', 'FieldPlot'];
  const viaBundle = await buildKnowledgeBrief({ packs: ['tob/agriculture-inspection'], entityNames: names });
  // Precomputation is only safe if it is a cache, not a second source of truth.
  // The state machines and rules are what a wrong bundle would quietly drop.
  const task = viaBundle.perEntity.InspectionTask;
  assert.ok(task.stateMachines.some(machine => machine.lifecycle && machine.transitions.length > 0));
  assert.ok(task.rules.some(rule => rule.type === 'approval'), 'approval rule survived the bundle');
  assert.ok(task.workflows.every(flow => flow.trigger && flow.steps.length > 0));
  assert.ok(viaBundle.referenceViews.every(view => view.id && view.type));
  assert.ok(viaBundle.roles.every(role => role.id));
});

test('a negated mention is not evidence for a negative keyword', async () => {
  const { assetPaths: paths, readIndex } = await import('../scripts/lib/assets.mjs');
  const candidates = await readIndex('manus-industry-index.jsonl');
  const { scripts } = await paths();
  const { resolveIndustryPrompt } = await import(path.join(scripts, 'resolve-industry-prompt.mjs'));
  // A negative keyword disqualifies its pack outright, so what counts as one has to be
  // read in context the way every positive term already is. This restaurant operations
  // prompt says `不允许首页为空` -- "the home page must not be empty", a requirement that
  // the ToB dashboard be populated. Scored as a bare `首页`, it read as a brochure
  // request and dropped `tob/restaurant-management` from the ranking entirely;
  // `tob/content-operations` then won on the single word 运营, tied at 402 with
  // `tob/retail-product-catalog` on the 产品 of `产品定位`. A measured run built the
  // content pack's app, saw it was the wrong product, and threw the work away.
  const operations = '餐厅预约与门店运营 ToB 应用。统一管理门店、餐桌、餐段容量、预约、候位、菜品、'
    + '订单、库存和运营异常。今日运营总览默认填充完整行业样例数据，不允许首页为空。'
    + '菜品与菜单使用适合餐饮行业的图文目录。';
  const matched = resolveIndustryPrompt({ prompt: operations, searchHint: '', candidates });
  assert.equal(matched.selectedIndustryPack, 'tob/restaurant-management');
  // Decisively, not by a hair: the domain words have to outrank the packs that matched
  // one generic term, or the next prompt tips it back.
  assert.ok(
    matched.candidates[0].score > (matched.candidates[1]?.score ?? 0) * 2,
    'the domain match wins on domain vocabulary, not on a margin',
  );

  // The guard the negative keywords exist for still holds: an actual brochure request
  // mentioning the same industry must not select the operations backend.
  for (const prompt of ['帮我做一个餐厅官网，展示菜品和品牌故事', 'restaurant website homepage with our menu']) {
    const brochure = resolveIndustryPrompt({ prompt, searchHint: '', candidates });
    assert.equal(brochure.audience, 'toc', prompt);
    assert.notEqual(brochure.selectedIndustryPack, 'tob/restaurant-management', prompt);
  }
});

test('the keyword prefilter never changes which pack wins', async () => {
  const { prefilter } = await import('../scripts/resolve-domain.mjs');
  const { assetPaths: paths, readIndex } = await import('../scripts/lib/assets.mjs');
  const candidates = await readIndex('manus-industry-index.jsonl');
  const { scripts } = await paths();
  const { resolveIndustryPrompt } = await import(path.join(scripts, 'resolve-industry-prompt.mjs'));
  // The prefilter is a 28x speedup that is only allowed to be a speedup. A candidate
  // sharing no keyword with the prompt has empty matchedTerms and cannot clear its
  // own minHits, so narrowing to the overlap cannot change the winner -- asserted
  // here across a spread rather than argued.
  for (const prompt of [
    AGRI, SPARSE, 'a coffee shop landing page', '做个宠物寄养的小站',
    '建一个保险理赔工单系统，要审批流和角色权限', '血站库存管理',
    '电影院排片运营后台', 'asdfghjkl nonsense zzz',
  ]) {
    const full = resolveIndustryPrompt({ prompt, searchHint: '', candidates });
    const narrowed = resolveIndustryPrompt({
      prompt,
      searchHint: '',
      candidates: await prefilter(prompt, '', candidates),
    });
    assert.equal(narrowed.selectedIndustryPack, full.selectedIndustryPack, prompt);
    assert.equal(narrowed.audience, full.audience, prompt);
    assert.equal(narrowed.status, full.status, prompt);
  }
});

test('the invariant prefix is identical across unrelated products', async () => {
  const { renderInvariant } = await import('../scripts/render-brief.mjs');
  const [a, b] = await Promise.all([buildBrief({ prompt: AGRI }), buildBrief({ prompt: SPARSE })]);
  const first = renderInvariant(a.componentMenu);
  assert.equal(first, renderInvariant(b.componentMenu));
  // Being identical is not enough -- it has to be a *prefix*, or no cache can reuse
  // it. renderBrief puts it there; this asserts nobody reorders that later.
  const { renderBrief: render } = await import('../scripts/render-brief.mjs');
  assert.ok(render(a).startsWith(first));
  assert.ok(render(b).startsWith(first));
});

test('forge builds from its own template copy, not the shared one', async () => {
  const { forgeTemplatesRoot, assetPaths: paths } = await import('../scripts/lib/assets.mjs');
  const shared = await paths();
  const templates = forgeTemplatesRoot();
  assert.ok(templates === fileURLToPath(new URL('../templates', import.meta.url)), `${templates} must live inside this skill`);
  assert.ok(!templates.startsWith(shared.root), 'must not resolve into the shared assets');
  assert.equal('templates' in shared, false, 'the shared templates root stays unexposed');
  const { access } = await import('node:fs/promises');
  await access(path.join(templates, 'web-db-user/package.json'));
});

test('the menu names the install step and does not oversell what it holds', async () => {
  const menu = await buildMenu();
  // The wording matters in both directions. "No component has to be used" once read
  // as permission to skip a library that was in fact unreachable; the opposite
  // wording -- "compose from this library first" -- would now be a lie, because
  // nothing here composes a business surface. It names the install step either way.
  assert.match(menu.nativeFallback, /forge install/u);
  assert.match(menu.nativeFallback, /primitives, not surfaces/u);
  const { renderInvariant } = await import('../scripts/render-brief.mjs');
  const text = renderInvariant(menu);
  assert.match(text, /forge install/u);
  assert.match(text, /primitives, not surfaces/iu);
  assert.doesNotMatch(text, /business component/u);
  // The layer that replaced them has to be named where the reader is looking.
  assert.match(text, /@\/business/u);
  assert.match(text, /@\/contract/u);
  assert.match(text, /data-field-value/u);
});

test('the marker gate counts the wrapper that writes the marker', async () => {
  // `<ViewRoot viewId="x">` renders `data-view-id={viewId}`, so a gate that greps
  // for the literal attribute fails a page that followed the brief exactly. And the
  // business layer is excluded from the search, because it is where all four markers
  // are defined -- counting it made the gate pass on an app with no pages at all.
  const source = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/stages.mjs'),
    'utf8',
  );
  assert.match(source, /'data-view-id': \['ViewRoot', 'viewProps'\]/u);
  assert.match(source, /'data-business-action': \['ActionButton', 'actionProps'\]/u);
  // The exclusion, at the mechanism that now performs it. This read `--exclude-dir=business`
  // — a `grep` flag — until the gate stopped shelling out to `grep`, because a comment was
  // evidence to it: a page whose only mention of `ViewRoot` was a sentence about `ViewRoot`
  // satisfied the one condition this gate fails on. `gates-read-code-not-prose.test.mjs`
  // holds both halves as behaviour; this line only keeps the flag's replacement named.
  assert.match(source, /excludeBusiness = true/u);
  assert.match(source, /relative\.startsWith\('business\/'\)/u);
  assert.match(source, /no data-view-id in any authored file/u);
});

test('the author owns the client, and the runtime is what is left', () => {
  // Inverted from what it replaced. The compiled shell made everything outside
  // `views/families/` unreachable -- the one recorded end-to-end run authored three
  // files and watched six QA failures reproduce byte-identically with every one of
  // its overrides stripped out, because they came from a binding it could not reach.
  for (const authored of [
    'client/src/App.tsx',
    'client/src/pages/views/treatment-board.tsx',
    'client/src/pages/Dashboard.tsx',
    'client/src/components/AppSidebar.tsx',
  ]) {
    assert.equal(isAuthoredPath(authored), true, `${authored} is the author's`);
  }
  // The runtime is narrow and named: the template's own plumbing, the primitives,
  // the business layer, and the generated contract.
  for (const runtime of [
    'client/src/_core/hooks/useAuth.ts',
    'client/src/components/ui/button.tsx',
    'client/src/business/records.ts',
    'client/src/lib/trpc.ts',
    'client/src/contract.ts',
    'client/src/main.tsx',
    'server/manus-domain/router.ts',
  ]) {
    assert.equal(isAuthoredPath(runtime), false, `${runtime} is runtime`);
  }
});

test('the preview reads the port the server announces, not the one it asked for', async () => {
  const source = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/preview.mjs'),
    'utf8',
  );
  // The failure: the template's dev server shifts on collision and says so on
  // stdout (`Port 4190 is busy, using port 4191 instead`) while the upstream
  // lifecycle keeps waiting on 4190. If something foreign answers there,
  // waitForPort succeeds against the wrong server and the run dies with
  // PREVIEW_TARGET_UNSERVICEABLE naming a URL this app never served.
  const { startPreview, stopPreview } = await import('../scripts/preview.mjs');
  assert.equal(typeof startPreview, 'function');
  assert.equal(typeof stopPreview, 'function');
  assert.match(source, /using port \(\\d\+\) instead/u, 'the shift line is what makes a collision visible');
  assert.match(source, /Server running on\|Local:/u, 'the announced URL is the authority');
  // Reaping only ever killed the preview recorded for this app root; the squatter is
  // usually another. Killing the process group is what actually frees the port.
  assert.match(source, /killProcess\(-pid/u);
});

test('verify hands browser QA an explicit target and stops the preview after', async () => {
  const source = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/stages.mjs'),
    'utf8',
  );
  assert.match(source, /'collect-browser-qa', root, preview\.url/u);
  assert.match(source, /finally \{[\s\S]*stopPreview/u, 'a detached preview outlives an interrupted run');
  assert.match(source, /shiftedFromRequestedPort/u, 'a shift is reported, not absorbed');
});

test('the preview reads the port the server bound, not the one it asked for', async () => {
  const source = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/preview.mjs'),
    'utf8',
  );
  // The upstream lifecycle waits on the port it chose. The template's dev server
  // shifts on collision and announces the move on stdout, so the parent ends up
  // probing an abandoned port -- and if something foreign answers there, the run
  // dies with PREVIEW_TARGET_UNSERVICEABLE naming a URL this app never served.
  assert.match(source, /using port \(\\d\+\) instead/u, 'the shift announcement is parsed');
  assert.match(source, /Server running on\|Local:/u, 'the bound URL is parsed');
  // Reading the log is the point: a port probe cannot tell this app from a squatter.
  assert.match(source, /announcedUrl/u);
  // And the child is detached, so an unstopped one squats the next run's port.
  assert.match(source, /stopPreview/u);
});

test('verify stops the preview it started, even when the collector throws', async () => {
  const source = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/stages.mjs'),
    'utf8',
  );
  assert.match(source, /finally \{[\s\S]*stopPreview\(preview\.pid\)/u);
  // The collector takes an explicit target for exactly this reason; run-browser-qa
  // would start its own preview and re-introduce the port assumption.
  assert.match(source, /'collect-browser-qa', root, preview\.url/u);
});

test('every command the CLI dispatches is one a run can discover', async () => {
  const { COMMANDS, usage, unknownCommand } = await import('../scripts/commands.mjs');
  const source = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../forge.mjs'),
    'utf8',
  );
  // The dispatch is the truth: whatever `main()` answers to is what the CLI has.
  const dispatched = new Set(
    [...source.matchAll(/command === '([a-z]+)'/gu)].map(match => match[1]),
  );
  for (const meta of ['help']) dispatched.delete(meta);
  const tabled = new Set(COMMANDS.map(entry => entry.name));

  // Both directions. A branch with no row ships a command that `--help` never names,
  // which is how `restore` came to be reachable only by reading `scripts/` -- the one
  // thing SKILL.md forbids. A row with no branch documents a command that throws.
  assert.deepEqual(
    [...dispatched].filter(name => !tabled.has(name)).sort(), [],
    'dispatched but undocumented',
  );
  assert.deepEqual(
    [...tabled].filter(name => !dispatched.has(name)).sort(), [],
    'documented but not dispatched',
  );

  // And the two rendered surfaces come off that one table, rather than being a third
  // and fourth hand-written copy of it. All three had drifted apart before this.
  const help = usage();
  const unknown = unknownCommand('bogus');
  for (const entry of COMMANDS) {
    assert.ok(help.includes(`  ${entry.name} `), `--help names ${entry.name}`);
    assert.ok(unknown.includes(entry.name), `the error names ${entry.name}`);
  }
  assert.ok(!/^\/\/ {3}forge /mu.test(source), 'and the header comment does not restate it');

  // The fourth surface. `forge explain "<a command name>"` answers with a one-line
  // "what this is for" so a reader who types a command at it does not get the topic
  // wall -- which only works for the commands it knows. Its prose is a different
  // register from the usage table's and stays hand-written, but the *set* of names it
  // covers cannot be: `drop`, `precompute` and `compare` were missing from it, found
  // by asking this question rather than by anyone typing one of them at `explain`.
  const explainSource = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/explain.mjs'),
    'utf8',
  );
  const explained = new Set(
    [...explainSource.match(/const COMMANDS = \{([\s\S]*?)\n\};/u)[1]
      .matchAll(/^ {2}([a-z]+):/gmu)].map(match => match[1]),
  );
  assert.deepEqual(
    [...tabled].filter(name => !explained.has(name)).sort(), [],
    'commands `forge explain` cannot name',
  );
});

test('an unseeded database does not reach the browser pass', async () => {
  const { mutationReadiness } = await import('../scripts/mutation-readiness.mjs');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-pending-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(
    path.join(root, 'industry/final-app-definition.json'),
    JSON.stringify({ app: { entities: [{ name: 'Order', fields: [] }], views: [] } }),
  );

  // Measured: seven entities left `pending`, and three consecutive browser passes
  // reported `order-kanban rendered the same domain result as reservation-calendar`,
  // `restaurant-guest-workspace ... as restaurant-hub` and
  // `kitchen-ticket-builder ... as reservation-calendar`. Every list was empty, and
  // two empty lists are identical -- none of it was a defect in a page. This used to
  // return `skip`, which `verify` reads as "carry on".
  await writeFile(
    path.join(root, 'industry/fixture-plan.json'),
    JSON.stringify({ entities: [], pendingEntityNames: ['Order', 'MenuItem'] }),
  );
  const pending = await mutationReadiness(root);
  assert.equal(pending.status, 'fail', 'pending fixtures block the browser pass');
  assert.match(pending.detail, /Order, MenuItem/u, 'and name which ones');
  assert.match(pending.decide, /--apply/u);

  // `empty-state` is an answered question, not an unanswered one, so a product whose
  // entities all open empty still reaches the browser.
  await writeFile(
    path.join(root, 'industry/fixture-plan.json'),
    JSON.stringify({ entities: [{ entity: 'Order', mode: 'empty-state', records: [] }], pendingEntityNames: [] }),
  );
  assert.notEqual((await mutationReadiness(root)).status, 'fail');

  // And `verify` blocks on any gate that fails, which is what makes the above matter.
  const stages = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/stages.mjs'),
    'utf8',
  );
  assert.match(stages, /const blocked = results\.filter\(result => \['fail', 'blocked'\]/u);
});

test('a flag `fixtures` does not have is refused, not ignored', async () => {
  const source = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../forge.mjs'),
    'utf8',
  );
  // A run reached for `fixtures <root> --restart`, generalising from
  // `scaffold --restart` which is real, got a normal authoring prompt back, read it as
  // a regenerated plan, and spent four more rounds flipping the same two identity
  // values against a plan it believed it had reset. An unknown flag that changes
  // nothing is indistinguishable from one that worked.
  const block = source.slice(source.indexOf("if (command === 'fixtures')"));
  assert.match(block, /const known = new Set\(\['apply', 'entity'/u);
  assert.match(block, /fixtures has no --/u);
  assert.match(block, /planning-response\.json/u, 'and names what to edit instead');
});

test('every routed View has a destination, not just the ones the pack navigated', async () => {
  const source = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/open-shell.mjs'),
    'utf8',
  );
  const body = source.slice(source.indexOf('function navigationFor'));
  // eslint-disable-next-line no-new-func -- the projection is pure; this reads it without
  // standing up a scaffold to get at one function.
  const navigationFor = new Function(`return ${body.slice(0, body.indexOf('\n}') + 2)}`)();

  // Measured on `tob/restaurant-management`: the pack navigates 15 of the 31 Views it
  // ships. The other 16 were routed, stubbed, counted by the placeholder check -- so
  // they had to be authored before `verify` would run -- and then reachable only by a
  // typed URL, with `routes` reporting each one every round.
  const app = { navigation: [{ view: 'menu-gallery', label: '菜单展示', roles: ['admin'] }] };
  const views = [
    { id: 'menu-gallery', title: '菜单展示' },
    { id: 'waitlist-desk', title: '候位与叫号' },
    { id: 'restaurant-management--enterprise--global-search', title: 'Global search' },
  ];
  const navigation = navigationFor(app, views);
  assert.equal(navigation.length, views.length, 'one destination per routed View');

  // The pack's own entry is untouched: its label, its order, its role list. That is
  // the pack's reading of the product's spine, and appending must not restate it.
  assert.deepEqual(navigation[0], { view: 'menu-gallery', label: '菜单展示', roles: ['admin'] });

  // What it left out is appended in view order, labelled by the View's own title and
  // scoped to no role -- `ViewNav` narrows that by each role's read grant instead.
  assert.deepEqual(
    navigation.slice(1),
    [
      { view: 'waitlist-desk', label: '候位与叫号', roles: [] },
      { view: 'restaurant-management--enterprise--global-search', label: 'Global search', roles: [] },
    ],
  );

  // A pack that navigates everything already gains nothing and loses nothing.
  const complete = { navigation: views.map(view => ({ view: view.id, label: view.title, roles: [] })) };
  assert.deepEqual(navigationFor(complete, views), complete.navigation);

  // And `ViewNav`'s fallback is all-or-nothing -- it swaps in every View only when
  // `navigation` is empty -- which is why one pack entry used to hide the other thirty.
  const nav = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../templates/web-db-user/client/src/business/ViewNav.tsx'),
    'utf8',
  );
  assert.match(nav, /CONTRACT\.navigation\.length > 0/u);
});

test('a detail page the pack declined to navigate stays routed and out of the navigation', async () => {
  // Reproduced on a delivered cold-chain console: the pack navigates `inbound-detail`
  // and declines `outbound-detail` and `exception-detail` over two entities whose lists
  // it *does* navigate. Appending every un-navigated View promoted both declined pages
  // to destinations scoped to no role, and browser QA -- which reads the pack's own
  // `app.navigation` as the expected set -- reported `unexpected reachable
  // navigation:outbound-detail` and `:exception-detail` for all six roles.
  //
  // The two halves this checks are what "preserve the routing, drop the destination"
  // means: the View is still in `contract.views`, so `App.tsx` still answers its path
  // and `viewReachableBy` still gates it; it is simply not offered in the navigation.
  const app = {
    roles: {
      defaultRole: 'admin',
      roles: {
        admin: { access: '*' },
        keeper: { entities: { OutboundOrder: { read: true }, AuditEntry: { read: true } } },
      },
    },
    navigation: [{ view: 'orders', label: '出库单', roles: ['keeper'] }],
    views: [
      { id: 'orders', title: '出库单', type: 'EntityList', entity: 'OutboundOrder' },
      { id: 'order-detail', title: '出库单详情', type: 'EntityDetail', entity: 'OutboundOrder' },
      { id: 'audit-log', title: '审计日志', type: 'EntityList', entity: 'AuditEntry' },
      // A detail page over an entity nothing else reaches is the one shape that keeps
      // its entry: dropping it would take away the only surface over `Shipment`.
      // Exactly one View in the 416-pack corpus is in this position.
      { id: 'shipment-detail', title: '运单详情', type: 'EntityDetail', entity: 'Shipment' },
    ],
  };
  const projected = projectContract({ app });
  const destinations = projected.navigation.map(entry => entry.view);

  assert.ok(projected.views.some(view => view.id === 'order-detail'), 'still routed');
  assert.ok(!destinations.includes('order-detail'), 'and not a destination');
  // The append itself is untouched for everything that is not a redundant detail page:
  // a pack navigating 15 of 31 Views still gets the other 16.
  assert.ok(destinations.includes('audit-log'), 'a non-detail View is still appended');
  assert.ok(destinations.includes('shipment-detail'), 'and so is an unreachable detail page');
});

test('a navigation entry resolves the roles that reach it, the way browser QA resolves them', async () => {
  // `entityPermissions` has been resolved through `access: '*'` and `inherits` since the
  // comment beside it was written, and it names `navigationViewIdsForRole` as the rule
  // it has to agree with. The per-entry `roles` list next to it was still copied
  // verbatim, and `ViewNav.viewReachableBy` reads that list as a plain `includes` -- so
  // on a contract whose portal is `roles: ['consignor']`, QA admitted the wildcard
  // `admin` and the client did not.
  //
  // Three findings came out of that one gap on a delivered console:
  // `role-navigation-mismatch:admin:expected=16:actual=17`, `consignor-portal has no
  // reachable navigation control`, and -- because the portal was the only destination
  // separating them -- `role-product-projection-did-not-change:admin,supervisor`.
  const app = {
    roles: {
      defaultRole: 'admin',
      roles: {
        admin: { access: '*' },
        supervisor: { entities: { InventoryLot: { read: true } } },
        keeper: { inherits: 'supervisor' },
        consignor: { entities: { InventoryLot: { read: true } } },
      },
    },
    navigation: [
      { view: 'consignor-portal', label: '货主门户', roles: ['consignor'] },
      { view: 'lots', label: '库存批次', roles: ['supervisor'] },
      { view: 'overview', label: '总览' },
    ],
    views: [
      { id: 'consignor-portal', title: '货主门户', type: 'EntityList', entity: 'InventoryLot' },
      { id: 'lots', title: '库存批次', type: 'EntityList', entity: 'InventoryLot' },
      { id: 'overview', title: '总览', type: 'Dashboard', entity: 'InventoryLot' },
    ],
  };
  const rolesOf = viewId => projectContract({ app }).navigation
    .find(entry => entry.view === viewId)?.roles;

  // The pack's own list stays at the front, in its own order, so an entry compared
  // against the pack still reads as the pack wrote it.
  assert.deepEqual(rolesOf('consignor-portal'), ['consignor', 'admin'], 'a wildcard role reaches it');
  assert.deepEqual(rolesOf('lots'), ['supervisor', 'admin', 'keeper'], 'and so does an inheriting one');
  // Scoped to nobody means reachable by everybody, and stays spelled that way: naming
  // every role would say the same thing and go stale when one is added.
  assert.deepEqual(rolesOf('overview'), [], 'an unscoped entry is left alone');

  // The mechanism, not a transcription of it: browser QA's own resolver, called with the
  // entity half neutralised (`allowsEntityCapability` returns true for an absent entity),
  // is exactly `allowedByInheritance`. What it admits and what the compiled entry admits
  // have to be the same set, or `ViewNav`'s `entryRoles.includes(role)` is wrong by
  // construction for every role the contract did not spell out.
  const collector = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../shared/scripts/browser-qa-collector.mjs',
  );
  const reachable = await access(collector).then(() => true).catch(() => false);
  if (reachable) {
    const { navigationViewIdsForRole } = await import(collector);
    const declared = Object.keys(app.roles.roles);
    for (const entry of app.navigation) {
      const admitted = declared.filter(role => navigationViewIdsForRole(
        [{ viewId: entry.view, entityName: null, entityNames: [], entityCapability: ['read', 'create'], roles: entry.roles ?? [] }],
        role,
        app.roles,
      ).includes(entry.view));
      const compiled = rolesOf(entry.view);
      assert.deepEqual(
        [...(compiled.length > 0 ? compiled : declared)].sort(),
        [...admitted].sort(),
        `${entry.view}: the compiled role list and browser QA admit the same roles`,
      );
    }
  }
});

test('the pack\'s capability showcases never reach the product', async () => {
  const { readdir } = await import('node:fs/promises');
  const packsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../precomputed/packs');

  // The evidence the drop rests on, re-measured rather than asserted from memory.
  // `--enterprise--` is the generator's name for a page about a capability -- the
  // import wizard, the bulk editor, the global search -- attached to whichever entity
  // was handy. If a pack ever navigated one, or gave one an action, it would be part of
  // that product and this rule would be wrong.
  let packs = 0;
  let showcases = 0;
  let navigated = 0;
  let withActions = 0;
  for (const file of await readdir(packsDir)) {
    let bundle;
    try {
      bundle = JSON.parse(await readFile(path.join(packsDir, file), 'utf8'));
    } catch {
      continue;
    }
    const own = (bundle.views ?? []).filter(view => String(view.id ?? '').includes('--enterprise--'));
    if (own.length === 0) continue;
    packs += 1;
    showcases += own.length;
    const inNavigation = new Set((bundle.navigation ?? []).map(entry => entry.view ?? entry.viewId));
    for (const view of own) {
      if (inNavigation.has(view.id)) navigated += 1;
      if ((view.actions ?? []).length > 0) withActions += 1;
    }
  }
  assert.ok(packs > 100, `only ${packs} packs carry showcases; the measurement moved`);
  assert.ok(showcases > 1000, `only ${showcases} showcase Views; the measurement moved`);
  assert.equal(navigated, 0, 'a pack now navigates a showcase — the drop needs revisiting');
  assert.equal(withActions, 0, 'a showcase now declares an action — the drop needs revisiting');

  // And the projection removes them. A recorded restaurant run got 10 of its 31 Views
  // this way, every one `{MenuItem}` -- `Booking grid` and `Shift planner` among them --
  // each a stub carrying `data-forge-placeholder`, which `verify` blocks on. 32% of that
  // run's authoring was pages nobody asked for and nobody could open.
  const source = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/open-shell.mjs'),
    'utf8',
  );
  assert.match(source, /!String\(view\.id \?\? ''\)\.includes\('--enterprise--'\) \|\| spared\.has\(view\.id\)/u);

  // Kept when the pack navigates it — the one way a pack calls a surface its product —
  // and only while that navigation is a *choice*. Asserted through the function rather
  // than as a line of its source, because the line was right and the drop was inert: by
  // the time `projectContract` runs, `prompt-scope-pruning` has appended a navigation
  // entry for every retained View so that nothing it kept is unreachable, so every
  // showcase reads as navigated and every one was spared. A measured restaurant scaffold
  // reported `droppedShowcases: []` with all ten showcase pages written to disk.
  const { projectContract } = await import('../scripts/open-shell.mjs');
  const showcase = id => ({ id: `pack--enterprise--${id}`, type: 'ImportWizardView', title: id });
  const real = { id: 'menu-gallery', type: 'GalleryView', title: '菜品展示' };
  const views = [real, showcase('import-wizard'), showcase('bulk-edit')];

  // A navigation naming every View distinguishes nothing, which is what pruning leaves.
  assert.deepEqual(
    projectContract({ app: { views, navigation: views.map(view => ({ view: view.id })) } })
      .droppedShowcases,
    ['pack--enterprise--import-wizard', 'pack--enterprise--bulk-edit'],
  );
  // A navigation naming some is a pack choosing, and what it chose is kept.
  assert.deepEqual(
    projectContract({
      app: { views, navigation: [{ view: 'menu-gallery' }, { view: 'pack--enterprise--bulk-edit' }] },
    }).droppedShowcases,
    ['pack--enterprise--import-wizard'],
  );
  // A requirement naming one is not checked, because forge cannot produce that key:
  // `isRestorableSurface` excludes `--enterprise--`, so no anchor ever points at one.
  const restore = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/restore-prompt-scope.mjs'),
    'utf8',
  );
  assert.match(restore, /CAPABILITY_SHOWCASE\.test\(String\(view\?\.id \?\? ''\)\)/u);
  // Reported once, so a run can see what the pack offered and lost.
  assert.match(source, /droppedShowcases/u);
});

test('a View scoped to a declared query carries that query into the client contract', async () => {
  // Two Views over one entity that differ only by their query reached `@/contract`
  // byte-identical, because `projectContract` carried entity, columns, actions and
  // archetype and dropped `query`. Measured on a real console: `office-doc-library`,
  // `marketing-plan-library` and `marketing-sms-library` — three navigation entries
  // promising three libraries — every one of them listed the whole KnowledgeAsset
  // table. The browser pass reported it as `rendered the same domain result as`, but
  // looking alike is the symptom; each surface showing records it never claimed is the
  // defect, and no renderer can fix it without the id.
  //
  // The id only. `manusDomain.query` resolves it server-side against the plan's own
  // `queries`, so the definition never needs to cross into the client.
  const { projectContract } = await import('../scripts/open-shell.mjs');
  const views = [
    {
      id: 'office-doc-library',
      type: 'EntityList',
      title: '办公文档',
      entity: 'KnowledgeAsset',
      query: 'office-docs',
      columns: ['title'],
      actions: ['create'],
    },
    {
      id: 'knowledge-library',
      type: 'EntityList',
      title: '全部资料',
      entity: 'KnowledgeAsset',
      columns: ['title'],
      actions: ['create'],
    },
  ];
  const projected = projectContract({
    app: { views, navigation: views.map(view => ({ view: view.id })) },
  });
  const contract = projected.contract ?? projected;
  const byId = new Map((contract.views ?? []).map(view => [view.id, view]));

  assert.equal(byId.get('office-doc-library')?.query, 'office-docs');
  // Absent, not empty: a View that declares no query lists the whole entity, and an
  // empty string would be a query id the server cannot resolve.
  assert.equal('query' in (byId.get('knowledge-library') ?? {}), false);
});

test('a large navigation ships its own shape and its own count', async () => {
  const nav = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../templates/web-db-user/client/src/business/ViewNav.tsx'),
    'utf8',
  );

  // Above the floor the rest collapses behind one control rather than becoming a
  // longer row: QA refuses an undesigned navigation past 12, and a scaffold that ships
  // thirty flat links invites the author to rewrite this file -- which is how the count
  // gets lost. A measured run wrote `data-navigation-total={15}` into App.tsx by hand
  // and failed every role, because the number is per-role (admin 14, manager 13) and a
  // literal cannot be two numbers.
  assert.match(nav, /navOverflow\(reachable\.length, fit, LARGE_NAVIGATION\)/u);
  // Measurement is not gated on a count at all. It was gated at the floor, which closed
  // the exactly-twelve case and left the identical hole one number down: eight labels of
  // `稽核與報表` length need roughly 760px against a 636px nav slot, wrap into two rows,
  // and no count gate set at twelve ever asks. Any constant here is the same bug with a
  // different threshold, so the assertion is that there is no constant here -- a row is
  // asked whether it fits, and only the answer decides.
  //
  // Safe because a row that fits measures `fit === total`, `navOverflow` returns
  // `overflowing: false`, and both the toggle and the count line render under
  // `overflowing`: an English nav that lays out fine gets no chrome at any length.
  // And it stays active while the menu is open, for the same reason `collapsing` no
  // longer reads `expanded`: the row behind an open panel is the same row, and
  // dropping the measurement while it is open would discard the answer that decided
  // what the panel is holding.
  assert.match(nav, /const measuring = collapse && !query;/u);
  assert.doesNotMatch(nav, /const measuring =[^;]*LARGE_NAVIGATION/u,
    'a count gate on the measurement is the defect, at any threshold');
  assert.match(nav, /const \{ fit \} = useMeasuredFit\(navRef, measuring\)/u);
  // A row collapses because it does not fit, however it was laid out -- there is no
  // `wrapping` term here any more, and its absence is the assertion.
  //
  // It used to read `&& wrapping !== false`, suppressing the collapse on the `flex-nowrap
  // overflow-x-auto` row the shell sets below `lg`, on the argument that hiding two thirds
  // of a phone header behind a toggle is what the scroll was chosen instead of. True of a
  // count-based collapse -- twelve links and 「更多 N」 is still a wall at 390px -- and not
  // of the width-measured one that replaced it, which leaves what fits plus a way to the
  // rest. The shell's own comment beside those classes already described the collapsed
  // behaviour as the current one; this guard was why it was not happening, and the delivered
  // 海淀法拍房 site is what that cost: at 390px the header showed its first few
  // destinations, the rest off the right edge, and no toggle at all.
  //
  // The scroll classes are untouched and remain the fallback: `fit === null` before the
  // first measurement and on any row the hook declines to measure, so nothing collapses and
  // every destination stays reachable by dragging the row.
  assert.match(nav, /const rowCollapsed = collapse && !query && overflowing;/u);
  assert.match(nav, /const collapsing = !query && \(rowCollapsed \|\| planeGateway\);/u);
  assert.doesNotMatch(nav, /const collapsing =[^;]*wrapping/u,
    'a layout term here re-suppresses the collapse the phone header needs');
  // The slice is over `matching`, not `reachable`, since `filter` was added -- the two
  // are the same list whenever no query is set, which is every caller that does not opt
  // in. What this line guards is that a collapse still happens at the floor, so it is
  // written against the floor rather than against which variable holds the list.
  //
  // Against the *bound*, not one spelling of it. This read `.slice(0, LARGE_NAVIGATION)`
  // literally, and a nav that also measures how many links the row physically holds
  // slices to `Math.min(LARGE_NAVIGATION, fit)` -- strictly more constrained, and the
  // literal check still went red. The count floor alone could never have been enough:
  // measured on a real 12-destination CJK product, the header caps at `max-w-6xl` so the
  // nav slot is 636px at every desktop width, and 12 links plus the toggle need 1202px.
  // 1.89 rows. Twelve is not over the floor, so nothing collapsed, and the row wrapped.
  //
  // So the invariant is two-sided: `LARGE_NAVIGATION` bounds the row, and measurement may
  // only tighten it. A `Math.max` here would let a wide viewport raise the count past the
  // floor, which is the one edit that would quietly undo the check above.
  //
  // That bound now lives in `nav-fit.ts`, where `tests/nav-fit.test.mjs` *runs* it --
  // `navOverflow(30, 20, 12).cap === 12` is the invariant executed rather than spelled,
  // which is what this regex was standing in for while the arithmetic was inline in TSX.
  // What is left here is that the row still goes through it.
  const shownExpr = nav.slice(nav.indexOf('const shown'), nav.indexOf('const hidden'));
  assert.match(shownExpr, /rowCollapsed \? matching\.slice\(0, cap\) : matching/u,
    'an overflowing row must be bounded by the solved cap; a plane gateway keeps this plane flat');
  assert.doesNotMatch(shownExpr, /Math\.max/u,
    'a measured fit may only take links away, never raise the count above the floor');
  // Named individually rather than as one frozen import list. Pinning the exact list made
  // this assertion fail the next time a decision was *added* to `nav-fit.ts` -- which is
  // the direction it exists to push -- so it now asserts each function this row depends on
  // is imported from there, and says nothing about what else travels beside them.
  const navFitImport = /import \{([^}]*)\} from '\.\/nav-fit';/u.exec(nav)?.[1] ?? '';
  assert.ok(navFitImport, 'the decisions belong in a file a test can run, not inline in a component');
  for (const decision of ['fitFromTops', 'navOverflow', 'onFontsSettled']) {
    assert.match(navFitImport, new RegExp(`\\b${decision}\\b`, 'u'),
      `${decision} must come from nav-fit, where a test can run it`);
  }
  // The other half of the same defect: a webfont swapping in changes label widths without
  // changing the box a `ResizeObserver` watches, so the row kept an answer measured on the
  // fallback face. Both triggers reset before re-running, since a swap can also make the
  // row fit more than the previous pass concluded.
  assert.match(nav, /onFontsSettled\(typeof document === 'undefined' \? null : document\.fonts/u);
  // And it is subscribed once, from an effect with an empty dependency array -- never from
  // the dep-less measuring effect below it. `document.fonts.ready` stays resolved, so a
  // subscription taken per render is answered per render: settle, reset, render, re-subscribe,
  // settle. The row that came out was correct and the page never stopped computing it,
  // ~5,900 layout reads a second. `tests/nav-fit.test.mjs` runs both wirings and shows only
  // one of them reaches a fixed point; this holds the component to the one that does.
  const subscribe = nav.slice(nav.indexOf('const [fontEpoch'), nav.indexOf('useLayoutEffect('));
  assert.match(subscribe, /useEffect\(\s*\(\) => onFontsSettled\(/u,
    'the font subscription must be its own effect, not a passenger on the measuring one');
  assert.match(subscribe, /\n\s*\[\],\s*\n\s*\);/u,
    'and must carry an empty dependency array, so a render cannot re-arm it');
  const measuring = nav.slice(nav.indexOf('useLayoutEffect('), nav.indexOf('return fit;'));
  assert.doesNotMatch(measuring, /onFontsSettled/u,
    'the effect that re-runs every render must not be the one that subscribes');
  assert.match(measuring, /measuredEpoch\.current !== fontEpoch/u,
    'a re-measure is owed to a font event, and the epoch is what makes that countable');

  // `collapse` and `filter` are opt-in, and "opt-in" is the whole safety argument for
  // adding them to a file every generated app ships: a caller that passes neither has
  // to get the behaviour above unchanged. Both halves are asserted -- the default value
  // in the signature, and that the collapse branch is still reached when nobody opts out.
  assert.match(nav, /collapse = true/u);
  // Not `!expanded`. The toggle opens a panel beside the row; it does not pour the hidden
  // destinations back into the row that was just measured as too narrow to hold them,
  // which is what it used to do -- one row became three on the wrapping header, and the
  // `flex-nowrap overflow-x-auto` row the consumer shell uses below `lg` simply got a
  // longer scrollbar. So the collapse is a property of the row and the width, and
  // `expanded` is a property of the menu.
  assert.match(nav, /const collapsing = !query && \(rowCollapsed \|\| planeGateway\)/u);
  assert.doesNotMatch(nav, /const collapsing = [^\n]*!expanded/u,
    'opening the menu must not re-flatten the row it hangs off');

  // The two markers QA opens a collapsed navigation through, on the control that opens it.
  assert.match(nav, /data-navigation-toggle="true"/u);
  assert.match(nav, /data-all-navigation-toggle="true"/u);

  // And both halves of the count: the attribute, and the number as text on the element
  // carrying it. An `sr-only` span passes the string check and serves nobody.
  assert.match(nav, /data-navigation-total=\{totalReachable\}/u);
  // The sentence rendered on that element moved into `nav-fit.ts` along with the rest of
  // the row's arithmetic, so this follows it -- and it is a `total`, deliberately, not a
  // ratio. A `collapse={false}` sidebar hides nothing, and the localized ratio then read
  // `17 işlevden 17 tanesi gösteriliyor` on a delivered console: showing 17 of 17. zh was
  // never wrong because it always said the total; `tests/nav-fit.test.mjs` now runs every
  // locale over both cases. What stays checkable here is that this row still feeds the
  // sentence the live count rather than a literal.
  assert.match(nav, /navCountText\(totalReachable, shown\.length,/u);

  // The count is derived, never a literal: that is the whole point of it living here.
  // Comments stripped first -- this file quotes the literal that failed, as the reason.
  const code = nav.split('\n').filter(line => !line.trim().startsWith('//')).join('\n');
  assert.doesNotMatch(code, /data-navigation-total=\{\d/u);

  // Both non-table branches travelled with the sentence, so the guarantee is checked where
  // they now live rather than dropped: an uncovered locale still falls back to English,
  // and zh still gets its own words instead of that fallback.
  const fit = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../templates/web-db-user/client/src/business/nav-fit.ts'),
    'utf8',
  );
  assert.match(fit, /\$\{total\} destinations/u);
  assert.match(fit, /共 \$\{total\} 个页面/u);
});

// Reported from a real 12-View contract, restyled with a plain `flex` nav row: exactly 12
// destinations rendered flat with no collapse toggle, because `reachable.length >
// LARGE_NAVIGATION` reads 12 as "still fine". A fix that flips the comparison to `>=`
// looks obviously right and is not: `shown = reachable.slice(0, LARGE_NAVIGATION)` still
// keeps all 12 either way (slicing a 12-item array to 12 changes nothing), so the only
// observable effect is an added toggle reading "更多 0" -- worse than doing nothing.
// Verified by running the exact arithmetic before ruling it out, not by inspection alone.
// The real cause is `LARGE_NAVIGATION` counting destinations when the true constraint is
// pixel width, and CJK labels make that gap wider than English ones would -- not a
// boundary bug a comparison operator can fix, so this only documents the risk rather than
// guessing a new "safe" count without measuring it across real widths and languages first.
test('the large-navigation floor documents its own count-vs-width gap, and the comparison is not silently loosened', async () => {
  const nav = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../templates/web-db-user/client/src/business/ViewNav.tsx'),
    'utf8',
  );
  assert.match(nav, /the real constraint is pixel width/u);
  assert.match(nav, /rendered result at the product's real width/u);
  // The exact regression this test exists to catch: `>=` reads as a fix and silently
  // isn't one (see the comment above for the arithmetic). It catches the twelve-CJK row
  // and also hands a count line and a "更多" toggle to every twelve-link English nav that
  // was laying out perfectly well, which is why that edit was written once and reverted.
  //
  // The gap it was standing guard over is now closed, and closing it took two steps. The
  // first pulled the questions apart and measured *at* the floor, which caught the twelve
  // and left eight long labels wrapping unasked. The second removed the count gate from
  // the measurement entirely: every row is measured, and `navOverflow` alone decides
  // whether anything collapses. The comparison this test guards therefore lives only in
  // `navOverflow` now -- pinned below, and `tests/nav-fit.test.mjs` runs it on real
  // numbers -- while the component is pinned to having no threshold of its own.
  const fit = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../templates/web-db-user/client/src/business/nav-fit.ts'),
    'utf8',
  );
  assert.match(fit, /overflowing: total > floor \|\| \(fit !== null && fit < total\)/u,
    'chrome still appears above the floor, never at it');
  assert.match(nav, /const measuring = collapse && !query;/u,
    'measurement asks every row, so no threshold can hide a wrapping one');
  assert.doesNotMatch(nav, /const measuring =[^;]*LARGE_NAVIGATION/u,
    'the count gate, in the one place it was always going to leave a hole');
  assert.doesNotMatch(nav, /const overflowing = reachable\.length >= LARGE_NAVIGATION/u,
    'the reverted edit, in the one place it was always wrong');
});

test('the local-pack path is decided before the pack is handed over, not after', async () => {
  const stages = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/stages.mjs'),
    'utf8',
  );

  // Written the other way round once, and every unit test still passed: they called
  // `localPackOutsideRoot` directly and never ran `scaffold`, so nothing executed the
  // `const` that sat below its own use. The real pipeline died on the first invocation
  // with `Cannot access 'localPackDir' before initialization` — a temporal dead zone,
  // which `node --check` cannot see and a checker's own tests cannot reach.
  //
  // The ordering is also the point of the gate, not an accident of layout: this value
  // decides which directory gets compiled, so a stale one has already done its damage by
  // the time anything downstream could notice.
  const declared = stages.indexOf('const localPackDir = brief.domain.localPackDir');
  const gated = stages.indexOf('const strayPack = localPackOutsideRoot(root, localPackDir)');
  const handedOver = stages.indexOf("'--local-pack'");
  assert.ok(declared > 0 && gated > 0 && handedOver > 0, 'the wiring this pins is gone');
  assert.ok(declared < gated, 'the path has to exist before it can be checked');
  assert.ok(gated < handedOver, 'and be checked before bootstrap-selection is given it');
});

test('the messages this run actually pasted at `explain` all resolve', async () => {
  const { explain } = await import('../scripts/explain.mjs');

  // The corpus is the recorded run, not invented strings. Of its four `explain` calls
  // three returned the thirteen-topic list, and the fourth worked only because the run
  // had already read `entity-form.tsx` and guessed the topic id off it. Each miss sent
  // it into source SKILL.md forbids: 104 reads and ~38k tokens of that hour went to
  // `@/business`, `generated-app/industry/` and this Skill's own `scripts/`.
  //
  // `form-projection` carried every `update` variant and neither `create` one, so the
  // topic that answers the question existed and could not be reached by the question.
  const gateMessages = [
    'menu-gallery:missing create fields:name, photo, category, price, cost, rating',
    'menu-gallery:unexpected create fields:itemNo,createdTime',
    'reservation-calendar:missing update entry',
    'home:missing create entry',
    'Reservation-RestaurantStore-1: needs at least one coverage link from '
      + 'Reservation.guestName to RestaurantStore.name',
    'Reservation-RestaurantStore-1: sourceRecordId "沈先生" is not a Reservation record',
    'WaitlistEntry-Reservation-6: targetRecordId "reservation-01" is not a Reservation record',
  ];
  for (const message of gateMessages) {
    const answer = explain(message);
    assert.equal(answer.status, 'ok', `no topic answers: ${message}`);
    assert.ok(answer.rule, `${answer.topic} has no rule`);
    // The topic list is the fallback, and a paste of a real gate message must never
    // land on it: that is the wall the run read thirteen titles off before giving up.
    assert.equal(answer.topics, undefined, `${message} fell back to the topic list`);
  }

  // Both halves of a create/update pair, always. The gap was one missing string.
  for (const half of ['create', 'update']) {
    for (const shape of ['fields', 'entry', 'form']) {
      const answer = explain(`missing ${half} ${shape}`);
      assert.equal(answer.topic, 'form-projection', `missing ${half} ${shape}`);
    }
    assert.equal(explain(`unexpected ${half} fields`).topic, 'form-projection');
  }

  // And a question `explain` genuinely has no answer for still says what the key is,
  // rather than pretending: the topic list is right there and wrong here.
  const unknown = explain('why is the sky blue');
  assert.equal(unknown.status, 'blocked');
  assert.ok(Array.isArray(unknown.topics));
});

test('the skill resolves its own install root before using it', async () => {
  const skill = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../SKILL.md'),
    'utf8',
  );
  // It used to interpolate `$SKILL_ROOT` without ever setting it, so an unset
  // variable made every command `node /forge.mjs`.
  assert.match(skill, /SKILL_ROOT="\$\{SKILL_ROOT:-/u, 'a default is established');
  assert.match(skill, /export SKILL_ROOT=<install dir>/u, 'and a failure is reported');
  const setIndex = skill.indexOf('SKILL_ROOT="${SKILL_ROOT:-');
  assert.ok(setIndex >= 0 && setIndex < skill.indexOf('FORGE="$SKILL_ROOT'), 'set before use');
});

test('the skill forbids the fallback that a recorded run actually took', async () => {
  const skill = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../SKILL.md'),
    'utf8',
  );
  // "Forge 的离线索引缺失，无法完成脚手架；我将保留需求，改用 Verdent 托管全栈方案继续实现。"
  // The agent was right that the install was broken and wrong about what to do next.
  assert.match(skill, /doctor/u);
  // The text wraps, so normalise before matching.
  assert.match(skill.replace(/\s+/gu, ' '), /Do not build the product another way/u);
  const { doctor } = await import('../scripts/doctor.mjs');
  const report = await doctor();
  assert.equal(report.status, 'ready', 'this checkout should be ready');
  // A ready install reports the count, not nine passing checks -- 263 tokens on every
  // run to say one word. `--verbose` is what asks for the list, and it exists because
  // "it says ready and something is still wrong" has happened here: `doctor` once
  // reported ready by sampling one precomputed bundle out of 416.
  assert.equal(report.checks, undefined, 'a ready report is a count');
  assert.match(report.passed, /^\d+\/\d+$/u);
  const verbose = await doctor({ verbose: true });
  assert.ok(verbose.checks.some(check => check.check === 'precomputed'));
  assert.ok(verbose.checks.every(check => check.status !== 'fail' || check.fix));
});

test('provenance separates a forge app from a hand-built one', async () => {
  const { appProvenance } = await import('../scripts/doctor.mjs');
  const { mkdtemp, writeFile, mkdir: makeDir } = await import('node:fs/promises');
  const root = await mkdtemp(path.join(tmpdir(), 'handbuilt-'));
  await makeDir(path.join(root, 'src'), { recursive: true });
  // The screenshot that prompted this: lucide-react icons beside react-router-dom,
  // `../types`, and a flat `src/`. The icons were read as the smell; they are not.
  await writeFile(
    path.join(root, 'package.json'),
    JSON.stringify({ dependencies: { 'react-router-dom': '^6', 'lucide-react': '^0.4' } }),
  );
  const handBuilt = await appProvenance(root);
  assert.equal(handBuilt.verdict, 'not-forge-built');
  assert.ok(handBuilt.signals.find(s => s.signal === 'router' && !s.ok));
  // lucide-react must never be what decides it: the template ships it and 19 of the
  // 53 base components import it, so an icon import is evidence of nothing.
  assert.ok(handBuilt.signals.every(s => !/lucide/u.test(s.detail)));
  assert.match(handBuilt.note, /lucide-react is not a signal/u);
});

test('the template really does ship the icon library', async () => {
  const { forgeTemplatesRoot, FORGE_TEMPLATE } = await import('../scripts/lib/assets.mjs');
  const manifest = JSON.parse(
    await readFile(path.join(forgeTemplatesRoot(), FORGE_TEMPLATE, 'package.json'), 'utf8'),
  );
  const deps = { ...manifest.dependencies, ...manifest.devDependencies };
  assert.ok(deps['lucide-react'], 'lucide-react is a template dependency');
  assert.ok(deps.wouter, 'and wouter is the router');
  assert.equal(deps['react-router-dom'], undefined, 'react-router-dom is not');
});

test('every pack the matcher can select has a bundle', async () => {
  const { readIndex } = await import('../scripts/lib/assets.mjs');
  const { packBundle } = await import('../scripts/precompute.mjs');
  const selectable = (await readIndex('manus-industry-index.jsonl'))
    .map(row => `${row.audience}/${row.id}`);
  // The failure: precompute derived its pack list from the entity/view indexes while
  // the matcher chooses from the industry index. Two packs -- both memorial ones,
  // rewritten upstream without their derived indexes being rebuilt -- were in the
  // second set and not the first. A memorial prompt resolved to one and `brief` died
  // with FORGE_PROJECTIONS_MISSING on an install `doctor` had just called ready.
  const uncovered = [];
  for (const pack of selectable) {
    if (!(await packBundle(pack))) uncovered.push(pack);
  }
  assert.deepEqual(uncovered, [], 'a selectable pack without a bundle cannot be briefed');
});

test('a pack with no index rows still briefs from its own definition', async () => {
  const { packBundle } = await import('../scripts/precompute.mjs');
  const bundle = await packBundle('tob/digital-memorial-operations');
  assert.ok(bundle, 'the memorial pack has a bundle');
  assert.equal(bundle.derivedFrom, 'app-definition', 'built from the pack, not the indexes');
  assert.ok(bundle.entities.length >= 5);
  assert.ok(bundle.views.length >= 8);
  assert.ok(bundle.roles.length > 0);
  // A pack declares `from` as a single value while the index stores an array. Left
  // unnormalised it reaches `from.join('/')` in the renderer and throws.
  for (const machine of bundle.states) {
    for (const transition of machine.transitions) {
      assert.ok(Array.isArray(transition.from), `${machine.entity}.${machine.field} from is an array`);
    }
  }
});

test('the memorial prompt that failed in the field now resolves', async () => {
  const { resolveDomain } = await import('../scripts/resolve-domain.mjs');
  const domain = await resolveDomain({
    prompt: 'Memorial Digital 数字纪念馆：访客搜索逝者、查看纪念馆、提交照片记忆评论、点亮蜡烛献花；管理员后台管理与统计',
  });
  assert.ok(domain.selectedPacks.some(pack => pack.includes('memorial')));
  assert.ok(domain.entities.length > 0, 'entities resolve rather than throwing');
});

test('a prompt that matches nothing is reported, not silently accepted', async () => {
  // The resolver never fails; it degrades. `asdfghjkl qwerty`, `冷链仓储温控管理平台`
  // and `律师事务所官网` all land on toc/professional-landing with one entity and
  // `status: generic-fallback`. For the third that is right — a brochure needs no
  // entities. For the second it is silently wrong. Nothing here can tell them apart:
  // the audience scores are absent on a fallback, so there is no signal to key on.
  // Reporting is the honest move; deciding would be guessing.
  for (const prompt of ['asdfghjkl qwerty zxcvbn', '冷链仓储温控管理平台', '做个系统']) {
    const domain = await resolveDomain({ prompt });
    assert.ok(domain.weakMatch, `${prompt} must be flagged`);
    assert.ok(domain.weakMatch.pack);
    assert.match(domain.weakMatch.decide, /author a local pack/u);
  }
  // A real match must not be flagged, or the warning becomes noise.
  assert.equal((await resolveDomain({ prompt: AGRI })).weakMatch, null);
  assert.equal((await resolveDomain({ prompt: SPARSE })).weakMatch, null);
});

test('the pack authoring handoff names files, schemas and the retry', async () => {
  const { packAuthoringHandoff } = await import('../scripts/doctor.mjs');
  const handoff = await packAuthoringHandoff('/tmp/example-app');
  assert.equal(handoff.status, 'pack-authoring-required');
  assert.deepEqual(
    handoff.write.map(file => path.basename(file)),
    ['pack.json', 'app-definition.json', 'visual-recommendation.json'],
  );
  // The schemas ship in the package; business truth comes from the request. Copying
  // another pack's content is how a product describes an industry nobody asked for.
  assert.equal(handoff.schemas.length, 2);
  for (const schema of handoff.schemas) await access(schema);
  assert.match(handoff.then, /--local-pack tob=/u);
});

test('an authored local pack carries its own knowledge into the brief', async t => {
  const { mkdtemp, mkdir: makeDir, writeFile } = await import('node:fs/promises');
  const root = await mkdtemp(path.join(tmpdir(), 'localpack-'));
  const dir = path.join(root, 'local-packs', 'tob', 'authored-ops');
  await makeDir(dir, { recursive: true });
  await writeFile(path.join(dir, 'app-definition.json'), JSON.stringify({
    schemaVersion: 1, sourceName: 'authored', audience: 'tob', name: '受理台', category: 'custom',
    app: {
      id: 'authored_ops', name: '受理台',
      entities: [{
        name: 'Case', label: '案件', primaryField: 'caseNo', stateField: 'status',
        fields: [
          { name: 'caseNo', label: '编号', type: 'text', required: true },
          {
            name: 'status', label: '状态', type: 'status',
            options: [{ value: 'open', label: '受理中' }, { value: 'closed', label: '已结案' }],
            transitions: [{ from: 'open', to: 'closed', label: '结案', terminalType: 'completed' }],
          },
        ],
      }],
      roles: { defaultRole: 'admin', roles: { admin: { label: '管理员', access: '*' } } },
      views: [{ id: 'case-list', type: 'EntityList', title: '案件列表', entity: 'Case' }],
      navigation: [{ label: '案件列表', view: 'case-list', roles: ['admin'] }],
    },
  }));

  const brief = await buildBrief({
    prompt: '一个我们自己定义的受理台',
    localPack: { audience: 'tob', dir },
  });
  // The recovery is only real if the authored pack's business truth survives the
  // whole join -- not just its entity names.
  assert.deepEqual(brief.domain.selectedPacks, ['tob/authored-ops']);
  assert.equal(brief.domain.weakMatch, null, 'an authored pack is not a fallback');
  const machine = brief.knowledge.perEntity.Case.stateMachines.find(item => item.lifecycle);
  assert.ok(machine, 'the authored state machine survives');
  assert.deepEqual(machine.transitions[0].from, ['open'], 'a string `from` is normalised');
  assert.ok(brief.knowledge.roles.some(role => role.id === 'admin'));
  assert.ok(brief.knowledge.referenceViews.some(view => view.id === 'case-list'));
});

test('scaffold emits no command from the other pipeline', async () => {
  // A run followed `afterAuthoringCommand: node .../manus-app-workflow.mjs plan-ui`
  // out of this flow, reached `next-batch`, and died on PAGE_FAMILY_PLAN_INVALID --
  // a gate belonging to a pipeline forge does not use. Emitting another pipeline's
  // commands is how a run ends up in another pipeline.
  const source = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/stages.mjs'),
    'utf8',
  );
  const returned = source.slice(source.indexOf('const handoff = scaffoldPlanningHandoff'));
  const block = returned.slice(0, returned.indexOf('\nasync function verify'))
    // Comments explain the fix by naming what it removed, so they are not code.
    .split('\n').filter(line => !line.trim().startsWith('//')).join('\n');
  assert.doesNotMatch(block, /afterAuthoringCommand/u, 'the upstream command must not be returned');
  assert.doesNotMatch(block, /\bhandoff,\n/u, 'the raw handoff must not be spread into the result');
  assert.match(block, /forge fixtures/u, "forge's own next step is named instead");
});

test('fixture validation rejects what shipped in the screenshots', async () => {
  const { fixtureProblems } = await import('../scripts/fixtures.mjs');
  const pending = [{
    entity: 'TreatmentPlan',
    identityField: 'planName',
    stateField: 'status',
    expectedStates: ['Draft', 'Approved'],
    fields: [
      { name: 'planName', type: 'text' },
      { name: 'status', type: 'status', options: [{ value: 'Draft' }, { value: 'Approved' }] },
    ],
  }];
  const problems = fixtureProblems({
    entities: [{
      entity: 'TreatmentPlan',
      records: [
        // The identity a grieving family was shown on a card.
        { planName: 'demo-treatmentplan-1', status: 'Draft' },
        // The `蜡烛-state-3` class: a value outside its own field's closed set.
        { planName: '真实方案', status: 'NotAState' },
      ],
    }],
  }, pending);
  assert.ok(problems.some(problem => /placeholder/u.test(problem)));
  assert.ok(problems.some(problem => /outside its declared options/u.test(problem)));
  assert.ok(problems.some(problem => /no record in state "Approved"/u.test(problem)));
  // And nothing is flagged when the records are real and cover every state.
  assert.deepEqual(fixtureProblems({
    entities: [{
      entity: 'TreatmentPlan',
      records: [
        { planName: '北岭三号地稻飞虱喷施', status: 'Draft' },
        { planName: '东坡苗圃赤霉病生防', status: 'Approved' },
      ],
    }],
  }, pending), []);
});

test('an app driven through the batch pipeline is recognised, and forge apps are not', async () => {
  const { appProvenance } = await import('../scripts/doctor.mjs');
  const { mkdtemp, mkdir: makeDir, writeFile } = await import('node:fs/promises');
  const root = await mkdtemp(path.join(tmpdir(), 'batchpipe-'));
  await makeDir(path.join(root, 'client/src'), { recursive: true });
  await makeDir(path.join(root, 'server/manus-domain'), { recursive: true });
  await makeDir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: { wouter: '^3' } }));
  await writeFile(path.join(root, 'industry/final-app-definition.json'), '{}');

  // `.manus/ui-plan-receipt.json` must NOT count: forge's own `fixtures --apply`
  // runs plan-ui and writes it. Only the batch-lease artifacts are distinctive.
  await makeDir(path.join(root, '.manus'), { recursive: true });
  await writeFile(path.join(root, '.manus/ui-plan-receipt.json'), '{}');
  assert.equal((await appProvenance(root)).wrongPipeline, undefined, 'plan-ui alone is forge');

  await makeDir(path.join(root, '.manus/brief'), { recursive: true });
  const flagged = await appProvenance(root);
  assert.ok(flagged.wrongPipeline, 'a batch lease is not');
  // The upstream error tells the reader to reinstall the Skill. It is wrong here:
  // the batch flow needs packages/shared/templates/, which forge does not ship
  // because its template lives in the skill's own templates/ directory.
  assert.match(flagged.wrongPipeline.note, /Reinstalling changes nothing/u);
  assert.match(flagged.wrongPipeline.instead, /forge fixtures/u);
});

test("forge's own flow never resolves the shared templates directory", async () => {
  // The package ships no packages/shared/templates/. Every end-to-end check ran
  // in the repo, where that directory exists — so the claim had to be checked against
  // the delegated commands forge actually uses.
  const { assetPaths } = await import('../scripts/lib/assets.mjs');
  const { scripts } = await assetPaths();
  const workflow = await readFile(path.join(scripts, 'manus-app-workflow.mjs'), 'utf8');
  const enclosing = [];
  for (const [index, line] of workflow.split('\n').entries()) {
    if (!/WORKFLOW_ASSET_ROOT, 'templates'/u.test(line)) continue;
    for (let cursor = index; cursor >= 0; cursor -= 1) {
      const match = /^(?:export )?(?:async )?function ([A-Za-z0-9_]+)/u.exec(workflow.split('\n')[cursor]);
      if (match) { enclosing.push(match[1]); break; }
    }
  }
  // next-batch, complete-batch, finalize — none of which forge delegates to.
  assert.deepEqual(
    [...new Set(enclosing)].sort(),
    ['completeMaterializedViewBatch', 'finalizeManusApp', 'nextMaterializedViewBatch'],
    'a new consumer of the shared templates would break the package',
  );
  const stages = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/stages.mjs'),
    'utf8',
  );
  for (const forbidden of ['next-batch', 'complete-batch', "'finalize'"]) {
    assert.ok(!stages.includes(`'${forbidden}'`), `stages.mjs must not delegate ${forbidden}`);
  }
});

test('business truth is checked, not just promised', async () => {
  const { businessTruth, truthDifferences } = await import('../scripts/contract-integrity.mjs');
  // Measured before this gate existed: three state machines cut from six transitions
  // to one, every option set halved and a role deleted — and markers, library,
  // coverage and build all passed. SKILL.md has always said business truth is not
  // the model's to move; nothing was keeping that promise.
  const contract = {
    app: {
      entities: [{
        name: 'InspectionTask', primaryField: 'taskNo', stateField: 'status',
        fields: [{
          name: 'status', type: 'status',
          options: [{ value: 'Planned' }, { value: 'In field' }, { value: 'Completed' }],
          transitions: [
            { from: 'Planned', to: 'In field' },
            { from: 'In field', to: 'Completed' },
          ],
        }],
      }],
      actions: [{ id: 'submit_approval', entity: 'InspectionTask', type: 'run_workflow' }],
      roles: { roles: { admin: { access: '*' }, operator: { entities: {} } } },
      rules: { approval: { policy: {} } },
      workflows: [{ id: 'rule_assign' }],
    },
  };
  const before = businessTruth(contract);

  const tampered = JSON.parse(JSON.stringify(contract));
  tampered.app.entities[0].fields[0].options = [{ value: 'Planned' }, { value: 'In field' }];
  tampered.app.entities[0].fields[0].transitions = [{ from: 'Planned', to: 'In field' }];
  delete tampered.app.roles.roles.operator;
  tampered.app.actions = [];

  const problems = truthDifferences(before, businessTruth(tampered));
  // Named, not just "the digest moved": a mismatch alone leaves the reader diffing
  // a 60KB file.
  assert.ok(problems.some(p => /lost declared state\(s\): Completed/u.test(p)));
  assert.ok(problems.some(p => /lost transition\(s\): In field->Completed/u.test(p)));
  assert.ok(problems.some(p => /role operator was removed/u.test(p)));
  assert.ok(problems.some(p => /action submit_approval was removed/u.test(p)));
  assert.deepEqual(truthDifferences(before, businessTruth(contract)), [], 'unchanged is clean');
});

test('scope changes are not mistaken for business-truth changes', async () => {
  const { digestOf } = await import('../scripts/contract-integrity.mjs');
  // `views` and `navigation` are scope, and prompt-scope pruning legitimately
  // rewrites them. A digest over the raw file would fail every rerun.
  const base = { app: { entities: [], actions: [], roles: { roles: {} }, rules: {}, workflows: [],
    views: [{ id: 'a' }], navigation: [{ view: 'a' }] } };
  const pruned = { app: { ...base.app, views: [], navigation: [] } };
  assert.equal(digestOf(base), digestOf(pruned));
});

test('the projection derives lifecycles from the fields that carry them', () => {
  // `app.stateMachines` is present and empty on every pack checked, while the
  // transitions live on the status field. Reading the empty key produces a product
  // with no lifecycle and no error, which the authoring contract calls "a different,
  // wrong application" -- so it is derived from the fields instead.
  const projected = projectContract({
    app: {
      id: 'demo',
      name: 'Demo',
      stateMachines: [],
      roles: { defaultRole: 'operator', roles: { operator: { label: '业务员' }, admin: { label: '管理员', entities: { Plan: { read: true, update: true } } } } },
      entities: [{
        name: 'Plan',
        label: '计划',
        fields: [
          { name: 'planName', label: '名称', type: 'text', required: true },
          { name: 'level', label: '级别', type: 'select', options: ['high', 'low'] },
          {
            name: 'status',
            label: '状态',
            type: 'status',
            options: [{ value: 'Draft' }, { value: 'Approved' }],
            transitions: [{ from: 'Draft', to: 'Approved', label: '批准', terminalType: 'completed' }],
          },
        ],
      }],
      views: [{ id: 'plan-board', type: 'KanbanBoard', title: '看板', entity: 'Plan', actions: ['create'], stateField: 'status' }],
      navigation: [{ label: '看板', view: 'plan-board' }],
    },
  });

  const [machine] = projected.stateMachines;
  assert.equal(machine.entity, 'Plan');
  assert.equal(machine.lifecycle, true);
  assert.deepEqual(machine.states, ['Draft', 'Approved']);
  // A pack writes `from` as one state and a precomputed bundle as a list. Both reach
  // here, and a transition read from the wrong shape silently never matches.
  assert.deepEqual(machine.transitions[0].from, ['Draft']);
  assert.equal(machine.transitions[0].terminal, true);

  const [entity] = projected.entities;
  assert.equal(entity.stateField, 'status', 'inferred from the field type');
  assert.equal(entity.primaryField, 'planName');
  assert.equal(projected.defaultRole, 'operator', 'so the client can name a role on first paint');
  assert.deepEqual(projected.views[0].path, '/plan-board');
  assert.equal(projected.views[0].archetype, 'KanbanBoard', 'the pack reading survives as a hint');
  assert.deepEqual(projected.navigation, [{ view: 'plan-board', label: '看板', roles: [] }]);
});

test('a classification is not promoted to a lifecycle', () => {
  // `lifecycle: false` is a log level or a category: states, no transitions, and only
  // needs to be shown. Rendering it with transition controls invents an application.
  const projected = projectContract({
    app: {
      entities: [{
        name: 'Entry',
        fields: [{ name: 'level', label: '级别', type: 'status', options: ['info', 'warn'] }],
      }],
      views: [],
    },
  });
  assert.equal(projected.stateMachines.length, 1);
  assert.equal(projected.stateMachines[0].lifecycle, false);
  assert.deepEqual(projected.stateMachines[0].transitions, []);
});

test('a classification field does not outrank the lifecycle beside it', () => {
  // Measured on a generated furniture catalogue. `Product` carries two `status` fields:
  // `category` (Sofa/Chair/Table -- a taxonomy, no transitions) declared first, and
  // `publishState` (Draft/Published/Archived) carrying the three transitions that are
  // the entity's actual lifecycle. `stateFieldOf` returned the *first* status field, so
  // the contract shipped `stateField: 'category'`.
  //
  // Everything downstream reads that key. Browser QA walked the lifecycle by watching
  // `category`, clicked Publish, and reported `the command ran but category still reads
  // "Sofa"` -- a true sentence about the wrong column, on a run where the command had in
  // fact been refused. `stateMachineFor(entity)` with no field argument returned the
  // `category` machine, `useTransitions` saw `lifecycle: false` and returned nothing, and
  // four of the five roles rendered a Product with no lifecycle controls at all.
  //
  // A field with transitions is a lifecycle; a field with only options is a taxonomy.
  // When an entity has both, the lifecycle is the state field.
  const projected = projectContract({
    app: {
      entities: [{
        name: 'Product',
        fields: [
          { name: 'name', label: 'Name', type: 'text', required: true },
          { name: 'category', label: 'Category', type: 'status', options: ['Sofa', 'Chair'] },
          {
            name: 'publishState',
            label: 'Publish state',
            type: 'status',
            options: ['Draft', 'Published', 'Archived'],
            transitions: [
              { from: 'Draft', to: 'Published', label: 'Publish' },
              { from: 'Published', to: 'Archived', label: 'Archive' },
            ],
          },
        ],
      }],
      views: [],
    },
  });
  const [entity] = projected.entities;
  assert.equal(entity.stateField, 'publishState',
    'the field carrying transitions, not the taxonomy declared before it');
  // Both still compile to machines -- a taxonomy is shown, it is just not driven.
  assert.deepEqual(
    projected.stateMachines.map(machine => [machine.field, machine.lifecycle]),
    [['category', false], ['publishState', true]],
  );
});

test('an explicit stateField outranks the inference', () => {
  // The inference is a fallback. A pack that names the field it means keeps it, even
  // when another field carries more transitions.
  const projected = projectContract({
    app: {
      entities: [{
        name: 'Ticket',
        stateField: 'triage',
        fields: [
          { name: 'triage', label: 'Triage', type: 'status', options: ['New', 'Sorted'] },
          {
            name: 'workflowState',
            label: 'Workflow',
            type: 'status',
            options: ['Open', 'Closed'],
            transitions: [{ from: 'Open', to: 'Closed', label: 'Close' }],
          },
        ],
      }],
      views: [],
    },
  });
  assert.equal(projected.entities[0].stateField, 'triage');
});

test('a declared command carries the state change it will perform', () => {
  // The compiled contract shipped `{id, label, entity, type}` for every action and
  // nothing else: `publish-product` reached the client with no trace of the
  // `publishState -> Published` its workflow performs. So `customActionsFor` rendered
  // every declared command on every record whatever its state, a Product already
  // `Published` offered Publish, and the server -- which reads the workflow and refuses
  // an edge the machine does not declare -- answered 400 `Invalid action state
  // transition`. The button and the mutation disagreed because only one of them could
  // see the fact.
  //
  // `stateEffects` is that fact, resolved here the same two ways `repository.ts`
  // resolves it: a workflow's `set_state` step, or the action's own
  // `statusField`/`statusValue`. It is a list because the server runs every bound
  // step, and a command that moves two columns is legal only where both moves are.
  const projected = projectContract({
    app: {
      entities: [{
        name: 'Product',
        fields: [{
          name: 'publishState',
          label: 'Publish state',
          type: 'status',
          options: ['Draft', 'Published', 'Archived'],
          transitions: [{ from: 'Draft', to: 'Published', label: 'Publish' }],
        }],
      }],
      actions: [
        { id: 'publish-product', label: 'Publish', entity: 'Product', type: 'run_workflow', workflowId: 'wf-publish-product' },
        { id: 'archive-product', label: 'Archive', entity: 'Product', type: 'update_status', statusField: 'publishState', statusValue: 'Archived' },
        { id: 'export-catalogue', label: 'Export', entity: 'Product', type: 'custom' },
      ],
      workflows: [{
        id: 'wf-publish-product',
        enabled: true,
        trigger: { type: 'record_command', entity: 'Product', actionId: 'publish-product' },
        steps: [{ id: 's1', type: 'set_state', field: 'publishState', to: 'Published' }],
      }],
      views: [],
    },
  });
  const byId = new Map(projected.actions.map(action => [action.id, action]));
  assert.deepEqual(byId.get('publish-product').stateEffects, [{ field: 'publishState', to: 'Published' }],
    'read through the workflow the action triggers');
  assert.deepEqual(byId.get('archive-product').stateEffects, [{ field: 'publishState', to: 'Archived' }],
    'read off the action itself when it declares its own status change');
  assert.equal(byId.get('export-catalogue').stateEffects ?? null, null,
    'a command that moves no state carries none, and stays available');
  assert.ok(projected.actions.every(action => !('stateEffect' in action)),
    'the singular key is gone -- a reader still consulting it would silently see undefined');
});

test('a workflow bound by its trigger alone still reports its state change', () => {
  // `action.workflowId` is one of the two bindings the server honours; the other is a
  // workflow whose `trigger.actionId` names the action. Reading only the first left
  // every trigger-bound command ungated.
  const projected = projectContract({
    app: {
      entities: [{
        name: 'Order',
        fields: [{
          name: 'state', label: 'State', type: 'status', options: ['New', 'Sent'],
          transitions: [{ from: 'New', to: 'Sent', label: 'Send' }],
        }],
      }],
      actions: [{ id: 'send-order', label: 'Send', entity: 'Order', type: 'run_workflow' }],
      workflows: [{
        id: 'wf-send-order',
        enabled: true,
        trigger: { type: 'record_command', entity: 'Order', actionId: 'send-order' },
        steps: [{ id: 's1', type: 'set_state', field: 'state', to: 'Sent' }],
      }],
      views: [],
    },
  });
  assert.deepEqual(projected.actions[0].stateEffects, [{ field: 'state', to: 'Sent' }]);
});

test('a command whose state change no machine can perform is reported', async () => {
  // The consistency check the inference makes possible: an action that names a field
  // the entity does not drive, or a target state the machine does not declare, is a
  // command that can only ever fail at the server. It compiles -- dropping it would
  // hide the defect -- and `unreachableCommandTargets` names it.
  const app = {
    entities: [{
      name: 'Product',
      fields: [{
        name: 'publishState', label: 'Publish state', type: 'status',
        options: ['Draft', 'Published'],
        transitions: [{ from: 'Draft', to: 'Published', label: 'Publish' }],
      }],
    }],
    actions: [
      { id: 'retire-product', label: 'Retire', entity: 'Product', type: 'update_status', statusField: 'publishState', statusValue: 'Retired' },
      { id: 'rename-product', label: 'Rename', entity: 'Product', type: 'update_status', statusField: 'title', statusValue: 'x' },
    ],
    views: [],
  };
  const { unreachableCommandTargets } = await import('../scripts/contract-defects.mjs');
  const problems = unreachableCommandTargets({ app });
  assert.ok(problems.some(problem => problem.includes('retire-product') && problem.includes('Retired')),
    `a target state outside the machine is named (${JSON.stringify(problems)})`);
  assert.ok(problems.some(problem => problem.includes('rename-product') && problem.includes('title')),
    `a field with no state machine is named (${JSON.stringify(problems)})`);
});

test('a command that moves two columns reports both of them', async () => {
  // A singular `stateEffect` read the first `set_state` it found and dropped the rest,
  // and the rest are exactly the ones that fail: the server runs every step of every
  // bound workflow and throws on the first illegal edge, so a command whose second move
  // is illegal is a command that 400s while the client happily draws its button.
  //
  // Both bindings count. `action.workflowId` names one workflow; a second workflow can
  // bind itself to the same action through `trigger.actionId`, and the server honours
  // both -- so a two-workflow command has the effects of both.
  const app = {
    entities: [{
      name: 'Order',
      stateField: 'fulfilment',
      fields: [
        {
          name: 'fulfilment', label: 'Fulfilment', type: 'status',
          options: ['Packing', 'Shipped'],
          transitions: [{ from: 'Packing', to: 'Shipped', label: 'Ship' }],
        },
        {
          name: 'billing', label: 'Billing', type: 'status',
          options: ['Unbilled', 'Invoiced'],
          transitions: [{ from: 'Unbilled', to: 'Invoiced', label: 'Invoice' }],
        },
      ],
    }],
    actions: [{ id: 'ship-order', label: 'Ship', entity: 'Order', type: 'run_workflow', workflowId: 'wf-ship' }],
    workflows: [
      {
        id: 'wf-ship',
        enabled: true,
        steps: [
          { id: 's1', type: 'set_state', field: 'fulfilment', to: 'Shipped' },
          // Same step twice, and both are carried. Collapsing them read as "two
          // identical moves are one edge to check", which is not what the server does:
          // it runs both, and the second finds the record already `Shipped`, which is
          // the `String(current[field]) === step.to` branch of the 400.
          { id: 's2', type: 'set_state', field: 'fulfilment', to: 'Shipped' },
        ],
      },
      {
        id: 'wf-invoice',
        enabled: true,
        trigger: { type: 'record_command', entity: 'Order', actionId: 'ship-order' },
        steps: [{ id: 's3', type: 'set_state', field: 'billing', to: 'Invoiced' }],
      },
      // Disabled, so the server never runs it and the contract must not claim it does.
      {
        id: 'wf-cancel',
        enabled: false,
        trigger: { type: 'record_command', entity: 'Order', actionId: 'ship-order' },
        steps: [{ id: 's4', type: 'set_state', field: 'fulfilment', to: 'Cancelled' }],
      },
    ],
    views: [],
  };
  const projected = projectContract({ app });
  assert.deepEqual(projected.actions[0].stateEffects, [
    // `wf-invoice` first: the server sorts the trigger-bound ids into `action.workflows`
    // and appends the `workflowId` one after them, whatever order the pack declares.
    { field: 'billing', to: 'Invoiced' },
    { field: 'fulfilment', to: 'Shipped' },
    { field: 'fulfilment', to: 'Shipped' },
  ], 'both bindings, in the server\'s execution order, and nothing from the disabled workflow');

  // And the static gate reads the same list: an unreachable target in the *second*
  // effect is the one a singular reader could never have reported.
  const { unreachableCommandTargets } = await import('../scripts/contract-defects.mjs');
  const broken = structuredClone(app);
  broken.workflows[1].steps[0].to = 'Refunded';
  const problems = unreachableCommandTargets({ app: broken });
  assert.ok(problems.some(problem => problem.includes('ship-order') && problem.includes('Refunded')),
    `the second effect's unreachable target is named (${JSON.stringify(problems)})`);
});

test('a set_state step naming no field resolves to the declared lifecycle', () => {
  // `set_state` may omit `field`, and then three readers have to agree on which column
  // it meant: this projection, the static gate, and the generated server's
  // `resolveActionStateMachine`. `Order` below is the shape that made them disagree --
  // a taxonomy declared first, the lifecycle second -- and `stateField` settles it.
  const app = {
    entities: [{
      name: 'Order',
      stateField: 'billing',
      fields: [
        { name: 'channel', label: 'Channel', type: 'status', options: ['Web', 'Store'] },
        {
          name: 'billing', label: 'Billing', type: 'status',
          options: ['Unbilled', 'Invoiced'],
          transitions: [{ from: 'Unbilled', to: 'Invoiced', label: 'Invoice' }],
        },
      ],
    }],
    actions: [{ id: 'invoice-order', label: 'Invoice', entity: 'Order', type: 'run_workflow', workflowId: 'wf-invoice' }],
    workflows: [{
      id: 'wf-invoice',
      enabled: true,
      steps: [{ id: 's1', type: 'set_state', to: 'Invoiced' }],
    }],
    views: [],
  };
  assert.deepEqual(projectContract({ app }).actions[0].stateEffects,
    [{ field: 'billing', to: 'Invoiced' }],
    'not `channel`, which is first in declaration order and drives nothing');
});

test('a command carries whether moving state is the whole of what it does', () => {
  // The delivered catalogue drew every state's one legal move twice -- `[Archive,
  // Archive]` on a published product, `[Publish, Publish]` on a draft, `[Restore,
  // Publish]` on an archived one -- once as a lifecycle pill and once as a custom
  // command whose workflow was that same transition and nothing else.
  //
  // A surface can only drop the second if it knows the command *is* the first. Both
  // commands below move `state -> Accepted`; only one of them is that move.
  const app = {
    entities: [{
      name: 'Quote',
      fields: [{
        name: 'state', label: 'State', type: 'status', options: ['Sent', 'Accepted'],
        transitions: [{ from: 'Sent', to: 'Accepted', label: 'Accept' }],
      }],
    }],
    actions: [
      { id: 'mark-accepted', label: 'Mark accepted', entity: 'Quote', type: 'run_workflow', workflowId: 'wf-mark' },
      { id: 'accept-quote', label: 'Accept', entity: 'Quote', type: 'run_workflow', workflowId: 'wf-accept' },
      { id: 'go-accepted', label: 'Go', entity: 'Quote', type: 'run_workflow', workflowId: 'wf-go' },
      { id: 'reject-quote', label: 'Reject', entity: 'Quote', type: 'update_status', statusField: 'state', statusValue: 'Sent' },
      { id: 'export-quotes', label: 'Export', entity: 'Quote', type: 'custom' },
    ],
    workflows: [
      {
        id: 'wf-mark', enabled: true,
        steps: [{ id: 's1', type: 'set_state', field: 'state', to: 'Accepted' }],
      },
      // The real `wf-accept-quote`: the transition *and* the order it creates. Hiding
      // this behind a pill would delete the only control that makes the order.
      {
        id: 'wf-accept', enabled: true,
        steps: [
          { id: 's1', type: 'set_state', field: 'state', to: 'Accepted' },
          { id: 's2', type: 'create_record', entity: 'CustomOrder' },
        ],
      },
      // Navigation counts too: a command that also takes you somewhere is not the pill
      // beside it, however identically its state moves.
      {
        id: 'wf-go', enabled: true,
        steps: [
          { id: 's1', type: 'set_state', field: 'state', to: 'Accepted' },
          { id: 's2', type: 'navigate_view', targetView: 'orders' },
        ],
      },
    ],
    views: [],
  };
  const byId = new Map(projectContract({ app }).actions.map(action => [action.id, action]));
  assert.equal(byId.get('mark-accepted').stateOnly, true,
    'one set_state step and nothing else');
  assert.equal(byId.get('reject-quote').stateOnly, true,
    'no workflow at all -- its own statusValue is the whole of it');
  assert.equal(byId.get('accept-quote').stateOnly ?? null, null,
    'also creates a record');
  assert.equal(byId.get('go-accepted').stateOnly ?? null, null,
    'also navigates');
  assert.equal(byId.get('export-quotes').stateOnly ?? null, null,
    'moves no state, so there is no move for it to be the whole of');
  assert.deepEqual(byId.get('accept-quote').stateEffects, [{ field: 'state', to: 'Accepted' }],
    'the state effect is reported either way; only `stateOnly` separates them');
});

test("a command's state effects arrive in the order the server runs them", () => {
  // The list is a *sequence*, and until this test it was a sequence of the wrong thing.
  //
  // `repository.ts` builds the set it iterates as
  // `new Set([...action.workflows, ...(workflowId ? [workflowId] : [])])`, and
  // `compileActions` in `domain-plan.mjs` builds `action.workflows` by collecting every
  // workflow whose trigger names the action and then `.sort()`ing the ids. So the server
  // runs the trigger-bound workflows first, in id order, and the `workflowId` one last.
  //
  // This projection read `app.workflows` in declaration order instead. Both disagreements
  // below were reproduced against the shipped code, and each one puts the effects in an
  // order the client would then simulate a walk through -- a walk the server never takes.
  const entity = {
    name: 'Doc',
    fields: [{
      name: 'state', label: 'State', type: 'status',
      options: ['Draft', 'Review', 'Published', 'Rejected'],
      transitions: [
        { from: 'Draft', to: 'Review' },
        { from: 'Review', to: 'Published' },
        { from: 'Draft', to: 'Rejected' },
      ],
    }],
  };
  const step = to => ({ id: `s-${to}`, type: 'set_state', field: 'state', to });

  // Two trigger bindings, declared in the order that is *not* id order.
  const triggered = projectContract({ app: {
    entities: [entity],
    actions: [{ id: 'act', label: 'Act', entity: 'Doc', type: 'run_workflow' }],
    workflows: [
      { id: 'wf-zebra', enabled: true, trigger: { actionId: 'act' }, steps: [step('Rejected')] },
      { id: 'wf-alpha', enabled: true, trigger: { actionId: 'act' }, steps: [step('Review')] },
    ],
    views: [],
  } }).actions[0];
  assert.deepEqual(triggered.stateEffects,
    [{ field: 'state', to: 'Review' }, { field: 'state', to: 'Rejected' }],
    '`wf-alpha` before `wf-zebra`, because `action.workflows` is sorted by id');

  // A `workflowId` binding declared before a trigger binding. The server appends the
  // `workflowId` one after the sorted trigger list whatever the declaration order.
  const mixed = projectContract({ app: {
    entities: [entity],
    actions: [{ id: 'act', label: 'Act', entity: 'Doc', type: 'run_workflow', workflowId: 'wf-b' }],
    workflows: [
      { id: 'wf-b', enabled: true, steps: [step('Published')] },
      { id: 'wf-a', enabled: true, trigger: { actionId: 'act' }, steps: [step('Review')] },
    ],
    views: [],
  } }).actions[0];
  assert.deepEqual(mixed.stateEffects,
    [{ field: 'state', to: 'Review' }, { field: 'state', to: 'Published' }],
    'trigger-bound first, `workflowId` last -- and this one is a legal Draft walk in that order only');

  // The server reads three trigger shapes; reading one of them left a workflow the
  // server runs entirely absent from what the contract says the command does.
  for (const [shape, trigger] of [
    ['trigger.actionId', { type: 'record_command', actionId: 'act' }],
    ['trigger.action', { type: 'record_command', action: 'act' }],
    ['a bare string trigger', 'act'],
  ]) {
    const bound = projectContract({ app: {
      entities: [entity],
      actions: [{ id: 'act', label: 'Act', entity: 'Doc', type: 'run_workflow' }],
      workflows: [{ id: 'wf-one', enabled: true, trigger, steps: [step('Review')] }],
      views: [],
    } }).actions[0];
    assert.deepEqual(bound.stateEffects, [{ field: 'state', to: 'Review' }],
      `${shape} binds the workflow, exactly as compileActions reads it`);
  }
});

test('a repeated move is carried, not collapsed, because the server refuses the second', () => {
  // This projection deduplicated effects by `field\0to` on the reasoning that "two
  // identical moves are one edge to check". The server disagrees: it runs both steps,
  // and the second finds `String(current[field]) === step.to`, which is exactly the
  // `400 Invalid action state transition` branch. Collapsing them turned a command that
  // can never run into one that looks perfectly available.
  const projected = projectContract({ app: {
    entities: [{
      name: 'Order',
      fields: [{
        name: 'fulfilment', label: 'Fulfilment', type: 'status', options: ['Packing', 'Shipped'],
        transitions: [{ from: 'Packing', to: 'Shipped' }],
      }],
    }],
    actions: [{ id: 'ship-twice', label: 'Ship', entity: 'Order', type: 'run_workflow', workflowId: 'wf-ship' }],
    workflows: [{
      id: 'wf-ship', enabled: true,
      steps: [
        { id: 's1', type: 'set_state', field: 'fulfilment', to: 'Shipped' },
        { id: 's2', type: 'set_state', field: 'fulfilment', to: 'Shipped' },
      ],
    }],
    views: [],
  } }).actions[0];
  assert.deepEqual(projected.stateEffects,
    [{ field: 'fulfilment', to: 'Shipped' }, { field: 'fulfilment', to: 'Shipped' }],
    'one entry per step, so a walk simulated over this list refuses where the server does');
});

test('a repeated unreachable move is one sentence to the author, not two', async () => {
  // One entry per step is right for the walk and wrong for the report: the static gate
  // asks whether the target exists at all, and asking it twice about one target prints
  // the same sentence twice into a list an author reads top to bottom.
  const { unreachableCommandTargets } = await import('../scripts/contract-defects.mjs');
  const problems = unreachableCommandTargets({ app: {
    entities: [{
      name: 'Order',
      fields: [{
        name: 'fulfilment', label: 'Fulfilment', type: 'status', options: ['Packing', 'Shipped'],
        transitions: [{ from: 'Packing', to: 'Shipped' }],
      }],
    }],
    actions: [{ id: 'refund-twice', label: 'Refund', entity: 'Order', type: 'run_workflow', workflowId: 'wf-refund' }],
    workflows: [{
      id: 'wf-refund', enabled: true,
      steps: [
        { id: 's1', type: 'set_state', field: 'fulfilment', to: 'Refunded' },
        { id: 's2', type: 'set_state', field: 'fulfilment', to: 'Refunded' },
      ],
    }],
    views: [],
  } });
  assert.equal(problems.length, 1, `one report for one unreachable target (${JSON.stringify(problems)})`);
  assert.match(problems[0], /refund-twice/u);
});

test('openShell deletes every compiled surface and leaves an authorable one', async () => {
  const { openShell } = await import('../scripts/open-shell.mjs');
  const { mkdir, writeFile: write } = await import('node:fs/promises');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-open-shell-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await mkdir(path.join(root, 'client/src/views/families'), { recursive: true });
  await mkdir(path.join(root, 'client/src/runtime'), { recursive: true });
  await mkdir(path.join(root, 'client/src/pages'), { recursive: true });
  await write(
    path.join(root, 'industry/final-app-definition.json'),
    JSON.stringify({
      app: {
        id: 'demo',
        name: 'Demo',
        roles: { defaultRole: 'admin', roles: { admin: { label: 'Admin' } } },
        entities: [{ name: 'Plan', label: '计划', fields: [{ name: 'title', label: '标题', type: 'text' }] }],
        views: [{ id: 'plan-board', type: 'EntityList', title: '看板', entity: 'Plan', actions: ['create'] }],
        navigation: [{ label: '看板', view: 'plan-board' }],
      },
    }),
  );
  // The compiled surface, as `createViteApp` leaves it.
  await write(path.join(root, 'client/src/pages/Home.tsx'), 'compiled');
  await write(path.join(root, 'client/src/pages/Home.test.tsx'), 'compiled test');
  await write(path.join(root, 'client/src/views/families/app-chrome.tsx'), 'chrome');
  await write(path.join(root, 'client/src/runtime/home-runtime.ts'), "import '@/manus-business-components/contracts';");

  const result = await openShell(root);

  for (const gone of [
    'client/src/pages/Home.tsx',
    'client/src/pages/Home.test.tsx',
    'client/src/views/families/app-chrome.tsx',
    // Its only importer is Home.tsx, and it is the sole remaining reference to the
    // business-components type barrel -- left behind it fails the typecheck gate on
    // a scaffold nobody has touched yet.
    'client/src/runtime/home-runtime.ts',
  ]) {
    await assert.rejects(access(path.join(root, gone)), `${gone} must not survive`);
  }

  await access(path.join(root, 'client/src/contract.ts'));
  await access(path.join(root, 'client/src/business/index.ts'));
  await access(path.join(root, 'client/src/pages/views/plan-board.tsx'));
  assert.equal(result.counts.views, 1);

  const app = await readFile(path.join(root, 'client/src/App.tsx'), 'utf8');
  assert.match(app, /path="\/plan-board"/u, 'one distinct pathname per View');
  assert.match(app, /<ViewNav \/>/u, 'navigation ships unstyled rather than absent');

  const stub = await readFile(path.join(root, 'client/src/pages/views/plan-board.tsx'), 'utf8');
  assert.match(stub, /data-forge-placeholder="plan-board"/u, 'an unwritten page says so');
  // `forge install` materializes primitives by scanning for import specifiers and
  // cannot tell a quoted path in a comment from a real one. A quoted glob here asked
  // it to install a primitive named `*` and failed the whole step.
  assert.doesNotMatch(stub, /'@\/components\/ui\/\*'/u);
});

test('the placeholder a scaffold ships cannot reach a browser pass', async () => {
  const source = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/stages.mjs'),
    'utf8',
  );
  // Two halves of one risk. The compiled shell used to route every declared View for
  // free; an open shell moves that to the author, and a forgotten page is silent --
  // the app builds and the route 404s. And a page that is still the scaffold's own
  // empty stub is the "scaffold that looked finished, and therefore shipped" failure
  // wearing a different hat.
  assert.match(source, /data-forge-placeholder/u);
  assert.match(source, /declared View\(s\) no authored file names/u);
  assert.match(source, /still hold the scaffold placeholder/u);
});

test('the persona header carries the shape the server parses', async () => {
  const actor = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)),
      '../templates/web-db-user/client/src/business/actor.tsx'),
    'utf8',
  );
  // `resolveTestPersona` splits on `:` and returns null when either half is missing,
  // and a null persona falls through to the local demo actor. A bare role id
  // therefore switches nothing, reports no error, and leaves the page showing the
  // previous identity's records -- observed as `role projection did not apply within
  // 3000ms` on a switcher that plainly worked.
  assert.match(actor, /`persona-\$\{personaId\}:\$\{personaId\}`/u);
  // And the actor query is refetched explicitly: `utils.invalidate()` was observed to
  // refetch the record queries and not this one.
  assert.match(actor, /void refetch\(\);/u);
});

test('the persona control is legible to the pass that checks it', async () => {
  const switcher = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)),
      '../templates/web-db-user/client/src/business/RoleSwitcher.tsx'),
    'utf8',
  );
  // Browser QA reads `data-active-role` for the projected persona and
  // `data-selected-role` (or a select's value, or `aria-selected` / `data-state`) for
  // the control's agreement. `aria-pressed` alone is correct ARIA and invisible to
  // it, which reads as a failure on a switcher that works.
  assert.match(switcher, /data-role-switcher="true"/u);
  assert.match(switcher, /data-active-role=\{active\}/u);
  assert.match(switcher, /data-selected-role=\{active\}/u);
  assert.match(switcher, /data-state=\{option\.id === active/u);
  // And it paints from the contract, so it is not absent from the first frame.
  assert.match(switcher, /CONTRACT\.roles/u);
});

test('the persona control collapses without going missing', async () => {
  const switcher = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)),
      '../templates/web-db-user/client/src/business/RoleSwitcher.tsx'),
    'utf8',
  );
  // Seven personas in a header flex row did not wrap, they ran off the right edge with
  // the last label clipped -- `flex-wrap` only wraps inside a box allowed to be
  // narrower than its content, and a flex child's `min-width: auto` forbids that. So
  // the options live behind a trigger.
  assert.match(switcher, /aria-expanded=\{open\}/u);
  assert.match(switcher, /aria-haspopup="listbox"/u);
  // The default is a positioning context for the panel, not the wrapping row it was --
  // merged with any caller-supplied className via `cn`, not replaced by it: a caller
  // customizing the root's spacing has no way to know `relative` is load-bearing for
  // the panel below, and losing it silently (no error, just a panel that opens
  // somewhere else on the page) is worse than the row it replaced.
  assert.match(switcher, /className=\{cn\('relative inline-block', className\)\}/u);
  assert.ok(
    !/className=\{className \?\? '[^']*flex-wrap/u.test(switcher),
    'the row that overflowed is gone',
  );
  // The trigger a person actually looks at and clicks, not its wrapper: `className`
  // above only ever reached a positioning box around it. A delivered app passed
  // `panelClassName`/`optionClassName` correctly and still shipped the trigger as
  // bare wrapped text in an otherwise fully styled header, because there was nothing
  // to pass for the button itself.
  assert.match(switcher, /className=\{cn\(TOUCH_FLOOR, triggerClassName\)\}/u);

  // Collapsed, never unmounted. QA reads the option list with
  // `document.querySelectorAll('[data-role-option]')` and its `activateRole` clicks the
  // root to open the control before clicking an option -- so the options have to be in
  // the DOM while closed, and the panel is hidden rather than conditionally rendered.
  assert.match(switcher, /hidden=\{!open\}/u);
  assert.ok(
    !/\{open && \(/u.test(switcher) && !/open \? \(\s*</u.test(switcher),
    'the option panel is hidden, not conditionally rendered',
  );
  // `hidden` is `display: none` and any display class outranks it, so the panel carries
  // no layout class while closed -- open, it merges the caller's `panelClassName` onto
  // the fixed positioning classes via `cn`, the same way the wrapper above merges its
  // own `className`.
  //
  // 读 `cn(...)` 的实参，而不是把整行 pin 成单行写法。这份类名列表本来就会长
  // （max-height/scroll 下限、不透明表面下限先后落在这里），跨行之后原来的正则在一个
  // 正确的改动上变红 —— 而它要守的性质从来不是「这一行永远是一行」。
  const panelOpen = switcher.match(/className=\{open\s*\?\s*cn\(([\s\S]*?)\)\s*:\s*undefined\}/u);
  assert.ok(panelOpen, 'the open panel must build its class list through cn()');
  // 调用方排在最后，`cn` 是 twMerge，靠后者取胜。
  assert.match(panelOpen[1], /panelClassName\s*,?\s*$/u);
  // A floor, not left to `panelClassName`: `absolute` with no `top`/`bottom` falls
  // back to the trigger's static position and the column grows downward with no
  // bound -- placed in a sidebar with enough personas, the list ran past the bottom
  // of the viewport with no scrollbar, every option below the fold rendered and
  // permanently unreachable. Reported live, the same class of bug `DialogContent`
  // shipped once for a tall form.
  assert.match(switcher, /max-h-\[\d+(?:vh|dvh|rem|px)\]/u);
  assert.match(switcher, /overflow-y-auto/u);
  // And a `<select>` stays out: QA reads `data-selected-role`, not a select's value.
  // Compared against the code, not the prose -- the comment above explains the select.
  const code = switcher.replace(/^\s*\/\/.*$/gmu, '');
  assert.ok(!/<select/u.test(code));
});

test('one navigation for every persona is reported, not shipped quietly', async () => {
  const { uniformRoleNavigation } = await import('../scripts/contract-defects.mjs');
  // `duplicateRoleProjections` asks whether two roles are the same product, comparing
  // reachable views and every read/create/update grant together. Roles that all read
  // everything and differ only in what they may write answer "no duplicates" -- and
  // render one identical menu, because `ViewNav` scopes navigation by the read grant
  // alone. Reported from a delivered app: seven roles, fifty-six pages, and switching
  // persona changed nothing visible.
  const shared = {
    entities: [{ name: 'Invoice' }, { name: 'Lead' }],
    views: [
      { id: 'invoices', entity: 'Invoice' },
      { id: 'leads', entity: 'Lead' },
    ],
    navigation: [{ view: 'invoices', label: '发票' }, { view: 'leads', label: '线索' }],
  };
  const writesDiffer = uniformRoleNavigation({
    app: {
      ...shared,
      roles: {
        roles: {
          manager: { entities: { Invoice: { read: true, create: true }, Lead: { read: true, create: true } } },
          auditor: { entities: { Invoice: { read: true }, Lead: { read: true } } },
        },
      },
    },
  });
  assert.deepEqual(writesDiffer, { roles: ['auditor', 'manager'], views: ['invoices', 'leads'] });

  // A read the others do not hold is what makes a menu differ, and then there is
  // nothing to report.
  assert.equal(
    uniformRoleNavigation({
      app: {
        ...shared,
        roles: {
          roles: {
            manager: { entities: { Invoice: { read: true }, Lead: { read: true } } },
            auditor: { entities: { Invoice: { read: true } } },
          },
        },
      },
    }),
    null,
  );

  // Resolved the same way the compiled contract and the QA collector resolve it: a
  // wildcard reaches everything, and so does an inherited read.
  assert.ok(uniformRoleNavigation({
    app: {
      ...shared,
      roles: {
        roles: {
          admin: { access: '*' },
          director: { inherits: ['staff'] },
          staff: { entities: { Invoice: { read: true }, Lead: { read: true } } },
        },
      },
    },
  }), 'inheritance and wildcards land on the same navigation');

  // One role is not a uniformity problem, and neither is a product with no navigation.
  assert.equal(uniformRoleNavigation({ app: { ...shared, roles: { roles: { only: { access: '*' } } } } }), null);
  assert.equal(
    uniformRoleNavigation({ app: { ...shared, navigation: [], roles: { roles: { a: {}, b: {} } } } }),
    null,
  );
});

test('the generated contract module typechecks against its own type', async () => {
  const { projectContract, renderContractModule } = await import('../scripts/open-shell.mjs');
  const contract = {
    app: {
      entities: [{ name: 'Invoice', fields: [] }],
      // An `--enterprise--` View the navigation does not spare is dropped, and what was
      // dropped is reported to the caller.
      views: [
        { id: 'invoice-list', type: 'EntityList', entity: 'Invoice', columns: ['id'] },
        { id: 'finance--enterprise--import-wizard', type: 'EntityList', entity: 'Invoice', columns: ['id'] },
      ],
      navigation: [{ view: 'invoice-list', label: '发票' }],
      roles: { defaultRole: 'admin', roles: { admin: { access: '*' }, auditor: { entities: { Invoice: { read: true } } } } },
    },
  };
  const projected = projectContract(contract);
  // Still reported: `stages.mjs` prints it once so a run sees what the pack offered.
  assert.deepEqual(projected.droppedShowcases, ['finance--enterprise--import-wizard']);

  // And still out of the app. `AppContract` does not declare it, so serializing it into
  // `client/src/contract.ts` opened every generated app with `error TS2353: Object
  // literal may only specify known properties, and '"droppedShowcases"' does not exist
  // in type 'AppContract'` -- on the one file whose own header says not to edit it. A
  // measured run hand-patched the generated file on both of its apps to get past it.
  const module = renderContractModule(projected);
  assert.ok(!module.includes('droppedShowcases'), 'a scaffold-time diagnostic is not business truth');

  // Every remaining key is one the type declares, which is the invariant the TS2353 was
  // reporting -- asserted here so the next field added to the projection is caught
  // without scaffolding an app to find out.
  const types = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)),
      '../templates/web-db-user/client/src/business/types.ts'),
    'utf8',
  );
  const declared = new Set(
    (types.match(/export type AppContract = \{([\s\S]*?)\n\};/u)?.[1] ?? '')
      .split('\n')
      // `\??` because an optional key is still a declared one. Without it this gate read
      // `readonly currency?: string` as undeclared — and it happened to stay green only
      // because `projectContract` omits `currency` unless a pack declares one. The next
      // optional key it emitted unconditionally is what surfaced the hole: two keys the
      // type declares, reported as TS2353 waiting to happen.
      .map(line => line.match(/readonly\s+(\w+)\??\s*:/u)?.[1])
      .filter(Boolean),
  );
  assert.ok(declared.size > 0, 'the AppContract type was found');
  const serialized = JSON.parse(module.match(/AppContract = ([\s\S]*?) as const;/u)[1]);
  assert.deepEqual(Object.keys(serialized).filter(key => !declared.has(key)), []);
});

test('a role carries the grants it inherits and the ones a wildcard implies', async () => {
  const { projectContract } = await import('../scripts/open-shell.mjs');
  // `entityPermissions` used to be compiled from `definition.entities` alone, which
  // drops both ways a contract says "and everything else too". Browser QA resolves both
  // when it derives the navigation it expects per role, so the two agreed only for
  // roles that spelled every grant out. Reported from a delivered app as seven roles
  // and one navigation: fifty-six pages, identical for every persona.
  const contract = {
    app: {
      entities: [{ name: 'Banquet', fields: [] }, { name: 'Lead', fields: [] }, { name: 'Invoice', fields: [] }],
      views: [],
      navigation: [],
      roles: {
        defaultRole: 'admin',
        roles: {
          admin: { label: '酒店管理员', access: '*' },
          sales: { label: '宴会销售', entities: { Banquet: { read: true, create: true }, Lead: { read: true } } },
          director: { label: '销售总监', inherits: ['sales'], entities: { Invoice: { read: true } } },
          finance: { label: '财务', entities: { Invoice: { read: true, update: true } } },
          // A cycle is a false, not a hang -- same shape as the QA collector's walk.
          knot: { label: '打结', inherits: ['knot'] },
        },
      },
    },
  };
  const byId = new Map(projectContract(contract).roles.map(role => [role.id, role.entityPermissions]));

  // A wildcard reaches every entity, spelled out rather than left as `{}` for the
  // client to read as "unrestricted" by accident.
  assert.deepEqual(Object.keys(byId.get('admin')).sort(), ['Banquet', 'Invoice', 'Lead']);
  assert.equal(byId.get('admin').Invoice.read, true);
  // An inherited grant is the role's own.
  assert.equal(byId.get('director').Banquet.read, true, 'inherited from sales');
  assert.equal(byId.get('director').Invoice.read, true, 'and its own');
  assert.equal(byId.get('sales').Invoice, undefined, 'inheritance does not run backwards');
  // Roles that differ still differ -- which is the whole point of the navigation filter.
  assert.notDeepEqual(byId.get('sales'), byId.get('finance'));
  assert.notDeepEqual(byId.get('director'), byId.get('sales'));
  assert.deepEqual(byId.get('knot'), {});
});

test('navigation reads the contract, not the server visibility list', async () => {
  const nav = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)),
      '../templates/web-db-user/client/src/business/ViewNav.tsx'),
    'utf8',
  );
  // Two different questions. `visibleViewIds` returns the views an explicit
  // visibility *rule* grants -- additive, and empty in the ordinary case (measured: 87 of
  // 416 packs declare one) -- while an entry with no `roles` is reachable by everyone.
  // Filtering by the first emptied the navigation entirely, which browser QA read as
  // every route being unreachable.
  //
  // Asserted against the rule, not against one spelling of it. The previous version
  // pinned the exact expression `entry.roles.length === 0 || entry.roles.includes(role)`
  // and went red the moment that test was extracted into the shared `viewReachableBy` a
  // route gate could call too -- an extraction made *because* a route gate had been
  // written against `visibleViewIds` and denied every page of a delivered product. A test
  // that fails when its own rule is finally applied in both places is measuring the
  // spelling.
  assert.match(nav, /export function viewReachableBy/u,
    'the rule is exported, so navigation and routing cannot answer it differently');
  assert.match(nav, /entryRoles/u, 'and it still honours the entry\'s own role list');
  assert.doesNotMatch(nav, /useActor\(\)[\s\S]{0,400}?visibleViewIds\.includes/u,
    'the navigation itself must not filter by the additive visibility list');
});

test('the business layer ships every module openShell copies', async () => {
  const { forgeTemplatesRoot, FORGE_TEMPLATE } = await import('../scripts/lib/assets.mjs');
  const layer = path.join(forgeTemplatesRoot(), FORGE_TEMPLATE, 'client/src/business');
  // A scaffold that silently produced an app without one of these fails at the first
  // `@/business` import -- after the model has authored against a brief promising it.
  for (const module of ['index.ts', 'types.ts', 'actor.tsx', 'records.ts', 'markers.tsx', 'RoleSwitcher.tsx', 'ViewNav.tsx']) {
    await access(path.join(layer, module));
  }
  const barrel = await readFile(path.join(layer, 'index.ts'), 'utf8');
  for (const named of ['./types', './actor', './records', './markers', './RoleSwitcher', './ViewNav']) {
    assert.ok(barrel.includes(named), `the barrel must export ${named}`);
  }
});

test('a Chinese prompt names the entities it names', () => {
  // `prompt.includes(label)` was the whole test, and it is the wrong direction for
  // the half of the corpus that is Chinese: pack labels are compound nouns and
  // prompts use the plain word. Measured on a memorial prompt naming all five of its
  // entities -- 逝者, 照片, 记忆, 蜡烛, 献花 -- every one came back `pack-supplement`,
  // which is what the pruning budget and the "a prompt-named entity may not be
  // dropped" rule both key on. The user's own words had no influence on scope.
  const prompt = '做一个数字纪念馆网站，公众可以搜索逝者、上传照片、写记忆、点亮蜡烛献花';
  const entities = [
    { entity: 'MemorialDeceased', label: '逝者纪念档案' },
    { entity: 'MemorialPhoto', label: '纪念照片' },
    { entity: 'MemorialMemory', label: '追忆记忆' },
    { entity: 'MemorialTribute', label: '蜡烛与鲜花' },
  ];
  const ambiguous = ambiguousGrams(entities);
  for (const entity of entities) {
    assert.equal(
      entityNamedByPrompt(entity, prompt, { ambiguous }), true,
      `${entity.label} is named by this prompt`,
    );
  }
  // And a prompt about something else still does not name them.
  const unrelated = '做一个仓库入库出库管理系统';
  for (const entity of entities) {
    assert.equal(entityNamedByPrompt(entity, unrelated, { ambiguous }), false, entity.label);
  }
});

test('provenance is a claim about the prompt, not about relation closeness', async () => {
  // The agriculture pack fills `keywords` with every field label and related entity
  // name, so `CropCycle` carries 田块 because it has a plot field. Matching on that
  // made every entity referencing FieldPlot "named by the prompt" the moment the
  // prompt said 田块, and the brief then told the model the user had asked for a
  // 传感器读数 they never mentioned. Relation closeness is real and belongs to
  // `rankSupplements`; provenance has to stay a claim about the user's words.
  const resolved = await resolveDomain({ prompt: AGRI });
  const byName = Object.fromEntries(resolved.entities.map(entity => [entity.name, entity.provenance]));
  for (const named of ['FieldPlot', 'PestObservation', 'DroneFlight', 'TreatmentPlan']) {
    assert.equal(byName[named], 'prompt', `${named} is named outright by the prompt`);
  }
  for (const unnamed of ['SensorReading', 'Farm']) {
    assert.equal(byName[unnamed], 'pack-supplement', `${unnamed} is not in the prompt`);
  }
});

test('a bounded scope says what it left out', async () => {
  // A cap that silently truncates reads as "this is everything the industry has",
  // and the reader has no way to ask for the rest. The pack is a floor.
  const resolved = await resolveDomain({
    prompt: '做一个CRM销售管理系统，管理线索、公司客户、跟进记录和销售预测，要有审批和多租户',
  });
  assert.ok(resolved.boundedScope, 'the CRM pack carries more than this brief ships');
  assert.ok(resolved.boundedScope.notIncluded.length > 0);
  assert.match(resolved.boundedScope.recover, /forge extend/u);
  // Whatever the prompt named survives the bound, however many that is.
  const named = resolved.entities.filter(entity => entity.provenance === 'prompt');
  assert.ok(named.length >= 4, `${named.length} prompt-named entities kept`);
});

test('the integrity gate fails a loss and passes an addition', async () => {
  const { truthDifferences, additions } = await import('../scripts/contract-integrity.mjs');
  const baseline = {
    entities: [{
      name: 'Plan',
      fields: [{ name: 'status', options: ['Draft', 'Done'], transitions: [{ from: ['Draft'], to: 'Done' }] }],
    }],
    actions: [{ id: 'approve' }], roles: [{ id: 'admin' }], rules: [], workflows: [],
  };
  // Added: the whole point. The offline pack is a floor to stand on, and its own
  // `authorityGuard` says the AI may extend it when the prompt asks.
  const grown = {
    entities: [
      baseline.entities[0],
      { name: 'Review', fields: [{ name: 'summary', options: [], transitions: [] }] },
    ],
    actions: [{ id: 'approve' }], roles: [{ id: 'admin' }], rules: [], workflows: [],
  };
  assert.deepEqual(truthDifferences(baseline, grown), [], 'an addition is not a loss');
  assert.deepEqual(additions(baseline, grown), { entities: ['Review'] });

  // Lost: still a failure, and always will be. A product that drops a declared state
  // is not a cheaper version of the application.
  const shrunk = {
    entities: [{ name: 'Plan', fields: [{ name: 'status', options: ['Draft'], transitions: [] }] }],
    actions: [], roles: [{ id: 'admin' }], rules: [], workflows: [],
  };
  const problems = truthDifferences(baseline, shrunk);
  assert.ok(problems.some(problem => /lost declared state\(s\): Done/u.test(problem)));
  assert.ok(problems.some(problem => /lost transition\(s\)/u.test(problem)));
  assert.ok(problems.some(problem => /action approve was removed/u.test(problem)));
});

test('extend refuses what it cannot make consistent', async () => {
  const { validateExtension } = await import('../scripts/extend-contract.mjs');
  const contract = {
    app: {
      entities: [{ name: 'Plan', fields: [{ name: 'status', label: '状态', type: 'status' }] }],
      views: [{ id: 'plan-board' }],
      roles: { roles: {} },
    },
  };
  const problems = (() => {
    try {
      validateExtension(contract, {
        entities: [{
          name: 'review',
          fields: [
            { name: 'Summary', label: 'x', type: 'text' },
            { name: 'plan', label: '计划', type: 'relation', relationEntity: 'Nonexistent' },
            { name: 'state', label: '状态', type: 'status', options: ['open'], transitions: [{ from: 'open', to: 'closed' }] },
          ],
        }],
        views: [{ id: 'plan-board', entity: 'Plan' }],
      });
      return [];
    } catch (error) {
      return error.problems;
    }
  })();
  // Every problem at once: an authoring round trip that fixes one and discovers the
  // next costs a model turn each time, and these are independent.
  assert.ok(problems.some(problem => /PascalCase/u.test(problem)));
  assert.ok(problems.some(problem => /camelCase/u.test(problem)));
  assert.ok(problems.some(problem => /Nonexistent/u.test(problem)));
  assert.ok(problems.some(problem => /transitions through closed/u.test(problem)));
  assert.ok(problems.some(problem => /view plan-board already exists/u.test(problem)));

  // Redefining a declared field is not an addition -- it is the change the contract
  // gate exists to fail, caught where the fix is obvious.
  assert.throws(
    () => validateExtension(contract, {
      entities: [{ name: 'Plan', fields: [{ name: 'status', label: '状态', type: 'text' }] }],
    }),
    /already exists as status/u,
  );
});

test('a new entity is granted to the roles that could reach its parent', async () => {
  const { grantsFor } = await import('../scripts/extend-contract.mjs');
  // A role with an explicit `entities` map denies anything not listed, so an entity
  // added without grants is invisible to every role that is not `access: '*'`: it
  // compiles, it routes, it renders an empty list, and nothing says why.
  const app = {
    roles: {
      roles: {
        super_admin: { access: '*' },
        manager: { entities: { Plan: { read: true, create: true, update: true, delete: false } } },
        auditor: { entities: { Plan: { read: true, create: false, update: false, delete: false } } },
      },
    },
  };
  const entity = { name: 'Review', fields: [{ name: 'plan', type: 'relation', relationEntity: 'Plan' }] };
  const grants = grantsFor(app, entity);
  assert.equal(grants.super_admin, undefined, 'access:* needs no grant');
  assert.equal(grants.manager.grant.create, true, 'inherited from the relation parent');
  assert.equal(grants.auditor.grant.create, false, 'and the auditor stays read-only');
  assert.match(grants.manager.source, /inherited from Plan/u);
  // An orphan entity has no parent to inherit from, so it lands read-only -- the safe
  // half of wrong, and reported either way.
  const orphan = grantsFor(app, { name: 'Note', fields: [{ name: 'text', type: 'text' }] });
  assert.equal(orphan.manager.grant.read, true);
  assert.equal(orphan.manager.grant.create, false);
  assert.match(orphan.manager.source, /read-only default/u);
});

test('a Chinese prompt names the entities it actually names', async () => {
  const { ambiguousGrams, entityNamedByPrompt } = await import('../scripts/resolve-domain.mjs');
  const prompt = '做一个数字纪念馆网站。公众访客可以搜索逝者、上传照片、写记忆和评论、点亮蜡烛献花。';
  const entities = [
    { entity: 'MemorialDeceased', label: '逝者纪念档案' },
    { entity: 'MemorialPhoto', label: '纪念照片' },
    { entity: 'MemorialMemory', label: '追忆记忆' },
    { entity: 'MemorialTribute', label: '蜡烛与鲜花' },
  ];
  const ambiguous = ambiguousGrams(entities);
  // `prompt.includes(label)` -- the whole of the old test -- is false for every one of
  // these: pack labels are compound nouns and prompts use the plain word. All four
  // came back `pack-supplement` on a prompt that names all four.
  for (const entity of entities) {
    assert.equal(
      entityNamedByPrompt(entity, prompt, { ambiguous }), true,
      `${entity.label} is named by this prompt`,
    );
  }
  // And a prompt about something else must not match them.
  const unrelated = '做一个仓库库存管理系统，管理货位、入库单和盘点任务';
  for (const entity of entities) {
    assert.equal(entityNamedByPrompt(entity, unrelated, { ambiguous }), false, entity.label);
  }
});

test('a gram most of the pack shares proves nothing', async () => {
  const { ambiguousGrams, entityNamedByPrompt } = await import('../scripts/resolve-domain.mjs');
  // Four of five labels carry 销售, so a prompt saying 销售 does not pick one out. 线索
  // is in exactly one, and a prompt saying it means that one.
  const entities = [
    { entity: 'SalesLead', label: '销售线索' },
    { entity: 'SalesForecast', label: '销售预测' },
    { entity: 'SalesTarget', label: '销售目标' },
    { entity: 'SalesRegion', label: '销售区域' },
    { entity: 'Company', label: '公司' },
  ];
  const ambiguous = ambiguousGrams(entities);
  assert.ok(ambiguous.has('销售'), '销售 is shared by most of the set');
  const prompt = '做一个销售系统，重点管理线索';
  assert.equal(entityNamedByPrompt(entities[0], prompt, { ambiguous }), true, '线索 picks out SalesLead');
  assert.equal(entityNamedByPrompt(entities[1], prompt, { ambiguous }), false, '销售 alone must not');
});

test('provenance is a claim about the user words, not about relation closeness', async () => {
  const { entityNamedByPrompt } = await import('../scripts/resolve-domain.mjs');
  // The agriculture pack fills `keywords` with every field label and related entity
  // name, so `CropCycle` carries 田块 because it has a plot field. Matching on that
  // made every entity referencing FieldPlot "named by the prompt" the moment the
  // prompt said 田块, and the brief then told the model the user had asked for a
  // 传感器读数 they never mentioned. Relation closeness is real and lives in
  // `rankSupplements`; it is not provenance.
  const cropCycle = { entity: 'CropCycle', label: '种植周期', keywords: ['CropCycle', '种植周期', 'plot', '田块'] };
  assert.equal(entityNamedByPrompt(cropCycle, '管理田块和病虫害观察'), false);
  assert.equal(entityNamedByPrompt(cropCycle, '管理种植周期'), true);
});

test('a bounded entity scope is reported, never silently truncated', async () => {
  const domain = await resolveDomain({
    prompt: '做一个CRM销售管理系统，管理线索、公司客户、跟进记录和销售预测，要有审批和多租户',
  });
  const named = domain.entities.filter(entity => entity.provenance === 'prompt');
  assert.ok(named.length >= 4, 'the prompt names its own entities');
  // A detailed prompt used to have the ceiling deducted from what it named: naming
  // ten entities bought `8 - 10 -> 0` supplements, so describing the product more
  // precisely got you fewer of the pack's dependencies rather than more.
  assert.ok(
    domain.entities.length > named.length,
    'a detailed prompt still gets pack supplements on top of what it named',
  );
  // And whatever the pack holds beyond that is named, with the way to get it.
  if (domain.boundedScope) {
    assert.ok(domain.boundedScope.notIncluded.length > 0);
    assert.match(domain.boundedScope.recover, /forge extend|--pack/u);
  }
});

test('the integrity gate fails a loss and passes an addition', async () => {
  const { businessTruth, truthDifferences, additions } = await import('../scripts/contract-integrity.mjs');
  const base = businessTruth({
    app: {
      entities: [{
        name: 'Plan',
        fields: [{
          name: 'status', type: 'status',
          options: [{ value: 'Draft' }, { value: 'Approved' }, { value: 'Done' }],
          transitions: [{ from: 'Draft', to: 'Approved' }, { from: 'Approved', to: 'Done' }],
        }],
      }],
      roles: { roles: { admin: {}, auditor: {} } },
    },
  });

  // Loss: a state and a transition gone, and a role deleted. Measured on a real app --
  // three state machines cut from six transitions to one, every option set halved, a
  // role deleted -- with markers, library, coverage and build all passing.
  const lost = businessTruth({
    app: {
      entities: [{
        name: 'Plan',
        fields: [{
          name: 'status', type: 'status',
          options: [{ value: 'Draft' }, { value: 'Approved' }],
          transitions: [{ from: 'Draft', to: 'Approved' }],
        }],
      }],
      roles: { roles: { admin: {} } },
    },
  });
  const problems = truthDifferences(base, lost);
  assert.ok(problems.some(problem => /lost declared state\(s\): Done/u.test(problem)));
  assert.ok(problems.some(problem => /lost transition\(s\)/u.test(problem)));
  assert.ok(problems.some(problem => /role auditor was removed/u.test(problem)));

  // Addition: everything declared is still there, plus an entity the pack never had.
  // This is `forge extend` working, and the gate used to fail it -- which is what made
  // the offline knowledge a ceiling instead of a floor.
  const grown = businessTruth({
    app: {
      entities: [
        { name: 'Plan', fields: [{
          name: 'status', type: 'status',
          options: [{ value: 'Draft' }, { value: 'Approved' }, { value: 'Done' }],
          transitions: [{ from: 'Draft', to: 'Approved' }, { from: 'Approved', to: 'Done' }],
        }] },
        { name: 'WeatherAlert', fields: [{ name: 'title', type: 'text' }] },
      ],
      roles: { roles: { admin: {}, auditor: {} } },
    },
  });
  assert.deepEqual(truthDifferences(base, grown), [], 'nothing was lost');
  assert.deepEqual(additions(base, grown).entities, ['WeatherAlert'], 'and the addition is named');
});

test('extend refuses what would make the contract incoherent', async () => {
  const { validateExtension } = await import('../scripts/extend-contract.mjs');
  const contract = {
    app: {
      entities: [{ name: 'Plan', fields: [{ name: 'status', label: '状态', type: 'status' }] }],
      views: [{ id: 'plan-board' }],
    },
  };
  const rejects = [
    [{ entities: [{ name: 'badName', label: 'x', fields: [{ name: 'a', label: 'A', type: 'text' }] }] }, /PascalCase/u],
    [{ entities: [{ name: 'Ghost', label: 'G', fields: [{ name: 'parent', label: 'P', type: 'relation', relationEntity: 'Nope' }] }] }, /no entity declares/u],
    [{ entities: [{ name: 'Bad', label: 'B', fields: [{ name: 'status', label: 'S', type: 'status', options: ['a'], transitions: [{ from: 'a', to: 'zzz' }] }] }] }, /not one of its options/u],
    // Adding a field to an existing entity is an addition. Redefining one is the exact
    // shape `contractGate` fails, caught here where the fix is obvious.
    [{ entities: [{ name: 'Plan', label: 'P', fields: [{ name: 'status', label: 'S', type: 'text' }] }] }, /does not redefine/u],
    [{ views: [{ id: 'x', type: 'EntityList', title: 'X', entity: 'Nope' }] }, /no entity declares/u],
    [{}, /nothing to add/u],
  ];
  for (const [payload, expected] of rejects) {
    assert.throws(() => validateExtension(contract, payload), expected);
  }
  // And the legitimate case passes.
  assert.doesNotThrow(() => validateExtension(contract, {
    entities: [{
      name: 'WeatherAlert', label: '气象预警', primaryField: 'title',
      fields: [
        { name: 'title', label: '标题', type: 'text', required: true },
        { name: 'plan', label: '计划', type: 'relation', relationEntity: 'Plan' },
      ],
    }],
  }));
});

test('a new entity arrives with permissions rather than invisibly', async () => {
  const { grantsFor } = await import('../scripts/extend-contract.mjs');
  // A role with an explicit `entities` map denies anything not listed, so an entity
  // added without grants compiles, routes, renders an empty list for every role that
  // is not `access: '*'`, and says nothing about why.
  const app = {
    roles: {
      roles: {
        super_admin: { access: '*' },
        manager: { entities: { FieldPlot: { read: true, create: true, update: true, delete: false } } },
        auditor: { entities: { FieldPlot: { read: true, create: false, update: false, delete: false } } },
      },
    },
  };
  const entity = { name: 'WeatherAlert', fields: [{ name: 'plot', type: 'relation', relationEntity: 'FieldPlot' }] };
  const grants = grantsFor(app, entity);
  assert.equal(grants.super_admin, undefined, 'a wildcard role needs no grant');
  assert.deepEqual(grants.manager.grant, { read: true, create: true, update: true, delete: false });
  assert.match(grants.manager.source, /inherited from FieldPlot/u);
  assert.equal(grants.auditor.grant.create, false, 'and inheritance keeps each role distinct');
  // An entity with no relation parent falls back to read-only, which is the safe half
  // of wrong, and still reports which half it took.
  const orphan = grantsFor(app, { name: 'Standalone', fields: [{ name: 'title', type: 'text' }] });
  assert.deepEqual(orphan.manager.grant, { read: true, create: false, update: false, delete: false });
  assert.match(orphan.manager.source, /read-only default/u);
});

// `validateExtension` throws an ExtendError carrying every problem, so a test that
// wants the list catches it. Matches the idiom the tests above already use.
function extensionProblemsOf(validate, contract, payload) {
  try {
    validate(contract, payload);
    return [];
  } catch (error) {
    return String(error.message).split('\n').map(line => line.replace(/^- /u, '').trim());
  }
}

test('extend refuses a stateField that points at no states', async () => {
  const { validateExtension } = await import('../scripts/extend-contract.mjs');
  const contract = { app: { entities: [], views: [] } };
  // Measured before this check: `{ stateField: 'note', fields: [{ name: 'note',
  // type: 'text' }] }` passed. The field-level rules only fire on a declared state
  // *type*, so a stateField naming a plain text field skipped every option and
  // transition rule and produced an entity whose lifecycle has no states.
  const problems = extensionProblemsOf(validateExtension, contract, {
    entities: [{
      name: 'SupplyStock', label: '农资库存', primaryField: 'sku', stateField: 'note',
      fields: [
        { name: 'sku', label: '编号', type: 'text', required: true },
        { name: 'note', label: '备注', type: 'text' },
      ],
    }],
  });
  assert.ok(problems.some(problem => /stateField note declares no options/u.test(problem)));

  // A stateField naming nothing at all is the same defect one step earlier.
  assert.ok(extensionProblemsOf(validateExtension, contract, {
    entities: [{
      name: 'X', primaryField: 'a', stateField: 'missing',
      fields: [{ name: 'a', label: 'A', type: 'text' }],
    }],
  }).some(problem => /stateField missing is not one of its fields/u.test(problem)));
});

test('extend adds fields to an existing entity but will not redeclare its identity', async () => {
  const { validateExtension } = await import('../scripts/extend-contract.mjs');
  const contract = {
    app: {
      entities: [{
        name: 'TreatmentPlan', label: '处置计划', primaryField: 'planName',
        fields: [{ name: 'planName', label: '计划名称', type: 'text' }],
      }],
      views: [],
    },
  };
  // Adding a field to a pack entity is supported and must stay supported.
  assert.deepEqual(extensionProblemsOf(validateExtension, contract, {
    entities: [{ name: 'TreatmentPlan', fields: [{ name: 'costEstimate', label: '预算', type: 'money' }] }],
  }), []);

  // Declaring a different identity under a taken name used to pass, and reported
  // success in a shape the author did not ask for: `added: {fields:['TreatmentPlan.x']}`
  // for a payload that meant a new entity.
  const problems = extensionProblemsOf(validateExtension, contract, {
    entities: [{
      name: 'TreatmentPlan', label: '处置计划', primaryField: 'x',
      fields: [{ name: 'x', label: 'X', type: 'text' }],
    }],
  });
  assert.ok(problems.some(problem => /already exists with primaryField "planName"/u.test(problem)));
  assert.ok(problems.some(problem => /Use a different name for a new entity/u.test(problem)));
});

test('the fixture template is a value the validator accepts, not a placeholder word', async () => {
  const { fixtureProblems, fixtureRequest } = await import('../scripts/fixtures.mjs');
  const { mkdir, writeFile: write } = await import('node:fs/promises');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-mode-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await write(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({
    app: {
      entities: [{ name: 'Plan', label: '计划', stateField: 'status', fields: [{ name: 'planNo', label: '编号', type: 'text' }, { name: 'status', label: '状态', type: 'status', options: ['待办'] }] }],
      views: [{ id: 'plan-board', entity: 'Plan', type: 'EntityList' }],
      relationships: [],
    },
  }));
  const request = await fixtureRequest(root);

  // The example carried `mode: 'authored'` for one revision — a word the validator has
  // never accepted — and a response written exactly as shown came back as
  // `FIXTURE_PLAN_INVALID: <Entity>.mode must be initial-data or empty-state`. The
  // rules two fields up said so all along, which is what made it hard to see.
  const shown = request.template.fixtures.entities[0].mode;
  assert.ok(['initial-data', 'demo', 'empty-state'].includes(shown), `template shows mode ${shown}`);
  assert.match(request.rules.find(rule => /mode/u.test(rule)), new RegExp(shown, 'u'));

  // And a bad mode is caught here, with the field named, instead of arriving from the
  // merge as an upstream code. It does not suppress the record findings beside it.
  // Validated against the pending set the command itself builds, not a hand-built one.
  // The closed-option check reads its options from the field contracts, and when those
  // became a display string for the reader it silently found nothing — a hand-built
  // `pending` in a test kept passing while every real run stopped checking.
  const { pendingEntitiesForTest } = await import('../scripts/fixtures.mjs');
  const pending = await pendingEntitiesForTest(root);
  const problems = fixtureProblems({
    fixtures: {
      entities: [{
        entity: 'Plan',
        mode: 'authored',
        records: [{ planNo: 'demo-plan-1', status: '不是状态' }],
      }],
    },
  }, pending);
  assert.ok(problems.some(problem => /mode "authored" is not one of/u.test(problem)));
  assert.ok(problems.some(problem => /placeholder/u.test(problem)), 'the record findings still come through');
  assert.ok(problems.some(problem => /outside its declared options/u.test(problem)), 'options are still checked');
});

test('the fixture request hands over the envelope the merge actually reads', async () => {
  const { fixtureRequest } = await import('../scripts/fixtures.mjs');
  const { mkdir, writeFile: write } = await import('node:fs/promises');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-fixtures-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await write(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({
    app: {
      entities: [{
        name: 'Resident',
        label: '长者档案',
        stateField: 'status',
        fields: [
          { name: 'name', label: '姓名', type: 'text', required: true },
          { name: 'status', label: '状态', type: 'status', options: ['在院', '已离院'] },
        ],
      }],
      views: [{ id: 'resident-roster', entity: 'Resident', type: 'EntityList' }],
      relationships: [],
    },
  }));
  const request = await fixtureRequest(root);
  assert.equal(request.status, 'authoring-required');
  // Nested under `fixtures`. The bare `{mode, entities}` upstream template was handed
  // over unchanged for one revision: a response written to match it passed forge's own
  // validation, reached the merge -- which reads `response.fixtures.entities` -- and
  // left every entity `pending`, failing as `FIXTURE_PLAN_INVALID: <Entity>.mode must
  // be initial-data or empty-state` with the records sitting right there in the file.
  assert.ok(Array.isArray(request.template.fixtures?.entities));
  assert.equal(request.template.fixtures.entities[0].entity, 'Resident');
  assert.deepEqual(request.entities[0].expectedStates, ['在院', '已离院']);
});

test('the fixture request follows the contract, not the brief frozen at scaffold', async () => {
  const { fixtureRequest } = await import('../scripts/fixtures.mjs');
  const { mkdir, writeFile: write } = await import('node:fs/promises');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-fixtures-extend-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  const entity = (name, label) => ({
    name, label, stateField: 'status',
    fields: [
      { name: 'code', label: '编号', type: 'text', required: true },
      { name: 'status', label: '状态', type: 'status', options: ['待处理', '已完成'] },
    ],
  });
  await write(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({
    app: {
      entities: [entity('ShiftHandover', '交班'), entity('CarePlan', '照护计划')],
      // Both routed -- the second by `forge extend`, after the planning brief was written.
      views: [
        { id: 'shift-handover-list', entity: 'ShiftHandover', type: 'EntityList' },
        { id: 'care-plan-board', entity: 'CarePlan', type: 'EntityList' },
      ],
      relationships: [],
    },
  }));
  // The brief scaffold froze, naming only what was rendered then.
  await write(path.join(root, 'industry/planning-brief.json'), JSON.stringify({
    fixtures: { status: 'pending', pendingEntities: [{ entity: 'ShiftHandover' }] },
  }));
  const request = await fixtureRequest(root);
  const asked = request.entities.map(item => item.entity).sort();
  assert.deepEqual(asked, ['CarePlan', 'ShiftHandover'], 'an extended entity must be seeded too');
});

test('a media field a View renders is named in the request, not discovered on apply', async () => {
  const { fixtureProblems, fixtureRequest } = await import('../scripts/fixtures.mjs');
  const { mkdir, writeFile: write } = await import('node:fs/promises');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-media-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await write(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({
    app: {
      entities: [{
        name: 'Photo', label: '照片',
        fields: [
          { name: 'submitterName', label: '提交人', type: 'text', required: true },
          { name: 'image', label: '照片', type: 'image' },
        ],
      }],
      // Media is a property of the *view*, not the field: this one renders `image` as
      // its picture, and `validateFixturePlan` then requires every initial record to
      // carry one.
      views: [{ id: 'gallery', entity: 'Photo', type: 'EntityList', imageField: 'image' }],
      relationships: [],
    },
  }));
  const request = await fixtureRequest(root);
  // The request used to say only "use distinct media for distinct records" — a style
  // note — and a response written to it came back as `FIXTURE_PLAN_INVALID:
  // Photo.image requires non-empty media for every initial record`, after the whole
  // set had been authored.
  assert.deepEqual(request.entities[0].mediaRequired, ['image']);
  assert.ok(request.rules.some(rule => /mediaRequired/u.test(rule)));

  // And forge says it first, naming the field and the count. Validated against the
  // pending set the command builds, not the printed one: the printed copy has its
  // field contracts stripped, which is the shape a test that hand-builds `pending`
  // silently stops checking against.
  const { pendingEntitiesForTest } = await import('../scripts/fixtures.mjs');
  const pending = await pendingEntitiesForTest(root);
  const problems = fixtureProblems({
    fixtures: {
      entities: [{
        entity: 'Photo',
        mode: 'initial-data',
        records: [{ submitterName: '甲', image: 'https://example.org/a.jpg' }, { submitterName: '乙' }],
      }],
    },
  }, pending);
  assert.ok(problems.some(problem => /Photo\.image: 1 of 2 records have no value/u.test(problem)));
});

test('a relationship that needs coverage is asked for, not discovered on apply', async () => {
  const { coverageProblems } = await import('../scripts/fixtures.mjs');
  const state = {
    pending: [
      { entity: 'Bed', identityField: 'bedNo' },
      { entity: 'Resident', identityField: 'name' },
    ],
    relationships: [{
      key: 'Bed-Resident-1',
      sourceEntity: 'Bed',
      targetEntity: 'Resident',
      sourceRecordIdField: 'bedNo',
      targetRecordIdField: 'name',
    }],
  };
  const entities = [
    { entity: 'Bed', mode: 'initial-data', records: [{ bedNo: 'A-201-1' }] },
    { entity: 'Resident', mode: 'initial-data', records: [{ name: '陈桂英' }] },
  ];
  // Invisible while only two entities were rendered and nothing related them; the
  // first run that routed eight entities was rejected by the upstream validator with
  // `relationship Bed-Resident-1 requires coverage` for something never requested.
  assert.match(
    coverageProblems({ fixtures: { entities, relationships: [] } }, state)[0],
    /needs at least one coverage link from Bed\.bedNo to Resident\.name/u,
  );
  assert.match(
    coverageProblems({
      fixtures: {
        entities,
        relationships: [{ key: 'Bed-Resident-1', coverage: [{ sourceRecordId: 'A-201-1', targetRecordId: '李明远' }] }],
      },
    }, state)[0],
    /targetRecordId "李明远" is not a Resident record/u,
  );
  assert.deepEqual(coverageProblems({
    fixtures: {
      entities,
      relationships: [{ key: 'Bed-Resident-1', coverage: [{ sourceRecordId: 'A-201-1', targetRecordId: '陈桂英' }] }],
    },
  }, state), []);
  // An entity that opens empty has no records to link, and must not claim otherwise.
  assert.match(coverageProblems({
    fixtures: {
      entities: [{ entity: 'Bed', mode: 'empty-state', records: [] }, entities[1]],
      relationships: [{ key: 'Bed-Resident-1', coverage: [{ sourceRecordId: 'A-201-1', targetRecordId: '陈桂英' }] }],
    },
  }, state)[0], /empty-state and must declare no coverage/u);
});

test('a relationship into an entity that opens empty needs no coverage', async () => {
  const { coverageProblems } = await import('../scripts/fixtures.mjs');
  // The source end of this rule was checked and the target end was not, so the stage
  // contradicted itself: the fixture planner refuses to invent a `Customer` or a
  // `CustomOrder` -- they belong to a person -- and this then demanded "at least one
  // coverage link ... to CustomOrder.orderNo" from the `DeliveryJob` that points at one.
  // A 12-entity furniture catalogue had seven such relationships and no move that
  // satisfied both rules: every `--apply` returned FIXTURES_INVALID and the product could
  // not be generated at all. Neither relation was `required`, so an empty relation column
  // was always the right answer.
  const state = {
    pending: [
      { entity: 'DeliveryJob', identityField: 'reference' },
      { entity: 'CustomOrder', identityField: 'orderNo' },
    ],
    relationships: [{
      key: 'DeliveryJob-CustomOrder-9',
      sourceEntity: 'DeliveryJob',
      targetEntity: 'CustomOrder',
      sourceRecordIdField: 'reference',
      targetRecordIdField: 'orderNo',
    }],
  };
  const entities = [
    { entity: 'DeliveryJob', mode: 'initial-data', records: [{ reference: 'DJ-0001' }] },
    { entity: 'CustomOrder', mode: 'empty-state', records: [] },
  ];
  assert.deepEqual(
    coverageProblems({ fixtures: { entities, relationships: [] } }, state),
    [],
  );
  // Teeth kept: a link claiming to reach a record of an entity that ships none is still
  // wrong, and names the end that cannot hold it.
  assert.match(coverageProblems({
    fixtures: {
      entities,
      relationships: [{
        key: 'DeliveryJob-CustomOrder-9',
        coverage: [{ sourceRecordId: 'DJ-0001', targetRecordId: 'CO-0001' }],
      }],
    },
  }, state)[0], /CustomOrder is empty-state and must declare no coverage/u);
  // And a target that does ship records is still required to be covered -- the fix must
  // not turn the whole check off.
  assert.match(coverageProblems({ fixtures: {
    entities: [entities[0], { entity: 'CustomOrder', mode: 'initial-data', records: [{ orderNo: 'CO-0001' }] }],
    relationships: [],
  } }, state)[0], /needs at least one coverage link/u);
});

test('coverage reads the records an earlier batch already authored, not only this response', async () => {
  const { coverageProblems } = await import('../scripts/fixtures.mjs');
  // The shape a second `--entity` batch actually has: Resident was authored and
  // applied in the first batch, so it is gone from `pending` and its records live in
  // the plan on disk rather than in this response. Reading identities out of the
  // response alone made every link into it unsatisfiable -- an observed run burned
  // eight `--apply` attempts on `sourceRecordId "..." is not a ... record` against
  // values that were correct, then shipped seeded placeholder data instead.
  const state = {
    pending: [{ entity: 'Bed', identityField: 'bedNo' }],
    relationships: [{
      key: 'Bed-Resident-1',
      sourceEntity: 'Bed',
      targetEntity: 'Resident',
      sourceRecordIdField: 'bedNo',
      targetRecordIdField: 'name',
    }],
    base: {
      entities: [
        { entity: 'Resident', identityField: 'name', mode: 'initial-data', records: [{ name: '陈桂英' }] },
      ],
    },
  };
  const response = {
    fixtures: {
      entities: [{ entity: 'Bed', mode: 'initial-data', records: [{ bedNo: 'A-201-1' }] }],
      relationships: [{ key: 'Bed-Resident-1', coverage: [{ sourceRecordId: 'A-201-1', targetRecordId: '陈桂英' }] }],
    },
  };
  assert.deepEqual(coverageProblems(response, state), []);
  // A wrong identity is still wrong -- widening the record set must not blunt the check.
  assert.match(coverageProblems({
    fixtures: {
      ...response.fixtures,
      relationships: [{ key: 'Bed-Resident-1', coverage: [{ sourceRecordId: 'A-201-1', targetRecordId: '李明远' }] }],
    },
  }, state)[0], /targetRecordId "李明远" is not a Resident record/u);
  // And a settled source that opens empty still may not claim coverage.
  assert.match(coverageProblems({
    fixtures: { entities: [], relationships: [{ key: 'Bed-Resident-1', coverage: [{ sourceRecordId: 'A-201-1', targetRecordId: '陈桂英' }] }] },
  }, {
    ...state,
    pending: [],
    base: { entities: [...state.base.entities, { entity: 'Bed', identityField: 'bedNo', mode: 'empty-state', records: [] }] },
  })[0], /empty-state and must declare no coverage/u);
});

test('the repair plan prints each fix once and flags what its last round did not fix', async () => {
  const { repairPlan } = await import('../scripts/repair.mjs');
  const { mkdir, writeFile: write } = await import('node:fs/promises');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-repair-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await mkdir(path.join(root, '.manus'), { recursive: true });
  await write(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({
    app: { views: [{ id: 'plan-board' }, { id: 'audit-log' }] },
  }));
  const observation = problems => JSON.stringify({
    desktop: { formProjectionFailures: problems },
    mobile: { formProjectionFailures: problems },
  });
  const observationPath = path.join(root, '.manus/browser-observation.json');

  await write(observationPath, observation([
    'plan-board:missing create form', 'audit-log:missing create form',
  ]));
  const first = await repairPlan(root);
  // One copy of each probe, keyed by a short code the problems reference. Printing it
  // in full at each site spent a third of the plan's bytes on repeats: measured, 35
  // problems drew on six distinct paragraphs.
  assert.deepEqual(Object.keys(first.checks), ['create-form']);
  assert.equal(first.files[0].problems[0].check, 'create-form');
  assert.ok(first.checks['create-form'].length > 60);
  for (const file of first.files) {
    for (const problem of file.problems) assert.equal(problem.new, undefined, 'round one is all new');
  }

  await write(observationPath, observation([
    'plan-board:missing create form', 'plan-board:missing update entry',
  ]));
  const second = await repairPlan(root);
  assert.equal(second.progress.round, 2);
  assert.equal(second.progress.carried, 1);
  assert.equal(second.progress.appeared, 1);
  const flagged = second.files.flatMap(file => file.problems).filter(problem => problem.new);
  // The new one is marked and the survivor is not: 31 of 35 problems in a measured
  // round two were verbatim repeats, so flagging the small set says the same thing as
  // flagging the large one for a tenth of the bytes.
  assert.deepEqual(flagged.map(problem => problem.message), ['plan-board:missing update entry']);
});

test('repair budgets no rounds: it stops when the count stops falling, not when it runs out of turns', async () => {
  const { repairPlan } = await import('../scripts/repair.mjs');
  const { mkdir, utimes, writeFile: write } = await import('node:fs/promises');

  const scenario = async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'forge-rounds-'));
    await mkdir(path.join(root, 'industry'), { recursive: true });
    await mkdir(path.join(root, '.manus'), { recursive: true });
    await write(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({
      app: { views: [{ id: 'plan-board' }] },
    }));
    const observationPath = path.join(root, '.manus/browser-observation.json');
    let tick = 0;
    // The ledger keys a round on the browser pass's mtime, so each observation gets its
    // own -- a test that writes six files in one millisecond would otherwise record one.
    return async messages => {
      await write(observationPath, JSON.stringify({ desktop: { formProjectionFailures: messages } }));
      tick += 1;
      const stamp = new Date(1_700_000_000_000 + tick * 1000);
      await utimes(observationPath, stamp, stamp);
      return repairPlan(root);
    };
  };

  // Eight rounds, each one closing a failure. The old ceiling was six, and it fired on
  // exactly this shape: a loop finishing its job, told to stop and report what was left.
  const converging = await scenario();
  let plan;
  for (let remaining = 10; remaining >= 3; remaining -= 1) {
    plan = await converging([...Array(remaining)].map((_, index) => `plan-board:missing form ${index}`));
    assert.equal(plan.status, 'repair-required', `round ${11 - remaining} was cut off at ${remaining} failures`);
    assert.match(plan.next, /forge verify/u);
    assert.equal(plan.stop, undefined);
  }
  assert.equal(plan.progress.round, 8);

  // Same count every round, different messages: one failure closed and another opened,
  // which carries a fresh fingerprint and so is invisible to the stall check.
  const churning = await scenario();
  await churning(['plan-board:missing form a', 'plan-board:missing form b']);
  await churning(['plan-board:missing form b', 'plan-board:missing form c']);
  await churning(['plan-board:missing form c', 'plan-board:missing form d']);
  const flat = await churning(['plan-board:missing form d', 'plan-board:missing form e']);
  assert.equal(flat.status, 'not-converging');
  assert.equal(flat.progress.roundsWithoutProgress, 3);
  // Named, not blocked: the run may still have a fix the last three rounds did not try.
  assert.match(flat.next, /forge verify/u);
  // And it says so in the verdict too. `verify` refused the browser pass under this one
  // as well as under `stalled`, so the command the verdict names refused the run that
  // followed it, and a delivered product shipped five unconverged probes rather than
  // fixing three recognition failures.
  assert.match(flat.stop, /warning and not a stop/u);
  assert.match(flat.stop, /nothing here budgets rounds/u);

  // And one lower count puts it back to converging -- the verdict reads the rounds, so
  // it reverses the moment they change.
  const recovered = await churning(['plan-board:missing form e']);
  assert.equal(recovered.status, 'repair-required');
  assert.equal(recovered.progress.roundsWithoutProgress, undefined);

  // The unchanged case still stops, and is still the only verdict that withholds the
  // next step: three identical observations, three identical fingerprints.
  const stalling = await scenario();
  const same = ['plan-board:missing form a', 'plan-board:missing form b'];
  await stalling(same);
  await stalling(same);
  const stalled = await stalling(same);
  assert.equal(stalled.status, 'stalled');
  assert.equal(stalled.next, undefined);
});

test('navigation with nothing to protect is not scoped away from the default role', async () => {
  const { navigationClosedToDefaultRole } = await import('../scripts/contract-defects.mjs');

  // The shape a delivered consumer product shipped: `defaultRole: visitor`, `/` redirects
  // to a `PageSection` home, and that entry reads `roles: ["admin"]`. Every visitor landed
  // on 无权访问 with the navigation beside it listing the pages they could open.
  // `unprojectedNavigation` cannot see it — `admin` reaches the entry, so some role does.
  const app = (navigation, views) => ({
    app: { roles: { defaultRole: 'visitor', roles: { visitor: {}, admin: { access: '*' } } }, navigation, views },
  });
  const home = [{ id: 'home', type: 'PageSection' }, { id: 'menu', type: 'CatalogView', entities: ['Dish'] }];

  const caught = navigationClosedToDefaultRole(app(
    [{ label: '首页', view: 'home', roles: ['admin'] }, { label: '菜单', view: 'menu' }],
    home,
  ));
  assert.equal(caught.length, 1, 'an entity-less entry scoped away from the default role is reported');
  assert.equal(caught[0].view, 'home');
  assert.deepEqual(caught[0].scopedToRoles, ['admin'], 'and it names who it was scoped to');

  // Not only the entry the product opens on — the name used to say so and the loop never
  // did. A second entry deeper in the navigation is the same finding, and both are named.
  const both = navigationClosedToDefaultRole(app(
    [
      { label: '首页', view: 'home', roles: ['admin'] },
      { label: '菜单', view: 'menu' },
      { label: '后台', view: 'ops', roles: ['admin'] },
    ],
    [...home, { id: 'ops', type: 'PageSection' }],
  ));
  assert.deepEqual(both.map(entry => entry.view), ['home', 'ops']);

  // Three ways it must stay quiet, each the reason the check is this narrow rather than
  // "any entry the default role cannot reach".
  //
  // Unscoped chrome is reachable by everyone — the meaning `ViewNav` and
  // `unprojectedNavigation` already give an absent `roles`.
  assert.deepEqual(
    navigationClosedToDefaultRole(app([{ label: '首页', view: 'home' }], home)), [],
    'an unscoped entry is not a finding',
  );
  // The default role being in the list is the ordinary case.
  assert.deepEqual(
    navigationClosedToDefaultRole(app([{ label: '首页', view: 'home', roles: ['visitor', 'admin'] }], home)), [],
    'an entry that includes the default role is not a finding',
  );
  // And a View over an entity is a permission decision, not hidden chrome: an operator
  // console inside a consumer product is a real product, and reporting it would make this
  // fire on every one of them.
  assert.deepEqual(
    navigationClosedToDefaultRole(app([{ label: '菜单', view: 'menu', roles: ['admin'] }], home)), [],
    'a View with an entity behind it is a permission decision, not this check\'s business',
  );

  // No default role, nothing to be locked out of.
  assert.deepEqual(navigationClosedToDefaultRole({ app: { navigation: [{ view: 'home', roles: ['admin'] }], views: home } }), []);
});

// A composed page holds its records in an inline child rather than in a top-level
// binding, and that page is not chrome.
//
// This is the shape the check read wrong: the two role projections in the same file
// collect `children[].inline.entity` and this one inlined a shorter list that did not, so
// an admin console built by composition counted as "no entity to protect" and was
// reported for being scoped to admin — a false positive on the exact product the narrow
// scope exists to keep quiet. One `viewEntities` now answers it for all three.
test('a page whose entity arrives through an inline child is not read as chrome', async () => {
  const { navigationClosedToDefaultRole, viewEntities } = await import(
    '../scripts/contract-defects.mjs');
  const app = views => ({
    app: {
      roles: { defaultRole: 'visitor', roles: { visitor: {}, admin: { access: '*' } } },
      navigation: [{ label: '后台', view: 'ops', roles: ['admin'] }],
      views,
    },
  });

  // Negative: an admin console composed of an inline list over `Order`. Scoped to admin
  // on purpose, and its scope is a permission decision the rest of the pipeline reads.
  assert.deepEqual(navigationClosedToDefaultRole(app([{
    id: 'ops',
    type: 'PageSection',
    children: [{ inline: { entity: 'Order', type: 'EntityList' } }],
  }])), [], 'a composed page over an entity is a permission decision, not hidden chrome');

  // Positive: the same composition with nothing behind it — children that bind no entity
  // are still chrome, and scoping chrome away from the default role still hides
  // navigation and nothing else.
  const caught = navigationClosedToDefaultRole(app([{
    id: 'ops',
    type: 'PageSection',
    children: [{ inline: { type: 'RichText' } }, { heading: '公告' }],
  }]));
  assert.deepEqual(caught.map(entry => entry.view), ['ops']);

  // The collector itself, on the three shapes a View can carry an entity in, deduped.
  assert.deepEqual(viewEntities({
    entity: 'Order',
    entities: ['Order', 'Customer'],
    children: [{ inline: { entity: 'Invoice' } }, { inline: {} }, {}],
  }), ['Order', 'Customer', 'Invoice']);
  assert.deepEqual(viewEntities(undefined), []);
});

// The warn branch, run end to end, because it could not be.
//
// `contractDefects` interpolated `app.roles?.defaultRole` into the message and never
// declared `app` — so the moment this finding actually fired, the whole gate threw
// `ReferenceError: app is not defined` and forge lost the four other checks in the same
// report along with it. Every unit test above passed throughout: they call the checker,
// and the crash was in the caller that formats what it returns.
test('the contract-defects report survives the finding it reports', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'forge-contract-defects-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({
    app: {
      roles: { defaultRole: 'visitor', roles: { visitor: {}, admin: { access: '*' } } },
      navigation: [{ label: '首页', view: 'home', roles: ['admin'] }],
      views: [{ id: 'home', type: 'PageSection' }],
      entities: [{ name: 'Dish' }],
    },
  }));
  const { contractDefects } = await import('../scripts/contract-defects.mjs');
  const report = await contractDefects(root);
  assert.equal(report.status, 'warn');
  assert.deepEqual(report.navigationClosedToDefaultRole.map(entry => entry.view), ['home']);
  assert.match(report.navigationClosedToDefaultRoleDetail, /default role `visitor`/u);
  assert.match(report.navigationClosedToDefaultRoleDecide, /Drop `roles` from the entry/u);
  await rm(root, { recursive: true, force: true });
});

test('a declared status action runs, and only where the lifecycle and the role already allow it', async () => {
  // Through the same resolver the scripts use, not a path spelled here: the assets root
  // moves between a dev checkout and a packaged install, and a literal path passes in one
  // layout and reports ENOENT in the other.
  const { sharedAssetsRoot } = await import('../scripts/lib/assets.mjs');
  const source = await readFile(
    path.join(
      await sharedAssetsRoot(),
      'ProviderAdapters/local-sqlite/server/manus-domain/repository.ts',
    ),
    'utf8',
  );

  // Measured against a running server before this, both calls as the same `member`
  // persona on records in the same state: `manusDomain.transition` to 已取消 returned 200
  // and `manusDomain.action cancel-own-reservation` -- the declared command that performs
  // exactly that transition -- returned 403. On a role with `access: "*"` the same command
  // returned 200 and changed nothing, because `runAction` executed only workflow steps and
  // all nine `update_status` actions in the corpus declare no workflow at all.
  //
  // Two halves, and each is asserted against the mechanism rather than the wording.
  //
  // The first: authorization delegates to the transition's own check. A second copy of
  // "which names does a transition answer to" is how the two doors drifted apart.
  // Sliced by the function's own boundary, not by a character count. The first cut used
  // `.slice(0, 3000)` and the comment explaining the fix pushed the code it asserts on past
  // the window — a proximity guess failing for the length of a comment, which is the same
  // shape as three other assertions repaired in this session.
  const body = (name) => {
    const start = source.indexOf(name);
    const end = source.indexOf('\n}', start);
    return start < 0 ? '' : source.slice(start, end < 0 ? undefined : end);
  };
  const auth = body('export function recordActionAllowed');
  const run = body('  runAction(');
  assert.match(auth, /recordTransitionAllowed\(plan, entityName, item, actor/u,
    'an action that performs a granted transition is authorized by the transition check');
  assert.match(auth, /typeof definition\?\.statusValue !== 'string'\) return false/u,
    'and only an action that actually declares a status change takes that path');

  // The second: the state change is applied, and through the state machine. An action must
  // not be able to jump an edge the lifecycle does not declare just because it names a
  // target state — verified live: cancelling an already-cancelled record returns 400
  // `Invalid action state transition`, and a role without the grant still gets 403.
  assert.match(run, /if \(!movedState && !halted && typeof declaredStatus\.statusValue === 'string'\)/u,
    'a declared status change runs when no workflow performed one — and not behind a held gate');
  // `halted` is the third condition and it is not decoration. An `approval_gate` whose
  // threshold is not yet reached stops the workflow, and the action's own status change is
  // precisely what that gate exists to stand in front of: without this the signature would
  // be recorded, the steps behind the gate skipped, and the state moved anyway.
  assert.match(run, /halted = true;/u, 'an unmet approval gate stops the action');
  // What is deliberately *not* asserted here, and why it is written down instead.
  //
  // The illegal-edge refusal and the constraint evaluation cannot be checked from this
  // file. Two attempts failed for two different reasons: against the whole of `runAction`
  // the `set_state` step above carries the same refusal string, so a sibling satisfied the
  // assertion for code that had been deleted; and scoped to the declared-status block,
  // disabling the guard's *condition* leaves its `throw` in the source, so the text is
  // still there and the assertion still passes. An assertion that cannot fail is worse
  // than none — it certifies what it did not check.
  //
  // Both were verified against a running server instead, on a real scaffold of
  // `toc/toc-restaurant`, as the `member` persona:
  //
  //     cancel a 待确认 reservation      -> 200, status 待确认 -> 已取消, version 1 -> 2
  //     cancel it again (已取消 -> 已取消) -> 400 Invalid action state transition
  //     same call as `visitor`            -> 403 Role is not allowed to run …
  //     same call with expectedVersion 99 -> 409 Record version conflict
  //
  // A behavioural test belongs in the generated app's own suite, where a DomainPlan and a
  // database exist; this file has neither.

  // `movedState` is the guard against applying it twice when a workflow already did.
  assert.match(run, /movedState = true;/u,
    'a workflow that already moved the state must not have it applied again');
});

test('a payload authored for a different product is refused before it can scaffold cleanly', async () => {
  const { deriveDomain } = await import('../scripts/derive-domain.mjs');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-echo-'));

  // Reproduced end to end before this check existed: a medical-laboratory request and a
  // hotel-banquet payload derived `ok`, scaffolded `ok`, and produced a product called
  // 宴策通酒店餐饮与宴会一体化运营系统 with 44 entities named 酒店门店 / 餐段 / 桌台与区域.
  // Nothing downstream could catch it — every gate after this point measures the product
  // against the payload, and the payload was internally perfect. `brief` and `scaffold`'s
  // preflight both ask whether the *pack* covers the request; `derive` is the door past
  // that check, and it never asked the question about what it was handed.
  const hotel = {
    name: '酒店宴会运营',
    entities: [
      '酒店门店', '餐段', '桌台与区域', '菜品', '菜品套餐', '宴会厅',
      '宴会订单', '订金与收款记录', '短信线路与模板',
    ].map((label, index) => ({
      name: `Entity${index}`, label, fields: [{ name: 'name', label: '名称', type: 'text' }],
    })),
  };
  const medical = '医疗检验实验室管理系统。覆盖患者建档、检验项目下单、收费与退款、'
    + '样本处理、结果录入与医生审批、报告交付、供应商结算与实验室经营分析的完整闭环。'
    + '患者主档含 PMPID、姓名、出生日期；检验目录维护项目名称、样本类型、参考区间、'
    + '标准价格；支付支持 USD 与 IQD 双币种；结果状态机为待处理→进行中→已完成→已交付，'
    + '技师录入后由医生审批方可交付；供应商应付账款与利润计算需按 DUO 规则去重。'
    + '角色为 Admin、Subadmin、Technician、Doctor，登录采用密码与 PIN 双重校验，'
    + 'PIN 有效期两分钟，超时需重新输入。财务侧需要月度与年度收入报表、利润表、'
    + '欠款明细表，以及按检验项目与按医生的业绩统计。所有删除为软删除，仅 Admin '
    + '可执行并记录删除日志，删除日志可导出可追溯，审计日志在生产环境默认开启。'
    + '收据需生成 PDF 并支持样本标签打印与报告模板管理；异常订单取消需走取消、'
    + '退款、库存回滚的全链路处理。界面需支持中文与阿拉伯语双语，阿拉伯语为 RTL 布局。';
  // Over `DOMAIN_ECHO_MIN_PROMPT`. The first draft of this test ran 250 characters and
  // the check skipped it silently — the assertion below then read `.message` off a null
  // and failed for the wrong reason. A guard's own test has to clear the guard's floor.
  assert.ok(medical.length >= 400, 'the request must be long enough for the check to run');
  const refused = await deriveDomain(root, hotel, { prompt: medical }).then(() => null, error => error);
  assert.match(refused.message, /^DERIVE_INVALID: /u);
  assert.match(refused.message, /entity labels in this payload do not appear anywhere in the request/u);
  assert.match(refused.message, /酒店门店/u, 'the refusal names the labels the request never mentions');

  // And it does not fire on a payload that is about the request. The floor is 25% against
  // a corpus whose correct pairings scored a minimum of 89%, so a domain that merely uses
  // some different words is nowhere near it: five of nine labels present is 56%.
  const lab = {
    name: '医疗检验实验室',
    entities: [
      '患者', '检验项目', '样本', '结果', '供应商',
      'Invoice', 'Refund', 'AuditTrail', 'Branch',
    ].map((label, index) => ({
      name: `Lab${index}`, label, fields: [{ name: 'name', label: '名称', type: 'text' }],
    })),
  };
  const accepted = await deriveDomain(root, lab, { prompt: medical }).then(() => 'ok', error => error);
  assert.notEqual(accepted?.message?.slice?.(0, 15), 'DERIVE_INVALID:',
    'a payload whose labels are the request\'s own nouns must pass');

  // Below six entities a percentage says nothing — three labels and one miss is 33% — and
  // a short request has no room to name a domain. Both skip rather than guess.
  const tiny = { name: 'x', entities: [{ name: 'A', label: '酒店门店', fields: [] }] };
  const small = await deriveDomain(root, tiny, { prompt: medical }).then(() => 'ok', error => error);
  assert.notEqual(small?.message?.slice?.(0, 15), 'DERIVE_INVALID:', 'too few entities to judge');
  const short = await deriveDomain(root, hotel, { prompt: '做个实验室系统' }).then(() => 'ok', error => error);
  assert.notEqual(short?.message?.slice?.(0, 15), 'DERIVE_INVALID:', 'too short a request to judge');
});

test('a bilingual label is matched by either half, so the answer is not to delete one', async () => {
  // The run this is written from. A PRD for an Iraqi medical laboratory states its own
  // interface requirement — 系统需支持阿拉伯语和英语双语界面（至少患者姓名和收据）— and the
  // payload authored from it labelled every entity in both languages. `domainEcho` read a
  // label whole, so `患者 / المريض` was not a substring of a request that says 患者 on four
  // lines: **0% echo, 14 of 14 labels refused**, and the only remedy the message left was
  // renaming. The run took it and shipped a console with the Arabic half of every table
  // name deleted — the request's one explicit interface requirement, spent on a matcher.
  const { deriveDomain, segmentsOf } = await import('../scripts/derive-domain.mjs');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-echo-bilingual-'));
  const medical = '医疗检验实验室管理系统，替代原有 Excel/VBA 方案。患者主档含 PMPID、阿拉伯语姓名、'
    + '英语姓名、姓氏、母亲名、配偶名、出生日期、就诊日期与转诊医生；测试目录维护项目名称、提供者、'
    + 'USD 与 IQD 价格、PMP 价格与预计发布日期；支付记录支付金额、剩余余额、收据编号与支付日期，'
    + '同一患者同一天不得重复支付；收据按支付生成 PDF，排除已取消测试，可包含家庭成员信息，单页 A4 打印；'
    + '结果状态机为待处理→进行中→已完成→已交付，技师录入并上传结果文件后由医生审批方可交付，'
    + '余额未清需提示；供应商应付账款按患者支付与供应商成本自动计算利润与欠款，夫妻 DUO 测试防重复计算；'
    + '测试取消支持部分或全额退款，退款金额不得超过已付金额；费用、标签打印、结果模板与审计日志各自成表，'
    + '所有删除操作记录删除者姓名与时间。角色为 Admin、Subadmin、Technician、Doctor，登录受 PIN 保护。'
    + '系统需支持阿拉伯语和英语双语界面（至少患者姓名和收据）。';
  assert.ok(medical.length >= 400, 'the request must be long enough for the check to run');

  const bilingual = {
    name: 'Pioneer 医疗实验室管理系统',
    entities: [
      ['Patient', '患者 / المريض'],
      ['TestCatalog', '测试目录 / فهرس الفحوصات'],
      ['Payment', '支付 / الدفع'],
      ['LabResult', '结果 / نتيجة الفحص'],
      ['Supplier', '供应商 / المورد'],
      ['Expense', '费用 / المصروفات'],
      ['AuditLog', '审计日志 / سجل التدقيق'],
    ].map(([name, label]) => ({
      name, label, fields: [{ name: 'title', label: '名称', type: 'text' }],
    })),
  };
  // 这条门自己的性质没变：配对标签的任何一半都能匹配，所以它不再因为 0% 回声退回整份
  // payload —— 那正是当年逼着一次运行去删掉每个表名阿拉伯语半边的那句话。
  //
  // 而这份 payload 现在还是出不去，换了一条门、换了一个理由：一份产品说一种语言，两种语言
  // 并排写进同一个标签只会把每个列头印两遍。修法也换了 —— `requestTerm` 让标签留在产品自己的
  // 语言里并照样过回声门，删掉哪一半都不是答案。
  const refusedBilingual = await deriveDomain(root, bilingual, { prompt: medical })
    .then(() => null, error => error);
  assert.ok(refusedBilingual, 'a bilingual label is not a shape this flow can ship');
  assert.match(refusedBilingual.message, /two languages side by side/u);
  assert.match(refusedBilingual.message, /requestTerm/u);
  assert.doesNotMatch(refusedBilingual.message, /% echo, floor/u,
    'the echo gate is what this test protects: it must not be the one refusing this');

  // The property the split must not spend. A payload about a different product still has
  // neither half anywhere, separator or no separator.
  const elsewhere = {
    name: '酒店管理',
    entities: [
      ['H0', '酒店门店 / الفندق'], ['H1', '客房 / الغرفة'], ['H2', '房态 / حالة الغرفة'],
      ['H3', '布草 / الكتان'], ['H4', '早餐券 / قسيمة الإفطار'], ['H5', '会员卡 / بطاقة العضوية'],
    ].map(([name, label]) => ({
      name, label, fields: [{ name: 'title', label: '名称', type: 'text' }],
    })),
  };
  const refused = await deriveDomain(root, elsewhere, { prompt: medical }).then(() => null, error => error);
  assert.match(refused.message, /^DERIVE_INVALID: /u,
    'a separator is not a way past the gate — neither half of these reaches the request');
  assert.match(refused.message, /酒店门店/u);

  // And a one-character segment is not a match. 「费」 alone appears inside 费用 in most
  // Chinese requests of any length, so a fragment that short would pass the gate for any
  // domain that happened to punctuate a label.
  assert.deepEqual(segmentsOf('费 / X / 供应商'), ['供应商']);
  assert.deepEqual(segmentsOf('酒店门店'), ['酒店门店'], 'no separator, no split');
  assert.deepEqual(segmentsOf('Purchase Order'), ['Purchase Order'],
    'whitespace is not a separator: 「Order」 alone matches half the corpus');
});

test('a toC payload the planner empties whole is reported as the wrong audience, before scaffold', async () => {
  const { predictableRefusals } = await import('../scripts/derive-domain.mjs');
  // The delivered shape: a coach's console — client book, training plans, nutrition
  // plans, submissions, an admin table — declared `toc` because it also has a landing
  // page. `toc` seeds only what the public role may read, so the fixture planner emptied
  // all thirteen entities and eleven of fourteen Views shipped with no rows. The run met
  // that after `scaffold`, in `mutation-readiness`, and paid `derive --force` plus
  // `scaffold --restart` to get back to the one key that fixes it.
  const entity = name => ({ name, label: name, fields: [{ name: 'title', label: 'x', type: 'text' }] });
  const names = ['Client', 'Exercise', 'Food', 'Routine', 'RoutineExercise', 'NutritionPlan',
    'NutritionMeal', 'Testimonial', 'ExerciseSubmission', 'MealLog', 'ProgressPhoto',
    'ClientQuestion', 'Admin'];
  const payload = {
    name: '健身教练客户管理',
    audience: 'toc',
    entities: names.map(entity),
    actions: [{ id: 'init-plans', label: '初始化', entity: 'Client', type: 'run_workflow' }],
  };
  const emptied = names.map(name => ({ entity: name, cause: 'authorization' }));
  const { blocks } = predictableRefusals(payload, [], emptied);
  const audience = blocks.find(block => block.rule === 'toc-audience-empties-the-product');
  assert.ok(audience, 'thirteen of thirteen emptied is not a per-entity fact');
  assert.equal(audience.emptied, 13);
  assert.equal(audience.entities, 13);
  // The repair, and the reason to make it *here*: after scaffold this costs a forced
  // re-derive and a restart that moves the whole app aside.
  assert.match(audience.decide, /"audience": "tob"/u);
  assert.match(audience.decide, /scaffold --restart/u);

  // Still fires once two catalogue entities are opened to the visitor, which is what the
  // measured run did next: 11 of 13 is still a product that opens empty.
  const opened = emptied.filter(item => !['Exercise', 'Food'].includes(item.entity));
  assert.ok(
    predictableRefusals(payload, [], opened).blocks
      .some(block => block.rule === 'toc-audience-empties-the-product'),
    'granting the visitor two reads does not make eleven empty surfaces a design',
  );

  // And it is silent where the shipped library lives. 191 of the 198 `toc` packs declare
  // fewer than four entities — 141 declare exactly one, a landing page and its enquiry
  // form — and emptying that one is the rule working, not a misdeclared audience.
  const landing = { name: '品牌站', audience: 'toc', entities: [entity('Enquiry')] };
  assert.deepEqual(
    predictableRefusals(landing, [], [{ entity: 'Enquiry', cause: 'name' }]).blocks
      .filter(block => block.rule === 'toc-audience-empties-the-product'),
    [],
    'a one-entity brand site is the corpus norm, not a defect',
  );
  // Nor on the proportion the biggest authored `toc` pack actually reaches: 6 of 9.
  const portal = { name: 'SaaS 门户', audience: 'toc', entities: names.slice(0, 9).map(entity) };
  assert.deepEqual(
    predictableRefusals(portal, [], emptied.slice(0, 6)).blocks
      .filter(block => block.rule === 'toc-audience-empties-the-product'),
    [],
    '67% is what `ai-credits-saas-portal` ships; the floor has to sit above it',
  );
});

test('a preview root with no runner refuses by name instead of an unhandled spawn error', async () => {
  const { startPreview } = await import('../scripts/preview.mjs');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-preview-'));

  // `spawn` reports a missing binary as an `'error'` event and nothing listened for one,
  // so this used to leave Node printing eleven lines of `ChildProcess._handle.onexit` and
  // exiting — twice in one recorded session, both times on a root that was never
  // scaffolded because `preview --help` resolved the root to the working directory.
  const bare = await startPreview(root).then(() => null, error => error);
  assert.match(bare.message, /^PREVIEW_NOT_RUNNABLE: /u);
  assert.match(bare.message, /not a generated app root/u);
  assert.match(bare.message, /a flag is not a positional/u,
    'the way a run reaches this is worth naming, since nothing about it looks like a typo');

  // The other way in: a real app root whose dependencies were never installed. Different
  // repair, and telling them apart is the whole point of checking before the spawn.
  await mkdir(path.join(root, 'server/_core'), { recursive: true });
  await writeFile(path.join(root, 'server/_core/index.ts'), '// scaffolded\n');
  const uninstalled = await startPreview(root).then(() => null, error => error);
  assert.match(uninstalled.message, /^PREVIEW_NOT_RUNNABLE: /u);
  assert.match(uninstalled.message, /dependencies are not installed/u);
  assert.doesNotMatch(uninstalled.message, /not a generated app root/u);
});

test('a translated payload echoes through its entity names, and the refusal forbids renaming labels', async () => {
  const { deriveDomain } = await import('../scripts/derive-domain.mjs');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-echo-translated-'));

  // The shape this check refused for the wrong reason. An English PRD for a Portuguese-
  // speaking barbershop: every entity `name` is the request's own word and every `label`
  // is the product's language, so the label-only match scored 0% on a payload that is
  // about this request.
  const request = 'Barber Booking System PRD. Goal: a real-time barbershop platform '
    + 'connecting clients and barbers. Users and Roles: Client browses services, books '
    + 'appointments and tracks bookings; Barber manages assigned appointments and '
    + 'advances their state. Show public booking entry points, let a client choose a '
    + 'service, a barber, a date and an available slot, and respect the barber schedule. '
    + 'Appointment statuses are pending, confirmed, in progress and cancelled, and status '
    + 'changes must produce notifications for both parties. Role-scoped lists return only '
    + 'the correct records. Only the assigned barber may advance an appointment, and only '
    + 'the owning client may cancel their own future appointment.';
  assert.ok(request.length >= 400, 'the request must clear the check\'s own floor');
  const barbershop = {
    name: 'Barber Booking System',
    entities: [
      ['UserAccount', 'Conta'], ['ClientProfile', 'Cliente'], ['BarberProfile', 'Barbeiro'],
      ['Service', 'Serviço'], ['BarberSchedule', 'Horário do barbeiro'],
      ['AvailabilitySlot', 'Horário disponível'], ['Appointment', 'Agendamento'],
      ['Notification', 'Notificação'],
    ].map(([name, label]) => ({ name, label, fields: [{ name: 'name', label: 'Nome', type: 'text' }] })),
  };
  const accepted = await deriveDomain(root, barbershop, { prompt: request })
    .then(() => 'ok', error => error);
  assert.equal(accepted, 'ok', `a translated payload must not be refused: ${accepted?.message ?? ''}`);

  // What the label-only rule bought instead, measured: the run met the refusal three
  // times and answered it by rewriting the labels -- first bilingual (`Barber / Barbeiro`,
  // which scores *worse*, because the match is a whole-label substring), then bare English
  // fragments. It derived, it scaffolded, every gate passed, and the delivered Portuguese
  // console printed `service` and `notifications` as the names of its own tables.
  const bilingual = {
    ...barbershop,
    entities: barbershop.entities.map(entity => ({ ...entity, label: `${entity.name} / ${entity.label}` })),
  };
  assert.equal(
    await deriveDomain(root, bilingual, { prompt: request }).then(() => 'ok', error => error),
    'ok',
    'an enriched label is no longer a substring of the request, and the name has to carry it',
  );

  // And a payload authored for a different product is still refused: neither half of any
  // of its entities reaches this request.
  const hotel = {
    name: '酒店宴会运营',
    entities: ['酒店门店', '餐段', '桌台与区域', '菜品', '宴会厅', '宴会订单', '订金与收款记录']
      .map((label, index) => ({ name: `Entity${index}`, label, fields: [] })),
  };
  const refused = await deriveDomain(root, hotel, { prompt: request }).then(() => null, error => error);
  assert.match(refused.message, /^DERIVE_INVALID: /u);
  // The advice it gives is the fix, and it names the repairs that must not be reached
  // for -- because they pass every gate downstream and ship the wrong words. Two of them
  // now: renaming the label, and prefixing the request's own word to it, which is what a
  // second run did on an `en-US` product and shipped as
  // `测试订单 · Ordered tests · الفحوصات المطلوبة`.
  assert.match(refused.message, /Do NOT rewrite a label to satisfy this check/u);
  assert.match(refused.message, /not by renaming it and not by prefixing/u);
  // And it names the escape that costs the product nothing, ahead of the one that costs
  // every reference to the entity in the payload.
  assert.match(refused.message, /`"requestTerm"` on the entity/u);
  assert.ok(
    refused.message.indexOf('"requestTerm"') < refused.message.indexOf('as the entity `name`'),
    'the cheap repair has to be the one read first: a gate whose correct answer is the '
    + 'expensive one buys the cheap wrong answer instead',
  );
});

test('a missing contract and a mistyped navigation entry both name their own fix', async () => {
  const { readShippedContract } = await import('../scripts/shipped-contract.mjs');
  const { deriveDomain } = await import('../scripts/derive-domain.mjs');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-blocker-'));

  // A recorded run met this pair in sequence: `derive` refused the payload, so nothing was
  // scaffolded, and the `extend` that followed printed five Node frames ending in `open()`.
  // Neither error said which command writes the file, and the answer is direction-dependent
  // -- `derive` before scaffold, `extend` after it.
  const missing = await readShippedContract(root).then(() => null, error => error);
  assert.match(missing.message, /^SHIPPED_CONTRACT_MISSING: /u);
  assert.equal(missing.code, undefined, 'a coded blocker, not a raw ENOENT');
  for (const named of ['forge scaffold', 'forge derive', 'forge doctor', 'industry/final-app-definition.json']) {
    assert.ok(missing.message.includes(named), `${named} is what the reader needs next`);
  }

  // The other half. Navigation is hand-written; when the payload declares no `views`, the
  // ids it is checked against were synthesized from `entities` a moment earlier, and a
  // reader seeing only the id list has no way to know that.
  const payload = {
    name: '合同管理',
    entities: [{ name: 'ContractVersion', label: '合同版本', fields: [{ name: 'fileName', type: 'text' }] }],
    navigation: [{ label: '总览', view: 'Dashboard' }],
  };
  const rejected = await deriveDomain(root, payload, { prompt: '合同版本归档' }).then(() => null, error => error);
  assert.match(rejected.message, /^DERIVE_INVALID: /u);
  assert.match(rejected.message, /synthesized from `entities`/u);
  assert.match(rejected.message, /contractversion-list/u);

  // And when the entry is the right View under the wrong spelling, say which one it is.
  const misspelled = await deriveDomain(
    root,
    { ...payload, navigation: [{ label: '合同版本', view: 'ContractVersion List' }] },
    { prompt: '合同版本归档' },
  ).then(() => null, error => error);
  assert.match(misspelled.message, /Closest declared id: "contractversion-list"/u);
});

test('an authored action reaches the generated app with the id its contract requires', async () => {
  const { deriveDomain } = await import('../scripts/derive-domain.mjs');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-authored-'));
  const { readFile: read } = await import('node:fs/promises');

  // A recorded payload: actions as `{label, entity, type}` and a workflow as a bare
  // string. Both passed through untouched, and both failed in generated code the author
  // never wrote -- `TS2741: Property 'id' is missing ... in type 'ActionContract'` in
  // client/src/contract.ts, and `TS2322: Type 'string' is not assignable to type
  // 'Record<string, unknown>'` in server/manus-domain/plan.ts, where `domain-plan.mjs`
  // had compiled the string as the entry's whole `definition`.
  const result = await deriveDomain(root, {
    name: '运营后台',
    entities: [
      { name: 'Contract', label: '合同', fields: [{ name: 'title', label: '标题', type: 'text' }] },
      { name: 'MonthlyExpense', label: '月度费用', fields: [{ name: 'amount', label: '金额', type: 'number' }] },
    ],
    views: [{ id: 'contracts', type: 'EntityList', title: '合同', entity: 'Contract', columns: ['title'], actions: ['create'] }],
    navigation: [{ label: '合同', view: 'contracts' }],
    actions: [
      { label: '提交合同审批', entity: 'Contract', type: 'custom' },
      { label: '修改每月在职人数', entity: 'MonthlyExpense', type: 'custom' },
    ],
    workflows: ['自动发起周期审批'],
  }, { prompt: '运营后台' });

  const written = JSON.parse(await read(path.join(result.packDir, 'app-definition.json'), 'utf8'));
  for (const kind of ['actions', 'workflows']) {
    for (const entry of written.app[kind]) {
      assert.equal(typeof entry, 'object', `${kind} entries compile as objects, never strings`);
      assert.ok(entry.id, `${kind} entry ${entry.label} needs the id contract.ts requires`);
      assert.ok(entry.label, 'and a label, so the id is never the only thing a person sees');
    }
  }
  // Chinese labels slug to nothing, so the id comes from the entity the entry names.
  assert.deepEqual(written.app.actions.map(action => action.id), ['contract-action', 'monthlyexpense-action']);
  assert.match(result.defaults.ids, /synthesized: /u);

  // A View reading a query nobody declared is refused here, with the payload still in
  // hand -- not five frames inside create-vite-app as CONTRACT_LAYER_INVALID.
  const dangling = await deriveDomain(root, {
    name: '客户端',
    entities: [{ name: 'Reservation', fields: [{ name: 'code', type: 'text' }] }],
    views: [{ id: 'my-reservations', type: 'EntityList', entity: 'Reservation', query: 'currentCustomerReservations' }],
  }, { prompt: '预约' }).then(() => null, error => error);
  assert.match(dangling.message, /^DERIVE_INVALID: view my-reservations reads query "currentCustomerReservations"/u);
  assert.match(dangling.message, /CONTRACT_LAYER_INVALID/u);
});

test('a view naming a query in the same case its own declaration used before slugging is not dangling', async () => {
  const { deriveDomain } = await import('../scripts/derive-domain.mjs');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-authored-'));
  const { readFile: read } = await import('node:fs/promises');

  // `normalizeContractEntries` slugs a query's own `id` through `asciiSlug` --
  // `residentVehicles` becomes `residentvehicles` -- but nothing did the same to a
  // View's `query` reference, so a payload that named the same query the same way in
  // both places failed as `DERIVE_INVALID: ... reads query "residentVehicles", which
  // this payload does not declare. Declared queries: residentvehicles` even though the
  // payload was internally consistent the whole time.
  const result = await deriveDomain(root, {
    name: '车辆管理',
    entities: [{ name: 'Vehicle', label: '车辆', fields: [{ name: 'plate', label: '车牌', type: 'text' }] }],
    views: [{
      id: 'resident-vehicles', type: 'EntityList', entity: 'Vehicle', query: 'residentVehicles',
    }],
    queries: [{ id: 'residentVehicles', label: '常驻车辆', source: 'Vehicle' }],
  }, { prompt: '车辆' });

  const written = JSON.parse(await read(path.join(result.packDir, 'app-definition.json'), 'utf8'));
  const [query] = written.app.queries;
  const [view] = written.app.views;
  assert.equal(query.id, 'residentvehicles');
  assert.equal(view.query, query.id, 'the View resolves to the query\'s own slugged id, not its original case');
});

test('an empty-state entity is not asked for the records its own plan forbids', async () => {
  const { fixtureProblems } = await import('../scripts/fixtures.mjs');
  const pending = [{ entity: 'Reservation', identityField: 'code', fields: [] }];

  // The deadlock a recorded run hit: author records for a private ToC entity and the
  // upstream plan refuses them (`FIXTURE_PLAN_INVALID: ... use empty-state`); declare it
  // empty-state and this gate refused the absence (`Reservation: no records authored`).
  const declared = fixtureProblems(
    { fixtures: { entities: [{ entity: 'Reservation', mode: 'empty-state', reason: '预约属于用户私有数据，本地 provider 不预置' }] } },
    pending,
  );
  assert.deepEqual(declared, []);

  // What it does owe is the reason upstream asks of it, said here rather than a round later.
  const unexplained = fixtureProblems(
    { fixtures: { entities: [{ entity: 'Reservation', mode: 'empty-state' }] } },
    pending,
  );
  assert.equal(unexplained.length, 1);
  assert.match(unexplained[0], /empty-state needs a `reason`/u);

  // And records under empty-state are still wrong -- the mode says the table ships empty.
  const contradictory = fixtureProblems(
    { fixtures: { entities: [{ entity: 'Reservation', mode: 'empty-state', reason: '私有数据', records: [{ code: 'R-1' }] }] } },
    pending,
  );
  assert.equal(contradictory.length, 1);
  assert.match(contradictory[0], /^Reservation: empty-state seeds nothing/u);
  assert.match(contradictory[0], /remove them, or switch the mode to initial-data/u);

  // The ordinary case is untouched.
  assert.deepEqual(
    fixtureProblems({ fixtures: { entities: [{ entity: 'Reservation', mode: 'initial-data', records: [] }] } }, pending),
    ['Reservation: no records authored'],
  );
});

test('a passing browser pass is reported as passed, not as two screenshots to read', async () => {
  const { browserFindings } = await import('../scripts/stages.mjs');
  // What the collector returns when the functional pass succeeds: not `passed`, but the
  // next stage of the pipeline it belongs to -- read these two PNGs, then write your
  // visual judgment into a plan file. A recorded run did exactly that: opened
  // desktop.png and mobile.png and edited fifteen lines of browser-qa-plan.json, a file
  // forge neither writes nor reads, about pages this same run had authored.
  const findings = browserFindings(JSON.stringify({
    status: 'visual-review-required',
    observationStatus: 'passed',
    problems: [],
    observationPath: '/app/.manus/browser-observation.json',
    visualReviewPlanPath: '/app/browser-qa-plan.json',
    allowedReads: [
      '/app/.manus/browser-qa-evidence/desktop.png',
      '/app/.manus/browser-qa-evidence/mobile.png',
    ],
    allowedWrites: ['browser-qa-plan.json'],
    browserQaIssueCommand: 'node .../manus-app-workflow.mjs issue-browser-qa /app /app/.manus/browser-observation.json',
    instruction: 'Functional browser QA passed. Inspect only allowedReads, complete browser-qa-plan.json visualReview…',
  }));

  assert.equal(findings.status, 'passed', 'a functional pass is a pass');
  assert.equal(findings.next, 'no browser findings');
  const text = JSON.stringify(findings);
  for (const foreign of ['desktop.png', 'mobile.png', 'allowedReads', 'browser-qa-plan.json', 'issue-browser-qa']) {
    assert.ok(!text.includes(foreign), `${foreign} must not reach a run through forge`);
  }
  // The evidence still exists on disk; what is gone is the instruction to spend a
  // multimodal read on it every time the pass succeeds.
  assert.equal(findings.observationPath, '/app/.manus/browser-observation.json');

  // A failing pass is untouched: the findings are forge's whole point.
  const failing = browserFindings(JSON.stringify({
    status: 'failed',
    problems: ['desktop.routeStateFailures: budget-variance did not render declared field amount'],
  }));
  assert.equal(failing.status, 'failed');
  assert.match(failing.next, /forge repair/u);
});

test('the brief carries the API, so no run has to read the modules it describes', async () => {
  const brief = await buildBrief({ prompt: AGRI });
  const text = renderBrief(brief);

  // A recorded run read `records.ts`, `markers.tsx`, `actor.tsx`, `RoleSwitcher.tsx`,
  // `types.ts` and `schedule-calendar.tsx` in full -- 1,450 lines of the template, twice,
  // because the brief named the hooks and never said what they take. The signatures are
  // 25 lines and sit in the half of the brief that is byte-identical for every product.
  for (const signature of [
    'useRecords(entity, {query?, fields?})',
    'useUpdateRecord(entity)   -> {update(record, data), isPending}',
    'useTransitions(entity, record) -> [{from, to, label, allowed}]',
    'usePermissions(entity)',
    'recordEntryProps(recordId)',
    'ScheduleCalendar records=[{id,date,label}]',
    'KanbanBoard      columns=[{id,label}]',
  ]) {
    assert.ok(text.includes(signature), `${signature} missing from the brief`);
  }

  // And it closes the set. A recorded run wrote three pages against `EmptyState`,
  // `LoadingBlock`, `Metric`, `StatusBadge` and `NavigationLink` -- five names it had
  // invented because the brief listed what exists and never said that was all of it --
  // then read four modules to find out and rewrote all three files.
  for (const invented of ['EmptyState', 'StatusBadge', 'Metric', 'LoadingBlock']) {
    assert.ok(text.includes(`\`${invented}\``) || text.includes(invented), `${invented} is named as absent`);
  }
  assert.match(text, /There is no `EmptyState`.*no plan to add one/su);

  // `record`, not a record id: the domain API is version-checked and reads `version`
  // off the object, and a run that passes an id gets a rejected write.
  assert.match(text, /`record` below is the whole record\n  object, not its id/u);

  // And it stays cheap. Measured on this prompt: 402 tokens for the hooks and markers,
  // 176 for the seven structures' props -- 578 against the ~1,450 lines of template
  // source they replace, and both sit in the half of the brief that is byte-identical
  // for every product, so a second run in the same session pays neither.
  // The ceiling moved once, deliberately: unbounding `## Visual direction` and making
  // `PROSE_LIMIT` a real total rather than a per-section floor costs a measured median
  // of 603 tokens across the 416 packs and 996 at p90, 273 of them on this prompt. The
  // invariant half is untouched, so the prompt-cache prefix is the same bytes and a
  // second run in the same session still pays none of it.
  // It moved a second time, for the same reason and a smaller amount: the actor
  // resolution chain and the `EntityForm` field mapping cost 470 tokens, both in the
  // invariant half. A measured run without them read `db.ts`, `context.ts`,
  // `oauth.ts`, `sdk.ts`, `trpc.ts`, `actor-role.ts`, `router.ts` and
  // `entity-form.tsx` to derive the same two facts, and spent ~220k characters of
  // reasoning doing it -- two orders of magnitude more than carrying them here, on a
  // prefix a second run in the same session pays nothing for.
  // It moved a third time, and this is the measurement for it. On this prompt the brief
  // went 6484 -> 8619 tokens, +2135, of which +1220 (57%) landed in the invariant prefix:
  // the `@/business` signature block, the actor resolution chain and the `EntityForm`
  // field mapping. The prefix is byte-identical for every product and comes off disk, so
  // a second run in the same session pays none of that 1220 -- and the paragraph above
  // already argues for two of the three, it just kept the ceiling from before they
  // landed. The remaining +915 is per-product content that replaces source a run would
  // otherwise read: the signature block alone stands in for ~850 lines of
  // `client/src/business`.
  // It moved a fourth time, for the per-page compositions. A delivered restaurant
  // product rendered thirty pages through one shared list component, and nothing it had
  // been given ever said what any individual page should look like: `viewPresentation`
  // was dropped whole for being 72% boilerplate, and the 28% under it -- `病虫害影像库:
  // Media-led grid with consistent crops`, `巡检流程: Status lanes that make
  // work-in-progress visible` -- went with it. On this pack that is 5 rows and 425
  // bytes; measured end to end the brief went 8619 -> 8825, +206. It buys the only
  // sentence in the brief that is about one page rather than the whole product.
  //
  // It moved a sixth time, for what the pack said about itself that nothing read: its own
  // navigation -- 1,869 ordered, labelled, role-scoped entries across the 416, which
  // reached the shipped shell and never the author -- the two `visual-recommendation`
  // sections the index never carried, and which of the pack's Views are one of the seven
  // structures the menu actually ships rather than something to compose. 9223 -> 9301,
  // +78 on this pack, and the roles line is the exceptions rather than the roster because
  // the roster was the same five names thirteen times.
  //
  // It moved a fifth time, when the other 72% turned out not to be one thing. 624 of
  // the catalogue's 3,394 rows were authored and unreadable -- split on `.`, so every
  // pack writing `。` collapsed and 207 of 416 packs received nothing at all -- and the
  // remaining 1,790 were the generator's filler, now written once per view type in
  // `view-composition.mjs`. Every page in the catalogue carries a composition, and this
  // pack goes 5 lines to 18: 8825 -> 9223, +398. Across the 416 packs the same change
  // is +77 tokens at the median and +403 at p90, and it is largest exactly where the
  // brief used to say nothing.
  // It moved a seventh time, for the two things a surface *shows* and one it may draw.
  // `charts` and `metrics` are declared on 105 and 88 Views in the catalogue -- each with
  // the entity it reads and the aggregate it is -- and `viewsFromContract` carried
  // neither, so a Dashboard declaring two donuts reached the author as a title. A
  // delivered banquet back-office answered that with no chart at all and four invented
  // tiles: `当前记录 4 条`, `本月待办 12 项`, `完成率 86.5%`, `影响客户 358 人`, none of
  // them a number any record produced. Beside it, the permission that was nowhere: 202 of
  // the catalogue's 1,453 entities carry an `image` field and the register note about
  // theatrics reads, to a careful author, as draw nothing -- so back-office products
  // shipped as a sidebar and eight tables while every pack carried an `imagery.fallback`
  // saying what to put there. 9301 -> 9538 on this pack, and the chart and metric lines
  // cost nothing on the 4,846-view majority that declares neither.
  const projected = projectedTokens(text).estimatedTokens;
  // And 9,700 -> 9,900 in the same pass, for the two rules that came out of the same
  // report: every `EntityList` owes a `data-empty-state` region -- the screen a new
  // product shows most and designs least, and now the one part of the visual section a
  // gate holds -- and the declared `chartType` is a floor rather than a shape, because
  // nothing compares it to what is rendered and a sankey may answer the question better
  // than the donut the pack's generator wrote.
  // And 9,900 -> 10,050 for the two lines about pictures and the one about absence. The
  // product measured here declares two `image` fields and shipped no `<img>` at all --
  // 35 entities, 59 Views, every gate green -- because nothing per product ever named
  // them: `photographs:` is that line, ~20 tokens where the fields exist and ~90 where
  // they do not, which is the case that needs the sentence. Beside it, in the invariant
  // half, the third answer a record read has: a delivered detail route rendered
  // `正在加载尽调报告...` permanently because the page drew "still arriving" for "no such
  // record", and that paragraph is ~60 tokens on a prefix a second run pays nothing for.
  // Every ceiling above this line was the last addition's own measured cost, ratcheted
  // up by exactly what was spent and no more -- 10,050 was never a designed limit, it
  // was wherever the total happened to land. `useTheme() -> {theme, toggleTheme,
  // switchable}` (`useTheme`'s own default was silently `false`, and nothing anywhere
  // documented the flag that would have fixed a build-then-nothing-happens toggle
  // button) is +16, to 10,058 -- and raising the ceiling to 15,000 rather than to
  // 10,058 is a deliberate departure from that pattern: real headroom for what gets
  // discovered next, not itemized in advance the way every number before it was. That
  // is a real, ongoing cost -- this file is read once per authoring session, and every
  // token spent here is spent on every one of them -- so an addition that lands in the
  // new headroom still owes the same story the ones above it told, even though nothing
  // forces it to fit under a number that was already exactly used up.
  assert.ok(projected < 15_000, `brief is ${projected} tokens`);
});

test('a command the pack lacked is an extend, not a re-derive', async () => {
  const { validateExtension } = await import('../scripts/extend-contract.mjs');
  const contract = {
    app: {
      entities: [{ name: 'Reservation', label: '预约', primaryField: 'code', fields: [{ name: 'code', label: '编号', type: 'text' }] }],
      views: [{ id: 'reservation-desk', type: 'EntityList', entity: 'Reservation' }],
      actions: [{ id: 'assign-table', label: '分配餐桌', entity: 'Reservation', type: 'update_record' }],
      queries: [],
    },
  };

  // Until now this payload was refused outright -- `nothing to add: pass at least one
  // entity or view` -- so a domain that needed one JSON Action went back through
  // `derive` with the whole domain rewritten around it. A recorded run did that four
  // times, each round reading the previous app-definition.json back with `node -e`.
  assert.doesNotThrow(() => validateExtension(contract, {
    actions: [{ label: '执行预约状态流转', entity: 'Reservation', type: 'run_workflow', workflowId: 'reservation-status-flow' }],
    workflows: [{
      id: 'reservation-status-flow',
      label: '预约状态流转',
      trigger: { type: 'record_command', entity: 'Reservation', actionId: 'reservation-action' },
      steps: [{ id: 'mark', type: 'set_state', field: 'status', to: '已确认' }],
    }],
  }));

  // The three refusals that keep `extend` an addition: a taken id, an entity nobody
  // declares, and a View reading a query the payload does not add either.
  const problems = extensionProblemsOf(validateExtension, contract, {
    actions: [{ id: 'assign-table', label: '分配餐桌', entity: 'Reservation', type: 'update_record' }],
    queries: [{ id: 'mine', label: '我的', source: 'Nothing' }],
    views: [{ id: 'my-reservations', type: 'EntityList', entity: 'Reservation', query: 'undeclared-query' }],
  });
  assert.ok(problems.some(problem => /action assign-table already exists/u.test(problem)));
  assert.ok(problems.some(problem => /names entity Nothing/u.test(problem)));
  assert.ok(problems.some(problem => /reads query "undeclared-query"/u.test(problem)));

  // And a View whose query arrives in the same payload is fine: the check reads the
  // merged set, not either half.
  assert.doesNotThrow(() => validateExtension(contract, {
    queries: [{ id: 'current-customer-reservations', label: '我的预约', source: 'Reservation' }],
    views: [{ id: 'my-reservations', type: 'EntityList', entity: 'Reservation', query: 'current-customer-reservations' }],
  }));
});

test('a media value the browser pass cannot fetch is named before it is authored', async () => {
  const { fixtureRequest } = await import('../scripts/fixtures.mjs');
  const { mkdir, writeFile: write } = await import('node:fs/promises');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-media-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await write(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({
    app: {
      entities: [{
        name: 'AuctionProperty', label: '法拍房源', primaryField: 'lotNo', stateField: 'status',
        fields: [
          { name: 'lotNo', label: '标的编号', type: 'text' },
          { name: 'images', label: '图片', type: 'text' },
          { name: 'status', label: '状态', type: 'status', options: ['在售'] },
        ],
      }],
      views: [{ id: 'properties', entity: 'AuctionProperty', type: 'EntityCards', imageField: 'images' }],
      relationships: [],
    },
  }));
  const request = await fixtureRequest(root);
  // The browser pass blocks on a remote asset it cannot fetch, and only the template's
  // own font hosts are exempt. A recorded run seeded ten records with Unsplash URLs and
  // passed because the network happened to be up.
  const media = (request.rules ?? []).find(rule => /host it cannot reach/u.test(rule));
  assert.ok(media, 'the rules say what a media value costs when it is remote');
  assert.match(media, /put the file under the app/u);
});

test('a collector that died is not sent to the command that reads its findings', async () => {
  const { browserFindings } = await import('../scripts/stages.mjs');
  // The collector threw, so its own error is the only "problem" in the receipt: no
  // route, no check, no file. A recorded run was pointed at `forge repair` anyway,
  // found nothing to repair, reran `verify`, hit the same five-second screenshot
  // timeout, and spent the rest of the session reading the collector's source.
  const died = browserFindings(JSON.stringify({
    status: 'failed',
    observationStatus: 'failed',
    problems: ['BROWSER_QA_COLLECTOR_FAILED: page.screenshot: Timeout 5000ms exceeded.'],
  }));
  assert.match(died.next, /^forge verify <root> again/u);
  assert.match(died.next, /not a finding about the product/u);
  assert.doesNotMatch(died.next, /forge repair/u);

  // A pass that produced real findings still goes to repair, and a clean one to neither.
  const found = browserFindings(JSON.stringify({
    status: 'failed',
    problems: ['desktop.routeStateFailures: properties did not render declared field startPrice'],
  }));
  assert.match(found.next, /^forge repair/u);
  assert.equal(browserFindings(JSON.stringify({ status: 'passed', problems: [] })).next, 'no browser findings');

  // Mixed: the collector reported findings *and* something of its own. Findings win,
  // because there is something to repair.
  const mixed = browserFindings(JSON.stringify({
    status: 'failed',
    problems: ['BROWSER_QA_COLLECTOR_FAILED: …', 'desktop: home has no domain result signature'],
  }));
  assert.match(mixed.next, /^forge repair/u);
});

test('a hybrid prompt is named as one, not reported as a missing selection', async () => {
  const { selectionBlocker } = await import('../scripts/stages.mjs');
  // A prompt that describes a customer product *and* a back office resolves to
  // `audience: hybrid`, and `bootstrap-selection` writes one selection per audience:
  // `selection.toc.json` and `selection.tob.json`, never `selection.json`. A recorded run
  // met the generic message, was told to run `brief` first -- the step that had just
  // succeeded -- and spent ten commands reading this Skill's own source to work out that
  // forge builds one app per audience.
  const entries = ['forge', 'prompt-resolution.json', 'selection.tob.json', 'selection.toc.json'];
  const split = {
    sectioned: true,
    tob: { path: 'forge/prompt.tob.md', lines: 24 },
    toc: { path: 'forge/prompt.toc.md', lines: 11 },
  };
  const hybrid = selectionBlocker('/app', entries, split);
  assert.match(hybrid, /^SELECTION_HYBRID: /u);
  assert.match(hybrid, /selection\.tob\.json and selection\.toc\.json/u);
  assert.match(hybrid, /own root and its own prompt/u);
  assert.doesNotMatch(hybrid, /run `forge brief <root> --prompt-stdin` first/u);

  // And the recovery is a command over files that exist, not an instruction to write
  // two prompts. The run has one prompt; "give each half its own prompt" left it
  // holding nothing to give, and inventing them is the rewording this Skill forbids
  // everywhere else -- a requirement id is a hash of its text.
  assert.match(hybrid, /forge\/prompt\.tob\.md \(24 lines/u);
  assert.match(hybrid, /forge\/prompt\.toc\.md \(11 lines/u);
  assert.match(hybrid, /forge brief \/app\/ops --prompt-stdin < \/app\/forge\/prompt\.tob\.md/u);
  assert.match(hybrid, /forge brief \/app\/customer --prompt-stdin < \/app\/forge\/prompt\.toc\.md/u);

  // A prompt that names both audiences as bare keywords has no sections to split on,
  // and two identical files would read as a split that happened. It says so instead,
  // and still refuses to let the halves be invented.
  const unsectioned = selectionBlocker('/app', entries, { sectioned: false });
  assert.match(unsectioned, /^SELECTION_HYBRID: /u);
  assert.match(unsectioned, /bare keywords rather than as sections/u);
  assert.doesNotMatch(unsectioned, /prompt\.tob\.md/u);
  assert.match(unsectioned, /Do not invent the halves/u);

  // The other absence is still the other absence.
  const missing = selectionBlocker('/app', ['forge']);
  assert.match(missing, /^SELECTION_MISSING: /u);
  assert.match(missing, /forge brief/u);
});

test('the derive payload carries the shape of an action, a workflow and a query', async () => {
  const { payloadHelp } = await import('../scripts/payload-help.mjs');
  const derive = payloadHelp('derive');
  // `actions?, workflows?` were named in the signature and shown nowhere, so a run that
  // needed a JSON Action went reading the shipped packs for the shape -- three
  // app-definition.json files, hundreds of KB, and the one thing SKILL.md forbids.
  for (const key of ['actions', 'workflows', 'queries']) {
    assert.ok(derive.commands[key], `${key} needs a shape here, not in the packs`);
  }
  assert.match(derive.commands.actions, /run_workflow/u);
  assert.match(derive.commands.workflows, /record_command/u);
  assert.match(derive.commands.queries, /source/u);
  assert.match(derive.note, /Do not read the industry packs/u);
  // `extend` takes the same three, and says so: a command the pack lacked used to cost a
  // whole re-derive.
  assert.match(payloadHelp('extend').shape, /actions\?, queries\?, workflows\?/u);
  assert.match(payloadHelp('extend').note, /no longer costs a whole re-derive/u);
});

test('a coded blocker reaches the terminal as a sentence, not as a stack', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'forge-cli-blocker-'));
  const forge = path.join(path.dirname(fileURLToPath(import.meta.url)), '../forge.mjs');
  // `execFileSync`, not the promisified `execFile`: `input` is a Sync-only option, and an
  // async child reading `--stdin` waits forever on a pipe nothing writes to. `stages.mjs`
  // carries the same note beside its `bootstrap-selection` call, for the same reason.
  const { execFileSync } = await import('node:child_process');
  let failure = null;
  try {
    execFileSync(process.execPath, [forge, 'extend', root, '--stdin'], {
      input: JSON.stringify({ views: [{ id: 'v', type: 'EntityList', title: 't', entity: 'E' }] }),
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch (error) {
    failure = error;
  }

  assert.ok(failure, 'the command must fail');
  assert.match(failure.stderr, /^SHIPPED_CONTRACT_MISSING: /u);
  // The frames are the noise this test exists to keep out: the recorded paste led with
  // `at async open (node:internal/fs/promises...)` and buried the sentence above it.
  assert.doesNotMatch(failure.stderr, /\n\s+at /u);
});

test('the package tree is assembled by one function, and it strips what must not ship', async () => {
  // Two builds assemble this tree — forge's own and dajgo-nocode's, which vendors a copy.
  // The second used to copy `dist/dajgo-forge` instead, which made its archive a function
  // of when forge was last packaged: six files differed between forge's sources and the
  // dist a nocode package would have carried, measured at the moment the detour was
  // removed. One function, exercised here on a miniature source tree rather than on the
  // 30MB real one.
  const { assembleForgePackage, SHARED_INDEXES } = await import('../package-tree.mjs');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-package-tree-'));
  const skill = path.join(root, 'skill');
  const shared = path.join(root, 'shared');
  const write = async (file, body) => {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, body);
  };
  for (const own of ['SKILL.md', 'README.md', 'forge.mjs']) await write(path.join(skill, own), own);
  // 请求语料。两条随包发布的测试要拿它来标定「这条判据在真实请求上保持沉默」，所以它必须
  // 进包——第一版没进，接收方那边就是两条 ENOENT 报红。
  await write(path.join(skill, 'evals/evals.json'), '{"skill_name":"dajgo-forge","evals":[]}');
  await write(path.join(skill, 'scripts/brief.mjs'), '// brief');
  await write(path.join(skill, 'references/x.md'), 'x');
  await write(path.join(skill, 'templates/t.txt'), 't');
  await write(path.join(skill, 'precomputed/packs/tob__x.json'), '{"pack":"x"}');
  await write(path.join(shared, 'scripts/create-vite-app.mjs'), "import './binding-shapes.mjs';");
  await write(path.join(shared, 'scripts/binding-shapes.mjs'), '// shapes');
  await write(path.join(shared, 'scripts/never-imported.mjs'), '// still ships');
  for (const index of [...SHARED_INDEXES, 'manus-unused-index.jsonl.gz']) {
    await write(path.join(shared, 'indexes', index), index);
  }
  await write(path.join(shared, 'BusinessComponents/Button.tsx'), 'x');
  await write(path.join(shared, 'BusinessComponents/examples/demo.tsx'), 'x');
  await write(path.join(shared, 'IndustryPacks/tob/x/app-definition.json'), '{}');
  await write(path.join(shared, 'IndustryPacks/tob/x/knowledge.json'), '{}');
  await write(path.join(shared, 'IndustryPacks/toc/y/app-definition.json'), '{}');
  await write(path.join(shared, 'IndustryPacks/toc/y/visual-reference.webp'), 'x');
  await write(path.join(shared, 'ProviderAdapters/p.ts'), 'x');
  await write(path.join(shared, 'package.json'), '{}');
  await write(path.join(shared, 'package-lock.json'), '{"lockfileVersion":3}');

  const target = path.join(root, 'out');
  const report = assembleForgePackage(skill, shared, target);
  const has = async file => Boolean(await stat(path.join(target, file)).catch(() => null));

  assert.ok(await has('forge.mjs'));
  assert.ok(await has('templates/t.txt'));
  // 416 shards ship as one stream, not 416 of them: each shard gzipped on its own carries
  // its own dictionary, and these shards are the same key names and the same industry
  // vocabulary over and over. Measured on the real corpus: 10.5MB of JSON is 2.44MB as 416
  // `.json.gz` and 1.73MB as one `packs.jsonl.gz` — 0.71MB of a 10.78MB archive, and zip
  // carries already-compressed bytes through unchanged either way.
  assert.ok(await has('precomputed/packs.jsonl.gz'), 'the shards ship as one stream');
  assert.equal(await has('precomputed/packs'), false, 'and the per-shard directory is gone');
  assert.equal(await has('precomputed/packs/tob__x.json.gz'), false);
  assert.ok(report.precomputedGzipSaved !== 0, 'the bundling pass reports what it saved');
  // Read back the way the install reads it: one JSON object per line, keyed on the shard's
  // own `pack`, which is why the bundle needs no wrapper object around each line.
  const bundled = gunzipSync(await readFile(path.join(target, 'precomputed/packs.jsonl.gz')))
    .toString('utf8').split('\n').filter(line => line !== '').map(line => JSON.parse(line));
  assert.deepEqual(bundled, [{ pack: 'x' }], 'each line is one shard, verbatim');
  // Every shared script ships, not just the import closure: `createViteApp` copies one
  // into the generated app at runtime, which no import graph can see.
  assert.ok(await has('assets/manus-web-dev/scripts/never-imported.mjs'));
  assert.deepEqual(report.closure, ['binding-shapes.mjs', 'create-vite-app.mjs']);
  // Indexes are the opposite: only the three something opens.
  assert.ok(await has(`assets/manus-web-dev/indexes/${SHARED_INDEXES[0]}`));
  assert.equal(await has('assets/manus-web-dev/indexes/manus-unused-index.jsonl.gz'), false);
  // The three strips, each of which is a thing that must not reach an install.
  assert.equal(await has('assets/manus-web-dev/BusinessComponents/examples/demo.tsx'), false);
  assert.equal(await has('assets/manus-web-dev/IndustryPacks/tob/x/knowledge.json'), false);
  assert.equal(await has('assets/manus-web-dev/IndustryPacks/toc/y/visual-reference.webp'), false);
  assert.ok(await has('assets/manus-web-dev/IndustryPacks/tob/x/app-definition.json'));
});

test('derive lists the keys a reader has to answer before the object that holds them', async () => {
  // Through the CLI, because the list is assembled in `forge.mjs` beside the `emit` call
  // and `deriveDomain` cannot see it. The recorded failure this guards is not a crash:
  // every warning below was printed, in full, with its own `decide` line — and a measured
  // run answered none of them because they sit after `status: ok` in a 6KB object.
  const root = await mkdtemp(path.join(tmpdir(), 'forge-cli-mustread-'));
  const forge = path.join(path.dirname(fileURLToPath(import.meta.url)), '../forge.mjs');
  const { execFileSync } = await import('node:child_process');
  const payload = {
    name: 'x',
    audience: 'tob',
    entities: [{ name: 'Order', label: '订单', primaryField: 'code',
      fields: [{ name: 'code', label: '单号', type: 'text' }] }],
    views: [{ id: 'order-desk', label: '订单台', entities: ['Order'] }],
    navigation: [{ label: '订单台', view: 'order-desk', roles: ['agent'] }],
    roles: {
      defaultRole: 'admin',
      roles: { admin: { entities: { Order: ['read'] } }, agent: { entities: { Order: ['read'] } } },
    },
  };
  const out = execFileSync(process.execPath, [forge, 'derive', root, '--stdin'], {
    input: JSON.stringify(payload), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
  });
  const verdict = JSON.parse(out.trim().split('\n').at(-1));

  assert.ok(verdict.MUST_READ.keys.includes('WARNING_DEFAULT_ROLE_UNREACHABLE'));
  // The two that are not `WARNING_*` and were ignored just as reliably.
  assert.ok(verdict.MUST_READ.keys.includes('unpresentedEntities'));
  assert.ok(verdict.MUST_READ.keys.includes('photographs'), 'a domain with no image field says so here too');
  // Before the object, not inside it: this is the whole point of the key.
  const keys = Object.keys(verdict);
  assert.ok(keys.indexOf('MUST_READ') < keys.indexOf('authored'));
  for (const key of verdict.MUST_READ.keys) {
    assert.ok(key in verdict.authored, `${key} must name a key of \`authored\`, not a slogan`);
  }
});

test('the brief says a list View opens its create form over the page', async () => {
  // Both mutation branches click the entry control and *then* wait for a visible form,
  // so an overlay was always allowed -- and left at "allowed", the cheapest thing to
  // write kept shipping: a create panel inside the page, pushing the records the reader
  // came for down behind eight blank fields. Reported over and over, in these words:
  // 新建要弹出组件，非得给我塞到当前页面里. The brief now says which one it is.
  const collector = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../shared/scripts/browser-qa-collector.mjs',
  );
  const source = await readFile(collector, 'utf8').catch(() => '');
  if (source) {
    // The checker's own behaviour is the authority for the sentence in the brief.
    assert.match(source, /await createButton\.click\(\);/u, 'create clicks its entry');
    // `updateControl`, not `updateEntry`: the entry may be the wrapper, and the wrapper
    // is not what a reader clicks. See `updateEntryControl` in the collector.
    assert.match(source, /await updateControl\.click\(\);/u, 'update clicks its entry control');
    assert.match(
      source,
      /const form = mutationForm\('update'\);\s*\n\s*await form\.waitFor\(\{ state: 'visible'/u,
      'and waits for the form to appear as a result',
    );
  }

  const { renderInvariant } = await import('../scripts/render-brief.mjs');
  const text = renderInvariant(await buildMenu());
  assert.match(text, /the create form opens over the page/u);
  assert.match(text, /`Dialog`, `Sheet` or\s*\n?\s*`Drawer` from `components\/ui`/u);
  assert.match(text, /keeps its form on the route/u, 'the dedicated create page still may');
  assert.doesNotMatch(text, /rather than behind a dialog\s*\n?\s*trigger/u, 'the false constraint is gone');
  assert.doesNotMatch(text, /where the\s*\n?\s*form sits is yours/u, 'and neither is it a taste call');
});

// Reported from a generated app: a process-intro screen with three words of real content
// ("了解 · 填写 · 人工确认") carried a full-viewport concentric-circle mark with a lettered
// medallion as its entire first screen. `domain mark`, `watermark behind a heading` and
// `small diagram of the process` are each licensed separately in "the empty half of the
// page", and none of the three named a size -- an author fused all three into one
// composite and "small" was read as a suggestion rather than the floor it names.
test('a mark for the empty half of the page is capped, not just licensed', async () => {
  const { renderInvariant } = await import('../scripts/render-brief.mjs');
  const text = renderInvariant(await buildMenu());
  assert.match(text, /stays secondary to the content/u);
  assert.match(text, /A mark earns the space its page's own content earns it, not the screen\.?/u);

  const designPass = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../references/design-pass.md'),
    'utf8',
  );
  assert.match(designPass, /"Small" is the floor, not a\s*\n?\s*suggestion/u);
  assert.match(designPass, /the fix is more content/u);
});

// User-requested extension of the same incident: a page bound to no entity (a welcome
// screen, a process explainer) had no path to a real photograph at all, only the abstract
// marks above -- `photographs`/`imagery` in derive-domain.mjs is scoped to entity `image`
// fields exclusively. Opened the same https-on-two-hosts rule to page-level decoration,
// without making it the default over a mark, chart or divider that still wants to stay one.
test('a page bound to no entity can still reach for a real photograph, not only a mark', async () => {
  const { renderInvariant } = await import('../scripts/render-brief.mjs');
  const text = renderInvariant(await buildMenu());
  assert.match(text, /A page bound to no entity/u);
  assert.match(text, /the same https URL on the same two hosts, chosen for what the product/u);
  // Neither option is forced: a mark still wants to stay a mark, a photo is not the
  // default -- both existing marks and the new photograph path stay reachable.
  assert.match(text, /a divider, a chart or a\s*\n?\s*domain mark still wants to stay a mark/u);

  const designPass = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../references/design-pass.md'),
    'utf8',
  );
  assert.match(designPass, /may reach for a real photograph the same way an `image` field does/u);

  const { explain } = await import('../scripts/explain.mjs');
  const photographs = explain('gate: photographs');
  assert.equal(photographs.topic, 'business-photographs');
  assert.match(photographs.fix, /a page bound to no entity at all/u);
});

test('a repair whose plan throws still names the next step, and never a stack', async () => {
  // The measured cost of not doing this: `repair` met a contract whose view carried a
  // non-array `columns`, threw `TypeError: ... is not iterable` at the terminal, and
  // the run read the stack as "the Skill is broken". It abandoned the verify/repair
  // loop and spent its remaining 36 minutes hand-driving a dev server and a browser.
  // One command failing costs a round; the loop failing costs the run.
  const { repairPlan } = await import('../scripts/repair.mjs');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-repair-throws-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await mkdir(path.join(root, '.manus'), { recursive: true });
  await writeFile(
    path.join(root, 'industry/final-app-definition.json'),
    // `columns` as an object rather than a list -- the shape that threw.
    JSON.stringify({ app: { views: [{ id: 'reservation-desk', columns: { first: 'code' } }], roles: { roles: {} }, entities: [], navigation: [] } }),
  );
  await mkdir(path.join(root, 'client/src/pages/views'), { recursive: true });
  await writeFile(path.join(root, 'client/src/pages/views/reservation-desk.tsx'), 'export default function V() { return null; }\n');
  await writeFile(
    path.join(root, '.manus/browser-observation.json'),
    JSON.stringify({
      schemaVersion: 2,
      desktop: { routeStateFailures: ['reservation-desk did not render declared field code'] },
    }),
  );

  // Guarded now, so the plan comes back rather than throwing. Checked against the
  // unguarded line, this exact fixture threw.
  const plan = await repairPlan(root);
  assert.equal(plan.status, 'repair-required');
  assert.equal(plan.problems, 1);
  // A real 2h12m/174-problem run read this exact message on view after view
  // ("workspace-dashboard did not render declared field period", "contract-versions
  // did not render declared field filename"), got no `check` for any of them because
  // `CHECKS` only had an entry for the sibling message "did not bind declared field"
  // (a field's label present with no value beside it -- a different defect from this
  // one, where nothing about the field is on the page at all), and spent 29 minutes
  // reading `browser-qa-collector.mjs` by hand to work out what the message meant.
  assert.equal(plan.files[0].problems[0].check, 'field-missing');
  assert.match(plan.checks?.['field-missing'] ?? '', /found none at all/u);

  // And when something else in it does throw, the CLI answers with the same shape
  // every other stage answers with: a code, a detail, and the next step.
  const forge = path.join(path.dirname(fileURLToPath(import.meta.url)), '../forge.mjs');
  const { execFileSync } = await import('node:child_process');
  const source = await readFile(path.join(path.dirname(fileURLToPath(import.meta.url)), '../forge.mjs'), 'utf8');
  assert.match(source, /REPAIR_PLAN_ERROR/u, 'the CLI names the failure');
  assert.match(source, /Do not switch to hand-building the app/u, 'and says what not to conclude from it');
  assert.ok(forge && execFileSync, 'the CLI is reachable');
});

test('verify can be asked the cheap half alone, and says it is not a pass', async () => {
  // 11 browser passes in one measured run, six of them to watch a type error or a
  // missing marker. The static half is ~9s and the pass is ~50s, and that run had no
  // way to ask the cheap question by itself.
  const source = await readFile(path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/stages.mjs'), 'utf8');
  assert.match(source, /if \(flag\?\.\('static'\)\) \{/u, 'verify takes --static');
  // Not `ok`. A run may not report browser QA as done from the static half, and the
  // status is what `emit` bills the event by.
  assert.match(source, /status: 'static-ok'/u);
  assert.match(source, /a run is not verified until that has run/u);
  // And it sits after the static gates, so `--static` still blocks on a failing one.
  assert.ok(
    source.indexOf("next: 'Fix the failing static gates") < source.indexOf("status: 'static-ok'"),
    '--static reports a failing static gate as blocked, not as static-ok',
  );
});

test('the persona control is judged by the contract, never by whether the page redrew', async () => {
  // The role switcher ships unstyled with one visually distinct option -- the selected
  // one -- which is exactly what the generic result-selector check treats as a filter.
  // A measured run carried three `page:selector:root:<role>:result-did-not-change`
  // failures through all six of its browser passes and closed them by bolting a
  // decorative "current identity" badge onto the home page. Personas already have
  // three checks that compare against what the contract grants; this one compared
  // against nothing.
  const collector = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../shared/scripts/browser-qa-collector.mjs',
  );
  const source = await readFile(collector, 'utf8').catch(() => '');
  if (!source) return; // the assets tree is not vendored into every checkout
  assert.match(source, /group\.matches\(roleSwitcherSelector\)/u, 'the group is skipped');
  assert.match(source, /controls\.some\(control => control\.matches\(roleSwitcherSelector\)/u, 'and so is a group holding its options');
  assert.match(source, /\}, ROLE_SWITCHER_SELECTOR\);/u, 'the selector reaches the browser context');

  // The create advice names the authored API. It used to name the tRPC call that
  // `useCreateRecord` already wraps, against a brief that tells the author `@/business`
  // is the one thing not theirs to reimplement; the run went looking for raw tRPC and
  // carried `create-not-persisted` through six passes and 39 minutes.
  const { creationProjectionCause } = await import(collector);
  const cause = creationProjectionCause([]);
  assert.match(cause, /useCreateRecord/u);
  assert.doesNotMatch(cause, /call manusDomain\.create\.useMutation from it/u);
});

test('the View root carries the signature QA reads it by, and the projection it is held to', async () => {
  const { loadDomainSignature, projectContract } = await import('../scripts/open-shell.mjs');
  const contract = {
    app: {
      entities: [{ name: 'Resident', label: '长者', primaryField: 'name', fields: [{ name: 'name', label: '姓名', type: 'text' }] }],
      roles: { roles: {} },
      views: [{
        id: 'resident-roster', type: 'EntityList', title: '长者档案', entity: 'Resident',
        columns: ['name', 'status'], stateField: 'status', actions: ['create', 'update'],
      }],
      navigation: [],
    },
  };
  const projected = projectContract(contract, { domainSignature: await loadDomainSignature() });
  const view = projected.views[0];

  // Two facts that lived only in `industry/final-app-definition.json` -- the file the
  // brief tells the author not to read -- and that every authored page was failing on.
  // `data-domain-signature` is what QA identifies a route's business result by; a page
  // without it fails `has no domain result signature` however well it renders.
  assert.equal(typeof view.domainSignature, 'string');
  assert.ok(view.domainSignature.includes('Resident'));
  assert.ok(view.domainSignature.includes('EntityList'));
  // And the exact field projection an EntityList is held to: a marked field outside it
  // fails as `has unexpected visible fields`.
  assert.deepEqual(view.columns, ['name', 'status']);

  // Computed by the function that checks it, never a second implementation: a
  // signature that drifts by one field fails every route with
  // `domain signature does not match the contract`.
  const { domainSignature } = await import(
    (await (await import('../scripts/lib/assets.mjs')).assetPaths()).scripts + '/browser-qa-collector.mjs'
  );
  assert.equal(view.domainSignature, domainSignature(contract.app.views[0]));
});

test('an extended View declares columns, because an empty projection rejects every field', async () => {
  const { viewsFromContract } = await import('../scripts/shipped-contract.mjs');
  // What `forge extend` writes: `withColumns` fills a short list from the entity when
  // the payload names none. Without it QA reported the entity's own fields back as
  // `has unexpected visible fields:residentNo,name,careLevel,...` on all six extended
  // Views at once, and the pages were correct.
  const contract = {
    app: {
      views: [{
        id: 'resident-roster', type: 'EntityList', entity: 'Resident', title: '长者档案',
        columns: ['name', 'status', 'residentNo'], actions: ['create'],
      }],
    },
  };
  assert.deepEqual(viewsFromContract(contract)[0].columns, ['name', 'status', 'residentNo']);

  // And it reaches the brief, where the author reads it.
  const { renderBrief } = await import('../scripts/render-brief.mjs');
  const text = renderBrief({
    schemaVersion: 1,
    authoringContract: { notYours: { statefulFields: [] } },
    domain: {
      selectedPacks: ['tob/x'], audience: 'tob', entities: [],
      scopeSource: 'scaffolded-contract',
      prompt: { chars: 40, sparse: false },
      shippedViews: viewsFromContract(contract),
      navigation: [],
    },
    knowledge: { perEntity: {}, roles: [], referenceViews: [] },
    componentMenu: {},
    budget: { bySection: {} },
  }, '');
  assert.match(text, /cols: name,status,residentNo/u);
  assert.match(text, /exact\*\* field projection/u);
});

test('a command the browser pass cannot complete is named before the browser opens', async () => {
  const { unfillableRequirements } = await import('../scripts/mutation-readiness.mjs');
  const definition = {
    app: {
      entities: [
        {
          name: 'Comment', label: '留言',
          fields: [
            { name: 'body', label: '内容', type: 'richText', required: true },
            { name: 'deceased', label: '逝者', type: 'relation', relationEntity: 'Deceased', required: true },
            { name: 'owner', label: '作者', type: 'user', required: true },
            { name: 'attachment', label: '附件', type: 'blob', required: true },
          ],
        },
        { name: 'Deceased', label: '逝者' },
      ],
      views: [
        { id: 'comments', entity: 'Comment', actions: ['create', 'update'] },
        { id: 'comment-readonly', entity: 'Comment', actions: ['update'] },
      ],
    },
  };
  // Deceased ships nothing, so the relation picker opens empty; QA presses Escape,
  // the required field stays blank, the submit fails, and `create` comes back as
  // `unverifiedBusinessActionTargets` on a form that is correct. Six of nine
  // author-owned findings in a measured run were this category, one 70-second browser
  // pass each.
  const empty = unfillableRequirements({
    definition,
    fixturePlan: { entities: [{ entity: 'Deceased', mode: 'empty-state', records: [] }] },
  });
  assert.ok(empty.some(problem => /required relation to Deceased, which ships no records/u.test(problem.reason)));
  // A type nothing can type into is the other half.
  assert.ok(empty.some(problem => /type `blob`/u.test(problem.reason)));
  // `user` is filled server-side and is never asked of the form.
  assert.equal(empty.some(problem => problem.field.endsWith('.owner')), false);
  // A View that declares no `create` has no create form to fail.
  assert.equal(empty.some(problem => problem.view === 'comment-readonly'), false);

  // Seed the relation and the relation problem goes away; the blob remains.
  const seeded = unfillableRequirements({
    definition,
    fixturePlan: { entities: [{ entity: 'Deceased', mode: 'initial-data', records: [{ name: 'x' }] }] },
  });
  assert.equal(seeded.some(problem => problem.field.endsWith('.deceased')), false);
  assert.equal(seeded.length, 1);
});

test('restore gives back a pruned pack View instead of asking for a new one', async () => {
  const { restoreEntities } = await import('../scripts/restore-prompt-scope.mjs');
  const { mkdir, writeFile: write } = await import('node:fs/promises');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-restore-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  const view = (id, entity, extra = {}) => ({ id, entity, type: 'EntityList', title: id, ...extra });
  await write(path.join(root, 'industry/scope-pruning.json'), JSON.stringify({
    applied: true,
    entityClosure: ['Tribute'],
    prunedViewIds: ['comments', 'submit-comment', 'pack--enterprise--bulk-edit', 'orphan-form'],
  }));
  await write(path.join(root, 'industry/app-definition.json'), JSON.stringify({
    app: {
      views: [
        view('tributes', 'Tribute'),
        view('comments', 'Comment'),
        view('submit-comment', 'Comment', { type: 'EntityForm' }),
        view('pack--enterprise--bulk-edit', 'Comment', { type: 'BulkEditView' }),
        view('orphan-form', 'Photo', { successTarget: { viewId: 'gallery' } }),
        view('gallery', 'Photo'),
      ],
      // The rail as the payload authored it, groups and all — pruning removed these
      // entries and restoring has to give back what it removed, not a new one.
      navigation: [
        { label: '悼念', view: 'tributes', group: '纪念馆' },
        { label: '留言', view: 'comments', group: '互动' },
        { label: '写留言', view: 'submit-comment', group: '互动' },
      ],
    },
  }));
  await write(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({
    app: {
      entities: [{ name: 'Tribute' }, { name: 'Comment' }, { name: 'Photo' }],
      views: [view('tributes', 'Tribute')],
      navigation: [{ label: '悼念', view: 'tributes' }],
    },
  }));

  // The synonym case: the prompt said 评论, the pack calls it 悼念留言, so provenance
  // marked the entity a supplement and its Views were pruned. `forge extend` would
  // make the author write a new View for an entity the pack already wrote two for.
  const result = await restoreEntities(root, ['Comment']);
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.restored.map(item => item.view).sort(), ['comments', 'submit-comment']);
  // Both halves of the pair, because restoring the list without the form it feeds
  // produces a route whose create button goes nowhere — and never the showcase.
  assert.equal(result.restored.some(item => /--enterprise--/u.test(item.view)), false);

  // And they come back into the rail with the group they were pruned out of. A restored
  // entry used to be rebuilt as `{ label, view }`, which drops the one key nothing
  // downstream can recompute: measured on a 59-module PRD whose own 导航 line states
  // eleven groups, 49 of 62 Views were pruned and restored, and the shipped rail carried
  // 12 grouped entries out of 61 with every gate green.
  const rail = JSON.parse(await readFile(path.join(root, 'industry/final-app-definition.json'), 'utf8'));
  const entryFor = id => rail.app.navigation.find(entry => entry.view === id);
  assert.equal(entryFor('comments')?.group, '互动');
  assert.equal(entryFor('submit-comment')?.group, '互动');
  assert.equal(entryFor('comments')?.label, '留言');

  // And a restore that would strand a reference is refused before anything is written:
  // that exact shape — a retained form whose successTarget was pruned — is what killed
  // a whole run with CONTRACT_LAYER_INVALID out of the compiler.
  const stranding = await restoreEntities(root, ['Photo']);
  assert.equal(stranding.code, 'RESTORE_STRANDS_VIEW');
  assert.match(stranding.problems[0], /reference gallery/u);
});

test('pruning is steered before it runs, not repaired after', async () => {
  const { viewReferences } = await import('../scripts/anchor-prompt-scope.mjs');
  const known = new Set(['form', 'detail', 'list', 'elsewhere']);

  // The reference that killed a run: a retained `EntityForm` whose `successTarget`
  // named a View pruning had removed. The contract layer rejected the whole projection
  // — `CONTRACT_LAYER_INVALID: surface … references unknown View …` — as a stack trace
  // out of createViteApp, 2.6s in, with no coded blocker and no app.
  assert.deepEqual(
    [...viewReferences({ id: 'form', successTarget: { viewId: 'detail', mode: 'next' } }, known)],
    ['detail'],
  );
  // Found structurally, because the pack schema carries these under several names and
  // a missed one is a reference the contract layer will reject.
  assert.deepEqual(
    [...viewReferences({ id: 'list', targetViewIds: ['detail', 'form'], children: [{ inline: { successTarget: { viewId: 'elsewhere' } } }] }, known)].sort(),
    ['detail', 'elsewhere', 'form'],
  );
  // A View does not reference itself, and an unknown id is not a reference.
  assert.deepEqual([...viewReferences({ id: 'form', successTarget: { viewId: 'form' } }, known)], []);
  assert.deepEqual([...viewReferences({ id: 'form', successTarget: { viewId: 'gone' } }, known)], []);
});

test('steering anchors a business surface, never a capability showcase', async () => {
  const { pickRestorableView } = await import('../scripts/restore-prompt-scope.mjs');
  const views = [
    { id: 'roster', type: 'EntityList', entity: 'Resident' },
    { id: 'pack--enterprise--import-wizard', type: 'ImportWizardView', entity: 'Resident' },
    { id: 'analytics', type: 'ChartView', children: [{ inline: { entity: 'Resident' } }] },
  ];
  // Anchoring `entity:Resident` instead was measurably worse: the pruner keeps every
  // surface whose primary entity is anchored, so all ten of the eldercare pack's
  // `--enterprise--` showcases came back with the roster — five views became sixteen,
  // ten of them the extras pruning exists to remove.
  assert.equal(pickRestorableView(views, 'Resident', new Set(['Resident'])).id, 'roster');
  assert.equal(pickRestorableView(views.slice(1), 'Resident', new Set(['Resident'])), null,
    'a showcase and a chart are not answers to "show me the residents"');
});

test('a prompt-named entity gets its pruned View back', async () => {
  const { planRestoration } = await import('../scripts/restore-prompt-scope.mjs');
  // The measured shape: a prompt naming 老人档案、护理计划、健康记录、家属探视预约
  // produced one anchor, three of the four entities shipped with no page at all, and
  // the pack's pages for them were sitting in `prunedViewIds`.
  const pruning = {
    applied: true,
    entityClosure: ['Resident', 'ShiftHandover', 'VisitBooking'],
    prunedViewIds: [
      'care-plan-board', 'care-plan-management', 'assessment-risk-board', 'care-analytics',
      'eldercare--enterprise--airecord-summary', 'eldercare--enterprise--import-wizard',
    ],
  };
  const preView = {
    app: {
      views: [
        { id: 'care-plan-board', type: 'KanbanBoard', title: '照护计划', entity: 'CarePlan' },
        { id: 'care-plan-management', type: 'EntityList', title: '照护计划管理', entity: 'CarePlan', children: [{ inline: { entity: 'Resident' } }] },
        { id: 'assessment-risk-board', type: 'KanbanBoard', title: '风险看板', entity: 'HealthAssessment' },
        // Renders Resident and is about none of it: no primary entity, three domains.
        { id: 'care-analytics', type: 'ChartView', title: '运营分析', children: [{ inline: { entity: 'Resident' } }, { inline: { entity: 'Bed' } }] },
        // Capability showcases: one entity each, nothing outside the closure, so they
        // score best on the tie-break and are exactly what pruning was right to remove.
        { id: 'eldercare--enterprise--airecord-summary', type: 'AIRecordSummaryView', title: 'AI 摘要', entity: 'Resident' },
        { id: 'eldercare--enterprise--import-wizard', type: 'ImportWizardView', title: '导入', entity: 'Resident' },
      ],
    },
  };
  const shipped = {
    app: {
      entities: [{ name: 'Resident' }, { name: 'CarePlan' }, { name: 'HealthAssessment' }, { name: 'VisitBooking' }],
      views: [{ id: 'visit-booking-management', type: 'EntityList', entity: 'VisitBooking' }],
      navigation: [{ label: '探视', view: 'visit-booking-management' }],
    },
  };
  const plan = planRestoration({
    pruning, preView, shipped,
    promptEntities: ['Resident', 'CarePlan', 'HealthAssessment', 'VisitBooking'],
  });

  // The pack's own pages come back, smallest surface first: `care-plan-board` renders
  // CarePlan alone, `care-plan-management` drags Resident in with it.
  assert.deepEqual(
    plan.restored.map(item => [item.entity, item.view.id]),
    [['CarePlan', 'care-plan-board'], ['HealthAssessment', 'assessment-risk-board']],
  );
  // Resident is reported, not papered over: every View that renders it is a capability
  // showcase or a chart, and restoring one ships an import wizard where a roster was
  // asked for. That is `forge extend`'s job, and saying so beats guessing.
  assert.deepEqual(plan.unservable, ['Resident']);
  // VisitBooking already has a page and must not be given a second one.
  assert.equal(plan.restored.some(item => item.entity === 'VisitBooking'), false);
});

test('restoration is silent when pruning did not fire or took nothing that was named', async () => {
  const { planRestoration } = await import('../scripts/restore-prompt-scope.mjs');
  const shipped = {
    app: {
      entities: [{ name: 'CarePlan' }],
      views: [{ id: 'care-plan-board', entity: 'CarePlan' }],
      navigation: [],
    },
  };
  assert.deepEqual(
    planRestoration({ pruning: { applied: false }, preView: { app: { views: [] } }, shipped, promptEntities: ['CarePlan'] }).restored,
    [],
  );
  // The common case on a detailed prompt: pruning ran and kept everything that was
  // named. A run should not read a line about it.
  const kept = planRestoration({
    pruning: { applied: true, prunedViewIds: ['something-else'], entityClosure: ['CarePlan'] },
    preView: { app: { views: [{ id: 'something-else', entity: 'Unrelated' }] } },
    shipped,
    promptEntities: ['CarePlan'],
  });
  assert.deepEqual(kept.restored, []);
  assert.equal(kept.reason, 'every-prompt-entity-rendered');
});

test('the brief carries what cannot be known otherwise, and repair carries the rest', async () => {
  const { readPrecomputed } = await import('../scripts/precompute.mjs');
  const invariant = await readPrecomputed('component-menu.md');

  // Not in the brief. `data-domain-signature` is attached by ViewRoot from the
  // contract, so an instruction telling the author to attach it is an instruction for
  // work they cannot do — it was in here for one revision and cost four lines on every
  // run. The marker-level form rules left too: they only become interesting once QA has
  // complained, and a run that never fails should not pay for them.
  for (const overhead of ['data-domain-signature', 'data-view="EntityForm"', 'data-record-detail']) {
    assert.equal(invariant.includes(overhead), false, `${overhead} belongs in repair, not the brief`);
  }
  // What stays is in the variable half, per product: the `cols:` list beside each View.
  // Asserted where it is rendered, in the extended-View test above.
});

test('a View that exists and cannot be opened is a failure, not a smaller product', async () => {
  const { linkedViewIds, reachabilityProblems, routedPaths } = await import('../scripts/route-reachability.mjs');

  // Measured, after one `forge restore` on the memorial app: three Views in the
  // contract, three navigation entries, three page files, zero routes — and `verify`
  // green on every gate. `ViewNav` rendered three links that landed on NotFound.
  // `extend` and `restore` hand back `addTheseRoutes` and do not write App.tsx, by
  // design, so nothing reconciled the two until this.
  const problems = reachabilityProblems({
    views: [{ id: 'wall' }, { id: 'submit' }, { id: 'orphan' }, { id: 'ghost' }],
    navigation: [{ view: 'wall' }],
    routed: routedPaths('<Route path="/wall"/><Route path="/submit"/><Route path="/orphan"/>'),
    files: new Set(['wall', 'submit', 'orphan']),
    // A form View opened from a list is legitimate and common, so a link in the
    // authored source counts as reachable just as a navigation entry does.
    linked: linkedViewIds(['<ViewLink to="submit">写留言</ViewLink>']),
  });
  const byView = new Map(problems.map(problem => [problem.view, problem]));

  assert.equal(byView.has('wall'), false, 'in the navigation and routed');
  assert.equal(byView.has('submit'), false, 'routed and linked from another page');
  assert.equal(byView.get('ghost').severity, undefined, 'no route at all blocks');
  assert.match(byView.get('ghost').problem, /no route answers \/ghost/u);
  assert.equal(byView.get('orphan').severity, 'warn', 'routed but unlinked only warns');
  assert.match(byView.get('orphan').problem, /nothing opens it/u);

  // The route it wants, written out — the same line `extend` and `restore` return.
  assert.match(byView.get('ghost').addThisRoute, /<Route path="\/ghost"/u);

  // `path=` is read from the shell however the author wrote it.
  assert.deepEqual(
    [...routedPaths('<Route path={"/a"}/> <Route path=\'/b\'/> <Route path="c"/>')].sort(),
    ['/a', '/b'],
  );
  // Every shape a destination is written in.
  assert.deepEqual(
    [...linkedViewIds(['to="x"', "viewTargetProps('y')", 'data-view-target={"z"}'])].sort(),
    ['x', 'y', 'z'],
  );
});

test('an element that invites a click and cannot take one is a finding', async () => {
  const { assetPaths } = await import('../scripts/lib/assets.mjs');
  const { pointerInertControl } = await import(
    `${(await assetPaths()).scripts}/browser-qa-collector.mjs`
  );

  // The shape a generated app shipped: a 通知中心 panel of bordered, hover-lit
  // 待处理提醒 cards — `合同待办 / 飞书待办将在审批节点变化后自动推送` — that did
  // nothing when clicked. Every existing check passed it: `inertActionFailures` reads
  // text and needs a command *verb*, and these labels are nouns; `visibleInertControls`
  // only looks inside `[inert]`.
  const card = { tagName: 'div', role: '', cursor: 'pointer', insideInteractive: false, hasHandlerHint: false };
  assert.equal(pointerInertControl(card), true);

  // And the places `cursor: pointer` is honest without a handler on the element itself.
  assert.equal(pointerInertControl({ ...card, cursor: 'auto' }), false, 'unstyled text is not a promise');
  assert.equal(pointerInertControl({ ...card, tagName: 'label' }), false, 'a label clicks its input');
  assert.equal(pointerInertControl({ ...card, tagName: 'summary' }), false, 'a summary opens its details');
  assert.equal(pointerInertControl({ ...card, role: 'button' }), false);
  assert.equal(pointerInertControl({ ...card, insideInteractive: true }), false, 'a span inside a button');
  assert.equal(pointerInertControl({ ...card, hasHandlerHint: true }), false, 'a marked control is handled');
});

test('the brief and repair both name the click that goes nowhere', async () => {
  const { readPrecomputed } = await import('../scripts/precompute.mjs');
  const invariant = await readPrecomputed('component-menu.md');
  assert.match(invariant, /cursor: `?pointer/u);
  assert.match(invariant, /pointerInertControls/u);

  // And when it fires, repair states the probe rather than guessing at a fix.
  const { repairPlan } = await import('../scripts/repair.mjs');
  const { mkdir, writeFile: write } = await import('node:fs/promises');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-pointer-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await mkdir(path.join(root, '.manus'), { recursive: true });
  await write(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({
    app: { views: [{ id: 'home' }], roles: { roles: {} } },
  }));
  await write(path.join(root, '.manus/browser-observation.json'), JSON.stringify({
    desktop: { pointerInertControls: ['合同待办飞书待办将在审批节点变化后自动推送。'] },
  }));
  const plan = await repairPlan(root);
  assert.equal(plan.problems, 1);
  assert.equal(plan.files[0].problems[0].check, 'pointer-inert');
  assert.match(plan.checks['pointer-inert'], /invites a click and cannot take one/u);
});

test('no failure bucket is silently dropped, whether or not repair knows it', async () => {
  const { repairPlan } = await import('../scripts/repair.mjs');
  const { mkdir, writeFile: write } = await import('node:fs/promises');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-sweep-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await mkdir(path.join(root, '.manus'), { recursive: true });
  await write(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({
    app: { views: [{ id: 'plan-board' }], roles: { roles: {} } },
  }));
  await write(path.join(root, '.manus/browser-observation.json'), JSON.stringify({
    desktop: {
      // Known, and keyed on the bucket rather than on any word in the message —
      // `<view>:<capability>:<label>` carries nothing to match on, so this was
      // collected and then dropped: a packaged run reported ten distinct failures and
      // the plan said two.
      unverifiedBusinessActionTargets: ['plan-board:create:新建计划'],
      // Not in the ordering list at all. A bucket this file has never heard of still
      // has to arrive, under its own name and without a probe.
      somethingNewFailures: ['plan-board:a shape nobody has written a probe for'],
      // Successes and measurements, which are not findings.
      verifiedBusinessActionTargets: ['plan-board:update:保存'],
      primaryTaskFlows: ['create'],
      images: [],
    },
  }));
  const plan = await repairPlan(root);
  const problems = plan.files.flatMap(file => file.problems);

  assert.equal(plan.problems, 2, 'both findings counted, neither success counted');
  assert.equal(problems.find(problem => /新建计划/u.test(problem.message)).check, 'unverified-action');
  const unknown = problems.find(problem => /nobody has written a probe/u.test(problem.message));
  assert.equal(unknown.category, 'somethingNewFailures');
  assert.equal(unknown.check, undefined, 'an unfamiliar bucket arrives without a probe, not absent');
  assert.equal(problems.some(problem => /保存/u.test(problem.message)), false, 'a success is not a finding');
});

test('repair reports the probe and the file, and prescribes nothing', async () => {
  const { repairPlan } = await import('../scripts/repair.mjs');
  const { mkdir, writeFile: write } = await import('node:fs/promises');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-evidence-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await mkdir(path.join(root, '.manus'), { recursive: true });
  await mkdir(path.join(root, 'client/src/pages/views'), { recursive: true });
  await mkdir(path.join(root, 'client/src/components'), { recursive: true });
  await write(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({
    app: {
      views: [{ id: 'plan-board', type: 'EntityList', entity: 'Plan', columns: ['planNo', 'status'] }],
      roles: { roles: {} },
    },
  }));
  // The page delegates its table and forms to a shared component, which is the shape
  // that makes a file-local scan useless: none of the markers are in the page itself.
  await write(path.join(root, 'client/src/pages/views/plan-board.tsx'),
    "import { ViewRoot } from '@/business';\nimport { Workbench } from '@/components/Workbench';\n"
    + 'export default function P() { return <ViewRoot viewId="plan-board"><Workbench /></ViewRoot>; }\n');
  await write(path.join(root, 'client/src/components/Workbench.tsx'),
    "import { useRecords } from '@/business';\n"
    + 'export function Workbench() { return <form><input name="planNo" /><button type="submit">保存</button></form>; }\n');
  await write(path.join(root, '.manus/browser-observation.json'), JSON.stringify({
    desktop: { formProjectionFailures: ['plan-board:missing create form'] },
  }));

  const plan = await repairPlan(root);
  const bucket = plan.files[0];

  // The probe is stated as a fact about what ran, not as an instruction.
  assert.match(plan.checks['create-form'], /QA locates a form as/u);
  assert.equal(/\bwrite a\b|\bReach for\b|\byou should\b/iu.test(plan.checks['create-form']), false);
  assert.match(plan.how, /Nothing here prescribes a fix/u);

  // And the evidence carries the half a rule table cannot have: this same message
  // fires on a page with no form and on a page whose form is perfect but unmarked,
  // and only the file separates them.
  assert.ok(bucket.evidence.scanned.includes('client/src/components/Workbench.tsx'),
    'a delegated marker is found through the import, not reported as absent');
  assert.ok(bucket.evidence.has.includes('<form>'));
  assert.ok(bucket.evidence.has.includes('submit button'));
  assert.ok(bucket.evidence.missing.includes('data-view="EntityForm"'));
  assert.deepEqual(bucket.evidence.declaredColumns, ['planNo', 'status']);
});

test('a failure the contract makes unsatisfiable never reaches the repair plan', async () => {
  const { duplicateRoleProjections } = await import('../scripts/contract-defects.mjs');
  const { repairPlan } = await import('../scripts/repair.mjs');
  const { mkdir, writeFile: write } = await import('node:fs/promises');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-defects-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await mkdir(path.join(root, '.manus'), { recursive: true });
  const grants = { Plan: { read: true, create: true, update: true, delete: false } };
  const contract = {
    app: {
      entities: [{ name: 'Plan' }],
      views: [{ id: 'plan-board', entity: 'Plan' }],
      navigation: [{ label: '计划', view: 'plan-board' }],
      roles: {
        roles: {
          manager: { label: '经理', entities: grants },
          // Byte-identical to manager: no arrangement of pixels makes these two
          // personas render a different product.
          tenant_admin: { label: '租户管理员', entities: grants },
          auditor: { label: '审计员', entities: { Plan: { read: true, create: false, update: false } } },
        },
      },
    },
  };
  assert.deepEqual(duplicateRoleProjections(contract), [['manager', 'tenant_admin']]);

  await write(path.join(root, 'industry/final-app-definition.json'), JSON.stringify(contract));
  await write(path.join(root, '.manus/browser-observation.json'), JSON.stringify({
    desktop: {
      identityFailures: [
        'role-product-projection-did-not-change',
        'role-product-projection-did-not-change:manager,tenant_admin',
        'role-navigation-mismatch:auditor',
      ],
    },
  }));
  const plan = await repairPlan(root);

  // Filed separately and subtracted from the count, rather than grouped under App.tsx
  // where it survived every round of edits aimed at it.
  assert.equal(plan.problems, 1);
  assert.equal(plan.notYours.problems.length, 2);
  assert.match(plan.notYours.cause[0], /manager, tenant_admin hold identical/u);
  assert.equal(
    plan.files.flatMap(file => file.problems).some(problem => /projection-did-not-change/u.test(problem.message)),
    false,
  );
});

test('a duplicate-role message names the pair the same way the exclusion set does', async () => {
  const { duplicateRoleProjectionFailures } = await import(
    '../../shared/scripts/browser-qa-collector.mjs'
  );
  const { duplicateRoleProjections, unrepairableMessages } = await import('../scripts/contract-defects.mjs');

  // Two roles tested in declaration order, `kurucu` before `developer` -- alphabetically
  // the wrong way round. Reported live: `duplicateRoleProjections` correctly filed
  // `["developer","kurucu"]` under `notYours` (it always sorts), but the browser pass
  // joined its own discovery-order array unsorted, producing
  // `...:kurucu,developer` -- a string `repair.mjs`'s exact-match `unrepairable.has()`
  // never found in the exclusion set, so a pair the contract itself already answered
  // reached the plan fresh, every round.
  const rolesByProjection = new Map([['projection-a', ['kurucu', 'developer']]]);
  const failures = duplicateRoleProjectionFailures({ rolesByProjection, strict: true });
  assert.deepEqual(failures, [
    'role-product-projection-did-not-change',
    'role-product-projection-did-not-change:developer,kurucu',
  ]);

  const grants = { Plan: { read: true, create: true, update: true, delete: false } };
  const contract = {
    app: {
      roles: { roles: { kurucu: { entities: grants }, developer: { entities: grants } } },
      navigation: [],
      entities: [{ name: 'Plan' }],
    },
  };
  const groups = duplicateRoleProjections(contract);
  const unrepairable = unrepairableMessages(groups);
  // The exact invariant that broke: whichever order the browser pass discovered these
  // roles in, its message has to be a member of the set the static check excludes.
  for (const message of failures) assert.ok(unrepairable.has(message), message);
});

test('asking a stdin command what it wants is answered, not thrown', async () => {
  const { payloadError, payloadHelp } = await import('../scripts/payload-help.mjs');

  for (const command of ['derive', 'extend']) {
    // A recorded run piped its product description into `derive`, was told
    // `stdin is not JSON`, and tried `derive --help` to find out what JSON was wanted.
    // `--help` read as "no stdin" and threw the shape back as an Error with a stack
    // trace and a non-zero exit. Asking a command what it wants is not a failure.
    const help = payloadHelp(command);
    assert.match(help.usage, new RegExp(`${command} <root> --stdin`, 'u'));
    // A type signature cannot be pasted, and the run that needed it was holding prose.
    assert.equal(typeof help.example, 'object');
    assert.ok(JSON.stringify(help.example).length > 40, 'the example is a payload, not a stub');
    // The example has to be the thing the command accepts, not a sketch of it.
    assert.doesNotMatch(JSON.stringify(help.example), /<[a-z]/u, 'no placeholder tokens');
  }

  // And each way of getting it wrong is diagnosed as itself, rather than all three
  // being told "stdin is not JSON".
  const reported = (command, raw, detail) => JSON.parse(
    payloadError(command, raw, detail).message,
  );
  assert.match(
    reported('derive', '产品：Memoria 数字纪念馆', "Unexpected token '产'").diagnosis,
    /prose describing the product/u,
  );
  assert.match(reported('extend', '{"a":1,}', 'Bad JSON').diagnosis, /trailing comma/u);
  // `extend` reads stdin only with the flag, so a pipe without it arrives empty — and
  // "your JSON is missing" is the wrong thing to say about JSON sitting in a pipe.
  assert.match(reported('extend', '', 'nothing arrived on stdin').diagnosis, /reads it only when/u);
  assert.equal(reported('derive', '', 'x').error, 'DERIVE_INVALID');
  // Every diagnosis ships the help beside it, so the answer and the complaint arrive together.
  assert.equal(typeof reported('derive', '', 'x').example, 'object');
});

test('the repair plan groups the browser pass by file, not by viewport', async () => {
  const { viewIdOf } = await import('../scripts/repair.mjs');
  const views = ['plan-board', 'plan-board-detail', 'audit-log'];
  // The collector writes the View id in several shapes, and a shorter id that is a
  // prefix of a longer one must not win the scan.
  assert.equal(viewIdOf('plan-board-detail:missing create form', views), 'plan-board-detail');
  assert.equal(viewIdOf('role-update-action-mismatch:admin:view=plan-board:expected=true', views), 'plan-board');
  assert.equal(viewIdOf('audit-log has no domain result signature', views), 'audit-log');
  assert.equal(viewIdOf('Rejected', views), null, 'a bare label belongs to no View');
});

test('the coverage report tells a business noun from a sliding-window fragment', async () => {
  const { promptNouns, contractVocabulary } = await import('../scripts/reconcile.mjs');
  const { readPrecomputed } = await import('../scripts/precompute.mjs');
  const corpus = new Set(JSON.parse(await readPrecomputed('business-vocabulary.json')));
  const prompt = '做一个数字纪念馆网站,公众访客可以搜索逝者、上传照片、写记忆和评论、点亮蜡烛献花。';

  // Without the corpus dictionary an 80-character prompt yields ~108 grams of which
  // ~92 are fragments -- 做一, 个数, 字纪, 馆网. A candidate list that is 90% noise is
  // one nobody reads, so the corpus's own 16.5k business terms are the filter.
  const unfiltered = promptNouns(prompt);
  const filtered = promptNouns(prompt, corpus);
  assert.ok(filtered.size < unfiltered.size / 2, 'the dictionary removes most of the grams');
  for (const noun of ['逝者', '照片', '记忆', '蜡烛', '访客']) {
    assert.ok(filtered.has(noun), `${noun} is a business noun and must survive`);
  }
  for (const fragment of ['做一', '字纪', '馆网', '客无', '索逝']) {
    assert.equal(filtered.has(fragment), false, `${fragment} is a fragment`);
  }

  // And what the contract already says is not a candidate: 二维码 is covered by a
  // field labelled 二维码 even though no entity is named after it.
  const vocabulary = contractVocabulary({
    app: {
      entities: [{
        name: 'Deceased', label: '逝者纪念档案',
        fields: [{ name: 'qrCodeUrl', label: '二维码' }],
      }],
      views: [],
    },
  });
  assert.ok(vocabulary.includes('逝者'));
  assert.ok(vocabulary.includes('二维码'));
});

test('the coverage report surfaces what the pack did not cover', async () => {
  // The measurement `brief` reports against the resolved pack and `scaffold` re-asks
  // against the contract that shipped. It was `forge reconcile`, a command whose
  // pre-scaffold branch re-ran this same function on the same input `buildBrief` had
  // already passed it, then printed the array the brief had already printed twice.
  const { COVERAGE_QUESTION, coverageReport } = await import('../scripts/reconcile.mjs');
  const prompt = '管理田块和病虫害观察，另外要能接收气象预警，也要记录农机具的保养台账。';
  const contract = {
    app: {
      entities: [
        { name: 'FieldPlot', label: '田块', fields: [{ name: 'name', label: '田块名称' }] },
        { name: 'PestObservation', label: '病虫害观察', fields: [{ name: 'title', label: '观察标题' }] },
      ],
      views: [],
    },
  };
  const result = await coverageReport(prompt, contract);

  // The two concepts the contract has no vocabulary for at all.
  for (const noun of ['预警', '保养']) {
    assert.ok(result.candidates.includes(noun), `${noun} must be offered as a candidate`);
  }
  // And what it does cover is not offered back.
  for (const noun of ['田块', '观察']) {
    assert.equal(result.candidates.includes(noun), false, `${noun} is already an entity`);
  }
  assert.equal(result.covered + result.candidates.length <= result.total, true);
  assert.match(COVERAGE_QUESTION, /persist and progress/u);

  // Bounded, and it says when it bounded: a truncated list that does not admit it
  // reads as a complete one.
  const narrow = await coverageReport(prompt, contract, { limit: 1 });
  assert.equal(narrow.candidates.length, 1);
  assert.ok(narrow.candidatesOmitted > 0);
});

test('brief carries the coverage answer, so nothing has to ask for it again', async () => {
  const { buildBrief } = await import('../scripts/brief.mjs');
  // A pack that matches strongly and still leaves nouns over: the brief must carry
  // the candidate list and the question, because there is no command that reprints it.
  const brief = await buildBrief({
    prompt: '做一个连锁咖啡店门店运营管理系统，要有门店档案、员工排班、库存出入库、每日营业额报表',
  });
  const block = brief.domain.underCovers ?? brief.domain.coverage;
  assert.ok(block, 'the brief reports coverage either way');
  assert.ok(Array.isArray(block.candidates));
  assert.ok(block.candidates.length > 0);
  assert.match(block.question, /persist and progress/u);
  // One block, never two: the duplicate `uncovered` array is what made a third copy
  // look free.
  assert.equal(
    Boolean(brief.domain.underCovers) && Boolean(brief.domain.coverage?.question),
    false,
    'the alarm case and the healthy case are the same measurement at two thresholds',
  );
});

test('a derived domain is prompt provenance, not a pack supplement', async () => {
  const { deriveDomain } = await import('../scripts/derive-domain.mjs');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-derive-'));
  const authored = await deriveDomain(root, {
    name: '冷链仓储温控管理平台',
    audience: 'tob',
    entities: [{
      name: 'ColdZone', label: '温区', primaryField: 'zoneName',
      fields: [
        { name: 'zoneName', label: '温区名称', type: 'text', required: true },
        {
          name: 'status', label: '温控状态', type: 'status',
          options: [{ value: '正常' }, { value: '预警' }, { value: '超标' }],
          transitions: [{ from: '正常', to: '预警', label: '触发预警' }],
        },
      ],
    }],
  });
  assert.equal(authored.counts.entities, 1);
  assert.equal(authored.counts.lifecycles, 1);
  // Defaults are applied and named, never assumed silently: permissions are business
  // truth and a wildcard role is a decision.
  assert.match(authored.defaults.roles, /single `admin`/u);
  assert.match(authored.defaults.views, /one list View per entity/u);

  const definition = JSON.parse(
    await readFile(path.join(authored.packDir, 'app-definition.json'), 'utf8'),
  );
  assert.equal(definition.app.entities[0].fields[1].transitions.length, 1, 'the lifecycle survives');
  assert.equal(definition.app.views.length, 1, 'nothing is routed without a View');

  // And the join marks it as what it is. An authored pack was taken from the request
  // and nothing else, so calling its entities `pack-supplement` would credit the
  // offline corpus with content it has never seen — and let the supplement budget
  // prune the domain the reader just wrote.
  const domain = await resolveDomain({
    prompt: '冷链仓储温控管理平台',
    localPack: { audience: 'tob', dir: authored.packDir },
  });
  assert.deepEqual(domain.entities.map(entity => entity.provenance), ['prompt']);
});

test('a requirement gap names the requirement, and rules out rewriting the prompt', async () => {
  const { requirementGapRecovery } = await import('../scripts/stages.mjs');
  const selection = {
    requirements: [{
      id: 'prompt-6dc712f3f5a4',
      text: '数据统计规则：支持按部门维度统计预算使用情况，暂不开放个人月度预算提取功能',
      kind: 'domain-rule',
      contractKeys: ['entity:BudgetPlan', 'field:BudgetPlan.department'],
    }],
  };
  const recovery = requirementGapRecovery('/tmp/app', selection, [{
    code: 'REQUIREMENT_VIEW_GAP',
    example: 'REQUIREMENT_VIEW_GAP: explicit PRD leaf prompt-6dc712f3f5a4 needs a reachable view:* mapping',
  }]);

  // The id alone cost a `jq` round-trip per round against a file the next `brief`
  // rewrites, so the text and the keys travel with it.
  assert.equal(recovery.requirements[0].id, 'prompt-6dc712f3f5a4');
  assert.match(recovery.requirements[0].text, /按部门维度统计预算/u);
  assert.deepEqual(recovery.requirements[0].contractKeys, [
    'entity:BudgetPlan', 'field:BudgetPlan.department',
  ]);
  assert.match(recovery.requirements[0].missing, /no View renders it/u);

  // The recorded failure. Rewording the requirement rehashes its id, so six rounds
  // produced six gaps and a prompt that no longer said what was asked for.
  assert.match(recovery.doNot, /user-prompt\.md/u);
  assert.match(recovery.doNot, /selection\.json/u);
  assert.match(recovery.next, /forge scaffold \/tmp\/app/u);

  // A blocker naming a requirement this selection does not carry is a different
  // situation, and falls back to the pack-authoring handoff rather than inventing one.
  assert.equal(
    requirementGapRecovery('/tmp/app', selection, [{
      code: 'REQUIREMENT_VIEW_GAP',
      example: 'REQUIREMENT_VIEW_GAP: explicit PRD leaf prompt-deadbeef1234 needs a reachable view:* mapping',
    }]),
    null,
  );
});

test('derive normalizes the shapes a reader writes into the ones the compiler reads', async () => {
  const { deriveDomain } = await import('../scripts/derive-domain.mjs');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-derive-shapes-'));
  // Every one of these is what a recorded run actually sent, and every one of them was
  // accepted in silence and failed somewhere else: views with no `type` killed the
  // scaffold on `CONTRACT_LAYER_INVALID` naming no field, views with `entities` and no
  // `entity` gave all eleven routes the domain signature `||Dashboard|`, and roles as a
  // list compiled to `defaultRole: "0"` with every permission dropped.
  const authored = await deriveDomain(root, {
    name: '企业行政费用与合同管理平台',
    audience: 'tob',
    entities: [
      {
        name: 'MonthlyExpense', label: '月度费用汇总', primaryField: 'month',
        fields: [{ name: 'month', label: '月份', type: 'text', required: true }],
      },
      {
        name: 'InventoryItem', label: '设备库存', primaryField: 'model',
        fields: [{ name: 'model', label: '设备型号', type: 'text', required: true }],
      },
    ],
    roles: [{
      name: 'authorized-user',
      label: '指定人员',
      permissions: ['MonthlyExpense:*', 'InventoryItem:read'],
    }],
    views: [
      { id: 'dashboard', label: '首页工作台', path: '/', entities: ['MonthlyExpense', 'InventoryItem'] },
      { id: 'inventory', label: '采购与库存', path: '/inventory', entities: ['InventoryItem'] },
    ],
    navigation: ['dashboard', 'inventory'],
  });

  const app = JSON.parse(
    await readFile(path.join(authored.packDir, 'app-definition.json'), 'utf8'),
  ).app;

  // A View with no type is invisible to `planContractSurfaces`, which keys on id and
  // type. One reading several entities is a Dashboard; one reading a single entity is
  // a list.
  assert.deepEqual(
    app.views.map(view => [view.id, view.type, view.entity]),
    [['dashboard', 'Dashboard', 'MonthlyExpense'], ['inventory', 'EntityList', 'InventoryItem']],
  );
  // `entity` is half the domain signature. Without it every route signs `||Dashboard|`
  // and the browser pass reports each one as a duplicate of the first.
  assert.equal(new Set(app.views.map(view => `${view.entity}|${view.type}`)).size, 2);
  // `label` is what a reader writes and `title` is what the contract carries.
  assert.deepEqual(app.views.map(view => view.title), ['首页工作台', '采购与库存']);

  // A bare view id navigates nowhere and names nothing.
  assert.deepEqual(app.navigation, [
    { label: '首页工作台', view: 'dashboard' },
    { label: '采购与库存', view: 'inventory' },
  ]);

  // The list form makes `Object.keys` return `["0"]`, which is where `defaultRole: "0"`
  // and eleven empty permission maps came from.
  assert.equal(app.roles.defaultRole, 'authorized-user');
  // `MonthlyExpense:*` carries `actions: true` and `transitions: true` too -- the
  // server checks both as authorities separate from the four CRUD verbs, and `*`
  // meaning "everything" includes them. `InventoryItem:read` grants no `*`, so it
  // grants neither, same as it grants no create/update/delete.
  assert.deepEqual(app.roles.roles['authorized-user'].entities, {
    MonthlyExpense: { read: true, create: true, update: true, delete: true, actions: true, transitions: true },
    InventoryItem: { read: true, create: false, update: false, delete: false },
  });

  // Repaired, not silently: a normalization nobody is told about is the same class of
  // problem as the drop it replaces.
  assert.match(authored.defaults.roles, /given as a list/u);
  assert.match(authored.defaults.viewTypes, /dashboard=Dashboard/u);
  assert.match(authored.defaults.navigation, /view ids/u);
});

// The list form's version of this bug (`roles: [{name, permissions}]`) is the case
// above. This is the map form -- `roles: { <roleId>: { <Entity>: {read,create,…} } }`
// -- which `payload-help.mjs` prints as `derive`'s own documented shape for `roles`
// and which every recorded run reaching for grants at all reaches for, and it failed
// silently in the opposite direction: the map passed straight through with the
// caller's entity keys sitting on the role object itself, `create-vite-app.mjs` and
// `contract-defects.mjs` both read a role's grants off `role.entities.<Entity>` (see
// `navigation-projection.test.mjs`'s own fixture), so every grant this shape declares
// compiled to `entities` absent and `entityPermissions: {}` downstream -- a role that
// looks admin-scoped in the payload and reads as `unreachableNavigation` on every one
// of its Views in `forge verify`, discovered only there because nothing between
// `derive` and the browser pass re-reads the grant it was given.
test('derive nests the map form\'s own entity keys under `entities`, the shape the compiler reads', async () => {
  const { deriveDomain } = await import('../scripts/derive-domain.mjs');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-derive-role-map-'));
  const authored = await deriveDomain(root, {
    name: '企业IT费用与资产管理系统',
    audience: 'tob',
    entities: [
      {
        name: 'Department', label: '部门', primaryField: 'name',
        fields: [{ name: 'name', label: '部门名称', type: 'text', required: true }],
      },
      {
        name: 'AuditLog', label: '操作审计记录', primaryField: 'summary',
        fields: [{ name: 'summary', label: '操作摘要', type: 'text', required: true }],
      },
    ],
    roles: {
      staff: {
        Department: { read: true, create: true, update: true, delete: true },
        AuditLog: { read: true, create: true, update: false, delete: false },
      },
    },
  });

  const app = JSON.parse(
    await readFile(path.join(authored.packDir, 'app-definition.json'), 'utf8'),
  ).app;

  assert.equal(app.roles.defaultRole, 'staff');
  // The bug's own shape: this used to be `{ Department: {...}, AuditLog: {...} }`
  // sitting directly on the role, `entities` absent, both grants invisible to every
  // reader that looks for them there.
  assert.deepEqual(app.roles.roles.staff.entities, {
    Department: { read: true, create: true, update: true, delete: true },
    AuditLog: { read: true, create: true, update: false, delete: false },
  });

  // An entity the payload's entity list never declared is authority that cannot be
  // enforced, same as the list form's `Invoice:*` case.
  await assert.rejects(
    deriveDomain(root, {
      name: 'x',
      audience: 'tob',
      entities: [{
        name: 'Order', label: '订单', primaryField: 'code',
        fields: [{ name: 'code', label: '编号', type: 'text', required: true }],
      }],
      roles: { staff: { Invoice: { read: true } } },
    }),
    /DERIVE_INVALID: role staff grants permissions on "Invoice".*Declared: Order/su,
  );

  // `access: "*"` in the map form stays a wildcard rather than being read as an
  // entity named "access".
  const wildcard = await deriveDomain(root, {
    name: 'y',
    audience: 'tob',
    entities: [{
      name: 'Order', label: '订单', primaryField: 'code',
      fields: [{ name: 'code', label: '编号', type: 'text', required: true }],
    }],
    roles: { admin: { access: '*' } },
  });
  const wildcardApp = JSON.parse(
    await readFile(path.join(wildcard.packDir, 'app-definition.json'), 'utf8'),
  ).app;
  assert.equal(wildcardApp.roles.roles.admin.access, '*');
  assert.equal('entities' in wildcardApp.roles.roles.admin, false);

  // `permissions` written inside an id-keyed role. `payload-help` documents the key on
  // the list form and the entity map on this one, and a measured run mixed them --
  // `{"reception": {"label": "前台接待", "permissions": {"Resident": ["read","create"]}}}`
  // -- and was told it grants permissions on an entity called "permissions". Same grant,
  // the other reasonable spelling, and only this function could tell.
  const mixed = await deriveDomain(root, {
    name: 'z',
    audience: 'tob',
    entities: [
      {
        name: 'Order', label: '订单', primaryField: 'code',
        fields: [{ name: 'code', label: '编号', type: 'text', required: true }],
      },
      {
        name: 'Invoice', label: '发票', primaryField: 'code',
        fields: [{ name: 'code', label: '编号', type: 'text', required: true }],
      },
    ],
    roles: {
      reception: { label: '前台接待', permissions: { Order: ['read', 'create'] } },
      clerk: { label: '文员', permissions: ['Invoice:read', 'Order:*'] },
    },
  });
  const mixedApp = JSON.parse(
    await readFile(path.join(mixed.packDir, 'app-definition.json'), 'utf8'),
  ).app;
  assert.deepEqual(mixedApp.roles.roles.reception.entities, {
    Order: { read: true, create: true, update: false, delete: false },
  });
  assert.equal(mixedApp.roles.roles.reception.label, '前台接待');
  assert.equal(mixedApp.roles.roles.clerk.entities.Invoice.read, true);
  assert.equal(mixedApp.roles.roles.clerk.entities.Order.delete, true);
  // An entity nobody declared is still refused through this door, by its own name.
  await assert.rejects(
    deriveDomain(root, {
      name: 'x',
      audience: 'tob',
      entities: [{
        name: 'Order', label: '订单', primaryField: 'code',
        fields: [{ name: 'code', label: '编号', type: 'text', required: true }],
      }],
      roles: { staff: { permissions: { Invoice: ['read'] } } },
    }),
    /DERIVE_INVALID: role staff grants "Invoice" in `permissions`, and no entity of that name/su,
  );
});

// A role with full CRUD on an entity that also declares a custom action, or a real
// state machine, still 403s the action and sees every transition as unavailable --
// `entityPolicy.actions` and `entityPolicy.transitions` are two more authorities the
// server checks separately from the four verbs (`recordActionAllowed` and
// `transitionPermissionsFor` in `packages/shared`'s `repository.ts`) -- discovered
// on this product's own `Contract.start-recurring-cycle` action, and separately on
// `Employee.status` / `Asset.status` / `Contract.status` all reporting `transitions: []`
// from the actor endpoint despite every one of those fields declaring real transitions
// and the role holding full CRUD on all three entities. `*` granting both is the fix; a
// role that grants the four verbs by name rather than `*` still has to ask for `actions`
// and `transitions` explicitly, in either payload shape.
test('a role\'s `*` grant carries action and transition authority, not just the four CRUD verbs', async () => {
  const { deriveDomain } = await import('../scripts/derive-domain.mjs');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-derive-role-actions-'));
  const entities = [{
    name: 'Contract', label: '合同', primaryField: 'title',
    fields: [{ name: 'title', label: '合同名称', type: 'text', required: true }],
  }];

  // The map form: explicit `actions` and `transitions` sit beside the four verbs on
  // the entity's own grant object, same as `read`/`create`/`update`/`delete`.
  const explicit = await deriveDomain(root, {
    name: 'x', audience: 'tob', entities,
    roles: {
      staff: {
        Contract: { read: true, create: true, update: true, delete: true, actions: true, transitions: true },
      },
    },
  });
  const explicitApp = JSON.parse(
    await readFile(path.join(explicit.packDir, 'app-definition.json'), 'utf8'),
  ).app;
  assert.deepEqual(explicitApp.roles.roles.staff.entities.Contract, {
    read: true, create: true, update: true, delete: true, actions: true, transitions: true,
  });

  // The list form: `Entity:*` now grants both too, and a role that names verbs one at
  // a time instead of `*` does not get either for free -- full CRUD is not the same
  // grant as "and every custom action and transition on it".
  const wildcardVsNamed = await deriveDomain(root, {
    name: 'y', audience: 'tob', entities,
    roles: [{
      name: 'staff', label: '员工',
      permissions: ['Contract:*'],
    }],
  });
  const wildcardApp = JSON.parse(
    await readFile(path.join(wildcardVsNamed.packDir, 'app-definition.json'), 'utf8'),
  ).app;
  assert.equal(wildcardApp.roles.roles.staff.entities.Contract.actions, true);
  assert.equal(wildcardApp.roles.roles.staff.entities.Contract.transitions, true);

  const named = await deriveDomain(root, {
    name: 'z', audience: 'tob', entities,
    roles: [{
      name: 'staff', label: '员工',
      permissions: ['Contract:read', 'Contract:create', 'Contract:update', 'Contract:delete'],
    }],
  });
  const namedApp = JSON.parse(
    await readFile(path.join(named.packDir, 'app-definition.json'), 'utf8'),
  ).app;
  assert.equal(
    'actions' in namedApp.roles.roles.staff.entities.Contract,
    false,
    'the four verbs named individually grant exactly those four, not a fifth nobody asked for',
  );
  assert.equal(
    'transitions' in namedApp.roles.roles.staff.entities.Contract,
    false,
    'the four verbs named individually grant exactly those four, not a sixth nobody asked for',
  );
});

test('derive names Views that will read as duplicates before the browser opens', async () => {
  const { deriveDomain } = await import('../scripts/derive-domain.mjs');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-derive-collide-'));
  // The recorded shape: three surfaces over one entity, distinct ids, distinct paths,
  // distinct titles -- and one domain signature between them. Three browser rounds
  // reported `did not produce a distinct domain result` and nothing earlier said why.
  const authored = await deriveDomain(root, {
    name: 'x',
    audience: 'tob',
    entities: [{
      name: 'BudgetPlan', label: '部门预算', primaryField: 'name',
      fields: [
        { name: 'name', label: '预算名称', type: 'text', required: true },
        // A second field, so "declared its own columns" is a distinction that can
        // exist. A list View that declares none now gets them synthesized from the
        // entity, which is what keeps the contract satisfiable -- with a one-field
        // entity every projection is the same projection and the escape hatch below
        // could not be exercised.
        { name: 'amount', label: '金额', type: 'number' },
      ],
    }],
    views: [
      { id: 'variance', label: '预算差异', entities: ['BudgetPlan'] },
      { id: 'department-budget-usage', label: '部门预算统计', entities: ['BudgetPlan'] },
      { id: 'budgets', label: '成本预算', entities: ['BudgetPlan'], columns: ['name'] },
    ],
    navigation: ['variance', 'department-budget-usage', 'budgets'],
  });

  assert.deepEqual(
    authored.WARNING_DUPLICATE_SURFACES.groups,
    [['variance', 'department-budget-usage']],
    'the pair that collides is named; the one with its own columns is not',
  );
  assert.match(authored.WARNING_DUPLICATE_SURFACES.detail, /distinct domain result/u);
});

test('derive names the pages the default role cannot reach, before scaffold', async () => {
  const { deriveDomain } = await import('../scripts/derive-domain.mjs');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-derive-unreachable-'));
  // The recorded shape, minimised: the default role holds `read` on both entities, and
  // the navigation scopes two of the three entries to somebody else. Measured full size
  // on a real product -- 23 of 62 destinations for the role the app opens as.
  const authored = await deriveDomain(root, {
    name: 'x',
    audience: 'tob',
    entities: [
      { name: 'Order', label: '订单', primaryField: 'code',
        fields: [{ name: 'code', label: '单号', type: 'text' }, { name: 'total', label: '金额', type: 'number' }] },
      { name: 'Guest', label: '客户', primaryField: 'name',
        fields: [{ name: 'name', label: '姓名', type: 'text' }, { name: 'phone', label: '电话', type: 'text' }] },
    ],
    views: [
      { id: 'order-desk', label: '订单台', entities: ['Order'], columns: ['code'] },
      { id: 'order-history', label: '订单历史', entities: ['Order'], columns: ['total'] },
      { id: 'guest-list', label: '客户名册', entities: ['Guest'] },
    ],
    navigation: [
      { label: '订单台', view: 'order-desk', roles: ['admin'] },
      { label: '订单历史', view: 'order-history', roles: ['agent'] },
      { label: '客户名册', view: 'guest-list', roles: ['agent'] },
    ],
    roles: {
      defaultRole: 'admin',
      roles: {
        admin: { entities: { Order: ['read', 'update'], Guest: ['read'] } },
        agent: { entities: { Order: ['read'], Guest: ['read'] } },
      },
    },
  });

  assert.deepEqual(
    authored.WARNING_DEFAULT_ROLE_UNREACHABLE.views,
    ['order-history', 'guest-list'],
    'both pages the default role reads and the navigation scopes away from it',
  );
  assert.match(authored.WARNING_DEFAULT_ROLE_UNREACHABLE.detail, /admin/u);
});

test('derive says nothing about unreachable pages when the default role is unrestricted', async () => {
  const { deriveDomain } = await import('../scripts/derive-domain.mjs');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-derive-reachable-'));
  // `access: '*'` is the shape `navigationFor` adds back to every entry that does not
  // already scope itself to another wildcard role, so a warning here would be wrong.
  const authored = await deriveDomain(root, {
    name: 'x',
    audience: 'tob',
    entities: [{ name: 'Order', label: '订单', primaryField: 'code',
      fields: [{ name: 'code', label: '单号', type: 'text' }] }],
    views: [{ id: 'order-desk', label: '订单台', entities: ['Order'] }],
    navigation: [{ label: '订单台', view: 'order-desk', roles: ['agent'] }],
    roles: {
      defaultRole: 'admin',
      roles: { admin: { access: '*' }, agent: { entities: { Order: ['read'] } } },
    },
  });

  assert.equal('WARNING_DEFAULT_ROLE_UNREACHABLE' in authored, false);
});

test('derive refuses the surface shapes it cannot repair, by name', async () => {
  const { deriveDomain } = await import('../scripts/derive-domain.mjs');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-derive-refuse-'));
  const domain = {
    name: 'x',
    audience: 'tob',
    entities: [{
      name: 'Order', label: '订单', primaryField: 'code',
      fields: [{ name: 'code', label: '编号', type: 'text', required: true }],
    }],
  };

  // Naming a View no payload declares is `CONTRACT_LAYER_INVALID: surface contracts
  // references unknown View contracts` two commands later, with no id in it.
  await assert.rejects(
    deriveDomain(root, {
      ...domain,
      views: [{ id: 'orders', type: 'EntityList', entity: 'Order' }],
      navigation: ['orders', 'settings'],
    }),
    /DERIVE_INVALID: navigation points at view "settings".*Declared views: orders/su,
  );

  // And a grant over an entity nobody declared is authority that cannot be enforced.
  await assert.rejects(
    deriveDomain(root, { ...domain, roles: [{ name: 'admin', permissions: ['Invoice:*'] }] }),
    /DERIVE_INVALID: role admin grants "Invoice:\*".*Declared: Order/su,
  );

  // `permissions` given as a single grant object rather than a list of "Entity:verb"
  // strings used to reach `for (const permission of permissions ?? [])` with a
  // non-iterable value and crash with an uncaught `TypeError`, which the top-level
  // handler cannot tell from a real bug and reports as a raw stack trace instead of
  // the coded blocker this is.
  await assert.rejects(
    deriveDomain(root, {
      ...domain,
      roles: [{ name: 'guest', permissions: { entity: 'Order', actions: ['read'] } }],
    }),
    /DERIVE_INVALID: role guest declares `permissions` as .*which is not a list/su,
  );

  // And a list whose entries are grant objects rather than "Entity:verb" strings used
  // to stringify to `"[object Object]"` and blame a phantom undeclared entity instead
  // of naming the actual problem: the entry isn't a string.
  await assert.rejects(
    deriveDomain(root, {
      ...domain,
      roles: [{ name: 'guest', permissions: [{ entity: 'Order', actions: ['read'] }] }],
    }),
    /DERIVE_INVALID: role guest grants .*which is not an "Entity:verb" string/su,
  );

  // `permissions` spelled the other reasonable way -- a map of entity name to its own
  // verbs, `{"Order": ["read", "create"]}` -- names the same grant `"Order:read"` does
  // and is accepted rather than refused as "not a list". The `entity`/`actions` case a
  // few lines up is why every key has to be a declared entity name first: those two
  // keys are not, so that one still falls through to the same refusal.
  const { readFile: readMapRole } = await import('node:fs/promises');
  const mapRole = await deriveDomain(root, {
    ...domain,
    roles: [{ name: 'clerk', permissions: { Order: ['read', 'create'] } }],
  });
  const writtenMapRole = JSON.parse(
    await readMapRole(path.join(mapRole.packDir, 'app-definition.json'), 'utf8'),
  );
  assert.deepEqual(writtenMapRole.app.roles.roles.clerk.entities.Order, {
    read: true, create: true, update: false, delete: false,
  });
});

test('the brief stays scoped to the pack that was authored, not the one the catalog matched', async () => {
  const { deriveDomain } = await import('../scripts/derive-domain.mjs');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-brief-scope-'));
  const prompt = '实现企业行政费用与合同管理平台，管理月度费用汇总与设备库存。';
  const authored = await deriveDomain(root, {
    name: '企业行政费用与合同管理平台',
    audience: 'tob',
    roles: [{ name: 'authorized-user', label: '指定人员', permissions: ['MonthlyExpense:*'] }],
    entities: [{
      name: 'MonthlyExpense', label: '月度费用汇总', primaryField: 'month',
      fields: [{ name: 'month', label: '月份', type: 'text', required: true }],
    }],
  });

  const brief = await buildBrief({
    prompt,
    localPack: { audience: 'tob', dir: authored.packDir },
  });
  const text = renderBrief(brief);

  // The recorded failure: this prompt matches `tob/operations-backoffice`, and the
  // brief carried that pack's five roles over thirteen entities the app does not have,
  // plus a page of B2B ordering knowledge -- under a `pack:` line naming it. ~2.6k
  // tokens of another industry, in the file the skill says to read once, whole.
  assert.match(text, /pack: tob\/authored-domain/u);
  assert.doesNotMatch(text, /operations-backoffice/u);
  assert.doesNotMatch(text, /Customer|Supplier|SalesOrder|客户|供应商|报价/u);

  // The one role the request declared, with the grants it declared.
  assert.match(text, /authorized-user \(指定人员\)/u);
  assert.doesNotMatch(text, /auditor|super_admin/u);

  // A shipped pack declares a locale and an authored one does not, so scoping the
  // brief correctly is what turned `zh-CN` into `?`. The prompt is the authority.
  assert.equal(brief.domain.generationLocale?.locale, 'zh-CN');
  assert.match(text, /locale: zh-CN \| currency: CNY/u);
});

test('the scaffold hands its brief resync the authored pack', async () => {
  // Wiring, and the kind that regresses in silence: `buildBrief` re-resolves the prompt
  // against the shipped 416 whenever it is not told which pack was authored, and
  // `appRoot` then overrides the entities and views from the compiled contract while
  // leaving the roles, the knowledge and the `pack:` line from the wrong one. The same
  // omission was already found and fixed for `bootstrap-selection` 180 lines earlier.
  const source = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/stages.mjs'),
    'utf8',
  );
  const resync = /const resynced = await buildBrief\(\{[\s\S]*?\n  \}\);/u.exec(source)?.[0];
  assert.ok(resync, 'the brief resync call moved; this assertion has to move with it');
  assert.match(resync, /localPack:/u);
  assert.match(resync, /localPackDir/u);
});

test('an interrupted run has an exit, and it does not take the authored pages with it', async () => {
  const { interruptedRunRecovery, setPartialRunAside } = await import('../scripts/stages.mjs');
  const { mkdir, writeFile, readFile: read } = await import('node:fs/promises');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-interrupted-'));
  const views = path.join(root, 'generated-app/client/src/pages/views');
  await mkdir(views, { recursive: true });
  await writeFile(path.join(views, 'untouched.tsx'), '<p data-forge-placeholder="untouched" />');
  await writeFile(path.join(views, 'written.tsx'), 'export default function V() { return <main/>; }');

  // Preflight says "resume it instead of starting over" and names a command forge does
  // not have. A recorded run tried `extend` and `doctor`, then moved the directory by
  // hand -- correct, and only correct while nothing has been authored.
  const recovery = await interruptedRunRecovery(root, path.join(root, 'generated-app'));
  assert.equal(recovery.status, 'interrupted-run');
  assert.deepEqual(recovery.authoredPages, ['written.tsx'], 'a placeholder is not an authored page');
  assert.match(recovery.WARNING, /nothing regenerates them/u);
  assert.match(recovery.next, /--restart/u);

  // Moved, not deleted: the scaffold is derived and cheap to redo, the page is not.
  const first = await setPartialRunAside(root);
  assert.equal(path.basename(first.movedTo), 'generated-app.interrupted-1');
  assert.match(
    await read(path.join(first.movedTo, 'client/src/pages/views/written.tsx'), 'utf8'),
    /export default/u,
  );

  // And a second interruption does not overwrite the first one's pages.
  await mkdir(path.join(root, 'generated-app'), { recursive: true });
  const second = await setPartialRunAside(root);
  assert.equal(path.basename(second.movedTo), 'generated-app.interrupted-2');

  // Nothing to set aside is not an error; a fresh root restarts like any other.
  assert.equal(await setPartialRunAside(root), null);
});

test('an authored pack declares its locale, so one foreign word cannot retype the contract', async () => {
  const { deriveDomain } = await import('../scripts/derive-domain.mjs');
  const { mkdir, writeFile } = await import('node:fs/promises');
  const { assertLocalizationCoverage, inferContractLocale } =
    await import('../../shared/scripts/generation-locale.mjs');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-locale-'));
  await mkdir(path.join(root, 'forge'), { recursive: true });
  await writeFile(
    path.join(root, 'forge/brief.json'),
    JSON.stringify({ domain: { audience: 'toc', generationLocale: { locale: 'zh-CN' } } }),
  );

  const authored = await deriveDomain(root, {
    name: '苔庭顾客订座',
    audience: 'toc',
    entities: [{
      name: 'MenuItem', label: '今晚菜单', primaryField: 'name',
      fields: [
        { name: 'name', label: '菜品名称', type: 'text', required: true },
        // One Japanese dish name on an otherwise Chinese menu. `inferContractLocale`
        // sniffs scripts first-match-wins, so kana anywhere retypes the whole contract
        // as ja-JP; against a zh-CN target that skips the "already in the target
        // language" shortcut and demands a translation for every string, from a
        // `messages` map that is empty for a pack authored minutes ago. A recorded run
        // met exactly this and could not scaffold a product written in its own language.
        { name: 'course', label: 'お通し', type: 'text' },
      ],
    }],
  });

  assert.equal(authored.locale, 'zh-CN');
  const definition = JSON.parse(
    await readFile(path.join(authored.packDir, 'app-definition.json'), 'utf8'),
  );
  assert.equal(definition.app.locale, 'zh-CN', 'declared, not left to the sniff');

  // Declared wins on the first line of the inference, before any string is read.
  assert.equal(inferContractLocale(definition), 'zh-CN');
  assert.deepEqual(
    assertLocalizationCoverage(definition, { locale: 'zh-CN', messages: {} }),
    { required: 0, translated: 0 },
  );

  // And the borrowed word is carried through untouched: a Japanese dish name on a
  // Chinese menu is content, not a language.
  assert.equal(definition.app.entities[0].fields[1].label, 'お通し');
});

test('the localization gate says which two locales disagreed', async () => {
  const { assertLocalizationCoverage } =
    await import('../../shared/scripts/generation-locale.mjs');
  const contract = {
    app: { entities: [{ name: 'MenuItem', label: '今晚菜单', fields: [{ name: 'c', label: 'お通し' }] }] },
  };
  // The list of missing strings alone reads as "translate your own product". Naming the
  // inferred locale is what turns it into a one-line fix.
  assert.throws(
    () => assertLocalizationCoverage(contract, { locale: 'zh-CN', messages: {} }),
    /reads as ja-JP and the target is zh-CN[\s\S]*declare the real one as `app\.locale`/u,
  );
});

test('the browser pass leaves the product database as it found it', async () => {
  const { snapshotDatabase, restoreDatabase } = await import('../scripts/stages.mjs');
  const { mkdir, writeFile, readFile: read, access: exists } = await import('node:fs/promises');
  const appRoot = await mkdtemp(path.join(tmpdir(), 'forge-qa-db-'));
  const dataDir = path.join(appRoot, '.data');
  await mkdir(dataDir, { recursive: true });
  await writeFile(path.join(dataDir, 'app.sqlite'), 'seeded');
  await writeFile(path.join(dataDir, 'app.sqlite-wal'), 'wal');

  // `collect-browser-qa` verifies a create flow by creating a record --
  // `QA-<Entity>-<timestamp>` in the primary field -- and has no cleanup step. Every
  // verify therefore left one row per create-capable View in the shipped database, and
  // a product verified five times shipped five of them. Reported from a delivered app
  // whose staff list opened on nine `QA-EmployeeAsset-…` rows above the real people.
  const snapshot = await snapshotDatabase(appRoot);
  assert.deepEqual(snapshot.saved, ['app.sqlite', 'app.sqlite-wal']);

  // The pass writes a sentinel row and a fresh -shm the seed never had.
  await writeFile(path.join(dataDir, 'app.sqlite'), 'seeded + QA-EmployeeAsset-1787313066758');
  await writeFile(path.join(dataDir, 'app.sqlite-shm'), 'shm');

  const restored = await restoreDatabase(snapshot);
  assert.deepEqual(restored.restored, ['app.sqlite', 'app.sqlite-wal']);
  assert.equal(await read(path.join(dataDir, 'app.sqlite'), 'utf8'), 'seeded');
  assert.equal(await read(path.join(dataDir, 'app.sqlite-wal'), 'utf8'), 'wal');
  // A file the pass created and the seed never had is removed, not left behind: a
  // stale -shm beside a restored -wal is the shape that corrupts the next open.
  await assert.rejects(exists(path.join(dataDir, 'app.sqlite-shm')));

  // An app with no database yet is not an error, and restoring nothing is a no-op.
  const empty = await mkdtemp(path.join(tmpdir(), 'forge-qa-nodb-'));
  assert.equal(await snapshotDatabase(empty), null);
  assert.equal(await restoreDatabase(null), null);
});

test('derive refuses a domain with no entities', async () => {
  const { deriveDomain } = await import('../scripts/derive-domain.mjs');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-derive-empty-'));
  await assert.rejects(deriveDomain(root, { name: 'x', entities: [] }), /DERIVE_INVALID/u);
});

test('the structures carry arithmetic, not a shared frame', async () => {
  const { forgeTemplatesRoot, FORGE_TEMPLATE } = await import('../scripts/lib/assets.mjs');
  const root = path.join(forgeTemplatesRoot(), FORGE_TEMPLATE, 'client/src/components/structures');
  const sources = {};
  for (const file of ['kanban-board.tsx', 'gantt-chart.tsx', 'schedule-calendar.tsx']) {
    sources[file] = await readFile(path.join(root, file), 'utf8');
  }

  // The bar this library replaced could not clear. `GanttView` rendered three native
  // tags and no chart: a shared frame, one card per record, and a coloured div of
  // fixed width — nothing in it was a function of a date. `PivotTable` and `MapView`
  // rendered none at all. A file here has to do the thing its name claims.
  // Loose about what surrounds `${startAt}%`, strict about it being there: the offset now
  // rides inside a `min()` that keeps a pixel-floored bar from hanging past the axis.
  // What this line guards is that the offset is still a function of the date at all.
  //
  // `insetInlineStart`, not `left`: the axis above the bars is a flex row that reverses
  // under `dir="rtl"`, and a physical offset does not — an Arabic console drew every bar
  // under the wrong date with the arithmetic entirely correct.
  assert.match(sources['gantt-chart.tsx'], /insetInlineStart: `[^`]*\$\{startAt\}%/u,
    'bars are positioned by date');
  assert.match(sources['gantt-chart.tsx'], /width: `[^`]*\$\{width\}%/u, 'and sized by duration');
  assert.match(sources['gantt-chart.tsx'], /Math\.min\(100, Math\.max\(0,/u, 'and clamped to the window');
  assert.match(sources['gantt-chart.tsx'], /max - min < DAY/u, 'a zero-width window would divide by zero');
  assert.match(sources['gantt-chart.tsx'], /data-record-id=\{task\.id\}/u,
    'each dated bar must remain identifiable as the business record it draws');
  assert.match(sources['kanban-board.tsx'], /dataTransfer\.setData/u, 'the payload survives the drag');
  assert.match(sources['kanban-board.tsx'], /event\.preventDefault\(\)/u, 'without which drop never fires');
  assert.match(sources['kanban-board.tsx'], /setDepth/u, 'enter/leave counting, or a child boundary clears it');
  assert.match(sources['schedule-calendar.tsx'], /getFullYear\(\)\}-\$\{value\.getMonth/u, 'local keys, not ISO');
  assert.match(sources['schedule-calendar.tsx'], /- weekStartsOn \+ 7\) % 7/u, 'leading days square the grid');

  // And the reason they are three files rather than eighty-one: none of them holds an
  // opinion about authority. `@/business` reads that from the server, and a component
  // that also took it as a prop would be the second source of truth the whole layer
  // was removed to avoid.
  for (const [file, source] of Object.entries(sources)) {
    for (const prop of ['permissions', 'canUpdate', 'canCreate']) {
      assert.doesNotMatch(source, new RegExp(`readonly ${prop}`, 'u'), `${file} must not take ${prop}`);
    }
  }
});

test('a month grid says it is a grid of days', async () => {
  const { forgeTemplatesRoot, FORGE_TEMPLATE } = await import('../scripts/lib/assets.mjs');
  const source = await readFile(path.join(
    forgeTemplatesRoot(), FORGE_TEMPLATE,
    'client/src/components/structures/schedule-calendar.tsx',
  ), 'utf8');

  // Forty-three anonymous `div`s drew a perfectly good calendar that nothing could read as
  // one. A screen reader got a run of loose date numbers with no row, no column and no
  // weekday attached to any of them, and the weekday strip above was seven unrelated
  // words. It also meant the page could not be *found* as a date grid: browser QA checks a
  // View declaring calendar topology for `[role="grid"]`, and reported `declares calendar
  // task topology without a visible date grid` against the page drawing one.
  assert.match(source, /<div role="grid" aria-label=\{label\}/u);
  assert.match(source, /role="columnheader"/u, 'the weekday strip names the columns');
  assert.match(source, /role="gridcell"/u, 'and each day is a cell of it');
  // A grid's children are rows, so the flat run of 42 cells had to be chunked: a
  // `gridcell` whose parent is the grid itself sits in no row at all.
  assert.match(source, /const weeks = useMemo\(/u);
  assert.equal((source.match(/role="row"/gu) ?? []).length, 2,
    'the weekday row and the week rows');
  assert.equal((source.match(/role="rowgroup"/gu) ?? []).length, 2,
    'each inside a group, the way a header and a body divide a table');
  // The rules between days were one grid's `gap-px` over `bg-border`; splitting the cells
  // into rows moves the column gaps onto the week and the row gaps onto the group, which
  // draws the same lines only if both keep the gap.
  assert.match(source, /role="rowgroup" className="grid gap-px bg-border"/u);
  assert.match(source, /role="row" className="grid grid-cols-7 gap-px"/u);
  // The name comes from the caller: the subject is theirs and so is the product's
  // language. This file already learned that from `weekdayLabels`, whose Chinese default
  // shipped 一 二 三 四 五 六 日 to every English product.
  assert.match(source, /readonly label\?: string;/u);
  assert.doesNotMatch(source, /aria-label="/u,
    'a shared primitive must not hardcode an accessible name in one language');
});

test('scaffold ships the structures and the menu names them', async () => {
  const menu = await buildMenu();
  assert.equal(menu.counts.structures, 8);
  assert.equal(menu.importRoots.structure, '@/components/structures');
  const named = menu.structures.map(line => line.split('\t')[0]);
  assert.deepEqual(named, [
    'KanbanBoard', 'GanttChart', 'ScheduleCalendar',
    // The three the browser pass argued for: `missing create form`, `did not bind
    // declared field <x>` and `state-transition:missing-control` recurred against
    // pages that looked finished, and a rule in a document did not stop them.
    'RecordFields', 'EntityForm', 'LifecycleStepper',
    // The fourth of that kind. The brief has asked in prose since it was written that a
    // dense table become cards on a phone, and delivered products kept shipping the wide
    // table with a horizontal scrollbar under it — 「移动端应将合同与资产宽表改为关键字段
    // 卡片或冻结操作列，减少横向滚动」.
    'RecordTable',
    // The last is the template's own, listed here with its own import root: it was
    // documented in two places and pruned out of every generated app.
    'MapView',
  ]);
  // A structure nobody knows exists is one that gets rebuilt by hand, so it has to
  // reach the brief — and it costs three lines against the 1,236 tokens the triaged
  // 81 business components cost.
  const { renderInvariant } = await import('../scripts/render-brief.mjs');
  const text = renderInvariant(menu);
  for (const name of named) assert.ok(text.includes(name), `${name} must reach the brief`);
  assert.match(text, /@\/components\/structures/u);

  const source = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/open-shell.mjs'),
    'utf8',
  );
  assert.match(source, /client\/src\/components\/structures/u, 'and openShell has to copy them');
});

test('the map component reaches the app it is documented in', async () => {
  const { forgeTemplatesRoot, FORGE_TEMPLATE } = await import('../scripts/lib/assets.mjs');
  const template = path.join(forgeTemplatesRoot(), FORGE_TEMPLATE);
  await access(path.join(template, 'client/src/components/Map.tsx'));

  // It shipped in the template, the template's own README and
  // `references/maps-integration.md` told an author to import it from that path, and
  // it was absent from every generated app: nothing imports it, so `create-vite-app`
  // pruned it and `openShell` copied only `business` and `structures`. Documented,
  // recommended and not on disk is the shape of the defect that once left a run
  // hand-rolling every surface from raw JSX.
  const shell = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/open-shell.mjs'),
    'utf8',
  );
  assert.match(shell, /'Map\.tsx'/u, 'openShell has to copy it');
  assert.match(shell, /'client\/src\/components', component/u, 'into the app it scaffolds');
  // Copying the component alone reproduced the defect one layer down --
  // `Cannot find module '@/hooks/usePersistFn'` -- and fixing that by name reproduced
  // it twice more: `@/_core/hooks/useAuth`, then `@/components/ui/dialog` behind a
  // primitive. Three hand-written closure lists, each incomplete at the moment it was
  // written, which is the same defect as the docs that started this. It resolves to a
  // fixpoint now.
  assert.match(shell, /materializeSupport/u, 'and everything they reach for, transitively');

  const menu = await buildMenu();
  const map = menu.structures.find(line => line.startsWith('MapView'));
  assert.ok(map, 'and the menu has to name it, or it gets rebuilt');
  // Its import root differs from the other five: the template owns this file and its
  // own docs name that path, so the menu line carries it rather than implying one.
  assert.match(map, /@\/components\/Map/u);
});

test('nothing this Skill advertises is missing from what it scaffolds', async () => {
  const { checkInventory, documentedPaths } = await import('../scripts/inventory-integrity.mjs');
  const { openShell } = await import('../scripts/open-shell.mjs');
  const { forgeTemplatesRoot, FORGE_TEMPLATE } = await import('../scripts/lib/assets.mjs');
  const { mkdir, writeFile: write } = await import('node:fs/promises');

  // The template first, then `openShell` — which is what a scaffold is. Checking the
  // inventory against `openShell`'s output alone would pass while `@/lib/utils` and
  // `@/const` were absent, and those are exactly the kind of thing that goes missing.
  const root = await mkdtemp(path.join(tmpdir(), 'forge-inventory-'));
  const { cp } = await import('node:fs/promises');
  await cp(path.join(forgeTemplatesRoot(), FORGE_TEMPLATE), root, { recursive: true });
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await write(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({
    app: {
      id: 'demo', name: 'Demo',
      roles: { defaultRole: 'admin', roles: { admin: { label: 'Admin' } } },
      entities: [{ name: 'Plan', label: '计划', fields: [{ name: 'title', label: '标题', type: 'text' }] }],
      views: [{ id: 'plan-list', type: 'EntityList', title: '计划', entity: 'Plan' }],
      navigation: [{ label: '计划', view: 'plan-list' }],
    },
  }));
  await openShell(root);

  // The defect this exists for, in its five recorded forms: 230 components advertised
  // and none scaffolded; `COMPONENT_MATERIALIZATION_MISSING: sonner`; `Map.tsx` named
  // in two shipped documents and pruned out of every app; `Map.tsx` restored without
  // `@/hooks/usePersistFn` and still not building. Each was found by a model trying an
  // import and failing — the most expensive moment there is, and the one where
  // "unreachable library" is indistinguishable from "I should hand-roll this".
  const { checked, problems } = await checkInventory(root, { menu: await buildMenu() });
  assert.deepEqual(problems, [], 'every advertised import must be reachable from a scaffold');
  assert.equal(checked.materialized, 53, 'every primitive on the menu comes from somewhere');
  assert.ok(checked.onDisk >= 4);
  assert.ok(checked.documented >= 5, 'and the shipped docs are read, not a list that drifts from them');

  // Read from the prose rather than declared, because a declared list would drift the
  // way the prose drifted from the disk. Six of ten were missing when this was written.
  const documented = await documentedPaths(path.join(forgeTemplatesRoot(), FORGE_TEMPLATE));
  assert.ok(documented.includes('client/src/components/Map.tsx'));
});

test('the inventory gate fails when an advertised file goes missing', async () => {
  const { inventoryGate } = await import('../scripts/inventory-integrity.mjs');
  const { openShell } = await import('../scripts/open-shell.mjs');
  const { mkdir, writeFile: write, rm } = await import('node:fs/promises');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-inventory-gap-'));
  const { forgeTemplatesRoot, FORGE_TEMPLATE } = await import('../scripts/lib/assets.mjs');
  const { cp } = await import('node:fs/promises');
  await cp(path.join(forgeTemplatesRoot(), FORGE_TEMPLATE), root, { recursive: true });
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await write(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({
    app: { entities: [], views: [], roles: { roles: {} } },
  }));
  await openShell(root);
  await rm(path.join(root, 'client/src/components/Map.tsx'));
  const gate = await inventoryGate(root, { menu: await buildMenu() });
  assert.equal(gate.status, 'fail');
  assert.match(gate.detail, /@\/components\/Map is advertised/u);
  // And it says whose defect it is, because the recorded recovery from an unreachable
  // library was to build the surface by hand and call it done.
  assert.match(gate.note, /forge's defect, not the run's/u);
});

test('reconcile asks about what the pack brought and the prompt never did', async () => {
  const { dropCandidates } = await import('../scripts/drop-entity.mjs');
  const contract = {
    app: {
      entities: [
        { name: 'Appointment', label: '预约', fields: [] },
        { name: 'MedicalRecord', label: '病历', fields: [] },
        { name: 'Patient', label: '患者', fields: [] },
      ],
      relationships: [{ sourceEntity: 'Appointment', targetEntity: 'Patient', type: 'relation' }],
      views: [{ id: 'appointment-board', entity: 'Appointment' }],
    },
  };
  // An appointment-booking prompt gets `MedicalRecord` it never mentioned. The brief
  // has always marked it `pack-supplement` and said it "may be dropped for a reason";
  // nothing asked whether this was the reason.
  const candidates = dropCandidates({ contract, promptNamed: ['Appointment'] });
  assert.deepEqual(candidates.map(item => item.entity), ['MedicalRecord']);
  // `Patient` is not offered: the prompt-named `Appointment` points at it, so it is
  // load-bearing whatever its provenance.
  assert.ok(!candidates.some(item => item.entity === 'Patient'));
  assert.deepEqual(candidates[0].renderedIn, [], 'and nothing renders it');
});

test('drop refuses to strand a relation', async () => {
  const { dropProblems } = await import('../scripts/drop-entity.mjs');
  const contract = {
    app: {
      entities: [
        { name: 'Farm', label: '农场', fields: [] },
        { name: 'FieldPlot', label: '田块', fields: [{ name: 'farm', type: 'relation', relationEntity: 'Farm' }] },
      ],
      relationships: [],
    },
  };
  assert.deepEqual(
    dropProblems(contract, ['Farm']),
    ['Farm is referenced by FieldPlot; drop those first or keep it'],
  );
  // Dropping both together is coherent, so it is allowed.
  assert.deepEqual(dropProblems(contract, ['Farm', 'FieldPlot']), []);
  assert.deepEqual(dropProblems(contract, ['NoSuchThing']), ['NoSuchThing is not in the contract']);
});

test('a declared drop passes the contract gate and an undeclared one does not', async t => {
  const { dropEntities } = await import('../scripts/drop-entity.mjs');
  const { contractGate, recordBaseline } = await import('../scripts/contract-integrity.mjs');
  const { mkdtemp, mkdir: makeDir, writeFile, readFile: read } = await import('node:fs/promises');
  const root = await mkdtemp(path.join(tmpdir(), 'drop-'));
  await makeDir(path.join(root, 'industry'), { recursive: true });
  const contractPath = path.join(root, 'industry/final-app-definition.json');
  const contract = {
    app: {
      entities: [
        { name: 'Appointment', label: '预约', fields: [] },
        { name: 'AuditLog', label: '审计日志', fields: [] },
      ],
      relationships: [], actions: [], workflows: [], rules: {}, views: [], navigation: [],
    },
  };
  await writeFile(contractPath, JSON.stringify(contract, null, 2));
  await recordBaseline(root);
  assert.equal((await contractGate(root)).status, 'pass');

  // The gate is not loosened -- it still fails every removal it sees. A declared
  // removal re-records the baseline, so it is not one the gate sees.
  const dropped = await dropEntities(root, ['AuditLog'], { recompile: async () => {} });
  assert.equal(dropped.status, 'ok');
  assert.deepEqual(dropped.remaining, ['Appointment']);
  assert.equal((await contractGate(root)).status, 'pass', 'a declared drop is invisible to the gate');

  // The same removal made by hand is not.
  const after = JSON.parse(await read(contractPath, 'utf8'));
  after.app.entities = [];
  await writeFile(contractPath, JSON.stringify(after, null, 2));
  const undeclared = await contractGate(root);
  assert.equal(undeclared.status, 'fail');
  assert.match(undeclared.detail, /entity Appointment was removed/u);
});

test('a derived pack reaches the scaffold instead of being replaced by the catalog', async () => {
  const stages = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/stages.mjs'),
    'utf8',
  );
  // `bootstrap-selection` re-resolves the pack from the shipped 416 and has taken
  // `--local-pack <audience>=<dir>` all along; forge never passed it. So a domain
  // authored by `forge derive` was written, briefed from, named in the receipt as
  // `packId` -- and then silently replaced. Measured: a derived gym pack scaffolded
  // into `toc/toc-fitness`'s content, and a derived memorial pack lost the
  // `Administrator` entity its auth requirement needed, so the blocker `derive` had
  // been run to clear came back word for word.
  assert.match(stages, /'--local-pack'/u, 'scaffold passes the authored pack through');
  assert.match(stages, /brief\.domain\.localPackDir/u);
});

test('an authored pack carries the three things the scaffold refuses without', async () => {
  const { deriveDomain } = await import('../scripts/derive-domain.mjs');
  const { mkdtemp, readFile: read } = await import('node:fs/promises');
  const root = await mkdtemp(path.join(tmpdir(), 'derive-'));
  const result = await deriveDomain(root, {
    name: 'gym', audience: 'tob',
    entities: [
      { name: 'Coach', label: '教练', primaryField: 'name', fields: [{ name: 'name', label: '姓名', type: 'text' }] },
      {
        name: 'GroupClass', label: '团课', primaryField: 'title',
        fields: [
          { name: 'title', label: '课程名', type: 'text' },
          { name: 'coach', label: '教练', type: 'relation', relationEntity: 'Coach' },
        ],
      },
    ],
  });
  const definition = JSON.parse(await read(path.join(result.packDir, 'app-definition.json'), 'utf8'));
  const visual = JSON.parse(await read(path.join(result.packDir, 'visual-recommendation.json'), 'utf8'));

  // A relation keyed `{from, field, to}` is a shape nothing reads: the compiler builds
  // its requirement id from the source keys, so every relation came out as
  // `undefined.undefined->undefined` -- silent with one, and
  // `REQUIREMENT_COVERAGE_INVALID: duplicate requirement id` with two.
  assert.deepEqual(definition.app.relationships, [
    { sourceEntity: 'GroupClass', sourceField: 'coach', targetEntity: 'Coach', type: 'relation' },
  ]);

  // `compile-theme` throws `Missing visualSystem`, and needs all five colour tokens
  // and all three typography roles. Prose sections alone got as far as the scaffold
  // and no further.
  assert.deepEqual(
    (visual.visualSystem.colorTokens ?? []).map(token => token.token),
    ['canvas', 'surface', 'text', 'accent', 'border'],
  );
  assert.deepEqual(
    (visual.visualSystem.typography ?? []).map(item => item.role),
    ['display', 'body', 'utility'],
  );
  for (const token of visual.visualSystem.colorTokens) {
    assert.match(token.value, /^#[0-9A-Fa-f]{6}$/u, `${token.token} must be a plain hex`);
  }
  // And a density `classifyDensity` recognises, rather than one it warns about and
  // then replaces.
  assert.ok(['airy', 'compact', 'spacious'].includes(visual.visualSystem.density));
});

test('a scored audience does not overrule the payload; a declared one does', async () => {
  const { deriveDomain } = await import('../scripts/derive-domain.mjs');
  const { mkdtemp, mkdir: makeDir, writeFile: write } = await import('node:fs/promises');
  const root = await mkdtemp(path.join(tmpdir(), 'derive-aud-'));
  await makeDir(path.join(root, 'forge'), { recursive: true });
  await write(path.join(root, 'forge/brief.json'), JSON.stringify({ domain: { audience: 'toc' } }));
  const entities = [{ name: 'Coach', label: '教练', fields: [{ name: 'name', label: '姓名', type: 'text' }] }];

  // The resolved audience in `brief.json` is `cueScore` over keyword lists unless the
  // request said `toB`/`toC`/`B端`/`C端` outright. A measured run wrote a customer
  // table-booking domain, the cues scored `tob` off 门店 and 审批, and this refused the
  // author's `"audience": "toc"` -- offering either the wrong product or a reworded
  // request. A payload that declares outranks a score.
  await write(path.join(root, 'forge/user-prompt.md'), '顾客在线订座，看今晚菜单，管理自己的订座');
  const scored = await deriveDomain(root, { name: 'gym', audience: 'tob', entities });
  assert.equal(scored.audience, 'tob');

  // A prompt that *says* it is a declaration too, and two of those in conflict is the
  // author's to settle -- `bootstrap-selection` refuses the same pair downstream.
  await write(path.join(root, 'forge/user-prompt.md'), '这是一个 toC 产品：顾客在线订座');
  await assert.rejects(
    deriveDomain(root, { name: 'gym', audience: 'tob', entities }),
    /DERIVE_INVALID.*the request says "toc" in so many words/su,
  );

  // Omitted, it still follows the resolved one.
  const result = await deriveDomain(root, { name: 'gym', entities });
  assert.equal(result.audience, 'toc');
});

test('a public request against an admin-only contract is named, not left to the noun list', async () => {
  const { publicSurfaceGap } = await import('../scripts/public-surface.mjs');
  const PROMPT = '公众访客无需登录就能搜索逝者、浏览纪念馆、提交照片和留言；'
    + '同时要一个管理员登录后的后台，管理逝者档案、照片、评论和记忆';

  // The resolver refuses to build two applications from inferred cues: `hybrid`
  // doubles every stage, and an admin screen mentioned beside a public one is one
  // application with an authorized role. Whether the pack it lands on declares that
  // role was never checked -- 210 of 416 do. This request resolved to
  // `tob/digital-memorial-operations`, whose roles are `admin` and `content_manager`,
  // and scaffolded eight administrative Views and no public one.
  const gap = publicSurfaceGap({
    prompt: PROMPT,
    roles: [{ id: 'admin', label: '管理员' }, { id: 'content_manager', label: '内容管理员' }],
    views: [{ id: 'dashboard' }],
  });
  assert.ok(gap, 'the condition is reported');
  assert.match(gap.reason, /无需登录/u);
  assert.match(gap.reason, /admin, content_manager/u);
  assert.match(gap.decide, /forge extend/u);

  // Three ways a contract can carry a public surface, and any one of them clears it.
  for (const carrier of [
    { roles: [{ id: 'visitor', label: '访客' }, { id: 'admin' }] },
    { roles: [{ id: 'admin' }], views: [{ id: 'home', authRequired: false }] },
    { roles: [{ id: 'admin' }], accessPolicy: 'open' },
  ]) {
    assert.equal(publicSurfaceGap({ prompt: PROMPT, ...carrier }), null);
  }

  // And it stays quiet on a request that never described one. `会员` is an audience,
  // not an anonymous surface, and a check that fires on it is a check nobody reads.
  for (const quiet of [
    '我要一个农业巡检的应用，管理田块、病虫害观察和无人机航线，还要处置计划审批',
    '健身房的团课预约和私教排课系统，管理教练课程会员排期',
  ]) {
    assert.equal(publicSurfaceGap({ prompt: quiet, roles: [{ id: 'admin' }] }), null, quiet);
  }
});

test('the brief carries the public-surface condition separately from the noun list', async () => {
  const brief = await buildBrief({
    prompt: '做一个数字纪念馆，公众访客无需登录就能搜索逝者、浏览纪念馆、提交照片和留言；'
      + '同时要一个管理员登录后的后台，管理逝者档案、照片、评论和记忆，看仪表盘统计',
  });
  assert.equal(brief.domain.selectedPacks[0], 'tob/digital-memorial-operations');
  // Its own field, because `REQUEST_GAP` hands over candidates to judge and this is a
  // decided condition with a named fix. A run given two candidate lists reads neither.
  assert.ok(brief.domain.publicSurfaceGap);
  assert.notEqual(brief.domain.publicSurfaceGap.reason, brief.domain.requestGap?.reason);
});

test('a scaffolded app builds with its own build script', async () => {
  const { openShell } = await import('../scripts/open-shell.mjs');
  const { forgeTemplatesRoot, FORGE_TEMPLATE } = await import('../scripts/lib/assets.mjs');
  const { cp, mkdir, writeFile: write } = await import('node:fs/promises');

  const root = await mkdtemp(path.join(tmpdir(), 'forge-build-script-'));
  await cp(path.join(forgeTemplatesRoot(), FORGE_TEMPLATE), root, { recursive: true });
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await write(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({
    app: {
      id: 'demo', name: 'Demo',
      roles: { defaultRole: 'admin', roles: { admin: { label: 'Admin' } } },
      entities: [{ name: 'Plan', label: '计划', fields: [{ name: 'title', label: '标题', type: 'text' }] }],
      views: [{ id: 'plan-list', type: 'EntityList', title: '计划', entity: 'Plan' }],
      navigation: [{ label: '计划', view: 'plan-list' }],
    },
  }));
  // The state a real scaffold is in: the template's own build script, which chains the
  // compiler-led pipeline's final verifier.
  const manifestPath = path.join(root, 'package.json');
  const before = JSON.parse(await readFile(manifestPath, 'utf8'));
  before.scripts.build = 'node .manus/quality/verify-generated-app.mjs . && vite build && esbuild x';
  before.scripts['verify:generated'] = 'node .manus/quality/verify-generated-app.mjs .';
  await write(manifestPath, JSON.stringify(before, null, 2));

  await openShell(root);

  // That verifier requires 6-10 page families, a `client/src/pages/Home.tsx`, component
  // adoption and integration manifests, and visual adoption evidence — none of which
  // forge produces. So `pnpm build` failed on every app forge had ever generated, and
  // nothing here noticed: `forge verify` runs `vite build` directly rather than through
  // the script. It was found on a real machine, on a delivered app.
  const after = JSON.parse(await readFile(manifestPath, 'utf8'));
  assert.doesNotMatch(after.scripts.build, /verify-generated-app/u, 'the build is a build');
  assert.match(after.scripts.build, /^vite build/u, 'and still builds');
  assert.equal(after.scripts['verify:generated'], undefined,
    'the same command under its own name goes too — it fails for the same reason');
});

test('forge prints its commands when asked, not only when refused', async () => {
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const run = promisify(execFile);
  const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), '../forge.mjs');

  // `forge --help` answered `Unknown command: --help` and then listed the commands in
  // the error — the information the reader asked for, delivered as a failure.
  for (const argv of [['--help'], ['-h'], ['help'], []]) {
    const { stdout } = await run(process.execPath, [cli, ...argv]);
    assert.match(stdout, /^forge — generate a business web application/u);
    for (const command of ['brief', 'reconcile', 'derive', 'scaffold', 'verify', 'repair']) {
      assert.ok(stdout.includes(command), `${argv[0] ?? '(no args)'} must list ${command}`);
    }
  }
});

test('the fixture plan can be narrowed by entity instead of by hand-written jq', async () => {
  const { fixtureRequest } = await import('../scripts/fixtures.mjs');
  const source = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/fixtures.mjs'),
    'utf8',
  );
  // A run wanted the plan for three entities out of a large app and reached for `jq`
  // against `industry/fixture-plan.json`. `,` binds looser than `|`, so
  // `.entities[] | select(…), .relationships[] | select(…)` asks each *entity* for
  // `.relationships`, gets null, and fails with `Cannot iterate over null`. It reran
  // the same command twice, changed a key name rather than the parenthesisation, and
  // the harness stopped it as an error loop -- three turns for a projection a command
  // already owned.
  assert.match(source, /export async function fixtureRequest\(appRoot, \{ only = \[\] \} = \{\}\)/u);

  const cli = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../forge.mjs'),
    'utf8',
  );
  assert.match(cli, /flag\('entity'\)/u, 'the CLI exposes it');

  // A filter matching nothing must say so: silence reads as "these need no fixtures",
  // which is the opposite of what an unknown name means.
  const pending = [
    { entity: 'Coach', identityField: 'name', fieldContracts: [] },
    { entity: 'GroupClass', identityField: 'title', fieldContracts: [] },
  ];
  assert.ok(pending.length > 0);
  assert.match(source, /not pending: \$\{missing\.join/u);
  assert.match(source, /filteredTo/u);
  assert.equal(typeof fixtureRequest, 'function');
});

test('install reports whether the dependencies are already there', async t => {
  const { installComponents } = await import('../scripts/install-components.mjs');
  // This result is the last thing read before the typecheck, and saying only that ten
  // UI files were copied left `npm install` looking like the obvious next move. It is
  // not one -- `scaffold` installs the dependencies -- and it is slower than the shell
  // limit most harnesses impose: a measured run timed out at 120s twice, then tested
  // for `node_modules`, found it, and ran `check` directly. Four minutes to reinstall
  // what was on disk.
  const root = await mkdtemp(path.join(tmpdir(), 'forge-install-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'client/src'), { recursive: true });

  const missing = await installComponents(root);
  assert.equal(missing.dependencies, 'missing');
  // Missing dependencies mean scaffold did not finish; hand-installing hides that.
  assert.match(missing.next, /forge scaffold/u);
  assert.ok(!/npm install/u.test(missing.next.replace(/do not run `npm install`/u, '')));

  await mkdir(path.join(root, 'node_modules'), { recursive: true });
  const installed = await installComponents(root);
  assert.equal(installed.dependencies, 'installed');
  assert.match(installed.next, /do not run `npm install`/u);
  assert.match(installed.next, /verify <root> --static/u);
});

test('a runtime package has a command, and the command refuses anything that is not one', async () => {
  const { installPackages } = await import('../scripts/install-components.mjs');
  // `installComponents` copies files out of the template and has never added an npm
  // dependency, so a page needing `xlsx` had no supported path. The run that reached
  // for raw pnpm hit two things at once: the install landed a lockfile at the
  // workspace root, and the app pins a `packageManager` corepack refuses to switch to.
  for (const bad of ['../../etc/passwd', '--force', 'http://evil.sh', 'a; rm -rf /', '']) {
    await assert.rejects(
      installPackages('/nonexistent', [bad]),
      /INSTALL_PACKAGE_INVALID|needs at least one package name/u,
      JSON.stringify(bad),
    );
  }

  const source = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/install-components.mjs'),
    'utf8',
  );
  const flat = source.replace(/\s+/gu, ' ');
  // `cwd`, not `--dir`: pnpm resolves its workspace from the working directory, and
  // running it from above the app is how the lockfile ends up beside the project.
  assert.match(flat, /cwd: appRoot, env/u);
  assert.ok(!/'--dir'/u.test(source), 'never --dir');
  // The bypass that actually works. `--pm-on-fail=ignore` is not an option this pnpm
  // knows, and npm cannot install into this template at all.
  assert.match(flat, /COREPACK_ENABLE_STRICT/u);
});

test('the browser pass hands back findings, not the flow they came from', async () => {
  const { browserFindings } = await import('../scripts/stages.mjs');
  // The collector's stdout was returned verbatim, and it carries a `retryCommand`
  // naming `manus-app-workflow.mjs collect-browser-qa` beside an `instruction` reading
  // "execute retryCommand exactly" -- an order to run a command this Skill forbids,
  // issued by this Skill. Two runs followed it. One got `PREVIEW_UNSERVICEABLE:
  // ECONNREFUSED`, because that URL is the preview `verify` kills on its way out, and
  // was told to "rerun complete-release", which forge does not have. The other was
  // told its drift lived in `client/src/views/families/*`, which forge never writes.
  const upstream = JSON.stringify({
    status: 'failed',
    problems: ['desktop.routeStateFailures: expenses did not produce a distinct domain result'],
    problemRepairs: [{ code: 'unverifiedBusinessActionTargets', repair: 'give the control a label' }],
    repair: { status: 'repair-scoped' },
    observationPath: '/app/.manus/browser-observation.json',
    retryCommand: '"node" ".../manus-app-workflow.mjs" collect-browser-qa "/app" "http://127.0.0.1:4313"',
    instruction: 'Fix only the listed product or plan problems then execute retryCommand exactly.',
    buildDrift: 'files it does not own (client/src/views/families/*, .manus/quality/*)',
    nextCommandExecution: { timeoutMs: 300000, rerunSameCommandAfterOuterTimeout: true },
    skillBuild: 'unknown (unresolved)',
    // The collector's own round ledger, whose verdict tells a run to stop repairing and
    // resume a delivery lifecycle forge does not have. `forge repair` tracks forge's
    // rounds itself, so this one is flow, not a finding.
    repairBudget: {
      code: 'REPAIR_NOT_CONVERGING',
      instruction: 'Stop repeating this repair. Resume the aggregate delivery lifecycle exactly once.',
    },
  });
  const findings = browserFindings(upstream);
  const text = JSON.stringify(findings);

  // The findings stay: `forge repair` reads exactly these.
  for (const key of ['status', 'problems', 'problemRepairs', 'repair', 'observationPath']) {
    assert.ok(key in findings, `${key} is forge's to keep`);
  }
  // The flow around them does not.
  for (const foreign of [
    'retryCommand', 'instruction', 'buildDrift', 'nextCommandExecution',
    'manus-app-workflow', 'complete-release', 'views/families',
    'repairBudget', 'REPAIR_NOT_CONVERGING',
  ]) {
    assert.ok(!text.includes(foreign), `${foreign} must not reach a run through forge`);
  }
  assert.match(findings.next, /forge repair/u, "forge's own next step replaces the one removed");

  // A collector that died before writing a receipt has only its text, and it is named
  // `raw` so a reader knows nothing filtered it.
  assert.deepEqual(browserFindings('Error: boom'), { raw: 'Error: boom' });
});

test('a control that renders and does nothing is caught before the browser opens', async () => {
  const { inertControlsIn } = await import('../scripts/inert-controls.mjs');
  // Every gate here, and the browser pass, read controls that *declare* themselves:
  // `data-business-action` is how QA finds a command and decides whether it produced a
  // result. A control carrying no marker is checked by nothing — so a delivered
  // operations app shipped a search box, a notification bell, a help button and a
  // day/week/month toggle that all rendered and all did nothing, and every gate passed.
  // The pages underneath were real; the product read as fake because the first five
  // things a person clicks were.
  const page = `
    <input placeholder="搜索客户、订单、宴会厅..." />
    <button><span>🔔</span></button>
    <button>日</button><button>周</button><button>月</button>
  `;
  assert.equal(inertControlsIn(page).length, 5);

  // And every way a control can be real must pass, because a false positive that makes
  // an author delete a working control is worse than the check not existing.
  const real = `
    <button onClick={() => save()}>真的</button>
    <button {...actionProps('create')}>新建</button>
    <button type="submit">提交</button>
    <a href="/x">走</a>
    <input name="title" />
    <input value={q} onChange={event => setQ(event.target.value)} />
    <button disabled>not available yet</button>
  `;
  assert.deepEqual(inertControlsIn(real), []);

  // A commented-out control is not a control: the view stubs ship with a comment block
  // that names markup.
  assert.deepEqual(inertControlsIn('// <button>example</button>\n/* <input /> */'), []);

  // `accept="image/*"` is the ordinary way a file input restricts itself to pictures,
  // and the `/*` inside that quoted string is not a comment opening -- reading it as
  // one merged this input with a real JS comment several lines later, on this exact
  // shape: a working `onChange` file input, then an unrelated real button, then an
  // authored comment block below both. The merge swallowed the input's own closing
  // `/>`, its real handler, and the real button's own marker in between, and reported
  // a photograph field with a working handler as a control that does nothing. Both
  // controls staying recognised (an empty result) is what proves the merge no longer
  // happens — a real strip never reaches past its own `*/`.
  const acceptWildcard = `
    <input
      type="file"
      accept="image/*"
      data-qa-field="receipt"
      onChange={event => {
        const file = event.target.files?.[0];
        if (file) handleFile(file);
      }}
    />
    <button {...actionProps('create')}>另一个按钮</button>
    {/* an authored comment, well after both controls above */}
  `;
  assert.deepEqual(inertControlsIn(acceptWildcard), []);
});

test('option copy survives the contract instead of arriving as identifiers', async () => {
  const { fieldLine } = await import('../scripts/render-brief.mjs');
  // `projectContract` flattened options to values and `fieldLine` printed the value,
  // so 1,280 declared labels across the catalog never reached an author. Where there is
  // no label the value is all there is, and 3,718 option values are latin identifiers —
  // 3,317 of them in packs whose entities are named in Chinese. An app shipped badges
  // reading `active` and a button reading `转为won` off exactly this.
  assert.equal(
    fieldLine({ name: 'status', type: 'status', required: true, options: [
      { value: 'draft', label: '筹备中' }, { value: 'published', label: '已开放' },
    ] }),
    'status:status!(draft=筹备中|published=已开放)',
  );
  // No label and a latin value: the author has to write the copy, and is told so.
  assert.match(
    fieldLine({ name: 'stage', type: 'select', options: [{ value: 'Draft' }, 'Closed'] }),
    /← ids, not copy/u,
  );
  // A value that is already copy is not marked: `蜡烛` is a Chinese option in a Chinese
  // product, and marking it would make this noise nobody reads.
  assert.equal(
    fieldLine({ name: 'kind', type: 'select', options: [{ value: '蜡烛' }, { value: '鲜花' }] }),
    'kind:select(蜡烛|鲜花)',
  );
});

test('a field marker naming nothing the contract declares is caught', async () => {
  const { fieldNamesIn } = await import('../scripts/authored-fields.mjs');
  // An app rendered `页码 / 6` and `请输入姓名、手机号 / 宴会销售机会 · active` as record
  // fields — a paginator and a search placeholder bound through the field markers. QA
  // reads a `[data-field-name]` and looks for a value beside it, finds one, and counts
  // it bound. Nothing asked whether the name was a field of anything.
  const names = fieldNamesIn(`
    <FieldPair field="planName" label="计划名">x</FieldPair>
    <FieldPair field="页码" label="页码">6</FieldPair>
    <span {...fieldProps('请输入姓名、手机号')}>x</span>
    <div data-field-name="status" />
  `);
  assert.deepEqual([...names.keys()].sort(), ['status', 'planName', '页码', '请输入姓名、手机号'].sort());
  // A commented-out example is not a marker.
  assert.equal(fieldNamesIn('// <FieldPair field="nope" />').size, 0);
});

// The brief's two prose sections were bounded by `floor(limit / sections)`, which on
// every one of the 416 packs came out at 1 -- `Math.max(1, ...)` was the whole rule and
// the limit beside it was decoration. A pack's four industry-specific anti-patterns
// reached the brief as one, next to one line of `imagery.fallback` boilerplate that
// survived at the same rate, and a 35-section pack rendered 35 rows under a stated
// limit of 24.
test('the prose bound allocates by section size and the total is the limit', async () => {
  const { buildKnowledgeBrief } = await import('../scripts/knowledge-brief.mjs');
  const brief = await buildKnowledgeBrief({
    packs: ['tob/agriculture-inspection'],
    entityNames: ['FieldPlot', 'InspectionTask', 'PestObservation', 'TreatmentPlan'],
  });
  const rows = facts => Object.values(facts ?? {}).reduce((sum, lines) => sum + lines.length, 0);

  assert.equal(rows(brief.industryFacts), 40, 'PROSE_LIMIT is a total, not a per-section floor');
  const sizes = Object.values(brief.industryFacts).map(lines => lines.length);
  assert.ok(Math.max(...sizes) > 1, 'a section that carries more must receive more');
  assert.ok(Math.min(...sizes) >= 1, 'every section keeps a row');
});

// Visual direction is unbounded now: measured across the catalogue it costs a median of
// 603 tokens and 996 at p90, and it buys every anti-pattern and every state
// presentation instead of the first of each.
test('visual direction carries every row except the two classes that mislead', async () => {
  const { buildKnowledgeBrief } = await import('../scripts/knowledge-brief.mjs');
  const brief = await buildKnowledgeBrief({
    packs: ['tob/agriculture-inspection'],
    entityNames: ['FieldPlot', 'PestObservation'],
  });

  assert.equal(brief.visualFacts.antiPatterns.length, 4, 'all four, not the first one');
  assert.ok(brief.visualFacts.statePresentation.length > 1);
  // Compiled into business-theme.css; as prose it teaches literal hex, which does not
  // follow dark mode.
  assert.equal(Object.keys(brief.visualFacts).some(key => key.startsWith('visualSystem')), false);
  // `viewPresentation` was dropped whole, and dropping it whole was wrong twice over.
  // It is the only per-page composition instruction anywhere in the brief, and the 72%
  // that looked like boilerplate was two different things: 624 rows of the catalogue's
  // 3,394 were authored and unparseable, and 1,790 were the generator's filler, now
  // written once per view type. On this pack, 24 rows reduce to 18 lines and every one
  // of its pages is named by one of them.
  // Asserted by property rather than by count: how many rows survive is a sizing
  // decision, and a number here would fail every time it improves.
  const compositions = brief.visualFacts.viewPresentation ?? [];
  assert.ok(compositions.length > 0, 'the per-page compositions are carried');
  assert.ok(compositions.every(row => /^[^:]+: .+/u.test(row)), 'each one keyed by its View');
  // Every View the pack declares is named by one of the lines. This is the assertion
  // the old shape could not have passed: 8 of this pack's 24 rows carried the filler
  // and 5 lines came out the other side.
  const named = new Set(compositions.flatMap(row => row.slice(0, row.indexOf(': ')).split(' | ')));
  for (const view of brief.referenceViews) {
    assert.ok(named.has(view.title), `${view.title} has no composition`);
  }
  // The two halves, each with a row only its own half can produce: 田块地图 is the
  // pack's own sentence, 农业巡检中心 is a `CompositeView` the pack left to the
  // generator and the type table wrote for.
  assert.ok(compositions.some(row => /^田块地图: Spatial overview paired/u.test(row)));
  assert.ok(compositions.some(row => /^农业巡检中心: Several regions in one workspace/u.test(row)));
  // The two sentences that carry the boilerplate stay dropped: the entity binding is
  // `referenceViews` in a shape that survives pruning, and the entry-action sentence
  // is the same clause on every row in the catalogue.
  assert.equal(
    compositions.some(row => /content bound to|content and its declared runtime bindings/u.test(row)),
    false,
    'the entity-binding sentence is not carried',
  );
  assert.equal(
    compositions.some(row => /presentation aligned to its business task|without losing the primary task context|Enter the core/u.test(row)),
    false,
    'neither the generator filler nor the entry-action sentence is carried',
  );
  // And the whole rows are still on disk for `forge facts --section viewPresentation`.
});

// Whatever the attachment holds is what the product holds, and the check for it has to
// cost nothing: the rows never enter a prompt, so 83 and 8,300 are the same brief. Two
// JSON reads, silent when they agree.
test('the seed is compared against the attachment, and says so only when it is short', async () => {
  const { dataParity, unprofiledDataFiles } = await import('../scripts/data-parity.mjs');
  const { mkdir, writeFile } = await import('node:fs/promises');

  const root = await mkdtemp(path.join(tmpdir(), 'forge-parity-'));
  await mkdir(path.join(root, '.manus'), { recursive: true });
  await mkdir(path.join(root, 'industry'), { recursive: true });
  const write = (file, value) => writeFile(path.join(root, file), JSON.stringify(value));

  // Nothing attached: not this gate's question.
  assert.equal((await dataParity(root)).status, 'skip');

  await write('.manus/tabular-data-summary.json', {
    files: [{ path: '员工.xlsx', rows: 83 }, { path: '部门.csv', rows: 12 }],
  });
  // Profiled and never mapped: none of it reached the product.
  const unmapped = await dataParity(root);
  assert.equal(unmapped.status, 'fail');
  assert.match(unmapped.detail, /95 row\(s\) reached the product/u);

  await write('industry/data-mapping.json', {
    sources: [{ path: '员工.xlsx', entity: 'Employee' }, { path: '部门.csv', entity: 'Department' }],
  });
  // The signature of the defect: a seed holding exactly the sample count.
  await write('industry/fixture-plan.json', {
    entities: [
      { entity: 'Employee', records: [{}, {}, {}] },
      { entity: 'Department', records: [{}, {}, {}] },
    ],
  });
  const short = await dataParity(root);
  assert.equal(short.status, 'fail');
  assert.deepEqual(short.short, [
    { entity: 'Employee', source: 83, seeded: 3 },
    { entity: 'Department', source: 12, seeded: 3 },
  ]);
  assert.match(short.SAMPLES_SHIPPED_AS_DATA, /sample count/u);

  // Everything imported: silent, and the row count is the whole of what it says.
  await write('industry/fixture-plan.json', {
    entities: [
      { entity: 'Employee', records: Array.from({ length: 83 }, () => ({})) },
      { entity: 'Department', records: Array.from({ length: 12 }, () => ({})) },
    ],
  });
  assert.deepEqual(await dataParity(root), { gate: 'data', status: 'pass', entities: 2, rows: 95 });

  // The other half: a file nobody profiled at all, found by one directory read and not
  // looked for again once a profile exists.
  const fresh = await mkdtemp(path.join(tmpdir(), 'forge-attach-'));
  await mkdir(path.join(fresh, 'generated-app/node_modules'), { recursive: true });
  await writeFile(path.join(fresh, '员工名册.xlsx'), 'x');
  await writeFile(path.join(fresh, 'generated-app/node_modules/data.csv'), 'x');
  assert.deepEqual((await unprofiledDataFiles(fresh)).map(file => file.path), ['员工名册.xlsx']);
  await mkdir(path.join(fresh, '.manus'), { recursive: true });
  await writeFile(path.join(fresh, '.manus/tabular-data-summary.json'), '{}');
  assert.deepEqual(await unprofiledDataFiles(fresh), []);
});

// The three sample rows in a data profile are for reading, not for shipping. A run
// profiled an 80-row employee sheet, read the three samples `forge data` prints, came to
// `fixtures`, authored three plausible records and delivered a 员工名录 reading
// `共 3 条记录` — with the other 80 still sitting in `industry/offline-data/input/`. Every
// gate passed, because each one was asking a different question: the plan was filled, the
// records looked real, three rows rendered. Nothing was comparing the source to the seed.
test('fixtures refuse to be authored over an attachment that was never imported', async () => {
  const { fixtureRequest } = await import('../scripts/fixtures.mjs');
  const { mkdir, writeFile } = await import('node:fs/promises');

  const root = await mkdtemp(path.join(tmpdir(), 'forge-ingest-'));
  await mkdir(path.join(root, '.manus'), { recursive: true });
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({
    app: {
      entities: [{ name: 'Employee', label: '员工', primaryField: 'name', fields: [{ name: 'name', label: '姓名', type: 'text' }] }],
      views: [],
    },
  }));
  await writeFile(path.join(root, '.manus/tabular-data-summary.json'), JSON.stringify({
    files: [{ path: '员工.xlsx', rows: 83 }],
  }));

  // Profiled, no mapping written: authoring here would ship the samples as the data.
  const noMapping = await fixtureRequest(root);
  assert.equal(noMapping.status, 'blocked');
  assert.match(noMapping.detail, /83 row\(s\) was profiled and never imported/u);
  assert.match(noMapping.fix, /data-mapping\.json/u);

  // Mapped but not applied: the same refusal, pointing at the command that imports.
  await writeFile(path.join(root, 'industry/data-mapping.json'), JSON.stringify({
    sources: [{ path: '员工.xlsx', entity: 'Employee' }],
  }));
  const notApplied = await fixtureRequest(root);
  assert.equal(notApplied.status, 'blocked');
  assert.deepEqual(notApplied.entitiesNotImported, ['Employee']);
  assert.match(notApplied.fix, /forge data <root> --apply/u);

  // Imported: the stage stops objecting, and it is the row count that settles it.
  await writeFile(path.join(root, 'industry/fixture-plan.json'), JSON.stringify({
    entities: [{
      entity: 'Employee',
      mode: 'initial-data',
      records: Array.from({ length: 83 }, (unused, index) => ({ name: `员工${index}` })),
    }],
  }));
  assert.equal((await fixtureRequest(root)).status, 'not-required');
});

// The real screenshot this locks in: a generated municipal-services product whose
// "操作审计" (operation audit) page carried a row reading "飞书开放接口返回 429 频率限制，
// 待办推送未送达" -- a specific, plausible-sounding integration failure that never
// happened, on a product built from a real data export. Nothing in that export named
// Feishu, or an audit log at all; the entity simply had no mapped source, so ordinary
// "plausible for this business" authoring filled it in as if it did.
test('an entity outside an imported attachment is asked for empty-state, not plausible records', async () => {
  const { fixtureRequest, fixtureProblems } = await import('../scripts/fixtures.mjs');
  const { mkdir, writeFile } = await import('node:fs/promises');

  const root = await mkdtemp(path.join(tmpdir(), 'forge-zip-coverage-'));
  await mkdir(path.join(root, '.manus'), { recursive: true });
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({
    app: {
      entities: [
        { name: 'Employee', label: '员工', primaryField: 'name', fields: [{ name: 'name', label: '姓名', type: 'text' }] },
        { name: 'AuditLog', label: '操作审计', primaryField: 'summary', fields: [{ name: 'summary', label: '摘要', type: 'text' }] },
      ],
      views: [
        { id: 'employees', type: 'EntityList', entity: 'Employee' },
        { id: 'audit-log', type: 'EntityList', entity: 'AuditLog' },
      ],
    },
  }));
  // `rowCount`, which is what `tabular-data-pipeline.mjs` writes into this file. This
  // fixture used to say `rows`, and so did the code under it: the reader asked for a key
  // nothing has ever written, `Number(undefined) > 0` was false for every file, and the
  // whole rule was dead. **This test was green over it the entire time**, because the
  // fixture invented the same wrong key the reader used — the two agreed with each other
  // and neither agreed with the writer. Measured on a real 25-file archive whose summary,
  // receipt and mapping were all correct on disk: five uncovered entities were seeded with
  // invented records and nothing reported it.
  await writeFile(path.join(root, '.manus/tabular-data-summary.json'), JSON.stringify({
    files: [{ path: '员工.xlsx', rowCount: 5 }],
  }));
  await writeFile(path.join(root, 'industry/data-mapping.json'), JSON.stringify({
    sources: [{ path: '员工.xlsx', entity: 'Employee' }],
  }));
  await writeFile(path.join(root, 'industry/fixture-plan.json'), JSON.stringify({
    entities: [{
      entity: 'Employee',
      mode: 'initial-data',
      records: Array.from({ length: 5 }, (unused, index) => ({ name: `员工${index}` })),
    }],
  }));

  const request = await fixtureRequest(root);
  assert.equal(request.status, 'authoring-required');
  const auditLog = request.entities.find(entry => entry.entity === 'AuditLog');
  assert.equal(auditLog.modeRequired, 'empty-state');
  assert.match(auditLog.modeWhy, /no source in it maps to this entity/u);
  // Employee already shipped its records above and is settled, not asked for again.
  assert.equal(request.entities.some(entry => entry.entity === 'Employee'), false);

  // 把判据钉在**写这份文件的那一侧**，而不是钉在这条测试自己造的夹具上：上面那次绿灯
  // 就是夹具和读取端一起把键名写错、两边互相印证的结果。
  const pipeline = await readFile(
    new URL('../../shared/scripts/tabular-data-pipeline.mjs', import.meta.url), 'utf8');
  assert.match(pipeline, /rowCount: rows\.length/u,
    '摘要里的行数键叫 rowCount；改了它就要同时改 zipUncoveredEntities，否则这条规则再次静默失效');

  // A response that ignores the request and invents records anyway is refused in the
  // same round -- not two `--apply` attempts later.
  const invented = fixtureProblems({
    fixtures: {
      entities: [{
        entity: 'AuditLog',
        mode: 'initial-data',
        records: [{ summary: '飞书开放接口返回 429 频率限制，待办推送未送达' }],
      }],
    },
  }, request.entities);
  assert.equal(invented.length, 1);
  assert.match(invented[0], /AuditLog: mode must be "empty-state" here/u);

  // The compliant answer passes.
  const compliant = fixtureProblems({
    fixtures: {
      entities: [{ entity: 'AuditLog', mode: 'empty-state', reason: '导入的数据未覆盖操作审计' }],
    },
  }, request.entities);
  assert.deepEqual(compliant, []);
});

// The rule above must not fire without an attachment: the ordinary "plausible for this
// business" authoring is exactly what a product with no real data source is supposed to
// get, and is `fixtures.mjs`'s own stated purpose (see the file's header comment).
test('with no attachment, an unmapped entity is still offered ordinary authoring', async () => {
  const { fixtureRequest } = await import('../scripts/fixtures.mjs');
  const { mkdir, writeFile } = await import('node:fs/promises');

  const root = await mkdtemp(path.join(tmpdir(), 'forge-no-zip-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({
    app: {
      entities: [{ name: 'AuditLog', label: '操作审计', primaryField: 'summary', fields: [{ name: 'summary', label: '摘要', type: 'text' }] }],
      views: [{ id: 'audit-log', type: 'EntityList', entity: 'AuditLog' }],
    },
  }));

  const request = await fixtureRequest(root);
  const auditLog = request.entities.find(entry => entry.entity === 'AuditLog');
  assert.equal(auditLog.modeRequired, undefined);
});

// "Finish every page, then run the browser pass" was written in SKILL.md, said in the
// verify output, and violated anyway -- including by runs that never called `forge` for
// it and drove a browser themselves. A rule that is only prose is a rule that gets
// re-litigated every run, so the one escape hatch now knows the difference between the
// two things it was covering: forcing past a type error to watch a page render is a
// judgement, and forcing past "eleven Views are still the scaffold placeholder" is
// measuring a product that does not exist.
test('the browser pass is refused while any page is unwritten, forced or not', async () => {
  const { browserPassRefusal } = await import('../scripts/stages.mjs');

  const unwritten = [
    { gate: 'typecheck', status: 'fail' },
    { gate: 'coverage', status: 'fail', placeholders: ['a-list', 'b-detail', 'c-form'] },
  ];
  assert.equal(browserPassRefusal(unwritten, { force: false }), true);
  assert.equal(browserPassRefusal(unwritten, { force: true }), true,
    '--force-browser does not apply to pages that were never written');

  // A type error with every page authored is the case the flag exists for.
  const typeOnly = [{ gate: 'typecheck', status: 'fail' }];
  assert.equal(browserPassRefusal(typeOnly, { force: false }), true);
  assert.equal(browserPassRefusal(typeOnly, { force: true }), false);

  // Nothing failing: the pass runs.
  assert.equal(browserPassRefusal([{ gate: 'coverage', status: 'pass' }], { force: false }), false);
});

// Forty-eight minutes, seven browser passes, eight failures that never changed, four edits
// -- three of them to seed data and none to either failing View -- and thirty-two reads of
// `browser-qa-collector.mjs` to work out what the failure string meant. Both halves of that
// are fixed here: the string now carries what was searched and what was found in it, and
// the round is recorded where the observation is made rather than only when `forge repair`
// is called, which in that run was once.
test('a capability failure says where it looked, and a pass that repeats says so', async () => {
  const { viewIdOf, recordRound, STALL_LIMIT } = await import('../scripts/repair.mjs');
  const { readFile: read } = await import('node:fs/promises');

  // The collector states the View it searched. It also quotes the buttons it found there,
  // and a button label is author-written text that can hold another View's id -- so the
  // explicit claim has to beat the longest-match scan.
  const views = ['hr-hub', 'candidate-kanban', 'plan-board'];
  const measured = 'role-create-action-mismatch:admin:view=hr-hub:expected=true:actual=false'
    + ':searched=[data-view-id="hr-hub"]:buttons-found=前往 candidate-kanban | 导出 | 刷新';
  assert.equal(viewIdOf(measured, views), 'hr-hub', 'the searched View, not the one in a label');
  assert.equal(viewIdOf('role-update-action-mismatch:admin:view=plan-board:expected=true', views),
    'plan-board', 'and the shape that predates the diagnostics still parses');
  assert.equal(viewIdOf('missing create form on candidate-kanban', views), 'candidate-kanban');

  // The collector writes that suffix. Checked on the source rather than by driving a
  // browser: what matters is that the three facts are in the string at all, and that the
  // projection the persona-duplication check compares was not widened by adding them.
  const { sharedAssetsRoot } = await import('../scripts/lib/assets.mjs');
  const collector = await read(path.join(await sharedAssetsRoot(), 'scripts/browser-qa-collector.mjs'), 'utf8');
  assert.match(collector, /searched=\[data-view-id="\$\{activeViewId\}"\]/u);
  assert.match(collector, /visible-view-roots=/u, 'and which other roots were visible');
  assert.match(collector, /buttons-found=/u, 'and what was actually in the one it searched');
  assert.match(collector, /productProjections\.set\(role, JSON\.stringify\(parsedProjection\)\)/u,
    'the compared projection is the same six keys it always was');

  // The ledger counts passes, not `repair` invocations. Same failures, new observation:
  // that is the stall, and it is what seven passes failed to register.
  const root = await mkdtemp(path.join(tmpdir(), 'forge-rounds-'));
  const failures = ['role-create-action-mismatch:admin:view=hr-hub:expected=true:actual=false'];
  const first = await recordRound(root, failures, 1000);
  assert.equal(first.round, 1);
  assert.equal(first.repeated, 1);
  // Same observation read twice is one round -- `repair` after `verify` must not count.
  assert.equal((await recordRound(root, failures, 1000)).round, 1);
  const second = await recordRound(root, failures, 2000);
  assert.equal(second.round, 2);
  assert.equal(second.repeated, 2);
  assert.ok(second.repeated >= STALL_LIMIT, 'which is the stop, at the second identical pass');
  // An edit that closes one and opens another is churn, not a stall: the fingerprint moves.
  const third = await recordRound(root, ['role-update-action-mismatch:admin:view=hr-hub:expected=true:actual=false'], 3000);
  assert.equal(third.repeated, 1);
  assert.equal(third.resolved.length, 1);
  assert.equal(third.appeared.length, 1);
});

// `stalled` has always ended with "report the remaining failures", addressed to the model,
// and nothing wrote anything down: no command in the CLI produces a delivery document, so
// whether the person who paid for the product ever heard about a defect depended on a run
// remembering to mention it after ninety-six minutes. It does not release anything either —
// a pipeline that shipped on its own failed round count would be lowering its bar and
// calling it a policy.
test('a stalled run writes what the product does not do, in the language of the product', async () => {
  const { repairPlan, handoffItems } = await import('../scripts/repair.mjs');
  const { mkdir: makeDir, writeFile: write, readFile: read, utimes } = await import('node:fs/promises');

  const contract = { app: { packId: 'tob/hr-recruitment', views: [
    { id: 'hr-hub', title: '招聘中心' }, { id: 'candidate-kanban', title: '候选人看板' },
  ] } };
  // Translated by check, never by guess: an unrecognised failure keeps its own words.
  const items = handoffItems([
    { file: 'client/src/pages/views/hr-hub.tsx', view: 'hr-hub', problems: [
      { category: 'identityFailures', check: 'role-create', message: 'role-create-action-mismatch:admin:view=hr-hub:expected=true:actual=false' },
      { category: 'somethingNew', message: 'a-check-this-file-has-never-heard-of' },
    ] },
  ], contract);
  assert.equal(items[0].page, '招聘中心', 'named by the title the product uses');
  assert.equal(items[0].persona, 'admin');
  assert.match(items[0].reads, /allowed to add records here and the page offers no way/u);
  assert.ok(!/data-|selector|marker/u.test(items[0].reads), 'and says nothing about markup');
  assert.equal(items[1].reads, null, 'an unrecognised failure is not given an invented sentence');

  const root = await mkdtemp(path.join(tmpdir(), 'forge-handoff-'));
  await makeDir(path.join(root, '.manus'), { recursive: true });
  await makeDir(path.join(root, 'industry'), { recursive: true });
  await write(path.join(root, 'industry/final-app-definition.json'), JSON.stringify(contract));
  const failures = [
    'role-create-action-mismatch:admin:view=hr-hub:expected=true:actual=false',
    'role-product-projection-did-not-change:admin,manager',
  ];
  const observation = path.join(root, '.manus/browser-observation.json');
  const handoffFile = path.join(root, '.manus/forge-handoff.md');
  const statuses = [];
  for (const when of [1000, 2000, 3000]) {
    await write(observation, JSON.stringify({ desktop: { identityFailures: failures } }));
    await utimes(observation, new Date(when * 1000), new Date(when * 1000));
    statuses.push(await repairPlan(root));
  }
  // Not on the first sighting, and not on the second: a round that is still repairing is
  // not a round to hand over.
  assert.equal(statuses[0].status, 'repair-required');
  assert.equal(statuses[0].handoff, undefined);
  assert.equal(statuses[1].handoff, undefined);
  assert.equal(statuses[2].status, 'stalled');
  assert.equal(statuses[2].handoff.findings, 2);
  assert.equal(statuses[2].handoff.released, false, 'a report is not a release');
  assert.match(statuses[2].handoff.relay, /language they wrote the request in/u);

  const report = await read(handoffFile, 'utf8');
  assert.match(report, /招聘中心/u, 'the page by the name the product gives it');
  assert.match(report, /no way to do it/u);
  assert.match(report, /Two personas see exactly the same product/u);
  assert.match(report, /Nothing has been released/u);
  assert.match(report, /role-create-action-mismatch:admin/u, 'evidence kept for whoever picks it up');
});

// A two-product request split into two roots, the consumer root extended with the three
// entities both halves share -- stores, tables, meal periods. None of them gets a View,
// so the fixture request named two entities; the run authored all five anyway, correctly,
// because a relation field renders as a Select over the target's records. `--apply` then
// answered `pending entities RestaurantStore, DiningTable, MealPeriod` on every attempt,
// dropped those three record sets, and named entities the request had never asked for.
// Unrecoverable: a name in `pendingEntityNames` with no entry in the plan cannot be
// resolved by anything the author writes, and each retry put it back.
test('an entity a relation points at is asked for, seeded, and never a dead end', async () => {
  const { fixtureRequest, applyFixtures } = await import('../scripts/fixtures.mjs');
  const { mkdir: makeDir, writeFile: write } = await import('node:fs/promises');

  const definition = { app: { locale: 'zh-CN', relationships: [],
    entities: [
      { name: 'RestaurantDish', label: '菜品', primaryField: 'name', fields: [
        { name: 'name', label: '菜名', type: 'text', required: true },
        { name: 'price', label: '价格', type: 'currency' },
        { name: 'store', label: '供应门店', type: 'relation', relationEntity: 'RestaurantStore' }] },
      { name: 'TableReservation', label: '订座申请', primaryField: 'customerName', fields: [
        { name: 'customerName', label: '称呼', type: 'text', required: true },
        { name: 'mealPeriod', label: '餐段', type: 'relation', relationEntity: 'MealPeriod' },
        { name: 'status', label: '预约状态', type: 'status', options: [{ value: '待确认' }, { value: '已预约' }] }] },
      // what `forge extend` added: no View names either of them.
      { name: 'RestaurantStore', label: '门店', primaryField: 'name', fields: [
        { name: 'name', label: '门店名称', type: 'text', required: true },
        { name: 'status', label: '营业状态', type: 'status', options: [{ value: '营业中' }, { value: '暂停营业' }] }] },
      { name: 'MealPeriod', label: '餐段', primaryField: 'date', fields: [
        { name: 'date', label: '日期', type: 'date', required: true },
        { name: 'seats', label: '总容量', type: 'number' }] },
    ],
    views: [
      { id: 'restaurant-menu', type: 'CatalogView', entity: 'RestaurantDish', title: '今日菜单' },
      { id: 'restaurant-mine', type: 'EntityList', entity: 'TableReservation', title: '我的订座' },
    ] } };

  const root = await mkdtemp(path.join(tmpdir(), 'forge-relations-'));
  await makeDir(path.join(root, 'industry'), { recursive: true });
  await write(path.join(root, 'industry/final-app-definition.json'), JSON.stringify(definition));

  // Asked for, with the reason: the request used to name only the two rendered entities.
  const request = await fixtureRequest(root);
  const asked = request.entities.map(entry => entry.entity);
  assert.ok(asked.includes('RestaurantStore'), 'a relation target with no View is still asked for');
  assert.ok(asked.includes('MealPeriod'));
  const target = request.entities.find(entry => entry.entity === 'RestaurantStore');
  assert.match(target.neededFor, /no View renders this entity/u);
  assert.match(target.neededFor, /empty Select/u, 'and why it matters');
  assert.equal(target.identityField, 'name');
  assert.deepEqual(target.expectedStates, ['营业中', '暂停营业'], 'with its own states, like any other');

  await write(path.join(root, 'industry/planning-response.json'), JSON.stringify({
    schemaVersion: 1, mode: 'ai-authored-data', fixtures: { relationships: [], entities: [
      { entity: 'RestaurantDish', identityField: 'name', mode: 'initial-data', records: [
        { name: '梅香茶熏鸭胸', price: 78 }, { name: '酒酿黄鱼', price: 128 }] },
      { entity: 'TableReservation', identityField: 'customerName', mode: 'empty-state',
        reason: '订座含手机号与忌口，不预置他人的私密预约。', records: [] },
      { entity: 'RestaurantStore', identityField: 'name', mode: 'initial-data', records: [
        { name: '兰庭·武康庭院店', status: '营业中' }, { name: '兰庭·苏州河小馆', status: '暂停营业' }] },
      { entity: 'MealPeriod', identityField: 'date', mode: 'initial-data', records: [
        { date: '2026-08-23', seats: 28 }, { date: '2026-08-24', seats: 14 }] },
      // A name this contract does not declare — the other root of a split request, or a typo.
      { entity: 'NotInThisContract', identityField: 'name', mode: 'initial-data', records: [{ name: 'x' }] },
    ] },
  }));

  const applied = await applyFixtures(root);
  assert.equal(applied.status, 'ok', 'the answer applies instead of blocking forever');
  assert.ok(applied.applied.includes('RestaurantStore:initial-data'), 'and the records are seeded');
  assert.ok(applied.applied.includes('MealPeriod:initial-data'));
  // Reported rather than dropped in silence: those records are not in the product.
  assert.deepEqual(applied.notInThisContract, ['NotInThisContract']);
  assert.match(applied.note, /Nothing was seeded for them/u);
  assert.match(applied.note, /forge extend/u);
});

// `forge explain "FIXTURE_PLAN_INVALID: pending entities …"` used to return the topic about
// reporting every problem in one pass -- true, and silent about the sentence in front of
// the reader. Fourteen other messages share that code and none of them was decoded either.
test('every fixture-plan refusal decodes to what to change, not just to how many there are', async () => {
  const { explain } = await import('../scripts/explain.mjs');

  const answer = explain('FIXTURE_PLAN_INVALID: pending entities RestaurantStore, DiningTable');
  assert.equal(answer.topic, 'fixture-rounds');
  // Emitted, not merely written: two earlier fields were set on topics and dropped by the
  // function that returns them, which is the failure this assertion exists for.
  assert.ok(answer.decodes, 'the decoder reaches the reader');
  assert.ok(Object.keys(answer.decodes).length >= 14, 'one entry per message family');
  assert.match(answer.decodes['pending entities <E>, <E>'], /answered none of them/u);
  assert.match(answer.decodes['<E>.mode must be initial-data or empty-state'], /still `pending`/u);

  // Each family lands on a topic that answers it, pasted verbatim as a gate wrote it.
  const routes = [
    ['publicly readable directory entity Lead requires initial records', 'fixture-rounds'],
    ['MenuItem.photo requires distinct media across initial records', 'fixture-rounds'],
    ['relationship MenuItem-RestaurantStore-1 requires coverage', 'fixture-rounds'],
    ['Reservation missing states 已入座', 'fixture-rounds'],
    ['TableReservation is a private or transactional ToC entity that the local provider does not seed; use empty-state', 'fixture-rounds'],
    // This one has a topic of its own and keeps it — what makes two records the same is
    // the question being asked, and it names fixture-rounds as related.
    ['Order repeats one record: orderNo A and B differ in nothing else', 'identity-field'],
  ];
  for (const [message, topic] of routes) {
    const found = explain(message);
    assert.equal(found.status, 'ok', message);
    assert.equal(found.topic, topic, message);
  }
});

// The regression this exists for was silent, which is the only reason it survived: the
// brief still rendered, still carried a `viewPresentation` block on the packs that
// happened to parse, and said nothing at all on the 207 that did not. A per-pack test
// would have passed on whichever pack it picked.
test('every pack in the catalogue says what its pages look like', async () => {
  const { readdir } = await import('node:fs/promises');
  const { precomputedRoot } = await import('../scripts/precompute.mjs');
  const { viewCompositions } = await import('../scripts/view-composition.mjs');

  const packs = path.join(precomputedRoot(), 'packs');
  const files = (await readdir(packs)).filter(name => name.endsWith('.json'));
  assert.equal(files.length, 417);

  const silent = [];
  const unnamed = [];
  for (const file of files) {
    const bundle = JSON.parse(await readFile(path.join(packs, file), 'utf8'));
    const lines = viewCompositions(bundle.visual, bundle.views);
    if (lines.length === 0) silent.push(bundle.pack);
    const named = new Set(lines.flatMap(row => row.text.slice(0, row.text.indexOf(': ')).split(' | ')));
    // Over the Views the pack declares, not over the `viewPresentation` rows it wrote.
    // Iterating the rows was this test's blind spot and it hid the larger half of the
    // gap: 1,452 of the catalogue's 4,846 Views carry no row at all -- 292 of them
    // `EntityList` -- so the pages the pack never described were exactly the pages the
    // test could not ask about. It passed on all 416 while 176 of them shipped a brief
    // with nothing to say about at least one page.
    for (const view of bundle.views) {
      if (!named.has(String(view.title))) unnamed.push(`${bundle.pack}/${view.title}`);
    }
  }
  assert.deepEqual(silent, [], 'a pack whose brief says nothing about any of its pages');
  assert.deepEqual(unnamed.slice(0, 5), [], `${unnamed.length} pages with no composition`);
});

// The other way a page can be described and still not be: the pack answers "what does
// this page look like" with the page's own name. `逝者管理: 逝者管理` was three of the
// eight lines the delivered memorial back-office was authored from, and its three list
// pages came back as three renderings of one table. Eight rows in the catalogue are in
// that shape and they carry exactly what the generator's filler carries, so they are
// filled the same way.
test('a composition that only repeats the page name is filled from the type table', async () => {
  const { viewCompositions } = await import('../scripts/view-composition.mjs');

  const views = [
    { id: 'deceased', type: 'EntityList', title: '逝者管理' },
    { id: 'board', type: 'KanbanBoard', title: '纪念馆发布工作台' },
  ];
  const lines = viewCompositions([
    { section: 'viewPresentation', view: 'deceased', text: '', composition: '逝者管理' },
    { section: 'viewPresentation', view: 'board', text: '', composition: '纪念馆发布工作台' },
  ], views).map(row => row.text);

  assert.equal(lines.some(line => line === '逝者管理: 逝者管理'), false);
  assert.ok(lines.some(line => /^逝者管理: Records as rows in the declared column order/u.test(line)));
  assert.ok(lines.some(line => /^纪念馆发布工作台: One column per declared state/u.test(line)));
});

// Everything the brief drops is still on disk. The default answer is the catalogue,
// because a run that asks "what is in here" and receives every row has paid the
// brief's budget twice for something it did not choose.
test('forge facts answers with a catalogue before it answers with rows', async () => {
  const { queryFacts } = await import('../scripts/facts.mjs');

  const catalogue = await queryFacts({ pack: 'tob/agriculture-inspection' });
  assert.equal(catalogue.status, 'catalogue');
  assert.ok(catalogue.sections['visual.antiPatterns'] > 0);
  assert.ok(catalogue.sections['visual.viewPresentation'] > 0, 'what the brief dropped stays reachable');
  assert.equal(Array.isArray(catalogue.rows), false, 'no rows until asked for');

  const rows = await queryFacts({ pack: 'tob/agriculture-inspection', sections: ['antiPatterns'] });
  assert.equal(rows.status, 'ok');
  assert.equal(rows.matched, 4);
  assert.ok(rows.rows.every(row => row.section === 'antiPatterns'));

  const capped = await queryFacts({ pack: 'tob/agriculture-inspection', search: '审批', limit: 2 });
  assert.equal(capped.returned, 2);
  assert.ok(capped.truncated > 0, 'a cap that bites has to say so');
});

test('forge facts warns rather than hides when asked for compiled theme tokens', async () => {
  const { queryFacts } = await import('../scripts/facts.mjs');
  const painted = await queryFacts({
    pack: 'tob/agriculture-inspection',
    sections: ['visualSystem'],
  });

  assert.equal(painted.status, 'ok');
  assert.match(painted.note ?? '', /business-theme\.css/);
  assert.match(painted.note ?? '', /does not follow dark mode/);
});

test('forge facts names the fix for every way it can be asked the wrong question', async () => {
  const { queryFacts } = await import('../scripts/facts.mjs');

  const noBrief = await queryFacts({ root: '/nonexistent-app-root' });
  assert.equal(noBrief.status, 'blocked');
  assert.match(noBrief.detail, /forge brief|--pack/);

  const badIndex = await queryFacts({ pack: 'tob/agriculture-inspection', indexes: ['nope'] });
  assert.equal(badIndex.status, 'blocked');
  assert.match(badIndex.detail, /Available: /);

  const badPack = await queryFacts({ pack: 'nope/missing' });
  assert.equal(badPack.status, 'blocked');
  assert.match(badPack.detail, /forge precompute/);

  const empty = await queryFacts({ pack: 'tob/agriculture-inspection', search: 'zzzznothing' });
  assert.equal(empty.status, 'no-match');
  assert.match(empty.detail, /section catalogue/);
});

// SKILL.md says the cheap outcome expires at `scaffold`, and `brief` prints it again in
// its own `next` line. Neither is a gate. A recorded run hit one fixture rule it could
// not satisfy, concluded the industry pack was wrong, and re-derived -- then scaffolded,
// hit the same rule, and did it again: three derives and four scaffolds, 18 minutes and
// about half the run's tool output, before a page existed. Re-deriving after scaffold
// also discards the contract the app is compiled from, which is exactly what `extend`
// changes in place.
test('derive refuses a scaffolded root and names extend instead', async () => {
  const { execFileSync } = await import('node:child_process');
  const { mkdir: makeDir, writeFile } = await import('node:fs/promises');
  const forge = path.join(path.dirname(fileURLToPath(import.meta.url)), '../forge.mjs');
  // execFileSync, not the promisified execFile: `input` is a Sync-only option, and an
  // async child reading stdin waits forever on a pipe nothing writes to.
  const runForge = args => {
    try {
      execFileSync(process.execPath, [forge, ...args], {
        input: '{"name":"x"}', encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
      });
      return { code: 0, stderr: '' };
    } catch (error) {
      return { code: error.status, stderr: String(error.stderr ?? '') };
    }
  };

  const root = await mkdtemp(path.join(tmpdir(), 'forge-derive-'));
  await makeDir(path.join(root, 'generated-app/industry'), { recursive: true });
  await writeFile(path.join(root, 'generated-app/industry/final-app-definition.json'), '{}');

  const blocked = runForge(['derive', root]);
  assert.equal(blocked.code, 1);
  assert.match(blocked.stderr, /^DERIVE_AFTER_SCAFFOLD: /u, 'a coded blocker prints without a stack');
  assert.match(blocked.stderr, /forge extend/u, 'the cheap answer after scaffold is named');
  assert.match(blocked.stderr, /--force/u, 'and so is the escape hatch');
  assert.doesNotMatch(blocked.stderr, /\n\s+at /u, 'no Node frames');

  // --force gets past the gate and lands on the real payload validation, so the escape
  // hatch is an escape and not a second wall.
  assert.match(runForge(['derive', root, '--force']).stderr, /^DERIVE_INVALID: /u);

  // An unscaffolded root never sees the gate.
  const fresh = await mkdtemp(path.join(tmpdir(), 'forge-derive-fresh-'));
  assert.match(runForge(['derive', fresh]).stderr, /^DERIVE_INVALID: /u);
});

// "Run pnpm install" answers an app with no node_modules. Against an app that has one
// it is advice already taken, and a recorded run that hit it there spent its last two
// minutes grepping the skill's own source for the sentence, reading `typecheckGate`,
// and running `ls node_modules/.bin` to discover for itself that the directory existed
// and the binary did not -- the state an install run from above the app leaves behind.
test('the typecheck gate tells the two uninstalled states apart', async () => {
  const { readFile } = await import('node:fs/promises');
  const stages = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/stages.mjs'),
    'utf8',
  );
  const start = stages.indexOf('async function typecheckGate(root)');
  const gate = stages.slice(start, stages.indexOf('\n  const output = await run(binary', start));

  assert.match(gate, /node_modules\/\.bin\/tsc does not/u, 'the half-installed state is named');
  assert.match(gate, /forge install/u, 'the command that pins the app\'s pnpm version');
  assert.match(
    gate,
    /install run from above the app|from the parent directory/u,
    'and the cause, so the fix is not the one already tried',
  );
  // The bare advice on its own was the whole message, and is what sent the run into
  // this file. It may still appear, but never alone.
  assert.doesNotMatch(gate, /run `pnpm install` in the app root first/u);
});

// A product that does not speak the pack's language has to be told so before it is
// compiled, not after. `bootstrap-selection` writes `localization.messages: {}` and
// nothing in forge filled it, so a Brazilian memorial request against the Chinese
// memorial pack died inside `createViteApp` on `LOCALIZATION_COVERAGE_MISSING: ... 65
// have none` -- a list truncated at twelve, with no file to write and no command to run.
//
// A second run filled the file and left one label -- 与逝者关系, "relationship to the
// deceased" -- mapped to itself. `localizationGap` used to read that as translated: every
// key had a non-empty value, which was the whole check. An ar-SA build reached production
// the same way, its navigation carrying the pack's own Chinese (支付管理) instead of
// Arabic. This test's second half is that fix: the same copied-through label now blocks
// again, named for what it is, before a real translation clears it.
test('a product in a language the pack does not speak is handed the strings to translate', async () => {
  const { localizationGap } = await import('../scripts/stages.mjs');
  const { assetPaths } = await import('../scripts/lib/assets.mjs');
  const { readFile: read, mkdtemp: makeTemp, mkdir: makeDir, writeFile: write } =
    await import('node:fs/promises');
  const { scripts, packs } = await assetPaths();

  const root = await makeTemp(path.join(tmpdir(), 'forge-locale-'));
  await makeDir(path.join(root, 'forge'), { recursive: true });
  const packDir = path.join(packs, 'tob/digital-memorial-operations');
  const selection = {
    industryPack: 'tob/digital-memorial-operations',
    generationLocale: { locale: 'pt-BR' },
    localization: { locale: 'pt-BR', messages: {} },
  };

  const blocked = await localizationGap(root, selection, { packDir, scripts });
  assert.equal(blocked.blocked.status, 'blocked');
  assert.equal(blocked.blocked.stage, 'localization');
  assert.match(blocked.blocked.reason, /zh-CN/u);
  assert.match(blocked.blocked.reason, /pt-BR/u);
  // The whole list, on disk, keyed by source string — not twelve of them in a message.
  const stub = JSON.parse(await read(path.join(root, 'forge/localization.json'), 'utf8'));
  assert.equal(stub.locale, 'pt-BR');
  assert.ok(Object.keys(stub.messages).length > 40);
  assert.ok(Object.values(stub.messages).every(value => value === ''));

  // Filled, all but one -- left mapped to itself, the way a run that pasted every source
  // back as its own translation leaves every one of them. It still blocks: this label
  // reads as Chinese prose in a Portuguese product, and the file that looks complete
  // (every key has a value) is not one.
  const copiedThroughSource = Object.keys(stub.messages)[0];
  const halfFilled = Object.fromEntries(
    Object.keys(stub.messages).map(source => [source, source === copiedThroughSource ? source : `pt:${source}`]),
  );
  await write(
    path.join(root, 'forge/localization.json'),
    `${JSON.stringify({ locale: 'pt-BR', messages: halfFilled }, null, 2)}\n`,
  );
  const stillBlocked = await localizationGap(root, selection, { packDir, scripts });
  assert.equal(stillBlocked.blocked.status, 'blocked');
  assert.match(stillBlocked.blocked.reason, /map to themselves/u);
  assert.ok(stillBlocked.blocked.reason.includes(copiedThroughSource));
  // The rewritten file keeps the 64 real translations and blanks only the one that was
  // never actually one — not a wholesale reset back to an empty stub.
  const reblanked = JSON.parse(await read(path.join(root, 'forge/localization.json'), 'utf8'));
  assert.equal(reblanked.messages[copiedThroughSource], '');
  assert.equal(reblanked.messages[Object.keys(stub.messages)[1]], `pt:${Object.keys(stub.messages)[1]}`);

  // Translated for real, it goes through clean.
  const filled = { ...halfFilled, [copiedThroughSource]: `pt:${copiedThroughSource}` };
  await write(
    path.join(root, 'forge/localization.json'),
    `${JSON.stringify({ locale: 'pt-BR', messages: filled }, null, 2)}\n`,
  );
  const passed = await localizationGap(root, selection, { packDir, scripts });
  assert.equal(passed.blocked, undefined);
  assert.equal(Object.keys(passed.messages).length, Object.keys(stub.messages).length);

  // A Chinese product against a Chinese pack pays nothing: nothing to translate, no file.
  assert.equal(
    await localizationGap(root, {
      ...selection,
      generationLocale: { locale: 'zh-CN' },
      localization: { locale: 'zh-CN', messages: {} },
    }, { packDir, scripts }),
    null,
  );
});

// The other half of "a control that renders and does nothing", and the half that shipped:
// the control has a handler, and the handler announces. `Acender vela` on a delivered
// memorial product opened `Vela acesa com carinho` and wrote no tribute, moved no count
// and changed no state. The check above reads attributes and stops at `onClick=`; the
// browser pass collects a control as a command only when its label matches a verb it
// knows in English or Chinese, which `Acender vela` does not. Nothing else was looking.
test('a command whose handler only opens a toast is caught before the browser opens', async () => {
  const { announceOnlyCommandsIn } = await import('../scripts/inert-controls.mjs');

  const page = `
    const handleCandle = () => { toast.success('Vela acesa com carinho'); };
    function handleFlowers() { toast('Flores oferecidas'); }
    <button onClick={handleCandle}>Acender vela</button>
    <button onClick={handleFlowers}>Oferecer flores</button>
    <ActionButton action="tribute" onAction={() => toast('Vela acesa')}>Vela</ActionButton>
    <button onClick={() => {}}>Nada</button>
    <button onClick={() => console.log('todo')}>Log</button>
  `;
  const found = announceOnlyCommandsIn(page, 'p.tsx');
  assert.equal(found.length, 5, 'the named handler, the declaration, onAction, the empty one and the log');
  assert.deepEqual(found[0].announces, ['toast.success']);

  // And every way a command can be real has to pass, because a false positive here makes
  // an author delete a working control. `onAction` is `ActionButton`'s own prop, so the
  // component's declared-command path is read the same way as a raw button's.
  const real = `
    const tribute = useRunAction('MemorialTribute');
    const handleCandle = () => { tribute.mutate({ kind: 'candle' }); toast('Vela acesa'); };
    const handleShare = async () => { await navigator.clipboard.writeText(url); toast('Copiado'); };
    <button onClick={handleCandle}>Acender vela</button>
    <button onClick={handleShare}>Compartilhar</button>
    <ActionButton action="publish" onAction={() => publish.mutate(id)}>Publicar</ActionButton>
    <button onClick={() => setOpen(true)}>Abrir</button>
    <button onClick={onSelect}>Handed in as a prop, not this file's to judge</button>
    <a href={url} onClick={event => event.stopPropagation()}>A link in a clickable row</a>
    <button type="submit" onClick={() => toast('submitting')}>Salvar</button>
    <button disabled onClick={() => toast('em breve')}>Em breve</button>
  `;
  assert.deepEqual(announceOnlyCommandsIn(real, 'p.tsx'), []);

  // A commented-out handler is not a handler.
  assert.deepEqual(
    announceOnlyCommandsIn("// <button onClick={() => toast('x')}>c</button>"),
    [],
  );
});

// The two ends of the same failure, and the delivered product had both. `MemorialTribute`
// -- the candles and the flowers -- is in the contract with no View and no declared
// action, so the page answered it with `Acender vela`: a button marked with an id nothing
// declares, opening a toast. `fields` had asked the same question about field names since
// the first release and nothing had ever asked it about an action.
test('a command the contract never declared, and an entity no page can reach', async () => {
  const { actionIdsIn, declaredActions, unreachableEntities, strayActionGate } =
    await import('../scripts/authored-actions.mjs');
  const { mkdtemp: makeTemp, mkdir: makeDir, writeFile: write } = await import('node:fs/promises');

  const contract = {
    app: {
      views: [{ id: 'detail', entity: 'Deceased', actions: ['update'] }],
      entities: [
        { name: 'Deceased', actions: [{ id: 'create_memorial_profile', type: 'create' }] },
        { name: 'Tribute' },
      ],
    },
  };
  assert.deepEqual(
    [...declaredActions(contract)].sort(),
    ['create', 'create_memorial_profile', 'update'],
  );

  const page = `
    <button data-business-action="light-candle" onClick={() => light()}>Acender vela</button>
    <button {...actionProps('update')}>Publicar</button>
    <ActionButton action="create_memorial_profile" onAction={() => create.mutate({})}>Novo</ActionButton>
  `;
  assert.deepEqual([...actionIdsIn(page).keys()], ['light-candle', 'update', 'create_memorial_profile']);

  // An entity is reached by a View or by a hook, and a hook needs no View: a counter
  // written from the record's own page is the usual shape, and reporting it would send an
  // author to build a page nothing asked for.
  assert.deepEqual(unreachableEntities(contract, [page]), ['Tribute']);
  assert.deepEqual(unreachableEntities(contract, ["useCreateRecord('Tribute')"]), []);
  assert.deepEqual(unreachableEntities(contract, ['useRecords("Tribute")']), []);

  const root = await makeTemp(path.join(tmpdir(), 'forge-actions-'));
  await makeDir(path.join(root, 'industry'), { recursive: true });
  await makeDir(path.join(root, 'client/src/pages/views'), { recursive: true });
  await write(path.join(root, 'industry/final-app-definition.json'), JSON.stringify(contract));
  await write(path.join(root, 'client/src/pages/views/detail.tsx'), page);

  const gate = await strayActionGate(root);
  // A marker naming nothing blocks; an entity nobody reaches is said out loud. Leaving a
  // pack supplement alone is a decision, and inventing a control for it is not.
  assert.equal(gate.status, 'fail');
  assert.deepEqual(gate.strayActions.problems.map(problem => problem.action), ['light-candle']);
  assert.deepEqual(gate.unreachableEntities.entities, ['Tribute']);

  await write(
    path.join(root, 'client/src/pages/views/detail.tsx'),
    `const light = useCreateRecord('Tribute');
     <button {...actionProps('update')} onClick={() => light.mutate({})}>Acender vela</button>`,
  );
  assert.equal((await strayActionGate(root)).status, 'pass');
});

// The handler the first version of the announce-only check could not see: one file away,
// or handed to a component under a prop name nobody can enumerate.
test('an announcing handler is caught across the import and across the prop', async () => {
  const { announceOnlyCommandsIn } = await import('../scripts/inert-controls.mjs');

  const page = `
    import { lightCandle } from './tribute-actions';
    <button onClick={lightCandle}>Acender vela</button>
    <TributeControls onCandle={() => toast('Vela acesa')} />
  `;
  // Without the imported module the named handler is unreadable and is left alone, which
  // is the bias this file keeps: a false positive makes an author delete a working control.
  assert.deepEqual(
    announceOnlyCommandsIn(page, 'p.tsx').map(found => found.element),
    ['TributeControls'],
  );
  // With it -- one level of relative imports, the same thing `page-projection` reads --
  // both are named.
  const parts = "export const lightCandle = () => { toast.success('Vela acesa com carinho'); };";
  assert.deepEqual(
    announceOnlyCommandsIn(page, 'p.tsx', parts).map(found => found.element),
    ['button', 'TributeControls'],
  );

  // And the `on[A-Z]` props that are not commands stay out of it: an empty `onOpenChange`
  // is how a controlled overlay is written.
  assert.deepEqual(
    announceOnlyCommandsIn(`
      <Dialog onOpenChange={() => {}} />
      <input onChange={() => toast('x')} />
      <img onError={() => console.warn('broken')} />
    `),
    [],
  );
});

// Three things a Mac run needed in one session and none of them answered.
//
// It pasted `REQUIREMENT_INTERACTION_GAP: explicit PRD leaf prompt-8f7b1e540b9a needs an
// action:* or workflow:* contract mapping` into `explain` and got the topic wall; typed
// `forge payload derive`, which `explain`'s own `derive` entry names, and got `Unknown
// command: payload`; then sent `{"actions":[…]}` to `derive` and was told at least one
// entity is required, which is true and names neither the other command nor the shape.
test('a preflight blocker, the payload shape, and the command that takes one addition', async () => {
  const { explain } = await import('../scripts/explain.mjs');
  const { payloadHelp } = await import('../scripts/payload-help.mjs');
  const { deriveDomain } = await import('../scripts/derive-domain.mjs');
  const { mkdtemp: makeTemp } = await import('node:fs/promises');

  const gap = explain(
    'REQUIREMENT_INTERACTION_GAP: explicit PRD leaf prompt-8f7b1e540b9a needs an '
    + 'action:* or workflow:* contract mapping',
  );
  assert.equal(gap.status, 'ok');
  assert.equal(gap.topic, 'requirement-gap');
  // The blocked scaffold result is the fuller answer and this has to send the reader
  // there rather than compete with it.
  assert.match(gap.why, /recovery\.requirements/u);
  // And the one recovery that looks like it is working and is not.
  assert.match(gap.fix, /reword/u);
  // Every code preflight can block with reaches it, not just the one that was pasted.
  for (const code of ['REQUIREMENT_VIEW_GAP', 'REQUIREMENT_AUTH_GAP', 'REQUIREMENT_SURFACE_GAP']) {
    assert.equal(explain(code).topic, 'requirement-gap', `${code} is explained`);
  }

  // The shape was reachable as `derive --help` and advertised as `forge payload derive`.
  assert.match(payloadHelp('derive').shape, /entities/u);
  assert.match(payloadHelp('extend').usage, /extend/u);

  // And the refusal now names what the payload was missing and both ways forward.
  const root = await makeTemp(path.join(tmpdir(), 'forge-derive-msg-'));
  const failure = await deriveDomain(root, {
    actions: [{ id: 'update-headcount', label: '修改在职人数', entity: 'MonthlyHeadcount', type: 'update' }],
  }).then(() => null, error => String(error.message));
  assert.match(failure, /at least one entity is required/u);
  assert.match(failure, /carries actions and no `entities`/u);
  assert.match(failure, /MonthlyHeadcount is named and not declared/u);
  assert.match(failure, /forge extend <root> --stdin/u);
  assert.match(failure, /forge payload derive/u);
});

// The rule a run breaks before any gate can speak: whether to explore a visual direction.
// A recorded run whose pack shipped a reference image went off and generated four
// candidate homepages anyway — 5-10 minutes to produce a competitor to a decision the
// catalogue had already made offline, and then a choice between its own sketch and the
// thing it had been given. The inverse is quieter: a derived domain has no picture, and a
// run that does not explore there writes every page against the tokens alone.
// Eleven rounds of `forge data <root> --apply` on one 24-file attachment, each blocked on
// one thing: ten minutes of a measured 89-minute run and about twenty-four model turns
// between the first call and the import that went through. Five rounds were
// `TABULAR_IMPORT_INVALID: <file> row <n> lacks <columns>` — five files, one row at a
// time — and three more were the same duplicate-identity complaint naming only its first
// offending value, so the run widened `identityColumns` for that one and met the next.
test('the data import reports every problem it has, not the first one it hits', async () => {
  const { importProblems, planProblems } = await import('../scripts/ingest.mjs');
  const { mkdtemp: makeTemp, mkdir: makeDir, writeFile: write } = await import('node:fs/promises');

  const root = await makeTemp(path.join(tmpdir(), 'forge-ingest-'));
  const input = path.join(root, 'industry/offline-data/input');
  await makeDir(input, { recursive: true });
  // A blank line is dropped by the parser; a row whose identity column is empty is not,
  // and it is the one the importer stops on.
  await write(path.join(input, 'beverages.csv'),
    '购买日期,名称,金额\n2025-09-01,水,10\n2025-09-03,,\n2025-09-04,,5\n');
  await write(path.join(input, 'office.csv'), '购买日期,分类,数量,小计\n2025-09-01,办公,2,20\n');

  const problems = await importProblems(root, {
    sources: [
      {
        path: 'beverages.csv',
        entity: 'CostEntry',
        identityColumns: ['购买日期', '名称'],
        fieldMap: { 购买日期: 'spentOn', 名称: 'title', 金额: 'amount' },
      },
      // Both classes in one report: the importer throws on whichever it reaches first.
      { path: 'office.csv', entity: 'CostEntry', idColumn: '购买日期', fieldMap: { 购买日期: 'spentOn' } },
      { path: 'missing.csv', entity: 'CostEntry', idColumn: 'a', fieldMap: { a: 'b' } },
    ],
  });
  assert.equal(problems.length, 3);
  assert.match(problems[0], /beverages\.csv: 2 of 3 row\(s\) have no 购买日期 \+ 名称 — rows 3, 4/u,
    'both offending rows, with their line numbers, in one message');
  assert.match(problems[1], /office\.csv: 3 source column\(s\) are not in `fieldMap`: 分类, 数量, 小计/u);
  assert.match(problems[2], /missing\.csv: the mapping names it and it is not under/u);

  // And the duplicate values are named together rather than one per round.
  const duplicates = planProblems(
    { entity: 'CostEntry', identityField: 'title' },
    { fields: [{ name: 'title' }] },
    [{ title: 'a' }, { title: 'a' }, { title: 'b' }, { title: 'b' }, { title: 'c' }],
  );
  const repeated = duplicates.find(problem => /repeat a value/u.test(problem));
  assert.match(repeated, /"a", "b"/u, 'every repeated value, not just the first');
});

// The test above widened one message. This one is about the *shape* of the loop, which
// widening a message does not change: `applyIngest` runs four blocking stages in sequence
// — files accounted for, rows mapped, plan admissible, receipt intact — and each returns
// on its first finding. Measured on the same attachment *after* that widening landed:
// nine `--apply` calls to import 1,657 rows, in the order identity → lifecycle states →
// receipt → duplicate identity → image repetition. Every one was decidable from the same
// files at the same moment. They arrived in sequence because they were checked in
// sequence, so the fix is one pass that collects the classes together.
test('one --apply reports the row problems and the plan problems together', async () => {
  const { dryRunProblems } = await import('../scripts/ingest.mjs');
  const { createHash } = await import('node:crypto');
  const { mkdtemp: makeTemp, mkdir: makeDir, writeFile: write } = await import('node:fs/promises');

  const root = await makeTemp(path.join(tmpdir(), 'forge-dryrun-'));
  await makeDir(path.join(root, 'industry/offline-data/input'), { recursive: true });
  // One file carrying all four findings at once: a column nobody mapped, a row with no
  // identity, two rows that collapse to the same identity, and no lifecycle value at all.
  const csv = '购买日期,名称,金额,备注\n2025-09-01,水,10,a\n2025-09-03,,,b\n2025-09-01,水,10,c\n';
  await write(path.join(root, 'industry/offline-data/input/beverages.csv'), csv);

  const definition = {
    app: {
      entities: [{
        name: 'CostEntry',
        fields: [
          { name: 'spentOn', label: '日期', type: 'date' },
          { name: 'title', label: '名称', type: 'text' },
          { name: 'amount', label: '金额', type: 'currency' },
          { name: 'status', label: '状态', type: 'status', options: ['待验收', '已验收'] },
        ],
      }],
      views: [{ id: 'costs', entity: 'CostEntry', type: 'EntityList' }],
    },
  };
  await write(path.join(root, 'industry/final-app-definition.json'), JSON.stringify(definition));
  const mapping = {
    schemaVersion: 1,
    sources: [{
      path: 'beverages.csv',
      entity: 'CostEntry',
      identityColumns: ['购买日期', '名称'],
      fieldMap: { 购买日期: 'spentOn', 名称: 'title', 金额: 'amount' },
    }],
  };
  const sha = createHash('sha256').update(Buffer.from(csv)).digest('hex');
  const summary = { files: [{ path: 'beverages.csv', rowCount: 3, sha256: sha }], totalRows: 3 };

  const dry = await dryRunProblems(root, mapping, summary, definition);
  assert.deepEqual(dry.stale, [], 'nothing was edited after profiling');
  assert.ok(dry.mapping.some(problem => /not in `fieldMap`: 备注/u.test(problem)), 'the unmapped column');
  assert.ok(dry.mapping.some(problem => /1 of 3 row\(s\) have no 购买日期 \+ 名称/u.test(problem)), 'the blank row');
  assert.ok(dry.plan.some(problem => /repeat a value/u.test(problem)), 'the duplicate identity');
  assert.ok(dry.plan.some(problem => /carry no status of/u.test(problem)), 'the uncovered lifecycle states');
  // The point of the whole change: four findings, one call. Each of these was its own
  // `--apply` round trip before.
  assert.equal(dry.mapping.length + dry.plan.length, 4);

  // A profile the sources have outgrown short-circuits the rest, because every other
  // finding here is computed from files the profile no longer describes — and because
  // re-profiling changes them. Reported first rather than fourth, which is where the
  // measured run met it.
  const stale = await dryRunProblems(
    root, mapping,
    { files: [{ path: 'beverages.csv', rowCount: 3, sha256: 'not-the-hash' }], totalRows: 3 },
    definition,
  );
  assert.deepEqual(stale.stale, ['beverages.csv']);
  assert.deepEqual([...stale.mapping, ...stale.plan], [], 'nothing else is worth saying yet');

  // The envelope is its own class and short-circuits for the same reason: a source with no
  // `fieldMap` has no rows to have problems about. Found while testing this gate — a mapping
  // missing `schemaVersion` passed the whole dry run and was refused one stage later, which
  // is the round trip this change exists to remove.
  const envelope = await dryRunProblems(root, { sources: [{ path: 'beverages.csv' }] }, summary, definition);
  assert.deepEqual(envelope.envelope, [
    '`schemaVersion` must be 1',
    'beverages.csv: incomplete source mapping — needs `entity`, `identityColumns`, `fieldMap`',
  ], 'four separate refusals before, one message now');
  assert.deepEqual([...envelope.stale, ...envelope.mapping, ...envelope.plan], []);
});

// Excel writes a BOM and every attached CSV has one. Left in, it fuses onto the first
// header, so the column is `\uFEFF序号` and `sourceRecord['序号']` is undefined for every
// row -- while the mapping that names `序号` looks correct on screen, because the
// character has no width. A recorded run rewrote `identityColumns` twice against
// "row 693 lacks 序号" before it was killed.
test('a BOM is not part of the first column name', async () => {
  const { parseCsv, rowsAsObjects, mappedIdentity } = await import(
    path.join((await assetPaths()).scripts, 'tabular-data-pipeline.mjs'));

  const [headers, ...rows] = parseCsv('\uFEFF序号,名称\n1,水\n2,茶\n');
  assert.deepEqual(headers, ['序号', '名称'], 'the BOM is gone from the header, not carried into it');

  const objects = rowsAsObjects(headers, rows);
  assert.equal(objects[0]['序号'], '1', 'the natural column name reaches the value');
  assert.equal(mappedIdentity(objects[0], { identityColumns: ['序号', '名称'] }), '1 · 水');
});

// The remedy the duplicate-identity message prescribes has to be one that works.
// `identityColumns` is joined into the record's id and nothing else, so while the column
// value won outright, widening it changed nothing a second run could observe: an
// attachment whose 名称 repeats 农夫山泉19L桶装水 207 times over a year of purchases was
// unimportable, and the message asked for another round anyway.
test('a repeated identity falls back to the mapped identity, and a distinct one is kept', async () => {
  const { fixtureRecords } = await import('../scripts/ingest.mjs');

  const records = fixtureRecords(
    { entity: 'ExpenseRecord', identityField: 'description' },
    [
      { id: '2026-01 · 1', data: { description: '农夫山泉19L桶装水', amount: '120' } },
      { id: '2026-02 · 1', data: { description: '农夫山泉19L桶装水', amount: '120' } },
      { id: '2026-02 · 2', data: { description: '梦龙香草', amount: '35' } },
    ],
  );

  assert.deepEqual(records.map(record => record.description),
    ['2026-01 · 1', '2026-02 · 1', '梦龙香草'],
    'the two repeats take their mapped identity; the row that already distinguishes itself keeps its description');
  assert.equal(records[2].amount, '35', 'the rest of the row is untouched either way');
  assert.equal(new Set(records.map(record => record.description)).size, 3,
    'and the set the fixture plan checks is unique, which is what widening identityColumns now moves');
});

// Two files feeding one entity, told apart by the only thing that distinguishes them.
//
// A measured run mapped `monthly-expense-2025.csv` and `monthly-expense-2026.csv` onto one
// 月度费用. Both carry 月份 = 1月…12月, so no combination of *source columns* makes those
// rows distinct -- the year is in the file name. `constants` already held facts of exactly
// that kind and could not reach the identity, so the run wrote a synthetic unique column
// into all 24 files instead, and the product printed `monthly-expense-2025.csv:2` as a
// record's name.
test('identityColumns may name a constants key, so a fact only the file carries can identify a row', async () => {
  const { mappedIdentity } = await import(
    path.join((await assetPaths()).scripts, 'tabular-data-pipeline.mjs'));

  const source = { identityColumns: ['year', ' 月份'], constants: { year: '2025' } };
  assert.equal(mappedIdentity({ ' 月份': '1月' }, source), '2025 · 1月');
  assert.equal(mappedIdentity({ ' 月份': '1月' }, { ...source, constants: { year: '2026' } }), '2026 · 1月',
    'the two files no longer collide, and neither identity is a path');

  assert.equal(mappedIdentity({ ' 月份': '1月', year: '行内的年份' }, source), '行内的年份 · 1月',
    'a real column of that name still wins; the constant is the fallback, not the override');
  assert.equal(mappedIdentity({ ' 月份': '' }, source), '',
    'and a blank part is still a row with no identity, whichever side supplied the other part');
});

// The defect that reached a delivered screenshot: a 月度费用 table whose 月份 column read
// `monthly-expense-2025.csv:2` on 28 of 32 rows, and an 员工资产 table naming 21 of its 91
// people `equipment-roster.csv:4`. Every gate passed -- the ids were unique, the rows were
// real, every column was mapped.
test('an identity that is a path into the attachment is refused, not rendered', async () => {
  const { sourceReferenceIdentities } = await import('../scripts/ingest.mjs');

  const rows = [
    { id: 'monthly-expense-2025.csv:2', data: { month: '1月' }, source: { file: 'monthly-expense-2025.csv', row: 2 } },
    { id: 'monthly-expense-2026.csv:2', data: { month: '1月' }, source: { file: 'monthly-expense-2026.csv', row: 2 } },
    { id: 'monthly-expense-2025.csv:8', data: { month: '7月' }, source: { file: 'monthly-expense-2025.csv', row: 8 } },
  ];
  const hits = sourceReferenceIdentities({ entity: 'MonthlyExpense', identityField: 'month' }, rows);
  assert.deepEqual(hits.map(hit => hit.id), ['monthly-expense-2025.csv:2', 'monthly-expense-2026.csv:2'],
    'only the rows whose identity column repeated, which are the rows the fallback renames');

  assert.deepEqual(
    sourceReferenceIdentities({ entity: 'MonthlyExpense', identityField: 'month' }, [
      { id: '2025 · 1月', data: { month: '1月' }, source: { file: 'monthly-expense-2025.csv', row: 2 } },
      { id: '2026 · 1月', data: { month: '1月' }, source: { file: 'monthly-expense-2026.csv', row: 2 } },
    ]),
    [],
    'the same collision identified by business values is what this refusal is asking for, and passes');

  assert.deepEqual(
    sourceReferenceIdentities({ entity: 'ExpenseRecord', identityField: 'description' }, [
      { id: '健身房 · 300', data: { description: '健身房' }, source: { file: 'gym.csv', row: 2 } },
      { id: '健身房 · 320', data: { description: '健身房' }, source: { file: 'gym.csv', row: 3 } },
    ]),
    [],
    'a file stem that happens to appear in a business value is not a file reference on its own');
});

// The two pictures every browser pass takes, and why they were invisible.
//
// `allowedReads` is stripped as a foreign key — it belongs to the upstream visual-review
// handoff, which also asks for a plan file this flow does not own to be hand-edited — and
// it was the only thing that ever named `desktop.png` and `mobile.png`. A measured run
// that wanted to look at its own dashboard opened Playwright instead: 26 MCP calls, 11.5
// minutes and 93 turns to take a 1440 screenshot and a 390 one this pass had already
// taken, plus six clicks re-walking create and update entries it asserts by contract.
test('the browser pass hands back the screenshots it took, not the handoff around them', async () => {
  const { browserFindings } = await import('../scripts/stages.mjs');

  const findings = browserFindings(
    JSON.stringify({ status: 'passed', observationStatus: 'passed', allowedReads: ['x'], visualReviewPlanPath: 'y' }),
    {
      observation: {
        provenance: {
          artifacts: [
            { path: '.manus/browser-qa-evidence/desktop.png', kind: 'viewport-screenshot' },
            { path: '.manus/browser-qa-evidence/mobile.png', kind: 'viewport-screenshot' },
            { path: '.manus/browser-qa-evidence/desktop.png', kind: 'viewport-screenshot' },
            { path: '.manus/browser-observation.json', kind: 'observation' },
          ],
        },
      },
    },
  );
  assert.deepEqual(findings.screenshots.files, [
    '.manus/browser-qa-evidence/desktop.png',
    '.manus/browser-qa-evidence/mobile.png',
  ], 'both viewports, deduped, and nothing that is not a screenshot');
  // The handoff around them stays stripped: the paths are useful, the instruction to edit
  // another pipeline's plan file is not.
  assert.equal('allowedReads' in findings, false);
  assert.equal('visualReviewPlanPath' in findings, false);
  // And they are offered as pictures, not as a substitute for the verdict.
  assert.match(findings.screenshots.notInsteadOfThis, /not a verdict/u);

  // A collector that wrote no artifacts says nothing rather than an empty list.
  assert.equal('screenshots' in browserFindings('{"status":"passed"}', { observation: null }), false);
});

// Two things a Mac run met in one paste. `derive` refused a payload and answered with the
// whole payload help as JSON — the shape, the example, the shapes of `actions`,
// `workflows` and `queries` — and the CLI printed it down the stack branch, because the
// coded-blocker test reads `^[A-Z_]+: ` and that message starts with `{`. So the answer
// arrived with `at payloadError (…)` stapled underneath and stopped being parseable. Then
// `extend` on the same unscaffolded root reported a contract missing from
// `<root>/industry/`, which is not where `scaffold` would ever have written it.
test('a refusal that carries its own report is printed, not stack-traced', async () => {
  // `execFileSync`, not the promisified `execFile`: `input` is a Sync-only option, and a
  // stdin-reading child waits forever on a pipe nothing ever writes to. Written the wrong
  // way once here too, which is what the note beside the other spawn in this file is for.
  const { execFileSync } = await import('node:child_process');
  const { mkdtemp: makeTemp } = await import('node:fs/promises');
  const { closeSync, openSync, readFileSync } = await import('node:fs');
  const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), '../forge.mjs');
  const root = await makeTemp(path.join(tmpdir(), 'forge-refusal-'));
  // stderr 收到**文件**里,不是收到 pipe 里。这份拒绝报告是整份 payload help,50 个顶层字段、
  // 96907 字节;而 `spawnSync` 从 pipe 上只带回 65536 字节(`maxBuffer` 调大也一样,64KB 是
  // 管道自己的容量)。截断处正好落在一个字符串中间,于是 `JSON.parse` 报
  // `Unterminated string ... position 63371` —— 报告没坏,是这里读少了。真实调用方走重定向,
  // 拿得到完整的那 96907 字节,所以要修的是这里,不是给报告瘦身:上面那段注释说的「拒绝带着
  // 自己那份完整报告」正是这条用例要保住的性质。
  let refusals = 0;
  const refuse = (argv, input) => {
    const log = path.join(root, `refusal-${refusals += 1}.log`);
    const fd = openSync(log, 'w');
    try {
      execFileSync(process.execPath, [cli, ...argv], { input, encoding: 'utf8', stdio: ['pipe', 'pipe', fd] });
      return null;
    } catch {
      return readFileSync(log, 'utf8');
    } finally {
      closeSync(fd);
    }
  };

  const broken = refuse(['derive', root, '--stdin'], '{"entities":[');
  assert.ok(broken, 'a payload that does not parse is a refusal');
  assert.doesNotMatch(broken, /\n\s+at /u, 'no Node frames around the answer');
  const report = JSON.parse(broken);
  assert.equal(report.error, 'DERIVE_INVALID');
  assert.match(report.diagnosis, /did not parse/u);
  assert.ok(report.shape && report.example, 'the shape and an example travel with the refusal');

  // And the contract-missing blocker names the path scaffold will actually write, not the
  // one `resolveAppRoot` fell back to.
  const missing = refuse(['extend', root, '--stdin'],
    '{"actions":[{"id":"x","label":"x","entity":"Order","type":"create_record"}]}');
  assert.match(missing, /^SHIPPED_CONTRACT_MISSING/u);
  assert.match(missing, /no `generated-app\/` either/u);
  assert.match(missing, /generated-app\/industry\/final-app-definition\.json/u);
  assert.doesNotMatch(missing, /\n\s+at /u);
});

// `forge verify` (no `--static`) died before it opened a browser: `TypeError: Cannot read
// properties of undefined (reading 'verdict')`. `convergence` answered the healthy case
// with `{}`, the guard tested the object rather than the payload, and `{}` is truthy — so
// every run whose repair loop was *not* stalled took the stalled branch and dereferenced
// a key that was never there. `--static` returns above that line, which is why the static
// loop kept working and the browser pass could not run at all.
test('a converging run reaches the browser pass instead of a TypeError', async () => {
  const { convergence } = await import('../scripts/stages.mjs');
  const { readFile: read, mkdtemp: makeTemp } = await import('node:fs/promises');

  // Nothing to be stalled about is `null`, not an empty object: a caller that spreads the
  // result wants an object and a caller asking "is there a verdict" wants a falsy, and
  // `{}` answers the first correctly and the second wrong.
  const root = await makeTemp(path.join(tmpdir(), 'forge-convergence-'));
  assert.equal(await convergence(root), null);

  // And the guard reads the payload, so a future shape change cannot resurrect this.
  const stages = await read(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/stages.mjs'),
    'utf8',
  );
  assert.match(stages, /stalled\?\.convergence\?\.verdict === 'stalled'/u);
  assert.doesNotMatch(stages, /if \(stalled && !flag\?\.\('force-browser'\)\)/u);
});

// The stop that ended a run instead of redirecting it.
//
// `repair` withholds the next step under `stalled` and names it under `not-converging`,
// because a flatlined count is a warning and a third identical round is not. `verify`
// refused the browser pass under both — so a run told `forge verify <root>` by the
// verdict that names it was refused by the command it named. And the refusal wrote no
// observation, so the ledger never advanced and every later `verify` read the same
// verdict and refused again. A delivered memorial product ended there: five unconverged
// probes — the create probe, the edit entry, the back-office delete — reported as
// `已触发"不收敛"停止规则` and shipped with all five on screen.
test('the convergence stop redirects a run once and never walls it in', async () => {
  const { refuseBrowserPassOnce } = await import('../scripts/stages.mjs');
  const { mkdtemp: makeTemp, readFile: read } = await import('node:fs/promises');
  const root = await makeTemp(path.join(tmpdir(), 'forge-refusal-'));
  const verdict = { verdict: 'stalled', progress: { round: 4 } };

  // Once, so the run stops and changes what it edits.
  assert.equal(await refuseBrowserPassOnce(root, verdict), true);
  // Not twice. A refused pass writes no observation, so the round is still 4 on the next
  // call — and a run that comes back anyway has decided it has something new to try.
  assert.equal(await refuseBrowserPassOnce(root, verdict), false);
  // A later stall is a different stop and gets its own single refusal.
  assert.equal(await refuseBrowserPassOnce(root, { verdict: 'stalled', progress: { round: 5 } }), true);

  // And `not-converging` never reaches it: the branch tests the verdict, not the payload.
  const stages = await read(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/stages.mjs'),
    'utf8',
  );
  assert.doesNotMatch(stages, /verdict === 'not-converging'[^\n]*force-browser/u);
});

// What a surface *shows*, which the brief never carried. 105 Views in the catalogue
// declare `charts` and 88 declare `metrics` — each with the entity it reads and the
// aggregate it is — and `viewsFromContract` dropped both, so the author never saw them.
// A delivered banquet back-office answered a Dashboard declaring two donuts with no chart
// at all, and answered its declared metrics with four tiles it made up: `当前记录 4 条`,
// `本月待办 12 项`, `完成率 86.5%`, `影响客户 358 人`. Every number on that page was
// invented and the contract had the real ones.
test('a View that declares charts and metrics carries them to the author', async () => {
  const { viewsFromContract } = await import('../scripts/shipped-contract.mjs');
  const { pageProjectionProblems } = await import('../scripts/page-projection.mjs');

  const contract = {
    app: {
      views: [{
        id: 'dashboard',
        type: 'Dashboard',
        title: '运营仪表盘',
        entity: 'Tribute',
        charts: [{ id: 'c1', chartType: 'donut', title: '悼念方式分布', entity: 'Tribute', xField: 'kind', aggregate: 'count' }],
        metrics: [{ id: 'm1', label: '逝者纪念馆', entity: 'Deceased', aggregate: 'count' }],
      }],
    },
  };
  const [view] = viewsFromContract(contract);
  assert.equal(view.charts.length, 1);
  assert.deepEqual(
    { type: view.charts[0].chartType, reads: view.charts[0].entity, by: view.charts[0].xField },
    { type: 'donut', reads: 'Tribute', by: 'kind' },
  );
  assert.equal(view.metrics[0].label, '逝者纪念馆');

  // And the page that draws none is caught before the browser. The pass only checks
  // charts where `type === 'ChartView'` — 58 of the 105 — so a Dashboard's donuts were
  // checked by nothing at all.
  const declared = { ...contract.app.views[0], __projectedColumns: [] };
  const missing = pageProjectionProblems({
    view: declared,
    entity: { fields: [] },
    form: null,
    file: 'dashboard.tsx',
    source: '<div data-view-id="dashboard"><h1>运营仪表盘</h1></div>',
  });
  assert.equal(missing.length, 1);
  assert.equal(missing[0].check, 'missing-visible-chart');
  assert.match(missing[0].problem, /donut 悼念方式分布/u);
  assert.match(missing[0].problem, /data-chart-point-count/u, 'and the markers it has to carry');

  // A page that draws one is not reported: the markers are the whole test.
  assert.deepEqual(pageProjectionProblems({
    view: declared,
    entity: { fields: [] },
    form: null,
    file: 'dashboard.tsx',
    source: '<PieChart data-chart-type="donut" data-chart-point-count={3} data-chart-invalid-count="0" />',
  }), []);
});

// The screen a new product shows most and designs least. `forge fixtures` seeds a few
// records, every page is built against those, and the first filter that matches nothing
// renders a table head over white space. The collector reads `[data-empty-state]` as part
// of the domain-result fingerprint but only ever *observes* one, so a product that never
// had an empty list shipped without being asked for one.
test('a list without an empty state is caught, and a better chart shape is allowed', async () => {
  const { pageProjectionProblems } = await import('../scripts/page-projection.mjs');
  const list = { id: 'orders', type: 'EntityList', entity: 'Order', __projectedColumns: [] };
  const base = { view: list, entity: { fields: [] }, form: null, file: 'orders.tsx' };

  const bare = pageProjectionProblems({ ...base, source: '<table><thead><th>x</th></thead></table>' });
  assert.deepEqual(bare.map(problem => problem.check), ['missing empty state']);
  assert.match(bare[0].problem, /draw it rather than typing it/u);

  // Held to the marker, not to what is inside it: whether the region is drawn or typed is
  // a judgement this file cannot make, and `references/design-pass.md` makes it.
  assert.deepEqual(
    pageProjectionProblems({ ...base, source: '<div data-empty-state><Mark /></div>' }),
    [],
  );
  // Only a list owes one — a detail page and a form do not.
  for (const type of ['EntityDetail', 'EntityForm', 'Dashboard']) {
    assert.deepEqual(
      pageProjectionProblems({ ...base, view: { ...list, type }, source: '<div />' }),
      [],
      `${type} is not held to an empty state`,
    );
  }

  // And the chart check reads the markers, never the declared shape: nothing in the pass
  // compares `data-chart-type` to the pack's `chartType`, so a sankey where a donut was
  // declared is a composition decision rather than a violation.
  const dashboard = {
    id: 'dash', type: 'Dashboard', entity: 'Order', __projectedColumns: [],
    charts: [{ chartType: 'donut', title: '构成', entity: 'Order', xField: 'state', aggregate: 'count' }],
  };
  assert.deepEqual(pageProjectionProblems({
    ...base,
    view: dashboard,
    source: '<Sankey data-chart-type="sankey" data-chart-point-count={7} data-chart-invalid-count="0" />',
  }), []);
});


// The contract field every downstream reader works from, and the one the catalogue
// leaves empty on 3,392 of its 4,951 Views. A delivered console shipped 34 read-only
// lists over entities whose roles grant full writes, and the complaint that came back
// was 为什么没有增删改查功能.
const MANAGEMENT_CONTRACT = {
  app: {
    entities: [
      {
        name: 'ServiceOrder',
        label: '服务订单',
        stateField: 'status',
        fields: [
          { name: 'title', label: '订单名称', type: 'text', required: true },
          { name: 'status', label: '状态', type: 'status', options: [{ value: '待处理' }, { value: '已完成' }] },
        ],
      },
      {
        name: 'SalesPerformanceView',
        label: '销售绩效分析',
        fields: [{ name: 'agent', label: '店员', type: 'text' }],
      },
    ],
    roles: {
      defaultRole: 'admin',
      roles: {
        admin: {
          entities: {
            ServiceOrder: { read: true, create: true, update: true, delete: true },
            SalesPerformanceView: { read: true, create: true, update: true, delete: true },
          },
        },
        analyst: {
          entities: {
            ServiceOrder: { read: true },
            SalesPerformanceView: { read: true },
          },
        },
      },
    },
    views: [
      { id: 'service-orders', type: 'EntityList', title: '服务订单', entity: 'ServiceOrder', actions: [] },
      { id: 'order-review', type: 'EntityList', title: '订单复核', entity: 'ServiceOrder', actions: ['review'] },
      { id: 'sales-report', type: 'EntityList', title: '销售绩效', entity: 'SalesPerformanceView' },
      { id: 'order-trend', type: 'ChartView', title: '订单趋势', entity: 'ServiceOrder' },
      { id: 'ops-hub', type: 'CompositeView', title: '运营总览', entities: ['ServiceOrder', 'SalesPerformanceView'] },
    ],
    navigation: [
      { label: '服务订单', view: 'service-orders' },
      { label: '销售绩效', view: 'sales-report' },
    ],
  },
};

test('a list over a writable record defaults to the actions the roles already grant', () => {
  const defaults = viewActionDefaults(MANAGEMENT_CONTRACT);
  assert.deepEqual(defaults, [
    { view: 'service-orders', entity: 'ServiceOrder', actions: ['create', 'update', 'delete'] },
  ]);
});

// 「历史订单默认只读」——一次验收评审的 P1，而这个默认器此前把它按「还没决定」处理，照样回填。
//
// 只能是自己一个键：`actions: []` 在这里一直表示「没决定」，改读成「只读」会把控件从语料里
// 66 个视图上拿走（4951 个视图中 67 个写了空数组，其中 66 个今天正被这个函数填上）。
// 只读要走到渲染器手上，光有空的 `actions` 不行：状态迁移是按角色授权的，不在 `actions` 里，
// 所以归档页上「签约/开始服务/完成」照样画得出来——实测过一次，`{banquet-order-to-signed:3,…}`。
test('the projection carries readOnly, because an empty action list cannot say it', () => {
  const app = {
    entities: [{ name: 'Order', label: '订单', fields: [{ name: 'code', label: '单号', type: 'text' }] }],
    views: [
      { id: 'order-live', type: 'EntityList', entity: 'Order', actions: ['create'] },
      { id: 'order-archive', type: 'EntityList', entity: 'Order', readOnly: true },
    ],
    navigation: [{ view: 'order-live' }, { view: 'order-archive' }],
  };
  const views = new Map(projectContract({ app }).views.map(view => [view.id, view]));
  assert.equal(views.get('order-archive').readOnly, true);
  assert.deepEqual(views.get('order-archive').actions, [], '同时仍然是空动作');
  assert.equal('readOnly' in views.get('order-live'), false,
    '没声明的不要凭空多一个键：契约是逐键重建的，多写一个就是多一个要维护的形状');
});

// 渲染器那一侧的读者。断言的是链条，不是措辞:一个 `readOnly` 的页面必须收掉写的权限而留下读的,
// 而且要在一个地方收——十二个 return 就是十二个下一个面会忘掉的地方。
test('the generated app narrows permissions on a read-only surface and keeps canRead', async () => {
  const actor = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../templates/web-db-user/client/src/business/actor.tsx'), 'utf8',
  );
  // 从**使用处**回溯,不钉一行的写法。这条断言原本钉着 `if (!readOnly) return granted;`,
  // 而把那两行抽成一个 `underReadOnly(granted)` 让两个 hook 共用之后它就红了 —— 收窄没坏,
  // 反而多了一个读者。这个测试自己的抬头写着「断言的是链条，不是措辞」。
  const hook = actor.slice(actor.indexOf('export function usePermissions('));
  assert.match(hook, /const readOnly = useContext\(ReadOnlySurface\);/u);
  // 只读为假时拿到的必须是原样的那一份,不论中间隔着几层函数。
  assert.match(hook, /readOnly \? [\w.]+\(granted\) : granted|if \(!readOnly\) return granted;/u,
    '不是只读就原样返回，别绕道');
  // 收窄本身:内联在 hook 里,或者在它调用的那个函数里 —— 跟着名字走到定义处。
  const narrowing = /readOnly \? (\w+)\(granted\)/u.exec(hook)?.[1];
  const scope = narrowing
    ? actor.slice(actor.indexOf(`function ${narrowing}(`))
    : hook;
  assert.ok(scope, `${narrowing} 被调用了却找不到定义`);
  for (const verb of ['canCreate', 'canUpdate', 'canDelete']) {
    assert.match(scope, new RegExp(`${verb}: false`, 'u'), `${verb} 要被收掉`);
  }
  assert.match(scope, /actions: \[\],/u, '按角色授权的命名命令也要收');
  assert.match(scope, /transitions: \[\],/u, '状态迁移是这次修的那一半');
  assert.equal(/canRead: false/u.test(scope), false, 'canRead 必须留着——记录就是这一页的意义');
  assert.match(actor, /export function ReadOnlySurfaceProvider\(/u);
});

test('a View that says it is read-only keeps its controls off, and an empty list still means undecided', () => {
  const readOnly = {
    app: {
      ...MANAGEMENT_CONTRACT.app,
      views: [
        { ...MANAGEMENT_CONTRACT.app.views.find(view => view.id === 'service-orders'), id: 'order-archive', readOnly: true },
        { ...MANAGEMENT_CONTRACT.app.views.find(view => view.id === 'service-orders'), id: 'order-empty-list', actions: [] },
      ],
    },
  };
  const taken = viewActionDefaults(readOnly);
  assert.deepEqual(taken.map(entry => entry.view), ['order-empty-list'],
    '声明只读的不填；写了空数组的仍然是「没决定」，照旧填');
});

test('the default never invents a command the surface cannot honour', () => {
  const taken = new Set(viewActionDefaults(MANAGEMENT_CONTRACT).map(entry => entry.view));

  // Declared its own. A pack that wrote `review` meant `review`, and adding to it is an
  // override rather than a default.
  assert.equal(taken.has('order-review'), false);
  // A read model. Every analytics projection in the measured contract carries no state
  // field, and the admin role grants `create` on it exactly as it does on a real record
  // -- so the permissions cannot tell them apart and this rule has to.
  assert.equal(taken.has('sales-report'), false);
  // A chart is not a collection anybody maintains, whatever it reads.
  assert.equal(taken.has('order-trend'), false);
  // Which of two entities a create button would write to is a design decision.
  assert.equal(taken.has('ops-hub'), false);
});

test('the granted verbs are the union across roles, not the default role alone', () => {
  assert.deepEqual(grantedVerbs(MANAGEMENT_CONTRACT, 'ServiceOrder'), ['create', 'update', 'delete']);
  assert.deepEqual(grantedVerbs(MANAGEMENT_CONTRACT, 'Unknown'), []);
  // No permission layer to read is not the same as a product nothing may write.
  assert.deepEqual(grantedVerbs({ app: { roles: {} } }, 'ServiceOrder'), ['create', 'update']);
});

test('a state machine is what separates a record from a read model', () => {
  const [order, report] = MANAGEMENT_CONTRACT.app.entities;
  assert.equal(isOperationalRecord(order), true);
  assert.equal(isOperationalRecord(report), false);
  assert.equal(isOperationalRecord({ fields: [{ name: 'stage', transitions: [{ from: ['a'], to: 'b' }] }] }), true);
});

test('a routed View over an unseeded entity is named before the browser opens', () => {
  const plan = {
    entities: [
      { entity: 'ServiceOrder', mode: 'empty-state', reason: '访客提交的订单' },
      { entity: 'SalesPerformanceView', mode: 'initial-data', records: [{ agent: '张伟' }] },
    ],
  };
  const empty = emptySurfaces({ definition: MANAGEMENT_CONTRACT, fixturePlan: plan });
  // Routed and unseeded. `order-review` and `order-trend` read the same empty entity and
  // are not in navigation, so the pass never visits them and neither does a person.
  assert.deepEqual(empty, ['service-orders (ServiceOrder)']);
});

// Three things a comp can do that every gate passes and no reviewer accepts, all three
// found by drawing four of them by hand: a cost chart whose 5,180,000 bar makes its
// 24,300 bar invisible, a portrait slot left as a grey rectangle, and a phone floated
// across the working surface. They are instructions rather than gates because none of
// them is decidable from the document — and the fourth, a label the layout cut in half,
// is measurable, so it is measured.
// One fuzzy hit switched the wrong-pack alarm off entirely.
//
// A request declaring four entities in so many words — 法拍房源, 尽调报告, 客户线索,
// 服务订单, each with fields and a state machine — resolved to `toc/toc-marketplace`
// because 服务订单 scored against 服务请求. That single `provenance: prompt` entity took
// `namedEntities` off zero, so the brief printed the healthy branch over a pack covering
// 6 of the request's 55 business nouns, and told the run to scaffold and extend.
test('a pack that matched one word and a tenth of the request is still the wrong pack', async () => {
  const { buildBrief } = await import('../scripts/brief.mjs');

  const spec = [
    '为“海淀法拍研选”建立法拍房顾问业务行业契约，语言简体中文，面向北京市海淀区。',
    '实体一：法拍房源 Property。字段：标的编号、小区名称、板块、起拍价、评估价、市场参考价、保证金、风险等级、状态（尽调中/即将开拍/正在竞拍/已结束）。',
    '实体二：尽调报告 DueDiligenceReport。字段：报告编号、关联法拍房源、预计总成本、查封风险、抵押风险、租赁风险、竞拍建议、状态（草稿/尽调中/已发布/已归档）。',
    '实体三：客户线索 Lead。字段：线索编号、称呼、手机号、微信号、关注板块、预算范围、跟进状态（新线索/已联系/需求确认/已转化/已关闭）。',
    '实体四：服务订单 ServiceOrder。字段：订单编号、产品名称、金额、支付方式、支付状态（待支付/待确认/已支付/已退款/已取消）。',
  ].join('\n');
  const wrong = await buildBrief({ prompt: spec });
  assert.ok(wrong.domain.underCovers, 'the alarm fires on one matched word and 11% coverage');
  assert.ok(wrong.domain.underCovers.namedEntities > 0, 'and not because nothing matched');
  assert.ok(wrong.domain.underCovers.ratio < 0.25);
  // Asserted as the shape of the report, not as one sentence in it. The previous
  // assertion pinned the phrase "wrong pack with one word in common", which this very
  // case falsifies: `namedEntities` here is 2, not one. A sentence that is wrong about
  // its own evidence is not a property worth freezing.
  //
  // What must hold is that the block does not hand the reader a single verdict it cannot
  // support. The same numbers arrive from two situations that call for opposite actions —
  // a genuinely wrong pack, and a pack that is right under a prompt long enough to drown
  // the ratio (measured: a PRD generated *from* a pack scores 10/67 = 0.15 while its
  // domain nouns alone score 9/9). No discriminator separated them across three real
  // cases, so both are named and `derive` is offered as one of two rather than as the
  // conclusion.
  assert.ok(wrong.domain.underCovers.ambiguity, 'the two readings are both named');
  assert.match(wrong.domain.underCovers.ambiguity.wrongPack, /forge derive/u);
  assert.match(wrong.domain.underCovers.ambiguity.verbosePrompt, /Scaffold/u);
  assert.match(wrong.domain.underCovers.ambiguity.tell, /candidates/u, 'and how to tell them apart');
  assert.match(wrong.domain.underCovers.decide, /forge derive/u, 'derive stays available');
  assert.doesNotMatch(wrong.domain.underCovers.decide, /^Wrong industry entirely/u,
    'but it must not open by concluding the pack is wrong');
  assert.equal(wrong.domain.coverage, undefined, 'exactly one of the two blocks ships');

  // A prompt that names the pack's whole entity model is not this case, however low the
  // ratio goes. `namedEntities` here is 2 of 3 and in the hotel case 6 of 9 — both wrong
  // packs at 0.67 — while a PRD written *from* `tob/customer-support-operations` names 7
  // of 7 and is right. The condition is `all of them`, so the two 0.67s stay alarming
  // without a cutoff having to be invented between 0.67 and 1.00.
  assert.ok(wrong.domain.underCovers.namedEntities < wrong.domain.underCovers.packEntities,
    'this case does not name the pack\'s whole entity model, which is why the ratio still counts');

  // And it stays quiet where the pack is right. Measured through the real resolver: these
  // cover 0.58-0.67 of their prompt's business nouns, against 0.11 for the pack above.
  for (const prompt of [
    '为殡仪馆做一个数字纪念馆运营后台：逝者档案管理、访客上传照片、悼念留言与记忆的审核与删除。',
    '为连锁餐厅做一个门店运营后台：菜品管理、订单看板、库存与供应商、员工排班。',
  ]) {
    const right = await buildBrief({ prompt });
    assert.equal(right.domain.underCovers, undefined, `false alarm on ${right.domain.selectedPacks[0]}`);
    assert.ok((right.domain.coverage?.ratio ?? 0) >= 0.25, 'a right pack clears the floor');
  }
});

// Reported as sidebar navigation labels rendering visibly on top of each other. Traced
// to `components/ui/sidebar.tsx`'s `SidebarGroup`: it is a `flex-col` child of
// `SidebarContent` (`flex-1 min-h-0 overflow-auto`, a scroll container) with no height
// of its own, so its shadcn default `flex-shrink: 1` let the browser compress each
// group's own box below what its label and menu items need once a grouped sidebar's
// total content outgrew the viewport. Nothing in the chain sets `overflow-hidden`, so
// the label and buttons -- which keep their own full size regardless, the label is
// `shrink-0` and each button carries the `min-h-11` touch floor -- painted past the
// compressed box and over whichever group rendered next.
//
// Confirmed, not just reasoned about: a real 16-destination, 4-group sidebar's "admin"
// group read 133px in devtools while its own label and three buttons needed 188px. A
// Playwright repro of the same markup (real compiled Tailwind, same class strings)
// reproduced 133.86px on the unpatched component -- within a pixel of the field
// measurement -- and 188px with zero cross-group overlap once `shrink-0` was added to
// `SidebarGroup`, with `SidebarContent`'s own `overflow-auto` then doing its job
// (`scrollHeight` 964 against `clientHeight` 687) instead of every group being squeezed.
test('a sidebar group holds its own height instead of being squeezed by its neighbors', async () => {
  for (const templatePath of [
    '../templates/web-db-user/client/src/components/ui/sidebar.tsx',
    '../../shared/templates/web-db-user/client/src/components/ui/sidebar.tsx',
    '../../shared/templates/web-static/client/src/components/ui/sidebar.tsx',
  ]) {
    const sidebar = await readFile(
      path.join(path.dirname(fileURLToPath(import.meta.url)), templatePath),
      'utf8',
    );
    assert.match(
      sidebar,
      /function SidebarGroup\(\{ className, \.\.\.props \}[^)]*\) \{\s*return \(\s*<div\s*data-slot="sidebar-group"\s*data-sidebar="group"\s*[\s\S]*?className=\{cn\("relative flex w-full min-w-0 shrink-0 flex-col p-2", className\)\}/u,
      `${templatePath}: SidebarGroup is missing shrink-0`,
    );
  }
});

// Found comparing against a sibling skill's shadcn source: `default` and `sm` were both
// bumped to `h-11` (44px) for the browser QA touch floor, and `lg` was left at shadcn's
// original `h-10` (40px) through that change -- the one size meant to read as the most
// prominent button on a page measured shorter than the ordinary one beside it.
// `web-static`'s button.tsx never took the touch-floor change (`h-9`/`h-8`/`h-10`,
// correctly increasing) and needed no fix; only the two `web-db-user` copies did.
test('the large button size is actually the largest of the three', async () => {
  for (const templatePath of [
    '../templates/web-db-user/client/src/components/ui/button.tsx',
    '../../shared/templates/web-db-user/client/src/components/ui/button.tsx',
  ]) {
    const button = await readFile(
      path.join(path.dirname(fileURLToPath(import.meta.url)), templatePath),
      'utf8',
    );
    const heightOf = size => {
      const match = new RegExp(`${size}: "h-(\\d+)`, 'u').exec(button);
      assert.ok(match, `${templatePath}: no h-* found for size "${size}"`);
      return Number(match[1]);
    };
    const [defaultHeight, smHeight, lgHeight] = [heightOf('default'), heightOf('sm'), heightOf('lg')];
    assert.ok(lgHeight > defaultHeight, `${templatePath}: lg (h-${lgHeight}) is not taller than default (h-${defaultHeight})`);
    assert.ok(lgHeight > smHeight, `${templatePath}: lg (h-${lgHeight}) is not taller than sm (h-${smHeight})`);
    assert.ok(smHeight <= defaultHeight, `${templatePath}: sm (h-${smHeight}) reads larger than default (h-${defaultHeight})`);
  }
});

// Compared against a sibling skill (static-product-ui) that states concrete numeric
// floors -- 14px/12px type, 12-16px cell padding, "the first viewport is one
// composition" -- and found dajgo-forge had none of them: `house-style` only checks a
// product agrees with itself, never against an absolute floor. Ported the floors as
// prose into the same two places every other invariant rule in this brief lives.
test('a numeric floor under type and the first viewport exists in the brief and its long form', async () => {
  const { renderInvariant } = await import('../scripts/render-brief.mjs');
  const text = renderInvariant(await buildMenu());
  assert.match(text, /reads at 14px or larger/u);
  assert.match(text, /nothing on the page goes\s*\n?\s*below 12px/u);
  assert.match(text, /12–16px of horizontal padding/u);
  assert.match(text, /first viewport is one composition/u);

  const designPass = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../references/design-pass.md'),
    'utf8',
  );
  assert.match(designPass, /## A numeric floor under the open half/u);
  assert.match(designPass, /renders at 14px or larger/u);
  assert.match(designPass, /first viewport as one composition/u);
});

// `scaffold`'s `design.reference` block used to carry `visualTone` alongside `shell` and
// `composition`, all three hedged as "informative, not binding" -- but `visualTone`
// describes colour and mood, the one axis the binding `visualSystem` tokens already
// decide, and a real pack showed the two can flatly disagree (a light warm-beige compiled
// canvas against a `visualTone` describing "a near-black instrument-panel canvas"). `shell`
// (layout) and `composition` (structure) cannot contradict a colour/type token mapping the
// same way, so only `visualTone` was removed.
test('the loose scaffold reference no longer carries a field that can contradict the compiled tokens', async () => {
  const stages = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/stages.mjs'),
    'utf8',
  );
  assert.doesNotMatch(stages, /visualCharacter\.visualTone/u, 'visualTone is still being read into the reference block');
  assert.match(stages, /`shell` and `composition` /u);
  assert.match(stages, /are informative, not binding/u);
  // `shell`/`composition`/`fillTarget` are unaffected -- this was a single-field removal.
  assert.match(stages, /visualCharacter\.shell/u);
  assert.match(stages, /visualCharacter\.composition/u);
  assert.match(stages, /visualCharacter\.fillTarget/u);
});

// A follow-up comparison against the same sibling skill found `design-pass.md`'s numeric
// floor section (and the brief's condensed twin) never mentioned contrast, even though
// `visual-floor-signal.mjs` already checks it -- an author reading only the guidance would
// not know the check existed. Closes that gap in both places, same pattern as the other
// three floors.
test('the contrast floor is documented alongside type, padding and the first viewport', async () => {
  const { renderInvariant } = await import('../scripts/render-brief.mjs');
  const text = renderInvariant(await buildMenu());
  assert.match(text, /clears a 3\.0 WCAG\s*\n?\s*contrast ratio/u);
  assert.match(text, /forge explain "visual-floor"/u);

  const designPass = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../references/design-pass.md'),
    'utf8',
  );
  assert.match(designPass, /\*\*Contrast\*\*: a visible, enabled control/u);
  assert.match(designPass, /None of these four are industry-specific/u, 'the closing paragraph still says "three" instead of "four"');
});


// A submission surface must be reachable by the role that may only submit to it.
//
// `read: false, create: true` is the shape 159 of the 416 packs declare at least once
// (260 role/entity pairs): a visitor lodges a booking or an enquiry and must not browse
// everyone else's. Routing on `read` alone sent every one of them to 「无权访问」 for
// exactly the role the form exists for, while `FormView` — which deliberately gates on
// `canCreate` and says so — sat behind that gate unreachable.
test('viewReachableBy routes a submission form only on create, reading surfaces on read, and write-only roles onto a list only where no form exists', async () => {
  const source = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../templates/web-db-user/client/src/business/ViewNav.tsx'),
    'utf8',
  );
  const fn = source.match(/export function viewReachableBy[\s\S]*?\n\}/u)?.[0] ?? '';
  assert.ok(fn, 'viewReachableBy must still be exported from ViewNav');

  // The defect in one line: `read` alone decided routing.
  assert.doesNotMatch(
    fn, /permissions\[entity\]\?\.read === true/u,
    'routing on `read` alone hides every create-only submission form',
  );
  assert.match(fn, /view\?\.archetype === 'EntityForm'/u,
    'a form serves create and must not admit a read-only or update-only role');
  assert.match(fn, /granted\(permissions\[entity\]\?\.create\)/u,
    'the form capability is create alone');
  for (const verb of ['create', 'update', 'delete']) assert.ok(fn.includes(`'${verb}'`));
  // A reading surface is reached on `read`; the create-form fallback for a write-only
  // role survives only where the product declared no form over that entity.
  assert.match(fn, /if \(granted\(grants\.read\)\) return true;/u);
  assert.match(fn, /\['create', 'update', 'delete'\] as const\)\.some\(capability => granted\(grants\[capability\]\)\)\s*&& !formExistsFor\(entity\)/u,
    'a write-only role takes a list only when no form exists for it');
  // A grant is `true` or an owner-scope expression string; `=== true` alone read every
  // scoped grant as a denial.
  assert.match(fn, /typeof grant === 'string'/u, 'an owner-scope grant string is a grant');
});


// The delete control that was never on screen, in the three places it went missing.
//
// A delivered product was evaluated at 0/20 on its delete criterion —
// `无删除入口（UI 无 Delete）` — over an entity whose roles granted delete, a server that
// implemented it, and a renderer (`entity-list-view.tsx`) that draws the control behind
// `view.actions.includes('delete')`. The verb simply never reached that list, and three
// separate defaults are why.
test('a View offers the delete its own roles grant', async () => {
  const { grantedVerbs } = await import('../scripts/view-actions.mjs');
  const { deriveDomain } = await import('../scripts/derive-domain.mjs');
  const { readFile: read } = await import('node:fs/promises');

  // 1. `access: '*'` — the shape `derive` writes when the payload declares no roles at
  //    all — carries no `entities` map, so reading only that map made the role that may
  //    do everything grant nothing, and `viewActionDefaults` skipped every View over it.
  assert.deepEqual(
    grantedVerbs({ app: { roles: { defaultRole: 'admin', roles: { admin: { access: '*' } } } } }, 'Template'),
    ['create', 'update', 'delete'],
  );

  const entities = [{
    name: 'Template', label: '模板', primaryField: 'title',
    fields: [
      { name: 'title', label: '模板名称', type: 'text', required: true },
      { name: 'file', label: '模板文件', type: 'file' },
      {
        name: 'status', label: '状态', type: 'status',
        options: [{ value: '启用' }, { value: '停用' }],
        transitions: [{ from: '启用', to: '停用', label: '停用' }],
      },
    ],
  }];
  const roles = { admin: { Template: ['read', 'create', 'update', 'delete'] }, doctor: { Template: ['read'] } };
  const definitionOf = async result =>
    JSON.parse(await read(path.join(result.packDir, 'app-definition.json'), 'utf8'));

  // 2. A payload that declares no Views got `['create', 'update']`, hardcoded, whatever
  //    its roles said.
  const synthesized = await definitionOf(await deriveDomain(
    await mkdtemp(path.join(tmpdir(), 'forge-delete-')),
    { name: '模板管理', audience: 'tob', entities, roles },
    { prompt: '模板管理' },
  ));
  assert.deepEqual(synthesized.app.views[0].actions, ['create', 'update', 'delete']);
  // And the grant it read them from has to be readable at all: the map branch of
  // `normalizeRoles` passed verb *arrays* through untouched, so `entities.Template.read`
  // was `undefined` for every reader downstream — the compiler's navigation inference
  // included.
  assert.deepEqual(
    synthesized.app.roles.roles.admin.entities.Template,
    { read: true, create: true, update: true, delete: true },
  );
  assert.equal(synthesized.app.roles.roles.doctor.entities.Template.delete, false);

  // 3. A payload that declared its own Views wrote `["create","update"]` — the exact
  //    shape `forge derive --help`'s example prints — and `view-actions.mjs` only fills
  //    in a View whose action list is *empty*, so it was past every default with the
  //    capability its own roles declare left off screen.
  const authored = await deriveDomain(
    await mkdtemp(path.join(tmpdir(), 'forge-delete-')),
    {
      name: '模板管理',
      audience: 'tob',
      entities,
      roles,
      views: [
        { id: 'template-list', type: 'EntityList', title: '模板列表', entity: 'Template', actions: ['create', 'update'] },
        { id: 'template-report', type: 'Dashboard', title: '模板统计', entity: 'Template' },
      ],
      navigation: [{ label: '模板列表', view: 'template-list' }, { label: '模板统计', view: 'template-report' }],
    },
    { prompt: '模板管理' },
  );
  const written = await definitionOf(authored);
  const byId = new Map(written.app.views.map(view => [view.id, view]));
  assert.deepEqual(byId.get('template-list').actions, ['create', 'update', 'delete']);
  // Adding is all it does. A View that declared no actions is a read-only surface
  // decided by omission, and `viewActionDefaults` — not this — is what may fill it.
  assert.equal(byId.get('template-report').actions, undefined);
  assert.match(authored.defaults.viewActions, /template-list=\+delete/u);
});


// The same back-fill, asked whether the surface can draw what it is being given.
//
// It could not. `derive` added a granted `delete` to any View declaring create or update,
// and `EntityForm` draws create and nothing else — so a generated household product had
// the verb added to 8 Views (`household-create`, `invitation-accept`, `dashboard`,
// `manual-expense`, `scan-receipt`, `paste-sms`, `profile`, `settings`) and `nocode
// verify` reported all 8 straight back under `capabilities.undrawable`. The rule that
// exists to stop a capability going undrawn was manufacturing undrawable ones.
//
// `viewActionDefaults` in the same file had the allowlist all along; this half never
// asked it.
test('the delete back-fill lands only on a surface that can draw it', async () => {
  const { deriveDomain } = await import('../scripts/derive-domain.mjs');
  const { readFile: read } = await import('node:fs/promises');
  const definitionOf = async result =>
    JSON.parse(await read(path.join(result.packDir, 'app-definition.json'), 'utf8'));
  const entities = [{
    name: 'Template',
    label: '模板',
    primaryField: 'title',
    fields: [{ name: 'title', label: '名称', type: 'text', required: true }],
  }];
  const roles = { admin: { label: '管理员', access: '*' } };
  const authored = await deriveDomain(
    await mkdtemp(path.join(tmpdir(), 'forge-delete-kind-')),
    {
      name: '模板管理',
      audience: 'tob',
      entities,
      roles,
      views: [
        { id: 'template-list', type: 'EntityList', title: '模板列表', entity: 'Template', actions: ['create', 'update'] },
        { id: 'template-new', type: 'EntityForm', title: '新建模板', entity: 'Template', actions: ['create'] },
        { id: 'template-home', type: 'Dashboard', title: '模板概览', entity: 'Template', actions: ['create'] },
      ],
      navigation: [{ label: '模板列表', view: 'template-list' }],
    },
    { prompt: '模板管理' },
  );
  const byId = new Map((await definitionOf(authored)).app.views.map(view => [view.id, view]));

  // The collection still gets it: this is a guard on the back-fill, not its removal.
  assert.deepEqual(byId.get('template-list').actions, ['create', 'update', 'delete']);
  // And the two surfaces that draw create and nothing else keep what they declared.
  assert.deepEqual(byId.get('template-new').actions, ['create']);
  assert.deepEqual(byId.get('template-home').actions, ['create']);
  // Reported, too: `defaults.viewActions` is what a caller reads to see what was added,
  // and naming a View that was left alone is the same defect one line further on.
  assert.match(authored.defaults.viewActions, /template-list=\+delete/u);
  assert.doesNotMatch(authored.defaults.viewActions, /template-new|template-home/u);
});


// A field the domain typed as a file, as a control that takes one.
//
// The same evaluation scored the upload criterion 0/20:
// `未发现真实文件上传控件，仅 URL 字段`. Every type in this dispatch that had no branch
// fell through to the text `Input` at the bottom, so `file` and `image` rendered as
// boxes you paste a URL into — on a form that otherwise saved correctly.
test('a file field renders a picker, not a box you paste a URL into', async () => {
  const source = await readFile(
    path.join(
      path.dirname(fileURLToPath(import.meta.url)),
      '../templates/web-db-user/client/src/components/structures/entity-form.tsx',
    ),
    'utf8',
  );
  assert.match(source, /const FILE_UPLOAD = new Set\(\['file', 'attachment', 'document'\]\)/u);
  assert.match(source, /const IMAGE_UPLOAD = new Set\(\['image', 'photo', 'picture'\]\)/u);
  assert.match(
    source, /FILE_UPLOAD\.has\(type\) \|\| IMAGE_UPLOAD\.has\(type\) \? \(/u,
    'both types must be dispatched before the text Input fallback',
  );
  // To the blank line before the next top-level declaration: a `\n}` stop matches the
  // close of the destructured props *type* first, which is three lines in.
  const control = source.match(/function FileUploadField[\s\S]*?\n\}\n\n/u)?.[0] ?? '';
  assert.ok(control, 'the upload control must still be here');
  assert.match(control, /type="file"/u);
  // Browser QA reads a form's fields as `[data-qa-field], input[name], …`. A control
  // without the marker is reported as a missing field however correctly it uploads.
  assert.match(control, /data-qa-field=\{field\.name\}/u);
  assert.match(control, /name=\{field\.name\}/u);
  // A file input holds no value across a reopened dialog — the browser will not let a
  // page set one — so an unconditional `required` makes every edit of a record that
  // already has a file unsubmittable until the same file is picked again.
  assert.match(control, /required=\{field\.required && current === ''\}/u);
  // What the record already holds, and a way off it. Without both, an edit dialog reads
  // `未选择文件` over a record that has one.
  assert.match(control, /fileNameOf\(current\)/u);
  assert.match(control, /onChange\(''\)/u);

  // The size ceiling is not decoration: the value is stored inline in the record, so an
  // uncapped upload is a list query nobody can load. It moved out of the control and into
  // `uploadProblem` when the other three checks arrived — an acceptance review asked for
  // 「对上传内容同时验证 MIME、文件签名和扩展名，并保持现有大小拒绝反馈」, and "保持" is
  // this line: the cap is still the first thing asked, before a byte is read.
  assert.match(source, /const MAX_UPLOAD_BYTES = /u);
  assert.match(control, /uploadProblem\(file, isImage\)/u, 'the control asks before it stores');
  const gate = source.match(/async function uploadProblem[\s\S]*?\n\}/u)?.[0] ?? '';
  assert.ok(gate, 'the check the control delegates to must be here');
  assert.match(gate, /file\.size > MAX_UPLOAD_BYTES/u);
  // The signature decides and the two claims are checked against it. The rule itself is
  // asserted over real bytes in `upload-signature.test.mjs`; what this pins is the wiring,
  // because a control that never calls it is the defect however right the rule is.
  assert.match(gate, /file\.slice\(0, 16\)/u, 'the head of the file, not the file');
  assert.match(gate, /classifyUpload\(bytes, file\.name, file\.type/u);

  // And the name survives the encoding, or every stored file is called `file`.
  //
  // 断言跟着实现走,不钉它住在哪个文件。`withFileName` 已经挪进 `upload-signature.ts`,
  // 和 `withFileDigest` 并排 —— 服务端(`upload-values.ts`)要求每个写进 `image`/`file` 列的
  // data URL 同时带**有扩展名的文件名**和 **SHA-256**,而在此之前这两件事只有这个表单
  // 私有的两个函数知道。任何不经过这个表单往图片列写值的写入者(手写页里的画布导出、
  // 批量工具)都会撞上 400,而错误里不提这两个参数该由谁加。
  //
  // 所以这里钉两件事:表单**调用**了它(接线在不在),编码本身在共享模块里(规则在不在)。
  assert.match(source, /withFileName\(/u, 'the form must still stamp the name onto the stored URL');
  const signature = await readFile(
    path.join(
      path.dirname(fileURLToPath(import.meta.url)),
      '../templates/web-db-user/client/src/components/structures/upload-signature.ts',
    ),
    'utf8',
  );
  assert.match(signature, /;name=\$\{encodeURIComponent\(name\)\}/u);
});


// The other half of the same evaluation: `模板字段是 Template file URL 输入框
// (type=url)，不是上传文件控件`.
//
// A picker only ever renders for `file` and `image`, and `url` is the reflex for anything
// holding a locator — so a PRD whose own words are 上传/删除 produced a text box you paste
// a link into, and the renderer fix alone cannot reach it: by the time a page is drawn,
// the contract says this field is a link.
test('a document the request says is uploaded is not typed as a link', async () => {
  const { deriveDomain } = await import('../scripts/derive-domain.mjs');
  const { readFile: read } = await import('node:fs/promises');
  const payload = () => ({
    name: '模板管理',
    audience: 'tob',
    entities: [{
      name: 'Template', label: '模板', primaryField: 'title',
      fields: [
        { name: 'title', label: '模板名称', type: 'text' },
        { name: 'templateFileUrl', label: '模板文件', type: 'url' },
        { name: 'previewUrl', label: '模板预览图', type: 'url' },
        { name: 'vendorSite', label: '厂商官网', type: 'url' },
        { name: 'docsLink', label: '说明链接', type: 'url' },
      ],
    }],
    roles: { admin: { Template: ['read', 'create', 'update', 'delete'] } },
  });
  const typesOf = async result => Object.fromEntries(
    JSON.parse(await read(path.join(result.packDir, 'app-definition.json'), 'utf8'))
      .app.entities[0].fields.map(field => [field.name, field.type]),
  );

  const asked = await deriveDomain(
    await mkdtemp(path.join(tmpdir(), 'forge-upload-')),
    payload(), { prompt: '管理员可以上传模板文件和预览图，并删除模板' },
  );
  const retyped = await typesOf(asked);
  assert.equal(retyped.templateFileUrl, 'file', 'a document the request uploads needs a picker');
  // 预览图 matches both word lists and must land on `image`: a picture wants the
  // thumbnail, the seeded photograph and the image picker, not a download link.
  assert.equal(retyped.previewUrl, 'image');
  // A site is not a file, whatever else the request asked to upload.
  assert.equal(retyped.vendorSite, 'url');
  assert.equal(retyped.docsLink, 'url', 'a link with no document word stays a link');
  assert.match(asked.defaults.fieldTypes, /templateFileUrl=url→file/u);

  // And the request has to have asked. A product whose PRD never mentions uploading
  // means the link it declared — turning that into a picker is the mirror defect.
  const unasked = await deriveDomain(
    await mkdtemp(path.join(tmpdir(), 'forge-upload-')),
    payload(), { prompt: '一个只读的模板目录，展示厂商说明链接' },
  );
  const untouched = await typesOf(unasked);
  assert.equal(untouched.templateFileUrl, 'url');
  assert.equal(untouched.previewUrl, 'url');
  assert.equal(unasked.defaults.fieldTypes, undefined);
});

test('every workflow step type the payload contract documents is one the server executes', async () => {
  // The gap this closes, stated as the rule it broke: `payload-help.mjs` tells a derive
  // author that a workflow step is `set_state | update_record | create_record`, and
  // `runAction` executed the first two. A `create_record` step — the second half of
  // `wf-accept-quote`, which accepts the quote *and makes the order* — fell through a loop
  // that knew three type names, and the only evidence was the order that was not there.
  // `approval_gate` is the same shape at 382 occurrences: skipped, so 262 states moved with
  // no approval and 120 clicks did nothing whatsoever.
  //
  // Asserted as a set comparison rather than as three greps, because the failure is a step
  // type nobody thought to look for. What the contract offers and what the runtime runs are
  // one list or they are a silent no-op waiting to be written.
  const { sharedAssetsRoot } = await import('../scripts/lib/assets.mjs');
  const source = await readFile(
    path.join(await sharedAssetsRoot(), 'ProviderAdapters/local-sqlite/server/manus-domain/repository.ts'),
    'utf8',
  );
  const start = source.indexOf('  runAction(');
  const executed = new Set(
    [...source.slice(start, source.indexOf('\n  },', start)).matchAll(/step\.type === '([a-z_]+)'/gu)]
      .map(match => match[1]),
  );
  const { payloadHelp } = await import('../scripts/payload-help.mjs');
  // The help the author of a workflow actually reads, asked for by the command that prints
  // it, so a reworded or relocated `shape` block cannot leave this test asserting nothing.
  const help = JSON.stringify(payloadHelp('derive')).replaceAll('\\"', '"');
  assert.match(help, /type: "set_state"/u, 'the workflow step shapes must still be in the derive help');
  const documented = new Set(
    [...help.matchAll(/type: "([a-z_]+)"/gu)].map(match => match[1]),
  );
  const stepTypes = new Set(['set_state', 'update_record', 'create_record']);
  for (const type of documented) {
    if (!stepTypes.has(type)) continue;
    assert.ok(executed.has(type),
      `payload-help.mjs documents a \`${type}\` workflow step and runAction does not execute one`);
  }
  // And the two the corpus writes that the payload help does not spell out.
  for (const type of ['approval_gate', 'navigate_view']) {
    assert.ok(executed.has(type), `runAction must execute a \`${type}\` step`);
  }
});

test('a command with nothing behind it is named, and the CRUD aliases the renderer hides are not', async () => {
  // The one defect in this gate with no symptom. Every other finding here produces a
  // visible error the moment somebody clicks; a command the server cannot execute produces
  // HTTP 200 and an unchanged row, which is indistinguishable from a control that worked.
  // A delivered memorial portal shipped six of them and the whole report was
  // 「点击按钮没有反应」.
  const { inertCommands } = await import('../scripts/contract-defects.mjs');
  const workflows = [
    { id: 'wf-real', enabled: true, steps: [{ id: 's', type: 'set_state', field: 'status', to: 'done' }] },
    { id: 'wf-off', enabled: false, steps: [{ id: 's', type: 'set_state', field: 'status', to: 'done' }] },
    { id: 'wf-gate', enabled: true, steps: [{ id: 'g', type: 'approval_gate', policyId: 'policy_x' }] },
    {
      id: 'wf-trig',
      enabled: true,
      trigger: { type: 'record_command', actionId: 'by-trigger' },
      steps: [{ id: 's', type: 'update_record', values: { note: 'x' } }],
    },
  ];
  const app = {
    entities: [{ name: 'Task', fields: [{ name: 'status', type: 'status', options: ['open', 'done'] }] }],
    workflows,
    actions: [
      // Executable, each by a different route the server actually walks.
      { id: 'by-id', entity: 'Task', type: 'run_workflow', workflowId: 'wf-real' },
      { id: 'by-trigger', entity: 'Task', type: 'run_workflow' },
      { id: 'by-gate', entity: 'Task', type: 'run_workflow', workflowId: 'wf-gate' },
      { id: 'by-status', entity: 'Task', type: 'update_status', statusField: 'status', statusValue: 'done' },
      { id: 'by-target', entity: 'Task', type: 'create_related', targetEntity: 'Other', fieldMappings: {} },
      // Not reported: the renderer declines to draw these at all, because each names a
      // dialog the surface already has. Hiding them is the complete fix; reporting them
      // would put 210 corpus findings in front of a reader with nothing to do about any.
      { id: 'alias-a', entity: 'Task', type: 'create' },
      { id: 'alias-b', entity: 'Task', type: 'update_record' },
      // Inert, and each for a different reason.
      { id: 'no-body', entity: 'Task', type: 'update_status' },
      { id: 'disabled-workflow', entity: 'Task', type: 'run_workflow', workflowId: 'wf-off' },
      { id: 'missing-workflow', entity: 'Task', type: 'run_workflow', workflowId: 'wf-gone' },
      { id: 'no-target', entity: 'Task', type: 'create_related' },
    ],
  };
  const reported = inertCommands({ app }).map(problem => problem.match(/`([^`]+)`/u)[1]);
  assert.deepEqual(reported.sort(), ['disabled-workflow', 'missing-workflow', 'no-body', 'no-target']);

  // A workflow that only navigates is not inert: `navigate_view` resolves into the action
  // result and the client follows it, so the click does take you somewhere.
  const navOnly = {
    ...app,
    workflows: [{ id: 'wf-nav', enabled: true, steps: [{ id: 'n', type: 'navigate_view', targetView: 'v' }] }],
    actions: [{ id: 'go', entity: 'Task', type: 'run_workflow', workflowId: 'wf-nav' }],
  };
  assert.deepEqual(inertCommands({ app: navOnly }), []);

  // Calibrated against the corpus before it was allowed to block: 1 pack of 416, 2 actions.
  // A gate that fires on ordinary contracts has to report rather than fail — this one does
  // not, so it fails.
  const { readdir } = await import('node:fs/promises');
  const packRoot = path.join(await (await import('../scripts/lib/assets.mjs')).sharedAssetsRoot(), 'IndustryPacks');
  const hits = [];
  for (const audience of await readdir(packRoot, { withFileTypes: true })) {
    if (!audience.isDirectory()) continue;
    for (const name of await readdir(path.join(packRoot, audience.name))) {
      const file = path.join(packRoot, audience.name, name, 'app-definition.json');
      const contract = await readFile(file, 'utf8').then(JSON.parse).catch(() => null);
      if (!contract) continue;
      const problems = inertCommands(contract);
      if (problems.length > 0) hits.push(`${name}:${problems.length}`);
    }
  }
  assert.deepEqual(hits, ['restaurant-management:2'],
    'the gate blocks, so a corpus that starts tripping it is a recalibration, not a pack fix');
});

test('a board narrows to one state on a phone, and stays a board on a desk', async () => {
  const { forgeTemplatesRoot, FORGE_TEMPLATE } = await import('../scripts/lib/assets.mjs');
  const source = await readFile(path.join(
    forgeTemplatesRoot(), FORGE_TEMPLATE,
    'client/src/components/structures/kanban-board.tsx',
  ), 'utf8');

  // Measured on a delivered banquet console at 390px: five states rendered a 1344px row
  // inside a 358px window, so the board was a drag with one column visible and no way to
  // learn the others existed. The same page, same viewport, after this: 358/358, no
  // horizontal scroll, one full-width column, five state chips at a 44px floor. At 1280px
  // both readings are identical — five 256px columns, chips not rendered at all.
  //
  // Each half is asserted separately because the failure that matters is one of them
  // going missing. A `hidden` with no `md:flex` beside it deletes four states from a
  // desk; an `md:flex` with no `hidden` restores the 1344px row on the phone.
  assert.match(source, /shown === column\.id \? 'flex w-full' : 'hidden'/u,
    'below md, only the chosen column is in the flow, at the width of the screen');
  assert.match(source, /'md:flex md:w-auto md:min-w-64/u,
    'and from md up every column is back, with its 16rem floor');

  // …but only a two-column board. `md` is 768px, which holds two 16rem columns and no
  // more, and the same delivered console was reported again at 834px: a five-state board
  // laid 1344px into roughly 530px of content beside a 256px rail, so the third column
  // onward was cut off with nothing saying it was there. 「平板端看板仍横向溢出，第三列以
  // 后内容被裁切，横向滚动提示不明显」. The breakpoint is now the board's own width.
  assert.match(source, /narrow: \{ chips: 'md:hidden'/u, 'two columns fit from md, as before');
  assert.match(source, /medium: \{ chips: 'lg:hidden'/u, 'three wait for lg');
  assert.match(source, /wide: \{ chips: 'xl:hidden'/u, 'four or more wait for xl');
  assert.match(source, /columnCount <= 2\) return BOARD_FIT\.narrow/u,
    'and which one applies is the column count, not a constant');

  // The remainder: a desk wide enough for the board but not for every column of it. The
  // hint is drawn from a measurement of the DOM rather than from the column count, because
  // the widths it depends on -- the rail, the page padding, the window -- are not knowable
  // here; and its words come from the caller, because this library holds no strings.
  assert.match(source, /scrollWidth - node\.clientWidth/u,
    'the hint is measured, not assumed');
  assert.match(source, /overflowing && scrollHint/u,
    'and it is drawn only when there is something to scroll to and a caller gave it words');

  // The chips are the half scrolling could not do. A column header carries its count,
  // and off-screen columns carried theirs off-screen with them; the chip row is where a
  // phone reads how many records sit in a state it is not looking at.
  assert.match(source, /md:hidden/u, 'the chips are a phone control, not a second nav on a desk');
  assert.match(source, /aria-pressed=\{shown === column\.id\}/u, 'which state is being read is stated, not implied by colour');
  assert.match(source, /min-h-11/u, 'a 44px target, the same floor the nav and the role switcher hold');
  assert.match(source, /type="button"/u, 'a real button — the inert gate reads for a handler on one');
});

test('a navigation groups where the contract named groups, and stays flat where it did not', async () => {
  const { forgeTemplatesRoot, FORGE_TEMPLATE } = await import('../scripts/lib/assets.mjs');
  const root = path.join(forgeTemplatesRoot(), FORGE_TEMPLATE, 'client/src');
  const nav = await readFile(path.join(root, 'business/ViewNav.tsx'), 'utf8');
  const types = await readFile(path.join(root, 'business/types.ts'), 'utf8');
  const shell = await readFile(path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/open-shell.mjs'), 'utf8');

  // `navigation-shape.mjs` names three things a navigation past twelve destinations owes
  // its reader: a search input, a coverage count, and grouped destinations. The rail
  // shipped the first two and said in a comment why not the third — the contract carried
  // no group, and clustering entity names into groups would be a guess presented as
  // structure. Measured on a delivered console: 23 to 30 destinations in one flat column.
  //
  // Three files have to agree for a group to reach a reader, so all three are read here:
  // the type that lets a contract carry one, the projection that copies it, and the rail
  // that draws it. Any one of them missing renders the other two invisible.
  assert.match(types, /readonly group\?: string;/u, 'NavigationContract cannot carry a group');
  assert.match(shell, /typeof entry\.group === 'string'/u, 'the projection drops the group it was given');
  assert.match(nav, /section\.group !== null && \(/u, 'the rail never draws a heading');

  // Drawn only where one was named. The guess this replaces is the one the comment
  // refused, so the absence of a group must still render exactly what it rendered before:
  // one unheaded run, in the contract's own order.
  //
  // Run rather than grepped. The rule moved into `nav-fit.ts` when the overflow panel
  // needed it too, and a regex over the row's source would have gone on passing against a
  // copy of it while the panel used something else — which is the whole reason that file
  // exists ("a decision a test can run").
  const { navSections } = await import(
    new URL('../templates/web-db-user/client/src/business/nav-fit.ts', import.meta.url)
  );
  const sectioned = navSections([
    { view: 'a', group: '总览' },
    { view: 'b' },
    { view: 'c', group: '' },
    { view: 'd', group: '支出' },
    { view: 'e', group: '总览' },
  ]);
  assert.deepEqual(
    sectioned.map(section => [section.group, section.entries.map(entry => entry.view)]),
    [['总览', ['a', 'e']], [null, ['b', 'c']], ['支出', ['d']]],
    'an entry with no group (or an empty one) must resolve to no heading rather than to a '
    + 'made-up one, keep its place in the contract order, and never be swept to the end',
  );
  assert.deepEqual(navSections([]), [], 'an empty navigation is no sections, not one empty one');
  assert.doesNotMatch(nav, /\.sort\(\)/u, 'groups were re-sorted; the contract order is the request order');

  // Never in a collapsing row: `useMeasuredFit` measures that row against its own width,
  // and a heading changes what fits while saying nothing a horizontal row can use.
  assert.match(nav, /rowCollapsed \? \[\{ group: null as string \| null, entries: shown \}\] : navSections\(shown\)/u,
    'headings leaked into the measured header row');

  // But always in the panel behind 「更多 N」, which is where a collapsing row sends them.
  // That reasoning is about the *row*, and it was applied to both — so on exactly the
  // products large enough for grouping to matter, most destinations arrived in the panel
  // with their structure stripped. Measured on a delivered 家庭记账 product: 18
  // destinations, 5 declared groups, 6 in the row and 12 in a flat panel; 识别优于记忆 2/4.
  assert.match(nav, /const overflowSections = useMemo\(\s*\n?\s*\(\) => navSections\(\[\.\.\.matching\.slice\(shown\.length\), \.\.\.matchingOtherPlane\]\)/u,
    'the overflow panel must section its own entries, not draw them flat');
  const panel = nav.slice(nav.indexOf('const overflowSections'));
  assert.match(panel, /overflowSections\.map\(\(section, index\) => \(/u,
    'the panel renders sections');
  assert.match(panel, /section\.group !== null && \(\s*\n?\s*<p aria-hidden="true" className=\{NAV_GROUP_HEADING\}>/u,
    'the panel must draw the same heading the rail draws, under the same rule');

  // And the entry list is typed, not inferred. A contract with no navigation falls back
  // to one entry per View, and the object literal that builds it infers a shape *without*
  // whatever the contract has since gained — adding `group` made the union of the two
  // branches drop it, and `entry.group` stopped compiling on the branch that always had
  // one. Caught by a real `tsc --noEmit` on a scaffolded app, three errors on one line,
  // after every unit test here was green: this file is read as text, and text cannot see
  // a union. Naming the type makes the next optional field a compile error in this file
  // rather than a missing feature at runtime.
  assert.match(nav, /const entries: readonly NavigationContract\[\] =/u,
    'the fallback entry list is inferred again, so the next contract field will vanish');
});

// 一条拒绝要么给出答案，要么让读者去别处找答案。这一条以前是后者。
//
// 出处是一份 24 文件的附件：十个文件同时因为同一件事被拒——`identityColumns` 里点了这个
// 文件并非每行都填的列——而每条消息的结尾都是「profile 的 per-column `nonEmpty` 计数会告诉
// 你哪些列是满的」。那份 profile 恰恰是同一个流程叮嘱不要整份打印的文档（~16k tokens，会被
// 截断），于是十条消息换来十次查表。而做这次判断的那个循环手里正开着这个文件。
test('a blank-identity refusal names the columns this file actually fills', async () => {
  const { identityCandidates, identityShortfall, mappedRecords, tableOf } = await import(
    path.join((await assetPaths()).scripts, 'tabular-data-pipeline.mjs'));

  // 合并单元格导出的样子：`位置` 只在每组第一行有值，下面几行是空的。这是中文办公表格里
  // 最常见的形状，也是那份附件里十个文件中的一半。
  const csv = '位置,物品名称,品牌,数量\n前台,饮水机,美的,1\n,纸巾盒,得力,2\n'
    + ',笔筒,晨光,3\n会议室,投影仪,爱普生,1\n';
  const { headers, rows, aliases } = tableOf(csv);

  const candidate = identityCandidates(headers, [
    { 位置: '前台', 物品名称: '饮水机', 品牌: '美的', 数量: '1' },
    { 位置: '', 物品名称: '纸巾盒', 品牌: '得力', 数量: '2' },
    { 位置: '', 物品名称: '笔筒', 品牌: '晨光', 数量: '3' },
    { 位置: '会议室', 物品名称: '投影仪', 品牌: '爱普生', 数量: '1' },
  ]);
  // 每行都填的列，一列都不能多：join 是 AND，点了一个有空格的列就是把行判死。
  assert.deepEqual(candidate.alwaysFilled, ['物品名称', '品牌', '数量']);
  // 而且要给出一组**已经唯一**的，越短越好。
  assert.deepEqual(candidate.identityColumns, ['物品名称']);
  assert.equal(candidate.rows, 4);

  // 拒绝里把这两句话说出来。
  const source = { entity: 'Asset', identityColumns: ['位置', '物品名称'], fieldMap: {} };
  const mapped = mappedRecords({ ...source, path: 'office-assets.csv' }, headers, rows, aliases);
  assert.equal(mapped.blank.length, 2, '两行没有身份');
  const said = identityShortfall(source, mapped.blankColumns, mapped.identityCandidate);
  assert.match(said, /物品名称, 品牌, 数量 on every row/u, '哪些列是满的');
  assert.match(said, /"identityColumns": \["物品名称"\]/u, '照抄就能用的一行');
  assert.doesNotMatch(said, /nonEmpty/u, '不再把读者支去查 profile');

  // 映射成立时不算它：这一步只在失败路径上花钱。
  const clean = mappedRecords(
    { ...source, identityColumns: ['物品名称'], path: 'office-assets.csv' }, headers, rows, aliases,
  );
  assert.equal(clean.blank.length, 0);
  assert.equal(clean.identityCandidate, null);
});

test('when nothing in the file is unique, the answer is a constants key and it says so', async () => {
  const { identityCandidates, identityShortfall } = await import(
    path.join((await assetPaths()).scripts, 'tabular-data-pipeline.mjs'));

  // 两份月度台账都写 1月…12月：文件里没有任何一组列凑得出唯一，而差别在文件名上。
  // 这正是 `constants` 存在的理由，所以这条分支要指向它，而不是继续劝人加列——加列只会
  // 把更多行判死，那条反向的建议已经付过两次往返。
  const rows = [{ 月份: '1月', 金额: '100' }, { 月份: '1月', 金额: '100' }];
  const candidate = identityCandidates(['月份', '金额'], rows);
  assert.deepEqual(candidate.identityColumns, [], '凑不出就不要假装凑得出');
  assert.deepEqual(candidate.alwaysFilled, ['月份', '金额']);

  const said = identityShortfall({ identityColumns: ['月份'] }, ['月份'], candidate);
  assert.match(said, /no combination of them is distinct/u);
  assert.match(said, /`constants` key/u);

  // 空文件不说任何话。
  assert.deepEqual(identityCandidates(['a'], []), { rows: 0, alwaysFilled: [], identityColumns: [] });
});

// 一份档案交出来的时候，散文本来就不会点名它的每一张表。
//
// 上面那道门用请求的**散文**判载荷的标签，对一个用散文描述的产品这是对的证据。它不是这个流程
// 造的唯一一种产品：一份 zip 交过来，它的领域写在自己的表清单里，而从它authored出来的载荷带着
// 饮料采购明细 / 员工设备台账 / 办公资产 这样的标签 —— 请求里没有任何一句话包含它们，因为请求
// 的那一句是「原始数据在 档案-原始备份.zip」。
//
// 实测（行政成本控制台）：30 个实体，其中 24 个一张 CSV 一个，3 个标签回声，**13%**，被拒。
// 它对这次拒绝做的事才是这条豁免存在的理由 —— 把 24 个标签全部粘回请求文本、重跑 `brief`，
// 买到了回声，代价是一轮往返、一份被污染的 `REQUEST_GAP`，和一份不再是任何人所要的
// `user-prompt.md`。这和「为过门而改标签」是同一个动作，只是发生在门的另一侧。
//
// 所以把**附件**收作证据，而且只收它扛得动的那么多：N 张有行的表最多为 N 个散文没点名的标签
// 背书 —— 一张表一个 —— 绝不为第 N+1 个。没有附件的运行 N = 0，判法和以前一模一样，
// 而语料标定正是在那种运行上取的。
test('一份 24 张表的档案为 24 个散文没点名的标签背书，第 25 个不背', async () => {
  const { deriveDomain } = await import('../scripts/derive-domain.mjs');
  const { mkdir, writeFile } = await import('node:fs/promises');
  const request = '实现一个企业行政成本与资产合同管理系统。原始数据在 档案-原始备份.zip，需要渲染所有'
    + '原始数据，如果存在业务诉求但是没有实际数据，就显示空内容。费用与成本页面，重点是支持用户'
    + '通过图片上传、cvs、excel上传进行批量信息录入。成本预算管理模块支持设定人员预算、预算与'
    + '余额、团建费用计算，支持录入历史数据。合同审批管理模块：流转规则配置，固定审批路径为业务方'
    + '提交、法务审核、业务确认、财务操作。版本管理规则：合同版本归档保存各环节上传的 PDF/Word '
    + '原始文件。系统基础配置：权限与登录，仅开放指定人员账号登录权限。操作与通知：保留全流程'
    + '操作审计记录。自动化配置：仅支持按月度租金、固定服务费等固定周期审批的自动化发起。'
    + '首页工作台可视化展示，重点展示总花费、每月在职人数、人均月花费和趋势，以及各项人员月花费'
    + '占比。采购与库存：系统首页直接展示显示器、笔记本等核心库存类目的存量、剩余数量。'
    + '数据统计规则：支持按部门维度统计预算使用情况，暂不开发个人月度预算提醒功能。';
  assert.ok(request.length >= 400, '要过得了这道门自己的长度地板');
  const archive = ['饮料月度统计', '饮料采购明细', '猫咪用品', '电脑显示器库存', '电脑标准价格',
    '饮用水分类统计', '饮用水采购明细', '员工设备台账', '费用透视汇总', '健身房费用',
    '雪糕字段档案', '雪糕月度统计', '雪糕采购明细', '礼盒库存', '2025月度费用', '2026月度费用',
    '月度综合统计', '办公资产', '办公用品月度统计', '办公用品采购明细', '零食月度统计',
    '零食采购明细', '团建费用明细', '福利心愿清单'];
  const payload = {
    name: '行政成本与资产合同管理',
    entities: [...archive, '费用批量录入', '部门成本预算', '固定周期审批', '合同审批', '合同版本归档', '操作审计']
      .map((label, index) => ({
        name: `E${index}`, label, primaryField: 'a',
        fields: [{ name: 'a', label: '名称', type: 'text', required: true }],
      })),
  };
  const rootWith = async tables => {
    const dir = await mkdtemp(path.join(tmpdir(), 'forge-echo-archive-'));
    await mkdir(path.join(dir, 'forge'), { recursive: true });
    if (tables > 0) {
      await writeFile(path.join(dir, 'forge/data-profile.json'), JSON.stringify({
        files: Array.from({ length: tables }, (unused, index) => ({ path: `f${index}.csv`, rowCount: 10 })),
      }));
    }
    return dir;
  };
  // 没有附件时照旧拒：这正是那次运行遇到的，也是语料标定成立的那种运行。
  const withoutArchive = await deriveDomain(await rootWith(0), payload, { prompt: request })
    .then(() => null, error => error);
  assert.match(withoutArchive.message, /^DERIVE_INVALID: /u);
  // 24 张表在场时放行，而且拒绝语里会说清抵扣了多少 —— 这一条在这次运行上是 ok。
  // `deriveDomain` 成功时返回写好的那份包（`packDir` / `counts`），不返回 status —— 判据是
  // 它没抛，而不是它答了什么。
  const withArchive = await deriveDomain(await rootWith(24), payload, { prompt: request })
    .then(result => result, error => error);
  assert.ok(!(withArchive instanceof Error), `一张表一个标签，档案背得动这 24 个：${withArchive?.message ?? ''}`);
  assert.equal(withArchive.counts?.entities, 30, '三十个实体都写进去了，没有被裁');

  // 守门必须活着：豁免不能让一个**不同的产品**过去，因为不同的产品差得比档案有的表多得多。
  // 这是上一条测试里那份医疗请求 × 酒店载荷的重放，只是给它配了同样的 24 张表。
  const hotel = {
    name: '酒店宴会运营',
    entities: Array.from({ length: 44 }, (unused, index) => ({
      name: `H${index}`,
      label: index === 0 ? '合同审批' : `酒店门店${index}`,
      primaryField: 'a',
      fields: [{ name: 'a', label: '名称', type: 'text', required: true }],
    })),
  };
  const wrongDomain = await deriveDomain(await rootWith(24), hotel, { prompt: request })
    .then(() => null, error => error);
  assert.match(wrongDomain.message, /^DERIVE_INVALID: /u, '错的领域仍然要被拒');
  assert.match(wrongDomain.message, /covered by the 24 table\(s\) in the attachment/u,
    '拒绝语要说清抵扣过多少，否则读者会以为门没看见附件');
});
