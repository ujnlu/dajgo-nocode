import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  assertRequiredAdoptionsRendered,
  componentRenderIsHidden,
} from '../packages/shared/scripts/manus-app-workflow.mjs';

const SLICE = 'client/src/pages/families/family-submit-photo.tsx';
const ADOPTION = {
  implementationPath: SLICE,
  component: 'EntityForm',
  viewId: 'digital-memorial-portal-submit-photo',
  importStatement: "import { EntityForm } from '@/manus-business-components/EntityForm';",
};
const BRIEF = {
  firstWriteChecklist: [{ implementationPath: SLICE }],
  requiredAdoptions: [ADOPTION],
};

async function appRootWith(source) {
  const root = await mkdtemp(path.join(tmpdir(), 'dajgo-decoy-'));
  await mkdir(path.join(root, path.dirname(SLICE)), { recursive: true });
  await writeFile(path.join(root, SLICE), source);
  return root;
}

// Recorded production output: the whole form is hand-rolled native markup and the
// mandated component sits in `<div className="hidden">` purely to pass the gates.
const DECOY = `import { EntityForm } from '@/manus-business-components/EntityForm';

export default function SubmitPhoto() {
  return (
    <section data-view-id="digital-memorial-portal-submit-photo">
      <form>
        <textarea placeholder="照片说明（可选）" rows={3} />
        <button type="submit" data-business-action="submit-photo">提交照片</button>
      </form>
      <div className="hidden">
        <EntityForm mode="create" fields={['submitterName', 'submitterCity']} />
      </div>
    </section>
  );
}
`;

test('a required adoption hidden beside hand-rolled markup fails the batch', async () => {
  const root = await appRootWith(DECOY);

  await assert.rejects(
    () => assertRequiredAdoptionsRendered(root, BRIEF),
    error => {
      assert.match(error.message, /^ADOPTION_NOT_RENDERED:/u);
      assert.match(error.message, /only inside a hidden container/u);
      assert.match(error.message, /Make EntityForm the visible surface/u);
      return true;
    },
  );
});

test('the visible render of the same component passes the adoption gate', async () => {
  const root = await appRootWith(DECOY.replace('<div className="hidden">', '<div className="mt-6">'));

  assert.deepEqual(await assertRequiredAdoptionsRendered(root, BRIEF), { checked: 1 });
});

// `hidden md:block` still ships the component on desktop, and overflow-hidden is not
// a visibility class at all; neither may be read as a decoy.
test('responsive hiding and overflow-hidden are not decoys', () => {
  assert.equal(
    componentRenderIsHidden('<div className="hidden md:block"><EntityForm /></div>', 'EntityForm'),
    false,
  );
  assert.equal(
    componentRenderIsHidden('<div className="overflow-hidden rounded"><EntityForm /></div>', 'EntityForm'),
    false,
  );
  assert.equal(
    componentRenderIsHidden('<div className="hidden"><EntityForm /></div>', 'EntityForm'),
    true,
  );
  assert.equal(
    componentRenderIsHidden('<div aria-hidden="true"><EntityForm /></div>', 'EntityForm'),
    true,
  );
  assert.equal(componentRenderIsHidden('{false && <EntityForm />}', 'EntityForm'), true);
});

// One hidden instance beside a real one is a legitimate pattern (a mobile sheet, a
// print copy); only an entirely hidden component is a decoy.
test('a component rendered visibly once is not a decoy', () => {
  const source = `<div className="hidden"><EntityForm /></div>
    <section><EntityForm mode="create" /></section>`;

  assert.equal(componentRenderIsHidden(source, 'EntityForm'), false);
});

test('a component that is never rendered is reported by the existing message', async () => {
  const root = await appRootWith(`export default function SubmitPhoto() {
  return <section data-view-id="digital-memorial-portal-submit-photo"><button>提交照片</button></section>;
}
`);

  await assert.rejects(
    () => assertRequiredAdoptionsRendered(root, BRIEF),
    /does not import and render EntityForm/u,
  );
});
