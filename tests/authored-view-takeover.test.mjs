import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { assertRequiredAdoptionsRendered } from '../packages/shared/scripts/manus-app-workflow.mjs';
import { authoredViewTakeover } from '../packages/shared/scripts/component-integration.mjs';

// SKILL.md ends its composition rule with "build from native markup where it does not
// [fit] -- a slice that reaches for none of it is a legitimate answer rather than a
// defect", and the brief tells the batch it may render a declared column as
// <dt data-field-name>. ADOPTION_NOT_RENDERED refused both, and the escape it named --
// record a replacement -- is refused by sameSurfaceType for every View whose type
// names the built-in: EntityList, EntityDetail, GalleryView, EntityForm. The standard
// surfaces were locked to one component's markup.

const SLICE = 'client/src/pages/families/family-photos.tsx';
const ADOPTION = {
  viewId: 'portal-photos',
  viewType: 'GalleryView',
  implementationPath: SLICE,
  component: 'GalleryView',
  importStatement: 'import { GalleryView } from "@/manus-business-components/core/GalleryView";',
  bindings: { primaryField: 'submitterName', fields: ['submitterName', 'image'] },
};
const BRIEF = { requiredAdoptions: [ADOPTION] };

const TAKEOVER = `import { trpc } from '@/lib/trpc';
export default function Photos() {
  const list = trpc.manusDomain.list.useQuery({ entity: 'MemorialPhoto' });
  return (
    <section data-view-id="portal-photos">
      {(list.data ?? []).map(row => (
        <figure key={row.id} data-record-id={row.id}>
          <img data-field-name="image" data-field-value={row.image} src={row.image} alt="" />
          <figcaption>
            <dt data-field-name="submitterName" />
            <dd data-field-value={row.submitterName}>{row.submitterName}</dd>
          </figcaption>
        </figure>
      ))}
    </section>
  );
}
`;

async function appRootWith(source) {
  const root = await mkdtemp(path.join(tmpdir(), 'takeover-'));
  await mkdir(path.join(root, path.dirname(SLICE)), { recursive: true });
  await writeFile(path.join(root, SLICE), source);
  return root;
}

test('a slice may build the View itself instead of rendering the mapped component', async () => {
  const root = await appRootWith(TAKEOVER);
  try {
    assert.deepEqual(await assertRequiredAdoptionsRendered(root, BRIEF), { checked: 1 });
    assert.doesNotMatch(TAKEOVER, /manus-business-components/u, 'no component is imported at all');
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

test('a half-taken View names the fields it never marked', async () => {
  const root = await appRootWith(TAKEOVER.replace(/<img data-field-name="image"[^/]*\/>/u, '<img src={row.image} alt="" />'));
  try {
    await assert.rejects(
      () => assertRequiredAdoptionsRendered(root, BRIEF),
      error => {
        assert.match(error.message, /^ADOPTION_NOT_RENDERED:/u);
        assert.match(error.message, /never marks image/u);
        assert.match(error.message, /or render GalleryView instead/u, 'both routes stay open');
        return true;
      },
    );
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

// The takeover is a business surface or it is decoration; the binding is what tells
// them apart, so markup with no route to the server is still a defect.
test('markup with no domain runtime call is not a takeover', async () => {
  const decorative = `export default function Photos() {
  return (
    <section data-view-id="portal-photos">
      <dt data-field-name="submitterName" /><dd data-field-value="Ana" />
      <img data-field-name="image" data-field-value="/a.jpg" src="/a.jpg" alt="" />
    </section>
  );
}
`;
  const root = await appRootWith(decorative);
  try {
    assert.deepEqual(authoredViewTakeover(decorative, ADOPTION), {
      taken: false,
      bound: false,
      missing: [],
    });
    await assert.rejects(() => assertRequiredAdoptionsRendered(root, BRIEF), /ADOPTION_NOT_RENDERED/u);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

test('a takeover outside the View region is not a takeover', () => {
  const outside = TAKEOVER.replace('data-view-id="portal-photos"', 'data-region="photos"');
  assert.equal(authoredViewTakeover(outside, ADOPTION).taken, false);
});

// Left unpromoted, a taken-over View fails verifyComponentIntegration as "decision is
// pending" with nothing the batch can do about it.
test('an authored takeover is a final integration decision, not a pending one', async () => {
  const integration = await readFile(
    new URL('../packages/shared/scripts/component-integration.mjs', import.meta.url),
    'utf8',
  );

  assert.match(integration, /FINAL_STATUSES = new Set\(\['reuse', 'adapt', 'replace', 'authored'\]\)/u);
  assert.match(integration, /counts = \{ reuse: 0, adapt: 0, replace: 0, authored: 0 \}/u);
  assert.match(integration, /status: 'authored'/u);
});
