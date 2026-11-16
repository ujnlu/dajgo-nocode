import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  declaredColumns,
  identifyingColumn,
  projectedColumns,
  SURFACE_PROJECTION_PATH,
  surfaceProjectionProblems,
} from '../packages/shared/scripts/surface-projection.mjs';

// The root of 图2, under the shape fix. A Brazilian memorial showed visiting families
// Nome, Nascimento, Falecimento, Jazigo and Situação because its View declared five
// columns. The plot code and the operational status are true -- a cemetery has both --
// and nothing downstream could drop them: the recipe's `fields` reorders and never drops
// a declared column, browser QA fails `did not render declared field` for each, and
// unexpectedProjectionFields rejects anything the columns did not name. Even
// `factsPresentation: "none"` only moved the rows; the fields still had to appear.
const MEMORIAL = {
  id: 'memorial-directory',
  type: 'EntityList',
  titleField: 'nome',
  columns: ['nome', 'nascimento', 'falecimento', 'jazigo', 'situacao'],
};

test('no projection keeps every declared column, exactly as before', () => {
  assert.deepEqual(projectedColumns(MEMORIAL, null), declaredColumns(MEMORIAL));
  assert.deepEqual(projectedColumns(MEMORIAL, { surfaces: {} }), declaredColumns(MEMORIAL));
});

test('a surface may show fewer fields than the contract declares', () => {
  const projection = {
    surfaces: {
      'memorial-directory': {
        columns: ['nascimento', 'falecimento'],
        reason: 'A visiting family reads a life, not a plot code',
      },
    },
  };

  assert.deepEqual(projectedColumns(MEMORIAL, projection), ['nome', 'nascimento', 'falecimento']);
});

// A View that showed nothing would satisfy every field check by having no fields, and a
// record with no name is a row of supporting facts that never says what it is.
test('the field the surface is identified by survives being left out', () => {
  const projection = { surfaces: { 'memorial-directory': { columns: ['jazigo'], reason: 'x'.repeat(12) } } };

  assert.deepEqual(projectedColumns(MEMORIAL, projection), ['nome', 'jazigo']);
  assert.equal(identifyingColumn(MEMORIAL), 'nome');
});

test('a projection narrows and cannot invent', () => {
  const projection = { surfaces: { 'memorial-directory': { columns: ['inventado'] } } };

  assert.deepEqual(
    projectedColumns(MEMORIAL, projection),
    declaredColumns(MEMORIAL),
    'nothing honourable to narrow to, so the declared set stands',
  );
});

test('an empty projection is an omitted one', () => {
  assert.deepEqual(
    projectedColumns(MEMORIAL, { surfaces: { 'memorial-directory': { columns: [] } } }),
    declaredColumns(MEMORIAL),
  );
});

// A projection that cannot be honoured is a named problem rather than a silent fallback,
// or a batch never learns its decision was dropped.
test('the problems name the view, the field and what a projection may do', () => {
  const problems = surfaceProjectionProblems(
    { views: [MEMORIAL] },
    { surfaces: { 'memorial-directory': { columns: ['jazigo', 'inventado'], reason: 'no' } } },
  );

  assert.equal(problems.length, 2);
  assert.match(problems[0], /projects inventado, which its View does not declare/u);
  assert.match(problems[0], /a projection narrows the declared columns and cannot add a field/u);
  assert.match(problems[1], /needs a reason of its own/u);
});

test('projecting a view the contract never declared is a problem, not a silent no-op', () => {
  const [problem] = surfaceProjectionProblems({ views: [MEMORIAL] }, { surfaces: { ghost: { columns: ['a'] } } });

  assert.match(problem, /projects ghost, which the contract does not declare/u);
});

// Browser QA reads the narrowed set on the way in and on the way out. Narrowing only
// one of them would swap `did not render declared field` for `unexpected visible fields`.
test('both directions of the QA field check read the same narrowed set', async () => {
  const collector = await readFile(
    new URL('../packages/shared/scripts/browser-qa-collector.mjs', import.meta.url),
    'utf8',
  );

  assert.match(collector, /fieldTokens: viewFieldTokens\(view, entity, surfaceProjection\)/u);
  assert.match(collector, /fieldNames: viewFieldNames\(view, surfaceProjection\)/u);
  assert.match(collector, /function viewFieldNames\(view, projection\) \{\s*return projectedColumns\(view, projection\);/u);
  assert.match(collector, new RegExp(`readFile\\(path\\.join\\(appRoot, SURFACE_PROJECTION_PATH\\)`, 'u'));
});

test('the batch may write it, and the guidance says what it may say', async () => {
  const workflow = await readFile(
    new URL('../packages/shared/scripts/manus-app-workflow.mjs', import.meta.url),
    'utf8',
  );
  const guidance = await readFile(
    new URL('../references/interaction-integrity.md', import.meta.url),
    'utf8',
  );

  assert.match(workflow, /SURFACE_PROJECTION_PATH,\n\s*\];/u, 'a file the batch cannot write is not a decision');
  assert.equal(SURFACE_PROJECTION_PATH, 'industry/surface-projection.json');
  assert.match(guidance, /Which fields a surface foregrounds is a product decision; which fields an entity has is not/u);
  assert.match(guidance, /cannot drop the field the surface is identified by/u);
});
