// Five defects from one delivered pair of apps, and the gate holes each came through.
//
// A ToC/ToB run (2h29m, 187 forge commands) shipped: a restaurant menu whose dishes were
// hand-drawn SVG plates; a 门店管理 page rendered as label-above-value text on white; a
// 顾客满意度 page drawing every rating with `<meter>` at hard-coded 4 and 5; a reservation
// calendar built on `const days = ['22','23',…]`, four of its seven columns permanently
// empty; and an order kanban carrying a state `<select>` next to the 确认出餐 button that
// already performed the transition. Eighteen static gates passed, `authorship` among them.
//
// Each test below is one of those, against the gate that now refuses it.

import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pageAuthorshipGate, ownMarkup, typedAxes } from '../packages/forge/scripts/page-authorship.mjs';
import { styleIntegrityGate, classTokens, definedClasses, uaStyledControls } from '../packages/forge/scripts/style-integrity.mjs';
import { fixtureIntegrityGate } from '../packages/forge/scripts/fixture-integrity.mjs';
import { TEMPLATE_REMOTE_ASSET_HOSTS, remoteAssetFailure, stateValueFromMarkers, stateValueSelector } from '../packages/shared/scripts/browser-qa-collector.mjs';
import { browserQaProblemRepairs } from '../packages/shared/scripts/manus-app-workflow.mjs';

const CONTRACT = {
  app: {
    entities: [{
      name: 'RestaurantDish',
      fields: [{ name: 'name' }, { name: 'price' }, { name: 'image', type: 'image' }],
    }],
    views: [{ id: 'menu-gallery', entity: 'RestaurantDish' }],
  },
};

async function appRoot(files) {
  const root = await mkdtemp(path.join(tmpdir(), 'dajgo-surface-'));
  for (const [file, body] of Object.entries(files)) {
    await mkdir(path.join(root, path.dirname(file)), { recursive: true });
    await writeFile(path.join(root, file), typeof body === 'string' ? body : JSON.stringify(body, null, 2));
  }
  return root;
}

const configured = id => `export default function View() {\n  return <ConfiguredOperationsPage id="${id}" />;\n}\n`;
const composed = id => `export default function View() {\n  const records = useRecords('X').data ?? [];\n`
  + `  return (<ViewRoot viewId="${id}"><OpsHeader title="x" /><SpecialSurface kind="survey" records={records} /></ViewRoot>);\n}\n`;
const authoredPage = id => `export default function View() {\n  const records = useRecords('X').data ?? [];\n`
  + `  return (<ViewRoot viewId="${id}"><section><h1>x</h1>{records.map(r => <article key={r.id}><b>{r.name}</b></article>)}</section></ViewRoot>);\n}\n`;

const views = pages => Object.fromEntries(pages.map(([id, body]) => [`client/src/pages/views/${id}.tsx`, body]));

// 1. Six of thirty-one is still one page wearing six names.
test('a shared renderer is refused without having to be the majority of the product', async () => {
  const pages = [
    ...Array.from({ length: 6 }, (unused, index) => [`delegated-${index}`, configured(`delegated-${index}`)]),
    ...Array.from({ length: 25 }, (unused, index) => [`written-${index}`, authoredPage(`written-${index}`)]),
  ];
  const root = await appRoot({ 'industry/final-app-definition.json': CONTRACT, ...views(pages) });

  const gate = await pageAuthorshipGate(root);
  assert.equal(gate.status, 'fail', '6 of 31 delegates: the majority rule used to pass this');
  const shared = gate.problems.find(problem => problem.check === 'one page wearing many names');
  assert.ok(shared, 'the group is named');
  assert.match(shared.problem, /6 of 31 Views/u);
  // And four still is not: a part shared by a few pages is composition.
  const fewer = await appRoot({
    'industry/final-app-definition.json': CONTRACT,
    ...views([
      ...Array.from({ length: 4 }, (unused, index) => [`delegated-${index}`, configured(`delegated-${index}`)]),
      ...Array.from({ length: 8 }, (unused, index) => [`written-${index}`, authoredPage(`written-${index}`)]),
    ]),
  });
  assert.equal((await pageAuthorshipGate(fewer)).status, 'pass');
});

