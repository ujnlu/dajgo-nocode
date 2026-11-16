import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { canonicalKindFor } from '../scripts/archetype-map.mjs';
import { sharedFile } from './paths.mjs';

const { auditRoleNeedsActivation, prioritizeAuditRoles } = await import(pathToFileURL(
  await sharedFile('scripts', 'browser-qa-collector.mjs'),
).href);

const ROOT = path.resolve(import.meta.dirname, '..');

test('the generic TimelineView spelling keeps its timeline intent', () => {
  const contract = {
    entities: [{ name: 'Reading', fields: [{ name: 'checkedAt', type: 'datetime' }] }],
  };
  const view = {
    archetype: 'TimelineView', entities: ['Reading'], columns: [], actions: ['create', 'update'],
  };

  assert.equal(canonicalKindFor(view, contract), 'Timeline');
});

test('a role-scoped portal is audited in the role order its navigation declares', () => {
  assert.deepEqual(
    prioritizeAuditRoles(['admin', 'consignor'], ['consignor', 'admin']),
    ['consignor', 'admin'],
  );
  assert.equal(
    auditRoleNeedsActivation('admin', ['consignor', 'admin']),
    true,
    'an allowed wildcard role must not replace the portal\'s preferred scoped persona',
  );
  assert.equal(auditRoleNeedsActivation('consignor', ['consignor', 'admin']), false);
});

test('a chart range identifies the date field whose values it summarizes', async () => {
  const source = await readFile(
    path.join(ROOT, 'template-fragment/structures/dashboard-summary.tsx'),
    'utf8',
  );
  assert.match(source,
    /<p data-field-value=\{dateField\?\.name\} className=\{BODY_MUTED\}>/u);
});
