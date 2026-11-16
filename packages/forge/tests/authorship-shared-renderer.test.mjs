// The two escapes a delivered hotel-operations run walked through in eighty-one minutes.
//
// The run was refused for fifty-nine `return <OperationsView viewId="..." />` pages. It
// answered both refusals without writing a page: it wrapped each delegate in a titled
// section, and it answered the field scan with an `sr-only` span holding the field names.
// `authorship` and `projection` then passed, and the browser pass reported every route
// rendering the same result as every other. Both fixtures below are that run's source.

import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';

const HERE = path.dirname(new URL(import.meta.url).pathname);

async function appRoot(files) {
  const root = await mkdtemp(path.join(tmpdir(), 'forge-authorship-'));
  for (const [file, body] of Object.entries(files)) {
    await mkdir(path.join(root, path.dirname(file)), { recursive: true });
    await writeFile(path.join(root, file), typeof body === 'string' ? body : JSON.stringify(body, null, 2));
  }
  return root;
}

const VIEW_IDS = ['banquet-order', 'order-reserve', 'order-deposit', 'control-task', 'member-list', 'report-sales'];

const CONTRACT = {
  app: {
    entities: [{
      name: 'BanquetOrder',
      fields: [
        { name: 'id', type: 'text' },
        { name: 'tenantId', type: 'text' },
        { name: 'status', type: 'status' },
        { name: 'field4', type: 'text' },
        { name: 'field5', type: 'text' },
        { name: 'field6', type: 'date' },
      ],
    }],
    views: VIEW_IDS.map(id => ({ id, entity: 'BanquetOrder' })),
  },
};

// What the run shipped: a section, a title, a blurb, and the shared renderer under it.
const wrapped = id => `import OperationsView from '../OperationsView';
export default function View() {
  return (
    <section className="view-composition" data-page-kind="banquet">
      <div className="view-brief"><div><b>宴会交付主线</b><span>关注档期冲突、签约与现场服务进度</span></div></div>
      <OperationsView viewId="${id}" />
    </section>
  );
}
`;

test('the authorship gate refuses one renderer behind a header on every page', async () => {
  const { pageAuthorshipGate } = await import(`${HERE}/../scripts/page-authorship.mjs`);
  const root = await appRoot({
    'industry/final-app-definition.json': CONTRACT,
    ...Object.fromEntries(VIEW_IDS.map(id => [`client/src/pages/views/${id}.tsx`, wrapped(id)])),
  });
  const result = await pageAuthorshipGate(root);
  assert.equal(result.status, 'fail');
  assert.match(JSON.stringify(result.problems), /one renderer behind many pages/u);
  assert.match(JSON.stringify(result.problems), /6 of 6 Views mount/u);
});

test('composing the shipped library on every page is not the same defect', async () => {
  const { pageAuthorshipGate } = await import(`${HERE}/../scripts/page-authorship.mjs`);
  // Six pages that each mount `EntityForm`, `Card` and `Button` and each read their own
  // records. This is what the brief asks for and it has to stay quiet.
  const authoredPage = id => `import { EntityForm } from '@/components/structures';
import { Card } from '@/components/ui/card';
import { useRecords } from '@/business';
export default function View() {
  const { data: rows = [] } = useRecords('BanquetOrder');
  return (
    <section>
      <h1>${id} 台账</h1>
      <Card><ul>{rows.map(row => <li key={row.id}>{row.field4}</li>)}</ul></Card>
      <EntityForm entity="BanquetOrder" />
    </section>
  );
}
`;
  const root = await appRoot({
    'industry/final-app-definition.json': CONTRACT,
    ...Object.fromEntries(VIEW_IDS.map(id => [`client/src/pages/views/${id}.tsx`, authoredPage(id)])),
  });
  assert.equal((await pageAuthorshipGate(root)).status, 'pass');
});