// 2. The shape the run moved to when the check above refused it.
test('a page that composes nothing is the same defect with a header bolted on', async () => {
  assert.deepEqual(ownMarkup(composed('guest-survey')).intrinsic, [], 'no element of its own');
  assert.ok(ownMarkup(authoredPage('x')).intrinsic.includes('section'), 'a written page composes');

  const root = await appRoot({
    'industry/final-app-definition.json': CONTRACT,
    ...views([
      ...Array.from({ length: 5 }, (unused, index) => [`surface-${index}`, composed(`surface-${index}`)]),
      ...Array.from({ length: 9 }, (unused, index) => [`written-${index}`, authoredPage(`written-${index}`)]),
    ]),
  });
  const gate = await pageAuthorshipGate(root);
  assert.equal(gate.status, 'fail');
  const problem = gate.problems.find(entry => entry.check === 'pages with no markup of their own');
  assert.ok(problem, 'reported as its own class, because the delegate check cannot see it');
  assert.match(problem.problem, /5 of 14 Views render no element of their own/u);
  assert.match(problem.problem, /SpecialSurface|OpsHeader|ViewRoot/u, 'and names what they all mount');
});

// 3. Seven columns that move with nothing.
test('an axis typed into the page is a fabricated axis, and weekday labels are not', () => {
  const [axis] = typedAxes("const days = ['22', '23', '24', '25', '26', '27', '28'];");
  assert.equal(axis.name, 'days');
  assert.equal(axis.values.length, 7);
  assert.deepEqual(typedAxes("const days = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];"), [],
    'a weekday header says nothing about which days carry records');
  assert.deepEqual(typedAxes("const columns = ['name', 'status', 'price'];"), [], 'a column list is a projection');
  assert.deepEqual(typedAxes("const slots = ['17:30', '18:00', '18:30', '19:30', '20:00'];").length, 1);
});

