import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  businessActionContractFailures,
  businessActionContractRemedy,
} from '../packages/shared/scripts/browser-qa-collector.mjs';

// A recorded run received `business-command-missing-contract-marker:预约风险评估` four
// times and `property-list has unexpected visible fields:lotNumber,district,...` three
// times. Both name what is wrong and neither names what would be right, so the run went
// looking for the rule in the only place it exists -- this collector. It read the file
// six times and grepped it eleven more, chasing `capability:|semanticSubmit`, then
// `unexpectedProjectionFields`, then `projectedColumns`, then `SURFACE_PROJECTION_PATH`
// in a second script, and finally `rg -rn "surface-projection" references/ SKILL.md`,
// which matched nothing at all. 134k characters of the skill's own source, read to
// recover two sentences the verdict could have carried.

test('the contract-marker verdict names all three ways to satisfy it, once', () => {
  const failures = businessActionContractFailures([
    { label: '预约风险评估', capability: '', semanticSubmit: false },
    { label: '查看精选法拍房', capability: '', semanticSubmit: false },
  ]);
  assert.equal(failures.length, 2, 'the per-command verdicts are unchanged');

  const remedy = businessActionContractRemedy(failures);
  assert.equal(remedy.length, 1, 'said once above the list, not repeated per command');
  assert.match(remedy[0], /data-business-capability/u, 'the marker to add');
  assert.match(remedy[0], /@\/contract/u, 'and where its value comes from');
  assert.match(remedy[0], /type="submit"/u, 'a real submit control satisfies it too');
  assert.match(remedy[0], /data-business-utility/u, 'chrome has somewhere to go');
});

test('a run with no missing markers gets no remedy line', () => {
  assert.deepEqual(businessActionContractRemedy([]), []);
  assert.deepEqual(businessActionContractRemedy(['some other failure']), []);
});

test('the projection verdict carries the declared set it is measured against', async () => {
  const collector = await readFile(
    new URL('../packages/shared/scripts/browser-qa-collector.mjs', import.meta.url),
    'utf8',
  );
  const site = /const unexpectedFields = unexpectedProjectionFields[\s\S]*?\n        \}/.exec(collector)?.[0] ?? '';

  assert.match(site, /has unexpected visible fields/u, 'the verdict itself is unchanged');
  assert.match(
    site,
    /exact projection of its declared fields/u,
    'it has to say what rule it is applying, not only that the rule failed',
  );
  assert.match(site, /declaredProjection/u, 'and print the expected set beside the rejected one');
  assert.match(site, /none declared/u, 'an empty declaration is a fact, not a blank');
  assert.match(site, /forge extend/u, 'widening the contract is the other legal repair');
});
