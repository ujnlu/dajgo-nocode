import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { assertRequiredAdoptionsRendered } from '../packages/shared/scripts/manus-app-workflow.mjs';
import { rendersMappedComponent } from '../packages/shared/scripts/component-integration.mjs';

// requiredAdoptions named the component every View must render, but nothing checked
// it: the tokens only fed an auto-complete shortcut and the instruction prose, so a
// batch of hand-rolled markup passed and only failed at complete-release.

const SLICE = 'client/src/pages/families/family-photos.tsx';
const ADOPTION = {
  viewId: 'digital-memorial-portal-photos',
  viewType: 'GalleryView',
  implementationPath: SLICE,
  component: 'GalleryView',
  importPath: '@/manus-business-components/core/GalleryView',
  importStatement: 'import { GalleryView } from "@/manus-business-components/core/GalleryView";',
  starterJsx: '<GalleryView records={records} />',
};
const BRIEF = { requiredAdoptions: [ADOPTION] };

const ADOPTED = `import { GalleryView } from "@/manus-business-components/core/GalleryView";
export default function Photos() {
  return <section data-view-id="digital-memorial-portal-photos"><GalleryView records={photos} /></section>;
}
`;
const HAND_ROLLED = `export default function Photos() {
  return (
    <section data-view-id="digital-memorial-portal-photos" className="min-h-screen bg-[#f6f3ec]">
      {photos.map(([src, caption]) => <img key={src} src={src} alt={caption} />)}
    </section>
  );
}
`;

async function appRootWith(source) {
  const root = await mkdtemp(path.join(tmpdir(), 'dajgo-adoption-'));
  await mkdir(path.join(root, path.dirname(SLICE)), { recursive: true });
  await writeFile(path.join(root, SLICE), source);
  return root;
}

test('a slice that imports and renders its mapped component passes', async () => {
  const root = await appRootWith(ADOPTED);
  assert.deepEqual(await assertRequiredAdoptionsRendered(root, BRIEF), { checked: 1 });
});

test('hand-rolled markup fails the batch and names the import to use', async () => {
  const root = await appRootWith(HAND_ROLLED);
  await assert.rejects(
    () => assertRequiredAdoptionsRendered(root, BRIEF),
    error => {
      assert.match(error.message, /^ADOPTION_NOT_RENDERED:/u);
      assert.match(error.message, /family-photos\.tsx/u);
      assert.match(error.message, /GalleryView/u);
      assert.match(error.message, /manus-business-components\/core\/GalleryView/u);
      // The escape it used to name -- recording a replacement -- is unreachable for a
      // View whose type names the built-in, so the message names the authored route.
      assert.match(error.message, /data-field-name/u);
      return true;
    },
  );
});

test('importing without rendering is not adoption', async () => {
  const root = await appRootWith(
    `import { GalleryView } from "@/manus-business-components/core/GalleryView";
export default function Photos() {
  return <section data-view-id="digital-memorial-portal-photos"><div /></section>;
}
`,
  );
  await assert.rejects(() => assertRequiredAdoptionsRendered(root, BRIEF), /ADOPTION_NOT_RENDERED/u);
});

test('rendering outside the View region is not adoption', async () => {
  const root = await appRootWith(
    `import { GalleryView } from "@/manus-business-components/core/GalleryView";
export default function Photos() {
  return <section><GalleryView records={photos} /></section>;
}
`,
  );
  await assert.rejects(() => assertRequiredAdoptionsRendered(root, BRIEF), /ADOPTION_NOT_RENDERED/u);
});

test('a missing slice fails rather than passing vacuously', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'dajgo-adoption-'));
  await assert.rejects(() => assertRequiredAdoptionsRendered(root, BRIEF), /ADOPTION_NOT_RENDERED/u);
});

test('a batch with no required adoptions is unaffected', async () => {
  const root = await appRootWith(HAND_ROLLED);
  assert.deepEqual(await assertRequiredAdoptionsRendered(root, {}), { checked: 0 });
  assert.deepEqual(await assertRequiredAdoptionsRendered(root, { requiredAdoptions: [] }), {
    checked: 0,
  });
});

test('the batch gate accepts the same evidence finalize accepts', () => {
  assert.equal(rendersMappedComponent(ADOPTED, ADOPTION), true);
  assert.equal(rendersMappedComponent(HAND_ROLLED, ADOPTION), false);

  // Compiled shells bind the region at runtime; finalize accepts that form, so the
  // batch gate must too or compiled apps would fail a rule they already satisfy.
  const contractDriven = `import { GalleryView } from "@/manus-business-components/core/GalleryView";
const activeView = app.views.find(view => view.id === viewId);
export default function Home() {
  return <div data-view-id={activeView?.id}>{activeView.type === 'GalleryView' && <GalleryView />}</div>;
}
`;
  assert.equal(rendersMappedComponent(contractDriven, ADOPTION), true);
});
