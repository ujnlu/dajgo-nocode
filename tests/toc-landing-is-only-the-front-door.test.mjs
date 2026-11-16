// A consumer product draws its landing page on the View `/` opens on — and on no other.
//
// `ViewRenderer`'s Dashboard branch used to read `AUDIENCE === 'toc'` and nothing else, so
// *every* Dashboard-kind View in a consumer product rendered `ToCLandingView`. Consumer
// products routinely carry a back-office Dashboard beside their storefront, and each one
// became a second copy of the homepage.
//
// Measured on a generated coffee roastery (toc/toc-storefront, 18 views). `/ops-overview`
// — 运营总览, an operations overview whose navigation entry is granted to `admin` and to
// nobody else — rendered:
//
//   heading 青屿咖啡烘焙工坊     (the brand, not the page)
//   subtitle 访客：浏览品牌故事…  (the *visitor's* role description)
//   a 立即咨询 call to action    (a sales enquiry, on an internal ops screen)
//   the same product card grid as `/home`, merely centred instead of left-aligned
//
// An admin opening their overview got the marketing site. Nothing failed: the route
// resolved, the page painted, every static gate passed, and the two routes' screenshots
// were impossible to tell apart. After the fix the same route heads 运营总览 and carries
// 订单 13 / 咖啡豆 3 (在售 2, 售罄 1) / 到店预约 0 with an explicit empty state.
//
// The rule is imported rather than restated, because the defect was precisely that two
// places disagreed about which View is the front door.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { liveCode } from '../packages/nocode/scripts/capability-coverage.mjs';
import { frontDoorView } from '../packages/nocode/scripts/render-app.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RENDERER = readFileSync(
  path.join(REPO, 'packages/nocode/template-fragment/view-renderer/ViewRenderer.tsx'), 'utf8');
const RENDER_APP = readFileSync(path.join(REPO, 'packages/nocode/scripts/render-app.mjs'), 'utf8');

const contract = {
  views: [
    { id: 'home', path: '/home' },
    { id: 'ops-overview', path: '/ops-overview' },
    { id: 'bean-catalog', path: '/bean-catalog' },
  ],
};

test('the front door is the View the pack calls primary', () => {
  assert.equal(frontDoorView(contract, { 'ops-overview': 'primary' })?.id, 'ops-overview');
});

test('with no primary declared it is the first View, which is what `/` redirects to', () => {
  // The coffee run's shape: the pack declared no `viewPresentation`, so `viewRoles` was
  // empty and `/` redirected to `/home` — the first View. `LANDING_VIEW_ID` has to land on
  // that same View or the redirect and the landing disagree again.
  assert.equal(frontDoorView(contract, {})?.id, 'home');
  assert.equal(frontDoorView(contract, {})?.path, '/home');
});

test('a primary that prompt-scope pruning removed does not become the front door', () => {
  // `appTsx` must redirect `/` to a route that exists; a landing keyed off a pruned View
  // would be a landing nothing renders.
  assert.equal(frontDoorView(contract, { 'store-locator': 'primary' })?.id, 'home');
});

test('an empty contract has no front door rather than a fabricated one', () => {
  assert.equal(frontDoorView({}, {}), null);
  assert.equal(frontDoorView({ views: [] }, {}), null);
});

test('the renderer gates the consumer landing on that View, not on the audience alone', () => {
  // Two facts, and the link between them — rather than one window of text.
  //
  // This used to slice from `case 'Dashboard':` and look for the condition spelled out
  // inside the branch. The condition was then hoisted to a `const` above the `switch`,
  // which changed no behaviour whatsoever, and the test went red: it had been asserting
  // where the expression sits, not what the renderer decides. So: find whatever the
  // condition is *bound* to, insist it requires both halves, and then insist the Dashboard
  // branch chooses `ToCLandingView` on that same binding. Rename the constant or move it
  // and the assertion follows it. Drop either half of the condition, or reach
  // `ToCLandingView` without going through it, and it fails.
  //
  // The binding is read from the raw source because it names the audience `'toc'` and
  // `liveCode` blanks string *bodies*; the branch and the failure case are read from the
  // blanked source, because those are the assertions a comment could otherwise satisfy —
  // and the comments right there describe the very defect this guards.
  const binding = /const\s+(\w+)\s*=\s*AUDIENCE === 'toc'\s*&&\s*view\.id === LANDING_VIEW_ID/u
    .exec(RENDERER);
  assert.ok(binding, 'the front-door condition must require both the audience and that View');
  // Sliced from the raw source and blanked afterwards, in that order: `liveCode` empties
  // `case 'Dashboard':` to `case '':` too, and a case label and its `return` cannot come
  // apart the way a hoisted `const` can.
  const branch = liveCode(RENDERER.slice(RENDERER.indexOf("case 'Dashboard':")));
  assert.match(branch, new RegExp(`\\b${binding[1]}\\s*\\?\\s*<ToCLandingView\\b`, 'u'),
    `the Dashboard branch must reach ToCLandingView through \`${binding[1]}\``);
  assert.match(RENDERER, /import \{[^}]*LANDING_VIEW_ID[^}]*\} from '\.\/view-registry'/u);
  // The failure case: audience alone reaching ToCLandingView, wherever it is written.
  assert.doesNotMatch(liveCode(RENDERER), /AUDIENCE === '[^']*'\s*\?\s*<ToCLandingView/u);
});

