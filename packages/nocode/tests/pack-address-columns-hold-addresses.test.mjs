import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { allPacks, sharedFile } from './paths.mjs';
import { forgeRoot } from '../scripts/lib/assets.mjs';

// The declaration-time gate already exists; what was missing was a caller over the corpus.
//
// `unresolvableWorkflowValues` reads the *declared* type of the column a step writes and
// refuses a value that cannot be an address under any reading. It has always answered
// correctly on this input, and `derive-precheck.mjs` runs it on every authored payload
// before scaffolding. What nothing did was ask the question of the packs this skill ships:
// the one test that walked them asserted the single authored defect *stay* present, on the
// grounds that 「a corpus-content fix is a separate job」. So a pack could declare a bare
// record id in an `image` column, ship, and be found in a browser as a broken picture --
// which is what a delivered memorial portal did on every record created through its form.
//
// Read from the column's declared type via the gate itself: no field-name allow-list here
// and none in the gate, so `qrCodeUrl`, `photoUrl` or a column named in any language are
// judged by `type: image | url | file | video` alone.
async function gate() {
  // The forge module lives beside the corpus, and `forgeRoot()` is the resolver the
  // commands themselves use -- it answers both the repository layout and the installed
  // one, where these files sit under `vendor/dajgo-forge/`.
  const module = path.join(await forgeRoot(), 'scripts', 'contract-defects.mjs');
  return (await import(module)).unresolvableWorkflowValues;
}

test('no pack this skill ships stamps a non-address into an address column', async () => {
  const unresolvableWorkflowValues = await gate();
  const packs = await allPacks();
  assert.ok(packs.length > 300, `expected the whole corpus, walked ${packs.length}`);
  const findings = packs.flatMap(app => unresolvableWorkflowValues({ app })
    .map(problem => `${app.pack}: ${problem}`));
  assert.deepEqual(
    findings, [],
    'a pack writes a value its own column declaration cannot hold. The browser finds this '
    + 'as a broken image; the declaration said so all along:\n' + findings.join('\n'),
  );
});

test('the authored pack source agrees with the summary built from it', async () => {
  // The summaries are derived, so a source fixed and a summary left behind is the same
  // defect wearing the shape of a stale build artefact -- and `precompute.mjs` names this
  // exact drift ("the memorial packs were rewritten and their derived indexes were never
  // rebuilt"). Both halves are read, because the renderer reads the summary and an author
  // reads the source.
  const unresolvableWorkflowValues = await gate();
  const source = JSON.parse(await readFile(
    await sharedFile('IndustryPacks', 'toc', 'digital-memorial-portal', 'app-definition.json'),
    'utf8',
  ));
  assert.deepEqual(unresolvableWorkflowValues(source), []);
});

test('an address column stamped with a template that builds a whole address is accepted', async () => {
  // The positive half, so the assertions above cannot be satisfied by a gate that stopped
  // answering. Same declared shapes as a pack: an `image` column, a template, a slug.
  const unresolvableWorkflowValues = await gate();
  const app = {
    entities: [{
      name: 'Memorial',
      primaryField: 'fullName',
      fields: [
        { name: 'fullName', label: '全名', type: 'text' },
        { name: 'slug', label: '链接标识', type: 'text' },
        { name: 'code', label: '二维码', type: 'image' },
      ],
    }],
    workflows: [{
      id: 'wf',
      trigger: { type: 'record_created', entity: 'Memorial', phase: 'after_save' },
      steps: [{
        id: 's',
        type: 'update_record',
        values: {
          slug: '{{ $record.fullName | slug }}',
          code: 'https://api.qrserver.com/v1/create-qr-code/?data='
            + '{{ $app.publicUrl | urlencode }}%2Fmemorial%2F{{ $record.fullName | slug | urlencode }}',
        },
      }],
    }],
  };
  assert.deepEqual(unresolvableWorkflowValues({ app }), []);
  // And the negative, on the same shapes: a bare id in that column is still refused, so a
  // green corpus above means the corpus is clean rather than the gate being asleep.
  const bare = structuredClone(app);
  bare.workflows[0].steps[0].values.code = '$record.id';
  assert.equal(unresolvableWorkflowValues({ app: bare }).length, 1);
});
