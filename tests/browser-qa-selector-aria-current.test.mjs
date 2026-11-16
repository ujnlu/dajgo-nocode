import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

// A real generated app's month-picker chips (`onClick={() => setPickedPeriod(...)}`,
// `aria-current={... ? 'true' : undefined}`, its selected look carried entirely by
// arbitrary-value Tailwind classes like `border-[var(--primary)]`) are exactly the
// shape `inspectResultSelectors` exists to verify -- a row of controls that should
// change some visible result when clicked -- and read as never selected at all,
// because neither the discovery predicate (`selected`, decides `group.selectedIndex`)
// nor the verification predicate (`becameSelected`, decides whether a click actually
// worked) checked `aria-current`, only `aria-selected`/`aria-pressed`/`data-state`/
// `data-selected`/a literal "active"/"current"/"selected" class-name substring. A
// correctly-built, standards-compliant control -- `aria-current` is the ARIA authority
// for "current item in a set of related items" -- read as broken by a classifier that
// never looked at the one attribute it actually used.

const collector = await readFile(
  new URL('../packages/shared/scripts/browser-qa-collector.mjs', import.meta.url),
  'utf8',
);

function evalPredicate(source) {
  // eslint-disable-next-line no-new-func -- the predicate is a plain arrow function
  // reading only getAttribute/className off `element`; a mock object exercises it
  // exactly as the browser-context page.evaluate() call would.
  return new Function(`return (${source});`)();
}

function mockElement({ ariaCurrent = null, className = '' } = {}) {
  return {
    getAttribute: name => (name === 'aria-current' ? ariaCurrent : null),
    className,
  };
}

test('the selector-group discovery predicate recognises aria-current', () => {
  const source = /const selected = element => [\s\S]*?;\n/u.exec(collector)?.[0]?.replace(/;\n$/u, '') ?? '';
  assert.notEqual(source, '', 'the predicate is still one readable statement');
  const selected = evalPredicate(source.replace(/^const selected = /u, ''));

  assert.equal(selected(mockElement({ ariaCurrent: 'true' })), true, 'aria-current="true"');
  assert.equal(selected(mockElement({ ariaCurrent: 'page' })), true, 'a role-scoped value is still current');
  assert.equal(selected(mockElement({ ariaCurrent: 'false' })), false, '"false" means not current');
  assert.equal(selected(mockElement()), false, 'no marker at all is not selected');
  // The exact real shape: no aria-selected/pressed/state/data-selected, a className of
  // arbitrary-value Tailwind utilities that contain none of the keyword substrings.
  assert.equal(
    selected(mockElement({
      ariaCurrent: 'true',
      className: 'border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_10%,var(--card))] font-semibold text-[var(--primary)]',
    })),
    true,
    'the real button shape from the measured run',
  );
});

test('the selector-group verification predicate agrees with discovery', () => {
  const source = /const becameSelected = await evaluateAttachedLocator\(option, element => [\s\S]*?\)\);/u
    .exec(collector)?.[0] ?? '';
  assert.notEqual(source, '', 'the predicate is still one readable statement');
  // The extracted body is missing its own closing paren -- `\)\);` at the end of
  // `source` consumes both the `.test(...)`'s close and `evaluateAttachedLocator(...)`'s,
  // and only the latter belongs to the call rather than to the arrow function itself.
  const inner = /element => ([\s\S]*?)\)\);/u.exec(source)?.[1] ?? '';
  const becameSelected = evalPredicate(`element => ${inner})`);

  assert.equal(becameSelected(mockElement({ ariaCurrent: 'true' })), true);
  assert.equal(becameSelected(mockElement({ ariaCurrent: 'false' })), false);

  // The two predicates read the same set of attributes in the same order, so a chip the
  // discovery pass calls selected can never fail verification for a reason discovery
  // itself would not also have raised.
  const discoverySource = /const selected = element => [\s\S]*?;\n/u.exec(collector)?.[0]?.replace(/;\n$/u, '') ?? '';
  const attributesRead = pattern => [...pattern.matchAll(/getAttribute\('([a-z-]+)'\)/gu)].map(m => m[1]);
  assert.deepEqual(attributesRead(discoverySource), attributesRead(source));
});