test('the id is baked into the registry from the same rule the redirect uses', () => {
  // One definition, read twice. Two call sites that each *computed* the front door is how
  // the redirect and the landing came apart in the first place.
  //
  // Read the call the emitted line makes, then *follow* it, rather than pinning the
  // callee's name. This assertion has now gone red three times for changes that were not
  // the defect — the one-line form hoisted into a binding, a third argument, and now a
  // wrapper: `landingSurfaceId` narrows the front door to a metric-less Dashboard and
  // returns `null` otherwise, and it reaches `frontDoorView` to do it. A landing that is
  // *narrower* than the front door is a decision this test has no opinion about; a landing
  // that computes its own front door is the whole reason it exists.
  const emitted = /export const LANDING_VIEW_ID[^`]*\$\{JSON\.stringify\((\w+)\(/u.exec(RENDER_APP);
  assert.ok(emitted, 'LANDING_VIEW_ID has to be baked in from a call, not written by hand');
  if (emitted[1] !== 'frontDoorView') {
    const wrapper = new RegExp(`function ${emitted[1]}\\([\\s\\S]*?\\n\\}`, 'u').exec(RENDER_APP);
    assert.ok(wrapper, `${emitted[1]} has to be defined in this file for the rule to be followed`);
    assert.match(wrapper[0], /frontDoorView\(/u,
      `${emitted[1]} must read the same front door the redirect does, not compute its own`);
  }
  // The redirect reads the front door, however the reading is spelled. This pinned the
  // one-line form `frontDoorView(contract, viewRoles)?.path` and broke the moment the
  // front door was also needed by name — `synthesizeLanding` now asks what *kind* it is,
  // so the call was hoisted into a binding and the same fact is read twice from it. That
  // is the thing the test is for; the number of lines it takes is not.
  // Matched on the *binding*, not on the argument list. This assertion has now gone red
  // twice for changes that were not the defect: first when the one-line form was hoisted
  // into a binding, then when `frontDoorView` grew a third argument (`kinds`). What it
  // exists to catch is the redirect computing its own front door -- `views[0]` -- and the
  // call's arity has nothing to do with that.
  // Followed from the redirect *back* to the rule, rather than from the first
  // `frontDoorView(` in the file forward. The direction is the fix: `landingSurfaceId`
  // now binds a `const front = frontDoorView(...)` of its own, higher up in the file, and
  // `.match()` returns the first hit — so this was checking the landing's binding against
  // the redirect's name and calling the disagreement a defect. `firstPath` is what the
  // redirect actually reads, so start there.
  const firstPath = /const firstPath = ([^;]+);/u.exec(RENDER_APP);
  assert.ok(firstPath, 'the redirect must derive a path to redirect to');
  const viaBinding = /^(\w+)\?\.path/u.exec(firstPath[1].trim());
  if (viaBinding) {
    assert.match(RENDER_APP, new RegExp(`const ${viaBinding[1]} = frontDoorView\\(`, 'u'),
      'and from a binding assigned by frontDoorView, not from a second computation of it');
  } else {
    assert.match(firstPath[1], /frontDoorView\(/u,
      'the redirect must derive its path from frontDoorView, not from views[0]');
  }
  assert.equal(
    (RENDER_APP.match(/viewRoles\[view\.id\] === 'primary'/gu) ?? []).length, 1,
    'the primary-view rule should exist in exactly one place',
  );
});
