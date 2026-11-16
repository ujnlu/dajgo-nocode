import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

// The validator's per-entity mode verdict, computed where the mode is chosen instead of
// discovered one `--apply` round at a time.
//
// The request's prose said "empty-state is for the entity that holds what a visitor
// submits; the plan validator refuses initial-data for those outright". A recorded
// memorial run read that as written, set MemorialPhoto, MemorialMemory, MemorialComment
// and MemorialTribute to empty-state — all four are visitor-submitted — and `--apply`
// returned all four as "publicly readable directory entity requires initial records".
// The prose and the validator answered the same question in opposite directions, and
// the answer was computable before the response was written.

const scripts = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts');
const packDefinition = async packId => {
  const { assetPaths } = await import('../scripts/lib/assets.mjs');
  const { readFile } = await import('node:fs/promises');
  const { packs } = await assetPaths();
  return JSON.parse(await readFile(path.join(packs, packId, 'app-definition.json'), 'utf8'));
};

test('the constraint names the mode the validator will accept, and never disagrees with it', async () => {
  const { assetPaths } = await import('../scripts/lib/assets.mjs');
  const { scripts: upstreamScripts } = await assetPaths();
  const { fixtureModeConstraint, validateFixturePlan, createFixturePlan } =
    await import(path.join(upstreamScripts, 'generation-governance.mjs'));
  const definition = await packDefinition('toc/digital-memorial-portal');
  const byName = new Map(definition.app.entities.map(entity => [entity.name, entity]));

  // The four the recorded run flipped: visitor-submitted, publicly readable, listed.
  for (const name of ['MemorialPhoto', 'MemorialMemory', 'MemorialComment', 'MemorialTribute']) {
    const constraint = fixtureModeConstraint(definition, byName.get(name));
    assert.equal(constraint?.mode, 'initial-data', `${name} is seeded by the provider`);
    assert.ok(constraint.why.length > 0, `${name} says why`);
  }

  // The mirror, which is the actual guarantee: for every entity the constraint
  // pins, the validator refuses the opposite mode. The two read the same predicates
  // in the same order, and this is the assertion that keeps them from drifting apart.
  const plan = createFixturePlan(definition);
  const constrained = plan.entities
    .map(entry => ({ entry, constraint: fixtureModeConstraint(definition, byName.get(entry.entity)) }))
    .filter(({ constraint }) => constraint !== null);
  assert.ok(constrained.length > 0, 'the memorial pack pins at least one entity');
  const flipped = {
    ...plan,
    mode: 'ai-authored-data',
    entities: plan.entities.map(entry => {
      const constraint = fixtureModeConstraint(definition, byName.get(entry.entity));
      if (!constraint) return { ...entry, mode: 'empty-state', reason: 'unconstrained' };
      return constraint.mode === 'initial-data'
        ? { ...entry, mode: 'empty-state', reason: 'flipped against the constraint' }
        : { ...entry, mode: 'initial-data', records: [] };
    }),
  };
  const problems = await (async () => {
    try {
      validateFixturePlan(flipped, definition);
      return [];
    } catch (error) {
      return error.problems ?? [String(error.message)];
    }
  })();
  for (const { entry, constraint } of constrained) {
    assert.ok(
      problems.some(problem => problem.startsWith(entry.entity)
        || problem.includes(` ${entry.entity} `)),
      `${entry.entity} flipped to the mode the constraint refuses (${constraint.mode} required) `
        + `and the validator said nothing: ${JSON.stringify(problems)}`,
    );
  }
});

test('the request prints the verdict beside each pending entity', async () => {
  const { fixtureRequest } = await import(path.join(scripts, 'fixtures.mjs'));
  const { mkdir, writeFile } = await import('node:fs/promises');
  const { mkdtemp } = await import('node:fs/promises');
  const definition = await packDefinition('toc/digital-memorial-portal');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-mode-constraint-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify(definition));

  const request = await fixtureRequest(root);
  const photo = (request.entities ?? []).find(entry => entry.entity === 'MemorialPhoto');
  assert.ok(photo, `MemorialPhoto is pending: ${JSON.stringify(request.entities?.map(e => e.entity))}`);
  assert.equal(photo.modeRequired, 'initial-data');
  assert.ok(photo.modeWhy.length > 0);
  // And the rule the run over-generalised now defers to the per-entity verdict instead
  // of promising a refusal the validator answers the other way.
  const rule = request.rules.find(text => /modeRequired/u.test(text));
  assert.ok(rule, 'the mode rule names the per-entity verdict');
  assert.doesNotMatch(rule, /refuses `initial-data` for those outright/u);
});
