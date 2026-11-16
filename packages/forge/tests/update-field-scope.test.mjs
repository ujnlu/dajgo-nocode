import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileDomainPlan } from '../../shared/scripts/domain-plan.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const REPO = path.join(ROOT, 'packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts');

// 保安可以给车辆加一条临时备注，不能改车辆本身。The four verbs are per entity and cannot say
// this; before `updateFields` the rule could only live in `business-rules.ts`, invisible to
// the contract, and the shared renderer drew a full 修改 form the server then refused.
const contract = {
  audience: 'tob',
  app: {
    id: 'security-desk',
    entities: [{
      name: 'Vehicle',
      label: '车辆',
      primaryField: 'plate',
      fields: [
        { name: 'plate', label: '车牌', type: 'text' },
        { name: 'notes', label: '管理备注', type: 'longText' },
        { name: 'temporaryNote', label: '临时备注', type: 'longText' },
      ],
    }],
    roles: {
      defaultRole: 'guard',
      roles: {
        admin: { label: '管理员', access: '*' },
        guard: {
          label: '保安',
          entities: { Vehicle: { read: true, update: true, updateFields: ['temporaryNote'] } },
        },
      },
    },
  },
};

test('a field scope survives compilation onto the role it was written on', () => {
  const plan = compileDomainPlan(contract);
  const guard = plan.policies.find(policy => policy.kind === 'role' && policy.id === 'guard');
  assert.deepEqual(guard.definition.entities.Vehicle.updateFields, ['temporaryNote']);
  // And it narrows nothing it was not written on.
  const admin = plan.policies.find(policy => policy.kind === 'role' && policy.id === 'admin');
  assert.equal(admin.definition.entities, undefined, 'access:* carries no per-entity grant');
});

// The renderer drawing fewer fields is a courtesy; the refusal is the authority. A check
// that only narrowed the form would ship a boundary any hand-made request walks through.
test('the server refuses a field outside the scope, by name', async () => {
  const repository = await readFile(REPO, 'utf8');
  const update = repository.slice(repository.indexOf('  update(\n'));
  const guard = update.indexOf('writableFieldsFor(actor, entityName)');
  const write = update.indexOf("domainDatabase\n      .prepare(\n        'UPDATE manus_records");
  assert.notEqual(guard, -1, 'update reads the field scope');
  assert.notEqual(write, -1, 'update writes the row');
  assert.ok(guard < write, '权限判定必须排在写入之前');
  assert.match(update.slice(guard, write), /FORBIDDEN/u, '越界字段是拒绝，不是静默丢弃');
  // Silently dropping the extra fields would persist a record that disagrees with what was
  // submitted, and the audit row would record the submission rather than the result.
  assert.match(update.slice(guard, write), /refused: \$\{refused\.join/u, '拒绝要点名是哪些字段');
});

test('an unnarrowed grant still writes every field', async () => {
  const repository = await readFile(REPO, 'utf8');
  const fn = repository.slice(repository.indexOf('export function writableFieldsFor'));
  const body = fn.slice(0, fn.indexOf('\n}\n'));
  // Four ways a role can carry no narrowing, and all four have to mean "everything":
  // access:'*', no entities map, no grant for this entity, no `updateFields` on that grant.
  assert.equal((body.match(/return true;/gu) ?? []).length, 4, '未声明就是不收窄，四条出口都要在');
  assert.match(body, /Array\.isArray\(declared\)/u, '只有数组才算声明');
});

test('the payload documents the key that reaches all of this', async () => {
  const help = await readFile(path.join(ROOT, 'packages/forge/scripts/payload-help.mjs'), 'utf8');
  assert.match(help, /updateFields/u);
});