// 4. The class that renders as nothing, and the control the theme cannot reach.
test('a class with no rule behind it fails, and the utilities the build generated do not', async () => {
  const root = await appRoot({
    'industry/final-app-definition.json': CONTRACT,
    'dist/public/assets/index-abc.css': '.ops-page{display:grid}.flex{display:flex}.md\\:gap-2{gap:.5rem}',
    'client/src/pages/views/store-management.tsx':
      'export default function View() {\n'
      + '  return (<div className="ops-store-grid"><span className="ops-page flex md:gap-2">x</span>'
      + '<i className="group/menu-item" /></div>);\n}\n',
    'client/src/pages/views/guest-survey.tsx':
      'export default function View() {\n  return (<div className="ops-page"><meter min="0" max="5" value={4} /></div>);\n}\n',
  });

  const gate = await styleIntegrityGate(root);
  assert.equal(gate.status, 'fail');
  const missing = gate.problems.filter(problem => problem.check === 'class with no rule behind it');
  assert.deepEqual(missing.map(problem => /`([^`]+)`/u.exec(problem.problem)[1]), ['ops-store-grid'],
    'the built stylesheet is the authority: utilities pass, marker classes pass, this one does not');
  const control = gate.problems.find(problem => problem.check === 'a control the theme cannot reach');
  assert.match(control.problem, /<meter>/u);
  assert.match(control.problem, /fabricated measurement/u, 'the hard-coded value is the other half of it');
});

test('without a build there is nothing to judge a class against, and the gate says so', async () => {
  const root = await appRoot({
    'industry/final-app-definition.json': CONTRACT,
    'client/src/pages/views/x.tsx': 'export default function View() {\n  return <div className="whatever-this-is" />;\n}\n',
  });
  const gate = await styleIntegrityGate(root);
  assert.equal(gate.status, 'pass');
  assert.match(gate.detail, /no built stylesheet/u);
});

test('class tokens come from class position, not from the comparison that chose one', () => {
  const tokens = classTokens("<b className={record.status === '营业中' ? 'ops-open' : 'ops-closed'} />")
    .map(entry => entry.token);
  assert.deepEqual(tokens, ['ops-open', 'ops-closed']);
  assert.deepEqual([...definedClasses('.w-\\[32px\\]{}.hover\\:bg-x:hover{}')], ['w-[32px]', 'hover:bg-x']);
});

test('the style gate ignores comments and reads container variants as complete classes', () => {
  const source = [
    '// Quota uses a themed div instead of `<progress>`.',
    '<div className={cn(',
    '  // The `kanban-board.tsx` column owns the container, including { this example.',
    "  'bg-primary', /* `top`, `bottom`, `panelClassName` */",
    "  '@md:[&>*:last-child]:ms-auto',",
    ')} />',
    '{/* <meter /> is excluded from the themed markup. */}',
    '<progress value={5} max={10} />',
  ].join('\n');
  assert.deepEqual(classTokens(source).map(({ token }) => token),
    ['bg-primary', '@md:[&>*:last-child]:ms-auto']);
  assert.deepEqual(uaStyledControls(source), [{ tag: 'progress', line: 8 }]);
});

// 5. Where a photograph comes from.
test('a photograph slot filled with drawings is a defect, and remote photos are the answer', async () => {
  const plan = entity => ({ schemaVersion: 1, mode: 'ai-authored-data', entities: [entity] });
  const drawn = await appRoot({
    'industry/final-app-definition.json': CONTRACT,
    'industry/fixture-plan.json': plan({
      entity: 'RestaurantDish',
      identityField: 'name',
      mode: 'initial-data',
      records: [
        { name: '梅香烟熏鸭胸', price: 78, image: '/images/dish-duck.svg' },
        { name: '酒酿黄鱼', price: 128, image: '/images/dish-fish.svg' },
        { name: '桂花糟醉蟹', price: 98, image: '/images/dish-crab.svg' },
      ],
    }),
    'client/public/images/dish-duck.svg': '<svg/>',
    'client/public/images/dish-fish.svg': '<svg/>',
    'client/public/images/dish-crab.svg': '<svg/>',
  });
  const gate = await fixtureIntegrityGate(drawn);
  assert.equal(gate.status, 'fail', 'every file lands, and the menu is still geometry');
  const problem = gate.problems.find(entry => entry.what === 'drawings in a photograph slot');
  assert.ok(problem, 'the defect is what fills the slot, not whether the path resolves');
  assert.match(problem.detail, /images\.unsplash\.com/u, 'and the message names where photographs come from');
  assert.match(gate.decide, /images\.unsplash\.com|images\.pexels\.com/u);

  const photographed = await appRoot({
    'industry/final-app-definition.json': CONTRACT,
    'industry/fixture-plan.json': plan({
      entity: 'RestaurantDish',
      identityField: 'name',
      mode: 'initial-data',
      records: [
        { name: '梅香烟熏鸭胸', price: 78, image: 'https://images.unsplash.com/photo-1' },
        { name: '酒酿黄鱼', price: 128, image: 'https://images.unsplash.com/photo-2' },
        { name: '桂花糟醉蟹', price: 98, image: 'https://images.pexels.com/photos/3' },
      ],
    }),
  });
  assert.equal((await fixtureIntegrityGate(photographed)).status, 'pass');
});

test('an unreachable photograph host degrades the picture, not the release', () => {
  assert.ok(TEMPLATE_REMOTE_ASSET_HOSTS.has('images.unsplash.com'));
  assert.ok(TEMPLATE_REMOTE_ASSET_HOSTS.has('images.pexels.com'));
  assert.equal(
    remoteAssetFailure({ url: 'https://images.unsplash.com/photo-1', failureText: 'net::ERR_NAME_NOT_RESOLVED' }),
    null,
    'a sandbox without DNS costs the photograph and nothing else',
  );
  // Everything else still blocks and still names itself — that rule is untouched.
  assert.ok(remoteAssetFailure({ url: 'https://cdn.example.com/hero.webp', failureText: 'net::ERR_NAME_NOT_RESOLVED' }));
});

// 6. The message that bought an hour and a duplicate control.
test('an unreadable state is diagnosed as one, and its repair does not ask for a second control', () => {
  const [repair] = browserQaProblemRepairs(['desktop.routeStateFailures: state-transition:order-kanban:state-value-unreadable:status']);
  assert.equal(repair.code, 'state-value-unreadable');
  assert.match(repair.repair, /data-state-field|data-column-id|data-field-value/u, 'it names the markers to add');
  assert.match(repair.repair, /Do not add a second control/u);

  const [stranded] = browserQaProblemRepairs(['desktop.routeStateFailures: state-transition:order-kanban:no-record-in-a-declared-from-state:status']);
  assert.equal(stranded.code, 'no-record-in-a-declared-from-state');
  assert.match(stranded.repair, /forge fixtures/u, 'the other cause is the data, and it says so');
});

// The branch that decides which of the three messages the audit sends. It runs inside a
// browser against a live page, so it is read here rather than executed; the repair
// contract above is what a run actually consumes.
test('the audit only says missing-control when a record was in a transitionable state', async () => {
  const collector = await readFile(
    new URL('../packages/shared/scripts/browser-qa-collector.mjs', import.meta.url), 'utf8',
  );
  const branch = /if \(!record \|\| !transition\) \{([\s\S]*?)\n  \}/u.exec(collector)?.[1] ?? '';

  // `stateTransitionResult(...)` since the audit began returning receipts alongside its
  // failures: the same three messages in the same order, carrying no receipt, because
  // none of these three branches pressed anything.
  assert.match(branch, /if \(transitionableRecord\) return stateTransitionResult\(\[`state-transition:\$\{viewId\}:missing-control`\]\)/u,
    'the original finding keeps its name, and is reached first');
  assert.match(branch, /if \(!readableState\) return stateTransitionResult\(\[`state-transition:\$\{viewId\}:state-value-unreadable/u);
  assert.match(branch, /no-record-in-a-declared-from-state/u);
  // The flag is set from the read, not from the control: a card whose state cannot be
  // read is what the 57 minutes were spent on.
  assert.match(collector, /if \(candidateState !== null && String\(candidateState\)\.trim\(\) !== ''\) readableState = true;/u);
});

