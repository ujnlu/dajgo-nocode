import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { doctor } from '../scripts/doctor.mjs';
import { forgeRoot } from '../scripts/lib/assets.mjs';

// The check that was missing when a measured install said `ready 10/10` and the first
// command of the flow died `FORGE_PROJECTIONS_MISSING: no precomputed pack bundle for
// tob/restaurant-management, toc/toc-restaurant`. Both doctors had asked whether the
// corpus was installed. Neither had asked it for a pack.
//
// Two assertions, and the second is the one that keeps the first honest: a check that
// resolves every pack is worth nothing unless an unresolvable pack is something
// `packBundle` can actually report. If that function starts throwing, or starts
// answering `{}` for an id it has never seen, this check goes green on a broken corpus
// and the next run rediscovers the 35 minutes.
test('doctor resolves every declared pack, and an absent one resolves to nothing', async () => {
  const report = await doctor({ verbose: true });
  const bundles = report.checks.find(check => check.check === 'industry pack bundles');
  assert.ok(bundles, 'doctor stopped asking the corpus for a pack');
  assert.equal(bundles.status, 'pass', bundles.detail);
  const count = Number(String(bundles.detail).match(/^(\d+) packs/u)?.[1]);
  assert.ok(count > 300, `expected the shipped corpus, the check read ${bundles.detail}`);

  const { packBundle } = await import(path.join(await forgeRoot(), 'scripts/precompute.mjs'));
  assert.equal(await packBundle('tob/a-pack-no-corpus-carries'), null,
    'an unresolvable pack has to come back falsy, or the check above can never fail');
});
