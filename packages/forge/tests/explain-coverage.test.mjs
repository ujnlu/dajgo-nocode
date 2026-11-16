// `forge explain` is only as good as its topic list, and the list has so far grown
// reactively -- one topic per real transcript that happened to paste a failure nothing
// covered. That means gaps sit undiscovered until a live run hits one and burns a
// dozen tool calls reading the enforcer's own source instead (see SKILL.md's "Nor
// this Skill's own scripts/"). This test finds them the other way: it reads every
// check-producing script for the `category-slug` identifiers it can actually emit
// (the `${x}:some-category:${y}` convention used throughout browser-qa-collector.mjs
// and its neighbours) and asserts `explain()` resolves each one to a real topic --
// before a user ever pastes the transcript that would have found it by hand.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { explain } from '../scripts/explain.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const skillRoot = path.resolve(here, '..');
const repoRoot = path.resolve(skillRoot, '../..');

// The same two directories explain.mjs's own `where` fields point into.
const SEARCH_ROOTS = [
  path.join(skillRoot, 'scripts'),
  path.join(repoRoot, 'packages/shared/scripts'),
];

function mjsFiles(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.mjs'))
    .map(entry => path.join(dir, entry.name));
}

// Pulls every colon-delimited, multi-word kebab-case segment out of a `.push(\`...\`)`
// template literal -- the shape every real category slug in this codebase takes
// (`status-tone-collision`, `result-did-not-change`, `missing-visible-chart`, ...).
// Single- and double-word hyphenated fragments are excluded on purpose: they catch
// far too much incidental kebab-case (CSS utility names, `aria-hidden`, date formats)
// that was never pushed as a QA category in the first place.
function extractCategorySlugs(source) {
  const slugs = new Set();
  const pushRe = /\.push\(\s*`([^`]{0,500})`/gs;
  let match;
  while ((match = pushRe.exec(source))) {
    for (const rawSegment of match[1].split(':')) {
      const segment = rawSegment.trim();
      if (segment.includes('${') || !/^[a-z][a-z-]+[a-z]$/.test(segment)) continue;
      const hyphens = (segment.match(/-/g) ?? []).length;
      if (hyphens >= 2 && segment.length <= 60) slugs.add(segment);
    }
  }
  return slugs;
}

// Slugs this test already knows explain() cannot resolve yet. Closing one of these
// is progress -- shrink the list rather than leaving it stale, so this test stays an
// honest signal of what is still missing instead of a permanent allowance. Adding to
// this list should be rare and deliberate, never a way to silence a fresh gap.
const KNOWN_GAPS = new Set([
  // Narrow-applicability checks, deliberately left uncovered until one shows up in a
  // real transcript: `missing-detail-outcome` already gets an inline probe/reads
  // explanation from `repair.mjs`'s own table whenever `repair` groups it, so the
  // marginal value of a second explanation here is low; `did-not-open-surface` only
  // fires on notification/inbox-style disclosure buttons and `input-prefix-overlap`
  // only on a styled input with a prefix icon/text -- both real, both understood, both
  // narrow enough that writing a topic before evidence of real recurrence risks the
  // exact thing this file exists to avoid: content nobody will notice is stale.
  'did-not-open-surface',
  'input-prefix-overlap',
  'missing-detail-outcome',
]);

test('every check-emitted category slug resolves through forge explain', () => {
  const allSlugs = new Set();
  for (const root of SEARCH_ROOTS) {
    for (const file of mjsFiles(root)) {
      const source = readFileSync(file, 'utf8');
      for (const slug of extractCategorySlugs(source)) allSlugs.add(slug);
    }
  }
  assert.ok(allSlugs.size > 0, 'extraction found no candidate slugs -- the pattern probably broke');

  const newlyBlocked = [];
  const noLongerGaps = [];
  for (const slug of allSlugs) {
    const blocked = explain(slug).status === 'blocked';
    if (blocked && !KNOWN_GAPS.has(slug)) newlyBlocked.push(slug);
    if (!blocked && KNOWN_GAPS.has(slug)) noLongerGaps.push(slug);
  }

  assert.deepEqual(
    newlyBlocked,
    [],
    'new category slug(s) with no forge explain topic -- add one to scripts/explain.mjs '
      + '(see the existing entries for the shape: id, triggers, title, rule, why, fix, where), '
      + 'grounded in the actual check source rather than guessed',
  );
  assert.deepEqual(
    noLongerGaps,
    [],
    'KNOWN_GAPS lists slug(s) that already resolve -- remove them from the list above',
  );
});

// A coverage sweep only proves a slug does not come back `blocked` -- it does not
// prove the topic it resolved to is the RIGHT one. `unsupported-map-provider` used
// to score a match against `preview` (a dev-server topic) purely because "provider"
// happened to be a substring `preview`'s own triggers matched against, and it read
// as `status: "ok"` the whole time -- indistinguishable from real coverage on the
// sweep above. Pin the specific slugs this actually happened to, one assertion per
// slug, so a future trigger list broad enough to shadow one of these again fails
// loudly here instead of shipping a confidently wrong answer.
test('specific category slugs resolve to the topic that actually explains them', () => {
  const pinned = {
    'unsupported-map-provider': 'map-view-interaction',
    'status-tone-collision': 'status-tone-collision',
    'result-did-not-change': 'selector-result-unchanged',
    'selection-did-not-change': 'selector-result-unchanged',
  };
  for (const [slug, expectedTopic] of Object.entries(pinned)) {
    assert.equal(
      explain(slug).topic,
      expectedTopic,
      `explain("${slug}") should resolve to "${expectedTopic}"`,
    );
  }
});