test('the authorship gate refuses field names rendered as copy', async () => {
  const { pageAuthorshipGate } = await import(`${HERE}/../scripts/page-authorship.mjs`);
  // The span that answered the field scan on all fifty-nine pages.
  const page = `import { useRecords } from '@/business';
export default function View() {
  const { data: rows = [] } = useRecords('BanquetOrder');
  return (
    <section>
      <h1>宴会订单管理</h1>
      <span className="sr-only">id tenantId status field4 field5 field6</span>
      <ul>{rows.map(row => <li key={row.id}>{row.field4}</li>)}</ul>
    </section>
  );
}
`;
  const root = await appRoot({
    'industry/final-app-definition.json': CONTRACT,
    'client/src/pages/views/banquet-order.tsx': page,
  });
  const result = await pageAuthorshipGate(root);
  assert.equal(result.status, 'fail');
  assert.match(JSON.stringify(result.problems), /field names typed into the page as copy/u);

  // Real copy that happens to be three words stays out, whatever the field names are.
  const honest = page.replace(/<span className="sr-only">[^<]*<\/span>/u, '<p>本月已签约宴会</p>');
  const clean = await appRoot({
    'industry/final-app-definition.json': CONTRACT,
    'client/src/pages/views/banquet-order.tsx': honest,
  });
  assert.equal((await pageAuthorshipGate(clean)).status, 'pass');
});

// `scaffold` installs the dependencies; `installComponents` runs before that install and
// probes `node_modules` to say whether they are there. On a first scaffold the probe
// necessarily found nothing, so the payload carried `dependencies: installed` from the
// installer and "Rerun `forge scaffold`... rather than installing them by hand" from the
// probe. A run followed the sentence and lost twelve minutes to two `npm install` calls
// that both hit the harness shell limit.
test('the scaffold result does not tell a run to reinstall what it just installed', async () => {
  const { installComponents } = await import(`${HERE}/../scripts/install-components.mjs`);
  const source = await (await import('node:fs/promises'))
    .readFile(path.join(HERE, '../scripts/stages.mjs'), 'utf8');
  assert.equal(typeof installComponents, 'function');
  // The reconciliation sits after the install and before the result is returned.
  const install = source.indexOf('await installDependencies(appRoot)');
  const reconcile = source.indexOf("installed.dependencies = 'installed'");
  const returned = source.indexOf('    installed,\n    dependencies,');
  assert.ok(install > 0 && reconcile > install, 'the advice is reconciled after the install');
  assert.ok(returned > reconcile, 'and before the scaffold result is returned');
  assert.doesNotMatch(
    source.slice(reconcile, returned),
    /Rerun `forge scaffold <root>` rather than installing them by hand/u,
    'the stale sentence is gone from the installed path',
  );
});

// `derive --force` → `scaffold` (RUN_IN_PROGRESS) → `scaffold --restart` is a chain that
// ends with the whole app moved aside. A recorded run typed the first command to add
// queries to the contract, got `status: ok`, and discovered the other two afterwards —
// then hand-copied the shell, the stylesheet and the pages back, and needed a second pass
// for `industry/fixture-plan.json`, which nothing had named.
test('a restart names every file it costs, not only the pages', async () => {
  const { authoredWork, interruptedRunRecovery, setPartialRunAside } =
    await import(`${HERE}/../scripts/stages.mjs`);
  const root = await appRoot({
    'generated-app/industry/final-app-definition.json': CONTRACT,
    'generated-app/industry/fixture-plan.json': {
      mode: 'ai-authored-data',
      entities: [{ entity: 'BanquetOrder', mode: 'initial-data', records: [{ id: 'bo-1', field4: 'x' }] }],
    },
    'generated-app/client/src/App.tsx': 'export default function App() { return null; }\n',
    'generated-app/client/src/index.css': '.ops-shell { display: grid; }\n',
    'generated-app/client/src/pages/NotFound.tsx': 'export default function NotFound() { return null; }\n',
    'generated-app/client/src/pages/OperationsView.tsx': 'export default function Ops() { return null; }\n',
    'generated-app/client/src/pages/views/banquet-order.tsx': 'export default function V() { return <section />; }\n',
    'generated-app/client/src/pages/views/placeholder.tsx': '<div data-forge-placeholder />\n',
  });
  const appDir = path.join(root, 'generated-app');

  const restore = await authoredWork(appDir);
  const paths = restore.map(item => item.path);
  assert.ok(paths.includes('client/src/pages/views/banquet-order.tsx'), 'the authored page');
  assert.ok(paths.includes('client/src/pages/OperationsView.tsx'), 'the shared part it imports');
  assert.ok(paths.includes('client/src/App.tsx'), 'the shell');
  assert.ok(paths.includes('client/src/index.css'), 'the design');
  assert.ok(paths.includes('industry/fixture-plan.json'), 'the records — the one the run lost');
  assert.ok(!paths.includes('client/src/pages/NotFound.tsx'), "the scaffold's own page stays out");
  assert.ok(!paths.some(file => file.includes('placeholder')), 'a placeholder is not authored work');

  // A fresh scaffold has authored nothing: every page is a placeholder and the plan it
  // wrote carries no records. Naming App.tsx and index.css there told a run that
  // `--force` on an untouched scaffold would cost it three files.
  const fresh = await appRoot({
    'generated-app/industry/final-app-definition.json': CONTRACT,
    'generated-app/industry/fixture-plan.json': {
      mode: 'ai-authored-data',
      entities: [{ entity: 'BanquetOrder', mode: 'pending', records: [] }],
      pendingEntityNames: ['BanquetOrder'],
    },
    'generated-app/client/src/App.tsx': 'export default function App() { return null; }\n',
    'generated-app/client/src/index.css': '.ops-shell { display: grid; }\n',
    'generated-app/client/src/pages/NotFound.tsx': 'export default function NotFound() { return null; }\n',
    'generated-app/client/src/pages/views/banquet-order.tsx': '<div data-forge-placeholder />\n',
  });
  assert.deepEqual(await authoredWork(path.join(fresh, 'generated-app')), []);

  // The recovery offers the same list before anything moves.
  const recovery = await interruptedRunRecovery(root, appDir);
  assert.deepEqual(recovery.restore.map(item => item.path).sort(), paths.sort());
  assert.match(recovery.WARNING, /not only the pages/u);

  // And the restart repeats it against the directory it moved things to.
  const moved = await setPartialRunAside(root);
  assert.match(moved.movedTo, /generated-app\.interrupted-1$/u);
  assert.deepEqual(moved.restore.map(item => item.path).sort(), paths.sort());
  assert.match(moved.RESTORE, /fixtures <root> --apply/u);
});