test('a Detail transition probe tries the record picker before reporting a missing control', async () => {
  const collector = await readFile(
    new URL('../packages/shared/scripts/browser-qa-collector.mjs', import.meta.url), 'utf8',
  );
  const start = collector.indexOf('async function exerciseDetailTransition');
  const end = collector.indexOf('\nfunction stateTransitionResult', start);
  const branch = collector.slice(start, end);
  assert.match(branch, /\[data-record-id\]\[data-record-detail-target\]/u);
  assert.match(branch, /data-record-detail=/u);
  assert.match(collector, /surface\.locator\(ENABLED_DETAIL_TRANSITION_CONTROL_SELECTOR\)/u,
    'the enabled selector filters the controls themselves, not nonexistent descendants');
  assert.ok(branch.indexOf('entries.nth(index)') < branch.indexOf('missing-control'),
    'picker search must happen before the missing-control verdict');
});

// 7. The read that made every generated board's state unreadable.
//
// `state-transition:task-board:state-value-unreadable:taskState` on
// lane-prd-3-tob-content-studio, with seven columns of cards each drawing its state in
// plain text. The cause was in this collector, not in the product: `readState` asked for
// `data-field-value` first and returned it whenever present, and in the generated
// template that attribute holds the *field name*. Both halves are asserted -- what a
// state must now read as, and what it must refuse to read.
test('a state is read from the control value or the visible text, never from the field-name marker', () => {
  // The counter-example, and the actual production shape: a static `dd` marked
  // `data-field-value="taskState"` with nothing rendered in it. The attribute names the
  // field; it is not a state, and saying it is one produces a value no declared
  // transition can ever start from.
  assert.equal(
    stateValueFromMarkers({ isControl: false, controlValue: '', text: '', fieldValueAttr: 'taskState' }, 'taskState'),
    null,
    'a field-name echo is refused rather than returned as the state',
  );
  // Same element once it draws the record: the text is the state.
  assert.equal(
    stateValueFromMarkers({ isControl: false, controlValue: '', text: ' 脚本中 ', fieldValueAttr: 'taskState' }, 'taskState'),
    '脚本中',
    'the visible text wins over the marker on the same element',
  );
  // The other marker family (packages/shared BusinessComponents) puts the value in
  // the attribute. It still reads, because those elements render the value as text too.
  assert.equal(
    stateValueFromMarkers({ isControl: false, controlValue: '', text: 'shipped', fieldValueAttr: 'shipped' }, 'status'),
    'shipped',
  );
  // ...and when such an element is genuinely empty, the attribute is the last resort it
  // was before -- but only because it is not the field's name.
  assert.equal(
    stateValueFromMarkers({ isControl: false, controlValue: '', text: '', fieldValueAttr: 'shipped' }, 'status'),
    'shipped',
  );

  // A control holds a value and shows an option list. Reading its text returns every
  // state at once, so `value` is authoritative for it and only for it.
  assert.equal(
    stateValueFromMarkers({ isControl: true, controlValue: '待审', text: '待选题脚本中拍摄中待审', fieldValueAttr: null }, 'taskState'),
    '待审',
  );
  // An unset select is unreadable, not the empty string: `readableState` counts a
  // non-empty reading, and returning '' here would have claimed a state was read.
  assert.equal(
    stateValueFromMarkers({ isControl: true, controlValue: '', text: '选择状态', fieldValueAttr: null }, 'taskState'),
    null,
  );
  assert.equal(stateValueFromMarkers(null, 'taskState'), null);
});

