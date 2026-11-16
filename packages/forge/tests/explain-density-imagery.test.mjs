// A recorded round chased the "design carries to every page" density finding by adding a
// full-bleed `h-36 object-cover` photo band to every `MemorialDeceased` card. The finding's
// own `fix` text said "the image field the entity already declares -- is on the page
// instead of one click away" and stopped there, saying nothing about how -- so a portrait
// crammed into a short wide strip cropped every face off at the mouth, satisfying the
// density number while violating the pack's own `imagery.treatment` line
// ("keep its ratio; never draw a stand-in...") that was sitting in the same `forge/brief.md`
// the whole finding was chasing density from. This pins that the fix text now points back
// at that rule, so a future run chasing the same finding is reminded of it at the moment it
// matters instead of only once at the top of the brief.

import assert from 'node:assert/strict';
import test from 'node:test';

import { explain } from '../scripts/explain.mjs';

test('the density-carries-to-every-page fix reminds a run to keep the image field\'s ratio', () => {
  const result = explain('3 View(s) carry less than 55% of what photo-management carries');
  assert.equal(result.status, 'ok');
  assert.equal(result.topic, 'design-carries-to-every-page');
  assert.match(result.fix, /imagery\.treatment/u);
  assert.match(result.fix, /forge\/brief\.md/u);
  assert.match(result.fix, /crop/iu);
});