test('derive refuses a scaffolded root by naming what --force would cost', async () => {
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const root = await appRoot({
    'generated-app/industry/final-app-definition.json': CONTRACT,
    'generated-app/industry/fixture-plan.json': {
      mode: 'ai-authored-data',
      entities: [{ entity: 'BanquetOrder', mode: 'initial-data', records: [{ id: 'bo-1', field4: 'x' }] }],
    },
    'generated-app/client/src/index.css': '.ops-shell { display: grid; }\n',
    'generated-app/client/src/pages/views/banquet-order.tsx': 'export default function V() { return <section />; }\n',
  });
  const failed = await promisify(execFile)(
    process.execPath,
    [path.join(HERE, '../forge.mjs'), 'derive', root],
    { input: '{}' },
  ).then(() => null, error => error);
  assert.ok(failed, 'deriving over a scaffolded root is refused');
  const said = `${failed.stdout ?? ''}${failed.stderr ?? ''}`;
  assert.match(said, /DERIVE_AFTER_SCAFFOLD/u);
  assert.match(said, /RUN_IN_PROGRESS/u, 'the chain --force starts is named');
  assert.match(said, /scaffold --restart/u, 'and where it ends');
  assert.match(said, /fixture-plan\.json/u, 'and a file it would cost');
});

// `--restart` moves the app aside before preflight runs, and preflight can block. The
// blocked payload carried no trace of the move, so the run was left with no
// `generated-app`, its work in `generated-app.interrupted-1`, and a message about
// requirement gaps that never mentioned either. Found by running the packaged pipeline,
// not by a unit test — which is why this one asserts on the source of every exit.
test('every scaffold exit after --restart says where the app went', async () => {
  const source = await (await import('node:fs/promises'))
    .readFile(path.join(HERE, '../scripts/stages.mjs'), 'utf8');
  const start = source.indexOf("const restarted = flag?.('restart')");
  assert.ok(start > 0, 'the restart still happens inside scaffold');
  const end = source.indexOf('\n}\n', source.indexOf("status: 'ok',", start));
  const body = source.slice(start, end);
  const exits = [...body.matchAll(/^\s*(?:if \([^)]*\) )?return (?!withRestart|\{\s*sectioned)([^;\n]*)/gmu)]
    .map(match => match[1].trim())
    .filter(returned => returned !== '' && !returned.startsWith('//'));
  // Everything that leaves scaffold after the move is either wrapped or the ok payload,
  // which spreads `restarted` itself.
  for (const returned of exits) {
    assert.ok(
      returned.startsWith('{'),
      `an unwrapped early return after --restart: return ${returned}`,
    );
  }
  assert.match(body, /\.\.\.\(restarted \? \{ restarted \} : \{\}\)/u, 'the ok payload carries it');
  assert.ok((body.match(/withRestart\(/gu) ?? []).length >= 2, 'and the blocked ones are wrapped');
});
