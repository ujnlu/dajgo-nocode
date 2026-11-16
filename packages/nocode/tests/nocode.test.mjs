import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { forgeFile, scratchDir, sharedFile, templateFile } from './paths.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '..');

// The files a List page actually renders through. Not a convenience: several tests below
// state a rule about "the List surface" and used to address it by the single filename
// `entity-list-view.tsx`, which was true only while that file drew every layout itself.
// Each extraction from it — `record-cards.tsx` first, `record-table.tsx` after — turned
// those tests red without touching the rule they assert, because a rule bound to a path
// fails when the code moves and passes when the code is deleted. Named once so the next
// extraction moves this list rather than eight assertions.
const LIST_SURFACE_FILES = ['entity-list-view.tsx', 'record-table.tsx', 'record-cards.tsx'];
const readStructure = name =>
  readFile(path.join(ROOT, 'template-fragment/structures', name), 'utf8');
const stripComments = raw => raw.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');
const listSurfaceSource = async () =>
  (await Promise.all(LIST_SURFACE_FILES.map(readStructure))).join('\n');

test('every COMMANDS entry has a matching dispatch branch in nocode.mjs', async () => {
  const { COMMANDS } = await import('../scripts/commands.mjs');
  const cli = await readFile(path.join(ROOT, 'nocode.mjs'), 'utf8');
  for (const { name } of COMMANDS) {
    assert.match(cli, new RegExp(`command === '${name}'`), `nocode.mjs has no branch for "${name}"`);
  }
});

test('canonicalKindFor always returns one of the seven canonical kinds, even for an unseen archetype', async () => {
  const { canonicalKindFor, isCanonicalKind } = await import('../scripts/archetype-map.mjs');
  const cases = [
    { archetype: 'EntityList', columns: ['a'], actions: ['create'] },
    { archetype: 'SomeBrandNewViewTypeNobodyHasSeenYet', columns: [], actions: [], stateField: 'status' },
    { archetype: null, columns: [], actions: ['create', 'update'] },
    { archetype: null, columns: [], actions: [] },
  ];
  for (const view of cases) {
    assert.ok(isCanonicalKind(canonicalKindFor(view)), `no canonical kind for ${JSON.stringify(view)}`);
  }
});

test('structuralFallback prefers Form for a mutating-only view with no columns', async () => {
  const { structuralFallback } = await import('../scripts/archetype-map.mjs');
  assert.equal(structuralFallback({ columns: [], actions: ['create', 'update'] }), 'Form');
  assert.equal(structuralFallback({ columns: [], actions: ['create'], stateField: 'status' }), 'Form');
  assert.equal(structuralFallback({ columns: [], actions: [], stateField: 'status' }), 'Detail');
  assert.equal(structuralFallback({ columns: ['a', 'b'], actions: [] }), 'List');
  assert.equal(structuralFallback({ columns: [], actions: [] }), 'Dashboard');
});

test('extractContract reads the generated CONTRACT literal back out of contract.ts', async () => {
  const { extractContract } = await import('../scripts/render-app.mjs');
  const source = [
    "import type { AppContract } from '@/business/types';",
    '',
    'export const CONTRACT: AppContract = {',
    '  "id": "demo",',
    '  "views": [',
    '    { "id": "widgets", "path": "/widgets", "archetype": "EntityList" }',
    '  ]',
    '} as const;',
    '',
    'export const VIEWS = CONTRACT.views;',
  ].join('\n');
  const contract = extractContract(source);
  assert.equal(contract.id, 'demo');
  assert.equal(contract.views[0].id, 'widgets');
});

test('extractContract reports its own coded error on an unexpected shape', async () => {
  const { extractContract } = await import('../scripts/render-app.mjs');
  assert.throws(() => extractContract('export const CONTRACT = 42;'), /RENDER_APP_CONTRACT_UNREADABLE/);
});

test('componentNameFor produces a stable PascalCase + View identifier', async () => {
  const { componentNameFor } = await import('../scripts/render-app.mjs');
  assert.equal(componentNameFor('field-plot-inspection'), 'FieldPlotInspectionView');
  assert.equal(componentNameFor('dashboard'), 'DashboardView');

  // The result is written into `App.tsx` as an import binding, so anything that is not a
  // JavaScript identifier takes the whole app down rather than one page. The old form
  // capitalised the letter after a hyphen and consumed that hyphen with it, so two in a
  // row left one standing: `a--b` became `A-BView`, and a real pack's
  // `…--enterprise--customer-timeline` produced `TS1005: '=' expected` with typecheck and
  // build both failing. `--` is the capability-showcase convention and it is everywhere —
  // 2121 Views across 214 of the 416 packs — so this was every second pack, unbuildable.
  assert.equal(componentNameFor('a--b'), 'ABView');
  assert.equal(componentNameFor('x---y'), 'XYView');
  assert.equal(
    componentNameFor('customer-support-operations--enterprise--customer-timeline'),
    'CustomerSupportOperationsEnterpriseCustomerTimelineView',
  );
  // A digit cannot open an identifier either. Prefixed rather than dropped: the digit is
  // part of what makes the name unique.
  assert.equal(componentNameFor('9-lives'), 'V9LivesView');

  const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/u;
  for (const id of ['a', '_odd.id', '--', 'x  y', '1', 'A_B-c']) {
    assert.match(componentNameFor(id), IDENTIFIER, `componentNameFor(${JSON.stringify(id)})`);
  }
});

test('the fixtures identity/value generator never echoes a field\'s own label', async () => {
  // Mirrors forge's own fixture-integrity.mjs `echoesLabel` predicate without
  // importing it — that file lives in the sibling dajgo-forge skill, which this test
  // suite should not have to assume is installed to run.
  function echoesLabel(value, label) {
    if (typeof value !== 'string' || typeof label !== 'string') return false;
    if (!value.trim() || !label.trim()) return false;
    if (value.trim() === label.trim()) return true;
    if (!value.trim().startsWith(label.trim())) return false;
    return /^\d+$/u.test(value.trim().slice(label.trim().length));
  }
  const label = '区域';
  const identity = '华东片区1号';
  const value = `${identity}-region`;
  assert.equal(echoesLabel(value, label), false);
});

test('fixture quality is checked at generation time, using forge\'s own rules', async () => {
  // The `fixtures` gate runs at verify — several minutes and one `--apply` after the
  // values were produced. A measured 17.8-minute run ended on "fixtures gate: 1
  // defect": one bad value, found last. These are the same predicates, imported from
  // forge so the two cannot drift, run on the records before they are written.
  //
  // One case per defect shape this generator has actually shipped, plus a clean set so
  // the checker is not merely reporting everything.
  const { fixtureQualityProblems } = await import('../scripts/fixture-quality.mjs');
  const fields = new Map([['T', [
    { name: 'title', label: '标题' }, { name: 'owner', label: '负责人' }, { name: 'note', label: '备注' },
  ]]]);
  const plan = records => [{ entity: 'T', identityField: 'title', mode: 'initial-data', records }];

  const echo = await fixtureQualityProblems(plan([{ title: '标题1', owner: '张三', note: 'x' }]), fields);
  assert.equal(echo.ran, true, 'forge\'s rules must be importable from the vendored copy');
  assert.equal(echo.problems[0].what, "value is its own field's label");

  const seeded = await fixtureQualityProblems(plan([{ title: 'demo-t-1', owner: '李四', note: 'y' }]), fields);
  assert.equal(seeded.problems[0].what, 'bootstrap seed value');

  const shared = await fixtureQualityProblems(plan([
    { title: '甲', owner: '同一个值', note: '同一个值' },
    { title: '乙', owner: '同一个值', note: '同一个值' },
  ]), fields);
  assert.ok(shared.problems.some(p => p.what === 'one value copied into two fields'));

  const twins = await fixtureQualityProblems(plan([
    { title: '甲', owner: 'A', note: 'B' }, { title: '乙', owner: 'A', note: 'B' },
  ]), fields);
  assert.ok(twins.problems.some(p => p.what === 'records identical apart from their identity'));

  // The one shape this rule is wrong about, and the reason it needs the marker rather
  // than a cleverer predicate: rows that came off a real ledger repeat values because the
  // business does. A measured 24-file import was reported 21 times for it, none a defect,
  // and the run answered by prefixing the values.
  const imported = await fixtureQualityProblems(
    [{ entity: 'T', identityField: 'title', mode: 'initial-data', source: 'imported', records: [
      { title: '甲', owner: '同一个值', note: '同一个值' },
      { title: '乙', owner: '同一个值', note: '同一个值' },
    ] }], fields);
  assert.ok(!imported.problems.some(p => p.what === 'one value copied into two fields'),
    'forge\'s own gate exempts these records too; the two must not disagree about them');

  const clean = await fixtureQualityProblems(plan([
    { title: '工单甲', owner: '张三', note: '备注一' },
    { title: '工单乙', owner: '李四', note: '备注二' },
  ]), fields);
  assert.deepEqual(clean.problems, [], 'a clean set must produce no findings');
});

test('generated values never carry another industry\'s nouns, or another language\'s (regression: 佛跳墙 in a patient record)', async () => {
  // Measured on a delivered en-US medical-laboratory product derived from a real PRD: its
  // `Patient` records rendered 姓名 = 临江主厅, 姓氏 = 商务简餐, 母亲姓名 = 亲子欢聚宴,
  // 配偶姓名 = 金牌佛跳墙 — a banquet menu, in Chinese, in an English product about blood
  // tests. Two independent holes, one per assertion below.
  const { valueForField } = await import('../scripts/fixtures.mjs');
  const pool = new Map();
  const value = (field, zh, index = 1) =>
    valueForField({ type: 'text', ownerEntity: 'E', language: zh ? 'zh' : undefined, ...field },
      index, zh, pool, 'E No. 1');

  // 1. The vocabulary was entirely Chinese and nothing asked what language the product is
  //    in. `identityFor` has had this gate since it was written; this path had not.
  for (const label of ['Arabic name', 'English name', 'Surname', 'Mother name', 'Spouse name']) {
    for (const language of ['en', null]) {
      const produced = value({ name: 'x', label, language }, false);
      // `undefined` is a pass and the commonest one now: an unmatched optional field is
      // left out of the record rather than filled with `<identity> <label>`. The property
      // under test is unchanged — no Chinese in a non-Chinese product — and absence
      // satisfies it the same way a matched English value does.
      if (produced !== undefined) {
        assert.doesNotMatch(produced, /[\u4e00-\u9fff]/u,
          `a non-Chinese product must not be handed Chinese text (${label} -> ${produced})`);
      }
    }
  }

  // 1b. And the gate is not the whole answer: refusing the Chinese table left every
  //     English product on `Patients No. 1 Surname` for every text field, which is honest
  //     and unreadable. An English product reads the English table; a product in neither
  //     language still gets the language-free half (codes, times, colours) rather than a
  //     sentence nobody in it can read.
  assert.equal(value({ name: 'surname', label: 'Surname', language: 'en' }, false, 1), 'Daniel Okafor');
  assert.equal(value({ name: 'code', label: 'Sample code', language: null }, false, 1), 'XLRP-118');
  // Was `/^E No\. 1/` — the identity-anchored last resort, which this generator no longer
  // writes: `基础套餐·对应证书等级` shipped to a consumer page and the shape was retired for
  // absence. What the assertion guards is unchanged, and both halves are still checked: an
  // unsupported language borrows nothing (no value at all), and it certainly does not
  // borrow the *other* table's — `Daniel Okafor` here would be the original defect.
  assert.equal(value({ name: 'surname', label: 'Surname', language: null }, false, 1), undefined,
    'an unsupported language falls back rather than borrowing another one');
  // Required is the one case that cannot be absent, and it gets a marker rather than a
  // value: no label in it, no identity in it, nothing that reads as data.
  const marker = value({ name: 'surname', label: 'Surname', language: null, required: true }, false, 1);
  assert.equal(marker, 'To be provided');
  assert.doesNotMatch(marker, /Surname|E No\./u, 'a marker must not name the field or the record');

  // 2. And in a Chinese product the vocabulary must still not answer a generic label with
  //    one industry's noun. `名称 / 类型 / 区域` reach every entity in the catalogue.
  const banquet = /佛跳墙|宴|包厢|热菜|凉菜|门店|餐/u;
  for (const label of ['检验项目名称', '样本类型', '门诊区域', '标本分类', '报告标题']) {
    const produced = value({ name: 'x', label }, true);
    if (produced !== undefined) {
      assert.doesNotMatch(produced, banquet,
        `a generic label must not select a 餐饮 value (${label} -> ${produced})`);
    }
  }

  // The vocabulary is still a vocabulary: a label only one industry writes keeps its own
  // words, which is the whole reason the table exists.
  assert.equal(value({ name: 'method', label: '做法' }, true), '红烧');
});

test('an id column gets an id, and a label naming another language gets no answer at all', async () => {
  // Two values a review should never have to correct, because both are decidable from the
  // contract alone. Measured on a 17-entity product: `patientId` (label `PMP ID`) held
  // `Mariam Saleh` on every row — the identity is chosen from the *entity's* label, and
  // `Patients` is a person, so a person's name went into an id column and became the first
  // column of every list. And `Arabic name / الاسم بالعربية` was answered `Daniel Okafor`.
  const { identityFor, valueForField } = await import('../scripts/fixtures.mjs');

  const idField = { name: 'patientId', label: 'PMP ID', type: 'text' };
  assert.equal(identityFor('Patients / المرضى', 0, false, 'en', idField, 'Patient'), 'PAT-0001');
  // Two capitals in the entity name make the prefix, so no two entities share one — the
  // identity is also what a relation pool is keyed by.
  assert.equal(identityFor('Supplier payables', 1, false, 'en',
    { name: 'reference', label: 'Reference', type: 'text' }, 'SupplierPayable'), 'SP-0002');
  // A name-shaped identity field is untouched: this narrows what the vocabulary answers,
  // it does not replace it.
  // Asserted as a member of the family rather than as one literal: identities are offset
  // per entity by a hash of its label, so which of the six a given index lands on is not
  // the property under test — that it is still a person's name is.
  assert.match(identityFor('Patients / المرضى', 0, false, 'en',
    { name: 'englishName', label: 'English name', type: 'text' }, 'Patient'),
  /^(?:Layla Hassan|Omar Nasser|Yousif Karim|Mariam Saleh|Ibrahim Aziz|Noor Rashid|Zainab Farouk|Hassan Jaber|Salma Darwish|Khalid Mansour|Rania Habib|Tariq Suleiman)$/u);

  const pool = new Map();
  const value = (label, language) =>
    valueForField({ name: 'x', label, type: 'text', ownerEntity: 'Patient', language }, 1, false, pool, 'PAT-0001');
  // Both were `/^PAT-0001/` — the `<identity> <label>` last resort. It is gone (see
  // `valueForField`'s note on `基础套餐·对应证书等级`), and "no answer at all", which is what
  // this test is named for, is now literally that.
  assert.equal(value('Arabic name / الاسم بالعربية', 'en'), undefined,
    'a language this file does not hold gives no answer, rather than one in another language');
  assert.equal(value('阿拉伯语姓名', 'zh'), undefined);
  assert.equal(value('English name', 'en'), 'Daniel Okafor', 'and the product\'s own language still answers');
});

test('required prose uses an honest marker instead of copying the record identity', async () => {
  const { valueForField, UNRESOLVED_LONGTEXT_ZH, UNRESOLVED_LONGTEXT_EN } =
    await import('../scripts/fixtures.mjs');
  // 标签换成了词表至今答不上的那一类。`评价正文` / `Review` 现在由
  // `value-vocabulary.mjs` 末尾的必填兜底「内容/正文」一族作答（见
  // `required-text-fallback.test.mjs`），而这条测试要钉的是**答不上时**的那一步：
  // 必填长文本拿到的是标记，不是把记录标识抄进正文。两者不冲突，只是这条要的样例
  // 必须是没有任何一族认领的那种。
  const zh = valueForField({
    name: 'requirement', label: '具体需求', type: 'longtext', required: true,
    ownerEntity: 'TraineeReview', language: 'zh',
  }, 0, true, new Map(), '学员评价1号');
  const en = valueForField({
    name: 'requirement', label: 'Requirement', type: 'longtext', required: true,
    ownerEntity: 'TraineeReview', language: 'en',
  }, 0, false, new Map(), 'Trainee review No. 1');
  assert.equal(zh, UNRESOLVED_LONGTEXT_ZH);
  assert.equal(en, UNRESOLVED_LONGTEXT_EN);
  assert.notEqual(zh, '学员评价1号');
  assert.notEqual(en, 'Trainee review No. 1');
  // 而被认领的那一列也不会把标识抄进正文——这条性质对两种收场都成立。
  const answered = valueForField({
    name: 'content', label: '评价正文', type: 'longtext', required: true,
    ownerEntity: 'TraineeReview', ownerLabel: '学员评价', language: 'zh',
  }, 0, true, new Map(), '学员评价1号');
  assert.notEqual(answered, '学员评价1号');
  assert.doesNotMatch(answered, /学员评价1号/u);
});

test('review shards are independent, and the relation they share survives being renamed', async () => {
  // The review's cost is output tokens over one plan, so a 17-entity product is minutes of
  // one model rewriting 26 KB of JSON — work that is entirely independent per entity. The
  // shards make it parallel; this is what keeps them safe to run blind of each other.
  const { reviewShards, mergeReviewShards } = await import('../scripts/fixtures.mjs');
  const contract = { entities: [
    { name: 'Patient', fields: [
      { name: 'englishName', label: 'English name', type: 'text', required: true }] },
    { name: 'LabResult', fields: [
      { name: 'resultNumber', label: 'Result number', type: 'text', required: true },
      { name: 'patient', label: 'Patient', type: 'relation', relationEntity: 'Patient' }] },
  ] };
  const plan = { fixtures: { entities: [
    { entity: 'Patient', identityField: 'englishName', records: [
      { englishName: 'Patients No. 1' }, { englishName: 'Patients No. 2' }] },
    { entity: 'LabResult', identityField: 'resultNumber', records: [
      { resultNumber: 'LR-1', patient: 'Patients No. 2' }] },
  ] } };

  // A relation column is withheld from the shard entirely: a value a reviewer can see is a
  // value a reviewer will edit, and this one names a record in someone else's shard.
  const shards = reviewShards(plan, contract);
  assert.deepEqual(Object.keys(shards[1].records[0]), ['resultNumber']);
  assert.deepEqual(shards[1].fields.map(field => field.name), ['resultNumber']);

  // Two reviewers, neither aware of the other. The Patient one renames every record.
  const reviewedPatient = { ...shards[0], records: [{ englishName: 'Layla Hassan' }, { englishName: 'Omar Nasser' }] };
  const reviewedResult = { ...shards[1], records: [{ resultNumber: 'LR-20260812-004' }] };
  const { merged, problems, renamed } = mergeReviewShards(plan, [reviewedPatient, reviewedResult], contract);
  assert.deepEqual(problems, []);
  // Three, not two: the result's own identity was rewritten as well. Every entity's
  // renames go into the same map, because any of them can be the target of a relation.
  assert.equal(renamed, 3);
  // The reference followed the rename, and it followed it to the *second* patient — the
  // one it pointed at — rather than to whichever record happens to be first.
  assert.deepEqual(merged.fixtures.entities[1].records[0],
    { resultNumber: 'LR-20260812-004', patient: 'Omar Nasser' });

  // The merge is positional, so a shard that returns a different number of records is
  // refused rather than zipped against the wrong rows.
  const short = mergeReviewShards(plan, [{ ...reviewedPatient, records: [{ englishName: 'Layla Hassan' }] }], contract);
  assert.match(short.problems.join(' '), /the merge is positional, so the count is fixed/u);
});

test('a reviewed fixture plan may correct values, and may not corrupt the contract', async () => {
  // The review pass hands `industry/planning-response.json` to a model, which is the only
  // reader that can tell a patient's birth date from a banquet's. A model rewriting seed
  // data can also break it — drop a required field, invent an entity, move a state outside
  // the lifecycle, point a relation at nothing — and that would trade one source of wrong
  // data for another. This is the check that makes the trade worth making, so each of the
  // shapes below is one an edit can plausibly produce.
  const { reviewProblems } = await import('../scripts/fixtures.mjs');
  const request = { entities: [
    { entity: 'Patient', identityField: 'englishName', modeRequired: 'initial-data' },
    { entity: 'LabResult', identityField: 'resultNumber', modeRequired: 'initial-data' },
  ] };
  const contract = { entities: [
    { name: 'Patient', fields: [
      { name: 'englishName', label: 'English name', type: 'text', required: true },
      { name: 'birthDate', label: 'Birth date', type: 'date', required: true },
      { name: 'score', label: 'Risk score', type: 'percent' },
    ] },
    { name: 'LabResult', fields: [
      { name: 'resultNumber', label: 'Result number', type: 'text', required: true },
      { name: 'patient', label: 'Patient', type: 'relation', relationEntity: 'Patient' },
      { name: 'status', label: 'Status', type: 'status', options: ['pending', 'completed'] },
    ] },
  ] };
  const plan = (patients, results) => ({ fixtures: { entities: [
    { entity: 'Patient', identityField: 'englishName', records: patients },
    { entity: 'LabResult', identityField: 'resultNumber', stateField: 'status',
      expectedStates: ['pending', 'completed'], records: results },
  ] } });

  // The review this exists to allow: real names, a birth date decades back, in place of
  // `Patients No. 1` and yesterday.
  const good = plan(
    [{ englishName: 'Layla Hassan', birthDate: '1988-04-12', score: 18 },
      { englishName: 'Omar Nasser', birthDate: '1972-11-03', score: 42 }],
    [{ resultNumber: 'LR-20260812-004', patient: 'Layla Hassan', status: 'pending' },
      { resultNumber: 'LR-20260812-009', patient: 'Omar Nasser', status: 'completed' }],
  );
  assert.deepEqual(reviewProblems(good, request, contract), []);

  const problemsFor = mutate => {
    const draft = JSON.parse(JSON.stringify(good));
    mutate(draft.fixtures.entities);
    return reviewProblems(draft, request, contract).join(' | ');
  };
  assert.match(problemsFor(e => { e.splice(1, 1); }), /LabResult is missing/u);
  assert.match(problemsFor(e => { e[0].records = []; }), /has no records/u);
  assert.match(problemsFor(e => { delete e[0].records[0].birthDate; }), /missing required `birthDate`/u);
  assert.match(problemsFor(e => { e[0].records[0].bloodType = 'O'; }), /which Patient does not declare/u);
  assert.match(problemsFor(e => { e[0].records[1].englishName = 'Layla Hassan'; }), /repeats the identity/u);
  assert.match(problemsFor(e => { e[1].records[0].status = 'archived'; }), /not one of its declared options/u);
  assert.match(problemsFor(e => { e[1].records[0].patient = 'Nobody At All'; }), /no seeded Patient record is called/u);
  assert.match(problemsFor(e => { e[0].records[0].birthDate = 'last Tuesday'; }), /is not a date/u);
  assert.match(problemsFor(e => { e[0].records[0].score = 180; }), /percentage of 180/u);
  assert.match(problemsFor(e => { e[0].records[0].score = 'high'; }), /typed percent and holds/u);
});

test('renaming a record in review does not break the relationship it takes part in', async () => {
  // The first real review pass produced a better record set and `--apply` refused all of
  // it: `sourceRecordId "Laboratory results No. 1" is not a LabResult record`. Coverage
  // names records by identity string, and renaming identities is most of what a review
  // does — so coverage is re-derived from the reviewed records instead of being the
  // reviewer's to maintain.
  const { recoverRelationshipCoverage } = await import('../scripts/fixtures.mjs');
  const reviewed = { fixtures: {
    entities: [
      { entity: 'Patient', identityField: 'englishName', records: [
        { englishName: 'Layla Hassan' }, { englishName: 'Omar Nasser' }] },
      { entity: 'LabResult', identityField: 'resultNumber', records: [
        { resultNumber: 'LR-001', patient: 'Omar Nasser' },
        { resultNumber: 'LR-002', patient: 'Layla Hassan' }] },
    ],
    relationships: [{
      key: 'LabResult-Patient-1', sourceEntity: 'LabResult', targetEntity: 'Patient',
      sourceField: 'patient', sourceRecordIdField: 'resultNumber', targetRecordIdField: 'englishName',
      coverage: [{ sourceRecordId: 'Laboratory results No. 1', targetRecordId: 'Patients No. 1' }],
    }],
  } };
  // The pair comes off a record that actually holds the relation, not off position 0 of
  // each side — `LR-001` points at the *second* patient, and saying otherwise would be a
  // coverage entry that names two records with nothing between them.
  // Every link with a value is written, not only the first (fc4e86e2): forge's
  // `validateFixturePlan` checks each coverage entry against the current contract, and the
  // extra ones are links the records already hold.
  assert.deepEqual(recoverRelationshipCoverage(reviewed)[0].coverage, [
    { sourceRecordId: 'LR-001', targetRecordId: 'Omar Nasser' },
    { sourceRecordId: 'LR-002', targetRecordId: 'Layla Hassan' },
  ]);
});

test('an analytics row is identified by its period, not by its industry\'s nouns', async () => {
  // `identityValue` reads the *entity's* label, and 「宴会经营分析」 contains 宴会 — so
  // every row of the hotel console's banquet analytics table was identified as 周岁答谢宴
  // / 谢师宴 / 乔迁喜宴, printed under a column headed 统计周期. The entity name carries the
  // domain word; the identity field's own label is what says the row is a period.
  const { identityFor } = await import('../scripts/fixtures.mjs');
  const period = { label: '统计周期', name: 'periodLabel', type: 'text' };
  const rows = [0, 1, 2].map(index => identityFor('宴会经营分析', index, true, 'zh', period, 'BanquetAnalyticsView'));
  for (const row of rows) assert.match(row, /^\d{4}年\d{1,2}月$/u, `${row} is not a reporting period`);
  assert.equal(new Set(rows).size, rows.length, 'two rows of one report must not share a period');
  assert.match(identityFor('Banquet analytics', 0, false, 'en', period, 'BanquetAnalyticsView'), /^\d{4}-\d{2}$/u);

  // Narrow on purpose, in both directions: an entity keyed by something else keeps the
  // industry's own noun, and a 保养周期 is a duration rather than a reporting window.
  // Membership in the banquet family rather than five literals: the field-shape match
  // seeds its offset off the entity label as well as the shape now (two entities keyed by
  // one 「全名」 no longer open on the same name), so *which* banquet lands first moves, and
  // what is pinned is that it is a banquet and not 「宴会经营分析1号」.
  const banquet = identityFor('宴会经营分析', 0, true, 'zh', { label: '宴会名称', name: 'title' }, 'X');
  assert.match(banquet, /宴|年会|答谢/u, 'an entity keyed by something else still gets the industry\'s own noun');
  assert.doesNotMatch(banquet, /\d+号$/u);
  assert.equal(identityFor('设备台账', 0, true, 'zh', { label: '保养周期', name: 'maintenanceCycle' }, 'X'), '设备台账1号');
});

test('a member price is a discount of the price beside it, not a second draw', async () => {
  // Measured on the hotel console's 菜品库 — the product's most-looked-at page: 价格
  // ¥1,200 beside 会员价 ¥2,830 on one row, and the next row's 价格 was the previous row's
  // 会员价, because both columns drew from one sequence at different offsets. Nothing was
  // malformed; the page just said something false about the business.
  const { valueForField, varianceSlots, discountedMoneySlots } = await import('../scripts/fixtures.mjs');
  const fields = [
    { name: 'name', label: '菜品名称', type: 'text' },
    { name: 'price', label: '价格', type: 'currency' },
    { name: 'memberPrice', label: '会员价', type: 'currency' },
  ];
  const slots = varianceSlots(fields);
  const discounts = discountedMoneySlots(fields, slots);
  assert.deepEqual([...discounts], [['memberPrice', slots.get('price')]]);
  const pool = new Map();
  for (let index = 0; index < 6; index += 1) {
    const price = valueForField({ ownerEntity: 'Dish', ...fields[1] }, index, true, pool, 'D', slots.get('price'));
    const member = valueForField(
      { ownerEntity: 'Dish', ...fields[2], baseMoneySlot: discounts.get('memberPrice') },
      index, true, pool, 'D', slots.get('memberPrice'),
    );
    assert.ok(member < price, `会员价 ${member} is not below 价格 ${price} on record ${index}`);
    assert.ok(member > 0 && member % 10 === 0, `${member} is not a price a menu would print`);
  }

  // Only when there is something to be a discount *of*. A lone 会员价 is just a price, and
  // a second plain money column is a second amount — neither gets the derived branch.
  assert.equal(discountedMoneySlots([fields[0], fields[2]], varianceSlots([fields[0], fields[2]])).size, 0);
  const twoAmounts = [
    { name: 'deposit', label: '订金', type: 'currency' },
    { name: 'balance', label: '尾款', type: 'currency' },
  ];
  assert.equal(discountedMoneySlots(twoAmounts, varianceSlots(twoAmounts)).size, 0);
});

test('a percentage, a rating and a birth date are right before any review sees them', async () => {
  // Three defects a reviewer should never have to catch, because they are wrong in every
  // industry: one formula served seven numeric types (rating 10, 20, 30 on a five-star
  // scale; percent 120 at the twelfth record) and every date ran a few days into the past
  // (`Patient.birthDate` = yesterday, on every row of a delivered product).
  const { valueForField } = await import('../scripts/fixtures.mjs');
  const pool = new Map();
  const value = (field, index) =>
    valueForField({ ownerEntity: 'E', ...field }, index, false, pool, 'E No. 1');

  for (let index = 0; index < 24; index += 1) {
    const percent = value({ name: 'rate', label: '完成率', type: 'percent' }, index);
    assert.ok(percent >= 0 && percent <= 100, `percent out of range: ${percent}`);
    const rating = value({ name: 'stars', label: '评分', type: 'rating' }, index);
    assert.ok(rating >= 1 && rating <= 5, `rating off its scale: ${rating}`);
  }

  // Money reads as money. The shared numeric formula gave the first three records 10, 20
  // and 30 — fine for a quantity, and the dashboard tile that sums a currency column now
  // prints that total as its headline, so a sales console opened on 「本期金额 ¥60.00」.
  const amounts = [0, 1, 2, 3].map(index => value({ name: 'amount', label: '金额', type: 'currency' }, index));
  for (const amount of amounts) assert.ok(amount >= 1000, `a money value of ${amount} reads as broken`);
  assert.equal(new Set(amounts).size, amounts.length, 'two records must not share an amount');

  const born = new Date(value({ name: 'birthDate', label: 'Birth date', type: 'date' }, 0));
  const age = (Date.now() - born.getTime()) / (365.25 * 24 * 3600 * 1000);
  assert.ok(age > 18 && age < 90, `a person born ${born.toISOString().slice(0, 10)} is ${age.toFixed(1)}`);

  const expires = Date.parse(value({ name: 'validUntil', label: '有效期', type: 'date' }, 0));
  assert.ok(expires > Date.now(), 'an expiry date runs forward, not back');

  // And an ordinary operational date still runs the other way.
  const visited = Date.parse(value({ name: 'visitDate', label: 'Visit date', type: 'date' }, 1));
  assert.ok(visited < Date.now(), 'a visit already happened');
});

test('a record about a future moment seeds its whole range ahead of today', async () => {
  // One `Appointment` row, read off a delivered barbershop console: 预约日期 in September
  // and the same booking's `startAt` in August, because `appointmentDate` matched the
  // scheduled family and `startAt`/`endAt` -- which say a range opens and closes, and
  // nothing about when -- took the recent-past default. The reviewer read the pair off
  // the screen: 「appointmentDate 显示9月，但实际 startAt 是8月」. Beside it, every row of
  // `AvailabilitySlot` -- a record whose entire purpose is a moment somebody can still
  // book -- opened last week: 「可预约时段已经早于当前日期」.
  const { valueForField } = await import('../scripts/fixtures.mjs');
  const pool = new Map();
  const on = (entity, label) => (field, index = 0, slot = 0) =>
    Date.parse(valueForField(
      { ownerEntity: entity, ownerLabel: label, ...field }, index, false, pool, `${entity} No. 1`, slot,
    ));

  const booking = on('Appointment', 'Agendamento');
  const scheduled = booking({ name: 'appointmentDate', label: 'Data', type: 'date' });
  const startAt = booking({ name: 'startAt', label: 'Início', type: 'datetime' }, 0, 1);
  assert.ok(scheduled > Date.now(), 'the scheduled family already ran forward');
  assert.ok(startAt > Date.now(), 'and the start of the same booking has to run with it');

  // The end still follows its own start, and follows it into the same band: the owner
  // travels with the `rangeStart` recursion, so the start is recomputed as a field of
  // this entity rather than of no entity at all.
  const endAt = Date.parse(valueForField({
    ownerEntity: 'Appointment',
    ownerLabel: 'Agendamento',
    name: 'endAt',
    label: 'Fim',
    type: 'datetime',
    rangeStart: { label: 'Início', name: 'startAt', slot: 1 },
  }, 0, false, pool, 'Appointment No. 1', 2));
  assert.ok(endAt > startAt, 'a range ends after it starts');
  assert.ok(endAt > Date.now(), 'and both halves of a future booking are in the future');

  // The entity is what answers here, so a slot with no scheduled-sounding field at all
  // still opens ahead of today.
  const slot = on('AvailabilitySlot', 'Horário disponível');
  assert.ok(slot({ name: 'startAt', label: 'Início', type: 'datetime' }) > Date.now(),
    'a bookable opening that has already passed is not bookable');

  // Two things this must not move. A row is created before it is read, never after --
  // otherwise a booking made today is stamped next week.
  assert.ok(booking({ name: 'createdAt', label: 'Criado em', type: 'datetime' }) < Date.now(),
    'an audit stamp stays behind even on a record about the future');
  // And a log of something past keeps the past band even when its label says 排班: the
  // wider draft of this rule moved `ShiftHandover(交班记录)` and `ChargingSession` forward.
  const handover = on('ShiftHandover', '交班记录');
  assert.ok(handover({ name: 'shiftDate', label: '交班日期', type: 'date' }) < Date.now(),
    'a handover record is a log of a shift that happened');
});

test('emptyStateEntity always carries a non-empty reason (regression: forge FIXTURES_INVALID)', async () => {
  // Reproduces a real failure: a run against a 16-entity pet-boarding domain had 7
  // entities correctly assigned mode "empty-state" and none of them carried the
  // `reason` forge's own validator requires, so `fixtures --apply` rejected all seven
  // with a specific, actionable error this generator should never have needed a human
  // to work around by hand-patching planning-response.json.
  const { emptyStateEntity } = await import('../scripts/fixtures.mjs');
  const withReason = emptyStateEntity({ entity: 'AuditLog', modeWhy: 'system-generated, not seeded' });
  assert.equal(withReason.mode, 'empty-state');
  assert.equal(withReason.reason, 'system-generated, not seeded');
  assert.deepEqual(withReason.records, []);

  const withoutModeWhy = emptyStateEntity({ entity: 'PetProfile' });
  assert.equal(typeof withoutModeWhy.reason, 'string');
  assert.ok(withoutModeWhy.reason.length > 0);
});

test('fixtures({apply:true}) surfaces forge\'s own blocked result at the top level (regression: swallowed error)', async () => {
  // The other half of the same real failure: `applyFixtures` discarded a perfectly
  // good, detailed FIXTURES_INVALID JSON body whenever forge's exit code was nonzero,
  // and `fixtures()` then reported top-level `status: "planned"` even though apply
  // had blocked — an agent calling this command had no way to see either fact without
  // bypassing dajgo-nocode and calling the vendored forge binary directly.
  const fixturesPath = new URL('../scripts/fixtures.mjs', import.meta.url);
  const source = await readFile(fixturesPath, 'utf8');
  assert.doesNotMatch(
    source,
    /run\.code !== 0 \|\| !result/u,
    'applyFixtures must not gate on exit code when a JSON result parsed — forge\'s '
      + 'coded blockers (FIXTURES_INVALID) exit nonzero with a real, useful body',
  );
  // Not anchored on `status:` any more: the top-level status now has one branch above this
  // one, for a replay that read the database back and did not find the records the plan
  // declares. The property this pins is unchanged — whatever else it may say, the status a
  // caller reads is derived from apply's own outcome and is never left at `planned`.
  assert.match(
    source,
    /applied\.status === 'ok' \? 'ok' : applied\.status/u,
    'fixtures() must reflect applied.status at the top level, not leave `planned` there '
      + 'unconditionally',
  );
});

test('List/Detail/Board renderers surface delete and CONTRACT.actions-declared custom commands, not just create/update', async () => {
  // `view.actions` only ever carries 'create'/'update'/'delete' (forge's own
  // view-actions.mjs states this outright) — a workflow-bound or otherwise custom
  // command lives in CONTRACT.actions, keyed by entity, and is invisible to any
  // renderer that only checks view.actions.includes('create'/'update'). Verified live
  // with a headless browser against a real scaffolded app (a `record_command`
  // workflow action, clicked, produced a real `manusDomain.action` request with no
  // console errors) — this is the cheap, permanent guard so that fix can't quietly
  // regress back to a renderer that only knows two verbs.
  const fragmentRoot = path.resolve(ROOT, 'template-fragment/structures');
  const actionUtils = await readFile(path.join(fragmentRoot, 'action-utils.ts'), 'utf8');
  assert.match(actionUtils, /CONTRACT\.actions\.filter/u, 'action-utils.ts must derive custom actions from CONTRACT.actions, not view.actions');

  for (const file of ['entity-list-view.tsx', 'entity-detail-view.tsx', 'entity-view-adapters.tsx']) {
    const source = await readFile(path.join(fragmentRoot, file), 'utf8');
    assert.match(source, /customActionsFor/u, `${file} must render CONTRACT.actions-declared custom commands`);
    // Through `useRecordCommand`, which is `useRunAction` plus the three things its result
    // can mean — a refusal, an approval below its threshold, a `navigateTo`. The surfaces
    // called `useRunAction` directly and threw all three away, so this pins the wrapper
    // and, below, that the wrapper is still the thing that calls the mutation.
    assert.match(source, /useRecordCommand\(entity\)/u,
      `${file} must be able to invoke a custom action via useRecordCommand`);
    assert.doesNotMatch(source, /useRunAction/u,
      `${file} must not call useRunAction directly — its result would go unread again`);
  }
  const outcome = await readFile(path.join(fragmentRoot, 'command-outcome.ts'), 'utf8');
  assert.match(outcome, /const \{ run \} = useRunAction\(entity\)/u,
    'useRecordCommand must be the one thing that still calls the mutation');
  assert.match(outcome, /\.catch\(cause => \{ toast\.error\(commandFailure\(cause\)\); \}\)/u,
    'a refused command must reach the reader, not the console');
  // `entity-view-adapters.tsx` is in this list now, and its absence is why the test's own
  // title was a false statement for as long as it stood: it said "List/Detail/Board" and
  // asserted the delete half over two files. `BoardView` drew no delete at all, and the
  // one check named after the verb was looking away from the surface that lacked it.
  for (const file of ['entity-list-view.tsx', 'entity-detail-view.tsx', 'entity-view-adapters.tsx']) {
    const source = await readFile(path.join(fragmentRoot, file), 'utf8');
    assert.match(source, /useRemoveRecord/u, `${file} must support the declared 'delete' verb, not only create/update`);
  }

  // ...and the board specifically, because "the file mentions the hook" is satisfied by
  // any one of the four components in it. A card's delete is the pair `EntityListView`
  // asks — the role's grant and the View's own declared verb — behind a confirm.
  const adapters = await readFile(path.join(fragmentRoot, 'entity-view-adapters.tsx'), 'utf8');
  const board = adapters.slice(
    adapters.indexOf('export function BoardView('),
    adapters.indexOf('export function CalendarView('),
  );
  assert.match(board, /permissions\.canDelete && viewAllows\(view, 'delete'\)/u,
    'a board card must ask both halves before drawing a delete');
  assert.match(board, /action="delete"/u, 'the board must draw a marked delete control');
  // 断言的是「删除前要问」这件事,不是它当年的拼写。产品自己的对话框换掉了 `window.confirm`
  // (见 `template-fragment/structures/confirm.tsx`),而这一条要守的东西一个字没变:看板卡片
  // 的删除和表格行的删除走同一道确认。`await` 一起钉住 —— 少了它,`requestConfirm` 返回的
  // Promise 恒为真值,确认框会弹出来而删除照删,那正是这条断言存在的意义上最坏的一种坏法。
  assert.match(board, /await requestConfirm\(COPY\.confirmDelete\)/u,
    'the board delete must sit behind the same confirm the table row uses');
  // The row it sits in must not be gated on `canUpdate` as a whole, or a role granted
  // delete and not update would have the control drawn and then hidden by its neighbour.
  assert.doesNotMatch(board, /\{permissions\.canUpdate && \(drawnTransitions/u,
    'the card action row must not gate every control on canUpdate');
});

test('a field cap is refused, and a payload that simply names things differently is not', async () => {
  // The defect this exists for: a 59-module 宴请酒店 PRD declares 898 fields across 38
  // entity sections — 客户回访 alone declares 23 — and the payload derived from it carried
  // twelve per entity, because the script that built it ended its field loop with
  // `if (fields.length >= 12) break;`. Nothing reported it. The contract compiled, every
  // static gate passed on the fields that survived, and the delivered product was scored
  // 「客户回访核心字段未完整落地（评分、投诉、处理链路等）」 — those are fields 13-23.
  const { requestFieldTables, droppedFields, fieldCeiling } = await import('../scripts/request-fields.mjs');

  // The request has to enumerate fields before anything here can compare against it, and
  // prose does not. This is the whole of the check's precision: measured over every request
  // text in this repo, the PRD yields 38 tables and each of the others yields none.
  assert.deepEqual(requestFieldTables('把这个餐厅预订系统做出来，要能记录客户和订单。'), []);
  // Neither does a table that is not about fields. The same PRD carries relation tables and
  // state-machine tables, and only the header tells them apart.
  assert.deepEqual(requestFieldTables('| 来源 | 关系 | 目标 |\n|---|---|---|\n| A | 属于 | B |\n'), []);

  const request = [
    '### 客户回访 · `entity-customer-follow-up`',
    '',
    '| 字段 | 类型 | 必填 |',
    '|---|---|---|',
    '| `客户名称` | string | 是 |',
    '| `客户电话` | string | 否 |',
    '| `投诉事项` | string | 否 |',
    '| `处理结果` | string | 否 |',
    // Chrome a scraped PRD records beside the fields. Demanding these would make the check
    // unsatisfiable, which is the same as making it ignorable.
    '| `操作` | string | 否 |',
    '| `请输入姓名、手机号` | string | 否 |',
    '| `一` | string | 否 |',
    '',
  ].join('\n');
  const [table] = requestFieldTables(request);
  assert.deepEqual(table.fields, ['客户名称', '客户电话', '投诉事项', '处理结果']);

  // Truncated: the payload keeps the front of the list and loses the rest.
  const truncated = {
    entities: [{
      name: 'CustomerFollowUp',
      label: '客户回访',
      fields: [{ name: 'f1', label: '客户名称' }, { name: 'f2', label: '客户电话' }],
    }],
  };
  const [gap] = droppedFields(truncated, request);
  assert.deepEqual(gap.missing, ['投诉事项', '处理结果']);

  // Renamed: every field is carried under a different name, and nothing was lost. This is
  // why `droppedFields` reports and does not block — it cannot tell these two apart, and
  // `fieldCeiling` below is the question that renaming cannot fake.
  const renamed = {
    entities: [{
      name: 'CustomerFollowUp',
      label: '客户回访',
      fields: ['客户名称', '客户电话', '投诉事项', '处理结果'].map((label, i) => ({ name: `f${i}`, label })),
    }],
  };
  assert.deepEqual(droppedFields(renamed, request), []);

  // The ceiling: several unrelated entities stopping at one maximum the request
  // out-declares. Built from the same table three times over, cut at two.
  const sections = ['甲表', '乙表', '丙表'].map(label => [
    `### ${label} · \`entity-x\``, '',
    '| 字段 | 类型 |', '|---|---|',
    ...['一号字段', '二号字段', '三号字段', '四号字段'].map(f => `| \`${f}\` | string |`), '',
  ].join('\n')).join('\n');
  const capped = {
    entities: ['甲表', '乙表', '丙表'].map(label => ({
      name: label, label,
      fields: [{ name: 'a', label: '一号字段' }, { name: 'b', label: '二号字段' }],
    })),
  };
  const ceiling = fieldCeiling(capped, sections);
  assert.ok(ceiling, 'three entities stopping at a maximum the request out-declares is a cap');
  assert.equal(ceiling.ceiling, 2);
  assert.equal(ceiling.outDeclaredByRequest.length, 3);

  // A domain whose entities are simply different sizes is not a cap, whatever the request
  // declares — the maximum has to be *shared* before it is a ceiling.
  const varied = {
    entities: [
      { name: '甲表', label: '甲表', fields: [{ name: 'a', label: '一号字段' }] },
      { name: '乙表', label: '乙表', fields: [{ name: 'a', label: '一号字段' }, { name: 'b', label: '二号字段' }] },
      { name: '丙表', label: '丙表', fields: [{ name: 'a', label: '一号字段' }, { name: 'b', label: '二号字段' }, { name: 'c', label: '三号字段' }] },
    ],
  };
  assert.equal(fieldCeiling(varied, sections), null);
  // And nothing fires when the request never enumerated fields to begin with.
  assert.equal(fieldCeiling(capped, '把这个系统做出来。'), null);
});

test('the derive precheck blocks a field cap and only warns about the rest', async () => {
  const { mkdtemp, mkdir, writeFile } = await import('node:fs/promises');
  const os = await import('node:os');
  const { derivePrecheck } = await import('../scripts/derive-precheck.mjs');
  const root = await scratchDir('nocode-precheck-');
  await mkdir(path.join(root, 'forge'), { recursive: true });
  const request = ['甲表', '乙表', '丙表'].map(label => [
    `### ${label} · \`entity-x\``, '',
    '| 字段 | 类型 |', '|---|---|',
    ...['一号字段', '二号字段', '三号字段'].map(f => `| \`${f}\` | string |`), '',
  ].join('\n')).join('\n');
  await writeFile(path.join(root, 'forge/user-prompt.md'), request);
  const payload = JSON.stringify({
    entities: ['甲表', '乙表', '丙表'].map(label => ({
      name: label, label, fields: [{ name: 'a', label: '一号字段' }],
    })),
  });

  const findings = await derivePrecheck(root, payload);
  const blocking = findings.filter(f => f.severity === 'block');
  assert.equal(blocking.length, 1, 'a field cap must block rather than warn');
  assert.equal(blocking[0].code, 'NOCODE_FIELDS_TRUNCATED');
  // The escape has to actually escape, or the gate is a wall and gets routed around.
  const allowed = await derivePrecheck(root, payload, { allowFieldLoss: true });
  assert.equal(allowed.filter(f => f.severity === 'block').length, 0);
  // ...and the undeclared-field report survives the escape: opting out of the block is not
  // opting out of being told what is missing.
  assert.ok(allowed.some(f => f.code === 'NOCODE_REQUEST_FIELDS_UNDECLARED'));

  // A request with no field tables leaves nothing to compare against, and the checks that
  // read the request are silent rather than guessing. The ones answerable from the payload
  // alone still answer: identity inference and the absence of an image field need no
  // request at all.
  await writeFile(path.join(root, 'forge/user-prompt.md'), '把这个系统做出来。');
  const withoutTables = await derivePrecheck(root, payload);
  assert.deepEqual(
    withoutTables.filter(f => !['NOCODE_IDENTITY_FIELD_INFERRED', 'NOCODE_NO_IMAGE_FIELD']
      .includes(f.code)),
    [],
    'a request with no field tables must leave the request-reading checks silent',
  );
  assert.deepEqual(
    withoutTables.map(f => f.code),
    ['NOCODE_NO_IMAGE_FIELD', 'NOCODE_IDENTITY_FIELD_INFERRED'],
  );
});

test('the fixture checker predicts the one refusal that is cross-entity, before the apply', async () => {
  // Reproduced from a real 38-entity 宴请酒店 run, which is where the gap was found: the
  // review pass reported one per-entity defect, the reviewer read and corrected 38 shards,
  // and `--apply --reviewed` then refused the whole plan with
  // `FIXTURE_PLAN_INVALID: heterogeneous entities reuse the same tuple: Tenant, AccountPolicy`.
  //
  // Every check in fixture-quality.mjs was scoped to one entity, and the rule that blocked
  // is the one rule in forge's `validateFixturePlan` that is not — `globalTuples` spans the
  // plan. So the checker whose entire purpose is "the rules are forge's; the timing is the
  // point" was silent about the only defect that actually stopped the run.
  const { fixtureQualityProblems } = await import('../scripts/fixture-quality.mjs');
  const fieldsByEntity = new Map([
    ['Tenant', [
      { name: 'name', label: '租户与门店名称', type: 'text' },
      { name: 'status', label: '状态', type: 'status' },
      { name: 'field01', label: '允许生成散客单', type: 'text' },
    ]],
    ['AccountPolicy', [
      { name: 'name', label: '租户业务参数名称', type: 'text' },
      { name: 'status', label: '状态', type: 'status' },
    ]],
  ]);
  const collided = [
    {
      entity: 'Tenant', identityField: 'name', stateField: 'status', mode: 'initial-data',
      records: [{ name: '滨江路店', status: 'draft' }, { name: '解放大道店', status: 'active' }],
    },
    {
      entity: 'AccountPolicy', identityField: 'name', stateField: 'status', mode: 'initial-data',
      records: [{ name: '滨江路店', status: 'draft' }, { name: '解放大道店', status: 'active' }],
    },
  ];
  const report = await fixtureQualityProblems(collided, fieldsByEntity);
  // If forge is unreachable the checker reports that rather than passing, and this test
  // would otherwise assert over an empty list and prove nothing.
  assert.ok(report.ran, 'forge\'s fixture-integrity.mjs must be reachable for this test to mean anything');
  const collision = report.problems.find(p => p.what === 'a record is identical to one on another entity');
  assert.ok(collision, 'the cross-entity tuple collision must be reported');
  assert.equal(collision.entity, 'AccountPolicy');
  // The exact sentence `--apply` would print, so the reader recognises it rather than
  // having to map one wording onto another.
  assert.match(collision.detail, /heterogeneous entities reuse the same tuple: Tenant, AccountPolicy/u);

  // ...and its cause, which the collision alone does not name: `valueForField` withholds a
  // value for a text field whose label matches no vocabulary key, and on this entity that
  // was every field it had.
  const hollow = report.problems.find(p => p.what === 'every field but the identity is absent');
  assert.ok(hollow && hollow.entity === 'Tenant', 'the entity whose fields all resolved to absence must be named');
  assert.match(hollow.detail, /field01/u);

  // Neither fires on records that carry their own fields — the checks have to be able to
  // stay quiet, or they are a constant rather than a check.
  const healthy = await fixtureQualityProblems([
    {
      entity: 'Dish', identityField: 'name', stateField: 'status', mode: 'initial-data',
      records: [{ name: '佛跳墙', status: 'draft', price: 288 }, { name: '白灼虾', status: 'active', price: 98 }],
    },
    {
      entity: 'DiningTable', identityField: 'name', stateField: 'status', mode: 'initial-data',
      records: [{ name: '牡丹厅', status: 'draft', seats: 12 }, { name: '临窗座 B03', status: 'active', seats: 4 }],
    },
  ], new Map([
    ['Dish', [{ name: 'name', label: '菜品名称' }, { name: 'status', label: '状态' }, { name: 'price', label: '价格' }]],
    ['DiningTable', [{ name: 'name', label: '桌台名称' }, { name: 'status', label: '状态' }, { name: 'seats', label: '座位数' }]],
  ]));
  assert.deepEqual(healthy.problems, []);
});

test('seedOrder puts a relation target ahead of the entity pointing at it (regression: required relation shipped empty)', async () => {
  // Found on a real product, not theorized: `RepairOrder.device` is `required: true`
  // and shipped blank on all three seeded rows because `RepairOrder` came before
  // `Device` in the request and `relationPool` only holds already-generated entities.
  const { seedOrder } = await import('../scripts/fixtures.mjs');
  const fields = new Map([
    ['RepairOrder', [{ name: 'orderNo', type: 'text' }, { name: 'device', type: 'relation', relationEntity: 'Device' }]],
    ['Device', [{ name: 'name', type: 'text' }]],
  ]);
  const order = seedOrder([{ entity: 'RepairOrder' }, { entity: 'Device' }], fields)
    .map(entry => entry.entity);
  assert.deepEqual(order, ['Device', 'RepairOrder']);

  // A cycle has no valid order; it must still return every entity rather than hang
  // or silently drop one — the unresolvable relation is reported, not the whole seed.
  const cyclic = new Map([
    ['A', [{ name: 'b', type: 'relation', relationEntity: 'B' }]],
    ['B', [{ name: 'a', type: 'relation', relationEntity: 'A' }]],
  ]);
  assert.equal(seedOrder([{ entity: 'A' }, { entity: 'B' }], cyclic).length, 2);

  // A self-relation must not make an entity wait on itself.
  const selfRef = new Map([['Node', [{ name: 'parent', type: 'relation', relationEntity: 'Node' }]]]);
  assert.deepEqual(seedOrder([{ entity: 'Node' }], selfRef).map(e => e.entity), ['Node']);
});

test('EntityListView opens edits from a marked button, not a bare row onClick (regression: inert gate)', async () => {
  // forge's `inert` gate reads any onClick with no business result as an inert
  // command — and it cannot tell event plumbing from a dead button, so the
  // `<div onClick={stopPropagation}>` that kept action buttons from also triggering
  // row-click-to-edit failed the gate on a real run. An explicit Edit button removes
  // the wrapper entirely and is the more discoverable affordance besides.
  const raw = await readFile(
    path.resolve(ROOT, 'template-fragment/structures/entity-list-view.tsx'), 'utf8',
  );
  // Comments stripped first: the comment explaining *why* the wrapper was removed
  // names `stopPropagation`, and asserting over raw source failed on the explanation
  // rather than on the code. Same approach forge's own suite uses for this shape.
  const code = raw.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');
  assert.doesNotMatch(code, /stopPropagation/u, 'no propagation-stopping wrapper should remain');
  assert.doesNotMatch(code, /<TableRow[\s\S]{0,200}?onClick=/u, 'the row itself must not carry onClick');
  assert.match(code, /action="update"/u, 'update must be an explicitly marked control');
});

test('every EntityForm is given its relation options — a relation with none is an unusable field', async () => {
  // The largest defect a real run surfaced, and it was invisible from inside the code:
  // `EntityForm` has always accepted `relationOptions` and falls back to a *disabled*
  // input reading `需要 X 的可选项` when it is absent. Nothing passed it. On a measured
  // 44-entity console that was 41 relation fields across 20 entities — no create or
  // update form in the whole product could set a relation.
  //
  // Browser QA saw it as something else entirely: its probe calls `locator.fill` on
  // each declared field, a disabled input never becomes editable, and the 5s timeout
  // aborted the *entire* view's mutation audit — `could not be audited: locator.fill:
  // Timeout 5000ms exceeded`, 26 of that run's 32 form-projection findings. One
  // unfillable field cost every other check on the route, which is why the count stayed
  // flat while the underlying cause was a single missing prop.
  //
  // Counted over both components that mount a form, which is the half of this test that
  // had to change when the six copies became one: after the surfaces started opening
  // `<RecordFormDialog>`, `<EntityForm\b` matched nothing in three of these four files
  // and the loop's `continue` skipped them — the assertion stayed green by no longer
  // being made. A count-then-skip test reports "nothing to check" and "everything is
  // fine" in the same colour.
  const fragmentRoot = path.resolve(ROOT, 'template-fragment/structures');
  const files = [
    'entity-list-view.tsx', 'entity-detail-view.tsx', 'dashboard-view.tsx',
    'entity-view-adapters.tsx', 'record-form-dialog.tsx',
  ];
  let checked = 0;
  for (const file of files) {
    const raw = await readFile(path.join(fragmentRoot, file), 'utf8');
    const code = raw.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');
    const forms = (code.match(/<(EntityForm|RecordFormDialog)\b/gu) ?? []).length;
    if (forms === 0) continue;
    checked += forms;
    const passed = (code.match(/relationOptions=\{relationOptions\}/gu) ?? []).length;
    assert.equal(passed, forms,
      `${file} mounts ${forms} form(s) but passes relationOptions to ${passed}`);
    // Two honest ways to hold a form's relations: fetch them, or require them. The
    // surfaces fetch (`useRelationOptions(fields)`); the shared dialog takes them as a
    // declared prop and forwards them, and its only callers are the four files above,
    // each checked here. What is *not* allowed is a form mounted over a value that
    // appeared from nowhere — an inline `{}` satisfies neither pattern.
    assert.ok(
      /useRelationOptions\(/u.test(code) || /readonly relationOptions\??:/u.test(code),
      `${file} must either resolve its relation options or declare them as a prop`,
    );
  }
  // The guard against this test going quiet again: if a rename makes both patterns miss,
  // this fails instead of skipping every file in silence.
  assert.ok(checked >= 5, `expected every form-bearing surface to be checked, saw ${checked}`);
});

test('a List scoped to a declared query lists that query, not the whole entity', async () => {
  // Measured on a real console: `office-doc-library`, `marketing-plan-library` and
  // `marketing-sms-library` reached `@/contract` identical in every field — same entity
  // (KnowledgeAsset), same columns, same actions, same archetype — because the only
  // thing separating them in the payload was `query: "office-docs" | "marketing-plans"
  // | "marketing-sms"`, and the contract compiler dropped it. All three listed every
  // KnowledgeAsset. Browser QA called it `rendered the same domain result as`, which is
  // the symptom; three navigation entries promising three libraries and delivering one
  // unfiltered list is the defect.
  //
  // `list()`'s own `query` argument is a *search string* (it filters by field values),
  // so passing a query id to `useRecords` would search for the literal text
  // "office-docs". The declared query resolves server-side through
  // `manusDomain.query`, which is what `useDeclaredQuery` calls.
  const raw = await readFile(
    path.resolve(ROOT, 'template-fragment/structures/entity-list-view.tsx'), 'utf8',
  );
  const code = raw.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');

  assert.match(code, /useDeclaredQuery\(view\.query, \{/u,
    'a declared query must resolve through useDeclaredQuery, not useRecords\' search argument');
  assert.doesNotMatch(code, /useRecords\(entity,\s*\{\s*query/u,
    'useRecords\' `query` is a search string — passing a query id there searches for its text');

  // The two answers are different shapes: `list` returns the records, `query` returns
  // `{ id, label, records, measures }`. The first cut read `.data` from whichever hook
  // was active and cast it `as readonly DomainRecord[]` — the cast sat on the one line
  // the compiler would have caught, and every scoped View threw `records.map is not a
  // function` in a real browser, 12 times in one run.
  assert.match(code, /scoped\.data\?\.records/u,
    'a declared query answers with `{ records }`, not with the records');
  assert.doesNotMatch(code, /as readonly DomainRecord\[\]/u,
    'no cast here: the shapes differ and the compiler is what should be checking them');
});

test('a List row claims no select it cannot keep — the marker sits on the control that opens the record', async () => {
  // The correction to an earlier fix, and the more useful half of what it got wrong.
  // Removing the row's onClick was right (the `stopPropagation` wrapper it needed failed
  // forge's `inert` gate). What that fix assumed was that browser QA would then click
  // the marked control *inside* the row — it does not. The collector treats a record
  // element that is itself a select target as the thing to click and never looks
  // inside, and `recordEntryProps(record.id)` on the row is exactly that: it puts
  // `data-action="select"` there. So every row advertised a select and did nothing:
  // 137 `record-interaction:...:missing-detail-outcome` failures across 52 List Views
  // on one measured 59-View run.
  // The whole List surface, not one file of it: the row this is about moved to
  // `record-table.tsx` when the table body was extracted, and a rule addressed by path
  // reports "the row carries no record id" for a row that does.
  const raw = await listSurfaceSource();
  const code = raw.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');

  // The row identifies the record; it does not claim to activate it.
  //
  // Asserted as a rule, not as a literal. The first cut of this matched the row's exact
  // attribute list and went red the moment someone added zebra striping to it — a real
  // improvement, failed by a test that had frozen one implementation of a rule it was
  // supposed to be checking.
  // Whitespace-insensitive, because the attribute list is formatted, not frozen. The
  // comment above records this test going red once for zebra striping; it went red a
  // second time when the same attributes were wrapped onto separate lines by a `cn()`
  // call. Neither change touched the rule. `[\s\S]*?` up to the first `>` reads the row
  // however it is laid out.
  // Anchored on the attribute this test is about, not on file order. The previous cut
  // took the first `<TableRow` followed anywhere by `record.id`, and that silently
  // repointed at the *header* row as soon as a grouped list began emitting a state
  // heading ahead of the data row — the heading's own condition reads `record.id`, so
  // the non-greedy match ran from the header straight past it. A selector that can
  // match the wrong element does not fail honestly; it reports confidently about
  // something else. Third time this test has moved for a change that never touched the
  // rule (zebra striping, then `cn()` wrapping, now grouping), and each time the fix
  // was to describe the rule more exactly rather than to loosen it.
  const row = code.match(/<TableRow[^>]*\sdata-record-id=\{record\.id\}[\s\S]*?>/u)?.[0] ?? '';
  assert.ok(row, 'the row carries the record id');
  assert.doesNotMatch(row, /recordEntryProps|data-action="select"/u,
    'the row must not claim a select it does not perform');
  assert.doesNotMatch(code, /<TableRow[^>]*\{\.\.\.recordEntryProps\(record\.id\)\}/u,
    'recordEntryProps(record.id) on the row is what made every row a dead select target');
  // The claim lives on something that keeps it — and says only what it means.
  //
  // `data-record-detail-target`, not `recordEntryProps()`'s `data-action="select"`.
  // Both reach the record-interaction check, but `[data-action="select"]` is also the
  // *first* entry in the collector's `UPDATE_ENTRY_SELECTOR`, and the update probe takes
  // `.first()`. Marking this button `select` made the update audit click a read-only
  // detail dialog and report `missing update form` — 33 of them on the very run that
  // cleared the 137 missing-detail-outcomes. One marker cannot mean "open this record"
  // to one check and "edit this record" to another.
  //
  // Asserted per file, and that is the point of the loop rather than a match against the
  // joined surface. Checked against the join, this rule passed while the table's marker
  // was deliberately replaced with `data-action="select"`: `record-cards.tsx` carries the
  // same marker, and one layout's compliance stood in for the other's. A rule that cannot
  // say which file satisfied it cannot report which file broke it — verified by making
  // each of these three assertions fail on purpose before trusting any of them.
  //
  // `onOpen` rather than `setViewing`, because the opener crosses a file boundary now:
  // the layout files draw the marked control and call the prop, `entity-list-view.tsx`
  // binds that prop to the dialog's own state. Both halves are asserted, so widening the
  // first does not let a marked control call something that opens nothing.
  for (const file of ['record-table.tsx', 'record-cards.tsx']) {
    const layout = stripComments(await readStructure(file));
    assert.match(layout, /data-record-detail-target[\s\S]{0,160}?onClick=\{\(\) => onOpen\(record\)\}/u,
      `${file} must mark its detail affordance, not reuse the select marker`);
  }
  assert.match(code, /onOpen=\{setViewing\}/u,
    'and what those controls open must be the dialog this surface renders');
  assert.doesNotMatch(code, /\{\.\.\.recordEntryProps\(\)\}/u,
    'data-action="select" here is also read as an update entry — do not reuse it');
  // And opening it says which record opened, not merely that something did. The marker
  // lives on the shared dialog now, which is what makes it mean the same thing on a
  // calendar entry and a gantt bar as it does on a table row.
  assert.match(code, /<RecordDetailDialog[\s\S]{0,200}?record=\{viewing\}/u,
    'the row must hand the record it selected to the dialog that opens it');
  const dialog = await readFile(
    path.resolve(ROOT, 'template-fragment/structures/record-detail-dialog.tsx'), 'utf8');
  assert.match(dialog, /data-record-detail=\{record\?\.id\}/u,
    'the detail surface must name the record it opened');
});

test('a Dashboard-kind View still honours the create/update its contract declares', async () => {
  // Measured on a real 59-View console: four Views resolved to canonicalKind Dashboard
  // while declaring mutations — smart-dining-desk and banquet-booking-desk (`create`),
  // vendor-integration-settings (`create`+`update`), account-parameter-settings
  // (`update` over five configuration entities). DashboardView read `view.entities` and
  // ignored `view.actions` entirely, so it rendered counts nobody could act on and
  // browser QA returned 32 `missing create entry` / `missing update entry` failures.
  // An archetype is a reading of what a surface shows; it is not permission to drop the
  // capabilities the same contract grants.
  const source = await readFile(
    path.resolve(ROOT, 'template-fragment/structures/dashboard-view.tsx'), 'utf8',
  );
  const code = source.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');

  // `viewAllows` 而不是 `view.actions.includes` —— 判据没变（还是「View 自己声明了这个动词」），
  // 变的是它两种拼法都认；只认裸动词时 `update_record` 会被读成「没声明」，页面一个写控件都不画。
  assert.match(code, /viewAllows\(view, 'create'\)/u, 'create must be gated on the View\'s own declared actions');
  assert.match(code, /viewAllows\(view, 'update'\)/u, 'update must be gated on the View\'s own declared actions');
  assert.match(code, /action="create"/u, 'a declared create needs a marked control the pass can click');
  assert.match(code, /action="update"/u, 'a declared update needs a marked control the pass can click');
  // Both mutation forms belong in an overlay. The collector fails a create form rendered
  // beside a record table instead of over it, and this surface always has records beside it.
  //
  // `<RecordFormDialog mode="…">` *is* that overlay, and the test below — "the shared
  // record form is an overlay, and its submit carries the markers QA reads" — is what
  // holds it to being one. The two together assert what the inline `<DialogContent>`
  // match used to assert alone.
  for (const mode of ['create', 'update']) {
    assert.match(
      code,
      new RegExp(`<RecordFormDialog[\\s\\S]{0,400}?mode="${mode}"`, 'u'),
      `the ${mode} form must live in an overlay`,
    );
  }
  // Permission is still the server's word, not the View's alone: a declared action a
  // role does not hold must not render a control.
  assert.match(code, /permissions\.canCreate/u, 'create must also check the role grant');
  assert.match(code, /permissions\.canUpdate/u, 'update must also check the role grant');
  assert.doesNotMatch(code, /creatable=\{canCreate/u,
    'secondary summary cards must not impersonate the primary entity create projection');
  assert.match(code, /data-record-id=\{record\.id\}/u,
    'each dashboard row must identify the record its controls mutate');
});

test('dashboard headline figures are marked as bound business values', async () => {
  const source = await readFile(
    path.resolve(ROOT, 'template-fragment/structures/dashboard-summary.tsx'), 'utf8',
  );
  assert.match(source, /data-field-name=\{measure\?\.name/u);
  assert.match(source, /data-field-value=\{measure\?\.name/u);
});

test('the browser verdict is read from the observation, never from an empty gate list (regression: false green)', async () => {
  // Measured, not theorized. On a real 59-View run `forge verify --force-browser`
  // returned `{"status":"ok","results":[]}` — it had reused the recorded static gates
  // and emitted no gate rows — while the pass it had just spent eight minutes on wrote
  // an observation whose own status was `failed`, with 147 routeStateFailures, 32
  // formProjectionFailures, 2 identityFailures and 1 inertActionFailure. The first cut
  // of `withBrowserPass` filtered that empty `results` array for failures, found none,
  // and reported `ok`. A gate that reads "no rows" as "nothing wrong" certifies what it
  // never checked, which is worse than having no gate at all.
  const source = await readFile(path.resolve(ROOT, 'scripts/verify.mjs'), 'utf8');
  const code = source.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');

  assert.match(code, /browser-observation\.json/u, 'the browser verdict must read the observation file');
  assert.match(
    code,
    /observation\.status === 'passed'/u,
    'pass/fail must come from the observation\'s own status',
  );
  // A missing observation is the case that produced the false green in the first place:
  // nothing ran, so nothing may be reported green.
  assert.match(
    code,
    /if \(!observation\)[\s\S]{0,400}?status: 'blocked'/u,
    'a missing observation must block, not pass',
  );
  assert.doesNotMatch(
    code,
    /result\.results[\s\S]{0,200}?status === 'fail'[\s\S]{0,200}?browserQa/u,
    'the browser verdict must not be derived from forge\'s gate rows',
  );
});

// The product's language, asked once rather than sixteen times.
//
// The renderer used to decide its chrome with `const isChinese = ... === 'zh'`, declared
// separately in sixteen files. That is a two-valued answer to a question with as many
// values as there are `locale` tags, and every other tag took the English arm in silence.
// Measured on a delivered `tr-TR` dealer console: entity labels, option values, lifecycle
// states and every seeded value were Turkish, and the controls around them read `New`,
// `Edit`, `Delete`, `Actions`, `Search pages`. Nothing was broken and nothing reported it,
// because English is a real string and a fallback that says so is the only thing that
// distinguishes it from a choice.
//
// Asserted as a property of the whole fragment rather than site by site: a per-site match
// only guards the sites that already exist, and the failure mode here is the seventeenth
// file, written later, reaching for the boolean because the other sixteen had it.
// The list's search, which existed on both sides of the wire and was connected to neither.
//
// `useRecords(entity, { query, fields })` has accepted a search term since it was written;
// `manusDomain.list` implements it server-side against the fields it is handed; and
// `EmptyState` carries a whole separate sentence behind `reason="filtered"`. Nothing passed
// any of the three, so a forty-page console shipped with no way to find a record over a
// capability already paid for at every other layer -- and the filtered empty state was
// unreachable code, which is how it stayed unnoticed.
//
// Asserted as the chain rather than as the control: a search box that renders and filters
// nothing is the inert-control defect, and a box that filters while the empty state still
// says "there is no first record yet" tells a reader their filter broke the page.
test('the list searches through the hook that already took a query, and says which empty state it is', async () => {
  const list = await readFile(
    path.resolve(ROOT, 'template-fragment/structures/entity-list-view.tsx'), 'utf8',
  );

  // 1. The term reaches the server, scoped to the columns the reader can see -- a match on
  //    a field that is not on screen is a row that appears for no visible reason, and the
  //    count under the title is the number of rows below it.
  assert.match(list, /useRecords\(view\.query \? '' : entity, \{/u);
  assert.match(list, /\.\.\.\(query \? \{ query \} : \{\}\),/u,
    'an empty box must send no term, not an empty one');
  assert.match(list, /const searchFields = lookup\?\.fields \?\? columnFields\.map\(field => field\.name\);/u,
    'search uses declared lookup fields, falling back to the visible projection');
  assert.match(list, /fields: \[\.\.\.searchFields\],/u);

  // 2. Deferred, not debounced: no interval to pick and no timer to leak.
  assert.match(list, /const query = useDeferredValue\(search\)\.trim\(\);/u);

  // 3. Offered on every List, scoped or not. This read `!view.query` for as long as
  //    `manusDomain.query` took no search term -- and what it shipped is a vehicle console
  //    whose 車牌照會 page, the product's first flow with eight declared search dimensions,
  //    drew a pre-sorted table of every row and nothing to type into. The server takes the
  //    term now (`runQuery` hands it to the same `list`), so both branches send it and the
  //    box is unconditional.
  assert.match(list, /const searchable = true;/u);
  assert.match(list, /\{searchable && \(/u);
  assert.doesNotMatch(list, /const searchable = !view\.query;/u,
    'a declared query scopes the page; it is not a reason to take the search box away');
  const scopedCall = list.slice(list.indexOf('useDeclaredQuery(view.query, {'));
  assert.match(scopedCall.slice(0, 200), /\.\.\.\(query \? \{ query \} : \{\}\),[\s\S]*?fields: \[\.\.\.searchFields\],/u,
    'the scoped branch must send the same term and projection the unscoped one does');

  // 4. And both record surfaces are told which of the two empty states they are in.
  assert.match(list, /filtered=\{query\.length > 0\}/u);
  for (const file of ['record-table.tsx', 'record-cards.tsx']) {
    const source = await readFile(path.resolve(ROOT, 'template-fragment/structures', file), 'utf8');
    assert.match(source, /reason=\{filtered \? 'filtered' : 'empty'\}/u,
      `${file} must say why it is empty`);
    // The create button belongs to the empty case only: a filter that matched nothing is
    // not answered by creating a record, and the header already carries the control.
    assert.match(source, /canCreate && !filtered/u, `${file} must not offer create as the answer to a filter`);
  }
});

// 同一条线，看板这一侧。列表接上了服务端搜索，看板没有——而一次验收评审读到的就是这个：
// 「BoardView 有状态 chips，但没有接入服务端已有的文本 query」，「查询宴会订单」只能靠切状态
// 完成。那个产品 62 个视图里 32 个是看板，所以没法找记录的那个面，是产品的大多数。
//
// 语料实测：392 个看板视图，声明了 `query` 的 0 个——所以 `searchable` 这道闸不是为了某个
// 现存形状，是为了别在以后长出来的时候变成一个筛不掉任何东西的空控件。
test('every collection surface searches through the same hook, over the fields it draws', async () => {
  const source = await readFile(
    path.resolve(ROOT, 'template-fragment/structures/entity-view-adapters.tsx'), 'utf8',
  );
  const bodyOf = (name, next) => source.slice(
    source.indexOf(`export function ${name}(`), source.indexOf(`export function ${next}(`),
  );
  // 三段表头 JSX 逐字相同，所以这里按函数体切片再断言——对整份文件 match 会被隔壁的实现骗过去。
  const surfaces = {
    BoardView: bodyOf('BoardView', 'CalendarView'),
    CalendarView: bodyOf('CalendarView', 'TimelineView'),
    TimelineView: bodyOf('TimelineView', 'FormView'),
  };

  for (const [name, body] of Object.entries(surfaces)) {
    assert.ok(body.length > 0, `${name} 必须还在这个文件里`);

    // 1. 词走到服务端，范围是这一面自己画的字段。
    assert.match(body, /\.\.\.\(query \? \{ query \} : \{\}\),/u,
      `${name}: 空框子要一个词都不发，而不是发一个空串`);
    assert.match(body, /fields: searchScope,/u, `${name}: 搜索范围要交给服务端`);

    // 2. 投影必须算在取数之前：`useRecords` 在调用点上就要拿到字段名单。TDZ 在这个文件里
    //    已经付过一次学费，这条断言是为了下一次搬动。
    assert.ok(body.indexOf('const searchScope =') < body.indexOf('} = useRecords(entity, {'),
      `${name}: searchScope 要在 useRecords 之前算出来`);

    // 3. deferred 而不是 debounce：没有间隔要挑，也没有定时器会漏。
    assert.match(body, /const query = useDeferredValue\(search\)\.trim\(\);/u, name);

    // 4. 框子在每一面都给。这一条原先是 `!view.query`：这三面本来就走 `useRecords`，词一直
    //    是发得出去的，那道闸把一个能用的框子藏了起来；列表那一侧则是服务端此前收不下这个词，
    //    现在 `runQuery` 收了。
    assert.match(body, /const searchable = true;/u, name);
    assert.match(body, /\{searchable && \(/u, `${name}: 框子要真的画出来`);

    // 5. 空态要说清是哪一种空。
    assert.match(body, /reason=\{query \? 'filtered' : 'empty'\}/u,
      `${name}: 筛没了不能说「还没有第一条记录」`);
  }

  // 每一面的范围是它自己的读法，不是抄来的同一行：看板搜卡片的 summary，日历和甘特搜议程的
  // 投影（两者都在下面画 `RecordAgenda`），各自排掉自己上方已经答过的日期字段。
  assert.match(surfaces.BoardView,
    /const searchScope = \[primary, \.\.\.summary\.map\(field => field\.name\)\];/u);
  assert.match(surfaces.CalendarView, /agendaFieldsFor\(view, entity, fields, \{/u);
  assert.match(surfaces.CalendarView, /exclude: dateField \? \[dateField\.name\] : \[\],/u,
    '月历已经把每条记录放在它自己的日期上了');
  assert.match(surfaces.TimelineView, /exclude: dateFields\.map\(field => field\.name\),/u,
    '甘特条本身就是它那两个日期字段描述的跨度');
});

test('the chrome resolves against the product locale, per string, with English as the stated fallback', async () => {
  const fragment = path.resolve(ROOT, 'template-fragment');
  const files = [];
  const walk = async dir => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (/\.tsx?$/u.test(entry.name)) files.push(full);
    }
  };
  await walk(fragment);

  // 1. The boolean is gone, and staying gone is the point of asserting it here.
  const withBoolean = [];
  for (const file of files) {
    const source = await readFile(file, 'utf8');
    if (file.endsWith('copy.ts')) continue; // its own comment quotes the shape it replaced
    if (/\bisChinese\b/u.test(source)) withBoolean.push(path.relative(fragment, file));
  }
  assert.deepEqual(withBoolean, [],
    'a zh-or-English boolean answers the wrong question: every other locale takes the English '
      + 'arm and nothing says it was a fallback');

  // 2. `en` is what every other language falls back to, so it is the one key that may not
  //    be missing. A variant map without it resolves to `undefined` for any locale it does
  //    not name -- a blank control rather than an English one, which is worse than the
  //    defect this replaced.
  const missingFallback = [];
  for (const file of files) {
    const source = await readFile(file, 'utf8');
    // `[^}]*` 认不了嵌套,而这些表里到处是 `${...}`:第一个值带插值的表,这条正则要么在
    // `${` 的那个 `}` 上截断、要么整张匹配不上 —— 前者会把一张**齐全**的表报成缺 `en`,后者
    // 让它**一张都不查**。两种都发生过,而第二种是安静的:这道门一直在报绿,只是没看见那些表。
    // 一层嵌套就够了 —— 模板串里的 `${...}` 不会再套一层对象字面量。
    for (const call of source.match(/pick\(\{(?:[^{}]|\{[^{}]*\})*\}\)/gu) ?? []) {
      if (!/\ben:/u.test(call)) missingFallback.push(`${path.relative(fragment, file)}: ${call.slice(0, 70)}`);
    }
  }
  assert.deepEqual(missingFallback, [], 'every variant map needs the fallback the others resolve through');

  // 3. The resolver reads the language subtag, not the full tag. 14 of the 416 shipped
  //    packs declare `en-GB` / `en-AU` / `en-CA`; keying on the whole tag would hand three
  //    English products the fallback for a language they are already written in.
  const copy = await readFile(path.join(fragment, 'structures/copy.ts'), 'utf8');
  assert.match(copy, /split\(\/\[-_\]\/u\)\[0\]\.toLowerCase\(\)/u,
    'the subtag decides, so en-GB and en-AU resolve as en');
  // 整个 locale 标签先读一次，再退回子标签，最后退回英文：简体和繁体中文都是 `zh`，只按子标签
  // 解析会把 `zh-TW` 的产品整份塞简体文案。其余语言仍然按子标签走，所以 en-GB 读的还是 en。
  //
  // 这三跳按**顺序**断言,不再钉死那一行的字面写法。钉字面的那一版正好挡在一个真缺陷前面:
  // 整标签查表用的是小写的 `LOCALE_TAG`,而 27 个文件里的键写成 BCP-47 的 `'zh-TW'`,于是
  // 221 条繁体文案一条都取不到 —— 修法是把那一跳改成大小写不敏感,而那会让钉字面的断言失败,
  // 尽管它要守的性质一点没变。行为在 `tests/locale-tables-agree.test.mjs` 里真跑一遍。
  const resolution = /return\s+([\s\S]*?);/u.exec(copy.slice(copy.indexOf('export function pick')))?.[1] ?? '';
  assert.ok(resolution, 'pick 的解析顺序读不出来了');
  const at = name => {
    const index = resolution.indexOf(name);
    // 先要求在场再比先后。`indexOf` 缺席时返回 -1，而 -1 小于任何下标 —— 少了一跳的写法
    // 会安静地通过顺序比较，这正是 [[fold-based-checks-lose-sign-and-arity]] 那一类。
    assert.notEqual(index, -1, `pick 的解析里没有 ${name} 这一跳`);
    return index;
  };
  assert.ok(
    at('LOCALE_TAG') < at('LANGUAGE') && at('LANGUAGE') < at('variants.en'),
    'the fallback is per string: a partial table is useful, and what it omits is English',
  );
  // 现在读的是 `ACTIVE_LOCALE`（读者选的那一门，没选过就是契约声明的那一门），不再是
  // `CONTRACT.locale` —— 产品说两门语言时，chrome 要跟着切换器走。
  assert.match(copy, /LOCALE_TAG = String\(ACTIVE_LOCALE \?\? ''\)\.replace\(\/_\/gu, '-'\)\.toLowerCase\(\)/u,
    'zh-TW and zh-CN are one subtag apart and two different sets of copy');
  assert.match(copy, /import \{ ACTIVE_LOCALE \} from '\.\/language'/u,
    'the chrome follows the language the reader is actually reading');

  // 4. And the language the report above exists for is actually carried. Turkish is the
  //    one this was found on; it is here so the migration cannot be undone by halves.
  const list = await readFile(path.join(fragment, 'structures/entity-list-view.tsx'), 'utf8');
  assert.match(list, /create: pick\(\{[^}]*zh: '新建'[^}]*en: 'New'[^}]*\}\)/u);
  assert.match(list, /delete: pick\(\{[^}]*zh: '删除'[^}]*en: 'Delete'[^}]*tr: 'Sil'[^}]*\}\)/u);
});

test('every record-rendering structure marks its empty state, and none of them prints a bare 暂无数据', async () => {
  // Not a style rule. `browser-qa-collector.mjs` skips a View's declared-field checks
  // only when `destination.allowsEmptyState && fingerprint.hasVisibleEmptyState`, and
  // that second half is `querySelectorAll('[data-empty-state]').some(isVisible)`. With
  // no marker anywhere, a legitimately empty View reported `did not render declared
  // field X` once per declared column — findings that point at the renderer for what
  // is really an absence of records, and the renderer is right. The marker is what
  // makes an empty surface legible to the pass; the copy is what makes it legible to
  // a person. forge's own `mutation-readiness` gate carries the receipt for the copy
  // half: a delivered console shipped three pages reading 当前没有记录 and was
  // reported as broken.
  // Two rules, and they do not have the same subject — which only became visible when
  // the table body moved out of `entity-list-view.tsx`. That file no longer draws a
  // record, so requiring it to render an EmptyState asks a delegating component to
  // duplicate its delegate's marker. The files that draw records must carry the marker;
  // every file on the surface must not print the copy the marker replaced.
  const drawsRecords = [
    'record-table.tsx',
    'record-cards.tsx',
    'entity-detail-view.tsx',
    'dashboard-view.tsx',
    'entity-view-adapters.tsx',
  ];
  const onTheSurface = [...new Set([...drawsRecords, ...LIST_SURFACE_FILES])];
  for (const file of drawsRecords) {
    const code = stripComments(await readStructure(file));
    assert.match(code, /<EmptyState\b/u, `${file} must render the shared EmptyState`);
  }
  for (const file of onTheSurface) {
    const code = stripComments(await readStructure(file));
    assert.doesNotMatch(code, /暂无数据/u, `${file} must not print a bare 暂无数据`);
    assert.doesNotMatch(code, /'No records yet'/u, `${file} must not print a bare "No records yet"`);
  }

  // The marker itself lives in exactly one place. Two components emitting
  // `data-empty-state` independently is how a page ends up with two of a marker the
  // pass resolves by taking the first — the same failure shape the shell avoids for
  // `data-navigation-toggle`.
  const shared = await readFile(
    path.resolve(ROOT, 'template-fragment/structures/empty-state.tsx'), 'utf8',
  );
  assert.match(shared, /data-empty-state="true"/u, 'the shared block must carry the marker');
  for (const file of onTheSurface) {
    // Comments stripped, same as above: the comments in these files explain *why* the
    // marker lives in one place, and naming it there is not emitting it.
    const code = stripComments(await readStructure(file));
    assert.doesNotMatch(code, /data-empty-state/u, `${file} must not emit the marker itself`);
  }
});

test('the ToC landing page renders no empty placeholder and keys its CTA on the consumer role', async () => {
  // All three assertions come from one real 8-entity product whose homepage, viewed as
  // admin, rendered three consecutive full-width 「内容筹备中」 sections (five of its
  // entities seed as `empty-state` by design — visitor-submitted bookings, pet
  // profiles, care requirements) and pointed its CTA at the wrong entity entirely.
  const raw = await readFile(
    path.resolve(ROOT, 'template-fragment/structures/toc-landing-view.tsx'), 'utf8',
  );
  const code = raw.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');

  // What the original incident was about, and what this line still guards: an empty
  // section must not render a *placeholder*. It said 「内容筹备中」 and most of the page
  // was that one phrase repeated.
  //
  // What it is not about, and what the first version of this assertion accidentally
  // froze: that an empty section must *disappear*. `if (records.length === 0) return
  // null` was one answer to the incident and it is not the only correct one — it removes
  // the label and keeps the emptiness, so a product whose content entities are all
  // visitor-submitted (the same shape as the incident) renders a hero with nothing under
  // it. The section now says what the entity is, which fields the product records about
  // it, and where to submit one; it is contract-driven, so it is never empty.
  //
  // Written against the rule rather than against one implementation of it: the `null`
  // branch must still exist for the one case with genuinely nothing to say (no records
  // *and* nowhere to create one), and no placeholder copy may come back.
  assert.doesNotMatch(code, /内容筹备中/u,
    'an empty landing section must not render placeholder copy — that was the incident');
  assert.match(code, /records\.length === 0/u,
    'the empty case must still be handled explicitly');
  assert.match(code, /!destination \|\| !permissions\.canCreate\) return null;/u,
    'a section with no records and nowhere to submit one has nothing to say and must not render');
  assert.match(code, /collectedLabels\(/u,
    'an empty section must be built from the contract (field labels), not from records');
  assert.match(code, /CONTRACT\.defaultRole/u,
    'the hero CTA must be keyed on the consumer role, not on whoever is viewing');
  assert.doesNotMatch(code, /useActor/u,
    'reading the viewer\'s own role is what made an admin see a different CTA than a visitor');
  assert.match(code, /CANONICAL_KIND\[v\.id\] === 'Form'/u,
    'the CTA should prefer a Form destination over a list of the visitor\'s own records');

  // The alternating stripe must be positional CSS, not an index-derived prop: a
  // section decides for itself whether it renders, so array index !== rendered index.
  assert.match(code, /nth-of-type\(even\)/u, 'stripe must count rendered sections, not array indexes');
  assert.doesNotMatch(code, /tone=/u, 'no index-derived tone prop should remain');
});

test('a ToC landing page has a body when the product has one entity and no photograph', async () => {
  // The measurement this whole composition answers, taken over the 198 ToC packs in
  // `new-sKills/precomputed/packs` rather than over the shape a landing page is
  // imagined to have:
  //
  //   * 157 of 164 ToC landing Views render **zero** content sections — 141 packs
  //     declare exactly one entity and the hero's CTA subject consumes it, so
  //     `contentEntities` is empty.
  //   * 144 of 164 declare no `image` field anywhere on the page's entities, so the
  //     hero has one column and nothing in it but a title and a button.
  //   * 0 of 760 ToC Views declare `children`, so `view.regions` is empty corpus-wide.
  //
  // For ~88% of the corpus that is a header, a tinted band, and the end of the
  // document. Everything asserted below is a source of page body that does not come
  // from records, because for most of these products there are none to come from.
  const raw = await readFile(
    path.resolve(ROOT, 'template-fragment/structures/toc-landing-view.tsx'), 'utf8',
  );
  const code = raw.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');

  // 1. The destination index: the product's *other Views*, which every one of those
  //    157 packs has and none of them showed anywhere but the header nav.
  assert.match(code, /CONTRACT\.views\s*\n?\s*\.filter\(candidate => candidate\.id !== viewId/u,
    'the directory must index the contract\'s own Views, not the page\'s entities — '
      + 'the entities are exactly what these packs do not have more of');
  // Props allowed: the rule is that the index renders and is told which View it is on,
  // not that it takes exactly one prop. It now also receives the destinations the hero
  // already links, so the page does not offer the same door twice.
  assert.match(code, /<DirectorySection\s+viewId=\{view\.id\}[^>]*\/>/u);

  // 2. Each destination gated on its own read grant, asked per card because
  //    `usePermissions` is a hook and the count comes from the contract.
  const card = code.slice(code.indexOf('function DestinationCard'), code.indexOf('const DIRECTORY_ORDER'));
  assert.match(card, /usePermissions\(entity\)/u, 'a destination card must ask before linking');
  assert.match(card, /if \(!reachable\) return null;/u);
  // ...and `canRead` alone is the wrong question for the destination a consumer product
  // is mostly made of. Browser-verified on a real pet-boarding pack whose visitor role
  // holds `create: true, read: false` on the booking entity — correct data, a visitor
  // submits a booking and must not read anyone else's — where the directory dropped the
  // one destination the page's own call to action points at.
  assert.match(card, /CANONICAL_KIND\[view\.id\] === 'Form' && permissions\.canCreate/u,
    'a form you may submit is a destination even when you may not read what is already there');

  // The other half of the same question, and the one a per-entity grant cannot answer:
  // an operator-only View over an entity the visitor *can* read. Browser-verified too —
  // 预约处理 declares `navigation.roles: ["content-manager"]`, resolved as the only List
  // over the booking entity, and the hero's 查看全部 opened 无权访问. Read off
  // `CONTRACT.defaultRole` rather than the viewer, same as the CTA's own subject is.
  assert.match(code, /function consumerDestinations\(/u,
    'the page must resolve its outbound links against what a consumer can reach');
  assert.match(code, /roles\.includes\(CONTRACT\.defaultRole \?\? ''\)/u);
  assert.match(code, /\.filter\(candidate => consumerReaches\(candidate\.id\)\)/u,
    'the directory must apply the same rule its sibling links do');
  for (const finder of ['findActionableView', 'findBrowseView']) {
    const body = code.slice(code.indexOf(`function ${finder}(`), code.indexOf('}', code.indexOf(`function ${finder}(`)));
    assert.match(body, /consumerDestinations\(entity, excludeViewId\)/u,
      `${finder} must not offer a destination the router will refuse`);
  }
  // ...and the heading disappears with them. Positional CSS for the same reason the
  // stripe above is: each card decides for itself whether it renders, so the section
  // cannot know in advance whether anything will be under its heading — and a role that
  // may read none of them must not get a heading over an empty grid.
  assert.match(code, /\[&:not\(:has\(a\)\)\]:hidden/u,
    'the directory must hide itself from CSS when every card is denied, not from a count '
      + 'computed before the cards have decided');

  // 3. The call to action appears twice, and the second one is not a content section.
  //    A reader who reached the bottom of a page whose entire body is the directory had
  //    passed the only CTA on it — it was in the hero, above the fold, and nowhere else.
  const striped = code.indexOf('nth-of-type(even)');
  const closing = code.indexOf('<section className="bg-muted/40"', striped);
  assert.ok(striped !== -1 && closing > striped,
    'the closing call to action must come after the striped section wrapper');
  assert.ok(!code.slice(striped, closing).includes('</ViewRoot>'),
    'sanity: the two bands must both still be inside the view root');
  const wrapperEnd = code.indexOf('</div>', code.indexOf('<DirectorySection'));
  assert.ok(closing > wrapperEnd,
    'the closing CTA must sit outside the striped wrapper — the stripe alternates, and a '
      + 'call to action is not a content section taking its turn');

  // 4. A cap on a teaser owes the reader the page holding the rest. Six with a "see all"
  //    link, not three with nothing: a product with eight services showed three and said
  //    nothing about the other five.
  assert.match(code, /records\.slice\(0, 6\)/u);
  assert.match(code, /findBrowseView\(entity, viewId\)/u,
    'a truncated section must offer the View that shows them all');
  // And that link must never be a Form — the CTA prefers one for the same reason this
  // must not: a form is where you go to add one, not to read them.
  const browseKinds = code.match(/const BROWSE_KINDS = \[([^\]]*)\]/u)?.[1] ?? '';
  assert.ok(browseKinds.length > 0, 'BROWSE_KINDS must still exist');
  assert.ok(!browseKinds.includes("'Form'"),
    '"see all" must not resolve to a form — that is where you add one, not read them');

  // 5. The card media band is decided per *section*, from the contract, not per record.
  //    Gating it on `record[imageField]` gives one row cards of different heights with
  //    their titles on different baselines, whenever some records filled the field and
  //    others did not. `pt-0` because `Card` ships `py-6`, so a picture rendered as the
  //    first child otherwise sits 24px below the card's own top edge.
  assert.match(code, /imageField \? 'gap-4 overflow-hidden pt-0'/u,
    'a card with a media band must drop the padding above it');
  assert.match(code, /\{imageField && \(\s*\n\s*<div className="aspect-\[4\/3\] w-full overflow-hidden bg-muted">/u,
    'the media band must be section-level so cards in a row keep one height');

  // 6. Every control this page draws clears the touch floor browser QA measures against.
  //    Two of the new links carry it through a shared constant rather than literally, so
  //    resolve those first instead of asserting on the attribute text alone.
  //
  //    A constant clears the floor two ways now: by spelling `min-h-` itself, or by being
  //    composed over one of `design-system.ts`'s actions — whose own `CONTROL_BASE` is
  //    where the floor is written, and is pinned by the touch-floor test over there. The
  //    first spelling of this assertion accepted only the literal, so composing the CTAs
  //    over the shared control — which is what puts a focus ring on them — read as
  //    dropping the floor they had in fact just inherited.
  const ACTION = /^(?:PRIMARY|SECONDARY|DESTRUCTIVE|QUIET)_ACTION$/u;
  const sized = new Set(
    [...code.matchAll(/const ([A-Z_]+) = (?:cn\((\w+), )?'([^']*)'/gu)]
      .filter(match => /min-h-/u.test(match[3]) || ACTION.test(match[2] ?? ''))
      .map(match => match[1]),
  );
  assert.ok(sized.size >= 2, 'the CTA class constants must declare a touch floor');
  for (const tag of code.match(/<ViewLink[\s\S]*?>/gu) ?? []) {
    const carries = tag.includes('min-h-') || [...sized].some(name => tag.includes(name));
    assert.ok(carries, `a ViewLink is drawn below the touch floor:\n${tag}`);
  }

  // 7. The type scale is monotone. What shipped was h1 `text-3xl`, h2 `text-xl`, card
  //    title `text-base` — three steps inside one octave, on the one surface whose job
  //    is telling a first-time reader what matters most. Compared at the unprefixed
  //    (smallest-screen) size, which is the one that has to survive a phone.
  //
  //    The ladder is `design-system.ts`'s now and the page's own two rungs are composed
  //    over it, so a name resolves through both files: the shared token's classes first,
  //    then the literal this page adds, and the *last* unprefixed size wins — which is
  //    what `cn()`'s twMerge does at runtime. Reading only the local literal would have
  //    scored a composed constant as having no size at all.
  const SCALE = ['xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl', '7xl'];
  const { vocabulary } = await visualFoundation();
  const baseSize = name => {
    const composed = code.match(new RegExp(`const ${name} = cn\\((\\w+), '([^']*)'\\)`, 'u'));
    const value = composed
      ? `${vocabulary[composed[1]] ?? ''} ${composed[2]}`
      : code.match(new RegExp(`const ${name} = '([^']*)'`, 'u'))?.[1] ?? vocabulary[name] ?? '';
    const sizes = value.split(/\s+/u).filter(part => /^text-(xs|sm|base|lg|\d?xl)$/u.test(part));
    return SCALE.indexOf(String(sizes.at(-1)).replace('text-', ''));
  };
  const [hero, section, cardTitle] = ['TITLE_HERO', 'SECTION_TITLE', 'CARD_TITLE'].map(baseSize);
  assert.ok(hero > section && section > cardTitle,
    `hero > section > card must hold: got ${SCALE[hero]} / ${SCALE[section]} / ${SCALE[cardTitle]}`);
  assert.ok(hero - section >= 2,
    'a hero one step above a section heading is not a hierarchy anyone can see');
});

test('the ToC landing hero shows a record, not the schema, when there is a record', async () => {
  // Measured on a real ToC coffee product whose catalogue seeds nine entities. The
  // hero's chip row read 「豆子名称 · 产地 · 庄园 · 处理法 · 烘焙度」 — the *field
  // names*, offered to a visitor who wants to know what the shop sells. The record was
  // there the whole time; the row was built from `entityFields` and never asked for it.
  //
  // It is also the fold. forge's browser QA failed that page's first screen for
  // carrying no business surface — none of `FOLD_WORK_SELECTOR` before scrolling and
  // 108 characters of prose against a 240 floor. A/B against the same running preview,
  // forge's own `foldAudit` at three widths:
  //
  //           labels (before)                 values (after)
  //   1280    work=false prose=108            work=true  prose=115
  //   1440    work=false prose=116            work=true  prose=123
  //    390    work=false prose=100            work=true  prose=107
  //
  //   first [data-field-value]:  1074px -> 385px  (desktop),  1695px -> 780px (390)
  //
  // Nothing moved. The chips were always at y≈421; filling them with values made what
  // was already in the fold worth having there, and `data-field-value` is what says so
  // to the collector as well as to the reader.
  const raw = await readFile(
    path.resolve(ROOT, 'template-fragment/structures/toc-landing-view.tsx'), 'utf8',
  );
  const code = raw.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');
  const hero = code.slice(code.indexOf('function HeroChips'), code.indexOf('function HeroOfferChips'));
  const offers = code.slice(code.indexOf('function HeroOfferChips'), code.indexOf('function ContentSection'));

  // The mechanism, not the marker: the row must be built from a *record*, and the value
  // it prints must be the one it marks. Asserting `data-field-value` alone would pass an
  // implementation that marked the field labels, which is the version this replaces and
  // is precisely the check-satisfying non-fix worth refusing.
  // The hero's picture and the hero's pills are two components showing one record, and
  // the assertion that stood here -- `useRecords(entity)`, inside HeroChips -- pinned the
  // *call*, in one component, in one file. Lifting the choice into a shared hook is the
  // refactor that assertion should have survived and did not: nothing about the hero got
  // weaker, but a grep for a call site in a component that no longer makes the call went
  // red. Replacing it with the same grep relocated would rebuild the same brittleness, so
  // what it becomes is the contract the refactor was for, across all three files:
  //
  //   hero-record.ts      owns the rule, in plain TypeScript so this test can *run* it
  //   useHeroRecord       does the reading, once
  //   HeroChips + RecordImage   both go through that hook, so they cannot disagree
  //
  // The last line is the one a source-grep cannot state at all. Filtering to records that
  // own a photograph and then letting the pills choose independently puts one bean's
  // picture above a different bean's facts -- a hero that is individually correct twice
  // and describes no single product. Both consumers taking the same `heroMedia.field`
  // through the same hook is what forbids it.
  const heroHook = code.slice(code.indexOf('export function useHeroRecord'), code.indexOf('function RecordImage'));
  const media = code.slice(code.indexOf('function RecordImage'), code.indexOf('function HeroChips'));

  assert.match(code, /import \{[^}]*\bheroRecordOf\b[^}]*\} from '\.\/hero-record';/u,
    'the choice of hero record belongs in a file a test can run, not inline in a component');
  // Read only when the viewer may: the hero's subject is the page's call to action, which
  // on a consumer product is routinely create-only for the visitor, and fetching its rows
  // to pick a picture fired a 403 on every load of a delivered front page.
  assert.match(heroHook, /useRecords\(permissions\.canRead \? entity : ''\)/u,
    'the hero row must read the records it claims to show, and only for a viewer who may');
  assert.match(heroHook, /heroRecordOf\(data \?\? \[\], imageField\)/u,
    'the hook must delegate the choice to the shared rule, not re-derive one');
  assert.match(hero, /useHeroRecord\(entity, imageField\)/u,
    'HeroChips must take its record from the shared hook');
  assert.match(media, /useHeroRecord\(entity, field\)/u,
    'RecordImage must take its record from the same hook, not from `[0]`');
  for (const [name, body] of [['HeroChips', hero], ['RecordImage', media]]) {
    assert.doesNotMatch(body, /useRecords\(/u,
      `${name} must not read the record list itself; two readers is how the picture and `
        + 'the facts come to describe different records');
  }
  // HeroChips only renders when `!heroMedia`, so there is no photograph to filter on.
  // Passing null states that contract directly and also prevents TypeScript narrowing
  // `heroMedia` to `never` at this call site.
  assert.match(code, /<HeroChips[\s\S]{0,120}?imageField=\{null\}/u,
    'a facts-only hero chooses its record without pretending it is paired to a photograph');
  assert.match(code, /<RecordImage\s+entity=\{primaryEntity\}\s+field=\{heroMedia\.field\}/u,
    'RecordImage must draw the field the hero planned, on the hero\'s own subject');
  // ...and the *entity* is the primary one at both call sites, read from one binding. The
  // chips took `primaryEntity` while the photograph took `heroMedia.entity`, which
  // `planLanding` was free to fill with a different entity entirely -- so the two hooks
  // queried two tables and the hero described two products. `planLanding` no longer offers
  // a foreign entity (see landing-plan.test.mjs); this is the second lock, on the view.
  assert.match(code, /<HeroChips\s+entity=\{heroChips\.entity\}/u,
    'HeroChips reads the hero subject the plan named');
  assert.doesNotMatch(code, /entity=\{heroMedia\.entity\}/u,
    'the photograph must not name an entity of its own; one hero, one subject');

  // And the rule itself, executed here rather than described: the polluted database this
  // was built for. `repository.list` is `ORDER BY updated_at DESC`, so a record created by
  // QA arrives at index 0, which is what the shipped hero showed -- 「QA-CoffeeBean-3」 and
  // a flat red placeholder under a coffee roastery's name. `hero-record.test.mjs` holds
  // the full negative set (every uuid first-character that beats `i`); this keeps the
  // wiring test honest about what the wiring is for.
  if (process.features.typescript === 'strip') {
    const { heroRecordOf } = await import('../template-fragment/structures/hero-record.ts');
    const SEED_AT = 1787881068924;
    const polluted = [
      { id: '63a1f109-e9aa-4a0f-9a3e-2b1c5d7e8f90', name: 'QA-CoffeeBean-3', createdAt: SEED_AT + 9e5, heroImage: 'data:image/svg+xml;base64,cmVk' },
      { id: 'initial-coffeebean-2', name: '咖啡豆2号', createdAt: SEED_AT, heroImage: 'https://images.unsplash.com/b' },
      { id: 'initial-coffeebean-1', name: '咖啡豆1号', createdAt: SEED_AT, heroImage: 'https://images.unsplash.com/a' },
    ];
    assert.equal(heroRecordOf(polluted, 'heroImage')?.name, '咖啡豆1号',
      'a record written by QA must not become the hero merely by being the newest');
    assert.notEqual(heroRecordOf(polluted, 'heroImage')?.id, polluted[0].id,
      'index 0 of a list ordered by updated_at DESC is the last thing written, not the product');
  }
  assert.match(hero, /formatFieldValue\(record\[field\.name\], field\)/u,
    'a chip must print a formatted field value, not a field name');
  assert.match(hero, /data-field-value=\{item\.text\}[\s\S]{0,40}>\{item\.text\}</u,
    'the marked value and the printed value must be the same string');

  // There is no fallback, and its absence is the fix. A diving club's front page read
  // 「我们会记录」 over five pills — 报名人姓名 / 手机号 / 期望到店日期 / 想体验的潜点 /
  // 备注 — because `TrialBooking` is create-only for visitors, so this row found no
  // record and printed the entity's column labels instead. `landing-plan.test.mjs` holds
  // the decision that keeps an unreadable entity out of the hero entirely; these are the
  // two locks on the renderer, and both are `doesNotMatch` because what is being asserted
  // is that a branch no longer exists.
  assert.match(hero, /if \(values\.length === 0\) return null;/u,
    'with no record to read, the hero shows no pills — never the field names');
  assert.doesNotMatch(hero, /FieldChips/u,
    'a schema is not a fallback for a missing record, it is the leak this replaced');
  assert.doesNotMatch(code, /HeroChipsLead|COPY\.collects[\s\S]{0,200}?<HeroChips/u,
    '「我们会记录」 was the caption over the labels row; with the row gone it is a sentence '
      + 'fragment, and over real values it was a promise about data collection instead');

  // The other voice, and the one that fills the space the labels used to. Same mechanism
  // assertion as above — a *record*, printed as the value it marks — because "not the
  // schema" is satisfied by any string and this row has to be rows.
  assert.match(offers, /useRecords\(entity\)/u,
    'the offers row must read the entity the plan told it to show');
  assert.match(offers, /formatFieldValue\(record\[primary\], \{ type: primaryField\?\.type \}\)/u,
    'an offer pill prints a record\'s primary field, formatted — not a label, not an id');
  assert.match(offers, /data-record-id=\{offer\.id\}[\s\S]{0,60}data-field-value=\{offer\.text\}/u,
    'these pills are real rows and must say so to the fold audit as well as to the reader');
  assert.match(offers, /if \(offers\.length === 0\) return null;/u,
    'and an entity with nothing in it draws nothing, on the same reasoning');

  // Which of the two renders is the plan's decision, taken from the contract before any
  // hook runs — so neither component chooses, and `useRecords` stays unconditional inside
  // both. A component that picked for itself would need the data to decide and would be
  // back to falling back.
  assert.match(code, /showHeroChips && heroChips\?\.mode === 'record'/u,
    'the record voice renders only when the plan named a readable subject');
  assert.match(code, /showHeroChips && heroChips\?\.mode === 'offers'/u,
    'and the offers voice only when it named something the page puts on display');

  // A pill holding a blank, a dash or the string "null" is worse than one holding the
  // field's name, and an image URL is not a chip.
  assert.match(hero, /heroTextFields\(fields, record\)/u, 'hero chips use the tested media and upload exclusion policy');
  assert.match(hero, /null\|undefined/u, 'an absent value must not reach a pill');
});

test('the generated shell keeps the brand from being squeezed by a long nav', async () => {
  // Measured on a real 10-destination CJK product at 1440px: flexbox shrank the brand
  // — the shortest, least compressible child — to 80px and wrapped "Book & Stay" onto
  // two lines, while the nav overflowed anyway.
  //
  // Written against the two flex rules that fix it and not against the brand's type
  // scale, which was the first version of this assertion and froze an unrelated —
  // and wrong — decision in place: `text-sm font-medium` is 14px, while `ViewNav`'s
  // TOUCH_FLOOR sets no font size, so every nav link inherited the root 16px and the
  // product's own name was the smallest text in its own header. Sizing the brand is
  // not what this test is about; not letting flexbox eat it is.
  const source = await readFile(path.resolve(ROOT, 'scripts/render-app.mjs'), 'utf8');
  // Both halves, because the single rule this used to assert was only right for a short
  // brand. Unable-to-shrink keeps "Book & Stay" off two lines at 1440 and, on a 52-character
  // name at 390, makes the header wider than the phone: the document came out 481px with the
  // title clipped. So the protection holds from `sm` up — where the brand shares the row and
  // something has to refuse to give way — and below it the name ellipsizes instead.
  assert.match(source, /sm:shrink-0 sm:whitespace-nowrap/u,
    'the brand must not shrink or wrap once it shares the row');
  assert.match(source, /min-w-0 truncate text-base font-semibold/u,
    'and below that it must give way, or a long product name widens the document itself');
  // Stated as the two rules and not as the class string they were first written in. The
  // string held one answer for every width, and the ToC header now gives the nav a row of
  // its own below the brand at 390 — where "share the row without squeezing" is not the
  // question, because nothing is sharing the row. So both rules may carry a breakpoint
  // prefix: from `sm:` up is where the three blocks share a row at all. `min-w-0` may
  // not, since a nav that cannot shrink below its content overflows at every width.
  // The explanatory comment between the wrapper and ViewNav is intentional; locate the
  // wrapper by its shrinkable class rather than requiring the component on the next line.
  // Not merely "the first div carrying min-w-0": the brand block carries it too now that a
  // long product name is allowed to ellipsize instead of widening the page, and it is
  // declared first. `(?!<div)` forbids crossing another opening div, which is what makes
  // this the container ViewNav actually sits in.
  const navContainer = source.match(
    /<div className="([^"]*\bmin-w-0\b[^"]*)">(?:(?!<div)[\s\S])*?<ViewNav(?:\$\{plane \?[^\n]*?\})? className=/u,
  )?.[1] ?? '';
  assert.ok(navContainer, 'the nav must sit in a container that may shrink below its content');
  assert.match(navContainer, /(^|\s|:)flex-1\b/u,
    'the nav container must take the leftover width rather than squeezing its siblings');
  assert.match(navContainer, /(^|\s|:)justify-end\b/u,
    'the nav sits at the far end of the row it shares with the brand');

  // The hierarchy the assertion above used to pin upside down. A header's job is
  // saying whose site this is, and the utility links beside the name must not out-size
  // it — so the nav declares a size (rather than inheriting 16px) and the brand's is
  // larger than it.
  const tocShell = source.slice(source.indexOf('function tocShell'), source.indexOf('function tobShell'));
  assert.match(tocShell, /<ViewNav(?:\$\{plane \?[^\n]*?\})? className="[^"]*\btext-sm\b/u,
    'the ToC nav must declare its own size — inheriting the root 16px is what made it '
      + 'larger than a 14px brand');
  const brand = tocShell.match(/<span className="([^"]*)">\{CONTRACT\.name\}<\/span>/u)?.[1] ?? '';
  assert.ok(brand, 'the brand span moved');
  assert.match(brand, /\btext-(base|lg|xl)\b/u,
    `the brand must be at least text-base, above the nav's text-sm — got "${brand}"`);
  assert.match(brand, /\bfont-semibold\b/u, 'the brand carries the header\'s weight');
});

test('a ToB shell is a searchable sidebar, and a ToC one keeps its header row', async () => {
  // The two audiences get structurally different shells, and the ToB one is the reason:
  // a contract compiled from a real 59-module PRD routes 59 Views, and `ViewNav`'s own
  // overflow collapse turns that into "12 links + 更多 47" — a shorter row of the same
  // wrong thing. `navigation-shape.mjs` names what a navigation past 12 owes its reader.
  const source = await readFile(path.resolve(ROOT, 'scripts/render-app.mjs'), 'utf8');
  const { extractContract } = await import('../scripts/render-app.mjs');
  assert.ok(extractContract, 'render-app must still export its contract reader');

  // The ToB shell is a column, and it delegates its destination list to SidebarNav —
  // which is where the search box and `collapse={false}` live.
  assert.match(source, /<aside/u, 'a ToB shell is a sidebar column');
  // `plane` 是可选的:单壳 ToB 什么都不传,双壳的控制台传 `"restricted"`(见 `tobShell` 上那
  // 段和 `ViewNav` 的 `plane`)。断言的是「轨道画的是 SidebarNav」,不是它的属性个数。
  assert.match(source, /<SidebarNav\$\{plane \?[^\n]*\} \/>/u);
  assert.match(source, /import \{ SidebarNav \}/u);

  // *One* `data-navigation-toggle` in the page, which is the rule; "none in the shell"
  // was a proxy for it that stopped being true of this shell. `SidebarNav` passes
  // `collapse={false}`, so `ViewNav` renders no toggle here at all — verified in a browser
  // before the shell grew one: zero on a ToB page, while the column ate 45% of a 375px
  // first screen. Browser QA clicks the first marker it finds, so what matters is that
  // there is exactly one to find.
  assert.equal((source.match(/data-navigation-toggle="true"/gu) ?? []).length, 1,
    'exactly one navigation toggle: two competing markers is the failure this guards');
  assert.match(source, /navOpen \? 'flex max-h-\[70vh\]' : 'hidden'/u,
    'on a small screen the column is a bounded, closable panel rather than a permanent band');
  assert.match(source, /lg:flex lg:max-h-none/u,
    'and on a desktop it is open whatever that state says');

  // The role switcher sits on the last line of a full-height column, where a panel with
  // no `top`/`bottom` falls back to the trigger's static position and drops off the
  // bottom of the screen. Measured at 1440x900: y 888–1058 without this, y 666–836 with.
  //
  // Read off the prop's *value*, not off its quoting. The panel also has to be elevated,
  // and elevation is a pack token rather than a literal, so the prop is a `cn()` call
  // now. Both things it must say survive that; the syntax that delivers them does not.
  // Anchored on the rail's own `<RoleSwitcher`, not on the file's first `panelClassName`:
  // the rail now opens more than one panel from its bottom edge (`RecordSearch` is above
  // this one), and an unanchored match reads whichever control happens to be written
  // first. Those other panels carry their own elevation internally, so the loose regex
  // failed here while the rendered surface was correct. `<RoleSwitcher\n` rather than
  // `<RoleSwitcher`: the ToC shell writes a bare `<RoleSwitcher />` earlier in this same
  // file, and slicing from that one lands right back on the rail's first panel.
  const switcher = source.slice(source.indexOf('<RoleSwitcher\n'));
  const panelClass = /panelClassName=([\s\S]{0,300})/u.exec(switcher)?.[1];
  assert.ok(panelClass, 'the role switcher must still be given a panel class');
  assert.match(panelClass, /bottom-full/u,
    'a panel with no anchor falls back to the trigger position and leaves the viewport');
  assert.match(panelClass, /ELEVATION_OVERLAY/u,
    'an overlay covers page content, so it is the one surface that is raised at rest — '
      + 'and a hardcoded shadow is a fixed black, invisible on a dark canvas');

  const sidebar = await readFile(
    path.resolve(ROOT, 'template-fragment/structures/sidebar-nav.tsx'), 'utf8');
  assert.match(sidebar, /type="search"/u, 'a navigation past 12 destinations owes a search input');
  assert.match(sidebar, /collapse=\{false\}/u,
    'a column that scrolls must not hide destinations behind an overflow control');
  // And this is what licenses the shell's own toggle above: with `ViewNav`'s collapse off
  // there is no other control carrying the marker, so the shell's is the only one.
  assert.equal((sidebar.match(/data-navigation-toggle/gu) ?? []).length, 0,
    'the sidebar must not carry a second marker beside the shell\'s');
});

test('the ToB rail is a column only where a table fits beside it', async () => {
  // Two decisions, and the second supersedes the first. Narrowing the column (`md:w-64` ->
  // a ladder) bought a tablet 32px: measured on a seven-column table, 820x1180 cut the part
  // hidden to the right of the rail 182 -> 150 and 768 cut it 234 -> 202. Still hidden, and
  // an acceptance review filed the residue: 「Galaxy Tab 竖屏 800×1280 下仍保留宽侧栏，车辆
  // 表格右侧内容被裁切」. So the rail becomes a column at `lg` and 768–1023 gets the phone's
  // collapsed band — the treatment measured to reclaim 45% of a first screen.
  const source = await readFile(path.resolve(ROOT, 'scripts/render-app.mjs'), 'utf8');
  const start = source.indexOf('<aside');
  assert.notEqual(start, -1, 'the ToB shell must still be an <aside>');
  const aside = openingTag(source, start);
  for (const step of ['lg:w-56', 'xl:w-64']) {
    assert.ok(aside.includes(step), `the sidebar width ladder must keep ${step}`);
  }
  // The whole point: no rail geometry at all below `lg`. A single `md:` class here is the
  // regression, whichever property it names — `md:w-56` costs a portrait tablet its table
  // just as `md:sticky` does. Scoped to the class list because the comment above it names
  // the old classes to say what they got wrong, and a file-wide denial would fail on prose.
  assert.doesNotMatch(aside[1], /\bmd:/u,
    'a rail that becomes a column at 768px clips the records table on a portrait tablet');
});

test('a ToB list page says how many records it is showing', async () => {
  // A header that reads only 「宴会订单」 answers "what is this" and nothing else; the
  // count is already loaded for the table underneath it. `text-sm text-muted-foreground`
  // is the deliberate floor — this is secondary metadata beside a heading, not a second
  // heading — and it is suppressed while pending so it never renders a confident 0.
  const view = await readFile(
    path.resolve(ROOT, 'template-fragment/structures/entity-list-view.tsx'), 'utf8');
  assert.match(view, /count: \(total: number\) =>/u, 'the count line must be localized copy');
  assert.match(view, /\{!isPending && records\.length > 0 && \([\s\S]{0,200}COPY\.count\(records\.length\)/u,
    'the count must not render while records are still loading');
  // Both classes in the same attribute rather than that exact adjacent pair: the count
  // now sits in a chip, so `text-sm` and `text-muted-foreground` are still both on the
  // element that renders it but no longer written next to each other.
  assert.match(view, /className="[^"]*\btext-sm\b[^"]*">\s*\{COPY\.count/u,
    'a count beside a heading is a size below it');
  assert.match(view, /className="[^"]*\btext-muted-foreground\b[^"]*">\s*\{COPY\.count/u,
    'a count beside a heading is metadata, not a second heading');
});

test('a filtered sidebar tells the reader when nothing matched', async () => {
  // A search that matched nothing rendered an empty column under a count still reading
  // 「共 20 个页面」 — `ViewNav`'s count is of the destinations this role can reach,
  // deliberately, not of what the filter left. So the answer is `:has(a)` on the DOM
  // that is already there: it re-derives no permission and asks nothing of ViewNav.
  const sidebar = await readFile(
    path.resolve(ROOT, 'template-fragment/structures/sidebar-nav.tsx'), 'utf8');
  assert.match(sidebar, /noMatches:/u, 'the empty result needs localized copy');
  assert.match(sidebar, /group-has-\[a\]:hidden/u,
    'the line must be hidden by the presence of a link, not by a second permission check');
  assert.match(sidebar, /query\.trim\(\) !== ''/u,
    'and shown only once something has been typed');
  assert.doesNotMatch(sidebar, /navigationRolesFor|viewReachableBy/u,
    're-deriving who may see what in the sidebar is the mistake this shape avoids');

  // The scroll region is the inner div, so the search box stays put; `overscroll-contain`
  // stops a wheel gesture that reaches the end of the list from scrolling the page behind.
  assert.match(sidebar, /overflow-y-auto overscroll-contain/u);
});

test('a ToB dashboard grid is sized by its content column, not by the viewport', async () => {
  // `sm:grid-cols-2` fires at a 640px viewport, but inside this shell the page gets
  // `viewport - sidebar - padding`. Measured against the old classes on the same page: a
  // 768px tablet split a 480px content column into 2x230px cards, each holding a
  // truncated record name beside a 44px 「编辑」 button, and 820px gave 2x256. The
  // container query asks the column that actually exists — 768 and 820 become one full
  // card, while 1024, 1280, 1440 and 1920 resolved to identical track lists both ways.
  const view = await readFile(
    path.resolve(ROOT, 'template-fragment/structures/dashboard-view.tsx'), 'utf8');
  // Read off the ViewRoot's class list rather than off one spelling of it: the page
  // shell is `PAGE_PAD` / `PAGE_QUIET` / `PAGE_WIDE` now, so the `mx-auto` this used to
  // be anchored to lives in `design-system.ts`. What the rule is actually about is
  // *where* the declaration sits, and that is still checkable here.
  const viewRoot = /<ViewRoot[^>]*className=\{cn\(([\s\S]*?)\n    \)\}/u.exec(view)?.[1] ?? '';
  assert.match(viewRoot, /'@container'/u,
    'the query has to be declared on an ancestor — an element cannot query itself');
  const grid = view.match(/const GRID_CLASS = '([^']*)'/u);
  const first = view.match(/const FIRST_CARD_CLASS = '([^']*)'/u);
  assert.ok(grid && first, 'the grid classes must stay named constants, shared by both grids');
  assert.ok(grid[1].includes('@2xl:grid-cols-2') && grid[1].includes('@4xl:grid-cols-3'));
  assert.ok(first[1].includes('@2xl:col-span-2') && first[1].includes('@4xl:col-span-1'),
    'the subject card spans the row on the ladder step where there are only two columns');
  // Scoped to the class values, not the file: the comment above them quotes the old
  // classes to explain what they got wrong, and a file-wide denial fails on the prose.
  for (const classes of [grid[1], first[1]]) {
    assert.doesNotMatch(classes, /(?:^|[\s:])(?:sm|md|lg|xl|2xl):/u,
      'viewport breakpoints are the regression: they cannot see the sidebar');
  }
  // Same rebinding, for the same reason. `shrink-0` was written onto this one button by
  // hand; it belongs to `CONTROL_BASE` now, so every control in the renderer has it
  // instead of the one that was measured. Asserted where it lives, plus the fact that
  // this button is one of the controls that gets it.
  // The class is a parameter now — a card's own create is `SECONDARY_ACTION`, because the
  // page still has exactly one primary action — so what this asserts is that both the
  // default and every value passed for it are shared constants rather than a fifth
  // spelling of a control.
  assert.match(view, /action="create"[\s\S]{0,120}className=\{className\}/u,
    'the create entry must be drawn by the shared control, not a fifth spelling of one');
  assert.match(view, /className = PRIMARY_ACTION\b/u,
    'the page-level create entry keeps the primary control as its default');
  for (const [, passed] of view.matchAll(/<CreateEntry[\s\S]{0,160}?className=\{([A-Z_]+)\}/gu)) {
    assert.ok(['PRIMARY_ACTION', 'SECONDARY_ACTION'].includes(passed),
      `a create entry drawn as ${passed} is a control this renderer does not share`);
  }
  const system = await readFile(
    path.resolve(ROOT, 'template-fragment/structures/design-system.ts'), 'utf8');
  assert.match(system, /const CONTROL_BASE = [^;]*\bshrink-0\b/u,
    'the create entry must not be the child that pays for a long title');
});

test('scaffold forwards forge\'s own result rather than picking keys out of it', async () => {
  // The bug this guards: `forgeScaffold` used to be built as `{dependencies, inventory}`,
  // which silently dropped everything else forge reported — including
  // `uncoveredByContract`, the business nouns the shipped contract does not carry, i.e.
  // the one report that answers "did this build what was asked for". Measured, forge's
  // whole scaffold result is 16 keys and 4,197 bytes, so the filter bought nothing.
  //
  // Asserted as a denylist rather than by naming the keys that must survive: an
  // allowlist test would pass again the day someone re-narrows the allowlist, which is
  // exactly the regression. What must hold is that filtering is subtractive and named.
  const source = await readFile(path.resolve(ROOT, 'scripts/scaffold.mjs'), 'utf8');
  assert.match(source, /FORGE_KEYS_REPLACED/u);
  // Either spelling of "start from the whole result": the bare `scaffoldResult`, or a
  // spread that then corrects one key by name. What must never come back is an object
  // built out of hand-picked keys.
  assert.match(source, /Object\.entries\((?:scaffoldResult\)|\{\s*\n\s*\.\.\.scaffoldResult,)/u,
    'forgeScaffold must be derived from every key forge returned');
  assert.doesNotMatch(source, /dependencies: scaffoldResult\.dependencies/u,
    'a hand-picked allowlist is the regression this test exists for');
  // The one key that is corrected rather than forwarded, and the reason it has to be:
  // forge's restart accounting reads a placeholder marker no page this flow writes
  // carries, so it reported all fourteen generated pass-throughs as work to restore.
  assert.match(source, /restarted: await restartCost\(scaffoldResult\.restarted, \{ appRoot \}\)/u);

  // And the half that does not depend on forge speaking at all: prompt-scope pruning is
  // read off `industry/scope-pruning.json`, which is on disk whether or not forge
  // mentions it. A real run lost `care-pledge-list` to pruning with every gate green,
  // because `routes` and `coverage` compare the pruned contract against itself.
  assert.match(source, /scope-pruning\.json/u);
  assert.match(source, /promptScopePruned/u);
  // The way back has to be a command this CLI can type: forge is vendored here, not on
  // PATH, so a report naming `forge restore` names a way back nobody can walk.
  assert.match(source, /`nocode restore/u, 'the report must name the way back');
  assert.doesNotMatch(source, /`forge restore/u, 'and name it as this CLI spells it');
});

test('the app opens on the surface the pack calls primary, not on whichever View sorted first', async () => {
  // Every one of the 416 packs ships a `visual-recommendation.json`, `scaffold` copies it
  // into `industry/`, and this skill had never opened it. The structured half of it is
  // `viewPresentation[].role` — measured over 3394 entries, `contextual` 47%, `primary`
  // 26%, `supporting` 16%, so it is a hierarchy vocabulary, not a layout one.
  //
  // What it buys first, measured: **106 of 414 packs name a `primary` view that is not
  // their first view**, and `/` redirected to `views[0]`. A quarter of every product built
  // from this corpus opened on a page nobody chose — `tob/agriculture-inspection` on its
  // command centre when the pack says the inspection calendar is primary. The other 74%
  // were right by coincidence of ordering.
  const { mkdir, readFile, writeFile } = await import('node:fs/promises');
  const { renderApp } = await import('../scripts/render-app.mjs');
  const root = await scratchDir('nocode-role-');
  await mkdir(path.join(root, 'client/src'), { recursive: true });
  await mkdir(path.join(root, 'industry'), { recursive: true });
  const view = (id, title) => ({
    id, path: `/${id}`, title, archetype: 'Dashboard',
    columns: [], entities: [], actions: [], stateField: null, regions: [],
  });
  const contract = {
    id: 't', name: 'T', subtitle: null, locale: 'zh-CN', entities: [], stateMachines: [],
    actions: [], queries: [], roles: [], navigation: [],
    views: [view('sorted-first', '排序第一'), view('pack-primary', '包说的主页面')],
  };
  await writeFile(path.join(root, 'client/src/contract.ts'),
    `export const CONTRACT: AppContract = ${JSON.stringify(contract, null, 2)} as const;\n`);
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({ audience: 'tob' }));
  await writeFile(path.join(root, 'industry/visual-recommendation.json'), JSON.stringify({
    viewPresentation: [
      { viewId: 'sorted-first', role: 'supporting' },
      { viewId: 'pack-primary', role: 'primary' },
    ],
  }));

  const rendered = await renderApp(root, {});
  assert.equal(rendered.landsOn, 'pack-primary', 'the redirect follows the pack, not the sort order');
  const app = await readFile(path.join(root, 'client/src/App.tsx'), 'utf8');
  assert.match(app, /<Redirect to="\/pack-primary" \/>/u);

  // And it degrades to the old behaviour rather than to a broken route: a pack that names
  // no primary, or names one prompt-scope pruning removed, must still redirect somewhere
  // that exists.
  await writeFile(path.join(root, 'industry/visual-recommendation.json'), JSON.stringify({
    viewPresentation: [{ viewId: 'a-view-that-was-pruned', role: 'primary' }],
  }));
  await renderApp(root, {});
  const fallback = await readFile(path.join(root, 'client/src/App.tsx'), 'utf8');
  assert.match(fallback, /<Redirect to="\/sorted-first" \/>/u, 'an unrouted primary falls back');
});

test('a hand-written View page survives the next render, and only that page forks', async () => {
  // The directory was `rm -rf`'d and regenerated every render, so an edit to one page was
  // not overwritten, it was deleted — and the only other way to change how a page looks is
  // its structure, which draws every View of that kind (forty of them on a measured
  // 62-View console). "Cannot change one page" or "cannot change only one page" were the
  // two options, and neither is one.
  //
  // The unit is what makes this safe. A customised View page forks one route; the general
  // "keep any structure that differs" rule forks the renderer forty routes share, silently.
  // Same mechanism, smaller blast radius, and the run names what forked.
  const { mkdir, readFile: read, writeFile, rm } = await import('node:fs/promises');
  const os = await import('node:os');
  const { renderApp } = await import('../scripts/render-app.mjs');
  const root = await scratchDir('nocode-authored-');
  await rm(root, { recursive: true, force: true });
  await mkdir(path.join(root, 'client/src/pages'), { recursive: true });
  await mkdir(path.join(root, 'industry'), { recursive: true });
  const view = (id, title) => ({
    id, path: `/${id}`, title, archetype: 'EntityList',
    columns: [], entities: [], actions: [], stateField: null, regions: [],
  });
  const contract = {
    id: 't', name: 'T', subtitle: null, locale: 'zh-CN', entities: [], stateMachines: [],
    actions: [], queries: [], roles: [], navigation: [],
    views: [view('mine', '我的'), view('theirs', '别的')],
  };
  await writeFile(path.join(root, 'client/src/contract.ts'),
    `export const CONTRACT: AppContract = ${JSON.stringify(contract, null, 2)} as const;\n`);
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({ audience: 'tob' }));

  const first = await renderApp(root, {});
  assert.equal(first.authoredPages, undefined, 'a fresh render reports no fork');

  const pages = path.join(root, 'client/src/pages/views');
  const authored = '// mine\nexport default function MineView() { return null; }\n';
  await writeFile(path.join(pages, 'mine.tsx'), authored);
  const second = await renderApp(root, {});
  assert.deepEqual(second.authoredPages?.views, ['mine'], 'the fork is named, never silent');
  assert.equal(await read(path.join(pages, 'mine.tsx'), 'utf8'), authored, 'and kept verbatim');
  assert.match(await read(path.join(pages, 'theirs.tsx'), 'utf8'), /Generated by dajgo-nocode/u,
    'while every other page still follows the renderer');

  // Compared against what this render would write, not against a marker: deleting the page
  // hands it back with no flag to remember to clear.
  await rm(path.join(pages, 'mine.tsx'));
  const third = await renderApp(root, {});
  assert.equal(third.authoredPages, undefined, 'deleting it returns the page to the compiler');
  assert.match(await read(path.join(pages, 'mine.tsx'), 'utf8'), /Generated by dajgo-nocode/u);

  // A forge placeholder is not an authored page, and this is the case the first cut of
  // this test could not see: it rendered twice from an empty directory, and `scaffold`
  // never does — `forge scaffold` writes one `data-forge-placeholder` stub per View first,
  // so on a real first render every page differs from what this render would write. The
  // rule kept all 62 of them and typecheck, library and coverage failed together. The
  // end-to-end run found it; this assertion is what would have.
  await writeFile(path.join(pages, 'theirs.tsx'),
    '// forge stub\nexport default function TheirsView() {\n'
    + '  return <div data-forge-placeholder="theirs" />;\n}\n');
  const fourth = await renderApp(root, {});
  assert.equal(fourth.authoredPages, undefined, 'a placeholder is what a render replaces');
  assert.match(await read(path.join(pages, 'theirs.tsx'), 'utf8'), /Generated by dajgo-nocode/u,
    'so it is written over, not preserved as a fork');

  // And a page whose View is gone from the contract goes with it — the wipe still does its
  // own job, which is why "kept" is scoped to Views that still exist.
  await writeFile(path.join(pages, 'ghost.tsx'), '// a View that no longer exists\n');
  await renderApp(root, {});
  assert.equal(await read(path.join(pages, 'ghost.tsx'), 'utf8').catch(() => null), null,
    'a page for a View the contract dropped is not kept alive by being different');
});

test('a hand-written SignIn page survives the next scaffold and takes over the route', async () => {
  // The compiler owns `components/structures/` and rewrites it wholesale, which is what
  // makes a template fix reach every app that re-scaffolds — and what erases an edit made
  // inside it. Measured before this existed: a line appended to `eval-sign-in.tsx` was gone
  // after the next render, while a file added under `pages/` survived. So the customisation
  // seam is a file the compiler never writes, not a licence to edit one it does: a general
  // "keep any structure that differs" rule buys editability at the price of a silent fork
  // that stops receiving fixes.
  const { mkdir, readFile: read, writeFile } = await import('node:fs/promises');
  const os = await import('node:os');
  const { renderApp } = await import('../scripts/render-app.mjs');
  const root = await scratchDir('nocode-signin-');
  await mkdir(path.join(root, 'client/src/pages'), { recursive: true });
  await mkdir(path.join(root, 'industry'), { recursive: true });
  const contract = {
    id: 't', name: 'T', subtitle: null, locale: 'zh-CN', entities: [], stateMachines: [],
    actions: [], queries: [], roles: [], navigation: [],
    views: [{
      id: 'home', path: '/home', title: '首页', archetype: 'Dashboard',
      columns: [], entities: [], actions: [], stateField: null, regions: [],
    }],
  };
  await writeFile(path.join(root, 'client/src/contract.ts'),
    `export const CONTRACT: AppContract = ${JSON.stringify(contract, null, 2)} as const;\n`);
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({ audience: 'tob' }));

  const plain = await renderApp(root, {});
  assert.equal(plain.signIn, undefined, 'with no override the built-in surface is routed');
  assert.match(await read(path.join(root, 'client/src/App.tsx'), 'utf8'), /EvalSignIn/u);

  const authored = '// mine\nexport default function SignIn() { return null; }\n';
  await writeFile(path.join(root, 'client/src/pages/SignIn.tsx'), authored);
  const overridden = await renderApp(root, {});
  assert.equal(overridden.signIn, 'client/src/pages/SignIn.tsx', 'and the override is reported');
  const app = await read(path.join(root, 'client/src/App.tsx'), 'utf8');
  assert.match(app, /import SignIn from '@\/pages\/SignIn'/u, 'the route points at it');
  assert.doesNotMatch(app, /EvalSignIn/u, 'and the built-in one is no longer imported');
  assert.equal(await read(path.join(root, 'client/src/pages/SignIn.tsx'), 'utf8'), authored,
    'and the file itself is untouched by the render that routed to it');
});

test('the sign-in surface refuses to render a form the server will not enforce', async () => {
  // Written because a real integration hand-authored this layer and got the one fact
  // wrong that is not visible from where it was working: `MANUS_TEST_PERSONAS` is what
  // makes the server *ignore* an untrusted persona header, and the run set it in the
  // app's own `start` script to make its sessionStorage-stored role take effect in
  // production — turning role enforcement off to make role selection work.
  //
  // The property this asserts is the one a hand-written page cannot know to have: when
  // the server has not enabled personas, there is no form at all. A chooser the server
  // will ignore is an inert control in the place where looking like it works is worst.
  const raw = await readFile(
    path.resolve(ROOT, 'template-fragment/structures/eval-sign-in.tsx'), 'utf8',
  );
  const code = raw.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');

  assert.match(code, /personas\.length === 0/u, 'the empty-persona case is handled first');
  assert.match(code, /data-eval-signin="unavailable"/u, 'and it renders a refusal, not a form');
  assert.match(code, /switchTo\(/u, 'entering binds through the actor, not through storage');
  assert.doesNotMatch(code, /sessionStorage|localStorage/u,
    'the role is never client state: the server is what scopes the records');
  // 「不收它对不上的凭据」——这条一直是对的,而它现在有了另一半:服务端**能**对了。
  //
  // 原先这里禁的是 `type="password"` 本身,理由是「收一个没人校验的口令」。那条理由被
  // `evalAccess` 取消了:载荷声明了评测账号时,`router.ts` 的 `evalSignIn` 在服务端对标识
  // 和口令,口令一步都不到浏览器(`projectContract` 是白名单,这个键不在上面)。改这条断言
  // 是有意的,不是让路:一份交付被判「指定评测账号无法按要求登录」,而 PRD 把标识和密码
  // 印在表里就是让人照着输的。
  //
  // 所以判据从「有没有口令框」换成「口令框在不在那条服务端校验的分支后面」——两条都要:
  // 框子必须由 `credentials` 守着(没声明账号的产品一个字段都不多),提交必须走那个 mutation。
  const passwordField = /type="password"|type='password'/u;
  if (passwordField.test(code)) {
    // 读绑定,不钉那一行的写法。这条断言因为钉写法红过一次:同一个判断后来长出了第二个
    // 析取项(`gatedRoles`),行为一个字没变,而「口令框由服务端的答复守着」这件事仍然成立。
    // 要的是这件事本身 —— `credentials` 从 `gate.credentials` 来,而不是从页面自己的常量来。
    const binding = /const credentials = ([\s\S]*?);\n/u.exec(code)?.[1] ?? '';
    assert.match(binding, /gate\.credentials/u,
      '口令框只能出现在服务端声明了评测账号的产品上');
    assert.doesNotMatch(binding, /^\s*(?:true|false)\s*$/u,
      '写死的判断不是判断');
    assert.match(code, /\{credentials && \(/u, '而且必须由那个判断守着');
    assert.match(code, /trpc\.manusDomain\.evalSignIn\.useMutation\(\)/u,
      '校验必须在服务端做;页面自己比对口令就是那条被禁掉的东西');
    assert.doesNotMatch(code, /passcode\s*===|password\s*===/u,
      '页面里不许有任何一处把口令和别的东西比一比');
    // 而且仍然要说清它不是认证——换的是那句话的内容,不是有没有那句话。
    assert.match(code, /credentialNotice:/u, '要口令的门也要在页面上说清它不是账号体系');
  }
  assert.doesNotMatch(code, /MANUS_TEST_PERSONAS/u,
    'and never touches the switch that decides whether personas are enforced at all');
  // And it says so on the page, in the product's own language, rather than only in a
  // comment nobody evaluating the product will read.
  assert.match(code, /notice:/u, 'the page states that it is a demo selector, not a sign-in');

  // And the part that must survive a redesign is importable, not a paragraph.
  //
  // `RoleSwitcher` states the same rule in prose ("replace the whole control … these are
  // the parts that must survive") and a real integration replaced it and kept none of
  // them. A hook carries the two facts a custom surface cannot afford to lose; a comment
  // carries them only to whoever reads it first.
  assert.match(code, /export function useSignInGate/u, 'the gate is importable on its own');
  assert.match(code, /available:\s*personas\.length > 0/u,
    'and it names the refusal, so a custom surface cannot forget to check it');
  assert.match(code, /enter:\s*\(personaId: string\) => switchTo\(personaId\)/u,
    'and binds through the actor, which is the half a hand-written page gets wrong');
  assert.match(code, /EvalSignInProps/u, 'cheap variation is props, not a fork');
});

test('precomputed/manifest.json exists after a fresh precompute and reports full type coverage', async () => {
  const { precompute } = await import('../scripts/precompute.mjs');
  // 写进一个自己的临时目录,不写真的 `precomputed/`。`precompute()` 开头是 `rm -rf` 整个输出
  // 目录再逐个写回,而 `npm test` 并行跑所有测试文件 —— 删目录的那几秒里,别的文件正在读同一个
  // 目录,读到的是空而不是错,于是报成「语料没读全:只看到 0 个」这种像是判据漂了的话。
  const manifest = await precompute({ root: await scratchDir('nocode-precompute-') });
  assert.ok(manifest.packsScanned > 0);
  assert.equal(manifest.curatedViewTypes + manifest.fallbackViewTypes, manifest.distinctViewTypes);
});

// `compose` is the one pass that turns the pack's prose into something a component can
// apply, and its whole safety property is the closed vocabulary: a key no renderer reads
// fails silently and looks exactly like the pass deciding not to act. Neither the
// vocabulary nor the validator had a test.
test('validateComposition accepts every declared key/value and rejects invented ones', async () => {
  const { validateComposition, COMPOSITION_KEYS } = await import('../scripts/compose.mjs');
  for (const [key, allowed] of Object.entries(COMPOSITION_KEYS)) {
    for (const value of allowed) {
      assert.deepEqual(
        validateComposition({ 'primary × List': { [key]: value } }), [],
        `${key}: "${value}" is declared in COMPOSITION_KEYS and must validate`,
      );
    }
    assert.equal(
      validateComposition({ 'primary × List': { [key]: '__not-a-value__' } }).length, 1,
      `${key} accepted a value outside its own vocabulary`,
    );
  }
  assert.equal(
    validateComposition({ 'primary × List': { __invented__: 'x' } }).length, 1,
    'a setting no component reads was accepted',
  );
});

// The renderer half of the same contract. `grouping` was added to the vocabulary and to
// EntityListView together; a key that validates but that no structure consumes is the
// silent failure the vocabulary exists to prevent, so this asserts the consumer exists
// rather than trusting that the two were changed in the same commit.
test('every composition key is read by at least one structure component', async () => {
  const { COMPOSITION_KEYS } = await import('../scripts/compose.mjs');
  const dir = path.join(ROOT, 'template-fragment/structures');
  const { readdir } = await import('node:fs/promises');
  const sources = await Promise.all(
    (await readdir(dir))
      .filter(file => file.endsWith('.tsx') || file.endsWith('.ts'))
      .map(file => readFile(path.join(dir, file), 'utf8')),
  );
  const joined = sources.join('\n');
  for (const key of Object.keys(COMPOSITION_KEYS)) {
    assert.match(
      joined, new RegExp(`composition\\.${key}\\b`),
      `no structure component reads composition.${key} — it would validate and do nothing`,
    );
  }
});

// The generated registry's TypeScript type has to carry every key the validator accepts,
// or `nocode compose` writes a COMPOSITION the app cannot compile against.
test('view-registry ViewComposition type declares every composition key', async () => {
  const { COMPOSITION_KEYS } = await import('../scripts/compose.mjs');
  const renderApp = await readFile(path.join(ROOT, 'scripts/render-app.mjs'), 'utf8');
  const declaration = renderApp.match(/export type ViewComposition = \{[\s\S]*?\};/u);
  assert.ok(declaration, 'render-app.mjs no longer emits a ViewComposition type');
  for (const [key, allowed] of Object.entries(COMPOSITION_KEYS)) {
    assert.match(declaration[0], new RegExp(`${key}\\?:`), `ViewComposition is missing ${key}`);
    for (const value of allowed) {
      assert.match(
        declaration[0], new RegExp(`'${value}'`),
        `ViewComposition's ${key} is missing the value "${value}"`,
      );
    }
  }
});

// ---------------------------------------------------------------------------
// The three kinds added after the full-corpus audit, and the shared rules that
// came with them. Every one of these guards a rule the audit counts, so a
// regression here shows up twice: as a failing test and as a finding coming back.
// ---------------------------------------------------------------------------

test('canonicalKindFor still answers with a declared canonical kind for every input, including the three new ones', async () => {
  const { canonicalKindFor, isCanonicalKind, CANONICAL_KINDS } = await import('../scripts/archetype-map.mjs');
  assert.ok(CANONICAL_KINDS.includes('Chart'));
  assert.ok(CANONICAL_KINDS.includes('Gallery'));
  assert.ok(CANONICAL_KINDS.includes('Attachments'));
  const contract = {
    entities: [{
      name: 'Item',
      fields: [
        { name: 'title', type: 'text' },
        { name: 'photo', type: 'image' },
        { name: 'spec', type: 'file' },
        { name: 'due', type: 'date' },
      ],
    }],
    stateMachines: [],
  };
  const cases = [
    { archetype: 'ChartView', entities: ['Item'] },
    { archetype: 'GalleryView', entities: ['Item'] },
    { archetype: 'FileManagerView', entities: ['Item'] },
    { archetype: 'SomeBrandNewViewTypeNobodyHasSeenYet', entities: ['Item'], columns: [], actions: [] },
    { archetype: 'GalleryView', entities: [] },
  ];
  for (const view of cases) {
    const kind = canonicalKindFor(view, contract);
    assert.ok(isCanonicalKind(kind), `no canonical kind for ${JSON.stringify(view)}`);
  }
});

test('an archetype states the intent and the contract decides whether it can be met', async () => {
  const { canonicalKindFor } = await import('../scripts/archetype-map.mjs');
  const withImage = { entities: [{ name: 'P', fields: [{ name: 'photo', type: 'image' }] }], stateMachines: [] };
  const plain = { entities: [{ name: 'P', fields: [{ name: 'title', type: 'text' }] }], stateMachines: [] };
  const withFile = { entities: [{ name: 'P', fields: [{ name: 'doc', type: 'file' }] }], stateMachines: [] };
  const withStates = {
    entities: [{ name: 'P', fields: [{ name: 'status', type: 'text' }] }],
    stateMachines: [{ entity: 'P', field: 'status', states: ['a', 'b'], transitions: [] }],
  };

  // Met: the kind the archetype asked for.
  assert.equal(canonicalKindFor({ archetype: 'GalleryView', entities: ['P'] }, withImage), 'Gallery');
  assert.equal(canonicalKindFor({ archetype: 'FileManagerView', entities: ['P'] }, withFile), 'Attachments');
  assert.equal(canonicalKindFor({ archetype: 'ChartView', entities: ['P'] }, withStates), 'Chart');

  // Unmet: the records surface, never an empty frame. A card grid over an entity with
  // no picture is worse than the table it replaced.
  assert.equal(canonicalKindFor({ archetype: 'GalleryView', entities: ['P'] }, plain), 'List');
  assert.equal(canonicalKindFor({ archetype: 'FileManagerView', entities: ['P'] }, plain), 'List');
  assert.equal(canonicalKindFor({ archetype: 'ChartView', entities: ['P'] }, plain), 'List');

  // No subject entity at all: there is nothing for a records surface to list.
  assert.equal(canonicalKindFor({ archetype: 'ChartView', entities: [] }, plain), 'Dashboard');

  // Asked without a contract — the precompute coverage scan has raw pack views and no
  // compiled contract — the intent is kept, because that report is about what the packs
  // ask for.
  assert.equal(canonicalKindFor({ archetype: 'GalleryView', entities: ['P'] }), 'Gallery');
});

test('every canonical kind has a ViewRenderer branch, a capability row and a place in the emitted union', async () => {
  const { CANONICAL_KINDS } = await import('../scripts/archetype-map.mjs');
  const { KIND_CAPABILITIES } = await import('../scripts/render-capabilities.mjs');
  const renderer = await readFile(
    path.join(ROOT, 'template-fragment/view-renderer/ViewRenderer.tsx'), 'utf8');
  const renderApp = await readFile(path.join(ROOT, 'scripts/render-app.mjs'), 'utf8');

  for (const kind of CANONICAL_KINDS) {
    assert.ok(
      KIND_CAPABILITIES[kind],
      `render-capabilities.mjs has no row for ${kind} — the audit would score it as a Dashboard`,
    );
    if (kind === 'Dashboard') continue; // the default branch
    assert.match(
      renderer, new RegExp(`case '${kind}':`),
      `ViewRenderer has no branch for ${kind}, so the registry can name a kind nothing draws`,
    );
  }
  // The union in the generated registry is built from CANONICAL_KINDS rather than
  // restated, so a new kind cannot typecheck-fail an app by being missing from it.
  assert.match(renderApp, /CANONICAL_KINDS\.map\(kind => `'\$\{kind\}'`\)/u);
});

test('the capability table cannot claim something its component does not do', async () => {
  const { KIND_CAPABILITIES } = await import('../scripts/render-capabilities.mjs');
  const read = async name => readFile(path.join(ROOT, 'template-fragment/structures', name), 'utf8');
  // Where each kind is actually drawn. Gallery/Attachments/Chart are compositions, so
  // they carry the files they compose — that is exactly why they inherit the plumbing.
  // `record-detail-dialog.tsx` is the record every one of these opens, and it is where
  // the lifecycle stepper and the entity's declared commands now live — a surface that
  // renders it inherits both. Listed per kind rather than globally, so a kind cannot
  // claim `transitions` by being in the same repository as a stepper: `Form` does not
  // compose the dialog and does not get its markers.
  const dialog = await read('record-detail-dialog.tsx');
  const listSurface = [await listSurfaceSource(), dialog].join('\n');
  const adapters = [await read('entity-view-adapters.tsx'), dialog].join('\n');
  const sources = {
    Map: [await read('geographic-map-view.tsx'), dialog].join('\n'),
    List: listSurface,
    Gallery: [listSurface, await read('catalog-views.tsx')].join('\n'),
    Attachments: [listSurface, await read('catalog-views.tsx')].join('\n'),
    Chart: [listSurface, await read('chart-view.tsx')].join('\n'),
    Detail: await read('entity-detail-view.tsx'),
    Board: adapters,
    Calendar: adapters,
    Timeline: adapters,
    Form: await read('entity-view-adapters.tsx'),
    // This table is the ToB half of Dashboard; `AUDIENCE_CAPABILITIES.toc` is the other
    // half and is guarded separately, against `toc-landing-view.tsx`. Composing the dialog
    // here is what lets the ToB row claim transitions and commands, and composing it *only*
    // here is what keeps the landing page's row honest.
    Dashboard: [await read('dashboard-view.tsx'), dialog].join('\n'),
  };
  // The mark each capability leaves in the source. A capability is a claim about what
  // the reader can see; this is the cheapest honest check that the claim was implemented
  // at all. It cannot prove the pixels — that is what the browser pass is for — but it
  // does stop the table drifting into fiction, which is the failure mode that would make
  // every number in the corpus report meaningless.
  const MARKERS = {
    customActions: /customActionsFor|customActions\.map/u,
    transitions: /LifecycleStepper|onMove=|transition\(/u,
    numericAlignment: /NUMERIC_CELL_CLASS/u,
    // Either the surface decides for itself that a field is a file, or it delegates to
    // `FieldValue`, which is the one place the anchor is actually written.
    attachments: /isFileField|<FieldValue/u,
    chart: /ChartContainer/u,
    cardGrid: /RecordCard|renderItem/u,
    cardSecondaryFields: /summaryFieldsFor/u,
    regions: /view\.regions/u,
    emptyState: /EmptyState/u,
    loadingState: /Loading(Rows|Lines)/u,
  };
  for (const [kind, capabilities] of Object.entries(KIND_CAPABILITIES)) {
    const source = sources[kind];
    assert.ok(source, `no source mapped for kind ${kind}`);
    for (const [capability, marker] of Object.entries(MARKERS)) {
      if (capabilities[capability] !== true) continue;
      assert.match(
        source, marker,
        `${kind} claims ${capability} but its component carries no sign of it`,
      );
    }
    if (capabilities.image && capabilities.image !== 'none') {
      assert.match(source, /RecordThumb/u, `${kind} claims image "${capabilities.image}" and renders none`);
    }
    if (capabilities.defaultProjection) {
      assert.match(source, /defaultProjection\(/u,
        `${kind} claims a default projection and its component never applies one`);
    }
  }
});

test('money and quantity columns are right-aligned on tabular figures, and their headers follow them', async () => {
  const { NUMERIC_CELL_CLASS, isNumericField, isMoneyField } = await import(
    '../template-fragment/structures/field-render.tsx').catch(() => ({}))
    ?? {};
  // The module is TSX and cannot be imported by node:test, so the rule is asserted
  // against the source it is written in — the same way every other renderer rule here is.
  const helpers = await readFile(path.join(ROOT, 'template-fragment/structures/field-render.tsx'), 'utf8');
  // Every file the list surface is now spread across, not just `entity-list-view.tsx`:
  // the table body moved to `record-table.tsx`, and a rule bound to a path fails when
  // the code moves and passes when it is deleted.
  const list = await listSurfaceSource();
  // Asserted as a composition rather than as a frozen string. The rule is three things
  // at once — align right, make the digits same-width, and use the pack's own `utility`
  // face to do it — and each part has its own failure mode, so each gets its own
  // assertion. A literal match passes for the wrong reason (any edit to the string is a
  // failure, including a correct one) and fails for the wrong reason too.
  const numericCell = /NUMERIC_CELL_CLASS = ([^;]+);/u.exec(helpers)?.[1] ?? '';
  // `text-end`，不是 `text-right`：数字列要靠的是阅读方向的末端。产品会以 `dir="rtl"`
  // 交付，物理右在那里是行首，整列数字会贴到标签那一边去。
  assert.match(numericCell, /'text-end/u,
    'a number column that is not aligned to the reading end cannot be compared down the column');
  assert.match(numericCell, /tabular-nums/u,
    'alignment without tabular figures still leaves 1,240.00 and 987.50 ragged');
  assert.match(numericCell, /UTILITY_FAMILY/u,
    'the pack compiles a monospace `utility` face for exactly this and the column ignored it');
  const system = await readFile(path.join(ROOT, 'template-fragment/structures/design-system.ts'), 'utf8');
  assert.match(system, /UTILITY_FAMILY = .*--business-font-utility/u,
    'UTILITY_FAMILY has to resolve to the pack token or the column is monospaced by luck');
  // 判据是「数字列走 NUMERIC_CELL_CLASS、它的表头走 text-right」,不是这两行怎么写。
  // 原先钉的是 `className={... : undefined}` 一整个字面量,于是标识列钉住左边缘那次改动
  // (两处都包进了 `cn(...)`) 把它打红了——而右对齐一个字节没动。这正是这条测试自己
  // 上面写的那句话:字面匹配会为了错误的理由通过,也会为了错误的理由失败。
  assert.match(list, /isNumericField\(field\.type\) \? NUMERIC_CELL_CLASS/u);
  assert.match(list, /isNumericField\(field\.type\) \? 'text-end'/u,
    'a column aligned to the reading end under a header aligned to its start reads as two different columns');
  void NUMERIC_CELL_CLASS; void isNumericField; void isMoneyField;
});

// ---------------------------------------------------------------------------
// The data-heavy surfaces: scannability, hierarchy, numbers, the third state,
// and what happens to any of it at 390px. Each test below pins one defect that
// was measured on a rendered page, in the file the fix lives in.
// ---------------------------------------------------------------------------

test('a free-text cell is capped inside the cell, and a number never is', async () => {
  const helpers = await readFile(path.join(ROOT, 'template-fragment/structures/field-render.tsx'), 'utf8');
  // Read from `record-table.tsx`: the table markup left `entity-list-view.tsx` when the
  // list was repaired, and this rule follows the cells it is about. `entity-list-view.tsx`
  // still owns the mutations, the grants and the dialogs — none of which is a cell.
  const list = await readFile(path.join(ROOT, 'template-fragment/structures/record-table.tsx'), 'utf8');
  // `TableCell` ships `whitespace-nowrap`, so one paragraph-shaped `text` field made its
  // own column that wide and, under `table-layout: auto`, every other column was squeezed
  // to its header to pay for it. The cap has to sit on a block *inside* the cell:
  // `max-width` on a `<td>` is undefined in CSS 2.1 and browsers do ignore it, so the same
  // class moved one element out would silently do nothing at all.
  assert.match(helpers, /export const TEXT_CELL_CLASS = 'block max-w-\[[\d.]+rem\] truncate'/u,
    'the cap needs `block` to apply and `truncate` for the reader to see that it did');
  assert.match(list, /<span className=\{TEXT_CELL_CLASS\}>/u);
  // And the numeric branch comes first, without it. An elided figure is not a shorter
  // figure, it is a wrong one — `1,284,5…` is worse than a wide column.
  //
  // Comments stripped before the ordering is read: both branches carry their reasoning
  // inline, and a window wide enough to step over eight lines of prose is wide enough to
  // step over a third branch wedged between them.
  const code = list.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');
  // 钉的是两件事实，不是那一串字面量：数值分支排在文本分支之前，且数字这条路上没有截断。
  //
  // 原先钉的是 `isNumericField(...) ? ( formatFieldValue(...) ) : ( <span TEXT_CELL_CLASS>`
  // 这一整串。数值单元格后来长出了行内编辑（`InlineNumber`，见 record-table.tsx），字面量
  // 就对不上了——而它要守的两件事一件都没破。按字面钉的守卫在这种时候只会说「文本不匹配」，
  // 于是下一个人要么读半天，要么把它删掉。
  const numericAt = code.indexOf('isNumericField(field.type) ?');
  const textAt = code.indexOf('<span className={TEXT_CELL_CLASS}>');
  assert.ok(numericAt > 0 && textAt > numericAt,
    'a number must reach the cell ahead of the text branch');
  const numericBranch = code.slice(numericAt, textAt);
  assert.doesNotMatch(numericBranch, /TEXT_CELL_CLASS/u,
    'an elided figure is not a shorter figure, it is a wrong one');
  assert.match(numericBranch, /formatFieldValue\(record\[field\.name\], \{ type: field\.type \}\)|<InlineNumber/u,
    'the number is either printed or made editable in place — both print it uncapped');
  // 行内编辑那条路也不能把数字塞进截断容器里。
  const inline = list.slice(list.indexOf('function InlineNumber'));
  assert.doesNotMatch(inline.slice(0, inline.indexOf('export function RecordTable')), /TEXT_CELL_CLASS/u);
});

test('the first cell of a row is the record\'s name and is weighted like it', async () => {
  const list = await readFile(path.join(ROOT, 'template-fragment/structures/record-table.tsx'), 'utf8');
  // At one weight a seven-column row is seven equal things and the eye has nowhere to
  // start. The cap this button carried before was `max-w-full`, which inside a
  // shrink-to-fit cell resolves against a used width the content itself set — a
  // percentage of yourself is not a limit, and it truncated nothing in any column.
  // Comments stripped first: the reasoning above this button is six lines long and would
  // otherwise have to be counted into the window between the marker and the class it is
  // being asserted about.
  //
  // Asserted in two halves, because the classes are no longer written at the button: the
  // marker has to reach `RECORD_LINK`, and `RECORD_LINK` has to still be the cap and the
  // weight. Pinning the literal spelling here would have failed the moment the row's
  // anchor started sharing one definition with the card's and the file row's — which is
  // the outcome this rule wants, not a regression.
  const code = list.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');
  assert.match(
    code,
    /data-record-detail-target="true"[\s\S]{0,200}?className=\{RECORD_LINK\}/u,
    'the record\'s own name is the row\'s anchor and is drawn by the shared link token');
  const { vocabulary } = await visualFoundation();
  assert.match(vocabulary.RECORD_LINK, /(?:^|\s)block(?:\s|$)/u,
    'the cap applies to the button\'s own box, not to a line of inline text');
  assert.match(vocabulary.RECORD_LINK, /max-w-\[[\d.]+rem\]/u, 'bounded by a real length');
  assert.match(vocabulary.RECORD_LINK, /(?:^|\s)truncate(?:\s|$)/u, 'and visibly so');
  assert.match(vocabulary.RECORD_LINK, /(?:^|\s)font-medium(?:\s|$)/u,
    'heavier than the details of the record it names');
  // `max-w-full` is not a cap here and must not come back.
  assert.doesNotMatch(code, /max-w-full truncate rounded-md/u);
  assert.doesNotMatch(vocabulary.RECORD_LINK, /max-w-full/u);
});

test('a list heading says how many rows are under it without changing its own text', async () => {
  const list = await readFile(path.join(ROOT, 'template-fragment/structures/entity-list-view.tsx'), 'utf8');
  // A sibling of the `<h1>`, never a child of it: the heading's text is compared against
  // the View's declared title, and a count folded inside would put every List page's
  // heading at odds with the contract that named it.
  // Asserted as containment rather than adjacency. The heading has two spellings now — an
  // `<h1>` when this component *is* the page and an `<h2>` naming the entity when it is a
  // section of somebody else's (`embedded`, which is how `ChartView` puts the records under
  // its chart without shipping a second `<h1>` and a second `data-view-id`) — and a regex
  // pinned to what followed `</h1>` failed on the ternary while the rule it was protecting
  // still held. What must never be true is the count sitting *inside* a heading element.
  // Real elements only: this file's own prose writes `` `<h1>` `` while explaining the
  // rule, and a scan for the bare string reads those as unclosed tags.
  for (const element of list.matchAll(/<h([12])\s+className[\s\S]*?<\/h\1>/gu)) {
    assert.ok(!element[0].includes('COPY.count'),
      'the count belongs beside the heading, not inside it');
  }
  assert.ok(/<h1\s+className/u.test(list) && /<h2\s+className/u.test(list),
    'both heading spellings are present, so the scan above is checking something');
  assert.match(list, /<\/h1>\s*(?:\)\})?\s*(\{\/\*[\s\S]*?\*\/\}\s*)?\{!isPending && records\.length > 0 && \(/u,
    'and immediately after it, so the two read as one head');
  // `COPY.count(records.length)` and not the bare number: two branches added this fact,
  // one as a raw figure in a chip and one as localized copy beside the heading, and the
  // merged element is the chip carrying the copy — 「共 128 条」 says what 128 is.
  assert.match(list, /rounded-full[^"]*tabular-nums[^"]*">\s*\{COPY\.count\(records\.length\)\}/u,
    'a count is a number, lines up like one, and says what it counts');
});

test('a gallery\'s empty state names the create control the surface already has', async () => {
  const cards = await readFile(path.join(ROOT, 'template-fragment/structures/record-cards.tsx'), 'utf8');
  // Both arms of this ternary read `undefined`, so a card grid's empty state stayed silent
  // about the create button standing directly above it while the table's — same
  // permission, same component — named it. A conditional whose branches agree is a
  // permission check that was written and then connected to nothing.
  assert.doesNotMatch(cards, /canCreate \? undefined : undefined/u);
  // `&& !filtered`: the create control is the answer to "nothing exists yet" and not to
  // "your search matched nothing", where the record the reader is looking for probably
  // does exist and creating a second one is the wrong door. The header's own button is
  // still there either way.
  assert.match(cards, /actionLabel=\{canCreate && !filtered \? COPY\.create : undefined\}/u);
  assert.match(cards, /create: pick\(\{[^}]*zh: '新建'[^}]*en: 'New'/u,
    'the label is the product\'s own word for it, not an English constant');
});

test('a skeleton is the shape of the thing it stands in for', async () => {
  const cards = await readFile(path.join(ROOT, 'template-fragment/structures/record-cards.tsx'), 'utf8');
  // Both layouts drew the same three grey lines in a box, so a gallery whose cards are
  // two-thirds photograph reflowed the instant the first record landed. A skeleton that is
  // a different height from its record is failing at the one job a skeleton has.
  //
  // Asserted against the loading branch alone, cut out of the file first. `RecordCards`
  // branches on `layout` twice — once for the skeletons and once for the records — and a
  // check run over the whole file passes on the records branch while the skeleton draws
  // one shape for both layouts, which is the exact defect being pinned here.
  const skeleton = cards.slice(cards.indexOf('if (isPending)'), cards.indexOf('if (records.length === 0)'));
  assert.ok(skeleton.length > 0 && skeleton.length < cards.length, 'could not isolate the loading branch');
  assert.match(skeleton, /=> \(layout === 'files'/u,
    'a file row and a photo card are different heights and need different skeletons');
  assert.match(skeleton, /\{props\.imageField && <Skeleton className="aspect-\[4\/3\] w-full rounded-md" \/>\}/u,
    'the image block is drawn only where the entity declares a picture field');
  assert.match(skeleton, /<Skeleton className="size-10 shrink-0 rounded-md" \/>/u,
    'a file row is an icon beside two lines, not a card');
});

test('a card marks the declared columns it draws outside its summary rows', async () => {
  const cards = await fragment('record-cards.tsx');
  // `data-field-name` is how browser QA reads a surface's projection, and a card is the
  // one record layout with no `th` and no `dt` over the two fields it makes largest.
  // Measured on a delivered coffee product, `/bean-catalog` carried four markers per card
  // — heroImage, origin, process, roastLevel — while the card's own 24pt title read
  // 咖啡豆1号, the value of the declared `name` column. The observation reported
  // `bean-catalog did not render declared field name` across four galleries whose cards
  // were showing exactly that value, because pixels are not what the check reads.
  assert.match(cards, /\{\.\.\.columnMarker\(declaredColumns, primaryField\)\}[\s\S]{0,120}?onClick=\{\(\) => onOpen\(record\)\}/u,
    'the card title carries the primary field\'s marker');
  assert.equal(
    (cards.match(/\{\.\.\.columnMarker\(declaredColumns, primaryField\)\}/gu) ?? []).length, 2,
    'both record layouts in this file draw a title — the file row needs it too',
  );
  // Both halves of one rule. A declared field the card draws must carry the marker, and a
  // field outside the projection must not: the same attribute that reports a missing
  // column reports an invented one (`unexpectedProjectionFields`), so an unconditional
  // marker would trade one failure for the other on every View whose primary field the
  // projection leaves out.
  assert.match(cards, /const name = typeof field === 'string' \? field : field\?\.name;\s*\n\s*return name && declaredColumns\?\.has\(name\)\s*\n?\s*\? \{ 'data-field-name': name \}\s*\n?\s*: \{\};/u,
    'the marker is gated on the declared projection in both directions');
});

test('a card draws its photograph instead of spelling it', async () => {
  const cards = await fragment('record-cards.tsx');
  const list = await fragment('entity-list-view.tsx');
  // The card leads with the picture, so the declared image column is *rendered* by that
  // picture. It used to be rendered twice: once as the photograph and once as a summary
  // row, where `FieldValue` turns an `image` into its own URL. Every card of the delivered
  // catalogue read `主图 https://images.unsplash.com/photo-1447933601403-…` directly under
  // the photograph that URL points at — the shape the collector's own note on
  // `carriesValue` calls the one nobody wants on a page.
  assert.match(cards, /<ImageColumn field=\{declaredColumns\?\.has\(imageField\) \? imageField : null\}/u,
    'the picture is marked as its column only when the projection declares it');
  assert.equal((cards.match(/<ImageColumn/gu) ?? []).length, 2,
    'the file row leads with the same picture and needs the same answer');
  assert.match(cards, /'data-field-name': field, 'data-field-value': field/u,
    'a photograph that failed to load still binds its column — `carriesValue` cannot see it');
  assert.match(list, /const cardExcluded = new Set\(\[\s*\n\s*primaryField\?\.name \?\? '',\s*\n\s*imageField \?\? '',/u,
    'the image field is not also a summary row');
});

test('a card renders every column its View declares, not the first four', async () => {
  const list = await fragment('entity-list-view.tsx');
  // Browser QA holds an EntityList to its declared columns in both directions, so a card
  // that silently dropped the fifth and sixth failed exactly as loudly as one that
  // invented a seventh. On a seven-column catalogue — less the title and the photograph,
  // which the card draws itself — `price` and `listingState` fell off the end of the
  // slice, and the observation read `bean-catalog did not render declared field price`
  // beside `…field listingstate`, while the three galleries declaring five columns fit
  // under the cap and reported neither. That arithmetic is the whole defect.
  assert.doesNotMatch(list, /columnFields\.filter\(field => !cardExcluded\.has\(field\.name\)\)\.slice\(/u,
    'a View that declares its columns has already decided how many a card shows');
  assert.match(list,
    /const declaredCardSummary = \(declaredSummaryFields\(view, entity\) \?\? \[\]\)\s*\n\s*\.filter\(field => !cardExcluded\.has\(field\.name\)\);/u,
    'the card no longer reads the declared projection, or reads it through something else');
  // Which is two keys, not one, and that is the half of this rule that was missing rather
  // than wrong. `columns` was the only declaration the card ever read; `summaryFields` —
  // 2,936 Views across 218 packs, 9,988 field names, disjoint from `columns` in every one
  // of them — reached `final-app-definition.json` and stopped there, because the contract
  // projection's allowlist never named it. So the corpus's largest body of declared
  // summary fields was replaced by `summaryFieldsFor`'s ranking on every card, board,
  // agenda row and dashboard row that drew it.
  //
  // Asserted on the resolver rather than at each of the four call sites: the rule is one
  // function now, and a call site that stops reading it fails the assertions above.
  const fields = await fragment('field-render.tsx');
  assert.match(fields,
    /const declared = view\.columns\?\.length \? view\.columns\s*\n\s*: view\.summaryFields\?\.length \? view\.summaryFields/u,
    'declaredSummaryFields no longer reads both declaration keys, or reads them in the wrong order');
  // `null` when neither key is declared, `[]` when one is and resolves to nothing. The
  // callers branch on that difference — `?? summaryFieldsFor(...)` only fires for the
  // first — so collapsing the two would silently re-rank a View whose declared names are
  // wrong, which is the contract defect this is supposed to leave visible.
  assert.match(fields, /if \(!declared\) return null;/u,
    'declaredSummaryFields collapsed "declared nothing" into "declared names that resolve to nothing"');
  // The cap is not gone, it moved to the branch it belongs to: `summaryFieldsFor` ranks
  // fields out of the whole entity for a View that declared none, where an unbounded card
  // would print every column a schema happens to carry.
  assert.match(list, /const fallbackSummaryLimit = layout === 'files' \? 2 : 4;/u);
  // `unfilledFieldNames` joined `cardExcluded` here rather than replacing it: a ranking that
  // has to reach past the title and the photograph lands on whatever is left, and on a
  // three-field entity that is the one field nothing filled. See
  // file-column-when-filled.test.mjs — the row it printed is a column to the judge probe.
  assert.match(list,
    /summaryFieldsFor\(fields, \{[\s\S]{0,200}exclude: \[\.\.\.cardExcluded, \.\.\.unfilledFieldNames\][\s\S]{0,80}limit: fallbackSummaryLimit/u);
  // And the marker set is the projection itself, not the summary: the title and the
  // photograph are declared columns drawn outside those rows.
  assert.match(list, /const declaredColumns = new Set\(columnFields\.map\(field => field\.name\)\);/u);
  assert.match(list, /declaredColumns=\{declaredColumns\}/u);
});

test('a card\'s secondary values truncate against something', async () => {
  const cards = await readFile(path.join(ROOT, 'template-fragment/structures/record-cards.tsx'), 'utf8');
  // `truncate` sets `overflow: hidden`, and a flex item whose overflow is not `visible`
  // has an automatic minimum size of zero — so the value truncates against the row rather
  // than growing it, and the `min-w-0` this rule used to spell alongside it is redundant
  // (measured either way, the document does not scroll).
  //
  // What is not optional is that the bound covers every value. This rule was first written
  // holding that a number keeps its full width; a 390-wide audit then found a long id in a
  // numeric column growing its card while a name beside it clipped, which is one field row
  // behaving two ways. So the bound sits outside the ternary, and what the numeric branch
  // still carries is the alignment — right-aligned tabular figures, not a licence to size
  // the row. The table is the other surface and keeps the older answer: see
  // TEXT_CELL_CLASS, where a cap is never applied to a figure at all.
  //
  // 钉的是机制而不是那一版的写法。原来这里逐字钉着一个模板字符串
  // (``truncate ${isNumericField(...) ? NUMERIC_CELL_CLASS : 'text-end'}``),于是这一行
  // 再也加不进第三个条件 —— 而它需要加一个:钱要在卡片上比它旁边的日期大一号,这条规则
  // 看板卡片(`entity-view-adapters.tsx` 的 `BoardView`)写了很久,画廊卡片走的是这个函数,
  // 一直没接上。改成拆开来问三件事:边界在三元之外(所以两个分支都有),数字分支只带对齐,
  // 以及钱在这里也被提上来 —— 最后一条把「同一条规则接了两个面里的一个」钉住。
  const summaryValue = cards.match(
    /<dd\n\s+data-field-value=\{field\.name\}\n([\s\S]{0,600}?)\n\s+>/u,
  )?.[1];
  assert.ok(summaryValue, 'the card summary value is no longer a `dd` marked with its field');
  assert.match(summaryValue, /(?:^|[\s(])'truncate'/mu,
    'the card summary value is bounded inside a branch, or not at all');
  assert.doesNotMatch(summaryValue, /\?[^:]*truncate|:\s*'[^']*truncate/u,
    'the bound sits inside the ternary again, so one branch of it grows the card');
  assert.match(summaryValue, /isNumericField\(field\.type\)\s*\?\s*NUMERIC_CELL_CLASS\s*:/u,
    'the numeric branch no longer carries the alignment that is its whole reason to exist');
  const board = await readFile(path.join(ROOT, 'template-fragment/structures/entity-view-adapters.tsx'), 'utf8');
  for (const [surface, source] of [['the gallery card', summaryValue], ['the board card', board]]) {
    assert.match(source, /isMoneyField\(field\.type\) && '[^']*font-semibold/u,
      `${surface} draws the amount at the same weight as the date beside it`);
  }
  const fieldRender = await readFile(path.join(ROOT, 'template-fragment/structures/field-render.tsx'), 'utf8');
  assert.match(fieldRender, /NUMERIC_CELL_CLASS = 'text-end tabular-nums/u,
    'the numeric branch no longer carries the alignment that is its whole reason to exist');
  // Two lines on a card title, then an ellipsis: `auto-fill` rows are only a grid while
  // the cards in a row agree on height, and one six-word product name leaves a band of
  // empty border beside every neighbour.
  //
  // Asserted through the shared token, and then on the token itself, because the clamp is
  // exactly the kind of rule that survives as text while dying as behaviour:
  // tailwind-merge does not group `truncate` with `line-clamp-*`, so a card title composed
  // as `cn(RECORD_LINK, 'line-clamp-2')` keeps `truncate`'s `whitespace-nowrap`, renders on
  // one line, and reads as fixed in every diff anyone would look at.
  assert.match(cards, /className=\{cn\(RECORD_LINK_CLAMP, '[^']*'\)\}/u,
    'the card title is drawn by the two-line variant of the shared link');
  const { vocabulary } = await visualFoundation();
  assert.match(vocabulary.RECORD_LINK_CLAMP, /(?:^|\s)line-clamp-2(?:\s|$)/u);
  assert.doesNotMatch(vocabulary.RECORD_LINK_CLAMP, /(?:^|\s)(?:truncate|whitespace-nowrap)(?:\s|$)/u,
    'nothing that forces one line may ride along with the clamp');
});

test('no surface says "there is nothing" while it is still asking', async () => {
  const read = name => readFile(path.join(ROOT, 'template-fragment/structures', name), 'utf8');
  const strip = raw => raw.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');
  // One line of omission, and it appeared independently on six surfaces: `records` is `[]`
  // before the first response lands, so an empty state written as
  // `records.length === 0 && <EmptyState/>` fires for the whole length of the request.
  // "Nothing exists" and "not here yet" are opposite facts that a reader acts on
  // differently — one is a reason to create a record, the other a reason to wait.
  //
  // Checked per function rather than per line, because the guard is sometimes the `if
  // (isPending) return` twenty lines up and sometimes the `!isPending &&` immediately
  // beside it, and both are the same rule kept.
  for (const file of [
    'entity-list-view.tsx', 'entity-view-adapters.tsx', 'record-cards.tsx',
    'chart-view.tsx', 'dashboard-view.tsx', 'entity-detail-view.tsx',
  ]) {
    const source = strip(await read(file));
    for (const match of source.matchAll(/<EmptyState/gu)) {
      const before = source.slice(0, match.index);
      const scope = Math.max(before.lastIndexOf('export function '), before.lastIndexOf('\nfunction '));
      assert.match(source.slice(Math.max(scope, 0), match.index), /isPending/u,
        `${file} renders an empty state in a function that never reads isPending`);
    }
    // And the guard on the common shape, checked in the expression itself: an inline
    // `{records.length === 0 && <EmptyState/>}` is the exact line this went wrong on six
    // times, and the surrounding function reading `isPending` somewhere else would not
    // save it. The early-return forms (`if (isPending) return …` above
    // `if (records.length === 0) return …`) are ordered rather than conjoined and are
    // covered by the scope check above.
    for (const match of source.matchAll(/\{[^{}\n]*?\.length === 0 &&/gu)) {
      assert.match(match[0], /^\{(?:!failed && )?!isPending && /u,
        `${file} has an inline empty state that fires while the request is in flight: ${match[0]}`);
    }
    // The fourth state, guarded the same way and for the same reason. `data ?? []` makes a
    // *failed* request arrive as a zero-length array, so an empty state guarded only on
    // `isPending` still says 「还没有…」 over a request that never came back — the defect
    // load-failure.tsx was written for, and which no surface here was reading `isError` to
    // catch. Where a file draws LoadFailure, its inline empty states must stand aside for it.
    if (/<LoadFailure/u.test(source)) {
      for (const match of source.matchAll(/\{[^{}\n]*?\.length === 0 &&/gu)) {
        assert.match(match[0], /^\{!failed && /u,
          `${file} draws LoadFailure but has an empty state that still fires on a failed request: ${match[0]}`);
      }
    }
  }
});

test('the three kinds that drew nothing during a request now draw their own shape', async () => {
  const { KIND_CAPABILITIES } = await import('../scripts/render-capabilities.mjs');
  const adapters = await readFile(path.join(ROOT, 'template-fragment/structures/entity-view-adapters.tsx'), 'utf8');
  // Board, Calendar and Timeline were the three kinds whose capability row honestly read
  // `loadingState: false`. Closing that means the table changes with the code — the same
  // reason the capability guard exists at all.
  for (const kind of ['Board', 'Calendar', 'Timeline']) {
    assert.equal(KIND_CAPABILITIES[kind].loadingState, true,
      `${kind} draws a loading state now and the capability table still says it does not`);
  }
  // Three surfaces share one file, so a single `LoadingLines` import satisfies the
  // capability guard while two of the three still draw nothing. Counted instead.
  assert.equal((adapters.match(/\{isPending \? \(/gu) ?? []).length, 3,
    'Board, Calendar and Timeline each own a loading branch');
});

test('a board column keeps its shape whether or not work is sitting in it', async () => {
  const adapters = await readFile(path.join(ROOT, 'template-fragment/structures/entity-view-adapters.tsx'), 'utf8');
  // Three columns holding one card each drew about 180px of content under a full-height
  // page — the emptiness the backlog measures as `fillTarget`, and the board was its worst
  // case. A column is a place work sits, so it holds that place empty; it is also the drop
  // target for a move, and a target the height of its tallest card is one you have to aim
  // at. Passed as `columnClassName`, which is the prop the shared primitive declares —
  // `kanban-board.tsx` is forge's file and is not this task's to edit.
  // Read from the prop however it is written. This froze `columnClassName="…"` as a
  // literal attribute and went red when the same prop began passing a second class
  // through `cn()` — the floor was unchanged and still the only thing this line wants.
  const floor = /columnClassName=[{"'\s]*(?:cn\()?[^)}]*?min-h-\[(\d+)rem\]/u.exec(adapters)?.[1];
  assert.ok(floor, 'the board declares no column floor');
  assert.match(adapters, new RegExp(`flex min-h-\\[${floor}rem\\] min-w-64`, 'u'),
    'the loading columns and the real ones must agree on height or the board resizes');
  // The rule is the clamp on the card's title, not one spelling of the element that
  // carries it. This froze the whole opening tag and went red when the title gained a
  // `data-field-value` marker — a change that made the declared projection reachable and
  // did not touch the clamp. Anchored on `line-clamp-2` reaching a title now, whatever
  // else that element carries and however its attributes wrap.
  assert.match(adapters, /<p[^>]*\bline-clamp-2\b[\s\S]{0,80}?formatFieldValue\(record\[primary\]/u,
    'a 16rem column cannot show a five-line title and the fields that identify the card');
});

test('a month is seven columns wide at every viewport, and opens on a month it chose', async () => {
  const adapters = await readFile(path.join(ROOT, 'template-fragment/structures/entity-view-adapters.tsx'), 'utf8');
  // Seven columns do not compress. At 390px each day had 47px — a number and a clipped
  // chip — and the grid had no scroll container, so nothing on the page could reach the
  // rest of the week.
  //
  // 那句判断的下半截("Below the floor the month scrolls sideways instead")已经改了,
  // 改动本身记在 `month-scope.tsx` 的 `CALENDAR_GRID_SHELL` 上:当时的对照组是「够不着」,
  // 而这个页面后来有了无条件渲染的 `RecordAgenda`,横向滚动就成了净多余 —— 手机上同时
  // 画着一个只看得见 3/7 列的网格和它底下那份读得动的列表。`MonthGridBand` 早已按验收
  // 的原话("手机用议程列表替代七列日历")换成议程,两个调用点从此对同一个问题给出相反
  // 的答案;现在统一到议程。宽度下限本身没变,变的是放不下时画什么。
  // The floor moved to `month-scope.tsx` when the dashboard's own month band started
  // drawing the same grid: two copies of it is two chances for the skeleton and the real
  // grid to drift, which is the very thing the identifier below exists to prevent.
  const scope = await readFile(path.join(ROOT, 'template-fragment/structures/month-scope.tsx'), 'utf8');
  const wide = /export const CALENDAR_MIN_WIDTH = 'min-w-\[(\d+)rem\]'/u.exec(scope)?.[1];
  assert.ok(wide, 'the calendar has no width floor');
  assert.match(adapters, /<div ref=\{setGridShell\} className=\{CALENDAR_GRID_SHELL\}>\s*<div className=\{CALENDAR_MIN_WIDTH\}>\s*<ScheduleCalendar/u,
    'the grid draws only where it fits — below that the agenda is the month');
  // The identifier in both places, not the number twice. Two literals held this before and
  // drifted the moment the grid's cells grew an edit control: the skeleton stayed at the
  // old floor, so a month widened under the reader at the instant its records landed. The
  // states that would tempt a width to switch — records in flight, actor not yet
  // resolved — both end *after* the first paint, which is exactly when a resize is worst.
  assert.match(adapters, /className=\{cn\('grid grid-cols-7[^']*', CALENDAR_MIN_WIDTH\)\}/u,
    'the skeleton grid and the real grid must be one width or the page jumps');
  // The primitive defaults to the month of the *first record*, which is whatever order the
  // API returned: a schedule holding a year of appointments opened on an arbitrary one and
  // two loads of the same page could disagree.
  assert.match(adapters, /month=\{month\}/u);
  // The rule moved to `month-scope.tsx` (the dashboard's scope bar needs the identical
  // one) and the month stopped being only derived: a grid with no way to reach next month
  // is not usable as a calendar, and no pack in the corpus had one — 「无法返回本月、切换
  // 月份」 was a P0 on a delivered console and was true of all 416.
  //
  // `chosen ??` is the half that matters and is pinned as a whole expression: dropping it
  // leaves `openingMonth` re-deciding on every refetch, which slides the grid out from
  // under a reader who had already moved — and every other assertion here still passes.
  assert.match(adapters, /const \[chosen, setChosen\] = useState<Date \| null>\(null\);/u);
  assert.match(adapters, /const month = chosen \?\? openingMonth\(calendarRecords\.map\(entry => entry\.date\)\);/u);
  // …and its weekday row defaults to 一 二 三 四 五 六 日 whatever the app's locale is, so
  // every English and Arabic product shipped a Chinese header row.
  assert.match(adapters, /weekdayLabels=\{WEEKDAY_LABELS\}/u);
  // The table itself moved to `month-scope.tsx` with the width floor above, so the
  // dashboard's month band and this schedule cannot disagree about what Monday is called.
  // The assertion follows it rather than being dropped — it is the row's *language* that
  // was the defect, not which file holds it.
  assert.match(scope, /export const WEEKDAY_LABELS = \[\n\s*pick\(\{[^}]*zh: '一'[^}]*en: 'Mon'/u,
    'the weekday row is the app\'s language, not the primitive\'s');
});

test('a calendar is findable as a date grid, and lists the fields a day cell cannot hold', async () => {
  const adapters = await readStructure('entity-view-adapters.tsx');
  // Browser QA accepts three spellings for "this page draws a date grid", and two of them
  // read the grid's own *accessible name* for the word "calendar" or 「日历」 — which is the
  // product's language, so a Japanese or Arabic schedule could never match them however
  // correct its markup. The marker is the locale-free one, and it names the structure that
  // is actually rendering rather than the View that asked for it.
  assert.match(adapters, /<ViewRoot viewId=\{view\.id\} data-view="CalendarView"/u);
  assert.match(adapters, /label=\{calendarLabel\(view\.title\)\}/u);
  assert.match(adapters, /const calendarLabel = \(title: string\) => \(pick\(/u,
    "the grid's accessible name is the product's language, not the primitive's");

  // A day cell is a seventh of the grid wide and holds one chip per record, so the only
  // declared field a month ever drew was the record's own name: `visit-processing`
  // declares six columns and rendered one. Browser QA's own `renderedDomainFingerprint`,
  // run against that page, read no field at all — the surface carried none of
  // `[data-field-name], [data-column], th, dt, label`, so `visibleFields` and
  // `boundFields` were both empty and the comparison after them yields all six as
  // `did not render declared field ...`. An entity that seeds empty is exempted from that
  // comparison, so the shortfall was unmeasurable rather than absent.
  //
  // The rows themselves are `record-agenda.tsx` since the timeline needed the identical
  // list for the identical reason — a Gantt bar is a `10rem` label column and dropped
  // declared columns exactly as a day cell did. Two spellings of one projection rule is
  // how the calendar came to honour `view.columns` while the surface beside it did not,
  // so the assertions below read the shared component and the two callers are checked
  // against each other in `a time surface draws the columns its View declares` further
  // down.
  const agendaSource = await readStructure('record-agenda.tsx');
  assert.match(agendaSource, /return \(declared \?\? summaryFieldsFor\(/u,
    'a declared projection is honoured exactly; only an undeclared one is the renderer\'s to cut');
  assert.match(agendaSource, /\)\)\.filter\(field => field\.name !== primary\);/u,
    "the row's title already carries the primary field; the pairs beside it must not repeat it");
  assert.match(adapters, /const agenda = useMemo\(/u);
  assert.match(adapters, /month\.getFullYear\(\) \* 12 \+ month\.getMonth\(\)/u,
    'the list is the month the grid is showing — a list that disagrees with it is two answers to one question');
  assert.match(adapters, /<RecordAgenda\n\s*records=\{agenda\}/u,
    'the calendar hands the list the month it resolved, not the whole entity');

  // Both halves of the marker rule the card layouts follow: a declared field this surface
  // draws has to say which field it is, and a field outside the projection must not, or
  // the page invents a column the View never declared.
  assert.match(
    agendaSource,
    /declaredNames\.has\(primary\)\s*\?\s*\{ 'data-field-name': primary, 'data-field-value': primary \}/u,
  );
  assert.match(agendaSource, /<dt data-field-name=\{field\.name\}/u);
  assert.match(agendaSource, /<dd\s+data-field-value=\{field\.name\}/u,
    'a declared field counts as bound only when its value sits with its label');

  // `<li>` per record, and `data-record-id` on it only when the surface above has stopped
  // carrying it. The element is how a page of repeated controls is told from a filter bar.
  // The id used to be forbidden here outright, because the chip in the grid above already
  // had it — and on the `<li>` `GanttChart` draws each bar in, which is the same collision
  // one surface over. Two elements claiming one record double every count of what the
  // route drew.
  //
  // Below 767px that premise fails: `temporal-calendar.css` sets `.temporal-entry` to
  // `display:none` (a 45px day cell cannot hold a name), so the chip carrying the id is not
  // rendered and the whole viewport reports no records at all. `markIds` is the narrow-width
  // half of the same rule — exactly one element claims the record at any one width — so what
  // this asserts is that the attribute is *conditional*, never unconditional.
  assert.match(agendaSource, /<li\s+key=\{record\.id\}[\s\S]{0,200}?className="flex flex-wrap/u);
  assert.doesNotMatch(stripComments(agendaSource), /^\s*'data-record-id': record\.id,?\s*$/mu,
    'the id must stay behind `markIds`, or both the chip and the row claim the same record');
  assert.match(stripComments(agendaSource), /markIds\s*\?\s*\{ 'data-record-id': record\.id \}\s*:\s*\{\}/u,
    'the surface above carries this id unless it is too narrow to draw the chip at all');
  assert.match(agendaSource, /data-record-action-for=\{record\.id\}/u,
    'agenda controls must identify their record without claiming a second rendered record');
  assert.match(agendaSource, /data-time-agenda/u,
    'the compact time projection must remain identifiable when a narrow container hides the grid');
});

// One list under two time surfaces, and the reason it is one file rather than two blocks.
//
// A calendar day cell and a Gantt row have the same shortfall: neither has room for a
// field, so the only declared column either ever drew was the record's own name. The
// calendar grew a list under its grid and honoured `view.columns` there; the timeline
// beside it kept drawing one label per bar for as long as both lived in the same file.
// Measured on the eight-PRD evaluation set: three Views resolved to `Timeline` and
// declared 13 columns between them, of which the Gantt drew 3 — and two further products
// refused the kind outright rather than lose theirs, one rewriting its audit View as a
// `List` and one declaring an explicit kind on all 17 of its Views.
test('a time surface draws the columns its View declares, and both of them draw the same list', async () => {
  const adapters = await readStructure('entity-view-adapters.tsx');
  const sliceOf = name => {
    const start = adapters.indexOf(`export function ${name}(`);
    const next = adapters.indexOf('\nexport function ', start + 1);
    return adapters.slice(start, next < 0 ? adapters.length : next);
  };
  for (const [name, surface] of [['CalendarView', 'the month grid'], ['TimelineView', 'the gantt']]) {
    const slice = sliceOf(name);
    assert.ok(slice, `${name} has no slice to read`);
    assert.match(slice, /<RecordAgenda/u,
      `${surface} draws no list, so a declared column has nowhere to go`);
    // Handed the View, so the component reads `columns` itself and cannot be given a
    // projection one caller cut on its way in.
    assert.match(slice, /view=\{view\}/u, `${name} must hand RecordAgenda the View itself`);
    // What the surface above the list already answered, dropped from an *undeclared*
    // projection only. Both callers name their own date fields rather than a shared
    // constant, because which fields those are is a fact about the surface.
    assert.match(slice, /exclude=\{\[/u,
      `${name} must say which fields its own surface already answered`);
  }
  // The timeline's rows come from `tasks`, so the list cannot disagree with the axis
  // about which records are on the page or what order they are in — the rule the
  // calendar's `agenda` follows against its grid.
  assert.match(sliceOf('TimelineView'), /const dated = tasks\s*\n\s*\.map\(task => records\.find/u,
    'the list under an axis is built from the same rows the axis drew');
});

test('a schedule can add a shift and change one', async () => {
  // Measured on a generated cold-chain warehouse console: `shift-calendar` declares
  // `create`, `update` and `delete` on `ShiftAssignment` and shipped a read-only month.
  // Browser QA returned `shift-calendar:missing create entry`, `:missing update entry`
  // and `:declares calendar task topology without a visible date grid` against the one
  // page in that product whose whole job is rostering. A transition is not an edit — it
  // moves one field — and a shift's date, post and person had nowhere to be changed from.
  const adapters = await readFile(path.join(ROOT, 'template-fragment/structures/entity-view-adapters.tsx'), 'utf8');
  const calendar = adapters.slice(
    adapters.indexOf('export function CalendarView('),
    adapters.indexOf('export function TimelineView('),
  );
  assert.ok(calendar.length > 0, 'CalendarView has no slice to read');
  const code = calendar.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');

  // Both halves of the gate, the same pair `DashboardView` is held to: what the contract
  // declared this surface may do, and what the server grants this role.
  // `viewAllows` 而不是 `view.actions.includes` —— 判据没变（还是「View 自己声明了这个动词」），
  // 变的是它两种拼法都认；只认裸动词时 `update_record` 会被读成「没声明」，页面一个写控件都不画。
  assert.match(code, /viewAllows\(view, 'create'\)/u, 'create must be gated on the View\'s own declared actions');
  assert.match(code, /viewAllows\(view, 'update'\)/u, 'update must be gated on the View\'s own declared actions');
  assert.match(code, /permissions\.canCreate/u, 'create must also check the role grant');
  assert.match(code, /permissions\.canUpdate/u, 'update must also check the role grant');
  assert.match(code, /action="create"/u, 'a declared create needs a marked control the pass can click');
  assert.match(code, /action="update"/u, 'a declared update needs a marked control the pass can click');
  for (const mode of ['create', 'update']) {
    assert.match(code, new RegExp(`<RecordFormDialog[\\s\\S]{0,400}?mode="${mode}"`, 'u'),
      `the ${mode} form must live in an overlay`);
  }
  // The entry per record, not one per day: a Tuesday holding three shifts cannot pick
  // which of them an edit meant, and picking the first is the product deciding that for
  // the reader. So the pencil sits beside the chip inside `renderRecord`.
  assert.match(code, /renderRecord=\{entry =>[\s\S]{0,900}?action="update"/u,
    'the edit entry belongs to a record, not to a day');
  // …and the chip keeps opening the record rather than the editor. `data-action="select"`
  // is the first entry in browser QA's `UPDATE_ENTRY_SELECTOR`, so a chip carrying it
  // would be clicked as an edit entry and open a read-only dialog — trading
  // `missing update entry` for `missing update form`.
  assert.match(code, /data-record-detail-target=\{entry\.id\}/u);
  assert.doesNotMatch(code, /data-action="select"/u,
    'the reading chip must not answer to the selector that means "edit this"');
  // Thirty pencils down a month all read 「编辑」 unless each one says what it edits.
  assert.match(code, /aria-label=\{`\$\{COPY\.edit\}\$\{entry\.label\}`\}/u,
    'an icon-only control needs the record\'s own name in its accessible name');

  // What the month *is* — `role="grid"`, its rows, its cells and its name — is asserted
  // against the primitive in new-sKills/tests/forge.test.mjs, and the adapter's half of it
  // by the test above. This one is only about the two things a reader can do to it.
});

test('a radius is read from the pack\'s own token, never written as a literal', async () => {
  // Tailwind's bare `rounded` is a hardcoded 4px that reads through no token at all, while
  // every other radius in a generated product resolves `--radius`, which `compile-theme.mjs`
  // points at that pack's `--business-radius-control`. So the bare class does not disagree
  // with one number — it disagrees with whatever the pack decided, and the collector says
  // so by name. Measured on a cold-chain console whose controls compile to 2px: `the
  // product disagrees with itself about the shape of a command — r2|none (ops-overview,
  // inbound-board, inventory-lots, expiry-watch, +10) vs r4|none (shift-calendar)`.
  //
  // dashboard-view.tsx has carried a comment about this since it was found there, and two
  // more were written afterwards anyway — its own record thumbnails, and the calendar's
  // day chip. A note beside one instance is not a rule, so the rule is a sweep: no
  // structure here writes a radius the pack cannot decide. `rounded-full` and
  // `rounded-none` are deliberate absolutes and are not this; they carry their own suffix
  // and do not match.
  const dir = path.join(ROOT, 'template-fragment/structures');
  const offenders = [];
  for (const name of (await readdir(dir)).filter(file => file.endsWith('.tsx'))) {
    const source = await readFile(path.join(dir, name), 'utf8');
    // Comments are prose about the rule — including the one that records why it exists.
    const code = source.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');
    for (const [index, line] of code.split('\n').entries()) {
      if (/(?:^|['"`\s])rounded(?![-\w])/u.test(line)) offenders.push(`${name}:${index + 1} ${line.trim()}`);
    }
  }
  assert.deepEqual(offenders, [], 'a bare `rounded` is 4px whatever the pack decided — use `rounded-md`');
});

test('a gantt is sorted by the axis it is drawn against, and speaks the product\'s language', async () => {
  const adapters = await readFile(path.join(ROOT, 'template-fragment/structures/entity-view-adapters.tsx'), 'utf8');
  // In record order the bars stepped forwards and backwards down the page, so a reader
  // looking for what runs next had to read every row. Presentation only: the same tasks,
  // and every one of them still opens its own record.
  assert.match(adapters, /\.sort\(\(left, right\) => left\.start\.getTime\(\) - right\.start\.getTime\(\)\)/u);
  assert.match(adapters, /<GanttChart[\s\S]{0,300}?onSelect=/u,
    'sorting must not have cost the bar its click — without onSelect the primitive renders it disabled');
  // Both of the primitive's defaults are English-only: the empty sentence, and a tick
  // formatted from the *browser's* locale rather than the contract's, so a Chinese console
  // opened in an English browser drew `Aug 27` down a timeline whose other dates were
  // 8月27日.
  assert.match(adapters, /emptyLabel=\{COPY\.noDated\}/u);
  assert.match(adapters, /noDated: pick\(/u);
  assert.match(adapters, /formatTick=\{tickFormat\}/u);
  assert.match(adapters, /new Intl\.DateTimeFormat\(CONTRACT\.locale \|\| undefined/u);
});

test('a chart axis is read at a glance: compact figures, capped labels, capped bars', async () => {
  const chart = await readFile(path.join(ROOT, 'template-fragment/structures/chart-view.tsx'), 'utf8');
  // A measure summing to 1 284 500 drew seven digits into a 48px gutter, so they either
  // overflowed it or were clipped by it. `compact` is locale-aware in the way that matters
  // here: zh-CN gives 128万 and en gives 1.3M, which are two conventions rather than a
  // translation of one into the other.
  assert.match(chart, /tickFormatter=\{compactNumber\}/u);
  assert.match(chart, /notation: 'compact'/u);
  assert.match(chart, /new Intl\.NumberFormat\(CONTRACT\.locale \|\| undefined/u);
  // A label cap counted in columns and not in characters: 待客户回复 is five characters and
  // twelve columns, `pending-customer` is sixteen of each, and a cap in characters clips
  // one of them at a third the width of the other. Recharts hides a label that would
  // collide with its neighbour rather than overlapping it, so an uncapped axis does not
  // look crowded — it silently drops half its own ticks.
  assert.match(chart, /tickFormatter=\{shortTick\}/u);
  assert.match(chart, /AXIS_LABEL_COLUMNS = \d+/u);
  assert.match(chart, /\\uAC00-\\uD7A3/u,
    'a column count that does not know CJK is a character count wearing a different name');
  // `ChartContainer` is `aspect-video`, and an aspect ratio on a phone is a height: at
  // 390px the plot came out 200px tall with a third of that given to axis labels.
  assert.match(chart, /className="max-h-\[\d+rem\] min-h-\[\d+rem\] w-full"/u);
  // Two buckets across 1200px drew two 500px slabs, which reads as a pair of panels rather
  // than as a comparison.
  assert.match(chart, /<Bar [^>]*maxBarSize=\{\d+\}/u);
});

test('a lifecycle is reachable from every surface that draws a record, not only from a detail page', async () => {
  const read = name => readFile(path.join(ROOT, 'template-fragment/structures', name), 'utf8');
  const dialog = await read('record-detail-dialog.tsx');
  // The single largest source of P0 in the first full-corpus run: a pack that routes its
  // orders to a table and never to a detail page routed the whole order lifecycle
  // nowhere. The dialog every row already opens is where the machine belongs.
  //
  // The second largest was the same defect one surface over. 41 findings survived the
  // table fix because a Calendar and a Timeline draw a record and could not open one:
  // an entity whose only surface is a schedule still had no reachable transition. So the
  // dialog is a file now, and this test asserts there is exactly one of it — a second
  // implementation for the schedules would be a second place for `canUpdate` to be
  // checked wrongly.
  // The dialog re-reads the open record after a mutation; transitions must follow that
  // live value instead of the prop snapshot that originally opened the dialog.
  assert.match(dialog, /useTransitions\(entity, current\)/u);
  assert.doesNotMatch(dialog, /useTransitions\(entity, record\)/u);
  assert.match(dialog, /<LifecycleStepper/u);
  // Driving a lifecycle is a mutation; showing where a record stands is not.
  // `transitions` 是独立于 `update` 的授权:只授 `{ read, transitions }` 的角色(学生取消自己的课)
  // 此前在这扇门前什么都拿不到。三处一起认 `mayAdvance = canUpdate || transitions`。
  assert.match(dialog, /const mayAdvance = permissions\.canUpdate \|\| permissions\.transitions;/u);
  assert.match(dialog, /available=\{mayAdvance \? available : \[\]\}/u);
  assert.match(dialog, /onTransition=\{mayAdvance\n/u,
    'the stepper must receive its callback under the same grant it draws the pills under — drawn but disabled is the shape a browser audit refuses');
  // And the entity's declared commands travel with it, or a 工单 on a timeline declares
  // 派发 that nothing in the product can call.
  // Availability depends on the live record state: after Publish, the same open dialog
  // must retire Publish and offer Archive without waiting to be reopened.
  assert.match(dialog, /customActionsFor\(entity, current, permissions\.actions\)/u);
  assert.doesNotMatch(dialog, /customActionsFor\(entity, current\)/u,
    'record availability without action authority can still draw a command that returns 403');

  // The third was `CompositeView`: it names no entities of its own, so it resolves to
  // Dashboard, and 29 ToB packs made one of those an entity's only surface —
  // `production-order-board` in `tob/apparel-garment-production`, whose 生产工单 had a
  // derived lifecycle, six EntityLists in the same app for other entities, and nowhere at
  // all to advance an order. A dashboard card's preview row draws a record; it opens the
  // same dialog now.
  for (const file of ['entity-list-view.tsx', 'entity-view-adapters.tsx', 'dashboard-view.tsx']) {
    const source = await read(file);
    assert.match(source, /<RecordDetailDialog/u, `${file} must open the shared record dialog`);
    assert.doesNotMatch(source, /<LifecycleStepper/u,
      `${file} must not carry a second stepper — one implementation, one permission check`);
  }
  // And the row has to be a control, or the dialog is unreachable however well it is
  // wired: the record's own name is the button, at the 44px the tap-target gate wants.
  const dashboard = await read('dashboard-view.tsx');
  assert.match(dashboard, /data-record-detail-target=\{record\.id\}[\s\S]{0,200}?onClick=\{\(\) => setViewing\(record\)\}/u,
    'a dashboard preview row must open its own record');
  // Scoped to the element, not to a character window. `[\s\S]{0,200}` between the handler
  // and the class went red when a four-line comment was added inside the `cn()` call
  // below it — the button still carried `min-h-11`, and the rule this asserts never
  // moved. A proximity window is a guess about formatting; the `<button …>` the handler
  // sits in is the thing the rule is about. Third assertion in this file to fail for a
  // comment rather than for a change in behaviour.
  const previewRow = dashboard.match(/<button[^>]*onClick=\{\(\) => setViewing\(record\)\}[\s\S]*?>/u)?.[0] ?? '';
  assert.ok(previewRow, 'the preview row is a button that opens the record');
  assert.match(previewRow, /\bmin-h-11\b/u,
    'a preview row that opens a record is an interactive control and owes 44px');
  // The two hooks the primitives had offered since they were written, finally passed.
  const adapters = await read('entity-view-adapters.tsx');
  assert.match(adapters, /<ScheduleCalendar[\s\S]{0,600}?renderRecord=/u,
    'a calendar entry must open its own record, not the day it happens to sit in');
  assert.match(adapters, /<GanttChart[\s\S]{0,300}?onSelect=/u,
    'without onSelect the primitive renders its bar disabled');
});

test('every surface that draws a command row filters it by the record it is drawn on', async () => {
  // Measured on a generated furniture catalogue: `Product` declared Publish
  // (Draft -> Published) and Archive (Published -> Archived), and every surface offered
  // both on every row. The browser pass clicked Publish on `initial-product-1`, which
  // was already `Published`, and the server answered exactly as it should —
  // `400 Invalid action state transition`. A button that only the server can refuse is
  // not a command, it is a coin flip; the client holds the same machine the server
  // checks and can decide this before drawing.
  //
  // So the rule is per *surface*, not per file: a List row, a Board card, a Detail page,
  // the shared dialog and the card action row each draw commands for one specific
  // record, and each must pass that record. This test names all five, because the
  // original defect was not one surface forgetting — it was `customActionsFor(entity)`
  // being the only reading that existed.
  const read = name => readFile(path.join(ROOT, 'template-fragment/structures', name), 'utf8');
  const drawnPerRecord = {
    // The row action column, per row: two rows of the same entity in different states
    // offer different commands, which is the entire point.
    'entity-list-view.tsx': /customActionsFor\(entity, record, permissions\.actions\)\.map\(/u,
    // A Board column groups records *by state*, so an unfiltered command row is at its
    // most obviously wrong here: every card in the Draft column offering Archive.
    // Wrapped in `withoutDrawnTransitions` since the card began drawing its own lifecycle
    // steps: the per-record reading is what this line is about and it is unchanged, but it
    // now reaches the render through the dedup rather than straight into `.map(`.
    // 现在先绑到 `recordCommands`，因为同一份列表要用两次：一次给命令行做减法，一次反过来
    // 决定哪颗药丸被同名命令顶掉（`withoutSupersededTransitions`）。钉的仍是「按这条记录算」。
    'entity-view-adapters.tsx': /const recordCommands = customActionsFor\(entity, record, permissions\.actions\);/u,
    // The detail page draws the record it selected.
    'entity-detail-view.tsx': /customActionsFor\(entity, selected, permissions\.actions\)/u,
    // The dialog reads the record live, so a transition taken in the stepper above
    // retires the command it just spent in the same render.
    'record-detail-dialog.tsx': /customActionsFor\(entity, current, permissions\.actions\)/u,
    // Cards receive the declared set as a prop and filter it against their own record —
    // one card per record, so the filter cannot live at the grid.
    'record-cards.tsx': /availableCommands\(customActions, record, CONTRACT\.stateMachines, CONTRACT\.entities\)/u,
  };
  for (const [file, expected] of Object.entries(drawnPerRecord)) {
    assert.match(await read(file), expected,
      `${file} must decide its commands against the record it is drawing`);
  }

  // The recordless reading still exists, and deliberately: whether a table has an action
  // column at all, and whether a card has an action row at all, are questions about the
  // *entity* — deciding them from the first record would make the table's shape depend
  // on which row sorted first. That is the only thing it may answer. Nothing may render
  // the unfiltered list, so in both files the bare reading must never reach a `.map(`.
  for (const file of ['entity-list-view.tsx', 'entity-view-adapters.tsx']) {
    const source = await read(file);
    assert.match(source, /const customActions = customActionsFor\(entity, undefined, permissions\.actions\);/u,
      `${file} decides whether the column exists at all from the entity`);
    // 两种用法都算「只问有没有」：自己数 `customActions.length > 0`，或者把这份无记录的
    // 清单交给 `record-cards.tsx` —— 那边每张卡再按 `availableCommands(customActions, record, …)`
    // 按记录筛一遍。列表页改成后者之后这条钉死的字面量红了，机制没变。
    assert.match(source, /customActions\.length > 0|customActions=\{[^}]*customActions[^}]*\}/u,
      `${file} may use the recordless reading only to ask whether any command exists`);
    assert.doesNotMatch(source, /customActions\.map\(/u,
      `${file} must not render the unfiltered list — that is the 400 this fixes`);
  }
  // And where `customActions` *is* the record-filtered reading, it is what gets rendered.
  for (const file of ['entity-detail-view.tsx', 'record-detail-dialog.tsx']) {
    const source = await read(file);
    assert.match(source, /customActions\.map\(/u);
    assert.doesNotMatch(source, /customActionsFor\(entity, (?:current|selected)\)/u,
      `${file} must not read record availability without the actor's action authority`);
  }

  // The client's filter is a mirror of the server's own check, not a second opinion:
  // repository.ts refuses when no transition declares `to` from the record's current
  // value, and refuses a no-op transition. Both halves are here, so a command the client
  // hides is exactly a command the server would have refused.
  const availability = await read('command-availability.ts');
  assert.match(availability, /if \(current === to\) return false;/u,
    'the server refuses a transition to the state the record is already in');
  assert.match(availability, /transition\.from\.includes\('\*'\) \|\| transition\.from\.includes\(current\)/u,
    'and a wildcard edge leaves every state');
  // Hide only what can be *proven* illegal. A command whose target this client cannot
  // evaluate — no state effect declared, no machine for the field, a non-string value —
  // stays offered, so the server's refusal and the contract-defects gate stay loud
  // instead of being quietly papered over by a hidden button.
  // 这一条断言的是行为,不是拼写。
  //
  // 原先它钉死 `if (effects.length === 0) return true;` 这一行字面量。给「只写字段」的命令
  // 补判据时,这条策略一个字都没变 —— 证不出来的照样画出来 —— 可断言仍然红了,因为它测的是
  // 措辞。真正不能破的是上面那段注释写下的那句:客户端评不了的命令必须留在页面上。
  const { availableCommands } = await import('../template-fragment/structures/command-availability.ts');
  const opaque = { id: 'export-x', label: 'Export', entity: 'Product', type: 'custom' };
  assert.deepEqual(
    availableCommands([opaque], { id: 'r1', publishState: 'Published' }, []).map(a => a.id),
    ['export-x'],
    'a command this client cannot evaluate stays offered — the server refusal and the static gate must stay loud');
  assert.match(availability, /if \(!machine\) return true;/u);
  assert.match(availability, /if \(typeof value !== 'string'\) return true;/u);

  // Every declared move, not the first one. A command can be bound to two workflows, or
  // to one whose steps `set_state` twice; the server runs them in order and throws on
  // the first illegal edge, so a client that checks `stateEffects[0]` and stops draws a
  // button for the half-legal case — the same 400, one refactor later.
  assert.match(availability, /const effects = action\.stateEffects \?\? \[\];/u,
    'the contract carries a list of effects, and the singular key no longer exists');
  assert.match(availability, /return effects\.every\(effect => \{/u,
    'a command is offered only where every move it makes is legal');
  // And every move is judged from where the previous one left the record, not from the
  // record that arrived: `repository.ts` writes between steps and reads the next
  // transition from what it just wrote. `Draft -> Review -> Published` completes on the
  // server and was hidden here; `Draft -> Review` plus `Draft -> Rejected` was drawn here
  // and refused on the server's second step. The simulation is per column, or an
  // interleaved move on a second machine would reset the first walk.
  assert.match(availability, /const walked = new Map<string, string>\(\);/u,
    'the walk is simulated, not judged from the arriving record');
  assert.match(availability, /walked\.set\(machine\.field, effect\.to\);/u,
    'and keyed by the machine driving that effect');
  assert.doesNotMatch(availability, /action\.stateEffect\b(?!s)/u,
    'no singular fallback: a reader consulting the old key sees undefined and gates nothing');

  // And the entity's own `stateField` reaches the rule. Resolving the lifecycle by
  // inference alone would overrule a contract that names which of two machines it is,
  // with nothing in the pack able to say otherwise.
  assert.match(availability, /entities: readonly EntityContract\[\] = \[\]/u);
  assert.match(availability, /entities\.find\(candidate => candidate\.name === entity\)\?\.stateField/u,
    'the declared field is read before the transitions inference');
  const actionUtils = await read('action-utils.ts');
  assert.match(actionUtils, /availableCommands\(declared, record, CONTRACT\.stateMachines, CONTRACT\.entities\)/u,
    'and the surfaces actually pass it, or the precedence never reaches the button');
});

test('a surface that draws the lifecycle does not also draw it as a command', async () => {
  // The catalogue after the availability fix: every state offering its one legal move
  // twice. `Published -> [Archive, Archive]`, `Draft -> [Publish, Publish]`,
  // `Archived -> [Restore, Publish]` -- a stepper pill, and beside it a custom command
  // bound to a workflow whose only step was that same transition.
  //
  // Only two surfaces can have this problem, and they are the two that draw a stepper
  // and a command row together. Both must dedupe against the list they actually drew.
  const read = name => readFile(path.join(ROOT, 'template-fragment/structures', name), 'utf8');
  const dialog = await read('record-detail-dialog.tsx');
  const detail = await read('entity-detail-view.tsx');
  // Three surfaces now, not two. The board joined them when its cards began drawing the
  // record's own steps -- `state-transition:<view>:missing-control` was reported against
  // two products in one benchmark run, and both were Boards, because this was the one
  // collection surface with neither an inline stepper nor a `RecordDetailDialog` behind
  // its rows. A board that draws 废弃任务 as a pill beside 归档任务, a command whose whole
  // workflow is that same edge, has exactly the duplicate this test is named for.
  const board = await read('entity-view-adapters.tsx');
  for (const [name, source] of [['record-detail-dialog.tsx', dialog], ['entity-detail-view.tsx', detail], ['entity-view-adapters.tsx', board]]) {
    // 板上那份列表现在有名字（`recordCommands`），另外两处仍是内联的：钉的是「命令行经过这道
    // 减法」，不是它从哪个表达式取的列表。
    assert.match(source, /withoutDrawnTransitions\(\s*\n?\s*(?:recordCommands|customActionsFor\(entity, (?:current|selected|record), permissions\.actions\)),\s*\n?\s*drawnTransitions,/u,
      `${name} draws a stepper and a command row, so it must not offer the same move twice`);
  }
  // The board's list is the record's own outgoing edges, computed without a hook because
  // there is one card per record and `useTransitions` can only be called once per surface.
  // 外面又包了一层 `withoutSupersededTransitions`：字面和某个命令完全相同、又走同一条边的药丸
  // 让位给那个命令（药丸只改状态，会把工作流剩下那半跳过）。钉的仍是「每张卡按自己的记录算」。
  assert.match(board, /recordTransitions\(machine, record, permissions\.transitions\)/u,
    'a board card dedupes against the steps that card drew, not the machine’s edge list');
  // The list passed in is the list rendered, expression for expression. A dedup computed
  // against transitions the surface withheld would hide a command behind a control that
  // is not on the page -- the record would then have no way to move at all.
  assert.match(dialog, /const drawnTransitions = current && lifecycle && mayAdvance \? available : \[\];/u);
  assert.match(dialog, /available=\{mayAdvance \? available : \[\]\}/u,
    'the stepper renders exactly what the dedup was told about');
  // 钉的是这两个守卫**逐字相同**,而不是它们长什么样。
  //
  // 原先两条断言各自钉死了 `machine && machine.states.length > 0` 这个字面表达式,于是给
  // 详情页加公开面判定时,两处一起改对了、不变式一直成立,测试还是红的 —— 它测的是措辞。
  // 真正不能破的是上面那句注释已经写下的:传给去重的那份列表,必须就是页面画出来的那一份。
  // 两个守卫同一个表达式,这件事就成立;任何一边多一个条件、少一个条件,立刻不成立。
  const dedupGuard = detail.match(/const drawnTransitions = (.+?) \? transitions : \[\];/u);
  const stepperGuard = detail.match(/\{(.+?) && \(\n\s*<section aria-label=\{machine\.fieldLabel\}/u);
  assert.ok(dedupGuard, 'entity-detail-view.tsx must compute drawnTransitions from a stated guard');
  assert.ok(stepperGuard, 'entity-detail-view.tsx must render the stepper behind a stated guard');
  assert.equal(dedupGuard[1], stepperGuard[1],
    'the dedup list and the stepper must stand behind the same condition, or the page hides a command behind a control it did not draw');
  // 而这个守卫必须仍然含有公开面那一项:少了它,公开页会重新画出内部工作流,
  // 且因为两边一起少,上面那条相等断言不会有任何反应。
  assert.match(dedupGuard[1], /publicSurface/u,
    'a consumer-reachable detail page must not draw the internal lifecycle');
  assert.match(detail, /available=\{transitions\}/u);

  // And nowhere else. A List row and a card action row draw no transitions at all -- both
  // reach one through `RecordDetailDialog`, which is a different surface and dedupes for
  // itself -- so for them the custom command is the only control on the row that moves the
  // record, and deduping there would delete it and leave nothing.
  for (const name of ['entity-list-view.tsx', 'record-cards.tsx']) {
    assert.doesNotMatch(await read(name), /withoutDrawnTransitions/u,
      `${name} draws no lifecycle stepper, so it has no duplicate to remove`);
  }

  // What makes a command a duplicate, in the fragment that decides it.
  const availability = await read('command-availability.ts');
  // Never by label. `[Restore, Publish]` is one edge under two names, and `Accept` on a
  // workflow that also creates the order is two things under one name; a label comparison
  // gets both backwards.
  assert.doesNotMatch(availability, /\.label\s*===/u,
    'a duplicate is one by its effect, not by what it is called');
  assert.match(availability, /if \(action\.stateOnly !== true\) return true;/u,
    'a command that also creates a record or navigates is not the pill beside it');
  assert.match(availability, /drawn\.filter\(transition => transition\.allowed !== false\)/u,
    'a pill this actor may not press is not an alternative route to the same state');
  assert.match(availability, /effect\.field === machine\.field && reachable\.has\(effect\.to\)/u,
    'same column, same target -- a second machine the stepper does not drive keeps the command');
  assert.match(availability, /if \(effects\.length !== 1\) return true;/u,
    'a pill is one edge, so only a command that is exactly one edge can be that pill');

  // The fact the rule reads has to be compiled in the first place, and it is a separate
  // fact from `stateEffects`: two commands can move the same column to the same state and
  // only one of them be that move.
  const types = await readFile(path.resolve(
    await templateFile('client/src/business/types.ts')), 'utf8');
  assert.match(types, /readonly stateOnly\?: boolean;/u);
  const shell = await readFile(await forgeFile('scripts/open-shell.mjs'), 'utf8');
  assert.match(shell, /actionIsStateOnly\(action, app\.workflows \?\? \[\]\)/u,
    'the projection asks whether the command is only its state move');
  assert.match(shell, /\.\.\.\(stateOnly \? \{ stateOnly: true \} : \{\}\)/u);
});

test('a declared projection is honoured exactly, and only an undeclared one is the renderer\'s to cut', async () => {
  const list = await listSurfaceSource();
  assert.match(list, /view\.columns\?\.length\s*\n?\s*\?/u,
    'the declared column list must still be the one the table renders');
  assert.match(list, /: defaultProjection\(fields\)/u);
  const helpers = await readFile(path.join(ROOT, 'template-fragment/structures/field-render.tsx'), 'utf8');
  assert.match(helpers, /export function defaultProjection/u);

  // The audit models the cut rather than assuming every field becomes a column, so the
  // number it models has to be the number the component uses. Read out of the component
  // and compared, because these are two files in two languages and a limit changed in
  // one of them is invisible in the other — which is exactly how 80 P2 findings across
  // 29 packs came to describe a twelve-column table nothing had rendered in weeks.
  const { DEFAULT_PROJECTION_LIMIT, projectedColumns, capabilitiesOf } =
    await import('../scripts/render-capabilities.mjs');
  const componentLimit = Number(/limit = (\d+),/u.exec(helpers)?.[1]);
  assert.equal(componentLimit, DEFAULT_PROJECTION_LIMIT,
    'the capability table and defaultProjection disagree about how many columns a table shows');

  const fields = [
    { name: 'code', label: '编号', type: 'text' },
    { name: 'notes', label: '备注', type: 'longtext' },
    ...Array.from({ length: 9 }, (_, index) => ({ name: `f${index}`, label: `字段${index}`, type: 'text' })),
  ];
  const caps = capabilitiesOf('List');
  // A declared projection comes back untouched, however long it is: the pack decided.
  assert.deepEqual(
    projectedColumns({ columns: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'] }, fields, caps),
    ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']);
  // An undeclared one is cut the way the component cuts it: primary kept, paragraph
  // dropped first, then the tail.
  const shown = projectedColumns({ columns: [] }, fields, caps);
  assert.equal(shown.length, DEFAULT_PROJECTION_LIMIT);
  assert.equal(shown[0], 'code', 'the primary field survives the cut');
  assert.ok(!shown.includes('notes'), 'a paragraph is not a table cell');
  // And a kind with no projection capability is not silently given one.
  assert.equal(projectedColumns({ columns: [] }, fields, capabilitiesOf('Detail')).length, fields.length);
});

test('a board card carries more than the record\'s name', async () => {
  const adapters = await readFile(path.join(ROOT, 'template-fragment/structures/entity-view-adapters.tsx'), 'utf8');
  assert.match(adapters, /summaryFieldsFor\(fields, \{/u);
  // Excluded because the column already says the state and the title already says the
  // primary field.
  assert.match(adapters, /exclude: \[primary, machine\?\.field \?\? ''\]/u);
  // dt/dd, not two spans: QA counts a field bound only in that relationship.
  assert.match(adapters, /<dt data-field-name=\{field\.name\}/u);
  assert.match(adapters, /<dd\s*\n?\s*data-field-value=\{field\.name\}/u);
});

test('a board column takes its colour from the palette its own status chips use', async () => {
  const adapters = await readFile(path.join(ROOT, 'template-fragment/structures/entity-view-adapters.tsx'), 'utf8');
  const tone = await readFile(path.join(ROOT, 'template-fragment/structures/status-tone.tsx'), 'utf8');

  // `status-tone.tsx` derived the by-declaration-order rule, measured it at 2 right out
  // of 9 on a real support pack, and deleted it: "the index fallback is gone with it. It
  // was the source of every arbitrary colour here." A second copy of the same rule stayed
  // alive in the board's column accents for as long as nothing said it could not, and a
  // column heading is a far larger piece of colour than a chip. Measured on a scaffolded
  // ground-handling console, states 排队中 / Dispatched / Working / 已完成 / Missed took
  // info / success / warning / danger / neutral straight off their index — 已完成 drawn in
  // the danger tone, Missed in the neutral one, while the chips on the cards *inside* those
  // same two columns rendered them green and pink on the same screen.
  assert.match(tone, /export function statusAppearance\(/u,
    'the shared answer to "what colour is this state" must still be a function anyone can call');
  // The call now carries the label resolver and the declared polarity — the two later
  // parameters `statusAppearance` grew. "The same function" stopped being enough on its
  // own once those existed: a board asking it with no declaration and a chip asking it
  // with one get *different* answers for the same state, which is the failure above
  // wearing a different cause. So what is pinned is that the board asks it and asks it
  // with the same inputs.
  assert.match(adapters, /accentStyle: statusAppearance\(machine\.states, state,/u,
    'the board must ask the same function the chip asks, not keep a palette of its own');
  assert.match(adapters, /accentStyle: statusAppearance\(machine\.states, state,[\s\S]{0,200}?\bpolarity\b/u,
    'and ask it with the declared polarity the chip reads, or a heading and the cards '
    + 'under it disagree about the same state');

  // And the mechanism, not just this spelling of it: the state's *position* may not reach
  // a colour. `machine.states.map` handing an index to anything is how the old rule was
  // written and is the only way it can come back.
  const columns = /const columns = machine\.states\.map\(([\s\S]*?)\n  \}\)\);/u.exec(adapters);
  assert.ok(columns, 'the board still builds its columns off the state machine');
  assert.doesNotMatch(columns[1], /\bindex\b/u,
    'a column colour keyed on declaration order is the rule status-tone.tsx deleted');
});

test('a file field is an anchor wherever it renders, never its own URL as body text', async () => {
  const helpers = await readFile(path.join(ROOT, 'template-fragment/structures/field-render.tsx'), 'utf8');
  const detail = await readFile(path.join(ROOT, 'template-fragment/structures/entity-detail-view.tsx'), 'utf8');
  const list = await listSurfaceSource();
  assert.match(helpers, /<a\s/u);
  assert.match(helpers, /min-h-11/u, 'a link is a touch target and 44px is a gate, not a preference');
  // 详情面现在把**每一个**值交给 `FieldValue`，不再只挑 file/link 两种类型交出去，所以钉住
  // 那个二选一的条件就是钉住一个已经不存在的形状。要的那件事没变而且变强了：文件字段到得了
  // 那个 `<a>`。关系值印成行 id 的那条缺陷就出在这条二选一的**另一半**上（见
  // `relation-display-name.test.mjs` 里那条按 renderValue 括号切片的测试）。
  assert.match(detail, /<FieldValue field=\{field\} value=\{value\} \/>/u,
    '详情页的值必须走 FieldValue —— 文件字段的 <a> 在它里面');
  assert.match(list, /isFileField\(field\.type\) \|\| isLinkField\(field\.type\)/u);
});

test('a composed View\'s declared sections survive to the page', async () => {
  const dashboard = await readFile(path.join(ROOT, 'template-fragment/structures/dashboard-view.tsx'), 'utf8');
  // 239 CompositeViews in the corpus, each carrying a regions list that was collapsing
  // into an unlabelled grid of entity cards.
  assert.match(dashboard, /view\.regions \?\? \[\]/u);
  assert.match(dashboard, /title=\{section\.title\}/u);
  // A region that names no entity is a container for other regions; there is nothing for
  // a card to count.
  assert.match(dashboard, /Boolean\(region\.entity\)/u);
});

test('the three sets that decide how a value is formatted, aligned and audited agree', async () => {
  const { MONEY_TYPES, NUMERIC_TYPES, IMAGE_TYPES, FILE_TYPES } = await import('../scripts/render-capabilities.mjs');
  const helpers = await readFile(path.join(ROOT, 'template-fragment/structures/field-render.tsx'), 'utf8');
  // record-fields.tsx decides how a value is *formatted*; field-render.tsx decides how
  // its column is *aligned*; render-capabilities.mjs decides what the audit counts.
  // Two of them disagreeing is how a right-aligned column ends up holding a date.
  for (const type of MONEY_TYPES) {
    assert.match(helpers, new RegExp(`'${type}'`), `field-render.tsx does not know money type ${type}`);
  }
  for (const type of NUMERIC_TYPES) {
    assert.match(helpers, new RegExp(`'${type}'`), `field-render.tsx does not know numeric type ${type}`);
  }
  for (const type of IMAGE_TYPES) {
    assert.match(helpers, new RegExp(`'${type}'`), `field-render.tsx does not know image type ${type}`);
  }
  for (const type of FILE_TYPES) {
    assert.match(helpers, new RegExp(`'${type}'`), `field-render.tsx does not know file type ${type}`);
  }
  // `url` is deliberately not a file type: a link is not an attachment, and treating one
  // as a file surface would turn every 官网 field into a download.
  assert.ok(!FILE_TYPES.has('url'));
});

test('displayWidth counts a CJK label as the two columns it occupies', async () => {
  const { displayWidth } = await import('../scripts/corpus-audit.mjs');
  // Counting characters is what makes a column cap look satisfied while the table still
  // overflows: 「任务说明与备注信息」 is nine characters and eighteen columns.
  assert.equal(displayWidth('任务说明与备注信息'), 18);
  assert.equal(displayWidth('Status'), 6);
  assert.equal(displayWidth('面积(公顷)'), 10);  // ASCII parens stay one column each
  assert.equal(displayWidth('面积（公顷）'), 12); // full-width ones do not
});

test('auditContract fires each reachability rule, and stops when the capability arrives', async () => {
  const { auditContract } = await import('../scripts/corpus-audit.mjs');
  const contract = {
    entities: [{
      name: 'Order',
      label: '订单',
      primaryField: 'code',
      fields: [
        { name: 'code', label: '编号', type: 'text' },
        { name: 'total', label: '金额', type: 'currency' },
        { name: 'status', label: '状态', type: 'text' },
      ],
    }],
    stateMachines: [{
      entity: 'Order', field: 'status', lifecycle: true,
      states: ['new', 'paid'], transitions: [{ from: ['new'], to: 'paid' }],
    }],
    actions: [{ id: 'refund', label: '退款', entity: 'Order', type: 'run_workflow' }],
    roles: [{ id: 'admin', entityPermissions: { Order: { read: true } } }],
    defaultRole: 'admin',
    views: [{
      id: 'orders', path: '/orders', title: '订单', archetype: 'EntityList',
      columns: ['code', 'total'], entities: ['Order'], actions: [], regions: [],
    }],
  };

  // A Form reaches neither the commands nor the machine: it creates a record and shows
  // none, so there is nothing on the page to run 退款 against or to advance.
  //
  // This used to be asserted with a Calendar, and the fixture had to move when the
  // calendar learned to open the record it draws — which is the point of writing the
  // rules against the capability table rather than against a list of kinds. The rule did
  // not change; what a Calendar can do did.
  const onForm = auditContract(contract, { orders: 'Form' });
  const rules = onForm.map(finding => finding.rule);
  assert.ok(rules.includes('action-unreachable'), 'a custom command on a form-only entity is unreachable');
  assert.ok(rules.includes('lifecycle-unreachable'));

  // And a Calendar now reaches both, because its entries open the record.
  const onCalendar = auditContract(contract, { orders: 'Calendar' }).map(finding => finding.rule);
  assert.ok(!onCalendar.includes('lifecycle-unreachable'),
    'a schedule that opens its record reaches the lifecycle on it');
  assert.ok(!onCalendar.includes('action-unreachable'));

  // A List reaches both, so neither is a finding.
  const onList = auditContract(contract, { orders: 'List' });
  const listRules = onList.map(finding => finding.rule);
  assert.ok(!listRules.includes('action-unreachable'));
  assert.ok(!listRules.includes('lifecycle-unreachable'),
    'the lifecycle stepper in the list record dialog is what makes this reachable');
  assert.ok(!listRules.includes('numeric-column-unaligned'), '金额 is right-aligned on a List');

  // An entity no View names is the contract's own scope, not the renderer's. It has to be
  // an entity some role can actually read: an entity nobody may read is not missing from
  // the product, it is deliberately absent from it.
  const orphaned = auditContract(
    {
      ...contract,
      entities: [...contract.entities, { name: 'Ghost', label: '幽灵', fields: [{ name: 'x' }] }],
      roles: [{ id: 'admin', entityPermissions: { Order: { read: true }, Ghost: { read: true } } }],
    },
    { orders: 'List' },
  );
  const ghost = orphaned.find(finding => finding.entity === 'Ghost');
  assert.equal(ghost.rule, 'entity-unreachable');
  assert.equal(ghost.owner, 'contract');
  assert.equal(ghost.kind, undefined, 'an entity nothing surfaces has no kind to be classified by');
});

test('every finding about a View says which kind that View rendered as', async () => {
  const { auditContract, summarize } = await import('../scripts/corpus-audit.mjs');
  // The classification is the difference between "115 P2 findings" and "115 P2 findings,
  // all on List" — the second sentence says where to go. Six of the eight view-scoped
  // rules used to omit it, so the published breakdown was `{ undefined: ... }` for most
  // of the corpus; it is derived centrally now, which is what this guards.
  const wide = Array.from({ length: 12 }, (_, index) => ({
    name: `f${index}`, label: `字段${index}`, type: index === 1 ? 'currency' : 'text',
  }));
  const contract = {
    entities: [{ name: 'Order', label: '订单', primaryField: 'f0', fields: wide }],
    stateMachines: [], actions: [],
    roles: [{ id: 'admin', entityPermissions: { Order: { read: true } } }],
    defaultRole: 'admin',
    views: [
      {
        id: 'board', path: '/b', title: '看板', archetype: 'KanbanBoard', entities: ['Order'],
        actions: [], regions: [{ title: '进行中' }, { title: '已完成' }],
      },
      { id: 'sheet', path: '/s', title: '表', archetype: 'EntityList', entities: ['Order'], actions: [], regions: [] },
    ],
  };
  const findings = auditContract(contract, { board: 'Detail', sheet: 'List' });
  assert.ok(findings.length > 0);
  for (const finding of findings.filter(one => one.view)) {
    assert.equal(finding.kind, finding.view === 'board' ? 'Detail' : 'List',
      `${finding.rule} must name the kind its View rendered as`);
  }
  // And the summary counts them under that kind rather than under `undefined`.
  const byKind = summarize([{ status: 'passed', findings }]).byFindingKind;
  assert.ok(!('undefined' in byKind), 'a view-scoped finding is never classified as undefined');
  assert.ok(byKind.List > 0 && byKind.Detail > 0);
});

test('a lead machine in a product with no back office is the pack\'s finding, not the renderer\'s', async () => {
  const { auditContract } = await import('../scripts/corpus-audit.mjs');
  // The shape 31 ToC packs actually have: a landing page and a submission form, over a
  // lead entity carrying an operational machine that somebody else's back office drives.
  const contract = {
    entities: [{ name: 'Lead', label: '留资', fields: [{ name: 'name', type: 'text' }, { name: 'state', type: 'text' }] }],
    stateMachines: [{
      entity: 'Lead', field: 'state', lifecycle: true,
      states: ['new', 'contacted'], transitions: [{ from: ['new'], to: 'contacted' }],
    }],
    actions: [{ id: 'convert', label: '转化', entity: 'Lead', type: 'run_workflow' }],
    roles: [{ id: 'visitor', entityPermissions: { Lead: { read: true, create: true } } }],
    defaultRole: 'visitor',
    views: [
      { id: 'home', path: '/', title: '首页', archetype: 'LandingPage', columns: [], entities: ['Lead'], actions: [], regions: [] },
      { id: 'signup', path: '/signup', title: '登记', archetype: 'FormView', columns: [], entities: ['Lead'], actions: ['create'], regions: [] },
    ],
  };
  const kinds = { home: 'Dashboard', signup: 'Form' };

  const consumer = auditContract(contract, kinds, { audience: 'toc' });
  const life = consumer.find(finding => finding.rule === 'lifecycle-unreachable');
  assert.ok(life, 'the transitions really are unreachable — the finding must still be made');
  assert.equal(life.owner, 'contract',
    'a transition control on a landing page is a visitor advancing their own lead; no '
    + 'shared-renderer change can fix this without making the product wrong');
  assert.match(life.detail, /landing page/u, 'and it must say why it is not the renderer\'s');
  assert.equal(consumer.find(finding => finding.rule === 'action-unreachable').owner, 'contract');

  // The same contract in a back office has no finding at all: `ViewRenderer` sends a ToB
  // Dashboard to `DashboardView`, whose preview rows open the record and carry the
  // stepper. Same contract, same kinds, different component — which is the whole reason
  // the capability lookup is bound to the audience.
  const backOffice = auditContract(contract, kinds, { audience: 'tob' });
  assert.ok(!backOffice.some(finding => finding.rule === 'lifecycle-unreachable'),
    'a ToB dashboard card opens its record, so the machine on it is reachable');
  assert.ok(!backOffice.some(finding => finding.rule === 'action-unreachable'));

  // A submission form is the other place with nowhere to put the control, and this one is
  // not about audience: a Form draws no record, so there is nothing on screen to advance.
  // Attributed to the contract in a back office for exactly the same reason as the
  // landing page — the fix is a surface the pack does not have.
  const formOnly = auditContract(
    { ...contract, views: [contract.views[1]] }, { signup: 'Form' }, { audience: 'tob' },
  );
  const onForm = formOnly.find(finding => finding.rule === 'lifecycle-unreachable');
  assert.ok(onForm, 'the transitions are still unreachable');
  assert.equal(onForm.owner, 'contract');
  assert.match(onForm.detail, /submission form/u);

  // And one operator surface **over this entity** is enough to make it reachable, which is
  // the case the reattribution must not swallow.
  const withOperator = auditContract(
    { ...contract, views: [...contract.views, {
      id: 'inbox', path: '/inbox', title: '收件箱', archetype: 'EntityList',
      columns: ['name'], entities: ['Lead'], actions: ['update'], regions: [],
    }] },
    { ...kinds, inbox: 'List' },
    { audience: 'toc' },
  );
  assert.ok(!withOperator.some(finding => finding.rule === 'lifecycle-unreachable'),
    'a List over the same entity reaches the machine, so there is no finding to attribute');

  // ...and a List over a *different* entity is not, which is the bug the entity-level test
  // exists to fix. `toc/startup-launch-portal` is this exact shape: a Waitlist on a landing
  // page and a signup form, and one unrelated List elsewhere in the product. An app-level
  // reading called that the renderer's and sent someone looking for a component fix for a
  // surface that does not exist.
  const unrelatedList = auditContract(
    {
      ...contract,
      entities: [...contract.entities, { name: 'Post', label: '文章', fields: [{ name: 'title', type: 'text' }] }],
      roles: [{ id: 'visitor', entityPermissions: { Lead: { read: true, create: true }, Post: { read: true } } }],
      views: [...contract.views, {
        id: 'blog', path: '/blog', title: '博客', archetype: 'EntityList',
        columns: ['title'], entities: ['Post'], actions: [], regions: [],
      }],
    },
    { ...kinds, blog: 'List' },
    { audience: 'toc' },
  );
  const stillTheirs = unrelatedList.find(finding => finding.rule === 'lifecycle-unreachable');
  assert.ok(stillTheirs, 'the Lead machine is still unreachable — a blog does not drive it');
  assert.equal(stillTheirs.owner, 'contract',
    'ownership is a question about this entity\'s surfaces, not about the app\'s');

  // The same predicate owns the media rules, because it is the same question: a picture on
  // an entity that is only ever a submission has no surface to be shown on.
  const withMedia = {
    ...contract,
    entities: [{
      ...contract.entities[0],
      fields: [...contract.entities[0].fields, { name: 'shot', type: 'image' }, { name: 'doc', type: 'file' }],
    }],
  };
  const media = auditContract(withMedia, kinds, { audience: 'toc' });
  // The landing page *does* render a photograph — the first entity that declares one fills
  // half its hero — so there is no image finding here at all, and that is the direction
  // this assertion is guarding: attribution must not be reached for by weakening a rule.
  assert.ok(!media.some(finding => finding.rule === 'image-unrendered'),
    'the ToC hero renders the picture, so nothing is unrendered');
  assert.equal(media.find(finding => finding.rule === 'attachment-unrendered')?.owner, 'contract',
    'a visitor\'s upload has no surface a public landing page should offer it on');

  // A submission form on its own renders neither, in either audience, and owes both to the
  // pack: it draws no record.
  const mediaOnForm = auditContract(
    { ...withMedia, views: [contract.views[1]] }, { signup: 'Form' }, { audience: 'tob' },
  );
  assert.equal(mediaOnForm.find(finding => finding.rule === 'image-unrendered')?.owner, 'contract');
  assert.equal(mediaOnForm.find(finding => finding.rule === 'attachment-unrendered')?.owner, 'contract');

  // And a back office renders both, so neither is a finding: a ToB dashboard card carries
  // a thumbnail, and the record it opens writes the file as an anchor.
  const backOffice2 = auditContract(withMedia, kinds, { audience: 'tob' });
  assert.ok(!backOffice2.some(finding => ['image-unrendered', 'attachment-unrendered'].includes(finding.rule)),
    'a ToB Dashboard shows the picture and offers the file');
});

test('auditContract reports a flattened archetype only when the contract could have honoured it', async () => {
  const { auditContract } = await import('../scripts/corpus-audit.mjs');
  const base = {
    stateMachines: [], actions: [], roles: [], views: [{
      id: 'shots', path: '/shots', title: '影像', archetype: 'GalleryView',
      columns: [], entities: ['Shot'], actions: [], regions: [],
    }],
  };
  const withPhoto = {
    ...base,
    entities: [{ name: 'Shot', label: '影像', fields: [{ name: 'photo', label: '照片', type: 'image' }] }],
  };
  const withoutPhoto = {
    ...base,
    entities: [{ name: 'Shot', label: '影像', fields: [{ name: 'note', label: '备注', type: 'text' }] }],
  };
  const flattened = auditContract(withPhoto, { shots: 'List' }).map(finding => finding.rule);
  assert.ok(flattened.includes('archetype-flattened'));
  // No picture to show: routing this to a card grid would be a grid of empty frames, so
  // the table is the right answer and there is nothing to report.
  const honest = auditContract(withoutPhoto, { shots: 'List' }).map(finding => finding.rule);
  assert.ok(!honest.includes('archetype-flattened'));
  // And once it renders as a Gallery, the finding is gone.
  const fixed = auditContract(withPhoto, { shots: 'Gallery' }).map(finding => finding.rule);
  assert.ok(!fixed.includes('archetype-flattened'));
  assert.ok(!fixed.includes('image-unrendered'));
});

test('a corpus manifest names every pack exactly once', async () => {
  const { summarize } = await import('../scripts/corpus-audit.mjs');
  const summary = summarize([
    { pack: 'tob/a', status: 'passed', findings: [{ rule: 'x', severity: 'P1', owner: 'renderer' }], kinds: { List: 2 } },
    { pack: 'toc/b', status: 'failed', stage: 'brief', findings: [] },
  ]);
  assert.equal(summary.packs, 2);
  assert.equal(summary.passed, 1);
  assert.equal(summary.failed, 1);
  assert.equal(summary.findings, 1);
  assert.equal(summary.byOwner.renderer, 1);
  assert.equal(new Set(summary.results.map(record => record.pack)).size, summary.results.length);
});

test('a document typed as a locator still reaches the file surface, and a link on a table does not', async () => {
  const { canonicalKindFor } = await import('../scripts/archetype-map.mjs');
  const { isFileType, isAttachmentType, ATTACHMENT_TYPES, FILE_TYPES } = await import(
    '../scripts/render-capabilities.mjs');
  // `Contract` in creator-campaign-management: fileName/fileType/fileSize as text and
  // select, and the document itself as `filePath: url`. Six of the corpus's nine
  // FileManagerViews are shaped this way, so requiring `type: "file"` degraded two
  // thirds of the declared file surfaces back to a table printing a URL in a cell.
  const contract = {
    entities: [{
      name: 'Contract',
      fields: [
        { name: 'fileName', type: 'text' },
        { name: 'fileType', type: 'select' },
        { name: 'filePath', type: 'url' },
      ],
    }],
    stateMachines: [],
  };
  assert.equal(canonicalKindFor({ archetype: 'FileManagerView', entities: ['Contract'] }, contract), 'Attachments');
  // The archetype is what makes it a document. The same field on a plain list is a link.
  assert.equal(canonicalKindFor({ archetype: 'EntityList', entities: ['Contract'] }, contract), 'List');
  assert.ok(isAttachmentType('url'));
  assert.ok(!isFileType('url'), 'a url is not a file everywhere — only where files were asked for');
  for (const type of FILE_TYPES) assert.ok(ATTACHMENT_TYPES.has(type));
});

test('the mapper and the capability table read one definition of each field type, not two', async () => {
  const map = await readFile(path.join(ROOT, 'scripts/archetype-map.mjs'), 'utf8');
  // Both modules used to declare their own IMAGE_TYPES/FILE_TYPES. A type added to one
  // routed a View to a component that would not render it, silently.
  assert.match(map, /from '\.\/render-capabilities\.mjs'/u);
  assert.ok(!/^const (IMAGE|FILE|ATTACHMENT)_TYPES = new Set/mu.test(map),
    'archetype-map restates a type set that render-capabilities already owns');
});

test('the corpus driver pins the pack by path, because --pack is only a hint', async () => {
  const driver = await readFile(path.join(ROOT, 'scripts/corpus-audit.mjs'), 'utf8');
  // Measured over a quarter of the corpus: 32 packs in 104 compiled a *different* pack
  // than the row named, because `forge scaffold` re-resolves the pack from the prompt
  // text. Ten landed on the generic `toc/professional-landing`; five crossed audience.
  // A manifest whose rows measure other packs is not coverage, so the driver must name
  // the definition by path and not by hint.
  assert.match(driver, /'--local-pack'/u,
    'the corpus driver must pin the pack with --local-pack, not --pack');
  assert.ok(!/'brief',[^\]]*'--pack'/u.test(driver),
    'the corpus driver still briefs with --pack, which forge is free to re-resolve');
});

test('the registry parser reads the registry the renderer actually emits', async () => {
  const { extractRegistryKinds } = await import('../scripts/corpus-audit.mjs');
  // `render-app.mjs` writes the map with `JSON.stringify`, so keys and values are
  // double-quoted. The parser matched single quotes only, found nothing, and returned
  // `{}` — which is not an error, so `registry-drift` (P0) could not fire once in 416
  // packs. A rule that cannot fail is worse than one that is absent.
  const emitted = [
    "export const CANONICAL_KIND: Record<string, CanonicalKind> = {",
    '  "hotel-home": "Dashboard",',
    '  "stay-inquiry": "Form"',
    '};',
  ].join('\n');
  assert.deepEqual(extractRegistryKinds(emitted), { 'hotel-home': 'Dashboard', 'stay-inquiry': 'Form' });
  // And the hand-written single-quoted form still parses, so the parser is a reader and
  // not a second, silent style assertion.
  const singles = "export const CANONICAL_KIND = {\n  'a': 'List'\n};";
  assert.deepEqual(extractRegistryKinds(singles), { a: 'List' });
  assert.equal(extractRegistryKinds('no registry here'), null);
});

test('a scaffold that says no is quoted on why, not on its progress log', async () => {
  const { failureText, packDefectsOf } = await import('../scripts/corpus-audit.mjs');
  // Both binaries write the verdict to stdout and narration to stderr, so the old
  // `(err || out)` always yielded the narration: every failed row in the first manifest
  // carried a cheerful progress line where its reason belonged.
  const verdict = JSON.stringify({
    status: 'blocked',
    stage: 'forge-scaffold',
    forgeResult: { status: 'blocked', stage: 'localization', packId: 'toc/professional-landing', reason: 'The pack is written in sv-SE and this product speaks en-US.' },
  });
  const text = failureText({ out: verdict, err: 'scaffold: rendering views...\n' });
  assert.match(text, /localization/u, 'the stage that refused must survive into the manifest');
  assert.match(text, /sv-SE/u, 'the reason must survive into the manifest');
  assert.doesNotMatch(text, /rendering views/u, 'the manifest must not quote the progress log as the reason');
  // No verdict to read: fall back rather than lose the output entirely.
  assert.equal(failureText({ out: '', err: 'ENOENT' }), 'ENOENT');

  // forge emits packDefects as `{ count, packId, detail: [...] }`. The old regex looked
  // for an array literal, matched nothing, and threw away every requirement gap forge
  // had already found.
  const withDefects = JSON.stringify({ status: 'ok', packDefects: { count: 2, packId: 'tob/x', detail: ['a', 'b'] } });
  assert.deepEqual(packDefectsOf(withDefects), ['a', 'b']);
  assert.equal(packDefectsOf(JSON.stringify({ status: 'ok', packDefects: { count: 0, detail: [] } })), null);
  assert.deepEqual(packDefectsOf(JSON.stringify({ packDefects: ['flat'] })), ['flat']);
  assert.equal(packDefectsOf('not json'), null);
});

test('a Dashboard renders through two components, and the capability table knows which', async () => {
  const { capabilitiesOf } = await import('../scripts/render-capabilities.mjs');
  const renderer = await readFile(path.join(ROOT, 'template-fragment/view-renderer/ViewRenderer.tsx'), 'utf8');
  // The routing branch this exists to describe.
  assert.match(renderer, /AUDIENCE === 'toc'/u);
  assert.match(renderer, /ToCLandingView/u);
  const landing = await readFile(path.join(ROOT, 'template-fragment/structures/toc-landing-view.tsx'), 'utf8');
  const dashboard = await readFile(path.join(ROOT, 'template-fragment/structures/dashboard-view.tsx'), 'utf8');
  // Both halves of the branch must read declared regions, and both must be *claimed* to.
  for (const [name, source] of [['toc-landing-view', landing], ['dashboard-view', dashboard]]) {
    assert.match(source, /view\.regions/u, `${name}.tsx drops the View's declared regions`);
  }
  assert.equal(capabilitiesOf('Dashboard', 'toc').regions, true);
  assert.equal(capabilitiesOf('Dashboard', 'tob').regions, true);
  // The override must describe the landing page honestly, not copy the back office.
  assert.equal(capabilitiesOf('Dashboard', 'toc').records, 'sections');
  assert.equal(capabilitiesOf('Dashboard', 'tob').records, 'stat-cards');
  // An unknown audience falls back to the base table rather than throwing.
  assert.equal(capabilitiesOf('Dashboard').records, 'stat-cards');
  assert.equal(capabilitiesOf('List', 'toc').records, 'table');
  // Anything the toc override claims must be greppable in the component it describes,
  // same guard as the base table gets.
  // `cardGrid` is matched on the column rule, not on the gap: the gap is a pack token
  // now (`LANDING_GAP`, floored on `--business-space-region`) and a marker pinned to one
  // hardcoded value stopped describing the component the moment it was themed. What
  // makes a card grid a card grid is that it has more than one column.
  const TOC_MARKERS = {
    regions: /view\.regions/u,
    cardGrid: /grid sm:grid-cols-2/u,
    loadingState: /LoadingLines/u,
    heroFacts: /FieldChips/u,
    viewDirectory: /DirectorySection/u,
    callToAction: /CTA_PRIMARY/u,
  };
  const toc = capabilitiesOf('Dashboard', 'toc');
  for (const [capability, marker] of Object.entries(TOC_MARKERS)) {
    if (toc[capability]) {
      assert.match(landing, marker, `toc Dashboard claims ${capability} but toc-landing-view.tsx has no sign of it`);
    }
  }
  // The branch is also where a capability is deliberately *withheld*, and that direction
  // needs a guard of its own or the two halves silently converge. A ToB dashboard card
  // opens a record and can drive its lifecycle; a landing page must not, because the
  // person reading it is the one the state is about — a stepper there publishes
  // 待审核/已转化 and hands the visitor the button that advances their own lead.
  assert.equal(capabilitiesOf('Dashboard', 'tob').transitions, true);
  assert.equal(capabilitiesOf('Dashboard', 'tob').customActions, true);
  assert.equal(toc.transitions, false);
  assert.equal(toc.customActions, false);
  assert.doesNotMatch(landing, /<LifecycleStepper|<RecordDetailDialog/u,
    'a consumer landing page must not open an operational record dialog');
});

test('the audit asks the capability table which audience it is auditing', async () => {
  const driver = await readFile(path.join(ROOT, 'scripts/corpus-audit.mjs'), 'utf8');
  // `meta.audience` was accepted, documented in the JSDoc and read by nothing, so every
  // rule asked the ToB table what a ToC app renders.
  assert.match(driver, /capabilitiesOf\(kindOf\(viewId\), meta\.audience\)/u,
    'the audit must bind the capability lookup to the audience it was given');
  assert.ok(!/capabilitiesOf\(kind(Of\(view\.id\))?\)/u.test(driver),
    'an audience-blind capabilitiesOf call remains in the audit');
});

test('a file library finds its document even when the document is typed as a locator', async () => {
  const list = await listSurfaceSource();
  // The routing decision said `Attachments`, the layout said `files`, and then the row
  // looked for `isFileField` — which excludes `url` — found nothing, and rendered an
  // em-dash where the download belongs. Browser-verified on
  // tob/creator-campaign-management, whose `Contract.filePath` is typed `url`.
  assert.match(list, /layout === 'files'[\s\S]{0,240}isAttachmentField/u,
    'the files layout must fall back to an attachment-typed field for its document');
  // ...and only there: a `url` column in an ordinary table is a link, not a download.
  //
  // Read off `fileFieldCandidate`, which is what this declaration is now called: picking
  // the field and deciding whether any record fills it are two questions, and the second
  // one needs the rows, which are fetched two hundred lines further down. The widening
  // this test pins is still the first question and still lives here — see
  // file-column-when-filled.test.mjs for the second.
  const strictLine = list.match(/const fileFieldCandidate = [\s\S]*?;\n/u)?.[0] ?? '';
  assert.match(strictLine, /isFileField/u, 'the non-files layouts must keep the strict file test');
});

test('--skip-install skips the download too, not just the install', async () => {
  const scaffold = await readFile(path.join(ROOT, 'scripts/scaffold.mjs'), 'utf8');
  const runner = await readFile(path.join(ROOT, 'scripts/lib/run-forge.mjs'), 'utf8');
  const { assetPaths } = await import('../scripts/lib/assets.mjs');
  // The flag has to reach three places or it only half works: nocode must not call
  // `forge install`, the forge child must be told to skip the prewarm, and the runner
  // must actually be able to pass an environment to that child.
  assert.match(scaffold, /skipInstall\s*\?\s*\{\s*env:\s*\{\s*DAJGO_SKIP_PREWARM/u,
    'scaffold must disable the dependency prewarm when it has been told not to install');
  assert.match(runner, /env: env \? \{ \.\.\.process\.env, \.\.\.env \} : process\.env/u,
    'runForge must forward an env override to the forge child');
  assert.match(scaffold, /if \(skipInstall\) \{[\s\S]*?status: 'skipped'/u,
    'scaffold must not run `forge install` under --skip-install');
  // And the switch has to be the one forge reads. This asserts against forge's own
  // source rather than trusting the name: a renamed variable there would otherwise
  // leave a corpus sweep quietly paying for 416 discarded dependency downloads again.
  const { scripts } = await assetPaths();
  const createApp = await readFile(path.join(scripts, 'create-vite-app.mjs'), 'utf8');
  assert.match(createApp, /process\.env\.DAJGO_SKIP_PREWARM/u,
    'forge no longer honours DAJGO_SKIP_PREWARM — the corpus sweep is paying for prewarms again');
  assert.match(createApp, /pnpm', \['fetch'/u, 'the prewarm this guards is gone; re-point the guard');
});

test('two Views that compile to one component collide even when their routes differ', async () => {
  const { auditContract } = await import('../scripts/corpus-audit.mjs');
  const contract = {
    entities: [{ name: 'Ticket', fields: [{ name: 'title', type: 'text' }] }],
    roles: [{ id: 'admin', entityPermissions: { Ticket: { read: true } } }],
    defaultRole: 'admin',
    stateMachines: [],
    actions: [],
    views: [
      { id: 'queue', path: '/queue', title: 'A', entities: ['Ticket'], columns: ['title'], actions: [] },
      { id: 'queue', path: '/backlog', title: 'B', entities: ['Ticket'], columns: ['title'], actions: [] },
    ],
  };
  // Distinct routes, one id. The registry is an object literal keyed by id: the second
  // entry overwrites the first and /backlog renders as /queue, with /queue's kind.
  const kinds = { queue: 'List' };
  const collisions = auditContract(contract, kinds).filter(f => f.rule === 'route-collision');
  assert.equal(collisions.length, 1, 'a duplicate View id must be reported');
  assert.match(collisions[0].detail, /share the id/u);

  // And the route half still fires on its own.
  const sameRoute = {
    ...contract,
    views: [
      { id: 'a', path: '/x', title: 'A', entities: ['Ticket'], columns: ['title'], actions: [] },
      { id: 'b', path: '/x', title: 'B', entities: ['Ticket'], columns: ['title'], actions: [] },
    ],
  };
  const routes = auditContract(sameRoute, { a: 'List', b: 'List' }).filter(f => f.rule === 'route-collision');
  assert.equal(routes.length, 1);
  assert.match(routes[0].detail, /shares route/u);

  // Two Views that declare no path at all are a contract that never said where they go,
  // not two Views fighting over one route.
  const pathless = {
    ...contract,
    views: [
      { id: 'a', title: 'A', entities: ['Ticket'], columns: ['title'], actions: [] },
      { id: 'b', title: 'B', entities: ['Ticket'], columns: ['title'], actions: [] },
    ],
  };
  assert.equal(
    auditContract(pathless, { a: 'List', b: 'List' }).filter(f => f.rule === 'route-collision').length,
    0);
});

/* -------------------------------------------------------------------------
 * The shared visual foundation. Every one of these guards a failure that is
 * silent: no exception, no type error, no red in a browser — just a page that
 * quietly stops being themed, or a control nobody can reach by keyboard.
 * ---------------------------------------------------------------------- */

const DESIGN_SYSTEM = 'template-fragment/structures/design-system.ts';

async function visualFoundation() {
  const source = await readFile(path.resolve(ROOT, DESIGN_SYSTEM), 'utf8');
  return { source, code: source.replace(/^\s*\/\/.*$/gmu, ''), vocabulary: await import(`../${DESIGN_SYSTEM}`) };
}

// Every `.tsx`/`.ts` the renderer ships into an app, plus the generator that writes the
// shell around them. One list, so a new structure is covered the day it is added.
async function rendererSources() {
  const dir = path.resolve(ROOT, 'template-fragment/structures');
  const names = (await readdir(dir)).filter(name => /\.tsx?$/u.test(name));
  const files = await Promise.all(names.map(async name => [
    `structures/${name}`, await readFile(path.join(dir, name), 'utf8'),
  ]));
  files.push(['view-renderer/ViewRenderer.tsx', await readFile(
    path.resolve(ROOT, 'template-fragment/view-renderer/ViewRenderer.tsx'), 'utf8')]);
  files.push(['scripts/render-app.mjs', await readFile(
    path.resolve(ROOT, 'scripts/render-app.mjs'), 'utf8')]);
  assert.ok(files.length > 10, 'the renderer source list came back suspiciously short');
  return files;
}

test('every class in the shared vocabulary is a literal Tailwind can find in the file', async () => {
  // The one bug in this file that a type checker, a linter, a test that reads the
  // module and a browser console are all silent about. Tailwind v4 extracts candidates
  // from raw file text, so a class name that only becomes whole once the module has run
  // exists in no stylesheet: the element renders unstyled and nothing anywhere says so.
  //
  // Not hypothetical. Written as `'hover:shadow-[' + SHADOW_SURFACE + ']'` — which is
  // how the rest of this file wraps a long class — both elevation constants compiled to
  // nothing. Confirmed against Tailwind's own scanner (@tailwindcss/oxide 4.1.14): 534
  // candidates extracted from the file, and neither of those two among them.
  //
  // So this asserts Tailwind's rule, against the module's real values: split every
  // exported class string on whitespace and require each token to appear verbatim in the
  // source. Wrapping between class names stays legal, because the break lands where a
  // space already was; wrapping inside one does not.
  const { code, vocabulary } = await visualFoundation();
  let tokens = 0;
  for (const [name, value] of Object.entries(vocabulary)) {
    assert.equal(typeof value, 'string', `${name} must be a class string`);
    for (const token of value.split(/\s+/u).filter(Boolean)) {
      tokens += 1;
      assert.ok(code.includes(token),
        `${name} resolves to "${token}", which appears nowhere in the file as written and `
          + 'so is in no stylesheet — keep each class name contiguous and compose with cn()');
    }
  }
  assert.ok(tokens > 100, `only ${tokens} class tokens checked — the vocabulary did not load`);
});

test('a pack can loosen the rhythm but never collapse it, and never lose it to a rename', async () => {
  // The four axes `compile-theme.mjs` emits per pack. Colour was the only one the
  // renderer read: 416 packs shipped 416 typography pairings, spacing scales and radius
  // choices, and every page drew the same hardcoded `p-6 sm:p-8` / `text-2xl` / no shadow.
  const { source, vocabulary } = await visualFoundation();
  const all = Object.values(vocabulary).join(' ');
  for (const token of [
    '--business-font-display', '--business-font-utility',
    '--business-space-inline', '--business-space-stack', '--business-space-region',
    '--business-radius-surface', '--business-shadow-surface', '--business-shadow-overlay',
  ]) {
    assert.ok(all.includes(token), `${token} is compiled per pack and read by nothing`);
  }

  // Every reference carries a fallback. The failure this guards is a rename in the
  // compiler: `var(--renamed)` with no fallback resolves to nothing and the property is
  // dropped, so a page loses its padding rather than falling back to a floor. With a
  // fallback the same rename costs the pack's *variation*, not the layout.
  for (const [name, value] of Object.entries(vocabulary)) {
    for (const reference of value.match(/var\(--business-[a-z-]+[^)]*\)?/gu) ?? []) {
      assert.match(reference, /var\(--business-[a-z-]+,/u,
        `${name} reads ${reference} with no fallback — a renamed token would drop the rule`);
    }
  }

  // And the floor itself. 161 of 416 packs classify as `compact` (inline/stack/region =
  // 0.5/0.75/1rem); binding page padding straight to `region` hands a third of the
  // library a 1rem desktop gutter. `max()` lets an `airy` pack breathe without letting a
  // compact one squeeze the page shut.
  for (const [name, value] of Object.entries(vocabulary)) {
    for (const token of value.split(/\s+/u)) {
      if (!/--business-space-/u.test(token)) continue;
      assert.match(token, /max\(/u,
        `${name} binds ${token} straight to a spacing token — a compact pack collapses it`);
    }
  }
});

test('every shipped template fragment is well-formed, because a merge can concatenate one twice', async () => {
  // The base of this branch (merge a7bebad) shipped an `entity-list-view.tsx` that did
  // not compile: the merge kept *both* sides' copy of the table block, so the file held
  // two `</TableBody>` for one `<TableBody>`, and the second copy's opening `{/*` was
  // consumed while its `*/}` survived — `tsc` in a scaffolded app answered TS1381 and
  // TS17002. Every product with a List View would have failed typecheck.
  //
  // Nothing caught it. These fragments are shipped as *source text* that `render-app.mjs`
  // copies into a generated app, so no test in this suite ever parses them, and the suite
  // has no dependencies to parse them with (`package.json` declares none, deliberately).
  //
  // So: two necessary conditions a parser would check, both computable with counting, both
  // measured to fire on that exact file and to be silent on all 18 fragments as they stand.
  // Deliberately *not* a general JSX balance check — the heuristics needed to tell a
  // self-closing `<span … />` from an open one produced false failures on 5 of 18 healthy
  // fragments when tried, and a flaky invariant is worse than a narrow one.
  const fragmentRoot = path.resolve(ROOT, 'template-fragment');
  const files = (await readdir(fragmentRoot, { recursive: true, withFileTypes: true }))
    .filter(entry => entry.isFile() && entry.name.endsWith('.tsx'))
    .map(entry => path.join(entry.parentPath ?? entry.path, entry.name));
  assert.ok(files.length >= 15, `expected the structure fragments, found ${files.length}`);

  // Tags that JSX never self-closes, so an opener and a closer are the same count. The
  // list is a whitelist rather than "every tag in the file" for the reason above.
  const BLOCK_TAGS = [
    'Table', 'TableBody', 'TableHeader', 'TableRow',
    'section', 'main', 'header', 'nav', 'ul', 'ol', 'form', 'dl', 'tbody', 'thead', 'tr',
  ];
  // Comments and string literals mention tags in prose; they are not markup. Stripping is
  // safe here only because the comment-delimiter check below runs on the raw text first —
  // if the delimiters were unbalanced, stripping would be the thing that is unreliable.
  const stripProse = source => source
    .replace(/\{\/\*[\s\S]*?\*\/\}/gu, ' ')
    .replace(/\/\*[\s\S]*?\*\//gu, ' ')
    .replace(/^\s*\/\/.*$/gmu, ' ')
    .replace(/'(?:[^'\\\n]|\\.)*'/gu, "''")
    .replace(/"(?:[^"\\\n]|\\.)*"/gu, '""')
    .replace(/`(?:[^`\\]|\\.)*`/gu, '``');

  for (const file of files) {
    const source = await readFile(file, 'utf8');
    const name = path.relative(fragmentRoot, file);

    const opened = (source.match(/\{\/\*/gu) ?? []).length;
    const closed = (source.match(/\*\/\}/gu) ?? []).length;
    assert.equal(opened, closed,
      `${name} has ${opened} "{/*" and ${closed} "*/}" — an unterminated JSX comment does not compile`);

    const markup = stripProse(source);
    for (const tag of BLOCK_TAGS) {
      const opens = (markup.match(new RegExp(`<${tag}(?=[\\s>])`, 'gu')) ?? []).length;
      const closes = (markup.match(new RegExp(`</${tag}>`, 'gu')) ?? []).length;
      assert.equal(opens, closes,
        `${name} opens <${tag}> ${opens} times and closes it ${closes} times`);
    }
  }
});

test('nothing in the renderer hardcodes a colour or a colour scheme', async () => {
  // `business-theme.css` re-declares `--business-color-*`, the chart colours, the status
  // family, `--destructive` and both shadows under `:root:root.dark`, so `bg-card`,
  // `text-muted-foreground` and `border` already flip. A `dark:` variant would pin one
  // idea of dark over all 416 packs, and a palette class would ignore the pack entirely.
  //
  // Comments are stripped first: the rule is stated in prose in `design-system.ts`, and
  // a test that cannot tell a rule from its violation would fail on its own explanation.
  const PALETTE = /\b(?:bg|text|border|ring|from|via|to|fill|stroke|decoration|accent|caret|divide|placeholder|outline)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/u;
  for (const [name, text] of await rendererSources()) {
    const code = text.replace(/^\s*\/\/.*$/gmu, '').replace(/\/\*[\s\S]*?\*\//gu, '');
    assert.doesNotMatch(code, /\bdark:/u,
      `${name} styles the dark scheme by hand; the pack's own tokens already flip`);
    assert.doesNotMatch(code, PALETTE,
      `${name} names a Tailwind palette colour, which is the one colour no pack can change`);
  }
});

// The opening tag of a JSX element, from `<` to the `>` that closes it. Not
// `indexOf('>')`: the first `>` in a real control is the arrow of its own `onClick`
// handler, which cut every element short at `onClick={() =>` and reported a button that
// carries a focus ring as carrying nothing.
function openingTag(source, start) {
  let depth = 0;
  let quote = '';
  for (let index = start; index < source.length; index += 1) {
    const character = source[index];
    if (quote) {
      if (character === quote) quote = '';
      continue;
    }
    if (character === '"' || character === "'" || character === '`') quote = character;
    else if (character === '{') depth += 1;
    else if (character === '}') depth -= 1;
    else if (character === '>' && depth === 0) return source.slice(start, index + 1);
  }
  return source.slice(start);
}

test('every hand-rolled control in the renderer takes focus visibly', async () => {
  // Measured before the shared vocabulary: seven raw `<button>` elements across the
  // eighteen files of the fragment, and not one of them had a focus style. A `<button>`
  // with a hover style and no focus style is invisible to a keyboard, which is a whole
  // class of user, and it is the kind of gap nobody holding a mouse ever notices.
  //
  // `<Button>`/`<ActionButton>` are out of scope on purpose — the vendored primitive
  // carries its own ring. This is only about the raw elements the renderer writes.
  const { vocabulary } = await visualFoundation();
  const focused = Object.entries(vocabulary)
    .filter(([, value]) => typeof value === 'string' && value.includes('focus-visible'))
    .map(([name]) => name);
  assert.ok(focused.length >= 8,
    `only ${focused.length} focus-carrying constants found — the scan missed the vocabulary`);
  const FOCUSED = new RegExp(`\\b(?:${focused.join('|')})\\b`, 'u');
  let controls = 0;
  for (const [name, text] of await rendererSources()) {
    // Comments off first: `dashboard-view.tsx` explains at length why a card title is a
    // real `<button>` rather than a clickable wrapper, and the explanation is not markup.
    const code = text.replace(/^\s*\/\/.*$/gmu, '').replace(/\{\/\*[\s\S]*?\*\/\}/gu, '');
    for (const match of code.matchAll(/<button\b/gu)) {
      const element = openingTag(code, match.index);
      controls += 1;
      const inlineRing = /className="(?=[^"]*focus-visible:ring-2\b)(?=[^"]*focus-visible:ring-ring\b)[^"]*"/u;
      assert.ok(FOCUSED.test(element) || inlineRing.test(element),
        `a raw <button> in ${name} has no visible focus style:\n${element}`);
    }
  }
  assert.ok(controls >= 5, `only ${controls} raw controls found — the scan missed the files`);
});

test('the 44px touch floor cannot be spelled out of a control', async () => {
  // `min-h-11` is a browser-QA gate, not a preference, and it used to live in whichever
  // of the five spellings of a button a component happened to copy. It belongs to the
  // base so that no control can be written without it.
  const { source, vocabulary } = await visualFoundation();
  for (const [name, value] of Object.entries(vocabulary)) {
    // `^RECORD_LINK` and not `^RECORD_LINK$`: the link has a two-line variant for cards,
    // and a variant that skips the floor is the floor not being a floor.
    if (!/_ACTION$|^RECORD_LINK/u.test(name)) continue;
    assert.match(value, /(?:^|\s)min-h-11(?:\s|$)/u, `${name} is below the 44px touch floor`);
    assert.match(value, /focus-visible:ring-\[3px\]/u, `${name} does not show keyboard focus`);
  }
  // And the mechanism that keeps it true for the next control: an action is defined *as*
  // the base plus its own paint, never assembled from scratch alongside it.
  for (const [, name, body] of source.matchAll(/export const (\w+_ACTION) = ([^;]+);/gu)) {
    assert.match(body, /^CONTROL_BASE\b/u,
      `${name} does not extend CONTROL_BASE, which is the only place the floor is written`);
  }
});

test('the shared vocabulary has no export nobody imports', async () => {
  // A design system earns its name by being the one place a thing is spelled. An export
  // no component asks for is either a second spelling waiting to drift from the first,
  // or a leftover — this file has already shed three (a raised elevation nothing raised,
  // a column label the table row replaced, a ToB header for a shell with no header row).
  // Composition helpers stay module-private, the way `CONTROL_BASE` does.
  const { vocabulary } = await visualFoundation();
  const consumers = (await rendererSources())
    .filter(([name]) => !name.endsWith('design-system.ts'))
    .map(([, text]) => text).join('\n');
  for (const name of Object.keys(vocabulary)) {
    assert.match(consumers, new RegExp(`\\b${name}\\b`, 'u'),
      `${name} is exported and imported by nothing — inline it or drop the export`);
  }
});

test('a list cell keeps the alignment and the anchor that the merge dropped', async () => {
  // The duplicated half the merge kept was the *stale* one. Between `<TableBody>` and its
  // first `</TableBody>` — the block that actually rendered — the base of this branch had
  // **zero** occurrences of either behaviour below; both lived only in the copy after it,
  // the unreachable one. So the obvious repair, "delete the duplicated block", compiles
  // and silently ships a table that right-aligns nothing and prints signed URLs as text.
  //
  // Which is why this reads the live block rather than the file: searching the whole
  // source passes against the broken base, because the markers are there — in the half
  // the browser never reached. Exactly one `<TableBody>` pair is the previous test's job.
  //
  // Reads `record-table.tsx`, which is where that table body lives now — the repair that
  // stuck extracted it rather than deleting the duplicate in place. A rule bound to the
  // path a thing used to be at is a rule that stops running the day the thing moves, and
  // this one has to keep running: it is the only check on either behaviour.
  const source = await readFile(
    path.resolve(ROOT, 'template-fragment/structures/record-table.tsx'), 'utf8');
  const opensAt = source.indexOf('<TableBody>');
  const closesAt = source.indexOf('</TableBody>');
  assert.ok(opensAt !== -1 && closesAt > opensAt, 'no <TableBody> block to read');
  const body = source.slice(opensAt, closesAt);

  // 1. Money and quantities right-align on tabular figures. `field-render.tsx` owns the
  //    class; the table has to ask for it, and the surviving copy did not.
  assert.match(body, /isNumericField\(field\.type\) \? NUMERIC_CELL_CLASS : undefined/u,
    'numeric cells in the rendered table body must carry NUMERIC_CELL_CLASS');

  // 2. A file or a link renders as `FieldValue` — an anchor — not as a formatted string.
  //    Formatted as a string, a file column prints its own signed URL into the cell.
  assert.match(body, /isFileField\(field\.type\) \|\| isLinkField\(field\.type\)/u,
    'file and link columns must reach FieldValue rather than formatFieldValue');

  // Both are imported, not assumed: the stale copy referenced neither, so the merge left
  // the import list describing a table that no longer existed.
  assert.match(source, /NUMERIC_CELL_CLASS/u);
  assert.match(source, /isLinkField/u);
});

// ---------------------------------------------------------------------------
// The shared record form.
//
// Six surfaces used to carry their own copy of the same dialog: List's create,
// List's edit, Detail's create, Detail's edit, Dashboard's edit, and the standalone
// Form page. Four of them also carried their own copy of `toFormFields`. Every defect
// below was therefore present four to six times and fixed zero to two times, and none
// of it is visible to the static projection gate — a generated page is
// `<ViewRenderer view={view} />` and nothing more, so what a form looks like is
// decided entirely in this directory.

test('a form never asks for a value the server owns, and never empties itself trying not to', async () => {
  const { formFieldsFor, isServerOwned, SERVER_OWNED_TYPES } = await import(
    '../template-fragment/structures/form-sections.ts');

  const fields = [
    { name: 'title', label: '标题', type: 'text', required: true },
    { name: 'code', label: '编号', type: 'autonumber' },
    { name: 'author', label: '创建人', type: 'createdBy' },
    { name: 'total', label: '合计', type: 'formula' },
  ];
  assert.deepEqual(formFieldsFor(fields).map(field => field.name), ['title'],
    'a create form must not ask a person to type the record number or the audit stamp');

  // Matched case-insensitively on purpose: the collector writes `createdTime`, a derived
  // contract writes `createdtime`, and a form that asks for one of them because the
  // casing differed is the same defect either way.
  for (const type of SERVER_OWNED_TYPES) {
    assert.ok(isServerOwned(type.toUpperCase()), `${type} must be recognised whatever its casing`);
  }

  // The guard that keeps the drop from becoming worse than the bug it fixes. An entity
  // whose declared fields are *all* server-owned — a generated ledger row, a rollup of a
  // join table — would otherwise open a dialog holding a title, a submit button, and
  // nothing at all between them.
  const derived = [{ name: 'seq', label: '序号', type: 'autonumber' }];
  assert.deepEqual(formFieldsFor(derived).map(field => field.name), ['seq'],
    'dropping every field must leave the form as it was, not empty it');
});

test('the types a form drops are the types browser QA already calls server-owned', async () => {
  // Two lists that must agree, in two packages that never import each other. The audit
  // fills every declared field and then compares; a field it considers read-only is
  // skipped there, so a form that still renders one produces a control the audit will
  // not touch and the server will not accept. Read from the source rather than restated,
  // because a copy is what let them drift in the first place.
  const { isServerOwned } = await import('../template-fragment/structures/form-sections.ts');
  const collectorPath = await sharedFile('scripts/browser-qa-collector.mjs');
  const collector = await readFile(collectorPath, 'utf8');

  const literal = collector.match(/const serverOwnedFieldTypes = new Set\(\[([\s\S]*?)\]\)/u);
  assert.ok(literal, `${collectorPath} no longer declares serverOwnedFieldTypes — the form's drop list has nothing left to agree with`);
  const declared = [...literal[1].matchAll(/'([^']+)'/gu)].map(match => match[1]);
  assert.ok(declared.length >= 8, `expected the collector's whole list, read ${declared.length} entries`);
  for (const type of declared) {
    assert.ok(isServerOwned(type), `browser QA treats "${type}" as server-owned but the form still asks for it`);
  }
});

test('a long form is grouped; a short one is left alone', async () => {
  const {
    groupFormFields, headingSection, LARGE_FORM, SECTION_ORDER, sectionOf, withSectionHeadings,
  } = await import('../template-fragment/structures/form-sections.ts');

  // Deliberately interleaved, so the assertion below distinguishes "regrouped" from
  // "happened to already be in order".
  const long = [
    { name: 'title', label: '标题', type: 'text' },
    { name: 'customer', label: '客户', type: 'relation', relationEntity: 'Customer' },
    { name: 'notes', label: '备注', type: 'longtext' },
    { name: 'code', label: '编号', type: 'text' },
    { name: 'contract', label: '合同附件', type: 'file' },
    { name: 'owner', label: '负责人', type: 'relation', relationEntity: 'User' },
    { name: 'summary', label: '摘要', type: 'richtext' },
    { name: 'photo', label: '现场照片', type: 'image' },
  ];
  assert.ok(long.length >= LARGE_FORM);
  for (const [name, section] of Object.entries({
    title: 'details', customer: 'links', notes: 'notes', contract: 'media', photo: 'media',
  })) {
    assert.equal(sectionOf(long.find(field => field.name === name)), section);
  }

  assert.deepEqual(groupFormFields(long).map(section => section.id),
    ['details', 'links', 'media', 'notes'],
    'sections must come out in SECTION_ORDER, not in the order the contract happened to declare fields');
  for (const section of groupFormFields(long)) {
    assert.ok(SECTION_ORDER.includes(section.id));
    assert.ok(section.fields.length > 0, 'an empty section is a heading over nothing');
  }

  // Nothing may be lost or duplicated on the way through: this array is what the form
  // actually renders, and a field that falls out of it is a field nobody can fill.
  const rendered = withSectionHeadings(long);
  const carried = rendered.filter(field => headingSection(field.name) === null).map(field => field.name);
  assert.deepEqual(carried,
    ['title', 'code', 'customer', 'owner', 'contract', 'photo', 'notes', 'summary'],
    'fields must be regrouped, keeping contract order inside each section');
  assert.equal(new Set(carried).size, long.length, 'every declared field exactly once');
  assert.deepEqual(rendered.filter(field => headingSection(field.name)).map(field => headingSection(field.name)),
    ['details', 'links', 'media', 'notes']);

  // Below the threshold, untouched — three fields under a 基本信息 rule is chrome, not
  // structure, and the headings would be most of what the dialog contains.
  const short = long.slice(0, LARGE_FORM - 1);
  assert.deepEqual(groupFormFields(short), []);
  assert.deepEqual(withSectionHeadings(short).map(field => field.name), short.map(field => field.name));

  // And a long form that is *all* one section stays flat too: a single heading reading
  // 基本信息 above the entire form is a label, not a grouping.
  const flat = Array.from({ length: 12 }, (_, index) => ({ name: `f${index}`, label: `字段${index}`, type: 'text' }));
  assert.deepEqual(groupFormFields(flat), []);
  assert.deepEqual(withSectionHeadings(flat).map(field => field.name), flat.map(field => field.name));
});

test('a form holds itself shut only over a choice the person can actually make', async () => {
  const { missingRequiredChoices } = await import('../template-fragment/structures/form-sections.ts');
  const fields = [
    { name: 'status', label: '状态', type: 'status', required: true, options: ['待处理', '已完成'] },
    { name: 'customer', label: '客户', type: 'relation', required: true, relationEntity: 'Customer' },
    { name: 'title', label: '标题', type: 'text', required: true },
  ];
  const one = [{ id: '1', label: '甲公司' }];

  // `required` on the element cannot catch either of these: the option set is a Radix
  // button, not a `<select>`, and the relation is a combobox over fetched rows.
  assert.deepEqual(missingRequiredChoices(fields, {}, { customer: one }), ['status', 'customer']);

  // Non-empty is not the test — the value has to be one the contract declared.
  assert.deepEqual(missingRequiredChoices(fields, { status: '进行中' }, {}), ['status']);

  // A required relation the page loaded no options for is not the person's mistake.
  // `EntityForm` draws it as a disabled input that says so, and blocking submit there
  // names a field offering nothing to pick while keeping the request away from the only
  // party that can explain the refusal.
  assert.deepEqual(missingRequiredChoices(fields, { status: '待处理' }, {}), []);
  assert.deepEqual(missingRequiredChoices(fields, { status: '待处理' }, { customer: [] }), []);
  assert.deepEqual(missingRequiredChoices(fields, { status: '待处理' }, { customer: one }), ['customer']);
  assert.deepEqual(missingRequiredChoices(fields, { status: '待处理', customer: '甲公司' }, { customer: one }), []);

  // A required text box is the browser's job, enforced before submit fires. Repeating it
  // here would put two messages on screen for one empty field.
  assert.deepEqual(missingRequiredChoices([fields[2]], {}, {}), []);
});

test('a relation the server writes never holds the form shut', async () => {
  const { missingRequiredChoices } = await import('../template-fragment/structures/form-sections.ts');
  const fields = [
    { name: 'member', label: '下单会员', type: 'relation', required: true, relationEntity: 'Member' },
    { name: 'orderNo', label: '单号', type: 'text', required: true },
  ];

  // The measured coffee dead end, in one line. `member` may create an `Order`, cannot
  // read `Member`, and the field is required: no options to choose, no value to submit,
  // and 请先选择下单会员 on every attempt. Unbound the form is right to be unsure -- with
  // no options it lets the save through so the server can explain the refusal -- but with
  // a value the *server* supplies, being unsure is itself the bug.
  assert.deepEqual(missingRequiredChoices(fields, {}, {}), []);
  assert.deepEqual(missingRequiredChoices(fields, {}, {}, ['member']), []);

  // The binding does not excuse the field from existing: a relation that is bound is
  // answered, and one that is merely absent from `bound` is still checked against its
  // options exactly as before.
  const one = [{ id: 'mem-1', label: '王先生' }];
  assert.deepEqual(missingRequiredChoices(fields, {}, { member: one }), ['member']);
  assert.deepEqual(missingRequiredChoices(fields, {}, { member: one }, ['member']), [],
    'a bound field is answered even when the page also loaded options');
  assert.deepEqual(missingRequiredChoices(fields, {}, { member: one }, ['somethingElse']), ['member'],
    'and naming a different field binds nothing');

  // Bound is not a blanket pass over the form. Only the named field is exempt.
  const withStatus = [...fields, { name: 'status', label: '状态', type: 'status', required: true, options: ['待确认'] }];
  assert.deepEqual(missingRequiredChoices(withStatus, {}, {}, ['member']), ['status']);
});

test('a section heading cannot be mistaken for a field', async () => {
  const { SECTION_ORDER, SECTION_PREFIX, headingSection, labelsFor, sectionHeadingName } = await import(
    '../template-fragment/structures/form-sections.ts');

  // The separators travel through `EntityForm` in the same array as real fields, so the
  // name has to be one no contract can produce: a field name reaches a control id, a
  // `data-qa-field` selector and a `CSS.escape`d query, and `--section:` is an
  // identifier in none of them.
  for (const id of SECTION_ORDER) assert.equal(headingSection(sectionHeadingName(id)), id);
  assert.ok(!/^[A-Za-z_$]/u.test(SECTION_PREFIX), 'the separator prefix must not look like an identifier');
  for (const name of ['status', 'section', 'sectionDetails', `${SECTION_PREFIX}nonesuch`]) {
    assert.equal(headingSection(name), null, `"${name}" is a field name, not a heading`);
  }

  // The error message names fields the way the form labelled them; a message reading
  // "请先选择 customer_id" is the id leaking into the sentence.
  assert.deepEqual(
    labelsFor([{ name: 'customer_id', label: '客户' }], ['customer_id', 'unknown']),
    ['客户', 'unknown']);
});

// The action bar has to reach the bottom edge, and only one arrangement lets it.
//
// `DialogContent` is the scroll container *and* a `p-6` box, and a `position: sticky`
// child cannot be pushed past its containing block's content box. With the primitive's
// own bottom padding in place the bar pins short of the overlay's inner edge and the form
// goes on scrolling through the strip underneath it -- measured on a generated booking
// console at 1440x620: the bar's bottom sat 25px above the dialog's, and
// `elementFromPoint` in the middle of that strip returned the 备注 `<textarea>` at every
// scroll position. Padding tricks on the bar itself do not move it; only giving up the
// container's bottom padding does (measured: 25px -> 1px, the border).
//
// Both halves are asserted because either alone is a different defect: `pb-0` without the
// bar taking the padding over leaves the buttons flush against the border, and a padded
// bar inside a still-padded container is the leak this fixed.
test('the record form dialog gives up its bottom padding so the action bar can reach the edge', async () => {
  const raw = await readFile(path.resolve(ROOT, 'template-fragment/structures/record-form-dialog.tsx'), 'utf8');
  const code = raw.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');

  const content = openingTag(code, code.indexOf('<DialogContent'));
  assert.match(content, /\bpb-0\b/u,
    'DialogContent is the scroll container; its bottom padding is what stops the sticky bar 25px short of the edge');

  const bar = openingTag(code, code.indexOf('<FormActionBar'));
  assert.match(bar, /\bsticky bottom-0\b/u, 'the only control that ends the task must not scroll away');
  const padding = /\bpb-(\d+)\b/u.exec(bar);
  assert.ok(padding, `the bar must carry the bottom padding the dialog gave up:\n${bar}`);
  assert.ok(Number(padding[1]) >= 6,
    `the bar's own pb-${padding[1]} is less than the p-6 the dialog gave up, so the buttons sit against the border`);
});

test('the shared record form is an overlay, and its submit carries the markers QA reads', async () => {
  const raw = await readFile(path.resolve(ROOT, 'template-fragment/structures/record-form-dialog.tsx'), 'utf8');
  const code = raw.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');

  // The overlay the List/Detail/Dashboard tests above now delegate to: they assert that
  // a surface opens `<RecordFormDialog>`, and this asserts that a `<RecordFormDialog>`
  // is a dialog. The collector fails a create form rendered beside a record table
  // instead of over it.
  assert.match(code, /<DialogContent[\s\S]*?<EntityForm[\s\S]*?<\/DialogContent>/u,
    'the form must render inside the dialog');
  for (const part of ['DialogTitle', 'DialogDescription']) {
    assert.match(code, new RegExp(`<${part}>`, 'u'),
      `the dialog must render a ${part} — Radix warns without both, and a dialog headed by the page name told the reader nothing about the record they opened`);
  }

  // What the mutation audit reads to know this form can be submitted at all.
  assert.match(code, /type="submit"/u);
  assert.match(code, /data-business-capability=\{mode\}/u);
  assert.match(code, /data-business-action=\{mode\}/u);

  // Every control at the 44px touch floor, counted rather than sampled — but the floor is
  // no longer spelled in this file. Both buttons draw it from the shared control tokens,
  // so what is counted is controls that reach a token, and the token is what is held to
  // the floor. Grepping for a literal `min-h-11` here would fail on the fix that removed
  // the last two unringed controls in the renderer.
  const { vocabulary } = await visualFoundation();
  const CONTROL_TOKENS = ['PRIMARY_ACTION', 'SECONDARY_ACTION', 'DESTRUCTIVE_ACTION', 'QUIET_ACTION'];
  const buttons = [...code.matchAll(/<button\b/gu)].map(match => openingTag(code, match.index));
  assert.ok(buttons.length >= 2, `expected a submit and a way out, found ${buttons.length} controls`);
  const floored = buttons.filter(element => {
    const token = CONTROL_TOKENS.find(name => element.includes(name));
    return token ? /\bmin-h-11\b/u.test(vocabulary[token]) : /\bmin-h-11\b/u.test(element);
  });
  assert.equal(floored.length, buttons.length,
    `${buttons.length} controls, ${floored.length} at the touch floor:\n`
      + buttons.filter(element => !floored.includes(element)).join('\n'));

  // A labelled way out, carrying its behaviour in the source the inert-control gate
  // reads — `DialogClose asChild` leaves a control whose handler is not in this file.
  assert.match(code, /type="button"[\s\S]{0,120}?onClick=\{onCancel\}/u, 'the form needs a Cancel that cancels');

  // A rejected `mutateAsync` is shown, not swallowed. Every one of these dialogs used to
  // call it bare: a 400 from the server closed nothing, said nothing, and left the
  // person pressing 保存 again.
  assert.match(code, /catch \(cause\)/u);
  assert.match(code, /role="alert"/u, 'the failure must be announced, not only styled');
  assert.match(code, /role="status"/u, 'and so must the success the standalone Form page reports');

  // Reachable on a phone: the submit sits at the end of a `max-h-[90vh]` scrollbox, and
  // a twelve-field form put it below the fold with no indication it was there.
  assert.match(code, /sticky bottom-0/u, 'the action bar must stay reachable in a long form');
  assert.match(code, /sm:max-w-2xl/u, 'a large form needs more than the confirm-prompt width');
  assert.match(code, /onOpenAutoFocus/u, 'opening a form should land on its first field');
});

test('one record form, not one per surface', async () => {
  const dir = path.resolve(ROOT, 'template-fragment/structures');
  const files = (await readdir(dir)).filter(name => name.endsWith('.tsx') || name.endsWith('.ts'));
  const owners = [];
  for (const file of files) {
    const raw = await readFile(path.join(dir, file), 'utf8');
    const code = raw.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');
    if (/<EntityForm\b/u.test(code) && /<DialogContent\b/u.test(code)) owners.push(file);
    assert.ok(!/function toFormFields\b/u.test(code),
      `${file} keeps its own copy of the field projection — that is how four of them ended up disagreeing`);
  }
  assert.deepEqual(owners, ['record-form-dialog.tsx'],
    'exactly one file may wire a form into a dialog; every surface opens that one');
});

test('a Form-kind page says the one thing it exists to say', async () => {
  // A create-only page — a booking request, a contact form — cleared its fields on
  // submit and said nothing else. For the single act the page exists for, "the boxes
  // went blank" was the whole of the feedback, and it reads exactly like having lost
  // what you typed.
  const raw = await readFile(path.resolve(ROOT, 'template-fragment/structures/entity-view-adapters.tsx'), 'utf8');
  const code = raw.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');
  assert.match(code, /<FormActionBar[\s\S]{0,200}?status=\{status\}/u, 'the page must report a successful submit');
  assert.match(code, /setStatus\(COPY\.submitted\)/u);
  assert.match(code, /submitRecordForm\(/u, 'and must validate and catch the same way the overlay does');
});

test('an opened record reads as a record, not as a table cell', async () => {
  const raw = await readFile(path.resolve(ROOT, 'template-fragment/structures/record-detail-dialog.tsx'), 'utf8');
  const code = raw.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');

  // The marker the browser pass reads to know a record opened at all — the reason this
  // dialog was extracted, and not something a presentation change may drop.
  assert.match(code, /data-record-detail=\{record\?\.id\}/u);
  assert.match(code, /<DialogDescription>/u,
    'the title is a value — 王小明, WO-2043 — which never says what kind of thing is open');
  assert.match(code, /sm:max-w-2xl/u,
    'RecordFields lays out sm:grid-cols-[10rem_1fr]; at the confirm-prompt width the labels take two thirds of every row');

  // An image field printed as text is its own signed URL set as body copy, on the one
  // surface a Calendar, a Timeline or a Dashboard card has for showing a record.
  assert.match(code, /isImageField\(field\.type\)[\s\S]{0,240}?RecordThumb/u);
  // A row of pills above a record does not say which field it drives, and an entity with
  // two machines drew two identical unlabelled rows.
  assert.match(code, /aria-label=\{lifecycle\.fieldLabel\}/u);
  // Everything the dialog can do in one bar, including a labelled way out: Radix draws a
  // 16px × in the corner, a quarter of the touch floor this renderer holds elsewhere.
  assert.match(code, /<DialogFooter/u);
  // The floor moved into the token: `SECONDARY_ACTION` is where `min-h-11` is spelled now,
  // so the button is checked for the token and the token for the floor.
  assert.match(code, /<button[\s\S]{0,120}?onClick=\{onClose\}[\s\S]{0,160}?SECONDARY_ACTION/u);
  const { vocabulary } = await visualFoundation();
  assert.match(vocabulary.SECONDARY_ACTION, /\bmin-h-11\b/u,
    'the way out is only a real control while the token it draws carries the touch floor');
});

// --- syntax gate ---------------------------------------------------------------
//
// Everything above asserts on source text. A file that cannot compile matches those
// regexes exactly as well as one that can, which is how a merge shipped an
// entity-list-view.tsx with two TypeScript parse errors past a fully green suite. See
// tests/fragment-syntax.mjs for what this scanner does and does not prove.
test('every shared fragment is structurally balanced (regression: unparseable merge)', async () => {
  const { scanBrackets } = await import('./fragment-syntax.mjs');
  const { readdir } = await import('node:fs/promises');
  const root = path.join(ROOT, 'template-fragment');

  async function collect(dir) {
    const out = [];
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...await collect(full));
      else if (/\.tsx?$/u.test(entry.name)) out.push(full);
    }
    return out;
  }

  const files = await collect(root);
  assert.ok(files.length >= 15, `expected the fragment tree, found ${files.length} files`);

  const broken = [];
  for (const file of files) {
    const problems = scanBrackets(await readFile(file, 'utf8'));
    if (problems.length > 0) {
      const where = problems.slice(0, 3).map(p => `${p.kind} '${p.ch}' at line ${p.line}`).join('; ');
      broken.push(`${path.relative(ROOT, file)}: ${where}`);
    }
  }
  assert.deepEqual(broken, [], `unbalanced fragment(s):\n  ${broken.join('\n  ')}`);
});

// The gate is only worth having if it fires. This pins the scanner against the shape of
// the defect it was written for: JSX duplicated into a file so that closers outnumber
// openers. A scanner that silently stopped reporting would leave the test above green
// forever, which is the failure mode it exists to prevent.
test('the fragment syntax scanner reports duplicated-JSX damage', async () => {
  const { scanBrackets } = await import('./fragment-syntax.mjs');
  assert.deepEqual(scanBrackets('const a = <div>{x}</div>;\n'), []);
  // An orphaned closing brace, as a stray `*/}` leaves behind.
  assert.equal(scanBrackets('function f() {\n  return 1;\n}\n}\n')[0]?.kind, 'unmatched-close');
  // An opener that never closes, as a truncated duplicate leaves behind.
  assert.equal(scanBrackets('function f() {\n  return (\n}\n')[0]?.kind, 'unmatched-close');
  // Things that must not be mistaken for damage.
  assert.deepEqual(scanBrackets("const re = /[{(]/u;\n"), [], 'a regex holding brackets is not damage');
  assert.deepEqual(scanBrackets("const t = `a ${ {b: 1}.b } c`;\n"), [], 'a template substitution is not damage');
  assert.deepEqual(scanBrackets("const el = <p>it doesn't close {x}</p>;\n"), [], 'an apostrophe in JSX text is not a string');
  assert.deepEqual(scanBrackets("const el = <div><del>{a}</del><br />{b}</div>;\n"), [], 'a closing tag is not a regex');
});

// --- responsive invariants -----------------------------------------------------
//
// Three fixes that a 390/768/1440 audit found and that nothing else in this suite
// would notice, because each is a class string and every class string parses. Each
// assertion below names the measurement that justifies it; the shared half of the
// work — the `[data-field-value]` wrapping rule that keeps record text from sizing a
// track — lives in the base template and is pinned by new-sKills/tests/
// responsive-invariants.test.mjs, not here.

test('a record is named by the field the contract says names it, not by whichever it declares first', async () => {
  // Eight structures took `fields[0]` for the record's identity and the contract has
  // declared `primaryField` all along. They agree on most shipped packs and disagree on
  // **77 of the 1,453 entities** in `precomputed/packs` (36 of 416 packs): `RoomType` is
  // called by `name` and was rendered by `hotel`, `SupportCase` by `subject` and rendered
  // by `caseNo`. A derived contract disagrees far more often, because an author writes the
  // scaffolding fields first — on a pet-boarding product authored from a real PRD, every
  // teaser card on the landing page was titled with its `tenantId`.
  //
  // Asserted over the source rather than by rendering: the rule is that no structure may
  // decide this for itself, and the failure mode is a *new* surface reintroducing the
  // same line, which only a rule over all of them can catch.
  //
  // There are two contract answers now, not one, and either satisfies this rule.
  // `primaryFieldOf` is the *identifier* — what a URL carries and what a relation stores
  // — and `displayFieldOf` is the *name*, which is a different field on every entity
  // identified by a code (`Candidate.candidateNo` beside 姓名). See record-naming.ts, and
  // relation-display-name.test.mjs for which surfaces owe which. What stays forbidden is
  // a structure answering it for itself.
  const named = ['dashboard-view.tsx', 'entity-detail-view.tsx', 'entity-list-view.tsx',
    'entity-view-adapters.tsx', 'record-detail-dialog.tsx', 'toc-landing-view.tsx'];
  for (const name of named) {
    const source = await fragment(name);
    assert.doesNotMatch(source, /fields\[0\]/u,
      `${name} still takes the first declared field as the record's identity`);
    assert.match(source, /(?:display|primary)Field(?:Name)?Of/u,
      `${name} names records without asking the contract which field names them`);
  }
  // And the helper itself asks the contract, with the old behaviour as its fallback so an
  // entity that declares no `primaryField` renders exactly what it rendered before.
  const helper = await fragment('field-render.tsx');
  assert.match(helper, /CONTRACT\.entities\.find\([^)]*\)\?\.primaryField/u);
  assert.match(helper, /\?\? fields\[0\]/u, 'the fallback is the field it used to take');
});

async function fragment(name) {
  return readFile(path.join(ROOT, 'template-fragment', 'structures', name), 'utf8');
}

// Both rules below were written against `className="a b c"`. This side spells those
// class lists as shared design-system tokens, and a regex for a quoted className reads
// the empty string off a tag that is entirely correct — a rule that cannot fail is not
// a rule. So: read the opening tag whole, then resolve every design-system identifier
// in it to the classes it stands for. What each rule then asserts is what reaches the
// browser, which is what it was always about, and it survives the next tokenization.
async function resolvedTag(source, start) {
  assert.ok(start >= 0, 'the tag this rule is about is no longer in the file');
  const { vocabulary } = await visualFoundation();
  return openingTag(source, start).replace(/\b[A-Z][A-Z0-9_]{2,}\b/gu, name => vocabulary[name] ?? name);
}

test('the detail View breaks into two columns at lg, not md (regression: iPad portrait)', async () => {
  const source = await fragment('entity-detail-view.tsx');
  const root = await resolvedTag(source, source.indexOf('<ViewRoot viewId={view.id}'));
  assert.match(root, /\bgrid\b/u, 'EntityDetailView no longer opens with a grid ViewRoot');
  // The picker is a fixed 16rem and the app shell is another fixed 16rem sidebar, so
  // two columns need a viewport that clears both. Forcing the two-column track list
  // back on at 768 resolves to 256px + 160px and scrolls the document to 796px; it is
  // clean from 820 up. 768 is iPad portrait — the width `md:` breaks at exactly.
  //
  // The track list is read as `16rem` then `1fr` with anything in between, not as that
  // exact string: `fixed-grid-column-collapses-at-zoom.test.mjs` requires both tracks to
  // be wrapped in `minmax(0,…)` so 200% zoom cannot crush the `1fr` column to zero, and
  // the literal spelling made these two gates unsatisfiable at once. What this test is
  // about is which breakpoint splits the page, so it pins the breakpoint and the width.
  assert.match(root, /\blg:grid-cols-\[[^\]]*\b16rem\b[^\]]*\b1fr\b[^\]]*\]/u,
    'the two-column breakpoint moved off lg:, or the picker track is no longer 16rem');
  assert.ok(!/\bmd:grid-cols-/u.test(root), 'the detail grid went back to splitting at md:, which is the width that overflows');
});

test('every card summary value is bounded, numeric branch included', async () => {
  // SummaryPairs (record-cards.tsx) and the board card (entity-view-adapters.tsx) draw
  // the same dt/dd row, and a card's whole job is to be scannable against its
  // neighbours. Measured at 390 with an 85-character value in one field: an unbounded
  // dd took 64px instead of 16 and its card 254px instead of 110, in a column of cards
  // that were otherwise uniform. `truncate` has to sit outside the numeric ternary, or
  // the same row bounds a name and lets a long id through.
  //
  // Read in both spellings the two files use — a template literal and a `cn()` call —
  // because the property is about where `truncate` sits, not about which helper composes
  // the string. The board card moved to `cn()` when the money row gained its own weight;
  // matching only the literal made this test pass by finding one file instead of two,
  // which is the failure mode a count guards against.
  const files = ['record-cards.tsx', 'entity-view-adapters.tsx', 'record-agenda.tsx'];
  const seen = [];
  for (const name of files) {
    const source = await fragment(name);
    const pattern = /data-field-value=\{field\.name\}\s*\n?\s*className=\{(`[^`]*`|cn\((?:[^()]|\([^()]*\))*\))\}/gu;
    for (const [, expression] of source.matchAll(pattern)) {
      seen.push(`${name}: ${expression.replace(/\s+/gu, ' ')}`);
      // Everything before the first conditional — `${` in a literal, `?` or `&&` in a
      // `cn()` argument list — is what every branch gets.
      const unconditional = expression.split(/\$\{|\?|&&/u)[0];
      assert.match(unconditional, /\btruncate\b/u,
        `${name}: a summary value is only bounded on one branch — ${expression}`);
    }
  }
  // Three, not one per file: `entity-view-adapters.tsx` draws two summary rows — the
  // board card and the card list below it. The count used to be `files.length`, and it
  // held only because the pattern read template literals and the second row is written
  // as a `cn()` call, so half the file's rows were never checked by the test whose whole
  // job is checking them. A count that matches for the wrong reason is the failure this
  // number exists to catch, so it is now the number of rows.
  //
  // Still three after the calendar's agenda row moved into `record-agenda.tsx` and the
  // timeline started drawing the same component: one row left `entity-view-adapters.tsx`
  // and one file joined the sweep. A file list that had not grown with it would have kept
  // passing at two — which is the same failure the paragraph above is about.
  assert.equal(seen.length, 3, `expected every card summary dd, found:\n  ${seen.join('\n  ')}`);

  // And the money row is the one that carries extra weight, in the board card only.
  // `isMoneyField` rather than `isNumericField`: promoting quantities, ratings and
  // durations too would restore the flatness this fixes, one size up.
  const board = await fragment('entity-view-adapters.tsx');
  assert.match(board, /isMoneyField\(field\.type\) && 'text-sm font-semibold/u,
    'the amount no longer outweighs the date beside it on a board card');
  assert.ok(!/isNumericField\(field\.type\) && 'text-sm font-semibold/u.test(board),
    'weight went to every number, not to the money');
});

test('the file row sizes its identity column by content, not by the row', async () => {
  // Both ends of this row were unreadable, and one term caused both.
  //
  // The identity column (title + `SummaryPairs`) used to be `min-w-0 flex-1`. `flex: 1 1
  // 0%` sets the box's *hypothetical main size* to zero, and CSS breaks flex lines on
  // hypothetical sizes -- so the `flex-wrap` this row declares for narrow viewports could
  // never fire, and the whole shortfall was taken out of the one child holding the
  // record's values. Measured at 390 on a shipped run of the generated 素材文件库
  // (`shots/390-asset-library.png`): glyph 40 + attachment 14 + actions ~170 + three 12px
  // gaps = ~260 of the card's ~326px, leaving the column 66px. `归档状态` is ~48 of that,
  // so its status chip drew ~6px and is clipped mid-glyph in the shot; `关联内容任务` is
  // ~72 and overflowed on its own, so `truncate` took its value to nothing. At 1440 the
  // same term did the opposite -- the column grew to ~800px and `justify-between` put
  // every label that far from its own value.
  //
  // So the rule is the absence of the grow, and it has to be read inside `FileRow`:
  // `RecordCard` above it legitimately spells `flex-1` on boxes of its own, and a
  // whole-file regex would pass on those while this row regressed.
  const source = await fragment('record-cards.tsx');
  const start = source.indexOf('function FileRow(');
  assert.ok(start > 0, 'FileRow is gone -- this rule no longer has a subject');
  const body = source.slice(start, source.indexOf('\nfunction ', start + 1));
  const column = /<div className="([^"]*\bspace-y-1\b[^"]*)">/u.exec(body);
  assert.ok(column, 'the file row no longer has a literal-classed identity column');
  assert.doesNotMatch(column[1], /\bflex-1\b/u,
    `the file row's identity column grows again, so flex-wrap is inert and its values clip: ${column[1]}`);
  assert.match(column[1], /\bmin-w-0\b/u,
    'the identity column must still shrink under the cap on the line that does not break');
  // The other half: with nothing growing, free space collects at the end of a flex-start
  // line, so the actions need their own margin or they sit wherever the record's name
  // happens to end. Grouping the attachment with them also makes the pair one item to the
  // line-breaker, so at 390 they wrap together rather than splitting across two lines.
  // `ms-auto`：把操作推到阅读末端。`ml-auto` 在 `dir="rtl"` 下推的是行首，操作会去和
  // 文件名叠在一起。
  // 判据是「操作成组、靠阅读末端、共用一个间距令牌」——不是那一串类名的逐字顺序。
  // `shrink-0` 已经被有据地拿掉了(一张带五个命令的卡在 390/720 下把整页推横滚，
  // `judge` 因此把产品判到 83)，而这条钉死整串的断言会把那次修复读成「组没了」。
  // 钉住要保证的三件事本身：这一组存在、`ms-auto` 在它身上、间距走 `INLINE_GAP`。
  const actionGroup = body.match(/<div className=\{cn\('([^']*\bms-auto\b[^']*)',\s*INLINE_GAP\)\}>/u);
  assert.ok(actionGroup,
    'the file row lost the ms-auto group, so its actions float mid-row on a wide viewport');
  assert.match(actionGroup[1], /\bflex\b/u, 'the group has to be a flex line of its own');
  assert.match(actionGroup[1], /\bitems-center\b/u, 'the attachment and the commands sit on one baseline');
  // And the wrap the fix exists to re-enable is still declared.
  assert.match(body, /'flex flex-wrap items-center gap-3 sm:flex-nowrap'/u,
    'the file row stopped declaring flex-wrap, so narrow viewports have no relief at all');
  // Regrouping the attachment with the actions moved the branch that decides what an
  // attachment slot shows, so the branch itself is pinned here: a stored file is a named
  // download, and an absent one is the em-dash beside the document glyph. Neither may
  // become a picture -- `AssetFile` declares `file`, not `image`, and this row has no
  // thumbnail to draw. (The empty half is measured: on the shipped run all three records
  // render `—` with an inline glyph and no `<img>` anywhere in the row.)
  assert.match(body, /\{href\s*\n?\s*\?/u,
    'the attachment slot no longer branches on href, so a stored file may not render as a link');
  assert.match(body, /:\s*<span className=\{BODY_MUTED\}>—<\/span>/u,
    'the empty attachment lost its em-dash, which is the only thing standing in for the absent file');
  assert.match(body, /\{fileNameOf\(href\)\}\s*\n\s*<\/a>/u,
    'the attachment link stopped printing the stored file name');
});

test('the attachment file name caps its own width', async () => {
  const source = await fragment('record-cards.tsx');
  const anchor = await resolvedTag(source, source.lastIndexOf('<a', source.indexOf('href={href}')));
  assert.match(anchor, /\bclassName=/u, 'the attachment row no longer renders a classed anchor');
  // The one string on these cards the index.css wrapping rule cannot rescue: it
  // inherits `overflow-wrap: anywhere` and ignores it, because the row's wrapper is
  // `flex: 0 0 auto` and a box sized at max-content is never asked for its min-content
  // width. Measured at 390 with an 85-character name: 557px of link, document at 594.
  assert.match(anchor, /\bmax-w-\[[^\]]+\]/u, 'the file name lost its width cap and can push the row past the viewport');
  assert.match(anchor, /\btruncate\b/u, 'a capped width without truncate clips mid-glyph instead of ellipsing');
  assert.match(anchor, /\btitle=\{fileNameOf\(href\)\}/u,
    'the capped name has no title, so the whole file name is unreachable');
});

// The pack's own per-entity sentence reaches the renderer without anyone running
// `compose`, and an explicit composition still outranks it.
//
// Both halves are load-bearing and they pull in opposite directions, so neither is safe
// to assert alone: without the default, a product only gets the queue its pack asked for
// if someone remembers an optional command; without the precedence, `compose` — the one
// place a decision is actually made — could not overrule the pack it is reading.
test('entityPresentation becomes a per-view default that compose can still overrule', async () => {
  const source = await readFile(path.join(ROOT, 'scripts/render-app.mjs'), 'utf8');

  // Merged per key, not per object. `{...PRESENTATION[id], ...chosen}` keeps a pack's
  // `media` when a composition set only `density`; `chosen ?? PRESENTATION[id]` would
  // silently drop it, which is the shape this line was written to avoid.
  assert.match(
    source,
    /\{\s*\.\.\.PRODUCT_COMPOSITION,\s*\.\.\.PRESENTATION\[viewId\],\s*\.\.\.chosen\s*\}/u,
    'compositionFor must spread the three sources weakest-first: product, pack per-view, chosen',
  );

  // Three sources now, and the order is the whole of what this asserts. `PRODUCT_COMPOSITION`
  // is the pack's own `visualSystem.density` — one statement about the whole catalogue
  // entry, so anything said about a specific View outranks it.
  //
  // It exists because the key was read and never written: `ViewComposition.density` has
  // been consumed by `entity-list-view` (`dense`), `entity-detail-view` and
  // `dashboard-view` since it was added, `COMPOSITION` is `{}` until somebody runs
  // `compose`, and `PRESENTATION` only ever set `grouping`/`media`. So `density` was
  // `undefined` on every page of every product — while all 417 packs classify (353
  // compact, 57 spacious, 7 neither) and `compile-theme.mjs` had been reading the same
  // sentence to set the spacing scale the whole time.
  assert.match(source, /async function readProductDensity\(appRoot\)/u,
    'the pack density that compile-theme already reads must reach the components too');
  assert.match(source, /DENSITY_COMPACT = \/compact\|tight\|operational\|dense\|紧凑\|密度\/iu/u,
    'the density keywords must stay the ones compile-theme classifies with');

  // `primary` and nothing else. `supporting` (541 corpus entries) and `contextual` (1,619)
  // are 63% of declared roles, and `emphasis: 'quiet'` narrows the page to PAGE_QUIET as
  // well as shrinking its title — reading "supports another page" as "should be narrow" is
  // a layout guess wearing a hierarchy fact's clothes.
  const { ROLE_EMPHASIS } = await import('../scripts/render-app.mjs')
    .then(module => module, () => ({}));
  if (ROLE_EMPHASIS) {
    assert.deepEqual({ ...ROLE_EMPHASIS }, { primary: 'primary' },
      'a role mapped to quiet would silence two thirds of every product built from the corpus');
  } else {
    assert.match(source, /const ROLE_EMPHASIS = \{ primary: 'primary' \};/u);
  }

  // The two mapped phrases, and the fact that they are matched as text. Deriving them
  // from field types was measured against all 1,086 shipped entityPresentation entries
  // and contradicted the catalogue on 568 of them.
  const { PRESENTS_QUEUE, PRESENTS_GRID } = await import('../scripts/render-app.mjs')
    .then(module => module, () => ({}));
  if (PRESENTS_QUEUE && PRESENTS_GRID) {
    assert.ok(PRESENTS_QUEUE.test('Status-first work queue with visible transition affordances.'));
    assert.ok(PRESENTS_GRID.test('Compact media-assisted grid with status and inventory context.'));
    // The two must not both fire on one sentence: measured over the corpus, the overlap
    // is zero, and a pattern that claimed both would make the mapping order-dependent.
    assert.equal(PRESENTS_QUEUE.test('Compact media-assisted grid with status and inventory context.'), false);
  } else {
    // Not exported — assert the literals are still the ones the corpus was measured with.
    assert.match(source, /status-first\|work queue/u, 'the queue phrase must stay matched');
    assert.match(source, /media-assisted grid\|gallery/u, 'the grid phrase must stay matched');
  }
});


// A file uploaded through the form is stored inline, and every surface that renders a
// file field has to survive that.
//
// `EntityForm`'s picker writes `data:<mediatype>;name=<encoded>;base64,<the document>`
// into the field — the whole file, because the storage helper it would otherwise use
// throws without a Forge API key and a control that fails in the environment the product
// is evaluated in is the same zero as no control. What reaches this renderer is therefore
// a value with no path segments, and `new URL(...).pathname.split('/')` on one of those
// ends at megabytes of base64: the URL-as-body-copy defect `FieldValue` exists to
// prevent, one order of magnitude worse.
test('a stored file reads as its own name, and downloads instead of opening as base64', async () => {
  const source = await fragment('field-render.tsx');

  const nameFn = source.match(/export function fileNameOf[\s\S]*?\n\}\n/u)?.[0] ?? '';
  assert.ok(nameFn, 'fileNameOf must still be exported from field-render');
  assert.match(nameFn, /value\.startsWith\('data:'\)/u,
    'a data URL has no path segments; the URL branch prints the file itself into the cell');
  assert.match(nameFn, /;name=/u, 'the picker writes the file name as a data-URL parameter — read it back');
  assert.match(nameFn, /decodeURIComponent\(declared\)/u, 'a CJK file name is percent-encoded in the URL');
  // The fallback when a data URL carries no name of its own. One word, so the same
  // locale-resolved `pick` every other fragment uses covers it — a hardcoded 文件 is the
  // locale leak this renderer has been fixed for twice.
  assert.match(source, /import \{ pick \} from '\.\/copy';/u);
  assert.match(source, /const UNNAMED_FILE = pick\(\{[^}]*zh: '文件'[^}]*en: 'file'/u);

  // And the anchor. `target="_blank"` on a data URL is a tab full of base64; `download`
  // is what saves the document under its own name. Only for a stored file: a
  // cross-origin http URL ignores the attribute, and a `url`-typed field is a link to
  // visit rather than a file to keep.
  // `href` and not `value` throughout: the value goes through `safeHref` first, so a
  // `javascript:` string in a link column renders as text instead of as an anchor (see
  // safe-href.ts). Inside this branch the two are the same string — `safeHref` returns its
  // input unchanged when it admits it — and `href` is the one TypeScript knows is a string.
  // 认「带条件 download 的那个锚点」，而不是「第一个 href={href} 的锚点」：同一个
  // FieldValue 里后来多了 video 分支（`<a href={watch}`）和 data:video 分支里那个
  // 一行写完的 `<a href={href} download={fileNameOf(href)} …>`，惰性匹配会停在它们
  // 身上，断言就落到一段根本没有条件 download 的文本上。
  const anchor = source.match(/<a\n[\s\S]*?href=\{href\}[\s\S]*?download: fileNameOf\(href\)[\s\S]*?>/u) ?? [];
  assert.match(anchor[0] ?? '', /href\.startsWith\('data:'\) \? \{ download: fileNameOf\(href\) \} : \{\}/u,
    'a stored file opens as base64 in a tab instead of downloading');
});

// Sign-in hands the reader back to where they were going, and only to somewhere here.
//
// A product's header links to `/sign-in?next=/somewhere`; landing on the first View
// instead drops a visitor who clicked 我要订座 onto the home page having done what was
// asked. Both halves are asserted because the safe one is the easy one to lose: `next`
// arrives from the URL, so a protocol-relative `//evil.example` would leave the site.
test('the generated sign-in returns to ?next=, and refuses to leave the origin', async () => {
  const { appTsx } = await import('../scripts/render-app.mjs').then(m => m, () => ({}));
  const source = await readFile(path.join(ROOT, 'scripts/render-app.mjs'), 'utf8');
  const fn = source.match(/function signInDestination\(role: string\)[\s\S]*?\n\}/u)?.[0] ?? '';
  assert.ok(fn, 'the generated app no longer computes a sign-in destination');
  assert.match(fn, /authorizedSignInDestination\(next, allowedPaths\)/u, 'the destination must be restricted to the new role');
  assert.match(fn, /viewReachableBy\(view.id, role/u, 'the new authenticated role must select its destination');
  assert.doesNotMatch(
    source, /EvalSignIn onEntered=\{\(\) => \{ window\.location\.assign\('\$\{firstPath\}'\)/u,
    'sign-in went back to hardcoding the first View as its destination',
  );
  void appTsx;
});

// A four-field settings page and a twenty-field record do not want the same measure.
test('a thin detail surface takes the quiet width, and an ordinary one does not', async () => {
  const source = await readFile(
    path.join(ROOT, 'template-fragment/structures/entity-detail-view.tsx'), 'utf8',
  );
  assert.match(source, /const quiet = displayFields\.length <= 5;/u,
    'the width decision must come from what the surface actually shows');
  assert.match(source, /quiet \? PAGE_QUIET : PAGE_WIDE/u,
    'both widths must still be reachable — narrowing every detail page is a different change');
  // The threshold is the catalogue's shape: 10% of its 1,453 entities declare <= 5 fields,
  // 38% declare <= 6. Moving it one step would narrow a third of the library.
  assert.doesNotMatch(source, /displayFields\.length <= [6-9]/u,
    'a higher threshold narrows the ordinary majority, not the thin tail');
});

// The paired layout is scoped to the surface that has room for it.
//
// `quiet` narrows a thin detail page to `PAGE_QUIET`; on its own that left four fields
// down the left of a 688px panel. Pairing them fills the measure the panel has. Both
// halves are asserted together because either alone is wrong: pairing a wide record
// surface would cram twenty fields into four tracks, and narrowing without pairing is
// the state this test was written against.
test('a thin detail surface pairs its fields, and only below its own width', async () => {
  const source = await readFile(
    path.join(ROOT, 'template-fragment/structures/entity-detail-view.tsx'), 'utf8',
  );
  const call = source.match(/<RecordFields[\s\S]*?\n {14}\/>/u)?.[0] ?? '';
  assert.ok(call, 'the detail panel no longer renders RecordFields');
  assert.match(call, /quiet \? 'sm:grid-cols-\[auto_1fr_auto_1fr\]' : undefined/u,
    'the pairing must be gated on `quiet` and carry four tracks');
  // `sm:` matters: below it the shared single-column stack renders, so a phone keeps one
  // label/value per row. Measured at 390px, the grid resolves to a single 324px track.
  assert.match(call, /'sm:grid-cols/u, 'pairing must not apply on phones');
  // The dialog and card surfaces are narrow by construction and must keep one column —
  // this class belongs at the call site, not inside the shared component.
  const shared = await readFile(
    await templateFile('client/src/components/structures/record-fields.tsx'),
    'utf8',
  );
  assert.doesNotMatch(shared, /auto_1fr_auto_1fr/u,
    'the paired track list leaked into the shared component, which every narrow surface also uses');
});


// The question forge's waived `projection` gate was the only thing asking, asked from
// facts this skill owns.
//
// A delivered product was scored `删除模板 20 分得 0 —— 无删除入口（UI 无 Delete）` with
// every static gate green: the roles granted delete, the server implemented it, the
// renderer draws the control whenever `view.actions` carries the verb, and no View over
// that entity carried it. Nothing in the pipeline asked whether a declared capability
// reaches a control.
test('a capability the contract declares but no page can offer is reported', async () => {
  const { capabilityGaps } = await import('../scripts/capability-coverage.mjs');
  const entity = { name: 'Template', label: '模板', fields: [{ name: 'title', label: '名称', type: 'text' }] };
  const audit = { name: 'AuditLog', label: '日志', fields: [{ name: 'at', label: '时间', type: 'datetime' }] };
  const roles = {
    defaultRole: 'admin',
    roles: {
      admin: { entities: { Template: { read: true, create: true, update: true, delete: true },
        AuditLog: { read: true, create: true, update: true, delete: true } } },
    },
  };

  // 1. The evaluated shape: a maintained entity whose roles grant delete, and every View
  //    over it declares create/update only.
  const unsurfaced = capabilityGaps({
    audience: 'tob',
    app: {
      entities: [entity, audit],
      roles,
      views: [
        { id: 'template-list', type: 'EntityList', entity: 'Template', columns: ['title'], actions: ['create', 'update'] },
        // A read-only surface over an entity the API could write is a product decision —
        // 307 of the corpus's entities are exactly that — and must stay quiet.
        { id: 'audit-log', type: 'EntityList', entity: 'AuditLog', columns: ['at'] },
      ],
    },
  });
  assert.deepEqual(unsurfaced.unsurfaced.map(gap => [gap.entity, gap.unsurfaced.join(',')]), [['Template', 'delete']]);
  assert.deepEqual(unsurfaced.unsurfaced[0].maintainedBy, ['template-list'],
    'the report has to name the View that could carry the verb, or the fix is a search');
  assert.equal(unsurfaced.undrawable.length, 0);

  // 2. The other half: the verb is declared, on a View whose component has no control for
  //    it. A `Form` renders one verb per page and which one is the View's own
  //    declaration, so a Form declaring both draws `create` and the `update` beside it
  //    reaches nothing — the one case in the table where a kind's drawable set is
  //    narrower than its `mutations` union.
  //
  //    This example has now moved twice, and both moves are the same event: the check
  //    keeps being demonstrated on whichever kind cannot yet draw the verb, and then that
  //    kind grows the control. It was `Dashboard` until a hotel console showed five
  //    entities whose only View resolved to one and which therefore had no delete anywhere
  //    in the product. It was `CalendarView` until the eight-PRD evaluation set showed
  //    5 of 5 Calendar Views, across four separate products, declaring `delete` and
  //    shipping no control — the same reading, and the same answer: give the component
  //    one. The check itself has not changed either time.
  const dated = { ...entity, fields: [...entity.fields, { name: 'due', label: '日期', type: 'date' }] };
  const undrawable = capabilityGaps({
    audience: 'tob',
    app: {
      entities: [dated],
      roles,
      views: [
        // All three here, so the entity is fully surfaced and the only thing left to
        // report is the Form's own second verb — `unsurfaced` and `undrawable` are two
        // different findings and this case is about the second one.
        { id: 'template-list', type: 'EntityList', entity: 'Template', columns: ['title'], actions: ['create', 'update', 'delete'] },
        { id: 'template-form', type: 'FormView', archetype: 'FormView', entity: 'Template', actions: ['create', 'update'] },
      ],
    },
  });
  assert.deepEqual(undrawable.undrawable.map(gap => [gap.view, gap.kind, gap.undrawable.join(',')]),
    [['template-form', 'Form', 'update']]);
  // Not both: the verb *is* declared, so reporting it as unsurfaced too would be the same
  // defect counted twice under two names.
  assert.equal(undrawable.unsurfaced.length, 0);

  // 2b. …and the kind that just gained the control is quiet on exactly the shape that
  //     used to report. This is the regression the fix is for, pinned as a fact rather
  //     than as an absence: 5 of 5 Calendar Views in the evaluation set are this shape.
  const schedule = capabilityGaps({
    audience: 'tob',
    app: {
      entities: [dated],
      roles,
      views: [
        { id: 'template-schedule', type: 'CalendarView', archetype: 'CalendarView', entity: 'Template', columns: ['title'], actions: ['create', 'update', 'delete'] },
      ],
    },
  });
  // 断言的是「一条发现都没有」,不是这个返回值恰好长成三个键。钉形状会在**加一类发现**时红
  // (`frozenLogs` 刚这么红过一次),而它要守的性质一个字没变;而按「每个清单都空」来断,新加的
  // 那一类如果真的响了,这里照样红 —— 比钉形状更严,不是更松。
  const nothingReported = found => Object.entries(found).filter(([, list]) => list.length > 0);
  assert.deepEqual(nothingReported(schedule), [],
    'a schedule declaring all three verbs draws all three, so nothing is reported');
  // The gantt beside it, on the same shape and for the same reason.
  const timeline = capabilityGaps({
    audience: 'tob',
    app: {
      entities: [dated],
      roles,
      views: [
        { id: 'template-timeline', type: 'Timeline', archetype: 'Timeline', entity: 'Template', columns: ['title'], actions: ['create', 'update', 'delete'] },
      ],
    },
  });
  assert.deepEqual(nothingReported(timeline), []);

  // 3. And a product that offers everything it declares says nothing at all.
  const clean = capabilityGaps({
    audience: 'tob',
    app: {
      entities: [entity],
      roles,
      views: [{ id: 'template-list', type: 'EntityList', entity: 'Template', columns: ['title'], actions: ['create', 'update', 'delete'] }],
    },
  });
  assert.deepEqual(nothingReported(clean), []);
});


// The table above is only worth anything while it still describes the components.
//
// `KIND_CAPABILITIES[kind].mutations` was read out of the components one by one, and a
// component that gains or loses a control silently turns the capability report into a
// confident wrong answer — the failure mode this repo has recorded more than once. The
// permission flag is the evidence: a surface that draws a delete asks `canDelete` first,
// and one that asks it nowhere cannot be drawing one.
test('what a kind is recorded as drawing is what its component actually gates on', async () => {
  const { KIND_CAPABILITIES, capabilitiesOf } = await import('../scripts/render-capabilities.mjs');
  const adapters = await fragment('entity-view-adapters.tsx');
  const sliceOf = (source, name) => {
    const start = source.indexOf(`export function ${name}(`);
    if (start < 0) return '';
    const next = source.indexOf('\nexport function ', start + 1);
    return source.slice(start, next < 0 ? source.length : next);
  };
  const sources = {
    // Gallery and Attachments are `EntityListView` in another layout — `catalog-views.tsx`
    // renders it directly — so they are the same component and the same three controls.
    List: await fragment('entity-list-view.tsx'),
    Gallery: await fragment('entity-list-view.tsx'),
    Attachments: await fragment('entity-list-view.tsx'),
    Detail: await fragment('entity-detail-view.tsx'),
    Map: await fragment('geographic-map-view.tsx'),
    Dashboard: await fragment('dashboard-view.tsx'),
    Chart: await fragment('chart-view.tsx'),
    Board: sliceOf(adapters, 'BoardView'),
    Calendar: sliceOf(adapters, 'CalendarView'),
    Timeline: sliceOf(adapters, 'TimelineView'),
    Form: sliceOf(adapters, 'FormView'),
  };
  const FLAG = { create: 'canCreate', update: 'canUpdate', delete: 'canDelete' };

  for (const [kind, capability] of Object.entries(KIND_CAPABILITIES)) {
    const source = sources[kind];
    assert.ok(source, `${kind} has no component slice to check against`);
    assert.ok(Array.isArray(capability.mutations), `${kind} declares no \`mutations\``);
    for (const [verb, flag] of Object.entries(FLAG)) {
      const gated = source.includes(flag);
      if (capability.mutations.includes(verb)) {
        assert.ok(gated, `${kind} is recorded as drawing ${verb} and its component never reads ${flag}`);
      } else {
        assert.ok(!gated, `${kind}'s component reads ${flag} but the table says it draws no ${verb}`);
      }
    }
  }

  // The ToC landing page is a different component behind the same kind, and it carries a
  // call to action and no editor.
  const landing = await fragment('toc-landing-view.tsx');
  assert.deepEqual(capabilitiesOf('Dashboard', 'toc').mutations, ['create']);
  assert.ok(landing.includes('canCreate'));
  assert.ok(!landing.includes('canUpdate') && !landing.includes('canDelete'));
});

test('a generic key never outranks the product\'s own subject when choosing a photograph', async () => {
  // Measured on one real run, and the reason `weak` exists at all. A coffee roastery's
  // landing page — 拾光烘焙所, entities 当季豆单 / 门店 / 冲煮课程 — shipped nine
  // photographs: six of a clothing rack, an OPEN sign and an SEO analytics dashboard,
  // three of a lecture hall and a stack of books. Zero of coffee.
  //
  // Nothing was broken. `门店` contains `店`, which is a key on the retail tag; `冲煮课程`
  // contains `课`, which is a key on the education tag. Both matched at the *entity* tier,
  // and the two-tier ladder returned on the first hit — so the product tier, which knows
  // the word 咖啡, never ran. A weak match beat a strong one because the ladder could not
  // tell them apart.
  //
  // The rule this asserts: a key that names a *setting* (店, 课, 办公, `store`, `class`)
  // loses to any tag that matched on the product's own subject, and beats only the
  // neutral texture. Asserted through `photosFor` rather than against the tag tables,
  // because the tables are data and the ladder is the thing that was wrong.
  const { photosFor, PHOTO_TAGS, NEUTRAL_PHOTOS } = await import('../scripts/photo-library.mjs');
  const coffee = '拾光烘焙所 精品咖啡 当季豆单 门店 冲煮课程';

  const storefront = photosFor('门店 store 门店照片', coffee);
  assert.equal(storefront.matched, '咖啡',
    '门店 on a coffee product must reach the coffee tag, not the retail tag');
  const workshop = photosFor('冲煮课程 brewclass 课程封面', coffee);
  assert.notEqual(workshop.matched, '课',
    '冲煮课程 is a coffee product teaching its own subject, not a school');

  // The other half of the same rule: a *strong* entity key still wins over the product,
  // which is what makes a 菜品 on a hotel product get food instead of a bedroom.
  const dish = photosFor('菜品 dish 菜品图', '海景酒店 客房 预订');
  assert.equal(dish.tier, 'entity', 'a specific entity subject still outranks the product');

  // And a weak match is still worth having — it beats the texture. `店` is a poor reason
  // to show a shop front and a better one than a gradient.
  const vague = photosFor('门店 store', '某某管理系统');
  assert.equal(vague.tier, 'entity-weak');
  assert.notDeepEqual(vague.photos, NEUTRAL_PHOTOS);

  // An entity that matches nothing, on a product that matches nothing, still degrades to
  // something that asserts nothing rather than to a confidently wrong subject.
  assert.equal(photosFor('额度 quota', '某某平台').tier, 'neutral');

  // A `weak` entry that is not also a `keys` entry is a typo that silently leaves the key
  // strong forever — the exact failure the ladder was built to end, reintroduced by a
  // rename. Cheap to check, invisible otherwise.
  for (const tag of PHOTO_TAGS) {
    for (const key of tag.weak ?? []) {
      assert.ok(tag.keys.includes(key), `weak key ${key} is not in its tag's keys`);
    }
  }
});

test('the photo library keys a subject on words only that subject uses', async () => {
  // Two failures of the same kind, both found by reading matches rather than code.
  //
  // `CarePledge` contains `car`, so 照护承诺 was illustrated with a photograph of a car —
  // matched, deterministic and nonsense. English entity `name`s are identifiers and
  // identifiers are full of other words' substrings, which is why ASCII keys match on a
  // word boundary and CJK keys match as substrings.
  //
  // 烘焙 is the second: it is the word for roasting coffee *and* the word for baking, so
  // a 烘焙所 selling beans keyed on it would get a tray of croissants. The bakery tag is
  // keyed on 面包 / 糕点 / bakery instead — words only a bakery uses.
  const { photosFor, PHOTO_TAGS, allPhotoIds } = await import('../scripts/photo-library.mjs');

  assert.notEqual(photosFor('照护承诺 carepledge', '毛孩之家 宠物寄养').matched, 'car',
    'an English identifier must not match a key that is merely a substring of it');
  assert.equal(photosFor('烘焙所 精品咖啡 当季豆单', '拾光烘焙所').matched, '咖啡',
    '烘焙 belongs to both trades, so neither tag may claim it');
  const freedivingCourse = photosFor('考证套餐 CoursePlan 套餐图片', '峙光自由潜 自由潜水');
  assert.equal(freedivingCourse.matched, '潜水',
    '套餐 is a package; the product subject must choose the freediving pool');
  assert.ok(!freedivingCourse.photos.includes('photo-1504674900247-0877df9cc836'),
    'a freediving course must not enter the restaurant pool through one CJK morpheme');

  const bakery = PHOTO_TAGS.find(tag => tag.keys.includes('bakery'));
  assert.ok(bakery && !bakery.keys.includes('烘焙'), 'the bakery tag must not key on 烘焙');

  // One id in two tags means a subject was matched and the picture still cannot say
  // which — a copy-paste, not a decision.
  const ids = PHOTO_TAGS.flatMap(tag => tag.photos);
  assert.equal(new Set(ids).size, ids.length, 'no photograph may be filed under two subjects');
  assert.equal(new Set(allPhotoIds()).size, allPhotoIds().length);
});

test('a memorial seeds a portrait, in whatever language its labels are written in', async () => {
  // A delivered pt-BR memorial shipped four records under four gradients, one of them
  // captioned 「Domingo em família」. Both causes were in the tables above and neither was
  // the renderer: no key named a person's own photograph as a subject, and all 167 keys
  // were Chinese or English while a derived pack writes its labels in its own declared
  // `locale`. Measured over the 416 shipped packs, 88 of 203 image fields resolved
  // neutral before this and 80 after — the remainder is mostly correct, because 海关查验场
  // and 药品CDMO have no honest stock photograph and a texture is the right answer there.
  const { photosFor } = await import('../scripts/photo-library.mjs');
  const product = 'Memorial Digital — Cemitério Municipal de Corumbiara Falecido Foto Homenagem';

  const portrait = photosFor('Falecido MemorialDeceased Foto principal primaryPhoto', product);
  assert.equal(portrait.tier, 'entity', 'the Portuguese label names the subject on its own');
  assert.equal(portrait.matched, 'falecido');

  // The other two languages the same subject is written in, and the field that says
  // "this is a picture of a person" whatever entity it hangs on.
  assert.equal(photosFor('逝者 主照片', '数字纪念馆').matched, '逝者');
  assert.equal(photosFor('Deceased', 'Digital Memorial cemetery').tier, 'entity');
  assert.equal(photosFor('员工头像 avatar', '某某管理系统').tier, 'entity',
    'a portrait field is a subject, not a setting, so it must not wait for the weak pass');

  // And the words that stay settings: a role word must still lose to the product's own
  // subject, which is what kept 门店 off a clothing rack on a coffee product.
  assert.equal(photosFor('客户 customer', '拾光烘焙所 精品咖啡 冲煮课程').matched, '咖啡',
    'staff/customer stay weak; the product subject still wins');
});

test('a one-state lifecycle still seeds the two records the validator demands', async () => {
  // The generator and the validator it feeds disagreed on exactly one shape. "One record
  // per declared state" reads as a count until a `status` declares a single option — how a
  // derived domain spells "published, and there is nothing else it can be" — and forge's
  // `validateFixturePlan` refuses any entity under two. So `fixtures --apply` blocked on
  // its own deterministic output, on the one path whose claim is that it needs no model
  // round trip. Seen on a pt-BR memorial: MemorialPhoto declared options ['Publicado'] and
  // the first apply returned `FIXTURE_PLAN_INVALID: MemorialPhoto requires at least two
  // initial records`.
  const { recordCountFor, openValueSupply } = await import('../scripts/fixtures.mjs');
  const fields = [
    { name: 'caption', type: 'longText', label: '说明' },
    { name: 'contributorName', type: 'text', label: '提交者' },
  ];
  const count = recordCountFor(
    { entity: 'MemorialPhoto', label: '照片', expectedStates: ['Publicado'], stateField: 'status' },
    fields, new Set(),
  );
  assert.ok(count >= 2, `a single-state lifecycle seeded ${count}, and the validator floor is 2`);

  // Above the floor the rule has two branches, and both are pinned because the split is
  // the whole decision. One record per state is a *coverage* requirement — every column of
  // a Board gets a card so none of them ships empty — and on a Board nothing else raises
  // the count past it, so the coverage floor was also the ceiling and every column was one
  // card tall. Measured, one 5-state board at 1440x900, nothing but the count changed:
  // deepest column 1 → fill 0.42 / deadTail 0.42; 2 → 0.76 / 0.08; 3 → 0.84 / 0.00.
  //
  // Two, and only where the identity is already a counter. `seedFloorFor`'s supply
  // argument is why: seeding past a 3-6 name family yields 「菜品7号」, "fuller and visibly
  // faker, which is a worse trade than the empty screen". An entity matching no family is
  // counter-named on its *first* record, so that trade is not on offer — and 935 of the
  // corpus's 1,165 multi-state entities are in that group.
  const FIVE = ['a', 'b', 'c', 'd', 'e'];
  // A named entity takes its depth from `seedFloorFor` — as many rows as it has real names,
  // which is 12 since the identity families were grown for exactly this. The state
  // multiplier stays at 1 for it, so the two rules cannot both apply and double-count.
  const named = { entity: 'D', label: '任务', expectedStates: FIVE, stateField: 'status' };
  assert.equal(recordCountFor(named, fields, new Set()),
    Math.min(12, openValueSupply(named, fields, {}, 12)),
    'a named entity is seeded as deep as its names *and* its distinguishable values allow');
  // A counter-named one has no supply to run out of, so the multiplier is what decides.
  assert.equal(recordCountFor(
    { entity: 'D', label: 'D', expectedStates: FIVE, stateField: 'status' }, fields, new Set(),
  ), 10, 'a counter-named entity seeds its board two rows deep — see stateDepthFor');
  // …and four deep when some role reads it by row, because `personaScopedOwnership` hands
  // that role half of them and half of an evenly-cycled list is one full cycle.
  assert.equal(recordCountFor(
    { entity: 'D', label: 'D', expectedStates: FIVE, stateField: 'status' }, fields, new Set(),
    { rowScoped: new Set(['D']) },
  ), 20, 'a row-scoped board needs four rows per state for its persona to see two');
  // An entity with no lifecycle has no coverage rule to scale, so it takes the flat count
  // and the same supply question — 3, doubled to 6 where the identity is a counter. The
  // measured case is a resource entity: `GateStand` and `GroundCrew` on a ground-handling
  // console are three rows each, and a facility with three gate stands is a false statement
  // about the business as much as it is an empty page.
  assert.equal(recordCountFor({ entity: 'M', label: 'M', expectedStates: [] }, fields, new Set()), 6);
  // …but never past a second supply. A photographed entity is bounded by its pool (3-6 per
  // tag) whether or not anything else is drawing from it, so it keeps the flat 3.
  assert.equal(recordCountFor(
    { entity: 'M', label: 'M', expectedStates: [] },
    [...fields, { name: 'cover', label: '封面', type: 'image' }], new Set(),
  ), 3, 'a photographed entity is capped by its photographs, not by its name supply');
});

test('a read-only ToC list presents complete records instead of an operator table', async () => {
  const source = await readStructure('entity-list-view.tsx');
  assert.match(source, /import \{ AUDIENCE, compositionFor \} from '@\/view-renderer\/view-registry'/u,
    'the generated audience constant is the authority; AppContract does not carry audience');
  assert.match(source, /AUDIENCE === 'toc'/u);
  // 判据仍是「一个写动词都没声明」，只是问法换成了 `viewAllows` —— 它两种拼法都认，
  // 而这里读裸动词曾经把 `update_record` 读成「没有写任务」。见 view-action-spelling。
  assert.match(source, /!\(\['create', 'update', 'delete'\] as const\)\.some\(verb => viewAllows\(view, verb\)\)/u,
    'only a list with no mutation task becomes a public reading surface');
  assert.match(source, /\|\| publicReadingSurface\)[\s\S]{0,80}\? 'cards'/u,
    'the public reading decision must reach the actual layout branch');
});

test('a ToC product with no Dashboard View still opens on a landing page, not on a table', async () => {
  // One run in three, and it passed every gate on the way out. A coffee roastery's
  // contract reached `render-app` with four Views, all of kind `List`, and `/`
  // redirecting to `/bean-list` — a consumer brand's front door was an admin table of
  // its own inventory. `scaffold` returned `status: ok`; nothing was broken.
  //
  // The cause is upstream and correct where it lives: prompt-scope pruning keeps a
  // navigated composite only when *every* entity it renders is inside the anchored
  // closure. That is the right rule for an operator's workbench, where a surface showing
  // an entity the prompt never anchored is a scope leak, and it is inverted for a
  // landing page, whose entire job is to show everything the product has. The home View
  // is the first thing pruned and the one thing a ToC product cannot lose.
  //
  // So the front door is synthesized here rather than restored upstream: `/` is the one
  // path the undeclared-surfaces gate exempts by name, the landing View is not a contract
  // View, it has no file under `pages/views/`, and it appears in no navigation — so no
  // coverage, marker or reachability gate can see a surface it did not declare.
  const { mkdir, readFile: read, writeFile, rm } = await import('node:fs/promises');
  const os = await import('node:os');
  const { renderApp } = await import('../scripts/render-app.mjs');
  const root = await scratchDir('nocode-landing-');
  await rm(root, { recursive: true, force: true });
  await mkdir(path.join(root, 'client/src'), { recursive: true });
  await mkdir(path.join(root, 'industry'), { recursive: true });
  const view = (id, title, archetype) => ({
    id, path: `/${id}`, title, archetype,
    columns: [], entities: [], actions: [], stateField: null, regions: [],
  });
  const contract = {
    id: 't', name: '拾光烘焙所', subtitle: null, locale: 'zh-CN', entities: [], stateMachines: [],
    actions: [], queries: [], roles: [], navigation: [],
    views: [view('bean-list', '当季豆单', 'EntityList'), view('store-list', '门店', 'EntityList')],
  };
  const write = async audience => {
    await writeFile(path.join(root, 'client/src/contract.ts'),
      `export const CONTRACT: AppContract = ${JSON.stringify(contract, null, 2)} as const;\n`);
    await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({ audience }));
  };

  await write('toc');
  const rendered = await renderApp(root, {});
  const app = await read(path.join(root, 'client/src/App.tsx'), 'utf8');
  assert.ok(rendered.landingSynthesized, 'the run must report that it synthesized a front door');
  assert.match(app, /<Route path="\/"><Home \/><\/Route>/u);
  assert.match(app, /function Home\(\)[\s\S]*?<ToCLandingView view=\{LANDING_VIEW\} \/>/u, 'the wrapper still lands the visitor on the landing page');
  // 钉的是「根路由不回退到表格」,而机制的名字是 `HomeRedirect` —— 那个函数就是把 `/` 送去
  // 第一个 View 的那一支。原来这里禁的是 `<Redirect` 这个词,而登录门后来也用它把没进门的人
  // 送回门口:一个和这条断言完全无关的跳转,撞在同一个词上。禁词会随着文件里长出别的跳转而
  // 越来越经常地误报,禁机制不会。
  assert.match(app, /function Home\(\) \{[\s\S]*?if \(role && role !== CONTRACT\.defaultRole\) return <HomeRedirect \/>;[\s\S]*?return <ToCLandingView view=\{LANDING_VIEW\} \/>;/u,
    'the root must not fall through to a table: the visitor lands on the landing page, and only a signed-in role above the floor takes the redirect');
  // Empty `entities` is the signal `ToCLandingView` already reads as "every entity this
  // product has" — the synthesized View must not name any, or it shows one section.
  assert.match(app, /entities: \[\],/u);

  // A View this landing page is not: it must stay out of every list a gate walks.
  const registry = await read(path.join(root, 'client/src/view-renderer/view-registry.ts'), 'utf8');
  assert.doesNotMatch(registry, /'home'|'landing'|'nocode-landing'/u,
    'the synthesized landing must not enter the registry — it is not a contract View');

  // The same contract for an operator's product keeps the redirect it always had. This is
  // a ToC-only repair, and a tob console opening on a landing page would be the same
  // defect pointed the other way.
  await write('tob');
  const tob = await renderApp(root, {});
  assert.ok(!tob.landingSynthesized);
  assert.match(await read(path.join(root, 'client/src/App.tsx'), 'utf8'),
    /<Redirect to="\/bean-list" \/>/u);

  // And a ToC product whose Dashboard *survived* pruning must be left alone: the landing
  // page it already routes to is the real one, and synthesizing a second is a duplicate
  // front door with a different id.
  contract.views.unshift(view('home', '首页', 'Dashboard'));
  await write('toc');
  const withHome = await renderApp(root, {});
  assert.ok(!withHome.landingSynthesized, 'a surviving Dashboard is the front door');
  await rm(root, { recursive: true, force: true });
});

test('a continued copy string cannot land inside the wrong language', async () => {
  // Found by adding pt-BR beside every `en`. `eval-sign-in.tsx` held:
  //
  //     en: 'A demo role selector, … permissions to the ', tr: 'Bir demo rol seçici, … göre '
  //       + 'role you pick, but checks no password. Real identity comes from OAuth.',
  //
  // The `+` binds to the last expression on the line above, which is `tr`. So English
  // readers were told the server "scopes data and permissions to the " and nothing more,
  // and Turkish readers got a sentence that switches to English halfway — two languages
  // broken by one comma, in the paragraph whose whole job is saying this page is not a
  // login. Nothing failed: both values are strings and every gate passed.
  //
  // The rule is not "one key per line". Calibrated over the fragment: 111 lines carry two
  // or more variant keys and that compact style is fine, because a value that ends on its
  // own line cannot absorb anything. It is the pairing that is unsafe — a multi-key line
  // followed by a continuation — and that shape now occurs zero times.
  const { readdir } = await import('node:fs/promises');
  const dir = path.join(ROOT, 'template-fragment/structures');
  const offenders = [];
  for (const name of await readdir(dir)) {
    if (!/\.tsx?$/u.test(name)) continue;
    const lines = (await readFile(path.join(dir, name), 'utf8')).split('\n');
    lines.forEach((line, index) => {
      const keys = (line.match(/\b(?:zh|en|tr|pt)\s*:/gu) ?? []).length;
      if (keys >= 2 && /^\s*\+/u.test(lines[index + 1] ?? '')) {
        offenders.push(`${name}:${index + 1}`);
      }
    });
  }
  assert.deepEqual(offenders, [],
    'a  continuation binds to the last key on the line above, not to the one it reads under');
});

test('a create form never asks a question that has one answer', async () => {
  // The lifecycle drop only reaches a field the contract declares a machine for, and a
  // `status` with no transitions is not one — a five-entity memorial declared exactly one
  // lifecycle. So `MemorialPhoto.status`, whose options are ['Publicado'] because that is
  // the only thing a submitted photograph can be, rendered to a visitor as a required
  // listbox holding one back-office word: 「照片提交表单允许访客选择『发布状态』」.
  //
  // Keyed on "one option" and not on "a status without transitions", because
  // `MemorialTribute.tributeType` is also a transition-less status and its options are
  // Vela and Flor — the visitor's actual choice, and the thing that page exists to collect.
  const { settledChoicesIn, createFormFieldsFor } = await import(
    '../template-fragment/structures/form-sections.ts'
  ).catch(() => ({}));
  const source = await readStructure('form-sections.ts');

  assert.match(source, /export function settledChoicesIn/u);
  // Values, not names: dropping a `required` control without supplying its value turns the
  // submit into a 400, which is the reason `initialLifecycleState` exists beside it.
  assert.match(source, /settled\[field\.name\] = options\[0\]/u);
  assert.match(source, /if \(options\.length === 1\)/u);
  // The empty-form guard the lifecycle drop already carried has to survive the widening.
  const fn = source.slice(source.indexOf('export function createFormFieldsFor'));
  assert.match(fn.slice(0, fn.indexOf('\n}')), /kept\.length > 0 \? kept : editable/u);

  // Both halves reach the submission page: the control goes and the value is seeded.
  const adapters = await readStructure('entity-view-adapters.tsx');
  assert.match(adapters, /\.\.\.settledChoicesIn\(formFieldsFor\(fields\)\)/u,
    'the page must seed what its form stopped collecting');

  void settledChoicesIn; void createFormFieldsFor;
});

test('a consumer product with a back office renders it in the console shell', async () => {
  // The shell was one decision per product, read off `audience`, and a ToC product with an
  // operator half needs two: the memorial's six /admin pages rendered inside the public
  // header — a row of consumer destinations over a moderation table — and the review said
  // 「后台布局不符合要求：仍然是公共横向导航，没有固定顶部栏与可折叠侧边管理菜单」. The shell
  // that answers that already existed; nothing could ask for it on half a product.
  const { mkdir, readFile: read, writeFile, rm } = await import('node:fs/promises');
  const os = await import('node:os');
  const { contractViewReachableBy, renderApp } = await import('../scripts/render-app.mjs');

  const view = (id, routePath) => ({
    id, path: routePath, title: id, archetype: 'EntityList',
    columns: [], entities: [], actions: [], stateField: null, regions: [],
  });
  const build = async (navigation, {
    defaultRole = 'visitor',
    roles = [{ id: 'visitor' }, { id: 'admin' }],
  } = {}) => {
    const root = await scratchDir('nocode-console-');
    await rm(root, { recursive: true, force: true });
    await mkdir(path.join(root, 'client/src'), { recursive: true });
    await mkdir(path.join(root, 'industry'), { recursive: true });
    const contract = {
      id: 't', name: 'Memorial', subtitle: null, locale: 'pt-BR', defaultRole,
      entities: [], stateMachines: [], actions: [], queries: [],
      roles, navigation,
      views: [view('home', '/memorials'), view('admin-deceased', '/admin/deceased')],
    };
    await writeFile(path.join(root, 'client/src/contract.ts'),
      `export const CONTRACT: AppContract = ${JSON.stringify(contract, null, 2)} as const;\n`);
    await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({ audience: 'toc' }));
    await renderApp(root, {});
    const app = await read(path.join(root, 'client/src/App.tsx'), 'utf8');
    await rm(root, { recursive: true, force: true });
    return app;
  };

  const withConsole = await build([
    { label: 'Início', view: 'home', roles: ['visitor', 'admin'] },
    { label: 'Falecidos', view: 'admin-deceased', roles: ['admin'] },
  ]);
  // Read off the navigation, not guessed: an entry declaring roles the default role is not
  // among is a page this product does not open to its public.
  assert.match(withConsole, /const CONSOLE_PATHS: readonly string\[\] = \["\/admin\/deceased"\]/u);
  assert.match(withConsole, /^function ConsoleShell\(\)/mu, 'the console shell is emitted beside the public one');
  assert.equal((withConsole.match(/^function Shell\(\)/gmu) ?? []).length, 1,
    'two shells in one file may not share a name');
  assert.match(withConsole, /^const CONSOLE_NAV_COPY/mu, 'nor a copy table');
  // The choice has to survive a wouter navigation: a reader clicking into /admin from a
  // public page never reloads, so a shell picked once from window.location would leave
  // them in the consumer header until they reloaded.
  assert.match(withConsole, /const \[location\] = useLocation\(\)/u);
  assert.match(withConsole, /location === path \|\| location\.startsWith\(path \+ '\/'\)/u,
    'a record page belongs in the same shell as the list it was opened from');
  assert.doesNotMatch(withConsole, /\$\{[a-z]/u, 'no unresolved template marker reached the file');

  // `defaultRole` is the signed-in role the generated preview starts under, not always
  // the public audience. A ToC brief can choose admin for evaluation while still
  // declaring an explicit visitor role. Classifying the planes through admin swept the
  // entire storefront into the console and left the public header reachable only at `/`.
  const adminDefault = await build([
    { label: 'Home', view: 'home', roles: ['visitor', 'admin'] },
    { label: 'Operations', view: 'admin-deceased', roles: ['admin'] },
  ], { defaultRole: 'admin' });
  assert.match(adminDefault, /const CONSOLE_PATHS: readonly string\[\] = \["\/admin\/deceased"\]/u,
    'an explicit visitor role defines the public plane even when admin is the preview default');
  assert.doesNotMatch(adminDefault, /const CONSOLE_PATHS:[^\n]*"\/memorials"/u,
    'a visitor-reachable storefront route must stay in the consumer shell');
  assert.equal(contractViewReachableBy({
    navigation: [{ view: 'members', roles: [] }],
    views: [{ id: 'members', archetype: 'EntityList', entities: ['Member'] }],
    roles: [{ id: 'visitor', entityPermissions: { Member: { read: false } } }],
  }, 'members', 'visitor'), false,
  'an unscoped navigation entry over private entities is still an operator route');

  // And a product with no operator half emits exactly what it emitted before.
  const publicOnly = await build([{ label: 'Início', view: 'home', roles: [] }]);
  // `useLocation` is no longer in this list: every product subscribes to the location now,
  // because `App`'s sign-in branch does — a `<Link href="/sign-in?next=…">` in the product's
  // own header is an ordinary wouter navigation, and a branch that samples
  // `window.location.pathname` never re-evaluates for it. See sign-in-route-subscription.
  // What must still be absent is the second shell itself.
  assert.doesNotMatch(publicOnly, /ConsoleShell|AppShell|CONSOLE_PATHS/u,
    'a ToC product with no role-scoped page must not grow a second shell');
  assert.equal((publicOnly.match(/const \[location\] = useLocation\(\)/gu) ?? []).length, 1,
    'one subscription, in App; a single-shell product has no AppShell to add a second');
});

test('a detail page shows the records that point at it, and can add one', async () => {
  // The counts were on the record and the records were nowhere. A memorial stated
  // 「照片 2 · 记忆 2 · 评论 2」 — number columns on the falecido itself — and drew no
  // gallery, no memories, no comments and no way to add any without leaving the page:
  // 「点蜡烛、献花、上传、评论也没有嵌入纪念馆页面」. `useRelationOptions` was the outbound
  // half (the picker a form shows for this record's own relations) and there was no
  // inbound half at all.
  const page = await readStructure('entity-detail-view.tsx');
  // 跟着 import 走,不钉文件名。这一段(`inboundRelationsTo`、`pointsAt`、`RelatedRecords`)
  // 后来被抽进了自己的模块,行为一个字没动,而三条断言一起变红 —— 它们读的是代码住在哪儿,
  // 不是产品做什么。解析一次 import,下一次搬家也跟得上。
  const from = /import \{[^}]*\bRelatedRecords\b[^}]*\} from '\.\/([\w-]+)'/u.exec(page);
  const source = from ? await readStructure(`${from[1]}.tsx`) : page;

  // Derived from the contract, so no pack or payload has to declare anything: an inbound
  // relation is another entity's `relation` field naming this one.
  assert.match(source, /function inboundRelationsTo/u);
  assert.match(source, /field\.type === 'relation' && field\.relationEntity === entity/u);

  // Both spellings of a relation value. The form stores the target's `id` (that is what
  // `useRelationOptions` offers) and `fixtures --apply` writes its identity string, so a
  // matcher that knew one would show an empty gallery on the other history.
  const matcher = source.slice(source.indexOf('function pointsAt'));
  assert.match(matcher.slice(0, matcher.indexOf('\n}')), /String\(parent\.id\)[\s\S]*parent\[parentPrimary\]/u,
    'a child must match its parent by id or by identity, not by one of them');

  // The relation is bound rather than offered: the section already stands inside the
  // record it would ask about.
  assert.match(source, /setValues\(\{ \.\.\.settledChoicesIn\(fields\), \[relation\.field\]: String\(parent\.id\) \}\)/u);
  // And the controls this create form must not draw: a closed field with one option is
  // not a question, so it is dropped and its one answer seeded instead.
  assert.match(source, /const formFields = createFormFieldsFor\(fields, null, primary\)/u);
  assert.match(source, /fields=\{formFields\}/u);

  // And it is rendered, inside the panel — `ViewRoot` is a two-column grid, so a third
  // child of it lands in the 16rem rail rather than under the record.
  const panel = page.slice(page.indexOf('export function EntityDetailView'));
  // `(relation, index)` since the first section can carry the page's primary action — see
  // `detail-page-weight.test.mjs`. The section list itself is unchanged: every inbound
  // relation still gets one.
  //
  // 这一列被提成了一个 `const` —— 因为它现在要先问一遍每个子实体的授权(`usePermissionsFor`),
  // 才知道哪一段可以升为主操作。所以断言认两种写法:直接 `.map` 的那一种,和先取出来再 `.map`
  // 的那一种。守的是「每个入向关系都画一段,并且带上 index」,不是它写在一行还是两行。
  assert.match(
    panel,
    /(?:inboundRelationsTo\(entity\)|inboundRelations)\.map\(\(relation, index\) => \(/u,
    'every inbound relation must still get one section, and with its index',
  );
  assert.match(page, /inboundRelationsTo\(entity\)/u,
    'the page still has to ask the contract which entities point at this one');
  assert.ok(panel.indexOf('<RelatedRecords') < panel.indexOf('</ViewRoot>'),
    'the sections must render inside the view root');
});

test('a dashboard tile never puts a sum of quantities under an entity label', async () => {
  // The second time this tile was misread on the same product. `measureFieldOf` sums the
  // first money-or-number column and `StatTile` prints the entity's label above it, so a
  // memorial showed 「Falecido 564」 — the two seeded 逝者's visit counts added together —
  // and the acceptance review read it as the record count it is labelled as. `MetricTile`
  // was the first answer and it only reaches the 109 of 416 packs that declare `metrics`;
  // no derived contract declares any, so the guess is what a derived product always gets.
  //
  // The rule the file already states is the fix: "an amount is what a console's home page
  // is read for, and a quantity is a detail of one row" argues for money and against the
  // plain-number fallback. Corpus: 227 of 1453 entities keep a money sum, 396 stop summing
  // a quantity, 830 were already counting.
  const source = await readStructure('dashboard-summary.tsx');

  const headline = source.slice(source.indexOf('function headlineFieldOf'));
  assert.ok(headline.startsWith('function headlineFieldOf'), 'the headline has its own lookup');
  const body = headline.slice(0, headline.indexOf('\n}'));
  assert.match(body, /MONEY_TYPES/u);
  assert.doesNotMatch(body, /NUMERIC_TYPES/u,
    'a quantity must not become the headline figure under the entity name');

  // The trend keeps the wider measure, because it prints its own axis label and so says
  // what it is plotting. Removing that would be a different change with no defect behind it.
  assert.match(source, /function measureFieldOf[\s\S]{0,240}NUMERIC_TYPES/u);
  assert.match(source, /value: \{ label: measure\?\.label \?\? COPY\.count/u);

  // And the tile that does sum something must name the column it summed — and, since
  // `dashboard-denied-and-failed.test.mjs`, say which arithmetic it used: the entity label
  // is equally true of a count and of a sum, so naming the column alone still left nothing
  // on screen that said 合计 rather than 计数.
  assert.match(source, /`\$\{label\} · \$\{measure\.label \?\? measure\.name\} · \$\{COPY\[aggregate \?\? 'sum'\]\}`/u);
});

test('a record route never shadows the sibling pages declared after it', async () => {
  // wouter's `<Switch>` renders the first child whose path matches, and a Detail View
  // emits two routes: its page and `<path>/:record`. Emitted in `contract.views` order
  // that parameter eats every literal sibling declared later — and it does not 404, which
  // would look like a bug. It renders the Detail surface hunting for a record named
  // "photos" and showing its not-found state, which reads as a missing record.
  //
  // Measured on a delivered memorial whose Detail View sat third: `/memorial/photos`,
  // `/memorial/memories`, `/memorial/comments` and `/memorial/tributes` were all listed in
  // the navigation and none of them opened. `/memorial/search` worked, because it was
  // declared before the Detail View — which is the tell that this is an ordering bug and
  // not a routing one.
  const { mkdir, readFile: read, writeFile, rm } = await import('node:fs/promises');
  const os = await import('node:os');
  const { renderApp } = await import('../scripts/render-app.mjs');
  const root = await scratchDir('nocode-route-order-');
  await rm(root, { recursive: true, force: true });
  await mkdir(path.join(root, 'client/src'), { recursive: true });
  await mkdir(path.join(root, 'industry'), { recursive: true });

  const view = (id, routePath, archetype) => ({
    id, path: routePath, title: id, archetype,
    columns: [], entities: [], actions: [], stateField: null, regions: [],
  });
  const contract = {
    id: 't', name: 'Memorial Digital', subtitle: null, locale: 'pt-BR', entities: [],
    stateMachines: [], actions: [], queries: [], roles: [], navigation: [],
    views: [
      view('memorial-search', '/memorial/search', 'EntityList'),
      view('memorial-detail', '/memorial', 'EntityDetail'),
      view('public-photos', '/memorial/photos', 'EntityList'),
      view('public-tributes', '/memorial/tributes', 'EntityList'),
    ],
  };
  await writeFile(path.join(root, 'client/src/contract.ts'),
    `export const CONTRACT: AppContract = ${JSON.stringify(contract, null, 2)} as const;\n`);
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({ audience: 'toc' }));
  await renderApp(root, {});
  const app = await read(path.join(root, 'client/src/App.tsx'), 'utf8');

  const at = pathname => app.indexOf(`<Route path="${pathname}"`);
  const record = at('/memorial/:record');
  assert.ok(record > -1, 'the Detail View still gets its per-record address');
  for (const sibling of ['/memorial/photos', '/memorial/tributes', '/memorial/search']) {
    assert.ok(at(sibling) > -1, `${sibling} must still be routed`);
    assert.ok(at(sibling) < record,
      `${sibling} is declared after /memorial/:record, so <Switch> gives it to the record route`);
  }
  // The page itself is a literal too and must keep its own address.
  assert.ok(at('/memorial') > -1 && at('/memorial') < record);
  await rm(root, { recursive: true, force: true });
});

test('the ToC header wraps as a row, not inside its own nav cell', async () => {
  // Measured at 390px on a real generated product, before and after: a 4-destination
  // header was 212px tall over 4 nav rows and is now 124px over 1, and a synthetic
  // 10-destination nav went from 500px over 10 rows — 59% of an 844px phone spent on
  // chrome before the hero — to 220px over 3. 768 and 1440 are unchanged at 68px, and
  // nothing goes offscreen at any width.
  //
  // The cause was structural rather than a spacing value. The header row held three
  // blocks and only the nav could give way, so a nav too wide for its cell wrapped
  // *inside* the cell and pushed the bar downwards. Letting the header itself wrap
  // gives the nav a full second row on a phone and costs the desktop nothing.
  const source = await readFile(path.resolve(ROOT, 'scripts/render-app.mjs'), 'utf8');
  const design = await readFile(
    path.resolve(ROOT, 'template-fragment/structures/design-system.ts'), 'utf8');
  const header = design.match(/SHELL_HEADER_TOC = ([\s\S]*?);\n/u)?.[1] ?? '';
  assert.match(header, /\bflex-wrap\b/u, 'the ToC header row must be allowed to wrap');
  // `justify-between` has to go with the wrap: it distributes each *line*, so a lone
  // wrapped child would be stretched across the full row instead of starting at the edge.
  assert.doesNotMatch(header, /\bjustify-between\b/u,
    'a wrapping row cannot use justify-between — the role switcher carries ml-auto instead');

  const toc = source.slice(source.indexOf('function tocShell'), source.indexOf('function tobShell'));
  // `(?!<div)` is what makes this the nav's own wrapper: the match may not cross another
  // opening div on its way to `<ViewNav>`. Without it the first `min-w-0` in the shell won,
  // and that is the brand block now that a long name is allowed to shrink.
  const navWrapper = toc.match(
    /<div className="([^"]*\bmin-w-0\b[^"]*)">(?:(?!<div)[\s\S])*?<ViewNav(?:\$\{plane \?[^\n]*?\})? className=/u,
  )?.[1] ?? '';
  assert.ok(navWrapper, 'the nav wrapper moved');
  // `w-full` is what claims the second row, and `sm:flex-1` is what gives it up again.
  // Both halves are load-bearing and the pairing is the part that is easy to get wrong:
  // `flex-1` sets `flex-basis: 0`, a basis beats a width, and an A/B that kept `flex-1`
  // on at every width measured byte-identical to the unfixed baseline.
  assert.match(navWrapper, /\bw-full\b/u, 'the nav must claim a full row on a phone');
  assert.match(navWrapper, /\bsm:w-auto\b/u, 'and give that row back from sm: up');
  assert.match(navWrapper, /\bsm:flex-1\b/u, 'sharing the header row from sm: up');
  assert.doesNotMatch(navWrapper, /(?<!:)\bflex-1\b/u,
    'an unprefixed flex-1 sets flex-basis:0 and silently defeats w-full at every width');

  // 这一格现在装着四个控件：提醒、主题、语言和角色切换器（产品没声明提醒、或只说一种语言时,
  // 对应的那个自己返回 null）。断言读的是**装着 RoleSwitcher 的那一格**，而不是「只装着它的
  // 那一格」—— 后者会因为多了一个兄弟节点而失配，读起来像 `ms-auto` 掉了，其实一个类都没动。
  // 兄弟节点和它们之间的 JSX 注释都写成任意个：这一格的成员还会变，而这条测试问的是那一格的
  // 类，不是它装了谁。
  const sibling = String.raw`(?:<[A-Z]\w*[^>]*\/>|\{\/\*[\s\S]*?\*\/\})\s*`;
  const role = toc.match(new RegExp(String.raw`<div className="([^"]*)">\s*(?:${sibling})*<RoleSwitcher \/>`, 'u'))?.[1] ?? '';
  // `ms-auto`，不是 `ml-auto`：这一格靠自动外边距推到行末，而「行末」在阿拉伯语里是左边。
  assert.match(role, /\bms-auto\b/u,
    'the role switcher is what pushes itself to the end once justify-between is gone');
  assert.match(role, /\bsm:order-last\b/u,
    'and moves back behind the nav from sm: up, where all three fit on one line');

  // DOM order is brand, role, nav — the phone reading order, which needs no order-*
  // class on the narrow screen where the layout is under the most pressure. Only the
  // desktop reorders, and only the role switcher does it.
  assert.ok(toc.indexOf('<RoleSwitcher />') < toc.indexOf('<ViewNav'),
    'the role switcher must precede the nav in the DOM so the phone needs no order class');
});

test('the hero says what the product promises, not what its booking form asks for', async () => {
  // What the coffee run actually shipped: an `<h1>` reading the app's name over a
  // subtitle 「我们会记录」 and five pills — 称呼 / 联系电话 / 期望到店日期 / 人数 / 备注.
  // Those are the *fields of the booking entity*, printed on the front page of a coffee
  // brand. `FieldChips` is a reasonable answer for a contract that says nothing else, and
  // it was the wrong answer while the person's own sentence sat unread one directory over
  // in `industry/requirement-baseline.json`, which every run writes.
  //
  // `source: 'user'` is the tag that separates it from the machine-written scope notes
  // that fill the same array — "Retain the selected industry capability CoffeeBean." is a
  // requirement too, and putting *that* on a hero is a worse failure than the pills.
  const { mkdir, readFile: read, writeFile, rm } = await import('node:fs/promises');
  const os = await import('node:os');
  const { renderApp } = await import('../scripts/render-app.mjs');
  const root = await scratchDir('nocode-promise-');
  await rm(root, { recursive: true, force: true });
  await mkdir(path.join(root, 'client/src'), { recursive: true });
  await mkdir(path.join(root, 'industry'), { recursive: true });
  const contract = {
    id: 't', name: '拾光烘焙所', subtitle: null, locale: 'zh-CN', entities: [], stateMachines: [],
    actions: [], queries: [], roles: [], navigation: [],
    views: [{
      id: 'home', path: '/home', title: '首页', archetype: 'Dashboard',
      columns: [], entities: [], actions: [], stateField: null, regions: [],
    }],
  };
  await writeFile(path.join(root, 'client/src/contract.ts'),
    `export const CONTRACT: AppContract = ${JSON.stringify(contract, null, 2)} as const;\n`);
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({ audience: 'toc' }));
  const baseline = async requirements =>
    writeFile(path.join(root, 'industry/requirement-baseline.json'), JSON.stringify({ requirements }));
  const promise = async () => {
    await renderApp(root, {});
    const registry = await read(path.join(root, 'client/src/view-renderer/view-registry.ts'), 'utf8');
    return JSON.parse(registry.match(/PRODUCT_PROMISE: string \| null = (.*);/u)[1]);
  };

  const REAL = '访客可以浏览当季豆单、了解门店与冲煮课程，并在线预约杯测席位';
  await baseline([
    { source: 'industry', text: 'Retain the selected industry capability CoffeeBean.' },
    { source: 'user', text: REAL },
    { source: 'user', text: '第二句用户需求' },
  ]);
  assert.equal(await promise(), REAL,
    'the hero takes the user\'s own sentence, and takes it over an industry scope note '
      + 'that sits ahead of it in the same array');

  // The first user requirement and not any user requirement: it is the prompt's opening
  // sentence, which is the one that says what the product is for. Scanning past it to a
  // later entry picks an arbitrary clause out of the middle of somebody's brief.
  await baseline([{ source: 'user', text: '短句' }, { source: 'user', text: REAL }]);
  assert.equal(await promise(), '短句');

  // Wide characters count double, so one bound holds over both scripts. 120 CJK
  // characters is 240 display columns and too long for a hero; the same count of Latin
  // ones is 120 and fits. Measuring `.length` instead would have accepted the first.
  await baseline([{ source: 'user', text: '访'.repeat(120) }]);
  assert.equal(await promise(), null, 'a wall of CJK text is not a hero subtitle');
  await baseline([{ source: 'user', text: 'a'.repeat(120) }]);
  assert.equal(await promise(), 'a'.repeat(120), 'the same character count in Latin fits');

  // The bound came down from 200 to 150 on a real derived pet-boarding product: this is
  // its whole user requirement, width 174, and it shipped as the hero's subtitle — the
  // request's own field enumeration, parentheses and all, where the product's promise
  // belongs. Kept verbatim rather than as `'访'.repeat(88)`, because what makes it wrong
  // is that it is a paragraph of requirements and the length is only the symptom.
  const PARAGRAPH = '面向宠物主人：展示可预约的寄养房型与照护服务，浏览房间照片与照护说明，'
    + '提交寄养预约申请（选择服务类型、入住日期、离店日期、期望到店时段、宠物数量），'
    + '提交后由工作人员人工确认';
  await baseline([{ source: 'user', text: PARAGRAPH }]);
  assert.equal(await promise(), null,
    'a requirement paragraph is not a hero subtitle, at any width under the old bound');
  // And the sentence the bound must not take with it: a real authored Chinese subtitle,
  // width 60. The two points bracket the window 150 sits in.
  await baseline([{ source: 'user', text: REAL }]);
  assert.equal(await promise(), REAL, 'one real sentence still passes');

  // The brief is a Markdown document and `requirement-baseline.json` keeps each leaf
  // exactly as authored, markers included — that file's job is tracing a requirement back
  // to the line it came from. This is the boundary where a leaf stops being a record and
  // becomes a sentence on a page, so this is where the markup has to come off. The real
  // coffee run shipped its hero as 「**访客**：浏览品牌故事…」 with the asterisks drawn as
  // text, from exactly this line of bench/prds/toc-coffee-brand.md.
  await baseline([{
    source: 'user',
    text: '- **访客**：浏览品牌故事、咖啡豆目录、门店信息，无需登录即可下单咨询。',
  }]);
  assert.equal(await promise(), '访客：浏览品牌故事、咖啡豆目录、门店信息，无需登录即可下单咨询。',
    'no Markdown marker reaches the hero');

  // Measured on what will be displayed. `**` occupies no width on the page, so a sentence
  // pushed over the bound by its own markers would be dropped for a hero it does fit.
  // Exactly at the bound after stripping, and four characters over it before: if the
  // markers were measured this would be dropped for a hero it fits.
  await baseline([{ source: 'user', text: `**${'a'.repeat(150)}**` }]);
  assert.equal(await promise(), 'a'.repeat(150), 'the width bound is applied after stripping');

  // Every way the file can fail to say anything restores the previous hero exactly,
  // rather than baking `undefined` or a stray industry note into the registry.
  await baseline([{ source: 'industry', text: 'Retain the selected industry capability.' }]);
  assert.equal(await promise(), null, 'an industry note is never the promise');
  await baseline({ notAnArray: true });
  assert.equal(await promise(), null);
  await writeFile(path.join(root, 'industry/requirement-baseline.json'), 'not json');
  assert.equal(await promise(), null);
  await rm(path.join(root, 'industry/requirement-baseline.json'));
  assert.equal(await promise(), null, 'a run without the file must still render');

  // The hero reads it, and never falls back to field labels: the schema belongs on the
  // form. Real record facts are different — they are the product proof the fold needs,
  // and a decorative PAGE_HERO_PHOTO cannot replace them.
  const landing = await read(
    path.resolve(ROOT, 'template-fragment/structures/toc-landing-view.tsx'), 'utf8');
  assert.match(landing, /PRODUCT_PROMISE/u, 'the landing view must read the baked promise');
  assert.match(landing, /CONTRACT\.subtitle \?\? PRODUCT_PROMISE/u,
    'a subtitle the contract states outranks the sentence recovered from the brief');
  // Two halves, and they are asserted separately because they guard different things.
  //
  // *Whether* to show product proof is decided here. *What may fill it* is decided in the
  // plan: `heroChipsOf` answers with a record or with a list of offers and never with a
  // schema.
  // That is the half that closes the measured defect — a derived pet-boarding product drew
  // 「我们会记录」 over 宠物主人 / 手机号 / 寄养房型 above two bands of real photographs,
  // which is a booking form's field list printed where the product's promise belongs. The
  // content rule, rather than the presence of a promise, is what prevents that leak.
  assert.match(landing, /const showHeroChips = Boolean\(heroChips\) && !hasCollectsSection/u,
    'the pills run only when the plan answered and the page is not already drawing that '
      + 'list as its own section');
  // `!heroMedia` and not `!heroSplit`: a record photograph is itself business proof;
  // PAGE_HERO_PHOTO is intentionally held outside the records and is atmosphere only.
  // The run13 freediving page had the latter, suppressed every record preview, and its
  // 1280×720 fold contained no business surface at all. A decorative image may sit beside
  // the product proof, never discharge it.
  assert.match(landing, /const showHeroChips = [^;]*!heroMedia/u,
    'only a photograph bound to a real record may replace the hero record preview');
  assert.doesNotMatch(landing, /const showHeroChips = [^;]*!heroSplit/u,
    'heroSplit also counts a decorative PAGE_HERO_PHOTO and must not suppress product proof');
  // And the row is a record's values or a list of offers — never `collectedLabels`.
  assert.match(landing, /showHeroChips && heroChips\?\.mode === 'record'/u);
  assert.match(landing, /showHeroChips && heroChips\?\.mode === 'offers'/u);
  assert.doesNotMatch(landing, /labels=\{heroChips\}/u,
    'the hero pills are never the schema the collects section draws');

  const offers = landing.slice(
    landing.indexOf('function HeroOfferChips'), landing.indexOf('function ContentSection'));
  assert.match(offers, /CONTRACT\.entities\.find[\s\S]*?\.label/u,
    'a compact record preview says which kind of offer it is showing');
  assert.match(offers, /data-record-id=\{offer\.id\}[\s\S]*?cn\(SURFACE, '[^']*min-h-16/u,
    'first-screen offers are real, readable record surfaces — not decorative chips');
  await rm(root, { recursive: true, force: true });
});

test('plainProse takes Markdown markers off a brief line without eating the author\'s characters', async () => {
  // The half of the hero fix that is a pure function, tested as one. `readProductPromise`
  // above proves the sentence arrives stripped; this proves the stripping is a Markdown
  // reader rather than a delete-every-star pass — the failure mode a regex reaching for
  // `**` invites is a filename, a footnote mark or a multiplication losing a character,
  // which is this same defect pointed the other way.
  const { plainProse } = await import('../scripts/render-app.mjs');
  const cases = [
    // The line the coffee run actually shipped, and its bullet.
    ['- **访客**：浏览品牌故事、门店信息', '访客：浏览品牌故事、门店信息'],
    ['1. **第一步**：录入到货单', '第一步：录入到货单'],
    ['## 项目背景', '项目背景'],
    ['> 引用的一句话', '引用的一句话'],
    ['***三重***标记', '三重标记'],
    ['~~作废~~ 现行', '作废 现行'],
    // A link keeps its text and loses its target: a URL read out mid-sentence is not a
    // sentence, and an image keeps its alt text for the same reason.
    ['见 [产品说明](https://example.com/a_b) 一节', '见 产品说明 一节'],
    ['![货架](https://img/x.jpg) 冷链仓储', '货架 冷链仓储'],
    ['run `forge verify` first', 'run forge verify first'],
    // Characters the author meant. An unmatched star, a star with a space after it, an
    // identifier's underscores, and a backslash-escaped star all survive intact.
    ['库存 2 * 3 = 6 件', '库存 2 * 3 = 6 件'],
    ['字段 snake_case_name 必填', '字段 snake_case_name 必填'],
    ['a \\*literal\\* star', 'a *literal* star'],
    ['5 * 每箱数量', '5 * 每箱数量'],
    ['no markup at all', 'no markup at all'],
    ['', ''],
  ];
  for (const [input, expected] of cases) {
    assert.equal(plainProse(input), expected, `plainProse(${JSON.stringify(input)})`);
  }
  assert.equal(plainProse(undefined), '', 'a missing text is an empty promise, not "undefined"');
});

test('a reserved media box is never drawn as an empty coloured rectangle', async () => {
  // What a generated coffee product shipped: create one bean through its own form without
  // picking a photograph, and the catalogue card opens with a 253×190 blank grey area
  // above the name — indistinguishable at a glance from a picture that failed to load.
  // Reproduced on the coldchain product the same way, because the cause is structural
  // rather than per-pack: the media box is reserved per *entity*, so a card grid keeps it
  // on the records that left it empty (drop it per record and the row's titles land on
  // different baselines), and every surface that reserved one drew it as a bare
  // `bg-muted` div. Four call sites, four blank blocks.
  //
  // Stated as a property of the markup rather than as a list of the four, so it holds for
  // the fifth: an element painted a flat surface colour with nothing inside it *is* a
  // blank placeholder box, whatever it was reserved for. The wrapper spelt
  // `bg-muted/30`-and-friends is a tint behind real content and not what this is about.
  const files = (await readdir(path.join(ROOT, 'template-fragment/structures')))
    .filter(name => name.endsWith('.tsx'));
  const EMPTY_SURFACE = /<(\w+)\s[^>]*className="[^"]*\bbg-muted(?![\w/-])[^"]*"[^>]*\/>/gu;
  const offenders = [];
  for (const name of files) {
    const source = stripComments(await readStructure(name));
    for (const [element, tag] of source.matchAll(EMPTY_SURFACE)) {
      // Native media with controls paints its own interactive contents; a bare div does not.
      if (['video', 'audio'].includes(tag) && /\bcontrols(?:\s|=|\/?>)/u.test(element)) continue;
      offenders.push(`${name}: ${element.trim()}`);
    }
  }
  assert.deepEqual(offenders, [],
    'a self-closing element painted bg-muted has nothing in it — give it a mark, the way '
      + '`NoPhoto` and `FileGlyph` in record-image.tsx / record-cards.tsx do');

  // And the placeholder those surfaces reach for actually draws something.
  const image = await readStructure('record-image.tsx');
  assert.match(image, /export function NoPhoto/u, 'the shared no-photograph box is exported');
  const noPhoto = image.slice(image.indexOf('export function NoPhoto'));
  assert.match(noPhoto.slice(0, noPhoto.indexOf('export function RecordThumb')), /<ImageMark\b/u,
    'NoPhoto carries a picture mark — a mark is the whole difference between an absence '
      + 'and a fault');
  assert.match(image, /from 'lucide-react'/u);
});

// Browser QA reads a visible `button` whose label matches a verb pattern as a business
// command, and that pattern contains 查看 and `view` -- so 「查看大图」/「View full size」
// was collected as a command the contract cannot see. Measured on two bench lanes before
// this marker existed: 10 findings, split across `business-command-missing-contract-marker`,
// an unverified label, and one unverified target per page that draws a photograph. The
// remedy the collector prints ("mark it data-business-capability") is the wrong repair
// here, because there is no contract action to name -- enlarging is chrome, and
// `data-business-utility` is the collector's own word for that.
test('the enlarge control declares itself chrome, so QA does not count it as a business command', async () => {
  const image = stripComments(await readStructure('record-image.tsx'));
  const trigger = image.match(/<button[\s\S]*?data-enlarge-image="true"[\s\S]*?>/u);
  assert.ok(trigger, 'the enlarge trigger is no longer a button carrying data-enlarge-image');
  assert.match(trigger[0], /data-business-utility="enlarge-image"/u,
    'an unmarked enlarge button is collected as an inert business command on every page '
      + 'that draws a photograph');
  // Not the other marker. A control carrying `data-business-action` or
  // `data-business-capability` declares itself a command *whatever* its label says, and the
  // pass would then require an observable domain result from a lightbox.
  assert.doesNotMatch(trigger[0], /data-business-(?:action|capability)=/u,
    'enlarging is not a command against the record');
});

test('a photograph that fails to load falls back to the no-photograph box, not to nothing', async () => {
  // The second half of the same defect, and the one that outlives the placeholder: this
  // used to answer a 404 with `style.display = 'none'` on itself. That is right about not
  // leaving the browser's broken-image glyph on the page and wrong about what to leave
  // instead — on a card grid the reserved band then collapsed to zero height and that card
  // alone lost its top, so one unreachable photograph misaligned the whole row. `precompute`
  // verifies the seeded ids resolve, but a product whose photographs arrive from an import
  // or a user upload has to degrade to the layout without them.
  const image = stripComments(await readStructure('record-image.tsx'));
  assert.doesNotMatch(image, /style\.display/u,
    'hiding the element is not a fallback — it removes the box the layout reserved');
  // The failing src still has to reach `setFailed`, but it no longer does so from the
  // `img` attribute directly: enlarging put the thumbnail inside a `Dialog` trigger, so
  // `RecordThumb` hands the recorder down and `Enlargeable` wires it to both copies of the
  // picture — the thumbnail and the full-size one. Asserted as the two halves of that
  // chain rather than as one spelling, because the spelling is what the refactor moved and
  // the chain is what the fallback depends on.
  assert.match(image, /onFailed=\{\(\) => setFailed\(value\)\}/u,
    'the failing src is no longer handed to the recorder, so nothing resets the fallback');
  assert.match(image, /onError=\{onFailed\}/u,
    'the image no longer reports its own failure, so a 404 leaves a broken-image glyph');
  // Keyed on the src that failed rather than on a boolean: React reuses this `img` across
  // the records of a list, so a flag set by one record's 404 would still be set when the
  // node is next used for a record whose photograph is fine.
  assert.match(image, /useState<string \| null>\(null\)/u);
  assert.match(image, /if \(failed === value\) return <>\{fallback\}<\/>;/u,
    'the failed src is compared against the current one, which is what resets it');

  // Every surface that reserves a media box names what goes in it when there is no
  // photograph. `entity-detail-view` and `entity-view-adapters` are deliberately absent:
  // neither reserves a box (the sizing classes sit on the `img` itself), so on those two
  // a record with no photograph is a card with no band rather than a card with a hole.
  const RESERVED_BOX = ['record-cards.tsx', 'record-table.tsx', 'dashboard-view.tsx', 'toc-landing-view.tsx'];
  for (const name of RESERVED_BOX) {
    const source = stripComments(await readStructure(name));
    for (const [element] of source.matchAll(/<RecordThumb\b[\s\S]*?\/>/gu)) {
      assert.match(element, /fallback=\{/u,
        `${name} draws a thumbnail into a reserved box without saying what fills it when `
          + 'the record has no photograph');
    }
  }
});

test('the no-photograph box leaves every browser-QA marker exactly where it was', async () => {
  // The placeholder is on the page in the case the audits care most about — a record with
  // no photograph — so it is worth stating that it cannot buy the layout fix by making a
  // gate easier to pass. It carries a glyph and no text, which is what keeps it out of
  // both readings: `carriesValue` counts a visible `img[src]` in the cell and an SVG is
  // not one, and the inert-control gate reads text-bearing leaf elements and this has no
  // text node at all. `aria-hidden` besides — that this record has no photograph is not a
  // fact a screen reader needs read to it, and these surfaces all name the record beside
  // the box.
  const image = stripComments(await readStructure('record-image.tsx'));
  const noPhoto = image.slice(image.indexOf('export function NoPhoto'), image.indexOf('export function RecordThumb'));
  assert.match(noPhoto, /aria-hidden="true"/u);
  assert.doesNotMatch(noPhoto, />[^<>{}\s][^<>]*</u, 'the placeholder must carry no text node');
  assert.doesNotMatch(noPhoto, /\baria-label\b|\btitle=/u, 'nor a label that reads as one');

  // The column binding is the marker a photograph column would otherwise lose, and it
  // lives on the wrapper rather than on the picture precisely so that it survives a
  // record with no photograph and a photograph that 404s alike. A column reported unbound
  // because an image failed is a report about the network, not about the product.
  const cards = stripComments(await readStructure('record-cards.tsx'));
  assert.match(cards, /'data-field-name': field, 'data-field-value': field/u,
    'ImageColumn still binds the column it stands for');
});


// ---------------------------------------------------------------------------
// The landing page's one conversion path.
//
// A ToC product's whole business outcome is one link and one form: the hero's
// call-to-action, and whatever it opens. Every gate the pipeline runs stayed green while
// that path was broken in three separate places, because each gate asks whether a thing
// exists rather than whether a person can get through it. The three below were found by
// clicking the CTA in a browser and reading what came back.

test('the hero offers a second call-to-action only when it is a different one', async () => {
  const source = await readStructure('toc-landing-view.tsx');

  // Measured on a generated coffee-shop product: all four of its Views are `List`, so
  // `findActionableView` fell through to `/tasting-console` and `findBrowseView` then
  // picked the same View. The hero drew 立即咨询 and 查看全部 side by side, styled as a
  // primary and a secondary offer, both pointing at one URL — a choice that is not one.
  assert.match(source, /const\s+browseCandidate\s*=/u,
    'the browse destination must be a candidate that can be rejected, not the final value');
  assert.match(source, /browseCandidate\?\.id\s*===\s*actionView\?\.id\s*\?\s*null\s*:\s*browseCandidate/u,
    'the quieter CTA must be dropped when it resolves to the same View as the primary one');

  // Explicit public browsing takes precedence; undeclared contracts retain the actionable fallback.
  assert.match(source, /const\s+actionView\s*=\s*declaredBrowse\s*\?\?\s*\(primaryEntity\s*\?\s*findActionableView\(/u,
    'the primary CTA honors declared browsing and retains findActionableView as fallback');
});

test('a create-only role gets a form from every read-gated record kind, not a denial', async () => {
  const source = await readFile(
    path.join(ROOT, 'template-fragment/view-renderer/ViewRenderer.tsx'), 'utf8');
  const bare = stripComments(source);

  // The shape three generated products shared: a visitor holds `create: true,
  // read: false` on the booking entity, and the pack declares exactly one surface over
  // it — an EntityList. `EntityListView` wraps its whole body in `ReadGate`, which gates
  // on `canRead`, so the landing page's primary call-to-action opened
  // 「当前角色无权查看此内容。」 and the product's only conversion path ended there.
  // `FormView` asks `canCreate` instead, which is the question a create-only surface has.
  // The branch must sit before kind dispatch. Putting the same branch back inside List
  // would satisfy a source search for canRead/canCreate and leave Board, Calendar,
  // Timeline, Chart, Gallery, Attachments and Detail behind their ReadGate denials.
  const branchStart = bare.indexOf('const landing =');
  const switchStart = bare.indexOf('switch (kind)');
  assert.ok(branchStart > -1 && switchStart > branchStart,
    'the create-only decision must be made before canonical-kind dispatch');
  const branch = bare.slice(branchStart, switchStart);
  assert.match(branch,
    /!loading\s*&&\s*!landing\s*&&\s*READ_GATED_KINDS\.has\(kind\)\s*&&\s*!permissions\.canRead\s*&&\s*permissions\.canCreate/u,
    'the fallback waits for permissions, preserves the ToC front door, and asks both grants');
  assert.match(branch, /return <FormView view=\{view\} \/>/u,
    'the pre-dispatch create-only branch renders the usable create surface');

  const kinds = /const READ_GATED_KINDS = new Set\(\[([\s\S]*?)\]\);/u.exec(bare)?.[1] ?? '';
  for (const kind of ['List', 'Detail', 'Board', 'Calendar', 'Timeline', 'Chart', 'Gallery', 'Attachments']) {
    assert.match(kinds, new RegExp(`['"]${kind}['"]`, 'u'),
      `${kind} is read-gated and must take the create-only fallback`);
  }
  for (const kind of ['Dashboard', 'Form']) {
    assert.doesNotMatch(kinds, new RegExp(`['"]${kind}['"]`, 'u'),
      `${kind} owns a narrower permission decision and must not be replaced here`);
  }

  // Ordinary readable routes still dispatch to their declared structure; this catches
  // the broad but wrong repair of rendering FormView unconditionally for these kinds.
  for (const [kind, component] of [
    ['List', 'EntityListView'], ['Board', 'BoardView'], ['Calendar', 'CalendarView'],
    ['Gallery', 'GalleryView'],
  ]) {
    assert.match(bare, new RegExp(`case '${kind}':[\\s\\S]{0,80}<${component} view=\\{view\\} \\/>`, 'u'));
  }
  assert.match(bare,
    /return landing \? <ToCLandingView view=\{view\} \/> : <DashboardView view=\{view\} \/>/u,
    'Dashboard keeps its own ToC-front-door versus composite decision');

  // A guard, not a detector: this file already read `loading` before the branch existed,
  // so the assertion was true of the broken code too. It stays because the branch above
  // now depends on it — `usePermissions` is denied-by-default while the actor query is in
  // flight, so dropping `loading` renders every List View in the product as a form for one
  // frame before it snaps back.
  assert.match(source, /const\s*\{[^}]*\bloading\b[^}]*\}\s*=\s*useActor\(\)/u,
    'the routing decision must wait for the actor query rather than read its denied-by-default state');

  // The hook cannot move into the branch: the `switch` is after a conditional return.
  const permissionsLine = source.indexOf('usePermissions(view.entities[0]');
  const switchLine = source.indexOf("case 'List':");
  assert.ok(permissionsLine > -1 && permissionsLine < switchLine,
    'usePermissions must be read at the top level, above the branch that uses it');
});

test('a create form does not ask its reader to choose the lifecycle it is starting', async () => {
  const { createFormFieldsFor, initialLifecycleState } = await import(
    '../template-fragment/structures/form-sections.ts');

  // The real machine from a generated coffee-shop product, transitions and all.
  const states = ['待确认', '已确认', '已到店', '已取消'];
  const transitions = [
    { from: ['待确认'], to: '已确认', label: '确认' },
    { from: ['已确认'], to: '已到店', label: '标记到店' },
    { from: ['待确认'], to: '已取消', label: '取消' },
  ];
  assert.equal(initialLifecycleState(states, transitions), '待确认',
    'the opening state is the one no transition leads to');

  // Declared order is not the rule — the machine is. A pack that lists its states with
  // the start in the middle must still open there, or every record of that entity is
  // created in a state its own transitions cannot have reached.
  assert.equal(
    initialLifecycleState(['已确认', '待确认', '已取消'], transitions), '待确认',
    'the opening state must be read from the graph, not from the position in the array');

  // A cycle has no unreached state. Falling back to the declared first beats returning
  // null, which would put the form back to collecting a required field it cannot fill.
  assert.equal(
    initialLifecycleState(['开', '关'], [{ to: '开' }, { to: '关' }]), '开',
    'a cyclic machine still has to open somewhere');
  assert.equal(initialLifecycleState([], []), null, 'no states, no opening state');

  const fields = [
    { name: 'guestName', label: '称呼', type: 'text', required: true },
    { name: 'phone', label: '联系电话', type: 'phone', required: true },
    { name: 'status', label: '预约状态', type: 'status', required: true, options: states },
    { name: 'code', label: '编号', type: 'autonumber' },
  ];
  assert.deepEqual(createFormFieldsFor(fields, 'status').map(field => field.name),
    ['guestName', 'phone'],
    'a create form drops the lifecycle state as well as the fields the server owns');
  assert.deepEqual(createFormFieldsFor(fields, null).map(field => field.name),
    ['guestName', 'phone', 'status'],
    'an entity with no declared lifecycle keeps its status field — it is an ordinary enum');

  // Same guard as the server-owned drop. An entity whose only editable field *is* the
  // state would otherwise open a form with a submit button and nothing above it.
  const stateOnly = [{ name: 'status', label: '状态', type: 'status', options: states }];
  // The identity is required however the contract declared it. A domain whose field
  // tables mark only `id`/`tenantId`/`status` 必填 — none of them a control — otherwise
  // ships create forms with no required field at all, and a wholly empty record saves.
  const named = [
    { name: 'title', label: '宴会标题' },
    { name: 'hall', label: '宴会厅' },
  ];
  assert.deepEqual(createFormFieldsFor(named, null, 'title').map(field => Boolean(field.required)),
    [true, false], 'the identity is required and nothing else is invented');
  assert.deepEqual(createFormFieldsFor(named, null).map(field => Boolean(field.required)),
    [false, false], 'and only when a caller names one');

  assert.deepEqual(createFormFieldsFor(stateOnly, 'status').map(field => field.name), ['status'],
    'dropping the last field must leave the form as it was, not empty it');
});

test('the create-only page submits the opening state it stopped asking for', async () => {
  const source = await readStructure('entity-view-adapters.tsx');
  const form = source.slice(source.indexOf('export function FormView'));

  // Dropping the control alone turns the submit into a 400: the generated plan declares
  // the state field `nullable: false` with no `default`, and `normalizeData` throws
  // `<Entity>.<field> is required` for a create whose payload omits it. Reproduced end to
  // end in a browser — before the seed, 「请先选择预约状态。」 blocked the visitor; after
  // it, the booking persists and the shopkeeper's console reads 待确认.
  assert.match(form, /const\s+lifecycle\s*=\s*lifecycleOf\(entity,\s*view\.stateField\)/u,
    'the page must ask the contract which field is the lifecycle');
  assert.match(form, /initialLifecycleState\(lifecycle\.states,\s*lifecycle\.transitions\)/u,
    'the opening state must come from the machine, not from a literal or the first option');
  assert.match(form, /useState<Record<string, unknown>>\(seed\)/u,
    'the form must start holding the opening state so the submit carries it');
  // Arity is part of the assertion: the third argument is the identity field, and a
  // create form that stops passing it accepts a record with no name (see `required` in
  // form-sections.ts).
  assert.match(form, /createFormFieldsFor\(fields,\s*\[\.\.\.\(lifecycle \? \[lifecycle\.field\] : \[\]\), \.\.\.Object\.keys\(born\)\],\s*primaryFieldNameOf\(entity\)\)/u,
    'the rendered fields must be the create-form projection, with the identity required');

  // The reset after a successful submit. Clearing to `{}` would send the second booking
  // of the session with no state at all — a form that works once and then 400s.
  assert.match(form, /await create\(\{ \.\.\.values, \.\.\.\(aggregate \? \{ _children: children \} : \{\}\) \}\);\s*setValues\(seed\);/u,
    'a successful submit must reset to the seed, not to an empty object');
  assert.doesNotMatch(form, /setValues\(\{\}\)/u,
    'no path may reset this form to a payload the server will refuse');
});

test('a picture-led first column renders the picture, not its URL (regression: image as column index 0)', async () => {
  // Measured on a generated coffee catalogue: 4 consumer-facing Views, 0 `<img>`
  // elements between them, and 3 `https://images.unsplash.com/photo-...` strings per
  // page rendered as the *link text* of the control that opens the record. The image
  // branch existed and was correct; it was unreachable, because the cell asked
  // `index === 0` first and a catalogue declares its picture first.
  //
  // Asserted on the first-column branch specifically rather than on the file: the file
  // has contained `isImageField` and `<RecordThumb` since the branch below it was
  // written, so every whole-file assertion stayed green through the entire defect.
  const table = stripComments(await readStructure('record-table.tsx'));
  const branch = table.match(/index === 0 \? \(([\s\S]*?)\) : isImageField/u);
  assert.ok(branch, 'the first column must still be the control that opens the record');
  assert.match(branch[1], /data-record-detail-target/u,
    'and it must keep the marker the detail audit reads');
  assert.match(branch[1], /isImageField\(field\.type\)/u,
    'the first column must ask whether it holds a picture before formatting it as text');
  assert.match(branch[1], /<RecordThumb/u,
    'a picture in the first column renders as a thumbnail');
  assert.match(branch[1], /sr-only/u,
    'a control whose only child is an alt="" thumbnail has no accessible name without one');
  // The name that thumbnail carries is the record's, and never the URL beside it: the
  // helper picks from the record's display field first and skips every field that renders
  // as a locator rather than as words. `displayFieldOf` rather than `primaryFieldOf`
  // because this is a name a person hears — 「打开 · 王芳」 says which row this control is
  // on and 「打开 · CAN-0009」 does not; see record-naming.ts.
  assert.match(table, /function recordOpenLabel\([\s\S]{0,900}?displayFieldOf\(entity, projected\)/u,
    'the accessible name comes from the readable field that names the record');
  assert.match(table, /function recordOpenLabel\([\s\S]{0,900}?\.filter\(field => !isImageField\(field\.type\)[\s\S]{0,120}?isLinkField/u,
    'and never from an image, file or link field — those are the URLs this fixes');
});

test('a View asking for a canonical kind by name gets it (regression: archetype "Gallery" degraded to List)', async () => {
  const { canonicalKindFor, CANONICAL_KINDS } = await import('../scripts/archetype-map.mjs');
  // `TYPE_MAP` grew out of a corpus scan, so it holds raw pack spellings and — for the
  // original seven kinds only — the bare canonical name too. `Chart`, `Gallery` and
  // `Attachments` were added later and never got that row, so a payload naming one of
  // them fell through to `structuralFallback`, which sees columns and answers `List`:
  // the catalogue got the table the Gallery kind was added to replace, and silently,
  // because that is also the path a genuinely unsupported kind takes.
  const contract = { entities: [{ name: 'Product', fields: [
    { name: 'heroImage', type: 'image' }, { name: 'name', type: 'text' },
    { name: 'doc', type: 'file' }, { name: 'stage', type: 'status', options: ['new', 'live'] },
  ] }] };
  const view = kind => ({ id: 'v', archetype: kind, columns: ['heroImage', 'name'], entities: ['Product'] });
  assert.equal(canonicalKindFor(view('Gallery'), contract), 'Gallery');
  assert.equal(canonicalKindFor(view('Attachments'), contract), 'Attachments');
  assert.equal(canonicalKindFor(view('Chart'), contract), 'Chart');
  // Every canonical kind, so the eleventh cannot reintroduce this by being added to the
  // list and not to the table.
  for (const kind of CANONICAL_KINDS) {
    assert.equal(canonicalKindFor(view(kind), contract), kind, `archetype "${kind}" must resolve to itself`);
  }
  // And the precondition still governs: naming a kind is not the same as supporting it.
  assert.equal(
    canonicalKindFor({ id: 'v', archetype: 'Gallery', columns: ['name'], entities: ['Product'] },
      { entities: [{ name: 'Product', fields: [{ name: 'name', type: 'text' }] }] }),
    'List',
    'an entity with no image field still degrades to the records surface',
  );
});

// A pool smaller than the page needs will repeat a photograph no matter what is decided
// here; where the repeat lands is what is left to decide. Measured on the generated
// coffee landing page before this: three entities sharing one six-photo pool drew starts
// 3, 5 and 0 from the entity-name hash, so consecutive sections overlapped by two of
// their three cards and every repeat sat exactly one section below its first showing --
// 601px apart on a 900px-tall viewport. Dealing in order puts the same unavoidable
// repeat two sections away instead of one.
test('an image field dealt a photo start reads the pool in order from it', async () => {
  const { valueForField } = await import('../scripts/fixtures.mjs');
  const field = {
    name: 'photo', label: '照片', type: 'image',
    ownerEntity: 'Bean', ownerLabel: '当季豆单', productText: '拾光烘焙所 精品咖啡',
  };
  const idOf = value => (String(value).match(/photo-[\w-]+/u) ?? ['?'])[0];
  const { photosFor } = await import('../scripts/photo-library.mjs');
  const pool = photosFor('当季豆单 Bean 照片 photo', '拾光烘焙所 精品咖啡').photos;
  assert.ok(pool.length >= 3, 'the coffee pool is what this case is measured against');
  for (const [start, index] of [[0, 0], [0, 1], [2, 0], [pool.length - 1, 1]]) {
    assert.equal(
      idOf(valueForField({ ...field, photoStart: start }, index, true, new Map(), '当季豆单1号', 0)),
      pool[(start + index) % pool.length],
    );
  }
  // The variance slot is what keeps two same-typed fields on one record from generating
  // the same value. A dealt start has already given each image field its own run, so
  // honouring the slot as well would shift a whole run by a constant and re-overlap the
  // runs the deal just separated.
  assert.equal(
    idOf(valueForField({ ...field, photoStart: 1 }, 0, true, new Map(), '当季豆单1号', 3)),
    pool[1],
  );
  // No start dealt -- a caller outside `planFixtures` -- still gets the hash it always got.
  const hashed = idOf(valueForField(field, 0, true, new Map(), '当季豆单1号', 0));
  assert.ok(pool.includes(hashed), 'the fallback still picks from the same pool');
});

// The furniture catalogue shipped `Product.heroImage` and `Product.galleryImage` holding
// the identical URL on all 3 of its records, and `Lookbook.coverImage`/`styledPhoto` the
// same -- forge's fixtures gate failed the app on "one value copied into two fields",
// twice. The cursor above advanced by `(start + count) % photos.length`, which is zero
// whenever the record count is a multiple of the pool size, and `Product` seeds exactly
// 3 records from a retail tag holding exactly 3 photographs.
test('two image fields on one entity never deal one photograph to one record', async () => {
  const { dealPhotoStarts } = await import('../scripts/fixtures.mjs');
  const { photosFor } = await import('../scripts/photo-library.mjs');
  const productText = 'mixed furniture catalogue bespoke sofas and cabinets';
  const tagged = ['Hero Image heroImage', 'Gallery Image galleryImage']
    .map(field => photosFor(`Product Product ${field}`, productText).photos);
  assert.deepEqual(tagged[0], tagged[1], 'both fields match the retail tag -- that is the case');

  // The degenerate ratio is `count % pool.length === 0`, and it is now written down rather
  // than borrowed from the retail tag: that tag was exactly 3 when this was found and is 7
  // since the pools were raised, so reading the scenario off the library would have quietly
  // stopped exercising the bug it exists for. Same two fields, same entity, same dealer —
  // only the pool is stated here instead of looked up.
  const pools = [tagged[0].slice(0, 3), tagged[1].slice(0, 3)];
  assert.equal(pools[0].length, 3, 'a 3-photo pool against 3 records is the degenerate ratio');

  const count = 3;
  const starts = dealPhotoStarts(pools, count, new Map());
  const run = (pool, start) => Array.from({ length: count }, (_, i) => pool[(start + i) % pool.length]);
  const hero = run(pools[0], starts[0]);
  const gallery = run(pools[1], starts[1]);
  for (let index = 0; index < count; index += 1) {
    assert.notEqual(hero[index], gallery[index], `record ${index + 1} holds one photograph in two fields`);
  }
});

// A constant offset -- the `slot` this replaced -- cannot see *which* photographs a run
// yields, so two fields whose pools overlap still collide wherever the shared id lands on
// the same record. Comparing the ids is the whole point of dealing against the runs
// already held rather than against the offsets.
test('image fields on different but overlapping pools clear each other', async () => {
  const { dealPhotoStarts } = await import('../scripts/fixtures.mjs');
  const count = 3;
  const pools = [['a', 'b', 'c'], ['c', 'd']];
  const starts = dealPhotoStarts(pools, count, new Map());
  const run = (pool, start) => Array.from({ length: count }, (_, i) => pool[(start + i) % pool.length]);
  const [first, second] = pools.map((pool, at) => run(pool, starts[at]));
  for (let index = 0; index < count; index += 1) {
    assert.notEqual(first[index], second[index], `record ${index + 1} shares the overlapping id`);
  }
  // `c` is in both pools and is still allowed to appear -- on different records. The rule
  // is one photograph per record per field, not one photograph per pool.
  assert.ok(first.includes('c') || second.includes('c'), 'the shared id is not banned outright');

  // Nothing to deal: two fields on a one-photograph pool must repeat. The fallback is
  // deterministic rather than absent -- inventing an id is what returns a 404.
  const scarce = [['only'], ['only']];
  assert.deepEqual(dealPhotoStarts(scarce, 2, new Map()), dealPhotoStarts(scarce, 2, new Map()));
});

// What 98a2954 measured, which this must not cost: consecutive entities drawing on one
// pool read on from where the last stopped, so an unavoidable repeat lands a section away
// instead of directly below its first showing.
test('consecutive entities sharing a pool consume disjoint runs', async () => {
  const { dealPhotoStarts } = await import('../scripts/fixtures.mjs');
  const pool = ['p0', 'p1', 'p2', 'p3', 'p4', 'p5'];
  const cursor = new Map();
  const [first] = dealPhotoStarts([pool], 3, cursor);
  const [second] = dealPhotoStarts([pool], 3, cursor);
  assert.equal(first, 0, 'a single image field is dealt the cursor itself, unshifted');
  assert.equal(second, 3, 'the next entity reads on from where the last one stopped');
  const run = start => Array.from({ length: 3 }, (_, i) => pool[(start + i) % pool.length]);
  assert.equal(run(first).filter(id => run(second).includes(id)).length, 0, 'the runs overlap');

  // Two entities and a pool with nothing left to give: 3 records each out of 4 photos
  // cannot be disjoint, and the deal still moves rather than restarting the same run.
  const small = ['q0', 'q1', 'q2', 'q3'];
  const tight = new Map();
  assert.equal(dealPhotoStarts([small], 3, tight)[0], 0);
  assert.equal(dealPhotoStarts([small], 3, tight)[0], 3);
});

test('a lifecycle with more records than subject photos gets distinct neutral fallbacks', async () => {
  const { photoPoolForCount, valueForField } = await import('../scripts/fixtures.mjs');
  const subject = ['person-1', 'person-2', 'person-3'];
  assert.deepEqual(photoPoolForCount(subject, 3), subject,
    'a pool already large enough stays byte-for-byte unchanged');
  const expanded = photoPoolForCount(subject, 7);
  assert.equal(expanded.length, 7, 'the seven lifecycle records can each receive a photo');
  assert.equal(new Set(expanded).size, 7, 'fallbacks must not merely move the repetition');
  assert.deepEqual(expanded.slice(0, subject.length), subject,
    'subject photographs keep priority over neutral textures');
  const field = {
    name: 'cover',
    label: '封面',
    type: 'image',
    ownerEntity: 'ContentTask',
    photoPool: expanded,
    photoStart: 0,
  };
  const dealt = Array.from({ length: 7 }, (_, index) =>
    valueForField(field, index, true, new Map(), `内容任务${index + 1}`));
  assert.equal(new Set(dealt).size, 7,
    'the expanded planning pool must survive into emitted fixture values');
});


// ---------------------------------------------------------------------------
// One product, one radius vocabulary — and a label that is not a box.
//
// Six fixes from one browser observation of a generated coffee product, measured at
// 1280px against its own dev server. Browser QA reported it disagreeing with itself
// about the frame around a record (`r10` on home and ops-overview, `r8` on the fourteen
// console Views, `r6|border:no` on the one View whose only populated surface was an
// empty state) and about the shape of a command (`r33554400` on home against `r4` on the
// console), reported `business-content-wraps-per-character` on both detail pages, and
// reported 文章管理 carrying 20% of its own frame against 37% on the catalogue over the
// same three records. None of the five is a page's mistake — each is one generic
// mechanism drawing every page in the library that way.

const sharedTemplate = async name =>
  readFile(await templateFile('client/src', name), 'utf8');

test('an empty kanban column exposes its state and count as domain-result facts', async () => {
  const source = stripComments(await sharedTemplate('components/structures/kanban-board.tsx'));
  const start = source.indexOf('<header');
  const end = source.indexOf('</header>', start);
  assert.ok(start > -1 && end > start, 'KanbanBoard must render a column header');
  const header = source.slice(start, end + '</header>'.length);

  // Empty and populated columns take the same path through this header. The state and
  // its count are a term/value pair rather than anonymous spans, so an empty Board over
  // an entity is observably different from that entity's empty Detail page.
  assert.match(header, /<dl\b[\s\S]*<dt\b[^>]*>\{column\.label\}<\/dt>/u,
    'the lifecycle state is a definition term');
  assert.match(header, /<dd\b[^>]*>\{inColumn\.length\}<\/dd>[\s\S]*<\/dl>/u,
    'the state count is the corresponding definition value');
  assert.doesNotMatch(header, /<span\b/u,
    'anonymous inline labels do not enter the domain-result fingerprint');

  // Pin the consumer that makes this structural change material. If browser QA stops
  // treating dt/dd as observable facts, the markup can remain accessible while no
  // longer solving duplicate empty Board/Detail results, and this test must say so.
  const collector = await readFile(
    await sharedFile('scripts/browser-qa-collector.mjs'), 'utf8');
  const fingerprintStart = collector.indexOf('async function renderedDomainFingerprint');
  assert.ok(fingerprintStart > -1, 'browser QA must still define its rendered fingerprint');
  const fingerprint = collector.slice(fingerprintStart, fingerprintStart + 4_000);
  assert.match(fingerprint, /querySelectorAll\([^)]*\bdt, dd\b/u,
    'browser QA must still collect definition terms and values into the rendered fingerprint');
});

// A board renders its grouped field by *position*, and nothing on the page said so.
//
// The state a record is in is which column it sits in. The card deliberately does not
// repeat it — a card printing 状态 待烘焙 inside the 待烘焙 column is copying its own
// column heading, and the adapter's `summary` drops `machine.field` for exactly that
// reason. So on a delivered coffee product the field was on screen six times over, as six
// column headings, and browser QA reported `roast-board did not render declared field
// state`: it reads which fields a surface shows off `[data-field-name], [data-column],
// th, dt, label`, and every one of those nodes on that board was about something else.
//
// The column header is where a board can honestly say it. `groupField` is a prop rather
// than an edit inside the primitive's body because `kanban-board.tsx` is forge's file and
// is shared with hand-authored pages: a board grouped by something the contract never
// declared passes nothing and claims no field name.
test('a board names the declared field its columns are values of', async () => {
  const source = stripComments(await sharedTemplate('components/structures/kanban-board.tsx'));
  assert.match(source, /readonly groupField\?: string;/u,
    'the primitive declares the grouped field as an optional prop');
  const start = source.indexOf('<header');
  const header = source.slice(start, source.indexOf('</header>', start));
  assert.match(header, /<dt\b[^>]*\bdata-field-name.*groupField[^>]*>\{column\.label\}<\/dt>/u,
    'the term names the field; the label it displays is that field\'s value in this column');
  // Not unconditionally: a board with no declared field to group by must not claim one.
  assert.match(header, /groupField \?/u, 'attached only when there is a field to name');

  const adapters = await readFile(path.join(ROOT, 'template-fragment/structures/entity-view-adapters.tsx'), 'utf8');
  assert.match(adapters, /groupField=\{machine\.field\}/u,
    'the Board adapter passes the state machine\'s field, which is what it groups by');
  // The half that makes it necessary, pinned beside it: the card drops the same field, so
  // the header is the only place left that can name it. If the card starts printing it
  // again this test should be reconsidered rather than silently doubled up.
  assert.match(adapters, /field\.name !== primary && field\.name !== machine\?\.field/u,
    'the board card still leaves the grouped field to the column it is in');

  // And the consumer that makes it material.
  const collector = await readFile(await sharedFile('scripts/browser-qa-collector.mjs'), 'utf8');
  assert.match(collector, /querySelectorAll\('\[data-field-name\], \[data-column\], th, dt, label'\)/u,
    'browser QA must still read declared fields off `data-field-name`');
});

// The compiler already knew the answer; the template asked a different question.
test('the Tailwind `xl` radius step reads the pack surface token, not control + 4px', async () => {
  const compiler = await readFile(
    await sharedFile('scripts/compile-theme.mjs'), 'utf8',
  );
  assert.match(compiler, /--radius: var\(--business-radius-control\)/u,
    'the premise: `--radius` is the *control* token, so arithmetic off it is the control scale');

  const css = await sharedTemplate('index.css');
  assert.match(css, /--radius-xl: var\(--business-radius-surface, calc\(var\(--radius\) \+ 4px\)\);/u,
    '`xl` is what `<Card>` and the sidebar inset round to, and it is the surface radius');
  // The three steps below it stay arithmetic: they *are* the control scale, and there is
  // no compiled token for them to read.
  assert.match(css, /--radius-lg: var\(--radius\);/u);
  assert.match(css, /--radius-sm: calc\(var\(--radius\) - 4px\);/u);

  // It has to be fixed here rather than in the compiled `:root:root` block. `@theme
  // inline` inlines the *expression* at every use site, so `--radius-xl` is not a custom
  // property a later rule can override — redefining it in `business-theme.css` is a
  // no-op, which is what makes this line the only place the value can come from.
  assert.match(css, /@theme inline \{/u);
  assert.ok(css.indexOf('@theme inline') < css.indexOf('--radius-xl'),
    'the step must sit inside the inline theme block it is read from');
});

// A grid item stretches to its row, and `contents` made the label one.
test('a field label is sized by its own text, not by the value beside it', async () => {
  const shared = await sharedTemplate('components/structures/record-fields.tsx');
  assert.match(shared, /className=\{cn\('contents', rowClassName\)\}/u,
    'the premise: the row is `contents`, so the `dt` is a direct grid item');
  const label = shared.slice(shared.indexOf('<dt'), shared.indexOf('</dt>'));
  assert.match(label, /className="self-start /u,
    'without it a 4-character CJK label beside an 80px value is a 56x80 box, which browser '
      + 'QA reads as text set one character per line');
});

// The pictures a record carries, drawn once and as pictures.
test('a record’s photographs lead its detail page and are not repeated in the field list', async () => {
  const source = await readStructure('entity-detail-view.tsx');
  const bare = stripComments(source);

  const call = source.match(/<RecordFields[\s\S]*?\n {14}\/>/u)?.[0] ?? '';
  assert.ok(call, 'the detail panel no longer renders RecordFields');
  assert.match(call, /fields=\{textFields\}/u,
    'the list below the media band must not draw the pictures again');
  assert.doesNotMatch(call, /isImageField/u,
    'a 112x80 thumbnail in a labelled row is the rendering this replaced');
  assert.match(bare, /const textFields = displayFields\.filter\(field => !mediaFields\.includes\(field\)\);/u);

  // Drawn rather than spelled — but still bound to the column it stands for, exactly as
  // `record-cards.tsx`'s `ImageColumn` is. Losing these markers would turn a fix into a
  // View whose declared columns browser QA can no longer find on the page.
  assert.match(bare, /data-field-name=\{leadMedia\.name\} data-field-value=\{leadMedia\.name\}/u,
    'the lead picture carries its column binding');
  const gallery = bare.slice(bare.indexOf('{restMedia.length > 0 &&'), bare.indexOf('<RecordFields'));
  assert.match(gallery, /data-field-name=\{field\.name\}/u);
  assert.match(gallery, /data-field-value=\{field\.name\}/u);
  assert.match(gallery, /\{field\.label\}/u, 'and says which of the record’s pictures it is');
});

// Promoted per record, so an empty column is still a row that reads `—`.
test('an image column this record left empty stays in the field list, and reserves no band', async () => {
  const bare = stripComments(await readStructure('entity-detail-view.tsx'));
  assert.match(
    bare,
    /const mediaFields = displayFields\.filter\(field =>\s*\n\s*isImageField\(field\.type\) && String\(selected\?\.\[field\.name\] \?\? ''\)\.trim\(\) !== ''\);/u,
    'promoting by *type* would open a record with no photograph on an empty band',
  );
  // The hero is the full measure of the page and 288px tall. A `NoPhoto` there is a
  // quarter of the page saying `no photograph` — and, because `renderedDensity` marks an
  // `svg` as ink, a quarter of the page's fill bought by a placeholder.
  // Sliced out of the detail panel rather than out of the file. Both cuts used the first
  // occurrence anywhere in the source, which quietly asserted that this file contains one
  // media block and one `<RecordFields>` — true when it was written, and not something the
  // test said out loud. Adding the related-records section below put an earlier
  // `) : imageField ?` in the file and the hero slice came back empty, reporting "the lead
  // media block moved" about a block that had not moved. Anchoring to the component names
  // what these two cuts always meant.
  const panel = bare.slice(bare.indexOf('export function EntityDetailView'));
  assert.ok(panel, 'the detail component was renamed');
  const hero = panel.slice(panel.indexOf('{leadMedia ? ('), panel.indexOf(') : imageField ?'));
  assert.ok(hero, 'the lead media block moved');
  assert.doesNotMatch(hero, /NoPhoto/u, 'the hero must reserve no box');
  // The captioned cells do, because a label standing over nothing is the hole this
  // reasoning is about.
  const gallery = panel.slice(panel.indexOf('{restMedia.length > 0 &&'), panel.indexOf('<RecordFields'));
  assert.match(gallery, /fallback=\{<NoPhoto/u);
});

// The third answer to what shape a record frame is.
test('a standalone empty state takes the house frame, and the compact one takes none', async () => {
  const source = stripComments(await readStructure('empty-state.tsx'));
  assert.match(source, /compact \? 'gap-2 p-0 text-start md:p-0' : `border border-dashed \$\{SURFACE_RADIUS\}`/u,
    'the primitive ships `rounded-lg border-dashed` with no border *width*, so the outline '
      + 'it intends has never drawn and its corner is the control step, not the surface one');
  assert.doesNotMatch(source, /rounded-(sm|md|lg|xl|2xl|3xl|full)/u,
    'the radius must come from the pack, not from a literal beside it');
});

// A pill is a shape the pack did not choose.
test('the landing page’s controls take the pack’s radius like every other control', async () => {
  const source = stripComments(await readStructure('toc-landing-view.tsx'));
  assert.match(source, /const CTA_PRIMARY = cn\(PRIMARY_ACTION, 'min-h-12 px-7'\);/u);
  assert.match(source, /const CTA_SECONDARY = cn\(SECONDARY_ACTION, 'min-h-12 px-6 font-medium'\);/u);
  // `rounded-full` resolves to 9999px whatever the pack compiled, so it was the one
  // control in the renderer that ignored `--business-radius-control` outright: a `sharp`
  // pack and a `soft` pack drew the identical pill on their storefront.
  //
  // Two survive, and both are circles rather than frames: a status chip and a 12px dot.
  // Counted rather than banned, because the ban is on a *command* taking a shape of its
  // own and the count is what stops one creeping back in.
  assert.equal([...source.matchAll(/rounded-full/gu)].length, 2,
    'a control on this page took a corner the pack did not choose');
  assert.doesNotMatch(source, /rounded-(xl|2xl|3xl)/u,
    'a surface on this page named a radius instead of reading SURFACE_RADIUS');
});

test('the landing page keeps distinct content patterns inside one record-frame language', async () => {
  // run13's freediving home was the only View whose dominant frame was r0 while every
  // destination answered r12. The records already used the pack radius; straight divider
  // rules around the schedule, FAQ, journey and price facts simply outnumbered them in the
  // rendered page. The repair is not to weaken the cross-page gate: dated rows remain a
  // schedule, questions remain native disclosures, and both become record surfaces. Purely
  // editorial rules stay decoration instead of masquerading as square boxes.
  const source = stripComments(await readStructure('toc-landing-view.tsx'));
  const part = (start, end) => source.slice(source.indexOf(start), source.indexOf(end));

  const offers = part('function HeroOfferChips', 'function ContentSection');
  assert.match(offers, /data-record-id=\{offer\.id\}[\s\S]*?cn\(SURFACE,/u,
    'the record preview in the first screen takes the shared surface frame');

  const faq = part('function FaqSection', 'function TestimonialSection');
  assert.match(faq, /<details[\s\S]*?data-record-id=\{record\.id\}[\s\S]*?className=\{cn\(SURFACE,/u,
    'an FAQ stays a disclosure while each question takes the house record frame');
  assert.doesNotMatch(faq, /divide-y|border-y/u,
    'a square wrapper must not outvote the framed question records inside it');

  const schedule = part('function ScheduleSection', 'function LandingSection');
  assert.match(schedule, /<li[\s\S]*?data-record-id=\{record\.id\}[\s\S]*?className=\{cn\(SURFACE,/u,
    'a schedule stays date-led while each dated row takes the house record frame');
  assert.doesNotMatch(schedule, /divide-y|border-y/u);

  const process = part('function ProcessSection', 'function CollectsSection');
  assert.match(process, /before:h-0\.5 before:bg-border/u,
    'the journey still draws its rail as decoration');
  assert.doesNotMatch(process, /className="[^"]*border-t/u,
    'the rail line is not a square content frame');

  const pricing = part('function PricingSection', 'function FaqSection');
  const facts = pricing.slice(pricing.indexOf('<dl'), pricing.indexOf('</dl>'));
  assert.ok(facts, 'the pricing facts block moved');
  assert.doesNotMatch(facts, /border-t/u,
    'a rule inside a rounded price card must not become a second square frame');
  assert.doesNotMatch(source, /<section className="border-t bg-muted\/40"/u,
    'the closing colour band does not need a square border to separate it');
});

// A table that claims width it has no content for.
test('a table with few columns takes the quiet width, and a card grid never does', async () => {
  const source = stripComments(await readStructure('entity-list-view.tsx'));
  // `!rowCarriesMore`: a row that draws lifecycle buttons or a thumbnail is wider than its
  // declared columns say, and narrowing it cut 「Registrar batismo」 off a four-column list.
  assert.match(source, /const narrow = quiet \|\| \(layout === 'table' && columnFields\.length <= 4 && !rowCarriesMore\);/u);
  assert.match(source, /const rowCarriesMore = Boolean\(imageField\) \|\| \(lifecycle\?\.transitions\?\.length \?\? 0\) > 0;/u);
  assert.match(source, /narrow \? PAGE_QUIET : PAGE_WIDE/u);
  // Decoupled on purpose: `quiet` is the composition's own reading and still decides how
  // the page is *titled*. Widening the existing flag to cover this would have retitled
  // every four-column table as a section.
  assert.match(source, /const quiet = composition\.emphasis === 'quiet';/u);
  assert.match(source, /quiet \? TITLE_SECTION : TITLE_PAGE/u);
  // The threshold is the catalogue's shape: of the 915 EntityList Views that declare
  // columns, only 18.7% declare four or fewer. Five would narrow 46% of the library.
  assert.doesNotMatch(source, /columnFields\.length <= [5-9]/u);
  // Cards are sized by how many fit across, not by a text measure — narrowing the coffee
  // catalogue would drop it from three cards a row to two.
  assert.match(source, /layout === 'table' &&/u, 'the rule must stay scoped to tables');
});


// Four measurements taken in a live generated ToC product (a personal-blog contract:
// Topic/Post/Subscriber, 2 topics, 3 posts) at 1440x900 and 390x844. Each of the four
// classes below was wrong in a way no static gate and no `nocode judge` dimension reads,
// and each is asserted here as the rule rather than as the string, so a later restyle that
// keeps the intent passes and one that reintroduces the defect does not.

test('a card grid collapses the tracks no record landed in, and never hands one record the whole row', async () => {
  const source = stripComments(await readStructure('record-cards.tsx'));
  const track = /\[grid-template-columns:repeat\(([a-z-]+),minmax\((\d+(?:\.\d+)?)rem,([^)]+)\)\)\]/u.exec(source);
  assert.ok(track, 'record-cards.tsx no longer declares an explicit grid track');
  const [, fitMode, floor, ceiling] = track;

  // `auto-fill` is the defect, not a stylistic preference. It creates the tracks the
  // container has room for and *keeps* the ones nothing landed in, so the `1fr` share is
  // split with empty tracks and every card stays pinned at the floor. Measured on the two
  // topic records at 1440: `260px 260px 260px 260px`, cards ending at x=712 in a grid
  // ending at x=1264 — 552px of dead canvas. `auto-fit` zeroes the unused tracks first:
  // `536px 536px`, 0px dead.
  assert.equal(fitMode, 'auto-fit', 'auto-fill keeps the tracks no card landed in');

  // The ceiling is the other half, and it is why `1fr` is not the answer either: with an
  // unbounded max, a single record (a filter that matched once, an entity holding one row)
  // took all 1088px and its `aspect-[4/3]` media band came out 797px tall — taller than
  // the viewport it opened in.
  assert.doesNotMatch(ceiling, /fr$/u, 'an unbounded track gives a lone record the whole row');
  const cap = Number(/^(\d+(?:\.\d+)?)rem$/u.exec(ceiling)?.[1]);
  assert.ok(Number.isFinite(cap), `the track ceiling must be a length, got ${ceiling}`);
  assert.ok(cap > Number(floor), 'the ceiling has to leave the floor room to grow');
  // 16rem is one card; past 40rem the lone-record case is back.
  assert.ok(cap >= 16 && cap <= 40, `a ${cap}rem card is not a card`);
});

test('a table thumbnail keeps its width when the table runs out of room', async () => {
  const source = await readStructure('record-table.tsx');
  // A `td` width is a hint to the auto table algorithm, not a constraint. Once the table's
  // min-content exceeds its scroller the algorithm redistributes, and a replaced element
  // with no minimum is the first thing it takes from: measured at 390x844 on a six-column
  // article list, the `w-16` thumbnail cell computed to 16px (its padding) and the `w-10`
  // image inside it to 0px wide by 40px tall — a whole column of invisible photographs on
  // the one viewport where the picture is what separates one row from the next.
  //
  // Every fixed-width picture inside this file, not the three that were wrong today.
  const classes = [...source.matchAll(/className="([^"]*\bw-\d+\b[^"]*)"/gu)].map(m => m[1]);
  const pictures = classes.filter(value => /\bh-\d+\b/u.test(value) && /\brounded/u.test(value));
  assert.ok(pictures.length >= 3, `expected the table's fixed-size pictures, found ${pictures.length}`);
  for (const value of pictures) {
    const width = /\bw-(\d+)\b/u.exec(value)[1];
    assert.match(
      value,
      new RegExp(`\\bmin-w-${width}\\b`, 'u'),
      `"${value}" can be crushed below w-${width} by the table algorithm`,
    );
  }
});

test('the list toolbar gives its search box a line rather than the remainder of one', async () => {
  const source = stripComments(await readStructure('entity-list-view.tsx'));
  const wrapper = /'relative min-w-0([^']*)',\n\s*'((?:sm:)[^']*)',/u.exec(source);
  assert.ok(wrapper, 'the search wrapper no longer spells its own width');
  const [, narrow, wide] = wrapper;

  // `flex-1` is `flex: 1 1 0%`. A zero basis never grows large enough to trip the row's
  // own `flex-wrap`, so instead of taking a line the box absorbs whatever the title, the
  // count chip, the export button and the create button leave behind: 54px at 390 —
  // narrower than its magnifier plus one character, with the placeholder naming the
  // searched columns invisible. A full width makes it a line of its own (358px), and
  // `order-last` puts that line under the buttons rather than between them and the title.
  assert.doesNotMatch(narrow, /\bflex-1\b/u, 'a zero flex-basis cannot wrap, it can only shrink');
  assert.match(narrow, /\bw-full\b/u, 'the narrow width has to be large enough to wrap');
  assert.match(narrow, /\border-last\b/u, 'the search line belongs under the row, not inside it');

  // And the desktop row is untouched: the input measured 272/320/320px at 640/768/1440
  // both before and after, which is only true while every one of these is `sm:`-scoped.
  assert.match(wide, /\bsm:order-none\b/u);
  assert.match(wide, /\bsm:w-auto\b/u, 'w-full would otherwise outlive the phone');
  assert.match(wide, /\bsm:flex-1\b/u);
  assert.match(wide, /\bsm:max-w-xs\b/u);
});

test('the hero’s record row declares as many columns as it has records', async () => {
  const source = stripComments(await readStructure('toc-landing-view.tsx'));
  const chips = source.slice(source.indexOf('function HeroOfferChips'));
  // A fixed `sm:grid-cols-3` under a `slice(0, 3)` is right only when the entity has three
  // rows to offer. Measured on a two-topic blog, the row computed `184px 184px 184px`
  // inside its own `max-w-xl` box: two pills ending at x=812 against a row ending at
  // x=1008 — a third of a row the wrapper's `text-center` had just claimed was centred,
  // reading as a card that failed to load. `LandingSection` states the same rule for the
  // catalogue teaser it previews; this is that rule, in the fold.
  assert.match(chips, /offers\.length === 1\s*\n?\s*\?\s*'grid-cols-1'/u);
  assert.match(chips, /offers\.length === 2 \?\s*'grid-cols-2'/u);
  assert.match(chips, /<ul className=\{cn\('mt-3 grid gap-3', columns\)\}>/u);
  const ul = /<ul className=[^>]*>/u.exec(chips)[0];
  assert.doesNotMatch(ul, /grid-cols-\d/u, 'a column count in the class cannot track the count');
});


// The waiver has to stop where its own argument stops.
//
// `projection` and `authorship` are waived because every page here is three lines of
// pass-through, so a gate reading page source is reading the wrong file. That argument is
// about the files — and the workflow this skill invites for a ToC product is exactly
// "generate the skeleton, then author the landing page by hand". An unconditional waiver
// keeps waiving after that, filing `missing create entry` / `missing empty state` /
// `missing delete control` against a hand-authored page under `notApplicableByDesign`.
test('a waived gate is reinstated for a page that no longer renders through ViewRenderer', async () => {
  const os = await import('node:os');
  const { mkdir, writeFile } = await import('node:fs/promises');
  const { splitWaivedGates } = await import('../scripts/verify.mjs');

  const root = await scratchDir('nocode-waiver-');
  const views = path.join(root, 'client/src/pages/views');
  await mkdir(views, { recursive: true });
  await writeFile(path.join(views, 'generated.tsx'),
    'import { ViewRenderer } from \'@/view-renderer/ViewRenderer\';\n'
    + 'export default function G() { return <ViewRenderer view={view} />; }\n');
  await writeFile(path.join(views, 'authored.tsx'),
    'export default function A() { return <main><h1>品牌</h1></main>; }\n');

  const rows = [
    {
      gate: 'projection',
      status: 'fail',
      problems: [
        { file: 'client/src/pages/views/generated.tsx', check: 'missing create entry', problem: '…' },
        { file: 'client/src/pages/views/authored.tsx', check: 'missing create entry', problem: '…' },
        // A finding the row does not attribute to a file: this only ever un-waives what
        // it can point at, so it stays waived.
        { file: null, check: 'unscoped', problem: '…' },
      ],
    },
    // A gate with nothing to attribute — a passing `authorship` — is waived whole, as before.
    { gate: 'authorship', status: 'pass', checked: 1 },
  ];

  const { waived, reinstated } = await splitWaivedGates(root, rows);
  assert.deepEqual(reinstated.map(row => row.gate), ['projection']);
  assert.deepEqual(reinstated[0].problems.map(problem => problem.file),
    ['client/src/pages/views/authored.tsx']);
  assert.match(reinstated[0].scope, /authored\.tsx/u,
    'the reinstated row has to name the files it is about, or the reader cannot tell why it came back');
  assert.deepEqual(waived.map(row => row.gate), ['projection', 'authorship']);
  assert.deepEqual(waived[0].problems.map(problem => problem.check), ['missing create entry', 'unscoped']);
  assert.equal(waived[1].problems, undefined, 'a gate with no problems is waived exactly as it was');
});


// `photographs` names its files under `pages`, plural, and is one-directional over the
// set: forge clears the whole entity when any one of its pages renders an image. So the
// waiver splits on "every page named is hand-authored", not "any" — a set with a
// pass-through page still in it is a set the shared renderer draws the picture in, and
// the finding is forge's one-level import following rather than that page's fault.
//
// Reproduced against forge's gate directly before this was written: an app root shaped
// like this skill's output — page → ViewRenderer → structure → RecordThumb, with a
// seeded photograph and an `<img>` at the end of it — came back `fail`, "the photograph
// is in the data and the product never shows it", about a product that shows it.
test('a photographs finding is waived per page set, and reinstated when every page is authored', async () => {
  const os = await import('node:os');
  const { mkdir, writeFile } = await import('node:fs/promises');
  const { splitWaivedGates } = await import('../scripts/verify.mjs');

  const root = await scratchDir('nocode-waiver-photos-');
  const views = path.join(root, 'client/src/pages/views');
  await mkdir(views, { recursive: true });
  await writeFile(path.join(views, 'generated.tsx'),
    'import { ViewRenderer } from \'@/view-renderer/ViewRenderer\';\n'
    + 'export default function G() { return <ViewRenderer view={view} />; }\n');
  await writeFile(path.join(views, 'authored.tsx'),
    'export default function A() { return <main><h1>차량</h1></main>; }\n');

  const rows = [{
    gate: 'photographs',
    status: 'fail',
    problems: [
      // Every page hand-authored: nothing renders the picture, the finding is real.
      { entity: 'Vehicle', fields: ['vehicleImage'], pages: ['client/src/pages/views/authored.tsx'] },
      // One page still pass-through: the structure behind it draws the photograph.
      {
        entity: 'Resident',
        fields: ['photo'],
        pages: ['client/src/pages/views/authored.tsx', 'client/src/pages/views/generated.tsx'],
      },
    ],
  }];

  const { waived, reinstated } = await splitWaivedGates(root, rows);
  assert.deepEqual(reinstated[0].problems.map(problem => problem.entity), ['Vehicle']);
  assert.match(reinstated[0].scope, /authored\.tsx/u);
  assert.deepEqual(waived[0].problems.map(problem => problem.entity), ['Resident']);
});


// A page file, the way the guard analysis insists on being handed one: a body inside the
// function the module `export default`s. That is not decoration — it is the fix for a
// third false pass, and the fixtures say so by being unable to express the bug. A page
// whose only `return <ReadGate entity="X" />` sat in a helper it never called used to
// count as gated, and the same file's uncalled `return <ViewRenderer …>` used to collect
// `verify.mjs`'s hand-authored waiver as well. A `return` proves something about the
// function it returns from and nothing about any other.
const page = body => `export default function Page() {\n${body}\n}\n`;

// The two gates a bespoke page drops without noticing.
//
// Route access is `viewReachableBy → RouteDenied` inside `ViewRenderer`; entity read
// access is `<ReadGate>` inside each structure. A page authored as its own JSX goes
// through neither. The server still refuses the data — what disappears is the page's own
// refusal, which is the half an evaluation scores.
test('a hand-authored page that performs neither authorization check is reported', async () => {
  const { pageGuardGaps } = await import('../scripts/capability-coverage.mjs');
  const gaps = pageGuardGaps([
    // The scaffold's own page: not hand-authored, nothing to say about it.
    { file: 'a.tsx', source: page('return <ViewRenderer view={view} />;') },
    // Bespoke, and open to anyone who knows the URL.
    { file: 'b.tsx', source: page('return <main><h1>品牌</h1></main>;') },
    // Bespoke and doing both jobs itself — which is the point: this is allowed, and it is
    // what the fix text asks for.
    {
      file: 'c.tsx',
      source: page('if (!viewReachableBy(id, role, roles, visible)) return <RouteDenied />;\n'
        + 'return <ReadGate entity="Template"><Hero /></ReadGate>;'),
    },
    // Half of it. A page that refuses the route and then renders records the role may not
    // read is still a leak.
    { file: 'd.tsx', source: page('if (!viewReachableBy(id, role, roles, visible)) return <RouteDenied />;\nreturn <Hero />;') },
    // Guarded, but by a helper nothing calls: `e.tsx` renders `<Hero />` and refuses no
    // one. Its `<ReadGate>` and its `<ViewRenderer>` are both in dead code, and the
    // second is what used to waive forge's findings on the file as well.
    {
      file: 'e.tsx',
      source: 'function Gate() { return <ReadGate entity="Template"><Rows /></ReadGate>; }\n'
        + 'function Fallback() { return <ViewRenderer view={view} />; }\n'
        + page('return <Hero />;'),
    },
  ]);
  assert.deepEqual(gaps.map(gap => [gap.file, gap.unguarded.join('+')]), [
    ['b.tsx', 'route access+entity read access'],
    ['d.tsx', 'entity read access'],
    ['e.tsx', 'route access+entity read access'],
  ]);
});

// The four ways a page could pass the gate while doing nothing.
//
// The check this replaced was a keyword search — `/viewReachableBy|RouteDenied/` over the
// raw file — so every one of these cleared it. That is not a hypothetical set: each is
// something a page arrives at honestly. An unused import survives a refactor that deleted
// the call; a comment describing the guard outlives the guard; `false &&` is how a
// control gets switched off for a demo; a bare mention is what is left after someone
// pulls the condition into a variable and forgets to branch on it.
//
// So the proof is structural rather than lexical: an `if` whose *test* calls
// `viewReachableBy` and whose consequent returns. That is also why `RouteDenied` is not
// looked for at all — it is a local, non-exported function inside `ViewRenderer.tsx`, so
// a hand-authored page cannot import it and naming it proves less than nothing.
test('a page that only mentions a guard, rather than running one, is still reported', async () => {
  const { pageGuardGaps } = await import('../scripts/capability-coverage.mjs');
  const cases = [
    // Imported, never called.
    ['import.tsx', "import { viewReachableBy } from '@/business';\nimport { ReadGate } from '@/business';\nreturn <main><h1>品牌</h1></main>;"],
    // Described, never done.
    ['comment.tsx', '// Guarded with viewReachableBy and wrapped in <ReadGate entity={entity}>.\n/* canRead is checked above. */\nreturn <main />;'],
    // Written, then switched off.
    ['dead.tsx', 'if (false && !viewReachableBy(id, role, roles, visible)) return <RouteDenied />;\n'
      + 'return <main>{false && <ReadGate entity="Template"><Rows /></ReadGate>}</main>;'],
    // Named, never branched on.
    ['bare.tsx', 'const denied = RouteDenied;\nconst mayRead = permissions.canRead;\nreturn <main data-x={denied} data-y={mayRead} />;'],
    // Asked, and the answer thrown away.
    ['unbranched.tsx', 'viewReachableBy(id, role, roles, visible);\nreturn <main />;'],
  ];
  const gaps = pageGuardGaps(cases.map(([file, source]) => ({ file, source: page(source) })));
  assert.deepEqual(gaps.map(gap => [gap.file, gap.unguarded.join('+')]),
    cases.map(([file]) => [file, 'route access+entity read access']));
});

// A real guard is still a real guard when it is written in an unusual way, and the
// analysis must not buy its strictness by rejecting those. Comments and strings are
// blanked rather than deleted, so an offset inside a live `if` stays live.
test('a guard written awkwardly still counts', async () => {
  const { pageGuards } = await import('../scripts/capability-coverage.mjs');
  // `rendersRendererSurface` is the wider of the two renderer readings — `<ViewRenderer>`
  // or one of the surfaces it dispatches to, rendered anywhere in a return. None of these
  // pages renders either, and the distinction is load-bearing: the waiver asks this one and
  // `pageGuardGaps` asks `rendersThroughRenderer`, because no surface refuses a route.
  const both = {
    rendersThroughRenderer: false, rendersRendererSurface: false,
    refusesRoute: true, refusesRead: true,
  };
  // A denial branch with a body, and a regex literal whose slashes must not be read as
  // the start of a comment — the text inside it names the very shape being looked for.
  assert.deepEqual(pageGuards(page(
    "const slug = source.replace(/if (!x) return/gu, '');\n"
    + 'if (!viewReachableBy(view.id, role, navigationRolesFor(view.id), visibleViewIds)) {\n'
    + "  track('denied');\n"
    + '  return <Denied />;\n'
    + '}\n'
    + 'if (!permissions.canRead) return <NoAccess />;\n'
    + 'return <main />;',
  )), both);
  // `ReadGate` is the read guard the structures use, and it needs no `if` of its own.
  assert.deepEqual(pageGuards(page(
    'if (!viewReachableBy(id, role, roles, visible)) return null;\n'
    + 'return <ReadGate entity={view.entities[0]}><Rows /></ReadGate>;',
  )), both);
  // Wrapped in parentheses, which is how anything longer than a line gets written; and
  // the refusal spelled as a comparison, which is the same condition written out.
  assert.deepEqual(pageGuards(page(
    'if (viewReachableBy(id, role, roles, visible) === false) return <Denied />;\n'
    + 'return (\n  <ReadGate entity={entity}>\n    <Rows />\n  </ReadGate>\n);',
  )), both);
  // A refusal above the gate and a `return null` between them: three returns, and the
  // page still renders nothing that is not gated. This is the shape the fix text asks
  // for, with the scaffold's own missing-View line left in.
  assert.deepEqual(pageGuards(page(
    'if (!viewReachableBy(id, role, roles, visible)) return <Denied />;\n'
    + 'if (!view) return null;\n'
    + 'return <ReadGate entity={entity}><Rows /></ReadGate>;',
  )), both);
  // And the page written as an arrow behind a name, which is the other spelling in use.
  assert.deepEqual(pageGuards(
    'const Page = () => {\n'
    + '  if (!viewReachableBy(id, role, roles, visible)) return <Denied />;\n'
    + '  return <ReadGate entity={entity}><Rows /></ReadGate>;\n'
    + '};\nexport default Page;\n',
  ), both);
});

// The exact readings, each one a shape some cut of this check got wrong.
//
// It has been rewritten four times, and every rewrite was forced by a review reading the
// code rather than the tests — which is the argument for spelling the readings out here
// instead of describing the intent in prose. The first cut worked the wrong way round:
// delete the dead code, then search whatever is left. Deleting dead code correctly means
// knowing the language, and every gap in that knowledge is a branch that reads as live.
// The second asked for a shape instead, but asked too little of it: it checked that a
// term survived folding and never checked the sign it survived under, or whether it was
// the only one. The third asked the shape of one statement and never asked whether the
// page reaches it. The fourth asked that of every statement but one — the return inside
// the guard it was certifying, which it looked for as a word.
//
// The cases marked "was wrong" are the ten that shipped a wrong answer. The rest are
// what the rewrites had every opportunity to lose, and did not.
test('the exact readings a guard analysis has to get right', async () => {
  const { pageGuards } = await import('../scripts/capability-coverage.mjs');
  const readings = [
    // ── polarity ──  was wrong: the fold reported which atoms the answer still depends
    // on, and `viewReachableBy(id)` and `!viewReachableBy(id)` are the same atom. So the
    // page that refuses exactly the actors who are allowed in — and lets everyone else
    // through — read as guarded. The sign is the guard.
    ['refusesRoute', false, 'if (viewReachableBy(id)) return <Denied />;\nreturn <Hero />;'],
    ['refusesRead', false, 'if (permissions.canRead) return <NoAccess />;\nreturn <Hero />;'],
    ['refusesRoute', true, 'if (!viewReachableBy(id)) return <Denied />;\nreturn <Hero />;'],
    ['refusesRead', true, 'if (!permissions.canRead) return <NoAccess />;\nreturn <Hero />;'],
    // A refusal spelled as a comparison is the same refusal, either way round.
    ['refusesRoute', true, 'if (viewReachableBy(id) === false) return <Denied />;\nreturn <Hero />;'],
    ['refusesRoute', true, 'if (false == viewReachableBy(id)) return <Denied />;\nreturn <Hero />;'],
    // `!==` is not: it is true whenever the call is anything but `false`, which includes
    // every truthy answer. Reading the `=` run without its neighbours would invert this.
    ['refusesRoute', false, 'if (viewReachableBy(id) !== false) return <Denied />;\nreturn <Hero />;'],
    // ── sufficiency ──  was wrong: a second, unreadable operand was allowed to gate the
    // refusal. Whatever `ready` is, the page renders unrefused every time it is false,
    // and a guard that runs on some renders is not a guard.
    ['refusesRoute', false, 'if (ready && !viewReachableBy(id)) return <Denied />;\nreturn <Hero />;'],
    ['refusesRead', false, 'if (ready && !permissions.canRead) return <NoAccess />;\nreturn <Hero />;'],
    // `ViewRenderer`'s own guard is this shape. It is safe *there* because what follows
    // it while `loading` is a spinner rather than the data — a fact about the rest of
    // that file, which this cannot read and does not guess at. A page that wants to wait
    // for its data refuses first and waits after.
    ['refusesRoute', false,
      'if (!loading && !viewReachableBy(id, role, roles, visible)) return <Denied />;\nreturn <Hero />;'],
    // The `||` direction refuses *more* people, so it is not a hole — but it is not the
    // canonical condition either, and guessing which extra disjunct is safe is the
    // guessing this stopped doing.
    ['refusesRoute', false, 'if (!viewReachableBy(id) || !ready) return <Denied />;\nreturn <Hero />;'],
    // The call has to be the whole term, not the left of an expression built on it.
    ['refusesRoute', false, 'if (!(viewReachableBy(id) + 1)) return <Denied />;\nreturn <Hero />;'],
    // And a bare reference is not the call: `viewReachableBy` is always truthy.
    ['refusesRoute', false, 'if (!viewReachableBy) return <Denied />;\nreturn <Hero />;'],
    // ── scope ──  was wrong: a `return` in a helper the page never calls counted as the
    // page's own. Both keys, because the second is the one `verify.mjs` waives on.
    ['refusesRead', false,
      'const Gate = () => <ReadGate entity="X"><Rows /></ReadGate>;\nreturn <Hero />;'],
    ['refusesRoute', false,
      'const guard = () => { if (!viewReachableBy(id)) return true; return false; };\nreturn <Hero />;'],
    // A callback runs, but not as the page's own return: navigating away in an effect
    // still renders the page once, with the data in it.
    ['refusesRoute', false,
      'useEffect(() => {\n  if (!viewReachableBy(id)) navigate("/");\n}, []);\nreturn <Hero />;'],
    // ── reachability of the guard itself ──  was wrong: the scope rule asked which
    // *function* a guard sits in and stopped there, so a guard the page runs sometimes
    // counted as one it always runs. `if (mode) { if (!viewReachableBy(id)) … }` is
    // `if (mode && !viewReachableBy(id))` written over two lines, and the sufficiency
    // rule above already rejects that spelling of the same page.
    ['refusesRoute', false,
      'if (mode) {\n  if (!viewReachableBy(id)) return <Denied />;\n}\nreturn <Hero />;'],
    // The same reading costs a guard inside a `try`, which does always run its first
    // statement. Telling an unconditional block from a conditional one is more of the
    // language than this reads, and the direction it errs in reports a page rather than
    // clearing one.
    ['refusesRoute', false,
      'try {\n  if (!viewReachableBy(id)) return <Denied />;\n} finally {}\nreturn <Hero />;'],
    // ── the guard's own return ──  was wrong: the consequent was searched for the word
    // `return`, and a callback's return is not the page's. `map` receives `<No />`, the
    // page carries on to `<Hero />`, and the refusal refused nobody.
    ['refusesRoute', false,
      'if (!viewReachableBy(id)) {\n  items.map(x => { return <No />; });\n}\nreturn <Hero />;'],
    ['refusesRead', false,
      'if (!permissions.canRead) {\n  items.map(x => { return <No />; });\n}\nreturn <Hero />;'],
    // A function declared in the branch returns to whoever calls it, and nobody does.
    ['refusesRoute', false,
      'if (!viewReachableBy(id)) {\n  function deny() { return <No />; }\n}\nreturn <Hero />;'],
    ['refusesRead', false,
      'if (!permissions.canRead) {\n  const deny = () => { return <No />; };\n}\nreturn <Hero />;'],
    // And a return the branch reaches only under a second condition is the sufficiency
    // rule again, one level in: this page renders `<Hero />` to a denied actor unless `x`.
    ['refusesRoute', false,
      'if (!viewReachableBy(id)) {\n  if (x) return <No />;\n}\nreturn <Hero />;'],
    // What the branch has to do instead, in both spellings, with work in front of the
    // return and a condition beside it that the return is not inside.
    ['refusesRoute', true,
      'if (!viewReachableBy(id)) {\n  track("denied");\n  return <No />;\n}\nreturn <Hero />;'],
    ['refusesRead', true,
      'if (!permissions.canRead) {\n  if (verbose) log();\n  return <No />;\n}\nreturn <Hero />;'],
    // ── ternary ──  was wrong: `<ReadGate entity>` anywhere in the file counted, so an
    // arm that cannot render counted. Return position is the whole difference.
    ['refusesRead', false, 'return false ? <ReadGate entity="X"><Hero /></ReadGate> : <Hero />;'],
    ['refusesRead', true, 'return <ReadGate entity="X"><Hero /></ReadGate>;'],
    // ── every path, not one of them ──  was wrong: a return position in the page's own
    // body was read as the page's answer, and this page answers `<Hero />` — ungated —
    // every time `ready` is false. A gate is only a gate if nothing gets past it, so what
    // is read now is the page's one unconditional return, with every other return either
    // nothing to render, the same gate again, or a refusal of the page's own.
    ['refusesRead', false,
      'if (ready) return <ReadGate entity="X"><Rows /></ReadGate>;\nreturn <Hero />;'],
    ['refusesRead', true, 'if (ready) return <ReadGate entity="X"><A /></ReadGate>;\n'
      + 'return <ReadGate entity="X"><B /></ReadGate>;'],
    ['refusesRead', true, 'if (!view) return null;\n'
      + 'return <ReadGate entity="X"><Rows /></ReadGate>;'],
    // A refusal is not a way past the gate, so the page the fix text describes reads as
    // gated: the only thing it renders is the `<ReadGate>`.
    ['refusesRead', true, 'if (!viewReachableBy(id)) return <Denied />;\n'
      + 'return <ReadGate entity="X"><Rows /></ReadGate>;'],
    // And it is a refusal only if the branch returns. This one renders `<Hero />` whenever
    // `x`, which is a path around the gate rather than the denial copy — the same reading
    // `refusesRoute` already applies to the guard, applied to the excuse the guard earns.
    ['refusesRead', false, 'if (!canRead(entity, role, roles)) {\n  if (x) return <Hero />;\n}\n'
      + 'return <ReadGate entity="X"><Rows /></ReadGate>;'],
    // And the same nesting one layer out, where the excuse was collecting the waiver.
    ['rendersThroughRenderer', false, 'if (!viewReachableBy(id)) {\n  if (x) return <Hero />;\n}\n'
      + 'return <ViewRenderer view={view} />;'],
    // Anything else it renders on the way is a path around the gate, and which of the two
    // a `<Spinner />` is cannot be read from this file.
    ['refusesRead', false,
      'if (loading) return <Spinner />;\nreturn <ReadGate entity="X"><Rows /></ReadGate>;'],
    // ── mixed boolean ──  was wrong the other way: `false &&` blanked its operand out to
    // the enclosing bracket, so the live `|| !viewReachableBy(id)` went with it and a page
    // that does guard was told it does not. An `&&` operand ends at the `||`.
    ['refusesRoute', true, 'if (false && debug || !viewReachableBy(id)) return <No />;\nreturn <Hero />;'],
    ['refusesRoute', false, 'if (false && !viewReachableBy(id)) return <No />;\nreturn <Hero />;'],
    // Folding can also walk the test away from the question: what survives is `ready`,
    // which decides the branch without ever asking about reachability.
    ['refusesRoute', false, 'if (false && !viewReachableBy(id) || ready) return <No />;\nreturn <Hero />;'],
    // And a truthy operand of an `||` short-circuits past the call exactly as a falsy
    // operand of an `&&` does, so every literal folds, not only `true` and `false`.
    ['refusesRoute', false, 'if (1 || !viewReachableBy(id)) return <No />;\nreturn <Hero />;'],
    ['refusesRoute', false, 'if (0n && !viewReachableBy(id)) return <No />;\nreturn <Hero />;'],
    // A comparison against a string is one opaque term, not the empty string `liveCode`
    // leaves behind when it blanks the body — which would fold this whole `||` down to
    // the guard alone and report it as one.
    ['refusesRoute', false, "if (role !== 'admin' || !viewReachableBy(id)) return <No />;\nreturn <Hero />;"],
    // ── closing JSX ──  was wrong, and worst: `<` counted as a place a value may begin,
    // so the `/` of `</p>` opened a regular expression and blanked everything to the next
    // `/` — on a page of markup, the page. This guard was invisible.
    ['refusesRoute', true, 'const label = <p>共 3 项</p>;\n'
      + 'if (!viewReachableBy(id, role, roles, visible)) return <No />;\nreturn <Hero />;'],
    // ── else ──  an `else if` arm runs only when the `if` above it did not, so it is the
    // nesting again with different punctuation: this page refuses nobody while `loading`.
    // Hoisted to the top of the body, the same condition counts — and the mixed-boolean
    // fold underneath it is exercised either way.
    ['refusesRoute', false, 'if (loading) return <Spinner />;\n'
      + 'else if (false && debug || !viewReachableBy(id)) return <No />;\nreturn <Hero />;'],
    ['refusesRoute', true, 'if (false && debug || !viewReachableBy(id)) return <No />;\n'
      + 'if (loading) return <Spinner />;\nreturn <Hero />;'],
    // A dead `if` with a live `else`: only the consequent is dead, and only it is blanked.
    ['refusesRead', false, 'if (false) return <ReadGate entity="X" />;\nelse return <Hero />;'],
    // ── template ──  a page that documents the guard in its own copy has not written it.
    ['refusesRoute', false, 'const doc = `if (!viewReachableBy(id)) return <No />;`;\nreturn <pre>{doc}</pre>;'],
    // And a template holding a slash must not swallow the guard under it.
    ['refusesRoute', true, 'const href = `/views/${id}`;\n'
      + 'if (!viewReachableBy(id, role, roles, visible)) return <No />;\nreturn <a href={href} />;'],
    // ── division ──  every `/` that is not a literal: after an identifier, after `)`,
    // after `]`, and between two JSX expression containers.
    ['refusesRoute', true, 'const half = total / 2;\nconst mean = sum(xs) / xs.length;\n'
      + 'const first = rows[0] / 2;\nconst ratio = <span>{done}/{total}</span>;\n'
      + 'if (!viewReachableBy(id, role, roles, visible)) return <No />;\nreturn <Hero />;'],
    // A regular expression that spells the guard out is the residue of reading those
    // slashes as division, and the statement-position rule is what refuses it: the
    // character before this `if` is the opening `/`.
    ['refusesRoute', false, 'function f() {}\n/if (!viewReachableBy(x)) return/\nreturn <Hero />;'],
    // ── and the same question one layer out ──  was wrong: `verify.mjs` waives forge's
    // findings on a page that renders through `ViewRenderer`, and an arm that cannot
    // render was enough to collect the waiver.
    ['rendersThroughRenderer', false, 'return false ? <ViewRenderer view={view} /> : <Hero />;'],
    ['rendersThroughRenderer', false,
      'if (ready) return <ViewRenderer view={view} />;\nreturn <Hero />;'],
    ['rendersThroughRenderer', true, "const view = viewById('x');\nif (!view) return null;\n"
      + 'return <ViewRenderer view={view} />;'],
    ['rendersThroughRenderer', false,
      'function Fallback() { return <ViewRenderer view={view} />; }\nreturn <Hero />;'],
  ];
  assert.deepEqual(
    readings.map(([key, , body]) => [key, pageGuards(page(body))[key], body]),
    readings,
  );

  // And the readings that are about the file rather than the body: which function this
  // reads at all. There is exactly one — the default export — and a file whose default
  // export it cannot resolve reports every guard absent, which is the direction to fail
  // in. The cost is a page told to write itself the ordinary way.
  const files = [
    ['refusesRead', true, 'export default function Page() { return <ReadGate entity="X" />; }'],
    ['refusesRead', true, 'export default function Page(): JSX.Element { return <ReadGate entity="X" />; }'],
    ['refusesRead', true, 'export default async function Page() { return <ReadGate entity="X" />; }'],
    ['rendersThroughRenderer', true, 'export default () => <ViewRenderer view={view} />;'],
    ['rendersThroughRenderer', true, 'const P = () => <ViewRenderer view={view} />;\nexport default P;'],
    // A helper defined before the page, and the page renders something else.
    ['refusesRead', false,
      'function Gate() { return <ReadGate entity="X" />; }\n'
      + 'export default function Page() { return <Hero />; }'],
    // No default export at all: not a page this can read.
    ['refusesRead', false, 'export function Page() { return <ReadGate entity="X" />; }'],
    // Wrapped at the export, which is a shape this does not follow — so it reports.
    ['refusesRead', false, 'export default memo(function Page() { return <ReadGate entity="X" />; });'],
    // A local declaration of the exported name is a different binding. `export default
    // Page` names the module's `Page`; taking the first declaration of the name anywhere
    // in the file let a helper's `const Page` stand in for the page — with the helper's
    // `<ViewRenderer>` collecting the waiver for a page that renders `<Hero />`.
    ['rendersThroughRenderer', false, 'export default Page;\n'
      + 'function helper() {\n  const Page = () => <ViewRenderer view={view} />;\n  return Page;\n}\n'
      + 'function Page() { return <Hero />; }'],
    ['refusesRead', false, 'export default Page;\n'
      + 'function helper() {\n  const Page = () => <ReadGate entity="X" />;\n  return Page;\n}\n'
      + 'function Page() { return <Hero />; }'],
    // And the module-scope declaration is still the one found, shadow above it or not.
    ['refusesRead', true,
      'function helper() {\n  const Page = () => <Hero />;\n  return Page;\n}\n'
      + 'function Page() { return <ReadGate entity="X" />; }\nexport default Page;'],
  ];
  assert.deepEqual(files.map(([key, , source]) => [key, pageGuards(source)[key], source]), files);
});

// The same two pages through the consumers, because a reading is only worth what the
// author is told about it. Both of these were told nothing: the first cleared every gap
// while rendering `<Hero />` on a path of its own, and the second collected the waiver
// that stops forge's findings being reported against the file at all.
test('a refusal whose branch does not return leaves the page reported, not waived', async () => {
  const { pageGuards, pageGuardGaps, rendersThroughRenderer } =
    await import('../scripts/capability-coverage.mjs');
  // Both guards in the canonical shape but for the read one's `return`, which sits behind
  // an `if` of its own. The route refusal is real, and the `<Hero />` was excused as the
  // read refusal's denial copy — so nothing at all was reported.
  const gated = 'export default function Page() {\n'
    + '  if (!viewReachableBy(id, role, roles, visible)) return <Denied />;\n'
    + '  if (!canRead(entity, role, roles)) {\n    if (x) return <Hero />;\n  }\n'
    + '  return <ReadGate entity="X"><Rows /></ReadGate>;\n}\n';
  assert.deepEqual(pageGuards(gated), {
    rendersThroughRenderer: false, rendersRendererSurface: false,
    refusesRoute: true, refusesRead: false,
  });
  assert.deepEqual(
    pageGuardGaps([{ file: 'gated.tsx', source: gated }]).map(gap => [gap.file, gap.unguarded]),
    [['gated.tsx', ['entity read access']]]);
  // And the waiver: `verify.mjs` asks `rendersThroughRenderer` whether to hold forge's
  // findings back, and this page renders `<Hero />` whenever `x` and the route is
  // unreachable. Waiving it hid every finding about the half of it that is bespoke.
  const waived = 'export default function Page() {\n'
    + '  if (!viewReachableBy(id, role, roles, visible)) {\n    if (x) return <Hero />;\n  }\n'
    + '  return <ViewRenderer view={view} />;\n}\n';
  assert.equal(rendersThroughRenderer(waived), false);
  assert.deepEqual(
    pageGuardGaps([{ file: 'waived.tsx', source: waived }]).map(gap => [gap.file, gap.unguarded]),
    [['waived.tsx', ['route access', 'entity read access']]]);
});

// The other half of the same defect, and the one that decides whether a page is judged at
// all: `verify.mjs` and `capability-coverage.mjs` each carried their own raw-text
// `<ViewRenderer` search, and both read a *commented* mention as "this is the scaffold's
// own pass-through page". A page in that state had its forge findings waived and skipped
// the guard check entirely — a bespoke page hidden behind a comment describing the page it
// used to be. One exported function now answers the question for both callers.
// Where a console's "recently changed" panel sends the reader.
//
// `RecentUpdates` picked with `CONTRACT.views.find(view => view.entities.includes(entity))`
// and a Dashboard names its own primary entity, so on the ordinary shape of a ToB home
// page the first match was the Dashboard: the panel's only link pointed at the page it was
// already on. `toc-landing-view.tsx` shipped this same bug once and had it caught by a
// headless browser; these are the assertions that stop it coming back on the ToB side.
test('a records panel never links to the page it is on', async () => {
  const { recordExitView } = await import('../template-fragment/structures/view-destinations.ts');
  const views = [
    { id: 'home', title: '总览', entities: ['Order'] },
    { id: 'orders', title: '订单', entities: ['Order'] },
  ];
  const kind = { home: 'Dashboard', orders: 'List' };
  const chosen = recordExitView(views, {
    entity: 'Order',
    currentViewId: 'home',
    kindOf: id => kind[id],
    reaches: () => true,
  });
  assert.equal(chosen?.id, 'orders');
  // And with the list removed there is nothing left but the Dashboard itself, which is
  // not an answer: no link beats a link that goes nowhere.
  assert.equal(recordExitView([views[0]], {
    entity: 'Order',
    currentViewId: 'home',
    kindOf: id => kind[id],
    reaches: () => true,
  }), null);
});

test('a records panel offers only a destination this role can open', async () => {
  const { recordExitView } = await import('../template-fragment/structures/view-destinations.ts');
  const views = [
    { id: 'home', title: '总览', entities: ['Order'] },
    { id: 'audit', title: '审计', entities: ['Order'] },
    { id: 'orders', title: '订单', entities: ['Order'] },
  ];
  const kind = { home: 'Dashboard', audit: 'List', orders: 'List' };
  const pick = reaches => recordExitView(views, {
    entity: 'Order', currentViewId: 'home', kindOf: id => kind[id], reaches,
  });
  // `ViewLink` renders an ordinary anchor and never consults the actor, so an
  // unreachable id here is a link that opens `ViewRenderer`'s 无权访问 — the audit list
  // is first in contract order and belongs to somebody else.
  assert.equal(pick(id => id !== 'audit')?.id, 'orders');
  assert.equal(pick(() => true)?.id, 'audit');
  assert.equal(pick(() => false), null);
});

test('a records panel points at the rest of the records, not at a form or a chart', async () => {
  const { recordExitView, RECORD_EXIT_KINDS } = await import(
    '../template-fragment/structures/view-destinations.ts');
  const pick = views => recordExitView(views, {
    entity: 'Order',
    currentViewId: 'home',
    kindOf: id => views.find(view => view.id === id)?.kind,
    reaches: () => true,
  });
  // A Form is where you go to add one and a Chart aggregates them away; neither is "the
  // rest of these records", so a product whose only other surface is one of those gets
  // no link rather than a wrong one.
  assert.equal(pick([{ id: 'new', title: '新建', entities: ['Order'], kind: 'Form' }]), null);
  assert.equal(pick([{ id: 'stats', title: '统计', entities: ['Order'], kind: 'Chart' }]), null);
  assert.equal(pick([{ id: 'one', title: '详情', entities: ['Order'], kind: 'Detail' }]), null);
  // A board is a real exit, and a list wins over it wherever both exist — a console's
  // exit from a five-row teaser is the table those rows live in.
  assert.equal(pick([
    { id: 'board', title: '看板', entities: ['Order'], kind: 'Board' },
    { id: 'list', title: '列表', entities: ['Order'], kind: 'List' },
  ])?.id, 'list');
  assert.equal(pick([{ id: 'board', title: '看板', entities: ['Order'], kind: 'Board' }])?.id, 'board');
  // Deliberately not `toc-landing-view.tsx`'s BROWSE_KINDS: that list leads with Gallery
  // and keeps Chart as a last resort, which is right for a catalogue and wrong here.
  assert.equal(RECORD_EXIT_KINDS[0], 'List');
  assert.ok(!RECORD_EXIT_KINDS.includes('Chart'));
  assert.ok(!RECORD_EXIT_KINDS.includes('Form'));
});

// The pure function above is only worth anything if the panel actually calls it. This is
// the wiring, and it is asserted at the source because the alternative — the raw
// `CONTRACT.views.find` — is a one-line regression that every other test here would pass.
test('the dashboard updates panel resolves its link through recordExitView', async () => {
  const { liveCode } = await import('../scripts/capability-coverage.mjs');
  const source = await readFile(
    path.join(ROOT, 'template-fragment/structures/dashboard-summary.tsx'), 'utf8');
  assert.match(source, /recordExitView\(CONTRACT\.views, \{/u,
    'RecentUpdates must choose its destination through view-destinations.ts');
  // Through `liveCode`, because the comment above the call quotes the search it replaced —
  // and a grep that cannot tell those apart is the same defect this whole change is about.
  assert.doesNotMatch(liveCode(source), /CONTRACT\.views\.find\(/u,
    'the unqualified first-match search is the self-loop this replaced');
  assert.match(source, /currentViewId: viewId/u, 'the panel must know which page it is on');
  assert.match(source, /viewReachableBy\(candidate, role, navigationRolesFor\(candidate\), visibleViewIds\)/u,
    'reachability must be the same test ViewNav and ViewRenderer use, or the two can disagree');
  const caller = await readFile(
    path.join(ROOT, 'template-fragment/structures/dashboard-view.tsx'), 'utf8');
  assert.match(caller, /<RecentUpdates entity=\{entities\[0\]\} viewId=\{view\.id\} \/>/u,
    'DashboardView must pass its own id down, or the self-loop check has nothing to compare against');
});

test('a records panel only offers views that hold its own entity', async () => {
  const { recordExitView } = await import('../template-fragment/structures/view-destinations.ts');
  const views = [
    { id: 'customers', title: '客户', entities: ['Customer'] },
    { id: 'orders', title: '订单', entities: ['Order', 'Customer'] },
  ];
  assert.equal(recordExitView(views, {
    entity: 'Order',
    currentViewId: 'home',
    kindOf: () => 'List',
    reaches: () => true,
  })?.id, 'orders');
});

test('a page whose only <ViewRenderer> is in a comment is not treated as generated', async () => {
  const { rendersThroughRenderer } = await import('../scripts/capability-coverage.mjs');
  assert.equal(rendersThroughRenderer(page('return <ViewRenderer view={view} />;')), true);
  assert.equal(
    rendersThroughRenderer(page('// Was: return <ViewRenderer view={view} />;\nreturn <Hero />;')),
    false,
  );
  assert.equal(
    rendersThroughRenderer(page("const was = 'return <ViewRenderer view={view} />';\nreturn <Hero />;")),
    false,
  );
});


// The entity's own mark, on every surface that names the entity.
//
// The sidebar and the list surface both draw it; the detail page was the one that did
// not, so an entity carried its mark in the nav, kept it in the list, and lost it on the
// page a reader lands on. This is not the decorative imagery the catalogue rejects in 124
// of its 1,387 antiPatterns ("decorative furniture", "decorative particle effects") — it
// is the same identifying mark, drawn consistently.
test('every surface that titles an entity draws that entity\'s icon', async () => {
  const dir = path.join(ROOT, 'template-fragment/structures');
  for (const file of ['entity-list-view.tsx', 'entity-detail-view.tsx', 'chart-view.tsx']) {
    const source = await readFile(path.join(dir, file), 'utf8');
    assert.match(source, /entityIcon\(/u, `${file} no longer resolves the entity icon`);
    assert.match(source, /\{PageIcon && <PageIcon/u,
      `${file} must render the icon only when one resolves — entityIcon returns null for 65% of the catalogue`);
  }
});


// A ToC page's reading width agrees with the header drawn above it.
//
// Column-scanning run7's ToC lane at 1440 (first ink per row band): the header brand sits
// at x=176 on every page, and so does the landing's first `h2` — but departures,
// dive-sites, course-plans, trainee-reviews and common-questions all start at x=32/33.
// The landing agrees because it is the one surface that draws in `LANDING_BAND` instead
// of `PAGE_WIDE`; eight of that product's nine Views disagreed with their own header by
// the same 144px `SHELL_HEADER_TOC` was written to remove.
//
// Asserted on the mechanism and not on the class string: that `PAGE_WIDE` reads a cap the
// shell can set, that the ToC shell sets it, and that the number it sets equals
// `LANDING_BAND`'s own `max-w-6xl`. A test that only grepped for `--business-page-max`
// would stay green if the shell set it to something else, which is the failure it exists
// to catch.
test('a ToC page caps at its header\'s width, and a ToB console keeps 92rem', async () => {
  const design = await readFile(
    path.join(ROOT, 'template-fragment/structures/design-system.ts'), 'utf8');

  // The cap is a variable, defaulting to the console width so an unset shell is unchanged.
  const wide = /export const PAGE_WIDE = '([^']+)'/u.exec(design);
  assert.ok(wide, 'PAGE_WIDE is no longer a single string literal');
  assert.match(wide[1], /var\(--business-page-max,\s*92rem\)/u,
    'PAGE_WIDE must default to 92rem when no shell sets the variable — that is the ToB console');
  assert.match(wide[1], /min\(92rem,/u,
    'the shell may narrow the page, never widen it past the console width');

  // `LANDING_BAND` is the width the header copied; the page cap has to be that same number.
  const band = /export const LANDING_BAND = '([^']+)'/u.exec(design)[1];
  const header = /export const SHELL_HEADER_TOC = '([^']+)'/u.exec(design)[1];
  const pageMax = /export const SHELL_PAGE_MAX_TOC = '([^']+)'/u.exec(design)[1];
  assert.match(band, /max-w-6xl/u, 'LANDING_BAND no longer caps at max-w-6xl');
  assert.match(header, /max-w-6xl/u, 'SHELL_HEADER_TOC no longer caps at max-w-6xl');
  assert.equal(pageMax, '72rem',
    'SHELL_PAGE_MAX_TOC must be max-w-6xl as a length, or pages and header disagree again');

  // And the ToC shell — and only it — actually sets the variable.
  const render = await readFile(path.join(ROOT, 'scripts/render-app.mjs'), 'utf8');
  // `tocShell` 现在也收参数了 —— 双壳产品里它只负责公开那一层(`plane: 'open'`),和 `tobShell`
  // 对称。和下面那一行同样的理由:匹配它的参数表,不是匹配一个空括号。
  const toc = /function tocShell\([\s\S]*?\) \{[\s\S]*?\n\}/u.exec(render)?.[0] ?? '';
  assert.ok(toc, 'tocShell moved');
  // `tobShell` takes options now, so it can be emitted a second time under another
  // component name beside the public shell. Matching its parameter list, not an empty one.
  const tob = /function tobShell\([\s\S]*?\) \{[\s\S]*?\n\}/u.exec(render)?.[0] ?? '';
  assert.ok(tob, 'tobShell moved');
  assert.match(toc, /'--business-page-max':\s*SHELL_PAGE_MAX_TOC/u,
    'the ToC shell must set the cap it wants pages to read');
  assert.ok(!/--business-page-max/u.test(tob),
    'a sidebar console has no capped header row to agree with — it keeps the full 92rem');
});

// A month grid says which month it is drawing.
//
// run7's 出行团期 drew 42 day cells over 601px at 1440 — weekday row, day numbers, three
// chips — and named the month nowhere. `CalendarView` picks the month with a rule that is
// explicitly not "now" (this month if anything is happening in it, the busiest month
// otherwise), so the list underneath calling itself 「本月安排」/"This month" was a false
// statement on every product whose records sit elsewhere.
test('the schedule names its month, and the list under it never contradicts the grid', async () => {
  const source = await readFile(
    path.join(ROOT, 'template-fragment/structures/entity-view-adapters.tsx'), 'utf8');
  const view = /export function CalendarView\([\s\S]*?\n\}/u.exec(source)[0];

  // The caption is rendered, and from the same `month` the grid is handed. It lives
  // inside `MonthStepper` now — the caption is the thing the arrows change, and a label
  // sitting apart from its own controls reads as a heading rather than as their subject.
  assert.match(view, /<MonthStepper month=\{month\} onChange=\{setChosen\} className="pb-2" \/>/u,
    'the grid must draw the month it resolved, and let the reader change it');
  // Above the scroll container, not inside it: the grid is min-w-[52rem] and at 390 run7
  // showed three of seven columns, so a caption inside would scroll off with them.
  //
  // Measured against the *live* branch, not the whole function. There are two
  // `overflow-x-auto` containers here — the loading skeleton's and the grid's — and the
  // skeleton's comes first, so a plain `indexOf` compares the caption against a container
  // it is not in and reports a real ordering as broken. It did, on the first run of this
  // test. The ternary's `) : (` is the boundary between them.
  const live = view.slice(view.indexOf(') : ('));
  assert.ok(live.includes('<MonthStepper'), 'the month controls must render in the loaded branch');
  // 容器的类名收进了 `CALENDAR_GRID_SHELL`(两个调用点共用同一条规则),所以这里跟着它找,
  // 而不是找 `overflow-x-auto` 那个字面串。
  //
  // 先断言找得到,再比先后。`indexOf` 找不到返回 -1,而任何下标都不小于 -1 —— 直接比大小
  // 会把「容器不见了」读成「顺序错了」,或者反过来在容器被改名后静默通过。这个坑刚刚就
  // 踩到了一次。
  const shell = live.indexOf('CALENDAR_GRID_SHELL');
  const stepper = live.indexOf('<MonthStepper');
  assert.ok(shell > 0, 'the loaded branch must draw the grid inside CALENDAR_GRID_SHELL');
  assert.ok(stepper < shell,
    'the month controls must sit outside the grid container — they are what the agenda uses to change month');

  // The heading is derived, not the bare constant. It is handed to `RecordAgenda`, which
  // draws it — the calendar owns *which* month the list is of, and the shared list owns
  // where the heading sits.
  assert.match(view, /heading=\{agendaHeading\(month, new Date\(\)\)\}/u,
    'the list heading must be computed from the month on the grid');
  const agendaSource = await readStructure('record-agenda.tsx');
  assert.match(agendaSource, /<h2 className=\{TITLE_SECTION\}>\{heading\}<\/h2>/u,
    'the list draws the heading it is handed rather than one of its own');
  assert.ok(!/\{COPY\.agenda\}/u.test(view),
    'COPY.agenda is the current-month fallback inside agendaHeading, never rendered directly');

  // …and "this month" is only ever said about the current month.
  const heading = /const agendaHeading = \([\s\S]*?\n\);/u.exec(source)[0];
  assert.match(heading, /getFullYear\(\) === now\.getFullYear\(\)/u);
  assert.match(heading, /getMonth\(\) === now\.getMonth\(\)/u);
  assert.match(heading, /\?\s*COPY\.agenda\s*:\s*monthCaption\(month\)/u,
    'the current month keeps 「本月安排」; any other month must be named');

  // The caption is formatted through the product's locale, not written out here.
  const caption = /const monthCaption = \([\s\S]*?;\n/u.exec(source)[0];
  assert.match(caption, /CONTRACT\.locale/u, 'a hardcoded 「N月」 is the locale leak this repo keeps paying for');
  assert.ok(!/day:/u.test(caption), 'the caption names a month, not a date');
});
test('the way out of a refusal is a page this role can actually open', async () => {
  // Reproduced with a browser on the hotel console before this was written: 财务 opened
  // /dish-catalog, got 无权访问 with 「返回首页」, clicked it, and landed on
  // /dashboard-home — denied again, while the navigation beside it listed thirteen pages
  // that would have opened. On a delivered lab product the denied page *was* views[0], so
  // the button read 返回运营总览 while standing on 运营总览: a link to itself.
  const renderer = await readFile(
    path.join(ROOT, 'template-fragment/view-renderer/ViewRenderer.tsx'), 'utf8');
  assert.doesNotMatch(renderer, /CONTRACT\.views\[0\]\?\.path/u,
    'the first View of the product is the page a scoped role is least likely to hold');
  const back = renderer.match(/function backFrom\([\s\S]*?\n\}/u)?.[0] ?? '';
  assert.ok(back, 'the destination is computed in one named place, not inline in the markup');
  // Delegated rather than spelled out here, because `/` needs the same answer and had a
  // literal instead — see `firstReachableView` and the root-route test below. The exclusion
  // is now an argument rather than an inline predicate, and it still has to be passed.
  assert.match(back, /firstReachableView\(/u,
    'one resolver, so the refusal page and the root route cannot drift apart');
  assert.match(back, /\{ excluding: viewId \}/u,
    'the way back must never be the page that just refused');
  assert.match(back, /viewReachableBy\(candidate, role, navigationRolesFor\(candidate\), visibleViewIds\)/u,
    'and it is resolved through the same rule the route gate just applied');
  assert.match(renderer, /返回\$\{back\.title\}/u, 'the button says where it goes');
  assert.match(renderer, /\{back && \(/u,
    'a role with no reachable page at all gets a sentence, not a dead link');
});

test('a single CJK key does not fire inside a compound that means something else', async () => {
  // The ASCII branch of `matchesKey` has had a word boundary since 照护承诺 was illustrated
  // with a **car** (`CarePledge` contains `car`). Chinese has no boundary to anchor to, so
  // the same failure came back one script over — found by auditing every image-bearing entity
  // in the 416-pack corpus rather than by another screenshot:
  //
  //   无人机 -> 人   a drone flight path illustrated with a portrait
  //   化学品 -> 学   a hazardous-materials record illustrated with a classroom
  //
  // Both are now the neutral texture, which asserts nothing — the honest answer when the only
  // match was a syllable.
  const { photosFor } = await import('../scripts/photo-library.mjs');
  assert.equal(photosFor('无人机航线 DroneRoute 航拍图', 'tob/agriculture-inspection').tier, 'neutral');
  assert.equal(photosFor('化学品台账 ChemicalItem 图片', 'tob/chemical').tier, 'neutral');

  // Blinded, not blocked: the compound is removed and the key re-tested, so a text that
  // *also* says 人员 still matches on that half. A flat refusal would throw the real hit away.
  assert.equal(photosFor('无人机与人员调度 crew 人员照片', 'tob/ops').matched, '人');
  // And nothing that was already right moved.
  assert.equal(photosFor('人物档案 Person 头像', 'tob/hr').tier, 'entity');
  assert.equal(photosFor('车型 VehicleModel 图片', 'tob/fleet').matched, '车');
  assert.equal(photosFor('菜品 Dish 菜品图', 'tob/restaurant').matched, '菜');
});

test('the lodging pool is long enough that a catalogue never pads with a texture', async () => {
  // Reported off a delivered 法拍房源 catalogue: 「这个是房源图片？」 — cards 3 and 4 held a
  // rainbow gradient and a slab of pink stone, which are `NEUTRAL_PHOTOS`. The arithmetic,
  // not a choice: pool 3, less 1 the page hero reserves, is 2 usable against 4 records the
  // lifecycle requires, and `photoPoolForCount` tops the shortfall up from the textures.
  //
  // Three forge gates leave the supply as the only movable term — blank fails `media field
  // with no value`, repeating fails `one image repeated`, fewer records fails state coverage
  // — and `recordCountFor` declines to cap a lifecycle entity by photo supply on purpose.
  const { PHOTO_TAGS, NEUTRAL_PHOTOS } = await import('../scripts/photo-library.mjs');
  const lodging = PHOTO_TAGS.find(tag => tag.keys.includes('客房'));
  assert.ok(lodging, 'the lodging tag must still exist');
  // Seven against the corpus's longest lifecycle, less the one `reservePhoto` takes for the
  // page hero: six usable, which covers the four-state catalogue that reported this.
  assert.ok(lodging.photos.length >= 7,
    `the lodging pool must cover a lifecycle plus the reserved hero — it has ${lodging.photos.length}`);
  // And the neutral pool asserts nothing: three of its seven entries were photographs of an
  // office, so the fallback that means "no photograph of this" was saying "this is an office".
  assert.ok(NEUTRAL_PHOTOS.length >= 4,
    'the textures are a real supply, not an empty list');

  // No id in two tags, and none shared with the neutral pool: a duplicate silently shortens
  // whichever pool it is counted in twice, which is this defect with no visible cause.
  const seen = new Map();
  for (const tag of PHOTO_TAGS) {
    for (const id of tag.photos) {
      assert.equal(seen.has(id), false,
        `${id} is in two tags (${seen.get(id)} and ${tag.keys[0]}) — one of the pools is shorter than it reads`);
      seen.set(id, tag.keys[0]);
    }
  }
  for (const id of NEUTRAL_PHOTOS) {
    assert.equal(seen.has(id), false, `${id} is both a themed photograph and a neutral texture`);
  }

  // And the floor is every tag's, not the lodging tag's alone. The same arithmetic came
  // back on a 車輛照會 console: 車輛分類 is a seven-state lifecycle, so forge's state coverage
  // requires seven records, and the 车 pool held three — four of the seven rows on the
  // product's first page were textures, reported as 「很多图片还是走的兜底」. 车, 建筑 and 潜水
  // were the three pools below the floor when that landed; 咖啡 and 面包 sat one under it.
  //
  // Seven is the corpus's longest lifecycle, which is what decides the record count of a
  // photographed entity. A tag under it is not a shorter pool, it is a page that pads with
  // textures — the whole defect, with no visible cause.
  for (const tag of PHOTO_TAGS) {
    assert.ok(tag.photos.length >= 7,
      `the ${tag.keys[0]} pool has ${tag.photos.length} photographs; a seven-state lifecycle pads the rest with textures`);
  }
});

test('a configuration entity never takes the product\'s own subject as its picture', async () => {
  // Reported off a delivered 宴会 console: 「有图还给错了」. 「微信支付通道」 matched nothing on
  // its own, fell through to the *product* tier, and the product is 「宴策通酒店餐饮与宴会一体
  // 化运营系统」 — so a payment channel was illustrated with a photograph of a salad bowl, the
  // same photo id its 菜品 records were using. Its sibling 「企业微信通道」 reached the neutral
  // texture and got a rainbow gradient.
  const { photosFor, NEUTRAL_PHOTOS } = await import('../scripts/photo-library.mjs');
  const banquet = '宴策通酒店餐饮与宴会一体化运营系统';

  const channel = photosFor('支付通道 PaymentChannel 通道图标 logo', banquet);
  assert.equal(channel.tier, 'configuration');
  assert.deepEqual(channel.photos, NEUTRAL_PHOTOS,
    'a texture says "no photograph of this"; the product\'s subject says "this channel is food"');

  // The neutral pool and not nothing: forge\'s own fixtures gate refuses a blank image
  // field (「2 of 2 records are blank … A blank renders as a grey box」), and it is right —
  // a declared image field draws a slot whether or not this generator fills it.
  assert.ok(channel.photos.length > 0, 'a blank image field is a grey box, not an absence');

  // The dish on the same product is untouched: this rule narrows one entity, not a product.
  const dish = photosFor('菜品 Dish 菜品图片 photo', banquet);
  assert.equal(dish.tier, 'entity');
  assert.notDeepEqual(dish.photos, NEUTRAL_PHOTOS);
});

test('the configuration rule takes no picture away from anything the corpus photographs', async () => {
  // The obvious word list is wrong in the expensive direction, and the corpus is the only
  // place that shows it: a draft carrying 模板 / 策略 / `channel` / `rule` / `policy` stripped
  // the picture from 视频模板·预览图 and 渠道预览·预览图 — previews somebody is meant to look
  // at. Held to the 202 entities that actually declare an image field.
  const { isConfigurationSubject } = await import('../scripts/photo-library.mjs');
  const { allPacks } = await import('./paths.mjs');
  const corpus = await allPacks();
  const IMAGE = new Set(['image', 'photo', 'picture']);
  let photographed = 0;
  const taken = [];
  for (const pack of corpus) {
    for (const entity of pack.entities ?? []) {
      if (!(entity.fields ?? []).some(f => IMAGE.has(String(f.type ?? '').toLowerCase()))) continue;
      photographed += 1;
      if (isConfigurationSubject(`${entity.label ?? ''} ${entity.name}`)) {
        taken.push(`${pack.pack} ${entity.label ?? ''}/${entity.name}`);
      }
    }
  }
  assert.ok(photographed > 150, `语料没读全：只看到 ${photographed} 个声明了图片字段的实体`);
  assert.deepEqual(taken, [],
    `这些实体的图会被降成纹理，逐条看过全是真要给人看的图：${taken.slice(0, 5).join(', ')}`);

  // And the words that must still fire — the reported case and its family.
  for (const subject of ['支付通道', '企业微信通道', '参数设置', '结算科目', '税率配置']) {
    assert.equal(isConfigurationSubject(subject), true, `${subject} 是系统配置，不是给人看的东西`);
  }
  for (const subject of ['菜品', '宴会厅', '客房', '车辆', '视频模板', '渠道预览']) {
    assert.equal(isConfigurationSubject(subject), false, `${subject} 的图是真要给人看的`);
  }
});

test('the root route sends a role where that role can actually go', async () => {
  // The refusal page has resolved its way out by role since a delivered console offered
  // 返回运营总览 while standing on 运营总览. `/` did not: `App.tsx` generated
  // `<Redirect to={firstPath} />`, a literal, and `firstPath` is `CONTRACT.views[0]` —
  // a console's home dashboard, the one page a scoped role is least likely to hold. An
  // acceptance review read the whole thing off the address bar: 「保安状态直接访问根路径会
  // 先进入 /dashboard，随后显示"无权限"，应该直接跳转 /vehicle-search」.
  const source = await readFile(path.resolve(ROOT, 'scripts/render-app.mjs'), 'utf8');
  const home = source.match(/function HomeRedirect\(\)[\s\S]*?\n\}/u)?.[0] ?? '';
  assert.ok(home, 'the root route needs a named component, not a literal destination');
  assert.match(home, /firstReachableView\(/u,
    'and it resolves through the same helper the refusal page uses');
  assert.match(home, /viewReachableBy\(candidate, role, navigationRolesFor\(candidate\), visibleViewIds\)/u,
    'with the four facts every other reachability call is given');
  // The route itself, and the sign-in hand-off that used to carry its own copy of the
  // literal: a guard who has just chosen 경비실 직원 at `/login` must not be sent to the
  // dashboard that role cannot read.
  // On a consumer product `/` is the `Home` wrapper: the landing page for the default
  // role, `HomeRedirect` for every role that signed in above the floor.
  assert.match(source, /<Route path="\/">\$\{synthesizeLanding \? '<Home \/>' : '<HomeRedirect \/>'\}<\/Route>/u);
  assert.match(source, /function Home\(\) \{[\s\S]*?role !== CONTRACT\.defaultRole[\s\S]*?<HomeRedirect \/>[\s\S]*?<ToCLandingView view=\{LANDING_VIEW\} \/>/u);
  const signIn = source.match(/function signInDestination\(role: string\)[\s\S]*?\n\}/u)?.[0] ?? '';
  assert.match(signIn, /viewReachableBy\(view.id, role, navigationRolesFor\(view.id\), \[\]\)/u,
    'sign-in validates the requested destination against the newly authenticated role');
  assert.match(signIn, /return authorizedSignInDestination\(next, allowedPaths\);/u,
    'invalid or unauthorized destinations fall back through the shared role-aware root policy');
});

test('firstReachableView answers in the order the reader sees, and refuses rather than looping', async () => {
  const { firstReachableView } = await import('../template-fragment/structures/view-destinations.ts');
  const navigation = [{ view: 'dashboard' }, { view: 'vehicle-search' }, { view: 'search-history' }];
  const views = [{ id: 'dashboard' }, { id: 'vehicle-search' }, { id: 'search-history' }];

  // The reported case: the default role cannot read the dashboard.
  assert.equal(
    firstReachableView(navigation, views, id => id !== 'dashboard'),
    'vehicle-search',
  );
  // An admin gets the first entry, which is what the literal always returned.
  assert.equal(firstReachableView(navigation, views, () => true), 'dashboard');
  // `excluding` is the refusal page's extra fact, and it must not be able to answer with
  // the page that just refused.
  assert.equal(
    firstReachableView(navigation, views, () => true, { excluding: 'dashboard' }),
    'vehicle-search',
  );
  // Navigation order wins where there is one; `views` is the fallback for a contract that
  // declares no navigation at all.
  assert.equal(firstReachableView([], views, id => id === 'search-history'), 'search-history');
  // A role with no destination at all is a contract defect, and `null` is how it reaches
  // the surfaces that report it. A redirect loop would hide it.
  assert.equal(firstReachableView(navigation, views, () => false), null);
});

test('the persona switcher withdraws once the server says there are no personas', async () => {
  // `router.ts` reads `x-manus-test-persona` only under `MANUS_TEST_PERSONAS=1` — the
  // switch `npm run dev` sets and `npm start` does not — so with no personas every option
  // is a click that changes no identity, no data and no permission. `useSignInGate` has
  // drawn that line since it was written (`available: personas.length > 0`, "a chooser it
  // will ignore is an inert control in the worst possible place"); the sidebar's control
  // rendered one anyway, and an acceptance review read the half that shipped: 「顶部角色菜单
  // 可以直接从保安切换成管理员，无需重新认证」.
  const source = await readFile(await templateFile('client/src/business/RoleSwitcher.tsx'), 'utf8');
  assert.match(source, /if \(!loading && personas\.length === 0\) return null;/u,
    'settled with no personas is the production case, and the control does not belong there');
  // `!loading` is load-bearing: the contract fallback above it exists so the control paints
  // on the first frame (browser QA reported `missing-role-switcher` on a page that had six
  // options a tick later), and "none yet" is indistinguishable from "none ever" in flight.
  assert.match(source, /const declared = personas\.length > 0\s*\? personas\.map\([\s\S]*?: CONTRACT\.roles\.map\(/u,
    'the first paint retains contract labels until the server supplies personas');
  assert.match(source, /const options = declared\.filter\(option => option\.id === current \|\| !gatedRoles\.has\(option\.id\)\);/u,
    'the optimistic fallback must still exclude roles requiring authentication');
  // And it says what it is, on the control rather than only in a reference file.
  assert.match(source, /data-role-switcher-notice="true"/u);
  assert.match(source, /role="none"/u,
    'a paragraph inside a listbox must not be announced as a selectable identity');
});

test('navigation and routing hand the reachability rule the same facts', async () => {
  // The rule was extracted into `viewReachableBy` so the two could not disagree, and then
  // they were called with different arguments: `ViewRenderer` passed `visibleViewIds` and
  // `ViewNav` did not. The list is additive — step 1 of the rule — so the asymmetry made a
  // View an explicit `visibility` rule grants open from the address bar while missing from
  // the navigation of the very role it was granted to.
  const { forgeRoot } = await import('../scripts/lib/assets.mjs');
  const nav = await readFile(
    path.join(await forgeRoot(), 'templates/web-db-user/client/src/business/ViewNav.tsx'), 'utf8');
  assert.match(nav, /viewReachableBy\(\s*entry\.view, role, entry\.roles, visibleViewIds,?\s*\)/u,
    'the navigation passes the same four facts the route gate does');
  const renderer = await readFile(
    path.join(ROOT, 'template-fragment/view-renderer/ViewRenderer.tsx'), 'utf8');
  assert.match(renderer, /viewReachableBy\(view\.id, role, navigationRolesFor\(view\.id\), visibleViewIds\)/u);
});

test('a phone gets the console, not a band of navigation above it', async () => {
  // Measured at 375x812 on the 62-View hotel console before this existed: the destination
  // column sat above the content as a 365px band — 45% of the first screen — showing three
  // of sixty-two destinations, and `main` began below the fold. After: the bar is 70px, the
  // toggle opens the column to 14 visible destinations, and picking one closes it again.
  // (Verified in a browser at both widths, not only in this file.)
  const source = await readFile(path.resolve(ROOT, 'scripts/render-app.mjs'), 'utf8');
  const tob = source.slice(source.indexOf('function tobShell'), source.indexOf('function appTsx'));
  assert.doesNotMatch(tob, /max-h-\[45vh\]/u,
    'the unconditional band is what this replaced');

  // Exactly one toggle, and it is a real button with a real handler. Both ways this
  // control has been got wrong here are asserted against: a wrapper that never wired
  // `onClick`, and a second `data-navigation-toggle` competing with `ViewNav`'s own.
  // The attribute as written, not the bare name — the comments around it discuss the
  // marker at length, and this file has already been caught counting prose once.
  assert.equal((tob.match(/data-navigation-toggle="true"/gu) ?? []).length, 1,
    'two controls carrying the marker is a failure mode this repo has already paid for');
  const toggle = tob.match(/<button[\s\S]*?<\/button>/u)?.[0] ?? '';
  assert.match(toggle, /type="button"/u);
  assert.match(toggle, /onClick=\{\(\) => setNavOpen\(open => !open\)\}/u,
    'the marker has to sit on the control that actually opens the column');
  assert.match(toggle, /aria-expanded=\{navOpen\}/u);
  assert.match(toggle, /lg:hidden/u, 'on a desktop there is nothing to open');

  // And the panel is open on `lg` and up whatever the state says, so the desktop column
  // cannot be closed by a phone-sized decision. `lg` and not `md`: a portrait tablet is on
  // the band's side of that line, because a rail plus a records table does not fit in 800px.
  assert.match(tob, /navOpen \? 'flex max-h-\[70vh\]' : 'hidden'/u);
  assert.match(tob, /'min-h-0 flex-1 flex-col lg:flex lg:max-h-none'/u);
  assert.match(tob, /if \(\(event\.target as HTMLElement\)\.closest\('a'\)\) setNavOpen\(false\)/u,
    'picking a destination on a phone has to leave the list');
  assert.match(source, /import \{ useState \} from 'react';/u,
    'the generated App.tsx has to import the hook the shell now uses');
});

test('an entity is seeded as many records as it can be given real names for', async () => {
  // 菜品库 seeded two records — 启用/停用 is a two-state lifecycle — and the catalogue page
  // it renders was two cards above two thirds of an empty screen. Every list, gallery and
  // board in the product had that shape.
  //
  // The floor is a supply, not a taste: `identityValue`'s families hold 3–6 names and
  // `photo-library`'s tags 3–6 photographs, and seeding past either produces 菜品4号 or a
  // repeated photograph — both of which read *more* generated than the empty screen did.
  const { recordCountFor, seedFloorFor, openValueSupply } = await import('../scripts/fixtures.mjs');
  const dish = {
    entity: 'Dish', label: '菜品', identityField: 'name', stateField: 'status',
    expectedStates: ['启用', '停用'],
  };
  const fields = [
    { name: 'name', type: 'text' },
    { name: 'price', label: '价格', type: 'currency' },
  ];
  // Twelve names exist for a 菜品 — and the row count is the *smaller* of that and what the
  // rest of the record can be told apart by, because `fixture-quality` refuses two records
  // that differ in nothing but their identity. Here that is the price column: two of twelve
  // draws collide, so eleven rows is the deepest plan that is not refused. Computed rather
  // than frozen, for the same reason the photo assertion below is.
  const priced = openValueSupply(dish, fields, { language: 'zh', productText: '酒店餐饮' }, 12);
  assert.equal(recordCountFor(dish, fields, new Set(), { language: 'zh', productText: '酒店餐饮' }),
    Math.min(12, priced), 'as many rows as it has names, and no more than it has distinct values');
  // The photo supply is a ceiling on the row count, and which of the two supplies binds
  // depends on the data — so the expectation is computed from both rather than frozen at
  // whichever was smaller on the day. It was the photographs (the food tag held 3 against 6
  // available names); the tag is 7 and the names are 12, so the photographs bind again. The
  // rule under test is the same whichever wins: never more rows than distinct photographs.
  const { photosFor } = await import('../scripts/photo-library.mjs');
  const pool = photosFor('菜品 Dish 菜品照片 photo', '酒店餐饮').photos.length;
  const withPhoto = [...fields, { name: 'photo', label: '菜品照片', type: 'image' }];
  const counted = recordCountFor(dish, withPhoto, new Set(), { language: 'zh', productText: '酒店餐饮' });
  assert.equal(counted, Math.min(12, pool),
    `a repeated photograph fails fixture-integrity, so the count cannot exceed the pool (${pool})`);
  assert.ok(counted <= pool, 'never more rows than distinct photographs');

  // An entity whose only other fields are closed lists has as many distinct rows as its
  // longest list, and no more: 知识分类与标签 (name + a two-value 类型 + a two-state
  // lifecycle) reported 「3 records differ in no field except name」 the first time this
  // floor ran, which is exactly right.
  const taxonomy = {
    entity: 'KnowledgeTaxonomy', label: '知识分类与标签', identityField: 'name', stateField: 'status',
    expectedStates: ['启用', '停用'],
  };
  const cycling = [
    { name: 'name', type: 'text' },
    { name: 'kind', label: '类型', type: 'status', options: [{ value: '分类' }, { value: '标签' }] },
  ];
  assert.equal(seedFloorFor(taxonomy, cycling, { language: 'zh' }), 0);
  assert.equal(recordCountFor(taxonomy, cycling, new Set(), { language: 'zh' }), 2);

  // And an entity no identity family names keeps exactly what it had — 「服务任务1号」 five
  // times over is not an improvement on it three times over.
  const unknown = {
    entity: 'Widget', label: '某种记录', identityField: 'name', expectedStates: ['a', 'b'],
  };
  assert.equal(seedFloorFor(unknown, [{ name: 'note', type: 'text' }], { language: 'zh' }), 0);
});

test('the identity field says what a record is, before the entity label does', async () => {
  // `identityValue` reads the entity's label, which carries the *domain*: 销售业绩分析
  // matched 分析 and handed `staffName` — a column headed 销售员 — the value
  // 「2026年Q3 销售业绩」. The field says 员工姓名, and that is the more specific fact.
  const { identityFor, valueForField } = await import('../scripts/fixtures.mjs');
  const staff = identityFor('销售业绩分析', 0, true, 'zh', { label: '员工姓名', name: 'staffName' }, 'SalesPerformanceView');
  assert.match(staff, /^[\u4e00-\u9fff]{2,3}$/u, `a 销售员 column should hold a person, got ${staff}`);

  // Falls through to the entity label whenever the field's own words name no family, which
  // is the ordinary case — `name`, `title`, `subject` say nothing on their own.
  // A literal, and it moves whenever the family does: the index is offset by a hash of the
  // entity label and taken modulo the family's length, so growing 菜品 from 6 names to 12
  // moved this landing point. What is pinned is the fall-through — the *entity* label
  // answers when the field's own words name no family — so the value is asserted to be a
  // dish rather than 「菜品1号」.
  const dishName = identityFor('菜品', 0, true, 'zh', { label: '菜品名称', name: 'name' }, 'Dish');
  assert.match(dishName, /^[\u4e00-\u9fff]{3,8}$/u, `a 菜品名称 column should hold a dish, got ${dishName}`);
  assert.doesNotMatch(dishName, /^菜品\d+号$/u, 'the entity label answered with a counter');
  // The pinned value here used to be 「宏图科技」, which pinned the defect rather than the
  // rule: the entity is 客户档案 and the field is 姓名, and what the fall-through has to
  // produce is a *name*. The customer family alternated companies and people until it was
  // split, so this assertion passed while asserting that a column headed 姓名 may hold a
  // company. What is being checked is that the entity label answers when the field says
  // nothing — so check that, and check the one property the value must have.
  const profile = identityFor('客户档案', 0, true, 'zh', { label: '姓名', name: 'name' }, 'CustomerProfile');
  assert.doesNotMatch(profile, /^客户档案\d+号$/u, 'the entity label no longer answers for a nameless field');
  assert.match(profile, /^[\u4e00-\u9fff]{2,3}$/u, `a 姓名 column should hold a person, got ${profile}`);

  // And a reporting period is one wherever it sits on the record, not only when it is the
  // identity: `periodLabel` beside `staffName` read 「2026年Q3 销售业绩·统计周期」.
  const period = valueForField(
    { label: '统计周期', name: 'periodLabel', type: 'text', ownerEntity: 'SalesPerformanceView' },
    0, true, new Map(), 'X', 0,
  );
  assert.match(period, /^\d{4}年\d{1,2}月$/u, `a 统计周期 column should hold a period, got ${period}`);
});

test('a CRUD-verb declaration is not a record command, in every spelling the corpus uses', async () => {
  // A delivered memorial portal drew 新增逝者纪念档案 and 编辑逝者纪念档案 on every row of
  // 逝者管理 beside the row's own 编辑, and 点亮蜡烛 / 献上鲜花 / 删除留言 on the cards of two
  // walls whose Views declare no CRUD verb at all. Every one of them was inert: clicking
  // reached `runAction`, which found the action, checked the permission, walked an empty
  // workflow set, moved no state and returned HTTP 200 with the record unchanged.
  //
  // The filter that was supposed to stop this knew two spellings — 'create_record' and
  // 'update_record' — and the pack had written 'create', 'update' and 'delete'.
  const fragmentRoot = path.resolve(ROOT, 'template-fragment/structures');
  const actionUtils = await readFile(path.join(fragmentRoot, 'action-utils.ts'), 'utf8');
  const parseVerbs = (source, declaration) => {
    const match = source.match(declaration);
    assert.ok(match, `${declaration} must still declare the CRUD-verb vocabulary`);
    return [...match[1].matchAll(/'([a-z_]+)'/gu)].map(entry => entry[1]).sort();
  };
  const verbs = parseVerbs(
    actionUtils,
    /const CRUD_VERB_ACTION_TYPES: ReadonlySet<string> = new Set\(\[([\s\S]*?)\]\)/u,
  );
  assert.deepEqual(verbs, [
    'create', 'create_record', 'delete', 'delete_record', 'update', 'update_record',
  ].sort());
  // `create_related` is deliberately not here. It was, on the strength of its name, and it
  // does not belong: it makes a record on *another* entity out of this one, which is not a
  // verb any surface draws itself — so hiding it swapped a button that did nothing for a
  // capability the product did not have. `runAction` executes it now, and it renders,
  // gated by its own `showWhen`.
  assert.ok(!verbs.includes('create_related'),
    'create_related is a real command with a real target, not a CRUD alias');
  // Used, not merely declared. A `!== 'create_record'` left beside the set would keep the
  // whole bug while the assertion above went green.
  assert.match(actionUtils, /&& !CRUD_VERB_ACTION_TYPES\.has\(action\.type\)/u,
    'customActionsFor must filter on the set');
  assert.doesNotMatch(actionUtils, /action\.type !== '/u,
    'no leftover single-name test beside the set');

  // The corpus audit asks whether the renderer surfaces each declared action. It has to
  // skip exactly what the renderer deliberately declines to draw, or it reports 210
  // findings with no fix behind any of them.
  const audit = await readFile(path.join(ROOT, 'scripts/corpus-audit.mjs'), 'utf8');
  assert.deepEqual(
    parseVerbs(audit, /const CRUD_VERB_ACTION_TYPES = new Set\(\[([\s\S]*?)\]\)/u),
    verbs,
    'corpus-audit.mjs must skip the same vocabulary the renderer filters',
  );
  assert.match(audit, /if \(CRUD_VERB_ACTION_TYPES\.has\(action\.type\)\) continue;/u);

  // And the claim the list rests on, checked against the packs themselves rather than
  // remembered: an action of one of these types carries nothing `runAction` executes, so
  // hiding it can never remove a button that worked. A pack that starts binding a
  // workflow to a `create`-type action fails here, which is the point — the list would
  // then be hiding something real.
  const { assetPaths } = await import('../scripts/lib/assets.mjs');
  const { packs } = await assetPaths();
  const verbSet = new Set(verbs);
  const runnable = [];
  let declared = 0;
  for (const audience of await readdir(packs, { withFileTypes: true })) {
    if (!audience.isDirectory()) continue;
    const group = path.join(packs, audience.name);
    for (const name of await readdir(group)) {
      const file = path.join(group, name, 'app-definition.json');
      let app;
      try {
        ({ app } = JSON.parse(await readFile(file, 'utf8')));
      } catch {
        continue;
      }
      if (!app) continue;
      const commandTriggered = new Set((app.workflows ?? [])
        .filter(workflow => workflow.trigger?.type === 'record_command')
        .map(workflow => workflow.trigger.action));
      for (const action of app.actions ?? []) {
        if (!verbSet.has(action.type)) continue;
        declared += 1;
        if (action.workflowId || action.statusValue || commandTriggered.has(action.id)) {
          runnable.push(`${name}:${action.id}`);
        }
      }
    }
  }
  assert.ok(declared > 100, `expected the corpus to still exercise this shape, saw ${declared}`);
  assert.deepEqual(runnable, [],
    'these actions are now hidden but have something to run — the vocabulary needs rethinking, '
      + 'not extending');
});

test('a record’s dates run the way its contract declares them, and a booking is ahead', async () => {
  const { valueForField } = await import('../scripts/fixtures.mjs');
  const at = (field, slot) => valueForField(field, 0, true, new Map(), 'X', slot);
  const day = value => Date.parse(String(value).slice(0, 10));

  // Read off a delivered banquet console, one 收款记录 row: 收款时间 today, 就餐时间 twelve
  // days before it, 宴会日期 ten before that. The deposit collected, then the meal eaten,
  // then the banquet held — each in turn earlier than the last, because `slot` put every
  // further date field further into the past and the contract declares them the other way
  // round. Reported as 「就餐时间早于收款时间/宴会日期」.
  const paid = at({ label: '收款时间', type: 'datetime' }, 0);
  const dined = at({ label: '就餐时间', name: 'diningTime', type: 'datetime' }, 1);
  const settled = at({ label: '核销时间', type: 'datetime' }, 2);
  assert.ok(Date.parse(paid) < Date.parse(dined) && Date.parse(dined) < Date.parse(settled),
    `declared order inverted: ${paid} / ${dined} / ${settled}`);

  // And the record still reads as something that happened: the walk runs forward from an
  // anchor far enough back that the last slot lands on or before today. Five steps, which
  // is the most same-kind date fields any one entity declares (3 across the packs, 5 on
  // the PRD-derived contract). A sixth folds back rather than crossing into the future —
  // a 已付款 dated next week is a worse defect than the one this fixes.
  // Date fixtures model calendar days, not instants. At UTC+ timezones, local midnight
  // arrives before UTC midnight; comparing a YYYY-MM-DD parse with Date.now() therefore
  // calls today's row "future" for the first hours of the day. Compare against the local
  // day's end so the assertion has the same semantics as the generated date control.
  const todayDate = new Date();
  todayDate.setHours(23, 59, 59, 999);
  const today = todayDate.getTime();
  for (const slot of [0, 1, 2, 3, 4, 5, 6, 7]) {
    const value = at({ label: '处理时间', type: 'date' }, slot);
    assert.ok(day(value) <= today, `slot ${slot} seeded ${value}, which has not happened yet`);
  }
  assert.notEqual(at({ label: '处理时间', type: 'date' }, 6), at({ label: '处理时间', type: 'date' }, 7),
    'the fold-back collided two date fields on one record');

  // The third label family, beside birth dates and expiries. 75 fields across the 416
  // packs once `EXPIRY_DATE` has taken the `dueDate` half — 预约日期, 手术日期, 预计到港,
  // 计划开工, 面试时间 — and seeded into the recent past a clinic showed appointments it
  // had already missed.
  assert.ok(day(at({ label: '预约日期', name: 'appointmentDate', type: 'date' }, 0)) > today,
    'a booking was seeded in the past');
  // 最近预订 is a booking and is the most recent *past* one: the one shape in that family
  // that runs the other way, which is what the negative half of the rule is for.
  assert.ok(day(at({ label: '最近预订', name: 'lastBookingAt', type: 'date' }, 0)) <= today,
    'the most recent booking was seeded in the future');
});

test('a deposit is a slice of the amount it secures, not the next draw up', async () => {
  // Measured on the 法拍房 site the last run delivered, on the list page the whole product
  // exists to show: 起拍价 ¥2,830 beside 保证金 ¥7,740 — a deposit nearly three times the
  // opening bid, on every row. Same cause as the member price above (two columns, one
  // sequence, different offsets) and so the same branch, with the ratio the label implies.
  const { valueForField, varianceSlots, discountedMoneySlots, derivedMoneyRatio } =
    await import('../scripts/fixtures.mjs');
  const fields = [
    { name: 'title', label: '房源标题', type: 'text' },
    { name: 'startPrice', label: '起拍价', type: 'currency' },
    { name: 'deposit', label: '保证金', type: 'currency' },
  ];
  const slots = varianceSlots(fields);
  const derived = discountedMoneySlots(fields, slots);
  assert.deepEqual([...derived], [['deposit', slots.get('startPrice')]]);
  assert.equal(derivedMoneyRatio(fields[2]), 0.1);
  assert.equal(derivedMoneyRatio({ label: '会员价' }), 0.8);
  const pool = new Map();
  for (let index = 0; index < 6; index += 1) {
    const start = valueForField({ ownerEntity: 'Listing', ...fields[1] }, index, true, pool, 'L', slots.get('startPrice'));
    const deposit = valueForField(
      { ownerEntity: 'Listing', ...fields[2], baseMoneySlot: derived.get('deposit') },
      index, true, pool, 'L', slots.get('deposit'),
    );
    assert.ok(deposit < start, `保证金 ${deposit} is not below 起拍价 ${start} on record ${index}`);
    assert.ok(deposit > 0 && deposit % 10 === 0, `${deposit} is not an amount a notice would print`);
  }
  // A deposit declared *before* any plain amount has nothing to be a slice of, and stays an
  // ordinary draw — the same rule the 订金/尾款 case above pins.
  const leading = [
    { name: 'deposit', label: '保证金', type: 'currency' },
    { name: 'total', label: '总价', type: 'currency' },
  ];
  assert.equal(discountedMoneySlots(leading, varianceSlots(leading)).size, 0);
});

test('placeholder text is counted and reported, not silently shipped', async () => {
  // The delivered 法拍房 site carried 41 cells reading the unresolved marker on four
  // consumer-facing pages, and `fixtures --apply` reported `unresolved: []` with no quality
  // problem: every rule in fixture-quality.mjs *exempted* the marker and none counted it.
  const { fixtureQualityProblems } = await import('../scripts/fixture-quality.mjs');
  const { UNRESOLVED_LONGTEXT_ZH } = await import('../scripts/fixtures.mjs');
  const fieldsByEntity = new Map([['Listing', [
    { name: 'title', label: '房源标题', type: 'text' },
    { name: 'summary', label: '房源概况', type: 'longtext', required: true },
  ]]]);
  const report = await fixtureQualityProblems([{
    entity: 'Listing',
    identityField: 'title',
    mode: 'initial-data',
    records: [
      { title: '海淀区某小区一居室', summary: UNRESOLVED_LONGTEXT_ZH },
      { title: '朝阳区某小区两居室', summary: UNRESOLVED_LONGTEXT_ZH },
    ],
  }], fieldsByEntity);
  if (!report.ran) return; // forge's rules were not importable; the gate says so itself.
  const marker = report.problems.filter(problem => /placeholder/.test(problem.what));
  assert.equal(marker.length, 1, `expected one placeholder problem, got ${JSON.stringify(report.problems)}`);
  assert.match(marker[0].detail, /2 cell\(s\)/);
  assert.match(marker[0].detail, /summary/);
  // And it is not reported when nothing holds the marker.
  const clean = await fixtureQualityProblems([{
    entity: 'Listing',
    identityField: 'title',
    mode: 'initial-data',
    records: [
      { title: '海淀区某小区一居室', summary: '房屋位于三层，南北通透，产权清晰。' },
      { title: '朝阳区某小区两居室', summary: '带电梯，学区覆盖，现由租户占用。' },
    ],
  }], fieldsByEntity);
  assert.equal(clean.problems.filter(problem => /placeholder/.test(problem.what)).length, 0);
});

test('a toc app with a console imports the tokens both shells use', async () => {
  // A `toc` product with role-gated admin pages renders two shells from one App.tsx: the
  // public one and, for the roles that can read them, the rail. The import line named only
  // the toc half, so the file referenced RAIL_BRAND, SHELL_RAIL and six more identifiers it
  // never imported — 10 × TS2304 at `verify`, twice in one run, on a generated file nobody
  // hand-edits.
  const { shellTokens } = await import('../scripts/render-app.mjs');
  const toc = shellTokens('toc', false).split(', ');
  const tob = shellTokens('tob', false).split(', ');
  const dual = shellTokens('toc', true).split(', ');
  assert.ok(toc.includes('SHELL_HEADER_TOC') && !toc.includes('SHELL_RAIL'));
  assert.ok(tob.includes('SHELL_RAIL') && !tob.includes('SHELL_HEADER_TOC'));
  for (const token of [...toc, ...tob]) {
    assert.ok(dual.includes(token), `${token} is used by the dual shell and not imported`);
  }
  assert.equal(new Set(dual).size, dual.length, 'a token is imported twice');
  assert.deepEqual(dual, [...dual].sort(), 'the import list is not in a stable order');
});

test('every design token the generated App.tsx uses is one it imports', async () => {
  // The list above is hand-written, so this is the rule it has to satisfy rather than a
  // second copy of it: render the file and check the two sets against each other. A token
  // added to either shell later fails here instead of at `verify`, as 10 × TS2304 in a
  // generated file.
  const { appTsx } = await import('../scripts/render-app.mjs');
  const source = await readFile(
    new URL('../template-fragment/structures/design-system.ts', import.meta.url), 'utf8',
  );
  const exported = new Set(
    [...source.matchAll(/^export const ([A-Z][A-Z0-9_]*)\b/gmu)].map(match => match[1]),
  );
  assert.ok(exported.size > 10, 'no design tokens were read; the extractor is wrong');

  const contract = {
    app: { name: '海淀法拍房', locale: 'zh-CN' },
    entities: [{ name: 'Listing', label: '房源', fields: [{ name: 'title', label: '标题', type: 'text' }] }],
    views: [
      { id: 'listings', label: '房源', route: '/listings', entity: 'Listing', kind: 'Catalogue' },
      { id: 'admin-leads', label: '线索管理', route: '/admin/leads', entity: 'Listing', kind: 'Table' },
    ],
    navigation: [
      { label: '房源', view: 'listings' },
      { label: '线索管理', view: 'admin-leads', roles: ['admin'] },
    ],
    roles: [{ name: 'visitor', label: '访客' }, { name: 'admin', label: '管理员' }],
    defaultRole: 'visitor',
  };
  for (const audience of ['toc', 'tob']) {
    const rendered = appTsx(contract, audience, { 'admin-leads': ['admin'] });
    const imported = new Set(
      (/import \{([^}]*)\} from '@\/components\/structures\/design-system'/u.exec(rendered)?.[1] ?? '')
        .split(',').map(token => token.trim()).filter(Boolean),
    );
    // Comments stripped first: the generated stylesheet explains itself in prose that names
    // `PAGE_WIDE`, and a token mentioned in a comment is not a token used.
    const body = rendered
      .replace(/^import[^\n]*\n/gmu, '')
      .replace(/\/\*[\s\S]*?\*\//gu, ' ')
      .replace(/^\s*\/\/[^\n]*$/gmu, ' ');
    for (const token of exported) {
      if (!new RegExp(`\\b${token}\\b`, 'u').test(body)) continue;
      assert.ok(imported.has(token), `${audience}: App.tsx uses ${token} without importing it`);
    }
    for (const token of imported) {
      assert.ok(exported.has(token), `${audience}: App.tsx imports ${token}, which design-system.ts does not export`);
    }
  }
});

test('一份老人档案里的出生日期是老人的出生日期', async () => {
  // 交付页面上的原样：护理等级那一列旁边写着 2002/8/31 —— 一个 24 岁的院民，而这一页的
  // 全部意义就是他们不是。日期规则能知道的只有区间，说出是哪个区间的是记录主体自己的标签。
  const { dateShift } = await import('../scripts/fixtures.mjs');
  const field = { name: 'birthDate', label: '出生日期', type: 'date' };
  const elder = dateShift({ ...field, ownerLabel: '老人', ownerEntity: 'Elder' }, 0, 0);
  const staff = dateShift({ ...field, ownerLabel: '员工', ownerEntity: 'Employee' }, 0, 0);
  assert.ok(elder.years <= -65 && elder.years >= -95, `院民生于 ${elder.years} 年前`);
  assert.ok(staff.years <= -24 && staff.years >= -60, `员工生于 ${staff.years} 年前`);
  // 收窄的是主体不是字段：敬老院签的合同不是一个老人。
  const contract = dateShift({ ...field, ownerLabel: '合同', ownerEntity: 'Contract' }, 0, 0);
  assert.equal(contract.years, staff.years);
});
