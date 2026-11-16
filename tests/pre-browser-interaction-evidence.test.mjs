import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyPreBrowserInteractionContract } from '../packages/shared/scripts/mutation-wiring.mjs';

const APP = {
  actions: [{ type: 'create' }, { type: 'update' }],
  views: [{ type: 'EntityDetail' }, { type: 'EntityList' }],
};

// Recorded end-to-end run: the interaction gate threw on a search-binding violation,
// so this gate received no evidence and reported that no source calls
// manusDomain.create.useMutation — while four authored slices did.
test('a gate with no evidence reports that, instead of inventing missing wiring', () => {
  for (const evidence of [undefined, null]) {
    const result = verifyPreBrowserInteractionContract(APP, evidence);
    assert.equal(result.status, 'not-evaluated');
    assert.match(result.reason, /interaction integrity/u);
  }
});

test('real evidence still fails on the wiring it actually lacks', () => {
  assert.throws(
    () =>
      verifyPreBrowserInteractionContract(APP, {
        mutationWiring: { create: true, update: false, detail: true },
        mutationWiringByEntity: {},
      }),
    error => {
      assert.match(error.message, /^PRE_BROWSER_INTERACTION_GAP:/u);
      assert.match(error.message, /missing update interaction wiring/u);
      assert.doesNotMatch(error.message, /missing create interaction wiring/u);
      assert.doesNotMatch(error.message, /missing detail interaction wiring/u);
      return true;
    },
  );
});

test('complete evidence passes', () => {
  const result = verifyPreBrowserInteractionContract(APP, {
    mutationWiring: { create: true, update: true, transition: true, detail: true },
    mutationWiringByEntity: {},
  });

  assert.notEqual(result?.status, 'not-evaluated');
});
