import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { capabilityReport } from '../scripts/verify.mjs';
import { scratchDir } from './paths.mjs';

// A hand-authored page used to be visible only to `splitWaivedGates`, which asks the same
// question of the same files — but only of files some *other* gate already complained
// about. A bespoke page that draws cleanly was invisible to every line of every report.
// Measured on a delivered ToC run: 11m30s of a 26m47s run went into page files, and
// nothing said a page had been authored.
async function appRootWith(pages) {
  const root = await scratchDir('nocode-authored-');
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await mkdir(path.join(root, 'client/src/pages/views'), { recursive: true });
  const views = Object.keys(pages).map(id => ({ id, label: id, route: `/${id}`, entity: 'Listing' }));
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({
    audience: 'toc',
    app: {
      name: 'x',
      views,
      entities: [{ name: 'Listing', label: '房源', fields: [{ name: 'title', label: '标题', type: 'text' }] }],
      roles: [{ name: 'visitor', label: '访客' }],
      defaultRole: 'visitor',
    },
  }));
  for (const [id, source] of Object.entries(pages)) {
    await writeFile(path.join(root, `client/src/pages/views/${id}.tsx`), source);
  }
  return root;
}

const passThrough = id => `import { ViewRenderer } from '@/components/structures/view-renderer';
export default function Page() {
  return <ViewRenderer viewId="${id}" />;
}
`;

const bespoke = `export default function Page() {
  return <main><section>套餐</section></main>;
}
`;

test('a hand-authored page is counted on every run, not only when another gate complains', async () => {
  const report = await capabilityReport(await appRootWith({
    listings: passThrough('listings'),
    landing: bespoke,
  }));
  assert.equal(report.status, 'warn');
  assert.deepEqual(report.authored, ['client/src/pages/views/landing.tsx'],
    'only the bespoke page is authored; the pass-through is the scaffold\'s own');
  assert.match(report.authoredCost, /1 of 2 page\(s\)/u);
  // The repair named is the one that keeps the waiver, not "write it better".
  assert.match(report.authoredCost, /forge extend|landing plan/u);
});

test('an app whose pages are all the scaffold\'s own reports no authored pages', async () => {
  const report = await capabilityReport(await appRootWith({
    listings: passThrough('listings'),
    detail: passThrough('detail'),
  }));
  assert.equal(report.authored, undefined, `nothing was authored: ${JSON.stringify(report)}`);
  assert.equal('authoredCost' in report, false);
});
