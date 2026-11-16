import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { tmpdir } from 'node:os';

// `app.actions` is where the compiler declares an action: each entry carries an `id`,
// a `type` and the `entity` it writes. `declaredActions` read only the view and entity
// copies, and a memorial contract declares `create_memorial_deceased`,
// `update_memorial_deceased` and the three `delete_memorial_*` ids in `app.actions`
// alone — so the gate called five declared ids stray while its own `decide` text swore
// "the entity's `actions[].id` are the whole vocabulary". The recorded run believed the
// gate over the brief, swapped every marker to the capability words, met the browser
// pass reporting those differently, and swapped back: eight browser rounds at a minute
// each, spent on a vocabulary the contract had settled before page one.
test('an action declared at the app level is vocabulary, not stray', async () => {
  const { declaredActions, strayActionGate } = await import('../scripts/authored-actions.mjs');
  const { mkdtemp, mkdir, writeFile } = await import('node:fs/promises');

  const contract = {
    app: {
      views: [{ id: 'admin-photos', entity: 'MemorialPhoto', actions: ['delete'] }],
      entities: [{ name: 'MemorialPhoto' }],
      actions: [
        { id: 'delete_memorial_photo', type: 'delete', entity: 'MemorialPhoto' },
        { id: 'create_memorial_deceased', type: 'create', entity: 'MemorialDeceased' },
      ],
    },
  };
  const declared = declaredActions(contract);
  assert.ok(declared.has('delete_memorial_photo'), 'the id the delete button carries');
  assert.ok(declared.has('create_memorial_deceased'), 'an app-level id for an entity with no inline copy');

  const root = await mkdtemp(path.join(tmpdir(), 'forge-app-actions-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await mkdir(path.join(root, 'client/src/pages/views'), { recursive: true });
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify(contract));
  await writeFile(
    path.join(root, 'client/src/pages/views/admin-photos.tsx'),
    `const remove = useRemoveRecord('MemorialPhoto');
     <ActionButton action="delete_memorial_photo" onAction={() => remove(record)}>删除</ActionButton>`,
  );
  assert.equal((await strayActionGate(root)).status, 'pass');
});
