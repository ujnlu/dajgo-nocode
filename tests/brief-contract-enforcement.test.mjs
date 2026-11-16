import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

// Meta-rule. Three bugs this session had the same shape: a contract the brief
// delivered that no gate ever read. requiredAdoptions named a component for nine
// Views, the model honored one, and nothing noticed until release. A field can only
// be trusted as far as something checks it, so every field the brief ships is
// registered here with who checks it — and an unregistered field fails this test
// rather than waiting for a failure in the field to reveal it.

const SCRIPTS = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../packages/shared/scripts',
);

// Fields whose only job is to describe the batch back to the reader. They assert
// nothing about the product, so there is nothing to verify.
const DESCRIPTIVE = new Set([
  'schemaVersion',
  'briefMode',
  'phase',
  'audience',
  'app',
  'batch',
  // An affordance, not a claim about the product: it tells the batch what it may
  // ask for. There is no product state a gate could hold it to.
  'componentExpansion',
  // The installed catalogue, so the batch knows what it may import. A slice that
  // reaches for none of it is composing from native markup, which is a legitimate
  // answer when nothing indexed expresses the structure a View needs.
  'baseUiApi',
]);

// enforcedBy: the symbol a verification path reads to hold the product to the
// field. unenforceable: stated with the reason, so the brief never claims a
// mechanical consequence that does not exist.
const REGISTRY = {
  executionContract: {
    unenforceable:
      'the workflow cannot observe model reads or writes; enforcement would need a harness hook',
  },
  views: { enforcedBy: 'verifyImplementationCoverage', file: 'verify-generated-app.mjs' },
  entities: { enforcedBy: 'verifyImplementationCoverage', file: 'verify-generated-app.mjs' },
  relationships: { enforcedBy: 'verifyDomainPlan', file: 'domain-plan.mjs' },
  actions: { enforcedBy: 'verifyPreBrowserInteractionContract', file: 'verify-generated-app.mjs' },
  stateMachines: { enforcedBy: 'verifyDomainPlan', file: 'domain-plan.mjs' },
  roles: { enforcedBy: 'verifyDomainPlan', file: 'domain-plan.mjs' },
  pageFamilies: { enforcedBy: 'verifyFamilySource', file: 'generation-governance.mjs' },
  componentIntegration: {
    enforcedBy: 'verifyComponentIntegration',
    file: 'component-integration.mjs',
  },
  componentApi: { enforcedBy: 'verifyComponentAdoption', file: 'component-adoption.mjs' },
  componentBindingShapes: {
    unenforceable:
      'the type of a prop is held by the generated app\'s own typecheck, not by a template gate; what the brief owes the batch is that the type is present at all, which tests/inherited-binding-shapes.test.mjs asserts',
  },
  runtimeApi: { enforcedBy: 'entityMutationGaps', file: 'mutation-wiring.mjs' },
  moduleInventory: { enforcedBy: 'MODULE_INVENTORY_INVALID', file: 'manus-app-workflow.mjs' },
  requiredAdoptions: {
    enforcedBy: 'assertRequiredAdoptionsRendered',
    file: 'manus-app-workflow.mjs',
  },
  firstWriteChecklist: {
    unenforceable:
      'requiredSourceTokens decides whether a batch counts as already written, and preserveSourceTokens is advice to a later batch; neither is a gate that fails a product',
  },
  authorableChrome: { enforcedBy: 'assertThemeTokensUsed', file: 'manus-app-workflow.mjs' },
  visualContract: { enforcedBy: 'evidenceComplete', file: 'sync-visual-adoption.mjs' },
  visualRefinementContract: {
    enforcedBy: 'VISUAL_REFINEMENT_REQUIRED',
    file: 'manus-app-workflow.mjs',
  },
};

async function briefFieldNames() {
  const source = await readFile(path.join(SCRIPTS, 'manus-app-workflow.mjs'), 'utf8');
  const start = source.indexOf('const implementationBrief = {');
  assert.notEqual(start, -1, 'implementationBrief literal moved; update this test');
  const body = source.slice(start, source.indexOf('\n  };', start));
  // Shorthand properties count too: firstWriteChecklist ships as `name,` and a
  // colon-only pattern would silently exempt exactly the fields most likely to be
  // added in a hurry.
  return [...body.matchAll(/^ {4}([a-zA-Z][a-zA-Z0-9]*)\s*[,:]/gmu)].map(match => match[1]);
}

test('every brief field is registered as enforced, unenforceable, or descriptive', async () => {
  const unregistered = (await briefFieldNames()).filter(
    field => !DESCRIPTIVE.has(field) && !REGISTRY[field],
  );

  assert.deepEqual(
    unregistered,
    [],
    `these brief fields ship to the model with no recorded verifier: ${unregistered.join(', ')}. Add a gate, or register it as descriptive or unenforceable with the reason.`,
  );
});

test('every registered verifier still exists in the file that claims it', async () => {
  const missing = [];
  for (const [field, entry] of Object.entries(REGISTRY)) {
    if (!entry.enforcedBy) continue;
    const source = await readFile(path.join(SCRIPTS, entry.file), 'utf8');
    if (!source.includes(entry.enforcedBy)) missing.push(`${field} -> ${entry.enforcedBy}`);
  }

  assert.deepEqual(missing, [], `verifier removed or renamed: ${missing.join(', ')}`);
});

test('a field registered as unenforceable states why', () => {
  for (const [field, entry] of Object.entries(REGISTRY)) {
    if (entry.enforcedBy) continue;
    assert.ok(
      typeof entry.unenforceable === 'string' && entry.unenforceable.length >= 20,
      `${field} is unenforceable without a concrete reason`,
    );
  }
});

test('the brief never claims an unaudited boundary is machine-enforced', async () => {
  const source = await readFile(path.join(SCRIPTS, 'manus-app-workflow.mjs'), 'utf8');

  assert.doesNotMatch(source, /undeclared read fails the batch/u);
  assert.match(source, /exact-allowlist-unaudited/u);
});

// The brief is now delivered as parts. A field with a verifier but no part reaches
// nobody; a field with a part but no verifier is unchecked. Both halves must hold.
test('every brief field the model receives is also assigned to a read part', async () => {
  const { BRIEF_PARTS } = await import('../packages/shared/scripts/manus-app-workflow.mjs');
  const partitioned = new Set(BRIEF_PARTS.flatMap(part => part.keys));
  const unpartitioned = (await briefFieldNames()).filter(field => !partitioned.has(field));

  assert.deepEqual(
    unpartitioned,
    [],
    `these brief fields are never written to a part, so the batch never reads them: ${unpartitioned.join(', ')}`,
  );
});
