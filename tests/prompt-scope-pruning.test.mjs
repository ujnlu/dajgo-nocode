import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { promptScopePruning } from '../packages/shared/scripts/prompt-scope-pruning.mjs';
import {
  createSelectionDraft,
  ensureRequirementNavigation,
} from '../packages/shared/scripts/selection-draft.mjs';

// Prompt-scope pruning (SOURCES.md): a sparse prompt keeps its mapped views
// plus the smallest coherent operating loop; pack extras stay out. Explicit
// prompt scope always wins and every anchor entity keeps a rendering view.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIBRARY_PROMPT = '做一个简单的图书借阅管理系统：管理员维护图书清单，登记借出和归还，查看逾期记录';

async function libraryInputs() {
  const contract = JSON.parse(await readFile(
    path.join(repoRoot, 'packages/shared/IndustryPacks/tob/library-circulation-archive/app-definition.json'),
    'utf8',
  ));
  const selection = createSelectionDraft({
    prompt: LIBRARY_PROMPT,
    requirementSource: 'requirements/user-prompt.md',
    resolution: {
      selectedIndustryPack: 'tob/library-circulation-archive',
      generationLocale: { locale: 'zh-CN' },
    },
    audience: 'tob',
    projectName: 'library-app',
    contract,
  });
  return {
    contract: ensureRequirementNavigation(contract, selection.requirements),
    requirements: selection.requirements,
  };
}

test('a sparse library prompt keeps its operating loop and prunes pack extras', async () => {
  const { contract, requirements } = await libraryInputs();
  const { appDefinition, record } = promptScopePruning(contract, {
    prompt: LIBRARY_PROMPT,
    requirements,
    template: 'web-db-user',
  });
  assert.equal(record.applied, true);
  assert.deepEqual(record.retainedViewIds, [
    'circulation-desk',
    'copy-inventory',
    'copy-item-management',
    'fine-ledger',
  ]);
  // Pack extras that the prompt never asked for are out.
  for (const pruned of ['acquisition-board', 'event-calendar', 'branch-management', 'library-command-center']) {
    assert.ok(record.prunedViewIds.includes(pruned), `${pruned} should be pruned`);
  }
  // Coverage guarantee: the anchored Loan entity is rendered through the
  // circulation desk even though no view has it as a primary entity.
  assert.ok(record.renderedEntities.includes('Loan'));
  // Integrity: every navigation target exists; every kept action's entity
  // is rendered.
  const viewIds = new Set(appDefinition.app.views.map(view => view.id));
  for (const item of appDefinition.app.navigation) {
    assert.ok(viewIds.has(item.view ?? item.viewId), `navigation target missing: ${item.view}`);
  }
  const rendered = new Set(record.renderedEntities);
  for (const action of appDefinition.app.actions) {
    assert.ok(rendered.has(action.entity), `action entity unrendered: ${action.id}`);
  }
});

test('requirement-anchored views are immutable under pruning', async () => {
  const { contract, requirements } = await libraryInputs();
  const anchored = requirements
    .flatMap(requirement => requirement.contractKeys ?? [])
    .filter(key => key.startsWith('view:'))
    .map(key => key.slice('view:'.length));
  assert.ok(anchored.length > 0);
  const { record } = promptScopePruning(contract, {
    prompt: LIBRARY_PROMPT,
    requirements,
    template: 'web-db-user',
  });
  for (const viewId of anchored) {
    assert.ok(record.retainedViewIds.includes(viewId), `anchor pruned: ${viewId}`);
  }
});

test('pruning declines rich prompts, anchorless prompts, and static templates', async () => {
  const { contract, requirements } = await libraryInputs();
  const richPrompt = promptScopePruning(contract, {
    prompt: 'x'.repeat(700),
    requirements,
    template: 'web-db-user',
  });
  assert.equal(richPrompt.record.applied, false);
  assert.equal(richPrompt.record.reason, 'prompt-not-sparse');

  const anchorless = promptScopePruning(contract, {
    prompt: LIBRARY_PROMPT,
    requirements: [{ text: '做点什么', contractKeys: [] }],
    template: 'web-db-user',
  });
  assert.equal(anchorless.record.applied, false);

  const staticTemplate = promptScopePruning(contract, {
    prompt: LIBRARY_PROMPT,
    requirements,
    template: 'web-static',
  });
  assert.equal(staticTemplate.record.applied, false);
  assert.equal(staticTemplate.record.reason, 'template-not-covered');
});

test('declined pruning returns the app definition unchanged', async () => {
  const { contract, requirements } = await libraryInputs();
  const declined = promptScopePruning(contract, {
    prompt: 'x'.repeat(700),
    requirements,
    template: 'web-db-user',
  });
  assert.equal(declined.appDefinition, contract);
});

test('--pack-scope keeps the whole pack: there is no request to prune against', async () => {
  // The mode a corpus sweep needs. Everything downstream of `scaffold` is built around a
  // user asking for something and the pack answering — preflight blocks on a request
  // clause the contract cannot serve, and this function keeps only what the request
  // anchored. Both are right for a delivery and have nothing to check when the pack *is*
  // the specification.
  //
  // Measured while building that sweep: four ways of expressing "this pack, as it stands"
  // were all refused, and the one that got furthest silently dropped a ToC pack's home
  // page — the single surface that pack exists to show — because no request had anchored
  // it. `packScope` is the seam, and it is off unless asked for.
  const { contract, requirements } = await libraryInputs();

  const pruned = promptScopePruning(contract, { prompt: LIBRARY_PROMPT, requirements });
  assert.equal(pruned.record.applied, true, 'the default path still prunes to the request');

  const whole = promptScopePruning(contract, {
    prompt: LIBRARY_PROMPT,
    requirements,
    packScope: true,
  });
  assert.equal(whole.record.applied, false);
  assert.equal(whole.record.reason, 'pack-scope');
  // Not merely "fewer views were dropped" — the definition must come back untouched, so
  // that what a corpus run measures is the pack itself and not a subset of it.
  assert.equal(whole.appDefinition, contract);
  assert.equal(
    whole.appDefinition.app.views.length,
    contract.app.views.length,
    'every declared View survives pack-scope',
  );
  assert.ok(
    pruned.appDefinition.app.views.length < contract.app.views.length,
    'the comparison is only meaningful if the default path really did prune this pack',
  );
});
