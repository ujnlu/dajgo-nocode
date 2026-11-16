import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

import { unresolvedLoadingIn } from '../scripts/loading-resolution.mjs';

// The page this gate exists for, reduced to the shape it fails on. A delivered
// product's report route rendered this and nothing else, at every reload: the URL
// carried the 报告编号 the reader is given, and the only branch the page had was the one it
// draws while the record is on its way.
const PERMANENT = `
import { useParams } from 'wouter';
import { useRecord } from '@/business';

export default function ReportDetail() {
  const { id } = useParams<{ id: string }>();
  const { data: report } = useRecord('DueDiligenceReport', id);
  if (!report) return <div className="py-24 text-center">正在加载尽调报告...</div>;
  return <article>{String(report.values.reportNo)}</article>;
}
`;

test('a page whose only answer to a missing record is its loading state fails', () => {
  const [problem] = unresolvedLoadingIn(PERMANENT, 'client/src/pages/report-detail.tsx');
  assert.ok(problem, 'the shape is reported');
  assert.equal(problem.check, 'loading with no absence branch');
  assert.equal(problem.file, 'client/src/pages/report-detail.tsx');
  assert.match(problem.problem, /useRecord/u);
  assert.equal(problem.line, 8, 'the line the waiting state is drawn on');
});

test('the third answer, however it is drawn, clears the gate', () => {
  const cleared = [
    ['notFound from the hook', PERMANENT.replace(
      'const { data: report } =',
      'const { data: report, notFound } =',
    ).replace('if (!report)', 'if (notFound) return <NotFoundScreen />;\n  if (!report)')],
    ['copy that says so', PERMANENT.replace(
      'return <article>',
      'if (!report) return <p>未找到该报告</p>;\n  return <article>',
    )],
    ['an empty state marker', PERMANENT.replace(
      'return <article>',
      'if (!report) return <div data-empty-state="report" />;\n  return <article>',
    )],
    ['a redirect', PERMANENT.replace(
      'return <article>',
      'if (!report) return <Redirect to="/reports" />;\n  return <article>',
    )],
  ];
  for (const [why, source] of cleared) {
    assert.deepEqual(unresolvedLoadingIn(source, 'page.tsx'), [], why);
  }
});

test('it stays quiet on the pages that cannot hang this way', () => {
  const listPage = `
    import { useRecords } from '@/business';
    export default function Dishes() {
      const { data, isLoading } = useRecords('Dish', {});
      if (isLoading) return <Skeleton className="h-40" />;
      return <table>{data?.map(record => <tr key={record.id} />)}</table>;
    }
  `;
  assert.deepEqual(unresolvedLoadingIn(listPage, 'dishes.tsx'), [],
    'a list read always settles: nothing about it depends on the URL');

  const noWait = `
    import { useRecord } from '@/business';
    export default function Panel({ id }) {
      const { data } = useRecord('Dish', id);
      return data ? <dl>{String(data.values.name)}</dl> : null;
    }
  `;
  assert.deepEqual(unresolvedLoadingIn(noWait, 'panel.tsx'), [],
    'a page that draws no waiting state is not waiting forever');

  const commented = PERMANENT.replace(
    'if (!report) return <div className="py-24 text-center">正在加载尽调报告...</div>;',
    '// if (!report) return <div>正在加载尽调报告...</div>;\n  if (!report) return <p>未找到</p>;',
  );
  assert.deepEqual(unresolvedLoadingIn(commented, 'page.tsx'), [],
    'a commented-out branch is not a branch');
});

// The other half of the same failure, one layer down: the URL carries what the reader
// was given, and what the reader is given is the identity field, never a `randomUUID()`.
test('the record read resolves an id or the entity identity, and refuses a tie', async () => {
  const source = await readFile(
    new URL(
      '../../shared/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts',
      import.meta.url,
    ),
    'utf8',
  );
  const lookup = /function readByIdentity\([\s\S]*?\n\}\n/u.exec(source)?.[0] ?? '';
  assert.match(lookup, /entity\.primaryField/u, 'the identity is the declared primary field');
  assert.match(
    lookup,
    /matched\.length === 1 \? matched\[0\] : undefined/u,
    'two records under one identity is not an identity, and picking one would make the page '
      + 'depend on insertion order',
  );
  assert.match(
    source,
    /const record = read\(entityName, id\) \?\? readByIdentity\(entity, id\);/u,
    'the stored id still answers first',
  );
});

test('useRecord hands back the third state instead of pending on nothing', async () => {
  const source = await readFile(
    new URL('../templates/web-db-user/client/src/business/records.ts', import.meta.url),
    'utf8',
  );
  const hook = /export function useRecord\([\s\S]*?\n\}\n/u.exec(source)?.[0] ?? '';
  assert.match(hook, /notFound: absent && !query\.isFetching/u);
  assert.match(
    hook,
    /isPending: Boolean\(id\) && query\.isPending/u,
    'react-query calls a disabled query pending, so a route that arrived without an id used to '
      + 'read as loading for the life of the page',
  );
  assert.match(
    hook,
    /error\.data\?\.code !== 'NOT_FOUND'/u,
    'an absent record is an answer, not a request to retry three times',
  );
});

// The list half of the same bug, measured on a real generated app rather than reasoned
// about: an entry rail read `relationEntity` off a field that had none yet, called
// `useRecords('')` on every render, and `manusDomain.list` -- which declares `entity`
// non-empty server-side -- answered every one of those with a 400
// (`too_small: expected string to have >=1 characters`), failing every route the rail
// sat on. `useRecord` (singular) already guarded its own query the same way for the
// same reason; `useRecords` (plural, `list`) never had the guard at all.
test('useRecords refuses to query on an empty entity, and does not spin forever doing it', async () => {
  const source = await readFile(
    new URL('../templates/web-db-user/client/src/business/records.ts', import.meta.url),
    'utf8',
  );
  const hook = /export function useRecords\([\s\S]*?\n\}\n/u.exec(source)?.[0] ?? '';
  assert.match(
    hook,
    /enabled: entity\.length > 0/u,
    'an empty entity name is a 400 from the domain API, not "a list of nothing"',
  );
  assert.match(
    hook,
    /isPending: entity\.length > 0 && query\.isPending/u,
    'a disabled query never resolves on its own -- without this override a page reading '
      + '`if (isPending) return <Loading />` over a permanently-empty entity spins forever',
  );
  assert.match(hook, /isLoading: entity\.length > 0 && query\.isLoading/u);
});
