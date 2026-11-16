import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { normalizedFixtureResponse } from '../packages/shared/scripts/bootstrap-selection.mjs';
import { unformattedLocaleFields } from '../packages/shared/scripts/generation-locale.mjs';
import { materializeAuthoredFamilySlices } from '../packages/shared/scripts/manus-app-workflow.mjs';

// One screenshot of a generated municipal memorial portal, three defects. A tribute
// card read `蜡烛-state-3`, a timestamp read `2026-08-20T06:35:00-04:00`, and the
// operator destinations sat in the same row a public visitor reads.

const TRIBUTE = {
  name: 'MemorialTribute',
  primaryField: 'kind',
  fields: [
    { name: 'kind', label: '悼念方式', type: 'select', options: ['蜡烛', '鲜花'] },
    { name: 'status', label: '状态', type: 'status', options: ['pending', 'published', 'archived'] },
    { name: 'offeredAt', label: '时间', type: 'datetime' },
  ],
};

// `MemorialTribute.primaryField` is `kind`, whose declared options are exactly two, and
// the fixture rule wants one record per declared state -- three of them. Cloning the
// first record and suffixing its identity produced `蜡烛-state-3`: a value outside the
// field's own option set, printed to the visitor as the tribute's label.
test('a closed-value identity is never fabricated to make records distinct', () => {
  const app = {
    brief: {
      fixtures: {
        status: 'pending',
        pendingEntities: [{
          entity: 'MemorialTribute',
          identityField: 'kind',
          stateField: 'status',
          expectedStates: ['pending', 'published', 'archived'],
        }],
      },
    },
  };
  const authored = {
    entities: [{
      entity: 'MemorialTribute',
      mode: 'initial-data',
      records: [{ kind: '蜡烛', status: 'pending', offeredAt: '2026-08-20T06:35:00-04:00' }],
    }],
  };
  const { entities } = normalizedFixtureResponse(app, authored, { app: { entities: [TRIBUTE] } });
  const records = entities.find(entity => entity.entity === 'MemorialTribute').records;

  assert.equal(records.length, 3, 'one record per declared state');
  const declared = new Set(['蜡烛', '鲜花']);
  for (const record of records) {
    assert.ok(declared.has(record.kind), `${record.kind} is not a declared option of kind`);
  }
  assert.deepEqual(records.map(record => record.status), ['pending', 'published', 'archived'],
    'the state field is what makes the records distinct');
});

// The compiled runtime defines and exports formatBusinessValue in every app, so asking
// whether any source matched a formatter answered yes catalogue-wide and this gate never
// fired on the surface that printed the raw timestamp.
test('the locale gate reads the surface that renders the value, not the library', () => {
  const app = {
    entities: [TRIBUTE],
    views: [{ id: 'tribute-wall', type: 'EntityList', entity: 'MemorialTribute', columns: ['kind', 'offeredAt'] }],
  };
  const library = {
    relativePath: 'client/src/pages/home-runtime.ts',
    source: 'export function formatBusinessValue(fieldType: string | undefined, value: unknown) { return String(value); }\nexport type BusinessRecord = { values: Record<string, unknown> };',
  };
  const rawSurface = {
    relativePath: 'client/src/pages/families/tribute-wall.tsx',
    source: 'const rows = records.map(record => <span>{String(record.values.offeredAt)}</span>);',
  };
  assert.deepEqual(
    unformattedLocaleFields(app, [library, rawSurface]),
    ['MemorialTribute.offeredAt (datetime)'],
    'the library defining the helper is not a surface that uses it',
  );

  const formattedSurface = {
    relativePath: 'client/src/pages/families/tribute-wall.tsx',
    source: "const rows = records.map(record => <span>{new Intl.DateTimeFormat('zh-CN').format(new Date(String(record.values.offeredAt)))}</span>);",
  };
  assert.deepEqual(unformattedLocaleFields(app, [library, formattedSurface]), []);
});

// Ten public destinations and six admin-only ones arrived as one undifferentiated list,
// so no batch could tell 蜡烛与鲜花墙 from 逝者管理.
test('the shell hands over which role may reach each destination', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'nav-roles-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({
    app: {
      name: '数字纪念馆',
      locale: 'zh-CN',
      audience: 'toc',
      roles: [{ id: 'visitor', label: '公众访客' }, { id: 'admin', label: '管理员' }],
      views: [
        { id: 'tribute-wall', type: 'EntityList', entity: 'MemorialTribute' },
        { id: 'deceased-admin', type: 'EntityList', entity: 'MemorialTribute' },
      ],
      navigation: [
        { view: 'tribute-wall', label: '蜡烛与鲜花墙', roles: ['visitor', 'admin'] },
        { view: 'deceased-admin', label: '逝者管理', roles: ['admin'] },
      ],
      entities: [TRIBUTE],
    },
  }));
  await materializeAuthoredFamilySlices(root, {
    authoring: 'ai-authored',
    families: [
      { id: 'family-wall', implementationPath: 'client/src/pages/families/family-wall.tsx' },
      { id: 'family-admin', implementationPath: 'client/src/pages/families/family-admin.tsx' },
    ],
    assignments: [
      { viewId: 'tribute-wall', familyId: 'family-wall' },
      { viewId: 'deceased-admin', familyId: 'family-admin' },
    ],
  });
  const shell = await readFile(path.join(root, 'client/src/pages/Home.tsx'), 'utf8');
  try {
    assert.match(shell, /"roles": \[\s*"visitor",\s*"admin"\s*\]/u);
    assert.match(shell, /"roles": \[\s*"admin"\s*\]/u);
    assert.match(shell, /project NAVIGATION by the active role/u);
    assert.match(shell, /must not sit in the row a visitor reads/u);
    assert.match(shell, /format declared date, datetime and currency values for zh-CN/u);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});
