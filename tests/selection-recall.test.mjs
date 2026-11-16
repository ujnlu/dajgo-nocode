import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  matchSemanticConcepts,
  selectBusinessComponents,
} from '../packages/shared/scripts/select-business-components.mjs';

const repoRoot = resolve(import.meta.dirname, '..');
const catalog = JSON.parse(
  readFileSync(
    resolve(repoRoot, 'packages/shared/BusinessComponents/registry/catalog.json'),
    'utf8',
  ),
);
const semanticAliases = JSON.parse(
  readFileSync(
    resolve(repoRoot, 'packages/shared/BusinessComponents/registry/semantic-aliases.json'),
    'utf8',
  ),
);

function select(app, audience = 'tob') {
  return selectBusinessComponents({ pack: { audience }, appDefinition: { app }, catalog });
}

// Recall fixtures: each declared app must surface the expected components in
// automatic mode. Grow this list whenever catalog metadata or alias entries
// change so retrieval regressions fail here instead of in generated apps.
const recallCases = [
  {
    label: 'exact declared View type',
    app: { views: [{ id: 'calendar', type: 'CalendarView', title: 'Appointments' }] },
    expectAll: ['CalendarView'],
  },
  {
    label: 'record entities and mutation select core workflow components',
    app: {
      entities: [{ id: 'order', fields: [] }],
      actions: [{ id: 'create-order', type: 'create' }],
      views: [{ id: 'orders', type: 'EntityList', title: 'Orders' }],
    },
    expectAll: ['EntityList', 'EntityForm'],
  },
  {
    label: 'state transitions select KanbanBoard',
    app: {
      entities: [
        { id: 'ticket', fields: [{ id: 'status', transitions: [{ from: 'open', to: 'closed' }] }] },
      ],
      views: [{ id: 'tickets', type: 'EntityList', title: 'Tickets' }],
    },
    expectAll: ['KanbanBoard'],
  },
  {
    label: 'Chinese scheduling View recalls a shift component via alias',
    app: { views: [{ id: 'shifts', type: 'SchedulerView', title: '排班管理' }] },
    expectAny: ['ShiftSchedulerView', 'ShiftPlannerView'],
  },
  {
    label: 'Chinese billing View recalls InvoiceView via alias',
    app: { views: [{ id: 'billing', type: 'BillingView', title: '发票管理' }] },
    expectAll: ['InvoiceView'],
  },
  {
    label: 'English synonym View type recalls InventoryView via alias',
    app: { views: [{ id: 'stock', type: 'StockOverview', title: 'Stock levels' }] },
    expectAll: ['InventoryView'],
  },
  {
    label: 'Chinese knowledge-base View recalls KnowledgeBaseView via alias',
    app: { views: [{ id: 'kb', type: 'HelpCenterView', title: '知识库' }] },
    expectAll: ['KnowledgeBaseView'],
  },
];

test('automatic selection recalls expected components for declared apps', () => {
  const failures = [];
  for (const recallCase of recallCases) {
    const selected = new Set(select(recallCase.app).components);
    for (const name of recallCase.expectAll ?? []) {
      if (!selected.has(name)) {
        failures.push(`${recallCase.label}: missing ${name} (got ${[...selected].join(', ')})`);
      }
    }
    if (recallCase.expectAny && !recallCase.expectAny.some(name => selected.has(name))) {
      failures.push(
        `${recallCase.label}: none of ${recallCase.expectAny.join('/')} selected (got ${[...selected].join(', ')})`,
      );
    }
  }
  assert.deepEqual(failures, []);
});

test('exact View-type matches outrank alias matches for the same surface', () => {
  const result = select({
    views: [{ id: 'shifts', type: 'ShiftSchedulerView', title: '排班管理' }],
  });
  assert.deepEqual(result.components, ['ShiftSchedulerView']);
  const [candidate] = result.candidates;
  assert.match(candidate.reasons.join(' '), /Directly implements declared View/u);
});

test('alias-matched candidates explain the matched alias', () => {
  const result = select({ views: [{ id: 'billing', type: 'BillingView', title: '发票管理' }] });
  const invoice = result.candidates.find(candidate => candidate.name === 'InvoiceView');
  assert.ok(invoice, 'InvoiceView must be a candidate');
  assert.match(invoice.reasons.join(' '), /match component alias/u);
  assert.deepEqual(invoice.suggestedSurfaces.map(surface => surface.id), ['billing']);
});

test('semantic concepts match Chinese synonyms of catalog terms', () => {
  const invoice = catalog.find(entry => entry.name === 'InvoiceView');
  const matched = matchSemanticConcepts(invoice, '为门店生成每月账单并支持开票');
  assert.ok(matched.length > 0, 'Chinese billing text must match InvoiceView metadata');
});

test('semantic concepts match singular and plural forms both ways', () => {
  const entry = {
    name: 'ShipmentBoard',
    description: 'Track shipments across carriers.',
    capabilities: [],
    useWhen: [],
    industryTags: [],
    category: 'operations',
  };
  assert.ok(matchSemanticConcepts(entry, 'monitor every shipment in transit').length > 0);
});

test('synonym groups are deduplicated to one concept per match', () => {
  const entry = {
    name: 'BillingHub',
    description: 'invoice billing workspace',
    capabilities: [],
    useWhen: [],
    industryTags: [],
    category: 'core',
  };
  const matched = matchSemanticConcepts(entry, 'the invoice and billing area');
  assert.equal(matched.length, 1);
});

test('semantic alias registry stays consistent with the catalog', () => {
  const known = new Set(catalog.map(entry => entry.name));
  const unknown = Object.keys(semanticAliases.componentAliases).filter(name => !known.has(name));
  assert.deepEqual(unknown, [], 'componentAliases must only reference catalog components');
  for (const [name, aliases] of Object.entries(semanticAliases.componentAliases)) {
    assert.ok(Array.isArray(aliases) && aliases.length > 0, `${name} must list at least one alias`);
  }
  for (const group of semanticAliases.synonymGroups) {
    assert.ok(Array.isArray(group) && group.length >= 2, 'synonym groups need at least two terms');
  }
});
