// The identity handle forge falls back to, and the validator that used to refuse it.
//
// `--review` wrote `industry/planning-response.json` and `--apply --reviewed` rejected it
// with the reviewer having edited nothing: `MemorialTribute[0] sets \`id\`, which
// MemorialTribute does not declare`. Both files are this skill's. The generator writes the
// entry's `identityField`, forge's `fixtureIdentityField` returns the literal `id` when no
// declared field can name a record, and `reviewProblems` checked every key against the
// contract without knowing that one of them is a handle rather than a column.
//
// Measured cost of the disagreement: the run abandoned the review path, ran plain
// `--apply`, and shipped `追忆记忆1号 / 待补充` — the placeholder values a review exists to
// replace — then repaired them by hand after the fixtures gate failed on four empty
// columns.
//
// The two assertions are the two halves of the coupling, so neither side can drift alone.
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { assetPaths } from '../scripts/lib/assets.mjs';

test('the identity handle forge falls back to is the one a reviewed plan may carry', async () => {
  // Half one: forge's fallback is `id` and nothing else. Read from forge rather than
  // restated here — a change to that function has to break this test, not slip past it.
  const { scripts } = await assetPaths();
  const { fixtureIdentityField } = await import(
    path.join(scripts, 'generation-governance.mjs'));
  // `MemorialTribute`'s own shape: a relation, a closed option set, a timestamp. Nothing
  // here can name a record, which is what sends `fixtureIdentityField` to its last resort.
  const tribute = {
    name: 'MemorialTribute',
    primaryField: 'kind',
    fields: [
      { name: 'deceased', type: 'relation', relationEntity: 'MemorialDeceased', required: true },
      { name: 'kind', type: 'select', required: true, options: ['献烛', '鲜花'] },
      { name: 'submittedAt', type: 'createdTime' },
    ],
  };
  assert.equal(fixtureIdentityField(tribute), 'id');

  // Half two: a plan carrying exactly that handle passes review validation untouched.
  const { reviewProblems } = await import('../scripts/fixtures.mjs');
  const contract = { entities: [
    { name: 'MemorialDeceased', fields: [{ name: 'fullName', type: 'text', required: true }] },
    tribute,
  ] };
  const request = { entities: [
    { entity: 'MemorialDeceased', identityField: 'fullName', modeRequired: 'initial-data' },
    { entity: 'MemorialTribute', identityField: 'id', modeRequired: 'initial-data' },
  ] };
  const plan = records => ({ fixtures: { entities: [
    { entity: 'MemorialDeceased', identityField: 'fullName',
      records: [{ fullName: '若昂·巴蒂斯塔' }, { fullName: '玛丽亚·索萨' }] },
    { entity: 'MemorialTribute', identityField: 'id', records },
  ] } });

  assert.deepEqual(reviewProblems(plan([
    { id: '献烛与鲜花1号', deceased: '若昂·巴蒂斯塔', kind: '献烛' },
    { id: '献烛与鲜花2号', deceased: '玛丽亚·索萨', kind: '鲜花' },
  ]), request, contract), []);

  // And the exemption is the handle, not a hole. An undeclared column beside it is still
  // refused, a second undeclared identity name is still refused, and the handle still has
  // to be unique — those are the three ways letting `id` through could have gone wrong.
  const problemsFor = records => reviewProblems(plan(records), request, contract).join(' | ');
  assert.match(problemsFor([
    { id: '献烛与鲜花1号', deceased: '若昂·巴蒂斯塔', kind: '献烛', mood: '安静' },
  ]), /sets `mood`, which MemorialTribute does not declare/u);
  assert.match(problemsFor([
    { handle: '献烛与鲜花1号', deceased: '若昂·巴蒂斯塔', kind: '献烛' },
  ]), /sets `handle`, which MemorialTribute does not declare/u);
  assert.match(problemsFor([
    { id: '同一个', deceased: '若昂·巴蒂斯塔', kind: '献烛' },
    { id: '同一个', deceased: '玛丽亚·索萨', kind: '鲜花' },
  ]), /repeats the identity/u);
});
