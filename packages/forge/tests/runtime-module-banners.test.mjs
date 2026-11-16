// The boundary that only existed 8k tokens away from where it gets crossed.
//
// SKILL.md has said "do not read the runtime modules" since they were written, and a
// recorded run read `contract.ts` three times, `records.ts`, `markers.tsx`, `types.ts`,
// `entity-form.tsx`, `dialog.tsx` twice and `button.tsx` in one turn — ~1,500 lines for
// facts `forge/brief.md` had already handed it, re-billed as input on every step after.
//
// Prose at a distance is what failed, so the same sentence now sits at the top of the
// files themselves, where a run reads it in the first slice of the mistake: what this file
// is, that its whole surface is in the brief, and the command that prints that section
// alone. `contract.ts` also states its own line count, because "7,133 lines of serialized
// data" is the fact that makes the cheaper answer obvious and the one a reader cannot see
// from the top of the file.

import assert from 'node:assert/strict';
import test from 'node:test';
import { RESTORED_HEADER, renderContractModule } from '../scripts/open-shell.mjs';

test('a restored runtime module says where its public surface already is', () => {
  assert.match(RESTORED_HEADER, /do not need to read it/u);
  assert.match(RESTORED_HEADER, /What the scaffold leaves you/u);
  // The cheap answer as a runnable command, not as a description of one.
  assert.match(RESTORED_HEADER, /forge facts <root> --section/u);
  // And the half that made the reads expensive twice over.
  assert.match(RESTORED_HEADER, /every step of the/u);
  // The pruner's contract still has to survive the addition: a copy that differs from the
  // template is a copy `forge install` keeps.
  assert.match(RESTORED_HEADER, /load-bearing/u);
});

test('the generated contract states its own size and the shorter sources', () => {
  const module = renderContractModule({
    entities: [{ name: 'Property', label: '房源', primaryField: 'community', fields: [
      { name: 'community', label: '小区名称', type: 'text', required: true },
    ] }],
    views: [{ id: 'home', path: '/home', title: '首页', archetype: 'EntityList', entities: ['Property'], actions: [], regions: [] }],
    roles: [],
    stateMachines: [],
    actions: [],
    navigation: [],
  });
  // Measured off the data it just serialized, so it is this product's number rather than
  // a claim about products in general.
  const lines = module.match(/The data below is (\d+) lines/u);
  assert.ok(lines, 'the file says how long it is');
  assert.ok(Number(lines[1]) > 0);
  assert.match(module, /forge\/brief\.md.*Entities|Entities\*/su);
  assert.match(module, /entityFields/u, 'and the runtime readers that answer without a read');
  assert.match(module, /viewColumns/u);
});
