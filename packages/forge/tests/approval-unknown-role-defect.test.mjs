// A compiled contract whose approval rule names a role the product does not declare is
// reported by contract-defects, as a warning with the rule, the unknown names and who can
// still sign. derive already says this on the payload; packs never went through derive.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { approvalNamesUnknownRole, contractDefects } from '../scripts/contract-defects.mjs';

const contract = (approvers, { wildcard = true } = {}) => ({
  app: {
    entities: [{ name: 'Shift', label: '交班', fields: [
      { name: 'no', label: '编号', type: 'text', required: true },
      { name: 'status', label: '状态', type: 'status', options: ['待交班', '已复核'] },
    ], primaryField: 'no' }],
    roles: {
      defaultRole: 'nurse',
      roles: {
        ...(wildcard ? { super_admin: { label: '超管', access: '*' } } : {}),
        nurse: { label: '护士', entities: { Shift: { read: true, create: true, update: true } } },
      },
    },
    views: [{ id: 'shift-list', type: 'EntityList', entity: 'Shift', columns: ['no', 'status'] }],
    navigation: [{ label: '交班', view: 'shift-list' }],
    rules: { approval: { Shift_approval: {
      type: 'approval', entity: 'Shift', roles: ['nurse'],
      effect: { approverRoles: approvers, requiredApprovals: 1, stateField: 'status', triggerStates: ['待交班'] },
    } } },
  },
});

test('names the unknown approvers, and whether anybody can still sign', () => {
  const [finding] = approvalNamesUnknownRole(contract(['manager', 'admin']));
  assert.deepEqual(finding.unknown, ['manager', 'admin']);
  assert.equal(finding.stranded, true);
  assert.deepEqual(finding.signers, ['super_admin']);
  const [nobody] = approvalNamesUnknownRole(contract(['manager'], { wildcard: false }));
  assert.deepEqual(nobody.signers, []);
});

test('a known approver reports nothing; a partly-known list is not stranded', () => {
  assert.deepEqual(approvalNamesUnknownRole(contract(['nurse'])), []);
  const [partial] = approvalNamesUnknownRole(contract(['nurse', 'manager']));
  assert.deepEqual(partial.unknown, ['manager']);
  assert.equal(partial.stranded, false);
});

test('contractDefects surfaces it as a warning with the rule named', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'approval-unknown-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, 'industry/final-app-definition.json'),
    JSON.stringify(contract(['manager', 'admin'])));
  const gate = await contractDefects(root);
  assert.equal(gate.status, 'warn');
  assert.equal(gate.approvalUnknownRoles?.[0]?.rule, 'Shift_approval');
  assert.match(gate.detail, /Shift_approval/u);
  assert.match(gate.detail, /`manager`/u);
});
