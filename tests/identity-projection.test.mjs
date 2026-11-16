import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// Presented identity projection (SOURCES.md): a user-pasted run reported
// `missing-active-role-projection:admin,content_manager` on both viewports while
// the role switcher rendered fine — the compiled shell emitted
// `data-active-role={actor.data?.role}`, and React drops an attribute whose value
// is undefined, so an unresolved actor query left no projection in the DOM at all.

const read = relative =>
  readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '..', relative),
    'utf8',
  );

const compiler = read('packages/shared/scripts/compile-contract-app.mjs');
const collector = read('packages/shared/scripts/browser-qa-collector.mjs');
const PRESENTED_IDENTITY = "actor.data?.role ?? app.roles[0]?.id ?? ''";

test('the shell projects exactly the identity its role switcher presents', () => {
  const switcherValues = [...compiler.matchAll(/data-role-switcher="true"[^\n]*?value=\{([^}]*)\}/gu)]
    .map(match => match[1].trim());
  assert.ok(switcherValues.length >= 1, 'the compiler still emits a role switcher');
  for (const value of switcherValues) {
    assert.equal(
      value,
      PRESENTED_IDENTITY,
      'the switcher presents a fallback identity, so the projection must use the same expression',
    );
  }
});

test('every emitted projection comes from the one shared expression', () => {
  const emitted = [...compiler.matchAll(/data-active-role=\{([^}]*)\}/gu)].map(match =>
    match[1].trim(),
  );
  assert.deepEqual(
    emitted,
    [PRESENTED_IDENTITY],
    'the only literal projection in the compiler is the shared constant',
  );
  assert.equal(
    compiler.match(/ACTIVE_ROLE_PROJECTION/gu).length,
    4,
    'one definition plus the three shells that render it',
  );
  assert.doesNotMatch(
    compiler,
    /data-active-role=\{actor\.data\?\.role\}/u,
    'a bare actor.data?.role renders no attribute while the query is unresolved',
  );
});

test('the audit this satisfies still treats an absent or empty role as missing', () => {
  assert.match(
    collector,
    /const activeRole = document\.querySelector\('\[data-active-role\]'\)/u,
    'the audit reads the projection by attribute presence',
  );
  assert.match(
    collector,
    /if \(!activeRole\) identityFailures\.push\(`missing-active-role-projection/u,
    'an empty projection fails the same way an absent one does',
  );
});

test('a role switcher inside marked collapsed navigation is reachable, not missing', () => {
  assert.match(
    collector,
    /const reachableCollapsedSwitcher = !visibleSwitcher/u,
    'the rendered snapshot distinguishes hidden-behind-navigation from absent',
  );
  assert.match(
    collector,
    /document\.querySelectorAll\('\[data-navigation-toggle="true"\]'\)/u,
    'only the documented navigation control can make a collapsed switcher reachable',
  );
  assert.match(
    collector,
    /if \(!visibleSwitcher && !reachableCollapsedSwitcher\) identityFailures\.push/u,
    'an absent switcher still fails even when collapsed navigation is supported',
  );
});