// The selector has to reach the element the template actually draws. Both generated
// families write the state as a `dt`/`dd` *pair*, which the nested-descendant arm alone
// could not match.
test('the state selector reaches the sibling pair the generated template writes', () => {
  const selector = stateValueSelector('taskState');
  assert.match(selector, /\[data-field-value="taskState"\]/u,
    'the field-name-as-marker convention is addressable directly');
  assert.match(selector, /\[data-field-name="taskState"\] \+ \[data-field-value\]/u,
    'dt -> dd is a sibling, not a descendant');
  // The arms that already worked are still there.
  assert.match(selector, /\[data-state-field="taskState"\]/u);
  assert.match(selector, /\[data-field-name="taskState"\] \[data-field-value\]/u);
});

// The board draws its state as a place rather than as text, and the two component
// families name that place differently.
test('the column fallback reads both boards, and is reachable when a marker matched but said nothing', async () => {
  const collector = await readFile(
    new URL('../packages/shared/scripts/browser-qa-collector.mjs', import.meta.url), 'utf8',
  );
  const readState = /const readState = async scope => \{([\s\S]*?)\n  \};/u.exec(collector)?.[1] ?? '';
  assert.ok(readState, 'readState is still a single arrow function this test can isolate');

  assert.match(readState, /data-column-id/u, 'the business-component board still reads');
  assert.match(readState, /data-kanban-column/u, 'the generated template board now reads too');
  // The fall-through, asserted as the mechanism rather than its absence: the marker
  // branch returns only on a non-null reading, so a matched-but-empty marker no longer
  // shadows the column below it.
  assert.match(readState, /if \(value !== null\) return value;/u);
  assert.doesNotMatch(readState, /getAttribute\('data-field-value'\) \?\?/u,
    'the attribute is no longer read ahead of the value and the text');
});
