import assert from 'node:assert/strict';
import test from 'node:test';

import {
  resolveExecutionProfile,
  resolveVisualAuthority,
  visualAuthorityIsModel,
} from '../packages/shared/scripts/execution-profile.mjs';

// Who decides how the product looks. Every visual gate that dictated appearance --
// the theme-token palette, the component a region must render, the topology the pack
// declared, the slice cap -- keys off this one value, so a run cannot end up with
// half the constraints lifted.

test('a new app gets model authority without asking for it', () => {
  const profile = resolveExecutionProfile({ prompt: '' });
  assert.equal(profile.visualAuthority, 'model');
  assert.equal(visualAuthorityIsModel(profile), true);
});

test('an app can hand the look back to the contract', () => {
  assert.equal(resolveVisualAuthority({ visualAuthority: 'contract' }), 'contract');
  assert.equal(visualAuthorityIsModel({ visualAuthority: 'contract' }), false);
});

test('a missing or unknown value is model authority, not a crash', () => {
  assert.equal(resolveVisualAuthority(undefined), 'model');
  assert.equal(resolveVisualAuthority({}), 'model');
  assert.equal(resolveVisualAuthority({ visualAuthority: 'whatever' }), 'model');
  // A profile written before this field existed reads as model authority too.
  assert.equal(visualAuthorityIsModel({ schemaVersion: 2, level: 'standard' }), true);
});

test('the environment overrides a stored profile', () => {
  const previous = process.env.DAJGO_VISUAL_AUTHORITY;
  try {
    process.env.DAJGO_VISUAL_AUTHORITY = 'contract';
    assert.equal(resolveVisualAuthority({ visualAuthority: 'model' }), 'contract');
    process.env.DAJGO_VISUAL_AUTHORITY = 'nonsense';
    assert.equal(resolveVisualAuthority({ visualAuthority: 'contract' }), 'model',
      'an unreadable override falls back to the default rather than to the stored value');
  } finally {
    if (previous === undefined) delete process.env.DAJGO_VISUAL_AUTHORITY;
    else process.env.DAJGO_VISUAL_AUTHORITY = previous;
  }
});
