import assert from 'node:assert/strict';
import test from 'node:test';
import { overlayCollisionFailure } from '../packages/shared/scripts/browser-qa-collector.mjs';

// Reconstructed from a Turkish dealer-management app's real source
// (`client/src/pages/shared.tsx`): `EntityWorkspace` renders one `<Dialog>` for
// create/update and a second `<Dialog>` for a read-only record detail. Its table row
// carries `onClick={() => setDetailRecord(record)}` and an `ActionButton
// action="update"` nested inside that same row with no `stopPropagation` between them,
// so clicking "编辑" (edit) also bubbles to the row and opens the detail dialog too.
test('two dialogs open from one click is a collision', () => {
  const failure = overlayCollisionFailure({
    viewId: 'users',
    context: 'update',
    overlays: ['编辑用户管理', '全部用户'],
  });

  assert.match(failure, /^users:overlay-collision:update:2-dialogs-visible/u);
  assert.match(failure, /编辑用户管理/u);
  assert.match(failure, /全部用户/u);
  assert.match(failure, /stopPropagation/u);
});

test('one open dialog is not a collision', () => {
  assert.equal(overlayCollisionFailure({ viewId: 'users', context: 'update', overlays: ['编辑用户'] }), null);
  assert.equal(overlayCollisionFailure({ viewId: 'users', context: 'update', overlays: [] }), null);
});

// Two Dialog components can independently mount with the exact same heading text (an
// empty title, or two dialogs that both happen to read "详情"); the count of visible
// surfaces is what matters, not how many distinct headings they carry.
test('two overlays with the same heading still collide', () => {
  const failure = overlayCollisionFailure({ viewId: 'orders', context: 'create', overlays: ['', ''] });
  assert.match(failure, /^orders:overlay-collision:create:2-dialogs-visible/u);
});

// Each entry is one outermost DOM element, not a heading -- two dialogs that render
// identical text are still two dialogs, and the same edit dialog reported twice by a
// caller (which the real collector never does; it reads the DOM once) would be a
// caller bug, not something this pure function should paper over by deduplicating.
test('the same heading twice is still two dialogs, not one', () => {
  const failure = overlayCollisionFailure({ viewId: 'users', context: 'update', overlays: ['编辑用户', '编辑用户'] });
  assert.match(failure, /^users:overlay-collision:update:2-dialogs-visible/u);
});
