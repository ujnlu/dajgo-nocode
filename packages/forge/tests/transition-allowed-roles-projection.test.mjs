// A transition that names its `allowedRoles` is refused on the server before the entity
// grant is consulted, and the client had no way to know: every role was offered every edge
// and learned the answer from a 403. Measured on a delivered incident console whose
// 指定员工 workbench drew three security-only edges. The projection now carries the key and
// the client narrows the draw by it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { projectContract } from '../scripts/open-shell.mjs';

const contract = {
  app: {
    entities: [{
      name: 'Incident', label: '事件', fields: [
        { name: 'title', label: '标题', type: 'text' },
        { name: 'status', label: '状态', type: 'status', options: ['open', 'review', 'closed'], transitions: [
          { from: 'open', to: 'review', label: '开始审查', allowedRoles: ['security'] },
          { from: 'review', to: 'closed', label: '关闭' },
        ] },
      ],
    }],
    roles: { defaultRole: 'staff', roles: { staff: { access: '*' }, security: { access: '*' } } },
  },
};

test('the projection carries allowedRoles and omits it where the payload said nothing', () => {
  const machine = projectContract(contract).stateMachines.find(item => item.entity === 'Incident');
  assert.deepEqual(machine.transitions[0].allowedRoles, ['security']);
  assert.equal(machine.transitions[1].allowedRoles, undefined);
});

const records = readFileSync(fileURLToPath(new URL('../templates/web-db-user/client/src/business/records.ts', import.meta.url)), 'utf8');
const listView = readFileSync(fileURLToPath(new URL('../../nocode/template-fragment/structures/entity-list-view.tsx', import.meta.url)), 'utf8');

test('the client narrows the draw by allowedRoles, on the hook and on the per-row helper', () => {
  assert.match(records, /!transition\.allowedRoles\.includes\(role\)\s*\?\s*\{ \.\.\.transition, allowed: false \}/u, 'the helper has to refuse an edge whose allowedRoles omit this role');
  assert.match(records, /availableTransitions\(entity, record, permissions\.transitions, role\)/u, 'the hook has to hand the actor role to the helper');
  assert.match(listView, /availableTransitions\(entity, record, permissions\.transitions, role\)/u, 'the list view draws per row and has to hand the role too');
});

test('the type names the key so a page reading it typechecks', () => {
  const types = readFileSync(fileURLToPath(new URL('../templates/web-db-user/client/src/business/types.ts', import.meta.url)), 'utf8');
  assert.match(types, /readonly allowedRoles\?: readonly string\[\];/u);
});
