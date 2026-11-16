import assert from 'node:assert/strict';
import test from 'node:test';

import { packVisualDirection } from '../packages/shared/scripts/manus-app-workflow.mjs';

// The goal: an industry pack stops directing how the product looks. It keeps authoring
// business truth -- entities, actions, roles, and the rules that ride along in
// antiPatterns -- and stops shipping a page composition, a navigation topology, and a
// signature element for the model to reproduce.
const MINIMUM_CONTRACT = {
  colorTokens: [{ token: 'canvas', value: '#F4F2EC', purpose: 'Page background.' }],
  typography: [{ role: 'display', family: 'serif', rule: 'Industry character.' }],
  layoutTopology: { navigation: 'Use a quiet top navigation…', desktop: '…', mobile: '…' },
  signatureElement: '一条贯穿纪念页的悼念侧栏…',
  responsiveTransformations: ['390x844 下纪念区块改为单列。'],
  antiPatterns: ['不要把删除、审核等管理动作暴露给公众访客。'],
};

test('the pack keeps directing appearance when the contract holds authority', () => {
  const direction = packVisualDirection(MINIMUM_CONTRACT, { packDirectsAppearance: true });
  assert.deepEqual(direction, MINIMUM_CONTRACT, 'contract authority ships the pack visual system whole');
});

test('model authority drops the design the pack prescribed', () => {
  const direction = packVisualDirection(MINIMUM_CONTRACT, { packDirectsAppearance: false });
  assert.equal(direction.layoutTopology, undefined, 'the pack no longer names a navigation topology');
  assert.equal(direction.signatureElement, undefined, 'the pack no longer names a signature element');
  assert.equal(direction.responsiveTransformations, undefined, 'the pack no longer scripts the responsive story');
});

test('model authority keeps the compiled theme and the rules that are not about taste', () => {
  const direction = packVisualDirection(MINIMUM_CONTRACT, { packDirectsAppearance: false });
  assert.deepEqual(direction.colorTokens, MINIMUM_CONTRACT.colorTokens, 'the model must know its starting tokens');
  assert.deepEqual(direction.typography, MINIMUM_CONTRACT.typography);
  // "do not expose delete or moderation to public visitors" is a permission rule.
  assert.deepEqual(direction.antiPatterns, MINIMUM_CONTRACT.antiPatterns);
  assert.match(direction.themeIsAStartingPoint, /not a prescription/u);
});

test('a pack with no visual system is not an error', () => {
  assert.equal(packVisualDirection(undefined, { packDirectsAppearance: false }), null);
  assert.equal(packVisualDirection(null, { packDirectsAppearance: true }), null);
});
