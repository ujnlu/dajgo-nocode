import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { selectorOptionIdentityDrifted } from '../packages/shared/scripts/browser-qa-collector.mjs';

const COLLECTOR = new URL('../packages/shared/scripts/browser-qa-collector.mjs', import.meta.url);

// The selector-group click loop already stops when a marker vanishes outright
// (`option.count() === 0`) -- a React re-render that rebuilds the group's DOM. What it
// did not catch: the marker surviving on a *different* option, because a virtualized or
// key-reused list kept the same DOM node attached under
// `data-manus-qa-selector-option="<id>-<index>"` after an earlier click in the same loop
// reordered or replaced the underlying records. Clicking it then acts on the wrong
// option under the right one's expected identity.
test('a surviving marker whose label changed is treated as stale, not clicked', () => {
  assert.equal(
    selectorOptionIdentityDrifted({ currentLabel: '晚餐 17:30-21:30', expectedLabel: '午餐 11:00-14:00' }),
    true,
  );
});

test('an unreadable (vanished) label is treated as stale', () => {
  assert.equal(
    selectorOptionIdentityDrifted({ currentLabel: null, expectedLabel: '午餐 11:00-14:00' }),
    true,
  );
});

test('a matching label is not stale', () => {
  assert.equal(
    selectorOptionIdentityDrifted({ currentLabel: '午餐 11:00-14:00', expectedLabel: '午餐 11:00-14:00' }),
    false,
  );
});

// Structural check that the loop actually wires the discovered label through to both
// call sites (`original` and `option`) rather than only defining the check and never
// using it.
test('both selector-group click sites pass their discovered label to the identity check', async () => {
  const source = await readFile(COLLECTOR, 'utf8');
  assert.match(source, /clickVisibleOption\(original, group\.labels\[group\.selectedIndex\]\)/u);
  assert.match(source, /clickVisibleOption\(option, group\.labels\[index\]\)/u);
});
