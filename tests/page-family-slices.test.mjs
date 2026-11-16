import assert from 'node:assert/strict';
import test from 'node:test';
import {
  APP_SHELL_PATH,
  createPageFamilyPlan,
  familyChromePath,
  familyImplementationPath,
} from '../packages/shared/scripts/page-family-plan.mjs';
import {
  attachPageFamilyPresentationRuntime,
  createCompiledPageFamilyPlan,
  createPageFamilyPresentationFiles,
} from '../packages/shared/scripts/create-vite-app.mjs';
import { planningResponseTemplate } from '../packages/shared/scripts/bootstrap-selection.mjs';

// One slice per family. Pointing every family at the shared shell capped a whole
// app at PRODUCT_SLICE_MAX_BYTES, so PRODUCT_SLICE_TOO_LARGE was the default
// outcome rather than an edge case.

const APP_DEFINITION = {
  audience: 'tob',
  app: {
    name: 'Ops',
    views: [
      { id: 'view-queue', type: 'EntityList', title: 'Queue', entity: 'Case' },
      { id: 'view-detail', type: 'EntityDetail', title: 'Detail', entity: 'Case' },
    ],
  },
};

test('each authored family gets its own product slice, never the shared shell', () => {
  const brief = {
    pageFamilies: {
      status: 'pending',
      template: {
        views: [
          { viewId: 'view-queue', viewType: 'EntityList', semanticVariant: 'queue-a' },
          { viewId: 'view-detail', viewType: 'EntityDetail', semanticVariant: 'detail-a' },
        ],
      },
    },
  };
  const families = planningResponseTemplate(brief).pageFamilies.families;
  const paths = families.map(family => family.implementationPath);

  assert.equal(paths.includes(APP_SHELL_PATH), false);
  assert.equal(new Set(paths).size, families.length);
  assert.deepEqual(paths, [
    'client/src/pages/families/family-view-queue.tsx',
    'client/src/pages/families/family-view-detail.tsx',
  ]);
});

test('the family slice path is derived from the family id', () => {
  assert.equal(
    familyImplementationPath('family-view-queue'),
    'client/src/pages/families/family-view-queue.tsx',
  );
});

test('an authored plan hands the shell to the model; a compiled plan keeps it', () => {
  const authored = createPageFamilyPlan({ appDefinition: APP_DEFINITION, audience: 'tob' });
  assert.equal(authored.authoring, 'ai-authored');

  const compiled = createCompiledPageFamilyPlan(authored, ['EntityList'], 'Ops');
  assert.equal(compiled.authoring, 'compiled');
  assert.equal(
    compiled.families.every(family => family.implementationPath !== APP_SHELL_PATH),
    true,
  );
});

// A compiled family could only pick from 2 tones x 3 densities x 2 header layouts.
// The chrome module is the authorable JSX beside the frozen business surface.
test('every compiled family gets an authorable chrome module', () => {
  const plan = {
    families: [
      {
        id: 'contract-queue-1',
        renderKey: 'family:contract-queue-1',
        implementationPath: 'client/src/views/families/contract-queue-1.ts',
        name: 'Queue',
        pageJob: 'Work the queue',
        topology: 't',
        responsiveTransformation: 'r',
        industrySignature: 's',
        reusableRegions: ['view-a'],
        semanticVariants: [],
      },
    ],
  };
  const files = createPageFamilyPresentationFiles(plan);
  const chrome = files['client/src/views/families/contract-queue-1.chrome.tsx'];

  assert.equal(familyChromePath('client/src/views/families/contract-queue-1.ts'),
    'client/src/views/families/contract-queue-1.chrome.tsx');
  assert.match(chrome, /family:contract-queue-1/u);
  assert.match(chrome, /export default function ContractQueue1Chrome/u);
  // Renders nothing visible, so the compiled product is unchanged until authored.
  assert.match(chrome, /hidden \/>/u);
  assert.doesNotMatch(chrome, /className=/u);

  const index = files['client/src/views/families/index.ts'];
  // The namespace import came with per-view takeover: the shell reads the chrome's
  // optional `surfaces` export beside its default.
  assert.match(index, /import chrome1, \* as chromeModule1 from '\.\/contract-queue-1\.chrome';/u);
  assert.match(index, /export function pageFamilyChromeForView/u);
});

test('the compiled shell mounts the chrome beside the frozen surface', () => {
  const home = `export default function Home() {
  const activeView = app.views.find(view => view.id === current);
  return (
    <main>
      <div data-active-view-surface="true" className="col-span-full grid min-w-0 w-full max-w-full gap-6 [&>*]:min-w-0 [&>*]:max-w-full">
        {renderView(activeView)}
      </div>
    </main>
  );
}`;
  const wired = attachPageFamilyPresentationRuntime(home);

  assert.match(wired, /pageFamilyChromeForView, pageFamilyForView/u);
  assert.match(wired, /const ActiveFamilyChrome = pageFamilyChromeForView\(activeView\?\.id\);/u);
  assert.match(wired, /\{ActiveFamilyChrome \? <ActiveFamilyChrome family=\{activePageFamily\} \/> : null\}/u);
  // The business surface itself is untouched apart from the family data bindings.
  assert.match(wired, /data-active-view-surface="true"/u);
});
